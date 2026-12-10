import { AI_LEVELS, aiLevelById, chooseAiGuess } from "./ai.js?v=30";
import { COLOR_HELP, CONFIG, GAME_EMOJIS, HOME_LEAD } from "./config.js?v=30";
import {
  closedBoxIndexes,
  checkNick,
  commitGuess,
  commitPass,
  commitTimeout,
  createPlayers,
  keyColors,
  nextTurnIndex,
  migrateProfile,
  normalizeProfile,
  openBox,
  pickGameTraits,
  profileComplete,
  openedCount,
  roundOver,
} from "./logic.js?v=30";
import {
  loadAccount,
  loadAiLevel,
  loadBlocks,
  loadGames,
  loadProfile,
  loadSettings,
  loadShareConsent,
  loadTutorialSeen,
  saveAccount,
  saveAiLevel,
  saveBlocks,
  saveGames,
  saveProfile,
  saveSettings,
  saveShareConsent,
  saveTutorialSeen,
} from "./storage.js?v=30";
import { aiProfile, canonicalLooking, fieldLabel, LOOKING, MESLEK_OPTIONS, traitById, traitLabel, TRAITS } from "./traits.js?v=30";
import { colorById, loadColorId, opponentOf, PLAYER_COLORS, saveColorId } from "./colors.js?v=30";
import { clearDust, dustForBox, dustForFinder } from "./dust.js?v=30";
import { recordLoss, recordWin, scoreOf } from "./scores.js?v=30";
import { playBox, playChime, playClear, playDelete, playKey, unlockAudio } from "./sound.js?v=30";
import { chars, KEYBOARD_F, KEYBOARD_Q, LETTERS, trUpper } from "./turkish.js?v=30";
import { commonWords, dictionaryReady, ingestMeanings, ingestWords, isValidWord, meaningOf, openerFor, wordsOf } from "./words.js?v=30";

const ALPHA = [..."ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ"];

const EMOJIS = GAME_EMOJIS;
const COLOR_NAME = {
  dogru: "Harf doğru, yeri de doğru",
  yanlis: "Harf kelimede var ama yeri yanlış",
  yok: "Bu harf kelimede yok",
};
const TUTORIAL = [
  {
    title: "1. Uzunluğu seç",
    body: "5, 6, 7 ya da 8 harf seç. Sistem bir kelime saklar. İkiniz de aynı kelimeyi ararsınız. Her kelime için 10 tahmin vardır.",
  },
  {
    title: "2. Renklere bak",
    body: "Her harf bir renk alır. Renk, harfin yerini söyler.",
    demo: true,
  },
  {
    title: "3. Kutu seç",
    body: "Kelimeyi bulan, rakibin kapalı bir kutusunu seçer. Her özellik bir kutudur. Bütün kutular açılınca oyun biter. İstersen Oyunu bitir ile daha erken bırakabilirsin.",
  },
];

const app = document.getElementById("app");
let timerId = null;
let revealTimer = null;
let hintTimer = null;
let secretFlipTimer = null;
let guessFlipTimer = null;
let secretExitTimer = null;
let bubbleSerial = 1;

for (const name of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(name, (event) => event.preventDefault(), { passive: false });
}

const state = {
  screen: "boot",
  tutorialStep: 0,
  mode: null,
  round: 1,
  players: [],
  turn: 0,
  typed: "",
  notice: "",
  inputEnabled: false,
  review: false,
  thinking: false,
  inbox: [null, null],
  sentFlash: "",
  roundUnlocks: [],
  justUnlocked: null,
  reveal: null,
  revealToken: 0,
  meet: [null, null],
  askPlayer: 0,
  length: 5,
  secret: "",
  guesses: [],
  budget: 0,
  profileSlot: "saved",
  profileReturn: "home",
  draftOn: [],
  draftValues: {},
  draftAdult: false,
  draftMeslekOther: "",
  draftNick: "",
  draftColor: "mavi",
  formFocus: null,
  scoreLine: "",
  scoreColor: "",
  scoreParts: null,
  slots: [],
  cursor: -1,
  mockCode: "",
  pass: null,
  confirmQuit: false,
  consumed: false,
  shake: false,
  deadline: 0,
  token: 1,
  traitsOpen: false,
  emojiOpen: false,
  helpOpen: false,
  traitTip: null,
  bubbles: [],
  turnHint: "",
  dealt: false,
  finalePhase: "done",
  settings: { sound: true, layout: "q", chatRandom: true, chatInvite: true },
  menuOpen: false,
  pendingMode: null,
  confirm: null,
  secretReveal: 0,
  mascotNote: "",
  aiLevel: "ebesi",
};

function colorAttr(player) {
  const hex = player?.color || "";
  if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) return "";
  return ` style="color:${hex}"`;
}

function scoreNick(player) {
  if (!player || player.ai) return "";
  return player.profile?.nick || player.label || "";
}

function assignPlayerColors() {
  const mine = state.players?.[0];
  if (!mine) return;
  const chosen = colorById(loadColorId(mine.profile?.nick || mine.label)) || colorById("mavi");
  mine.color = chosen.hex;
  const other = state.players[1];
  if (other) other.color = opponentOf(chosen.hex).hex;
}

function showScorePop(text, color) {
  document.querySelector(".score-pop")?.remove();
  const el = document.createElement("p");
  el.className = "score-pop";
  el.textContent = text;
  if (/^#[0-9A-Fa-f]{6}$/.test(color || "")) el.style.color = color;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2000);
}

function awardWordScore() {
  const winner = state.players.find((player) => player.solved);
  if (!winner) {
    state.scoreLine = "";
    state.scoreColor = "";
    state.scoreParts = null;
    return;
  }
  const loser = state.players.find((player) => player !== winner);
  const scored = recordWin(scoreNick(winner), state.length);
  recordLoss(scoreNick(loser));
  state.scoreParts = scored && !winner.ai ? scored : null;
  state.scoreLine = scored && !winner.ai ? scored.text : "";
  state.scoreColor = winner.color || "";
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function timeLeft() {
  if (!state.deadline) return CONFIG.turnSeconds;
  return Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
}

function clearTimer() {
  if (timerId) clearInterval(timerId);
  timerId = null;
  state.deadline = 0;
}

function armTimer() {
  clearTimer();
  const token = state.token;
  state.deadline = Date.now() + CONFIG.turnSeconds * 1000;
  const paint = () => {
    const left = timeLeft();
    const el = document.getElementById("timer");
    if (el) {
      el.textContent = `${left}`;
      el.classList.toggle("low", left <= 10);
    }
    const sr = document.getElementById("timer-sr");
    if (sr && (left === 30 || left === 10 || left <= 0)) sr.textContent = `Kalan süre ${left} saniye`;
    return left;
  };
  paint();
  timerId = setInterval(() => {
    if (state.token !== token || !state.inputEnabled) return;
    if (paint() <= 0) {
      clearTimer();
      onTimeout();
    }
  }, 200);
}

function rememberField(el) {
  if (!el || !el.id || !el.matches?.("input, textarea, select")) return;
  let start = null;
  let end = null;
  try {
    start = el.selectionStart;
    end = el.selectionEnd;
  } catch {
    /* password and some selects have no caret */
  }
  state.formFocus = { id: el.id, start, end };
}

function absorbForm() {
  const nick = document.getElementById("nick");
  if (nick) state.draftNick = nick.value;
  const email = document.getElementById("email");
  if (email) state.draftEmail = email.value;
  const note = document.getElementById("note");
  if (note) state.draftNote = note.value;
  const invite = document.getElementById("invite-nick");
  if (invite) state.draftInvite = invite.value;
  const code = document.getElementById("code");
  if (code) state.draftCode = code.value;
  const pass1 = document.getElementById("pass1");
  if (pass1) state.draftPass1 = pass1.value;
  const pass2 = document.getElementById("pass2");
  if (pass2) state.draftPass2 = pass2.value;
  for (const field of document.querySelectorAll("[data-field]")) {
    state.draftValues[field.dataset.field] = field.value;
  }
  const other = document.getElementById("meslek-other");
  if (other) state.draftMeslekOther = other.value;
  const adult = document.getElementById("adult");
  if (adult) state.draftAdult = adult.checked;
  rememberField(document.activeElement);
}

function restoreFormFocus() {
  const focus = state.formFocus;
  if (!focus?.id) return;
  const el = document.getElementById(focus.id);
  // Selects are not refocused: on phones, focusing a select can reopen its picker.
  if (!el || !el.matches("input, textarea")) return;
  el.focus();
  if (typeof focus.start === "number" && typeof el.setSelectionRange === "function") {
    try { el.setSelectionRange(focus.start, focus.end); } catch { /* some input types reject a range */ }
  }
}

function render() {
  absorbForm();
  assignPlayerColors();
  const boardTop = document.querySelector(".board-scroll")?.scrollTop || 0;
  const keepWindow = state.screen === "profile" ? window.scrollY : 0;
  document.documentElement.classList.toggle("in-game", state.screen === "game");
  app.innerHTML = screenHTML();
  const board = document.querySelector(".board-scroll");
  if (board) board.scrollTop = boardTop;
  if (state.screen === "profile" && keepWindow) window.scrollTo(0, keepWindow);
  const scroller = document.querySelector(".board-scroll");
  const anchor = scroller?.querySelector(".row.fresh") || scroller?.querySelector(".row.current");
  if (scroller && anchor) {
    const top = anchor.offsetTop - 4;
    const bottom = anchor.offsetTop + anchor.offsetHeight;
    if (top < scroller.scrollTop) scroller.scrollTop = Math.max(0, top);
    else if (bottom > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTop = bottom - scroller.clientHeight + 4;
    }
  }
  syncHistory();
  restoreFormFocus();
}

let navLock = false;
let navReady = false;
let historyDepth = 0;
let pendingHome = false;

function navSnapshot() {
  return {
    screen: state.screen,
    menuOpen: !!state.menuOpen,
    tutorialStep: state.tutorialStep || 0,
    mode: state.mode,
    pendingMode: state.pendingMode,
    depth: historyDepth,
  };
}

function sameNav(a, b) {
  if (!a || !b) return false;
  return a.screen === b.screen
    && !!a.menuOpen === !!b.menuOpen
    && (a.tutorialStep || 0) === (b.tutorialStep || 0)
    && a.mode === b.mode
    && a.pendingMode === b.pendingMode;
}

function syncHistory() {
  if (navLock) return;
  const snap = navSnapshot();
  if (!navReady) {
    history.replaceState(snap, "");
    navReady = true;
    return;
  }
  if (sameNav(history.state, snap)) return;
  historyDepth += 1;
  history.pushState({ ...snap, depth: historyDepth }, "");
}

function restoreNav(snap) {
  navLock = true;
  const next = snap || { screen: "home", menuOpen: false, tutorialStep: 0, depth: 0 };
  if (next.screen !== "game") {
    clearTimer();
    clearTimeout(secretFlipTimer);
    clearTimeout(secretExitTimer);
    clearDust();
    document.querySelector(".score-pop")?.remove();
  }
  state.screen = next.screen || "home";
  state.menuOpen = !!next.menuOpen;
  state.tutorialStep = next.tutorialStep || 0;
  if ("mode" in next) state.mode = next.mode;
  if ("pendingMode" in next) state.pendingMode = next.pendingMode;
  historyDepth = next.depth || 0;
  render();
  navLock = false;
}

function goBack() {
  if ((history.state?.depth || 0) > 0) history.back();
}

function goHomeNav() {
  const depth = history.state?.depth || 0;
  if (depth > 0) {
    pendingHome = true;
    history.go(-depth);
    return;
  }
  goHome();
}

window.addEventListener("popstate", (event) => {
  if (pendingHome) {
    pendingHome = false;
    navLock = true;
    historyDepth = 0;
    goHome();
    history.replaceState(navSnapshot(), "");
    navLock = false;
    return;
  }
  restoreNav(event.state);
});

function screenHTML() {
  return `${screenBody()}${confirmHTML()}`;
}

function screenBody() {
  switch (state.screen) {
    case "tutorial": return tutorialHTML();
    case "home": return homeHTML();
    case "ai-level": return aiLevelHTML();
    case "games": return gamesHTML();
    case "newgame": return newGameHTML();
    case "invite": return inviteHTML();
    case "soon": return soonHTML();
    case "rules": return rulesHTML();
    case "settings": return settingsHTML();
    case "contact": return contactHTML();
    case "password": return passwordHTML();
    case "signup": return signupHTML();
    case "code": return codeHTML();
    case "nick": return nickHTML();
    case "profile": return profileHTML();
    case "length": return lengthHTML();
    case "matching": return matchingHTML();
    case "pass": return passHTML();
    case "game": return gameHTML();
    case "boxes": return boxesHTML();
    case "reveal": return revealHTML();
    case "solve": return solveHTML();
    case "round": return roundHTML();
    case "continue": return continueHTML();
    case "stopped":
    case "ask":
    case "match":
    case "nomatch":
    case "aiend":
    case "finale": return finaleHTML();
    case "error":
      return `<section class="screen"><h1>Sözlük açılmadı</h1><p>Sayfayı bir web sunucusuyla aç. Dosyaya çift tıklamak yetmez.</p></section>`;
    default:
      return `<p class="boot">Sözlük yükleniyor…</p>`;
  }
}

function stageHTML(parts) {
  return `<p class="stage" data-testid="stage">${parts.map((part) => esc(part)).join(" › ")}</p>`;
}

function colorHelpHTML() {
  return `<div class="color-help">${COLOR_HELP.map((item) => `<p class="legend-line"><i class="swatch ${item.mark}"></i> ${esc(item.text)}</p>`).join("")}</div>`;
}

function tutorialHTML() {
  const step = TUTORIAL[state.tutorialStep];
  const demo = step.demo
    ? `<div class="demo-block">${tile("K", "dogru")}<p>Harf doğru, yeri de doğru</p>${tile("A", "yanlis")}<p>Harf kelimede var ama yeri yanlış</p>${tile("L", "yok")}<p>Bu harf kelimede yok</p></div>`
    : "";
  const last = state.tutorialStep === TUTORIAL.length - 1;
  return `<section class="screen" data-testid="tutorial">
    <p class="eyebrow">Nasıl oynanır · ${state.tutorialStep + 1}/3</p>
    <h1>${esc(step.title)}</h1>
    ${demo}
    <p>${esc(step.body)}</p>
    <div class="dots">${TUTORIAL.map((_, i) => `<i class="${i === state.tutorialStep ? "on" : ""}"></i>`).join("")}</div>
    <button type="button" class="btn" data-action="tutorial-next">${last ? "Başla" : "İleri"}</button>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="text-btn" data-action="home">Ana sayfa</button>
    </div>
  </section>`;
}

function homeScoreLine() {
  const nick = loadProfile()?.nick || "";
  const row = scoreOf(nick);
  return `Toplam puanın: ${row.points} · Seri: ${row.streak}`;
}

function homeHTML() {
  const waiting = loadGames().some((game) => game.yourTurn && game.status === "open");
  return `<section class="screen" data-testid="home">
    <div class="home-top">
      <button type="button" class="icon-btn" data-action="menu" aria-label="Menü">☰</button>
    </div>
    <div class="home-brand">
      <img class="home-logo" src="assets/logo/lafola-logo.svg?v=30" alt="Laf Olur - El âlem ne der?">
      <img class="home-maskot" src="${MASCOT_SRC}" alt="Laf Olur maskotu" width="347" height="308">
      <p class="home-score" data-testid="home-score">${esc(homeScoreLine())}</p>
    </div>
    <p>Bir kelime saklanır. İkiniz de onu ararsınız. Hesap olmadan yapay zekâyla deneyebilirsin.</p>
    <button type="button" class="mode" data-action="open-new" data-testid="new-game">
      <span class="mode-title">Yeni Oyun</span>
      <span class="mode-sub">Nasıl oynayacağını seç.</span>
    </button>
    <button type="button" class="mode mode-quiet" data-action="open-games" data-testid="my-games">
      <span class="mode-title">Oyunlarım ${waiting ? `<i class="badge">Sıra sende</i>` : ""}</span>
      <span class="mode-sub">Açık oyunların burada durur.</span>
    </button>
    ${state.menuOpen ? menuHTML() : ""}
  </section>`;
}

function menuHTML() {
  return `<div class="modal" data-testid="menu"><div class="card">
    <h2>Menü</h2>
    <button type="button" class="btn menu-main" data-action="open-rules">Kurallar</button>
    <button type="button" class="btn menu-main" data-action="open-tutorial">Nasıl Oynanır</button>
    <button type="button" class="btn menu-main" data-action="open-settings">Ayarlar</button>
    <button type="button" class="btn menu-main" data-action="open-contact">Bize Ulaşın</button>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="close-menu">Kapat</button>
    </div>
  </div></div>`;
}

function aiLevelHTML() {
  const current = state.aiLevel || "ebesi";
  const buttons = AI_LEVELS.map((level) => `<button type="button" class="mode ${level.id === current ? "on" : ""}" data-action="choose-ai-level" data-level="${level.id}" data-testid="ai-${level.id}">
      <span class="mode-title">${esc(level.picker)}</span>
      <span class="mode-sub">${esc(level.line)}</span>
    </button>`).join("");
  return `<section class="screen" data-testid="ai-level">
    <h1>Yapay zekâ</h1>
    <p>Bir seviye seç. Seçimin hatırlanır.</p>
    ${buttons}
    <button type="button" class="text-btn" data-action="back">Geri</button>
  </section>`;
}

function newGameHTML() {
  return `<section class="screen" data-testid="newgame">
    <h1>Yeni Oyun</h1>
    <button type="button" class="mode mode-quiet" data-action="pick-mode" data-mode="random">
      <span class="mode-title">Rastgele eşleş</span>
      <span class="mode-sub">Rahat mod. Hamle süresi 24 saat ya da 12 saat.</span>
    </button>
    <button type="button" class="mode mode-quiet" data-action="pick-mode" data-mode="fast">
      <span class="mode-title">Hızlı oyun</span>
      <span class="mode-sub">Canlı oyun. Her tahmin 30 saniye.</span>
    </button>
    <button type="button" class="mode mode-quiet" data-action="pick-mode" data-mode="invite">
      <span class="mode-title">Rumuzla davet et</span>
      <span class="mode-sub">Bir rumuz yaz. Davet bu denemede karşıya gitmez.</span>
    </button>
    <button type="button" class="mode" data-action="pick-mode" data-mode="ai" data-testid="mode-ai">
      <span class="mode-title">Yapay zekâya karşı</span>
      <span class="mode-sub">Hesap gerekmez. Hemen oynanır.</span>
    </button>
    <button type="button" class="mode mode-quiet" data-action="pick-mode" data-mode="human" data-testid="mode-human">
      <span class="mode-title">Aynı telefonda oyna</span>
      <span class="mode-sub">İki kişi bu telefonda sıra sıra oynar. İki telefon bağlanmaz.</span>
    </button>
    <button type="button" class="text-btn" data-action="back">Geri</button>
  </section>`;
}

function gamesHTML() {
  const games = loadGames();
  const rows = games.length
    ? games.map((game) => `<button type="button" class="mode mode-quiet" data-action="open-saved" data-id="${esc(game.id)}">
        <span class="mode-title">${esc(game.title)} ${game.yourTurn && game.status === "open" ? `<i class="badge">Sıra sende</i>` : ""}</span>
        <span class="mode-sub">${esc(game.note || "")}</span>
      </button>`).join("")
    : `<p>Açık oyun yok. Yeni Oyun ile başla.</p>`;
  return `<section class="screen" data-testid="games">
    <h1>Oyunlarım</h1>
    ${rows}
    <button type="button" class="text-btn" data-action="back">Geri</button>
  </section>`;
}

function inviteHTML() {
  return `<section class="screen" data-testid="invite">
    <h1>Rumuzla davet et</h1>
    <p>Karşı tarafın rumuzunu yaz. Bu denemede davet gitmez.</p>
    <form id="invite-form">
      <label for="invite-nick">Rumuz</label>
      <input id="invite-nick" type="text" maxlength="15" autocomplete="off" value="${esc(state.draftInvite || "")}">
      <p class="notice">${esc(state.notice)}</p>
      <button type="submit" class="btn">Davet et</button>
    </form>
    <button type="button" class="text-btn" data-action="back">Geri</button>
  </section>`;
}

function soonHTML() {
  const text = state.pendingMode === "fast"
    ? "Hızlı oyun yakında. Canlı oyunda her tahmin 30 saniye sürer."
    : "Rastgele eşleşme yakında. Rahat modda hamle süresi 24 saat ya da 12 saat olur.";
  return `<section class="screen" data-testid="soon">
    <h1>Yakında</h1>
    <p>${esc(text)}</p>
    <p>Şimdilik yapay zekâya karşı oynayabilirsin.</p>
    <button type="button" class="btn" data-action="pick-mode" data-mode="ai">Yapay zekâya karşı</button>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="text-btn" data-action="home">Ana sayfa</button>
    </div>
  </section>`;
}

function rulesHTML() {
  return `<section class="screen" data-testid="rules">
    <h1>Kurallar</h1>
    ${HOME_LEAD.map((line) => `<p>${esc(line)}</p>`).join("")}
    <p>Kelimeyi bulan, rakibin kapalı bir kutusunu seçer. Her özellik bir kutudur. Bir oyuncunun bütün kutuları açılınca oyun biter. Oyunu bitir dersen oyun daha erken biter.</p>
    ${colorHelpHTML()}
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="text-btn" data-action="home">Ana sayfa</button>
    </div>
  </section>`;
}

function settingsHTML() {
  const settings = state.settings || loadSettings();
  const account = loadAccount();
  const profile = loadProfile();
  return `<section class="screen" data-testid="settings">
    <h1>Ayarlar</h1>
    <p class="lead">Klavye</p>
    <div class="segment">
      <button type="button" class="len-btn ${settings.layout !== "f" ? "on" : ""}" data-action="set-layout" data-layout="q">Q</button>
      <button type="button" class="len-btn ${settings.layout === "f" ? "on" : ""}" data-action="set-layout" data-layout="f">F</button>
    </div>
    <label class="check"><input type="checkbox" data-action="set-sound" ${settings.sound ? "checked" : ""}><span>Ses</span></label>
    <label class="check"><input type="checkbox" data-action="set-chat" data-chat="random" ${settings.chatRandom ? "checked" : ""}><span>Rastgele oyunlarda sohbet</span></label>
    <label class="check"><input type="checkbox" data-action="set-chat" data-chat="invite" ${settings.chatInvite ? "checked" : ""}><span>Davet oyunlarında sohbet</span></label>
    <p class="fine">Sohbet oyun sırasında kapalı kalır. Yalnızca emoji gider. Bu anahtarlar ilerisi içindir.</p>
    <div class="card">
      <h2>Hesap</h2>
      <p>Rumuz: <strong>${esc(profile?.nick || "Yok")}</strong></p>
      <p>E-posta: <strong>${esc(account?.email || "Yok")}</strong></p>
      <button type="button" class="btn peach" data-action="edit-profile">Rumuzu değiştir</button>
      <button type="button" class="btn peach" data-action="open-password">Şifre değiştir</button>
      <button type="button" class="text-btn" data-action="delete-account">Hesabımı sil</button>
    </div>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="text-btn" data-action="home">Ana sayfa</button>
    </div>
  </section>`;
}

function passwordHTML() {
  return `<section class="screen" data-testid="password">
    <h1>Şifre değiştir</h1>
    <p>Bu bir denemedir. Şifre kaydedilmez.</p>
    <form id="password-form">
      <label for="pass1">Yeni şifre</label>
      <input id="pass1" type="password" maxlength="40" autocomplete="new-password" value="${esc(state.draftPass1 || "")}">
      <label for="pass2">Yeniden</label>
      <input id="pass2" type="password" maxlength="40" autocomplete="new-password" value="${esc(state.draftPass2 || "")}">
      <p class="notice">${esc(state.notice)}</p>
      <button type="submit" class="btn">Kaydet</button>
    </form>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="text-btn" data-action="home">Ana sayfa</button>
    </div>
  </section>`;
}

function contactHTML() {
  return `<section class="screen" data-testid="contact">
    <h1>Bize Ulaşın</h1>
    <p>Bu denemede mesaj gitmez. Yine de notunu yazabilirsin.</p>
    <form id="contact-form">
      <label for="note">Notun</label>
      <input id="note" type="text" maxlength="80" autocomplete="off" value="${esc(state.draftNote || "")}">
      <p class="notice">${esc(state.notice)}</p>
      <button type="submit" class="btn">Gönder</button>
    </form>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="text-btn" data-action="home">Ana sayfa</button>
    </div>
  </section>`;
}

function confirmHTML() {
  if (!state.confirm) return "";
  return `<div class="modal"><div class="card">
    <h2>${esc(state.confirm.title)}</h2>
    <p>${esc(state.confirm.body)}</p>
    <button type="button" class="btn" data-action="confirm-yes">Evet</button>
    <button type="button" class="btn peach" data-action="confirm-no">Vazgeç</button>
  </div></div>`;
}

function lengthHTML() {
  return `<section class="screen" data-testid="length">
    ${stageHTML(["Harf sayısı"])}
    <p class="eyebrow">${state.mode === "ai" ? "Yapay zekâ" : "Oyuncu 1"}</p>
    <h1>Kaç harf?</h1>
    <p>Bir uzunluk seç. Sonra diğer sayılar kaybolur.</p>
    <p>Sistem bir kelime seçecek. İkiniz de aynı kelimeyi arayacaksınız.</p>
    <div class="segment" role="group" aria-label="Harf sayısı">
      ${[5, 6, 7, 8].map((n) => `<button type="button" class="len-btn" data-action="choose-length" data-n="${n}">${n}</button>`).join("")}
    </div>
    <p class="fine">Her kelime için ${CONFIG.guessesPerWord} tahmin vardır. Sıra sıra denersiniz. Her tahmin 60 saniyedir. Kimse bulamazsa yeni bir kelime gelir.</p>
    <button type="button" class="text-btn" data-action="home">Vazgeç</button>
  </section>`;
}

function matchingHTML() {
  const n = state.length;
  const ai = state.mode === "ai";
  return `<section class="screen center" data-testid="matching">
    ${stageHTML(["Eşleşme"])}
    <div class="match-mark" aria-hidden="true"><span></span><span></span></div>
    <p class="eyebrow">${n} harfli kelime</p>
    <h1>Eşleşme oldu</h1>
    <p>Seni, ${n} harf seçen biriyle eşleştirdik.</p>
    ${ai
      ? `<p class="banner">Rakibin yapay zekâ. Gerçek bir kişi değil.</p>`
      : `<p>Bu denemede rakibin Oyuncu 2. Aynı telefonda oynayacaksınız.</p>`}
    <button type="button" class="btn" data-action="match-ready">Devam</button>
  </section>`;
}

function signupHTML() {
  return `<section class="screen" data-testid="signup">
    <p class="eyebrow">Hesap</p>
    <h1>Hesap aç</h1>
    <p>Gerçek kişiyle oynamak için hesap gerekir. Bu bir denemedir. E-posta gitmez.</p>
    <form id="signup-form">
      <label for="email">E-posta</label>
      <input id="email" type="email" inputmode="email" autocomplete="off" maxlength="80" placeholder="ornek@posta.com" value="${esc(state.draftEmail || "")}">
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn">Kod gönder</button>
    </form>
    <button type="button" class="btn peach" data-action="signup-apple">Apple ile giriş</button>
    <button type="button" class="btn peach" data-action="signup-google">Google ile giriş</button>
    <button type="button" class="text-btn" data-action="home">Vazgeç</button>
  </section>`;
}

function codeHTML() {
  return `<section class="screen" data-testid="code">
    <p class="eyebrow">E-posta</p>
    <h1>Kodu yaz</h1>
    <p>Bu denemede e-posta gitmez. Kodun: <strong>${esc(state.mockCode)}</strong></p>
    <form id="code-form">
      <label for="code">6 rakam</label>
      <input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" value="${esc(state.draftCode || "")}">
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn">Onayla</button>
    </form>
    <button type="button" class="text-btn" data-action="signup-back">Geri</button>
  </section>`;
}

function colorSwatches() {
  const current = state.draftColor || "mavi";
  const buttons = PLAYER_COLORS.map((item) => `<button type="button" class="swatch ${item.id === current ? "on" : ""}" data-action="pick-color" data-color="${item.id}" style="background:${item.hex}" aria-label="${esc(item.name)}" aria-pressed="${item.id === current}"></button>`).join("");
  return `<div class="swatches"><p>Rengin</p><div class="swatch-row">${buttons}</div></div>`;
}

function nickHTML() {
  const guest = state.profileSlot === 1;
  return `<section class="screen" data-testid="nick">
    <p class="eyebrow">${guest ? "Oyuncu 2" : "Rumuz"}</p>
    <h1>Rumuzunu seç</h1>
    <p>3 ile 15 harf veya rakam. Boşluk yok. Bu ad oyunda görünür.</p>
    <form id="nick-form">
      <div class="nick-pick">
        <div class="nick-field">
          <label for="nick">Rumuz</label>
          <input id="nick" type="text" maxlength="15" autocomplete="off" value="${esc(state.draftNick || "")}"${colorById(state.draftColor) ? ` style="color:${colorById(state.draftColor).hex}"` : ""}>
        </div>
        ${guest ? "" : colorSwatches()}
      </div>
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn">Devam</button>
    </form>
    <button type="button" class="text-btn" data-action="profile-back">Vazgeç</button>
  </section>`;
}

function profileHTML() {
  const guest = state.profileSlot === 1;
  const rows = TRAITS.map((trait) => `<div class="field on">
      ${trait.type === "chips"
        ? `<span class="field-label" id="label-${trait.id}">${esc(fieldLabel(trait))}</span>`
        : `<label for="f-${trait.id}">${esc(fieldLabel(trait))}</label>`}
      ${fieldControl(trait, state.draftValues[trait.id] || "")}
    </div>`).join("");
  return `<section class="screen" data-testid="profile">
    ${state.profileReturn === "round" ? stageHTML(["Eşleşme"]) : ""}
    <p class="eyebrow">${guest ? "Oyuncu 2" : esc(state.draftNick || "Rumuz")}</p>
    <h1>${guest ? "Oyuncu 2 özellikleri" : "Özelliklerini yaz"}</h1>
    <p>Rumuzun: <strong>${esc(state.draftNick || "")}</strong>. Cinsiyet, yaş, şehir, medeni durum ve ne aradığın gerekli. Diğerleri isteğe bağlı. Doldurduğun her özellik oyunda bir kutu olur.</p>
    <form id="profile-form">
      ${rows}
      <div class="field">
        <span class="field-label">Fotoğraf (isteğe bağlı)</span>
        <p class="fine">Fotoğraf bu denemede yüklenmez.</p>
      </div>
      <label class="check">
        <input type="checkbox" id="adult" ${state.draftAdult ? "checked" : ""}>
        <span>18 yaşından büyük olduğumu belirtiyorum. Bu bir kimlik doğrulaması değildir.</span>
      </label>
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn">Kaydet</button>
    </form>
    <button type="button" class="text-btn" data-action="profile-back">Vazgeç</button>
  </section>`;
}

function fieldControl(trait, value) {
  if (trait.type === "chips") {
    const picked = new Set(canonicalLooking(value).split(", ").filter(Boolean));
    const chips = LOOKING.map((name) => `<button type="button" class="chip ${picked.has(name) ? "on" : ""}" data-action="toggle-looking" data-looking="${esc(name)}" aria-pressed="${picked.has(name)}">${esc(name)}</button>`).join("");
    return `<div class="chips" role="group" aria-labelledby="label-${trait.id}">${chips}</div>`;
  }
  if (trait.type === "meslek") {
    const selected = MESLEK_OPTIONS.includes(value) ? value : "";
    const options = [`<option value="">Seç</option>`].concat(
      trait.options.map((option) => `<option value="${esc(option)}" ${option === selected ? "selected" : ""}>${esc(option)}</option>`),
    );
    const extra = selected === "Diğer"
      ? `<input id="meslek-other" type="text" maxlength="40" aria-label="Diğer meslek" placeholder="Mesleğini yaz" value="${esc(state.draftMeslekOther || "")}" autocomplete="off">`
      : "";
    return `<select id="f-${trait.id}" data-field="${trait.id}">${options.join("")}</select>${extra}`;
  }
  if (trait.type === "select") {
    const options = [`<option value="">Seç</option>`].concat(
      trait.options.map((option) => `<option value="${esc(option)}" ${option === value ? "selected" : ""}>${esc(option)}</option>`),
    );
    return `<select id="f-${trait.id}" data-field="${trait.id}">${options.join("")}</select>`;
  }
  const max = trait.max || 40;
  return `<input id="f-${trait.id}" data-field="${trait.id}" type="text" maxlength="${max}" placeholder="${esc(trait.placeholder || "")}" value="${esc(value)}" autocomplete="off">`;
}

function passHTML() {
  const pass = state.pass || {};
  return `<section class="screen center pass-screen" data-testid="pass">
    ${stageHTML(["Eşleşme", `Tur ${state.round}`])}
    <p class="pass-kicker">Sıra</p>
    <h1>${esc(pass.title || "")}</h1>
    <p class="pass-body">${esc(pass.body || "")}</p>
    <button type="button" class="btn" data-action="pass-ready">${esc(pass.button || "Hazırım")}</button>
    <button type="button" class="text-btn" data-action="ask-quit">Oyundan çık</button>
    ${quitBox()}
  </section>`;
}

function gameHTML() {
  const left = Math.max(0, state.budget - state.guesses.length);
  const seconds = state.inputEnabled ? timeLeft() : timeLeft() || CONFIG.turnSeconds;
  const low = state.inputEnabled && seconds <= 10;
  const colors = keyColors(state.guesses);
  const keysOn = state.inputEnabled && !state.thinking;
  const typing = !state.players.some((player) => player.solved) && state.inputEnabled && left > 0;
  const boardRows = state.guesses.length + (typing ? 1 : 0);
  return `<section class="screen screen-game kb-bottom-mode" data-testid="game">
    <header class="playbar">
      ${state.turnHint ? `<p class="turn-toast" role="status">${esc(state.turnHint)}</p>` : ""}
      <div class="play-people">
        ${playerChip(0)}
        ${playerChip(1)}
      </div>
      <div class="play-mid" aria-live="polite">${emojiBubblesHTML()}</div>
      <div class="play-tools">
        <span class="guess-count">${left}/${state.budget}</span>
        <strong id="timer" class="timer ${low ? "low" : ""}">${seconds}</strong>
        <button type="button" class="icon-btn" data-action="toggle-emoji" aria-label="Emoji" aria-expanded="${state.emojiOpen}">☺</button>
        <button type="button" class="icon-btn" data-action="toggle-help" aria-label="Nasıl oynanır" aria-expanded="${state.helpOpen}">?</button>
        <button type="button" class="icon-btn" data-action="ask-quit" aria-label="Çık">×</button>
      </div>
    </header>
    <p id="timer-sr" class="sr" aria-live="polite"></p>
    <p id="notice" class="sr" role="status">${esc(state.notice)}</p>
    <div class="play-body ${state.length >= 8 ? "thin-side" : ""}">
      <div class="play-main" style="--cols:${state.length || 5}; --rows:${boardRows}">
        <div class="board-fit">
          ${secretRowHTML()}
          <div class="guess-list" data-testid="guesses">${boardHTML()}</div>
        </div>
      </div>
      ${traitColumnHTML()}
    </div>
    <div class="dock">
      ${state.shake && state.notice ? `<p class="guess-toast" role="status">${esc(state.notice)}</p>` : ""}
      ${keysOn && !state.players[state.turn]?.ai ? `<button type="button" class="pass-pill" data-action="pass-guess">Pas geç</button>` : ""}
      ${bottomKeyboardHTML(colors, keysOn)}
    </div>
    ${state.emojiOpen ? emojiPanel() : ""}
    ${state.helpOpen ? helpPanel() : ""}
    ${state.traitTip ? traitSheetHTML() : ""}
    ${state.mascotNote ? `<div class="mascot-note" role="status"><img src="${MASCOT_SRC}" alt="Laf Olur maskotu"><p>${esc(state.mascotNote)}</p></div>` : ""}
    ${quitBox()}
  </section>`;
}

function playerChip(index) {
  const player = state.players[index];
  if (!player) return "";
  const active = state.turn === index;
  return `<div class="nick-row ${active ? "active" : "idle"}">
    <span class="nick-wrap">
      <button type="button" class="nick" data-action="open-traits" data-who="${index}"${colorAttr(player)}>${esc(player.label)}${player.ai ? ` <span class="ai-level">${esc(aiLevelById(state.aiLevel).name)}</span>` : ""}</button>
    </span>
  </div>`;
}

const SHORT_TRAIT = {
  cinsiyet: ["Cinsiyet", "Cins"],
  yas: ["Yaş", "Yaş"],
  medeni: ["Medeni", "Med"],
  boy: ["Boy", "Boy"],
  kilo: ["Kilo", "Kilo"],
  sehir: ["Şehir", "Şeh"],
  meslek: ["Meslek", "Mes"],
  cocuk: ["Çocuk", "Çoc"],
  burc: ["Burç", "Burç"],
  renk: ["Renk", "Renk"],
  yemek: ["Yemek", "Yem"],
  hobi: ["Hobi", "Hobi"],
  kitap: ["Kitap", "Kit"],
  muzik: ["Müzik", "Müz"],
  film: ["Film", "Film"],
  arayis: ["Arıyor", "Arı"],
  cumle: ["Cümle", "Cüm"],
};

function shortTrait(id, length) {
  const pair = SHORT_TRAIT[id];
  if (!pair) return traitLabel(id);
  return length >= 8 ? pair[1] : pair[0];
}

function traitColumnHTML() {
  const groups = state.players.map((player, index) => {
    if (!player?.profile?.order?.length) return "";
    const opened = new Set(player.opened || []);
    const rows = player.profile.order.map((id, n) => {
      const open = opened.has(n);
      const value = String(player.profile.values?.[id] || "");
      const title = open ? `${traitLabel(id)}: ${value}` : traitLabel(id);
      const body = open
        ? `<span class="trait-copy"><b class="trait-cat">${esc(traitLabel(id))}</b><em class="trait-val">${esc(value)}</em></span>`
        : `<span>${esc(shortTrait(id, state.length))}</span>`;
      return `<button type="button" class="trait-box${open ? " open" : ""}" data-action="open-traits" data-who="${index}" title="${esc(title)}">
        <i class="mark" aria-hidden="true">${open ? "✓" : ""}</i>${body}
      </button>`;
    }).join("");
    const level = player.ai ? ` <span class="ai-level">${esc(aiLevelById(state.aiLevel).name)}</span>` : "";
    return `<div class="trait-group"><h3${colorAttr(player)}>${esc(player.label)}${level}</h3><div class="trait-list">${rows}</div></div>`;
  }).join("");
  return `<aside class="trait-col" data-testid="trait-col" aria-label="Kutular">${groups}</aside>`;
}

function emojiBubblesHTML() {
  return (state.bubbles || [])
    .map((item) => `<span class="emoji-bubble" data-bubble="${item.id}" role="status">${item.emoji}</span>`)
    .join("");
}

function giftSVG(open) {
  const fill = open ? "#2F5D8C" : "none";
  const lid = open ? "#FFDCCB" : "none";
  const ribbon = open ? "#FFDCCB" : "#2F5D8C";
  return `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.2" y="6.4" width="11.6" height="7.6" rx="1" fill="${fill}" stroke="#2F5D8C" stroke-width="1.3"/><rect x="1.5" y="4.3" width="13" height="2.5" rx="0.7" fill="${lid}" stroke="#2F5D8C" stroke-width="1.2"/><path d="M8 4.3v9.7" stroke="${ribbon}" stroke-width="1.2"/></svg>`;
}

function traitLine(rival) {
  const total = rival?.profile?.order?.length || CONFIG.boxCount;
  const open = openedCount(rival);
  const body = state.traitsOpen ? traitPanel(rival) : "";
  return `<div class="trait-fold">
    <button type="button" class="trait-line" data-action="toggle-traits" aria-expanded="${state.traitsOpen}">
      Açılan özellikler: ${open} / ${total}
    </button>
    ${body}
  </div>`;
}

function traitPanel(rival) {
  const order = rival?.profile?.order || [];
  const opened = new Set(rival?.opened || []);
  const items = order.map((id, index) => {
    if (!opened.has(index)) return `<li>${index + 1}. kutu kapalı</li>`;
    return `<li><strong>${index + 1}. ${esc(traitLabel(id))}:</strong> ${esc(rival.profile.values[id])}</li>`;
  }).join("");
  const who = rival?.ai ? "Yapay zekâ" : rival?.label;
  return `<div class="trait-panel"><p>${esc(who)} hakkında açılanlar</p><ul class="plain">${items}</ul></div>`;
}

function revealHTML() {
  const unlock = state.reveal;
  return `<section class="surprise" data-testid="reveal" data-action="skip-reveal">
    ${stageHTML(["Eşleşme", `Tur ${state.round}`, "Sonuç"])}
    <div class="surprise-stage">
      <div class="mascot" aria-hidden="true">
        <img class="reveal-maskot" src="data:image/png;base64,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" alt="">
      </div>
      <div class="gift" aria-hidden="true">
        <div class="gift-lid"></div>
        <div class="gift-box"></div>
      </div>
      <div class="puff" aria-hidden="true"></div>
      <div class="confetti" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--i:${i}"></i>`).join("")}</div>
      ${state.aiBoxNote ? `<p class="lead">${esc(state.aiBoxNote)}</p>` : ""}
      <p class="trait-pop">${esc(revealPhrase(unlock))}</p>
      <button type="button" class="btn" data-action="reveal-next">Devam</button>
    </div>
  </section>`;
}

function boxesHTML() {
  const winner = state.boxPicker;
  const rival = state.players[1 - winner];
  const order = rival?.profile?.order || [];
  const opened = new Set(rival?.opened || []);
  const boxes = order.map((id, index) => {
    if (opened.has(index)) {
      return `<div class="mini-box open"><span>${index + 1}</span><strong>${esc(traitLabel(id))}</strong><em>${esc(rival.profile.values[id])}</em></div>`;
    }
    return `<button type="button" class="mini-box" data-action="pick-box" data-n="${index}"><span>${index + 1}</span><strong>Kapalı</strong></button>`;
  }).join("");
  return `<section class="screen" data-testid="boxes">
    ${stageHTML(["Eşleşme", `Tur ${state.round}`])}
    <p class="progress">${esc(progressLine(winner))}</p>
    <p class="lead">Tebrikler! Kelimeyi buldun. Rakibinin bir kutusunu seç ve aç.</p>
    <div class="box-row">${boxes}</div>
  </section>`;
}

function roundHeadline() {
  const winner = state.players.find((player) => player.solved);
  if (!winner) return "Kimse bulamadı";
  if (winner.ai) return "Yapay zekâ kelimeyi buldu";
  if (winner === state.players[0]) return "Sen buldun!";
  return `${winner.label} buldu`;
}

const REVEAL_LABEL = {
  cinsiyet: ["Cinsiyetin", "Cinsiyeti"],
  yas: ["Yaşın", "Yaşı"],
  sehir: ["Şehrin", "Şehri"],
  medeni: ["Medeni durumun", "Medeni durumu"],
  arayis: ["Aradığın", "Aradığı"],
  boy: ["Boyun", "Boyu"],
  kilo: ["Kilon", "Kilosu"],
  meslek: ["Mesleğin", "Mesleği"],
  cocuk: ["Çocuk durumun", "Çocuk durumu"],
  burc: ["Burcun", "Burcu"],
  renk: ["Favori rengin", "Favori rengi"],
  yemek: ["Yemeğin", "Yemeği"],
  hobi: ["Hobin", "Hobisi"],
  kitap: ["Kitabın", "Kitabı"],
  muzik: ["Müziğin", "Müziği"],
  film: ["Filmin", "Filmi"],
  cumle: ["Kendini anlatışın", "Kendini anlatışı"],
};

function revealLabel(id, mine) {
  const pair = REVEAL_LABEL[id];
  if (!pair) return traitLabel(id);
  return mine ? pair[0] : pair[1];
}

function revealPhrase(unlock) {
  if (!unlock?.traitId) return "";
  const target = state.players[1 - unlock.solver];
  const mine = target === state.players[0];
  return `${revealLabel(unlock.traitId, mine)}: “${unlock.value || ""}”`;
}

function boxSentence() {
  const winner = state.players.find((player) => player.solved);
  const unlock = state.justUnlocked;
  if (!winner) return "Yeni kelime geliyor.";
  if (!unlock) return "Açılacak kutu kalmamıştı.";
  const target = state.players.find((player) => player !== winner);
  const mine = target === state.players[0];
  const phrase = revealPhrase(unlock);
  if (winner === state.players[0]) {
    return mine ? `Bir kutunu açtın. ${phrase}` : `Bir kutusunu açtın. ${phrase}`;
  }
  const who = winner.ai ? "Yapay zekâ" : winner.label;
  return mine ? `${who} bir kutunu açtı. ${phrase}` : `${who} bir kutusunu açtı. ${phrase}`;
}

function meaningLine(word) {
  const text = meaningOf(word);
  if (!text) return "";
  return `<p class="round-meaning">${esc(word)}: ${esc(text)}</p>`;
}

function roundHTML() {
  return `<section class="screen round-screen" data-testid="round">
    <h1>${esc(roundHeadline())}</h1>
    <p class="round-word">${esc(state.secret)}</p>
    ${meaningLine(state.secret)}
    ${scoreLinesHTML()}
    ${scoreStackHTML()}
    <p class="lead">${esc(boxSentence())}</p>
    <button type="button" class="btn" data-action="continue-yes" data-testid="continue">Devam</button>
    <button type="button" class="text-btn" data-action="continue-no">Oyunu bitir</button>
    ${quitBox()}
  </section>`;
}

function continueHTML() {
  const player = state.players[state.askPlayer];
  return `<section class="screen" data-testid="continue">
    ${stageHTML(["Eşleşme", `Tur ${state.round}`, "Sonuç"])}
    <p class="eyebrow">${esc(player?.label || "")}</p>
    <h1>Devam edelim mi?</h1>
    <p class="progress">${esc(progressLine(state.askPlayer))}</p>
    <p>Yeni bir kelime gelecek. İkiniz de devam derseniz oyun sürer.</p>
    <button type="button" class="btn" data-action="continue-yes">Devam</button>
    <button type="button" class="text-btn" data-action="continue-no">Oyunu bitir</button>
  </section>`;
}

function resultHeadline() {
  const mine = openedCount(state.players[1]);
  const theirs = openedCount(state.players[0]);
  if (mine === theirs) return "Berabere";
  if (mine > theirs) return state.mode === "ai" ? "Kazandın!" : `${state.players[0]?.label || "Oyuncu 1"} kazandı!`;
  return state.mode === "ai" ? "Yapay zekâ kazandı" : `${state.players[1]?.label || "Oyuncu 2"} kazandı!`;
}

function boxProgress(playerIndex) {
  const target = state.players[1 - playerIndex];
  const total = Math.max(0, boxTotal(target));
  const open = openedCount(target);
  const pct = total ? Math.round((open / total) * 100) : 0;
  return `<div class="box-progress">
    <p>Açılan kutu: ${open} / ${total}</p>
    <span class="box-bar" role="img" aria-label="${open} / ${total}"><i style="width:${pct}%"></i></span>
  </div>`;
}

function scoreLinesHTML() {
  const parts = state.scoreParts;
  if (!parts) return "";
  const sum = parts.word + parts.early + parts.streakBonus;
  return `<ul class="score-lines" data-testid="score-lines">
    <li>+${parts.word} kelime</li>
    <li>+${parts.early} önce buldun</li>
    <li>+${parts.streakBonus} seri</li>
    <li class="total">Toplam: ${sum}</li>
  </ul>`;
}

function scoreStackHTML() {
  const left = state.players[0];
  const right = state.players[1];
  if (!left || !right) return "";
  return `<div class="score-stack" data-testid="score">
    <div class="score-person">
      <p class="score-name"${colorAttr(left)}>${esc(left.label)}</p>
      ${boxProgress(0)}
      <div class="pills">${traitPills(left)}</div>
    </div>
    <div class="score-person">
      <p class="score-name"${colorAttr(right)}>${esc(right.label)}</p>
      ${boxProgress(1)}
      <div class="pills">${traitPills(right)}</div>
    </div>
  </div>`;
}

function solveHTML() {
  return `<section class="screen" data-testid="solve">
    <h1>${esc(roundHeadline())}</h1>
    <p class="round-word solve-word">${esc(state.secret)}</p>
    ${meaningLine(state.secret)}
    ${scoreLinesHTML()}
    ${scoreStackHTML()}
    <button type="button" class="btn" data-action="solve-next">Devam</button>
  </section>`;
}

function traitPills(player) {
  const order = player?.profile?.order || [];
  const values = player?.profile?.values || {};
  const opened = player?.opened || [];
  if (!opened.length) return `<span class="pill quiet">Henüz yok</span>`;
  return opened.map((index) => {
    const id = order[index];
    if (!id) return "";
    const mine = player === state.players[0];
    return `<span class="pill">${esc(revealLabel(id, mine))}: ${esc(values[id] || "")}</span>`;
  }).join("");
}

function scoreLineHTML() {
  return scoreStackHTML();
}

function personCard(index) {
  const player = state.players[index];
  if (!player) return "";
  const initial = [...(player.label || "?")][0] || "?";
  return `<article class="card person-card">
    <div class="person-head">
      <span class="avatar ${index === 0 ? "me" : "them"}">${esc(initial)}</span>
      <h2>${esc(aboutWhom(player.label))}</h2>
    </div>
    ${openedList(player)}
  </article>`;
}

// Phone verification is planned later for "Tanışmak ister misin?".
// This prototype does not send SMS or check a phone number.
function finaleHTML() {
  const ai = state.mode === "ai";
  const answered = state.meet[0] !== null && state.meet[1] !== null;
  const asking = !ai && anyBoxOpened() && state.finalePhase === "ask" && !answered;
  let extra = "";
  if (ai) {
    extra = `<p class="banner">Yapay zekâ gerçek bir kişi değil. Onunla tanışamazsın.</p>`;
  } else if (!anyBoxOpened()) {
    extra = `<p>Kutu açılmadığı için tanışma sorusu yok.</p>`;
  } else if (asking) {
    const player = state.players[state.askPlayer];
    extra = `<div class="card ask-card" data-testid="ask">
      <p class="eyebrow">${esc(player?.label || "")}</p>
      <h2>Tanışmak ister misin?</h2>
      <p>İkiniz de evet derse eşleşirsiniz. Cevabın, diğeri seçene kadar gizli kalır.</p>
      <button type="button" class="btn" data-action="meet" data-yes="1">Evet</button>
      <button type="button" class="btn peach" data-action="meet" data-yes="0">Şimdi değil</button>
    </div>`;
  } else if (answered) {
    extra = state.meet[0] && state.meet[1]
      ? `<p class="banner">İkiniz de evet dediniz. Eşleştiniz.</p><p class="legal">İsim, fotoğraf ve iletişim bilgisi paylaşılmaz. Bu denemede sohbet yok.</p>`
      : `<p class="banner">Eşleşme olmadı. İkinizin de evet demesi gerekir.</p>`;
  }
  return `<section class="screen" data-testid="finale">
    <h1>${esc(resultHeadline())}</h1>
    ${scoreLineHTML()}
    ${personCard(1)}
    ${extra}
    ${personCard(0)}
    <button type="button" class="btn" data-action="replay">Tekrar oyna</button>
    <button type="button" class="btn peach" data-action="home">Ana sayfa</button>
  </section>`;
}

function aboutWhom(label) {
  if (label === "Yapay zekâ") return "Yapay zekâ hakkında açılan";
  return `${label} hakkında açılan`;
}

function bothTraits() {
  return state.players.map((player) => `<div class="card"><h2>${esc(aboutWhom(player.label))}</h2>${openedList(player)}</div>`).join("");
}

function openedList(player) {
  const ids = (player.opened || []).map((index) => player.profile.order[index]);
  if (!ids.length) return `<p class="fine">Açılan kutu yok.</p>`;
  return `<ul class="plain">${ids.map((id, index) => `<li><strong>${esc(traitLabel(id))}:</strong> ${esc(player.profile.values[id])}</li>`).join("")}</ul>`;
}

function boxTotal(player) {
  return player?.profile?.order?.length || CONFIG.boxCount;
}

function progressLine(viewer) {
  const mine = state.players[0];
  const theirs = state.players[1];
  const you = state.mode === "ai" ? theirs : state.players[1 - viewer];
  const rival = state.mode === "ai" ? mine : state.players[viewer];
  const youOpen = you ? openedCount(you) : 0;
  const rivalOpen = rival ? openedCount(rival) : 0;
  return `Açılan kutular: Sen ${youOpen}/${you ? boxTotal(you) : CONFIG.boxCount} · Rakip ${rivalOpen}/${rival ? boxTotal(rival) : CONFIG.boxCount}`;
}

function allBoxesOpened() {
  return state.players.some((player) => {
    const total = boxTotal(player);
    return total > 0 && openedCount(player) >= total;
  });
}

function anyBoxOpened() {
  return state.players.some((player) => openedCount(player) > 0);
}

function quitBox() {
  if (!state.confirmQuit) return "";
  return `<div class="modal"><div class="card">
    <h2>Oyundan çıkılsın mı?</h2>
    <p>Çıkınca bu oyun kapanır.</p>
    <button type="button" class="btn" data-action="quit-yes">Çık</button>
    <button type="button" class="btn peach" data-action="quit-no">Vazgeç</button>
  </div></div>`;
}

function tile(letter, mark, typed, index) {
  const name = letter ? `${letter}. ${mark ? COLOR_NAME[mark] : "henüz bakılmadı"}` : "boş";
  const picked = typed && index === state.cursor;
  const pick = typed ? ` data-action="pick-slot" data-i="${index}"` : "";
  return `<div class="tile ${mark || ""} ${letter ? "filled" : ""} ${picked ? "picked" : ""}"${typed ? ` data-typed="1"` : ""}${pick} role="img" aria-label="${esc(name)}">${esc(letter || "")}</div>`;
}

function keyButton(ch, colors) {
  const mark = colors[ch] || "";
  return `<button type="button" class="key ${mark}" data-action="key" data-key="${ch}" aria-label="${esc(ch)}${mark ? `. ${COLOR_NAME[mark]}` : ""}">${ch}</button>`;
}

function bottomKeyboardHTML(colors, enabled) {
  const layout = state.settings?.layout === "f" ? KEYBOARD_F : KEYBOARD_Q;
  const row = (keys) => `<div class="kb-row">${keys.map((ch) => keyButton(ch, colors)).join("")}</div>`;
  return `<div class="kb kb-bottom ${enabled ? "" : "disabled"}" data-testid="keyboard">
    ${row(layout[0])}
    ${row(layout[1])}
    ${row(layout[2])}
    <div class="kb-row kb-actions">
      <button type="button" class="key sil action" data-action="key" data-key="SIL" aria-label="Sil">Sil</button>
      <button type="button" class="key gir action" data-action="key" data-key="GIR">Gönder</button>
    </div>
  </div>`;
}

function helpPanel() {
  const me = state.players[0]?.label || "Sen";
  const them = state.players[1]?.label || "Rakip";
  return `<div class="pop help" data-testid="help">
    <p><b>Mavi isim</b> sırası olandır. Soluk isim bekler.</p>
    <p><i class="who who-me">S</i> ${esc(me)} tahmini. <i class="who who-them">R</i> ${esc(them)} tahmini.</p>
    <p><span class="tile dogru mini">A</span> Harf doğru, yeri de doğru.</p>
    <p><span class="tile yanlis mini">B</span> Harf kelimede var ama yeri yanlış.</p>
    <p><span class="tile yok mini">C</span> Bu harf kelimede yok.</p>
    <p>İsme dokununca açılan özellikler görünür. Kelimeyi bulan rakibin bir kutusunu açar. Bütün kutular açılınca veya Oyunu bitir denince oyun biter.</p>
    <button type="button" class="btn" data-action="close-pop">Kapat</button>
  </div>`;
}

function traitSheetHTML() {
  const player = state.players[state.traitTip?.who];
  if (!player) return "";
  const order = player.profile?.order || [];
  const opened = new Set(player.opened || []);
  const items = order.map((id, index) => {
    if (!opened.has(index)) return `<li>${index + 1}. Kapalı</li>`;
    return `<li><strong>${esc(traitLabel(id))}:</strong> ${esc(player.profile.values[id])}</li>`;
  }).join("");
  const rival = state.traitTip?.who === 1;
  const tools = rival ? `<div class="sheet-tools">
      <button type="button" class="btn peach" data-action="rival-add">Ekle</button>
      <button type="button" class="btn peach" data-action="rival-block">Engelle</button>
      <button type="button" class="btn peach" data-action="rival-report">Şikayet et</button>
      <button type="button" class="text-btn" data-action="rival-remove">Sil</button>
    </div>` : "";
  return `<div class="pop sheet" data-testid="trait-tip">
    <p>${esc(aboutWhom(player.label))}</p>
    <ul class="plain">${items || "<li>Kapalı</li>"}</ul>
    ${tools}
    <button type="button" class="btn" data-action="close-pop">Kapat</button>
  </div>`;
}

function plainLetters(letters, marks, typed) {
  return letters.map((letter, index) => {
    const mark = marks ? marks[index] : "";
    return `<b class="gl ${mark || ""}"${typed ? ` data-typed="1"` : ""}>${esc(letter || "")}</b>`;
  }).join("");
}

function whoMarker(by) {
  const player = state.players[by];
  const mine = by === 0;
  const initial = [...(player?.label || "?")][0] || "?";
  return `<i class="who ${mine ? "who-me" : "who-them"}" title="${esc(player?.label || "")}">${esc(initial)}</i>`;
}

function secretRowHTML() {
  const length = state.length || 5;
  const found = Array(length).fill("");
  const marks = Array(length).fill("");
  for (const guess of state.guesses) {
    if (!guess.word || !guess.marks) continue;
    const letters = chars(guess.word);
    guess.marks.forEach((mark, index) => {
      if (mark === "dogru") {
        found[index] = letters[index];
        marks[index] = "dogru";
      }
    });
  }
  const secretLetters = chars(state.secret || "");
  const reveal = state.secretReveal || 0;
  for (let index = 0; index < reveal && index < length; index += 1) {
    found[index] = secretLetters[index] || "";
    marks[index] = "dogru";
  }
  const cells = found.map((letter, index) => {
    const html = tile(letter, marks[index]);
    return reveal > 0 && index === reveal - 1 ? html.replace('class="tile', 'class="tile flip') : html;
  }).join("");
  const meaning = reveal > 0 ? meaningOf(state.secret) : "";
  return `<div class="secret-block">
    <div class="secret-slot">
      <p class="secret-label">Gizli kelime</p>
      <div class="row secret-row" style="--cols:${length}" aria-label="Gizli kelime">${cells}</div>
      ${meaning ? `<p class="board-meaning">${esc(state.secret)}: ${esc(meaning)}</p>` : ""}
    </div>
    <div class="secret-rule" aria-hidden="true"></div>
  </div>`;
}

function boardHTML() {
  const length = state.length || 5;
  const rows = state.guesses.map((guess, index) => {
    const fresh = index === state.guesses.length - 1 ? " fresh" : "";
    if (guess.timeout || guess.pass) {
      const label = guess.pass ? "Pas" : "Süre bitti";
      return `<div class="g-row${fresh}">${whoMarker(guess.by ?? 0)}<span class="g-tiles g-timeout" style="--cols:${length}">${label}</span></div>`;
    }
    const letters = chars(guess.word || "");
    const flipping = state.guessFlip && index === state.guesses.length - 1;
    const tiles = letters.map((letter, i) => {
      const html = tile(letter, guess.marks[i]);
      return flipping ? html.replace('class="tile', 'class="tile flip') : html;
    }).join("");
    return `<div class="g-row${fresh}">${whoMarker(guess.by ?? 0)}<span class="g-tiles" style="--cols:${length}">${tiles}</span></div>`;
  });
  const remaining = Math.max(0, state.budget - state.guesses.length);
  const solved = state.players.some((player) => player.solved);
  if (!solved && state.inputEnabled && remaining > 0) {
    const cells = Array.from({ length }, (_, index) => state.slots?.[index] || "");
    const showClear = cells.some(Boolean);
    rows.push(`<div class="g-row current ${state.shake ? "shake" : ""}">${whoMarker(state.turn)}<span class="g-tiles" style="--cols:${length}">${cells.map((letter, index) => tile(letter, "", true, index)).join("")}</span><button type="button" class="clear-row${showClear ? "" : " is-hidden"}" data-action="clear-row" aria-label="Hepsini sil">✕</button></div>`);
  }
  return rows.join("");
}

function emojiPanel() {
  const buttons = EMOJIS.map((emoji) => `<button type="button" class="emoji ${state.sentFlash === emoji ? "sent" : ""}" data-action="emoji" data-emoji="${emoji}" aria-label="Emoji gönder ${emoji}">${emoji}</button>`).join("");
  const sent = state.sentFlash ? `<p class="emoji-sent">Gönderildi ${state.sentFlash}</p>` : "";
  return `<div class="emoji-panel" data-testid="emoji-bar"><p>Bir emoji seç</p>${sent}<div class="emoji-row">${buttons}</div></div>`;
}

function winnerLine(label) {
  if (label === "Sen") return "Sen kelimeyi buldun.";
  if (label === "Yapay zekâ") return "Yapay zekâ kelimeyi buldu.";
  return `${label} kelimeyi buldu.`;
}

function actorLine(label) {
  if (label === "Sen") return "Sen açtın.";
  if (label === "Yapay zekâ") return "Yapay zekâ açtı.";
  return `${label} açtı.`;
}

function paintTyped() {
  const tiles = document.querySelectorAll("[data-typed='1']");
  if (!tiles.length) {
    render();
    return;
  }
  tiles.forEach((el, index) => {
    const letter = state.slots?.[index] || "";
    el.textContent = letter;
    el.classList.toggle("filled", Boolean(letter));
    el.classList.toggle("picked", index === state.cursor);
  });
  document.querySelector(".g-row.current")?.classList.remove("shake");
  document.querySelector(".clear-row")?.classList.toggle("is-hidden", !(state.slots || []).some(Boolean));
  const notice = document.getElementById("notice");
  if (notice && !state.notice) notice.textContent = "";
  if (!state.shake || !state.notice) {
    clearTimeout(guessToastTimer);
    document.querySelector(".guess-toast")?.remove();
  }
}

let guessToastTimer = 0;
function scheduleGuessToastHide() {
  clearTimeout(guessToastTimer);
  guessToastTimer = setTimeout(() => {
    if (!state.shake) return;
    state.shake = false;
    state.notice = "";
    document.querySelector(".guess-toast")?.remove();
    document.querySelector(".g-row.current")?.classList.remove("shake");
    const notice = document.getElementById("notice");
    if (notice) notice.textContent = "";
  }, 2200);
}

function resetSlots() {
  state.slots = Array.from({ length: state.length || 0 }, () => "");
  state.cursor = -1;
  state.typed = "";
}

function clearRow() {
  if (state.confirmQuit || !state.inputEnabled || state.screen !== "game") return;
  if (!Array.isArray(state.slots) || !state.slots.some(Boolean)) return;
  state.slots = state.slots.map(() => "");
  state.cursor = -1;
  state.typed = "";
  state.notice = "";
  state.shake = false;
  playClear();
  buzz();
  paintTyped();
}

function typedWord() {
  const slots = state.slots || [];
  if (!slots.length || slots.some((ch) => !ch)) return slots.filter(Boolean).join("");
  return slots.join("");
}

function profileReady(profile) {
  if (!profileComplete(profile)) return false;
  return Boolean(checkNick(profile.nick || "").nick);
}

function showTurnHint() {
  state.turnHint = state.mode === "ai"
    ? (state.turn === 0 ? "Sıra sende" : "Sıra rakipte")
    : "Sıra sende";
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    state.turnHint = "";
    document.querySelector(".turn-toast")?.remove();
  }, 2200);
}

function showBubble(who, emoji) {
  const id = bubbleSerial;
  bubbleSerial += 1;
  state.bubbles.push({ id, who, emoji });
  setTimeout(() => {
    state.bubbles = state.bubbles.filter((item) => item.id !== id);
    document.querySelector(`[data-bubble="${id}"]`)?.remove();
  }, 2500);
}

function buzz() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(20);
}

function dealBoxes() {
  for (const player of state.players) {
    const full = player.fullProfile || player.profile;
    if (!full?.order?.length) continue;
    player.fullProfile = full;
    player.profile = pickGameTraits(full);
    player.opened = [];
    player.solved = false;
  }
  state.dealt = true;
}

function showPass(pass) {
  clearTimer();
  state.pass = pass;
  state.screen = "pass";
  state.inputEnabled = false;
  state.review = false;
  state.thinking = false;
  resetSlots();
  state.emojiOpen = false;
}

function openGuessScreen() {
  state.screen = "game";
  state.inputEnabled = true;
  state.review = false;
  state.thinking = false;
  resetSlots();
  state.shake = false;
  state.emojiOpen = false;
  showTurnHint();
  armTimer();
  rememberGame();
  render();
}

function rememberGame() {
  if (!state.mode) return;
  if (!state.gameId) state.gameId = `g${Date.now()}`;
  const games = loadGames().filter((game) => game.id !== state.gameId);
  games.unshift({
    id: state.gameId,
    mode: state.mode,
    title: state.mode === "ai" ? "Yapay zekâ" : (state.players[1]?.label || "Aynı telefon"),
    note: `${state.length} harf`,
    yourTurn: state.turn === 0,
    status: "open",
  });
  saveGames(games.slice(0, 12));
}

function pickSystemWord(length) {
  const list = commonWords(length);
  const pool = list.length ? list : wordsOf(length);
  return pool[Math.floor(Math.random() * pool.length)];
}

function startRound() {
  if (!state.dealt) dealBoxes();
  state.secret = pickSystemWord(state.length);
  state.scoreLine = "";
  state.scoreColor = "";
  state.scoreParts = null;
  state.guesses = [];
  state.budget = CONFIG.guessesPerWord;
  state.roundUnlocks = [];
  state.justUnlocked = null;
  state.aiBoxNote = "";
  state.continueAnswers = [null, null];
  state.notice = "";
  state.traitsOpen = false;
  state.secretReveal = 0;
  clearTimeout(secretFlipTimer);
  clearTimeout(secretExitTimer);
  clearDust();
  for (const player of state.players) player.solved = false;
  const starter = state.round % 2 === 1 ? 0 : 1;
  state.turn = starter;
  if (state.players[starter].ai) {
    startAi();
    return;
  }
  if (state.mode === "human") {
    const who = state.players[starter];
    showPass({
      player: starter,
      next: "turn",
      title: who.label,
      body: `Telefonu ${who.label}'e ver. Sıra onda.`,
      button: `${who.label} hazır`,
    });
    render();
    return;
  }
  openGuessScreen();
}

// The solved word stays on the board with gold dust for about 3.5 seconds,
// then the result screen opens.
const MASCOT_SRC = "data:image/png;base64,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";
const SOLVED_BOARD_MS = 3500;
const UNSOLVED_BOARD_MS = 4500;

function holdSolvedBoard() {
  clearTimeout(secretFlipTimer);
  clearTimeout(secretExitTimer);
  clearContinueTimer();
  clearTimer();
  state.inputEnabled = false;
  state.secretReveal = (state.secret || "").length || state.length || 5;
  render();
  dustForFinder();
  const token = state.token;
  secretExitTimer = setTimeout(() => {
    if (state.token !== token || state.screen !== "game") return;
    showSolve();
  }, SOLVED_BOARD_MS);
}

// Nobody found the word: the answer and the mascot stay on the same board
// for about 4.5 seconds, then the next word starts on that board.
function holdUnsolvedBoard() {
  clearTimeout(secretFlipTimer);
  clearTimeout(secretExitTimer);
  clearContinueTimer();
  clearTimer();
  state.inputEnabled = false;
  state.secretReveal = (state.secret || "").length || state.length || 5;
  state.mascotNote = "Tahmin eden çıkmadı";
  render();
  const token = state.token;
  secretExitTimer = setTimeout(() => {
    if (state.token !== token || state.screen !== "game") return;
    state.mascotNote = "";
    if (allBoxesOpened()) {
      finishMatch();
      return;
    }
    state.round += 1;
    startRound();
  }, UNSOLVED_BOARD_MS);
}

function showSolve() {
  clearTimeout(secretFlipTimer);
  clearTimeout(secretExitTimer);
  clearContinueTimer();
  clearTimer();
  state.secretReveal = 0;
  state.inputEnabled = false;
  state.screen = "solve";
  awardWordScore();
  render();
  const winner = state.players.find((player) => player.solved);

}

function onSolveNext() {
  clearDust();
  const winner = state.players.findIndex((player) => player.solved);
  if (winner >= 0) {
    const closed = closedBoxIndexes(state.players[1 - winner]);
    if (closed.length === 0) {
      showRound();
      return;
    }
    if (state.players[winner].ai) {
      const pick = closed[Math.floor(Math.random() * closed.length)];
      const unlock = openBox(state, winner, pick);
      state.aiBoxNote = "";
      openReveal(unlock);
      return;
    }
    state.boxPicker = winner;
    state.screen = "boxes";
    render();
    return;
  }
  showRound();
}

function afterGuess() {
  clearTimer();
  state.inputEnabled = false;
  state.emojiOpen = false;
  if (roundOver(state)) {
    if (state.players.some((player) => player.solved)) {
      playChime();
      holdSolvedBoard();
      return;
    }
    holdUnsolvedBoard();
    return;
  }
  const next = nextTurnIndex(state, state.turn);
  state.turn = next;
  const message = state.notice;
  if (state.players[next].ai) {
    startAi();
    return;
  }
  if (state.mode === "human") {
    showPass({
      player: next,
      next: "turn",
      title: state.players[next].label,
      body: message,
      button: `${state.players[next].label} hazır`,
    });
    render();
    return;
  }
  openGuessScreen();
}

function openReveal(unlock) {
  state.reveal = unlock;
  state.screen = "reveal";
  clearTimeout(revealTimer);
  state.revealToken += 1;
  buzz();
  playBox();
  render();
  dustForBox(state.players.find((player) => player.solved)?.color);
}

function onChooseLength(n) {
  const length = Number(n);
  if (![5, 6, 7, 8].includes(length)) return;
  state.length = length;
  if (state.mode === "random" || state.mode === "fast") {
    state.screen = "soon";
    render();
    return;
  }
  state.screen = "matching";
  render();
}

function onMatchReady() {
  if (state.mode === "human" && !profileReady(state.players[1]?.profile)) {
    showPass({
      player: 1,
      next: "profile",
      title: "Oyuncu 2",
      body: "Telefonu Oyuncu 2'ye ver. Bütün özelliklerini yazacak.",
      button: "Oyuncu 2 hazır",
    });
    render();
    return;
  }
  startRound();
}

function onSubmit() {
  state.typed = typedWord();
  const result = commitGuess(state, state.typed, isValidWord);
  if (!result.ok) {
    render();
    scheduleGuessToastHide();
    return;
  }
  if (result.solved) {
    clearTimer();
    state.guessFlip = true;
    render();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    clearTimeout(guessFlipTimer);
    guessFlipTimer = setTimeout(() => {
      state.guessFlip = false;
      afterGuess();
    }, reduce ? 0 : 420);
    return;
  }
  afterGuess();
}

function onTimeout() {
  clearTimer();
  if (state.screen !== "game" || !state.inputEnabled) return;
  commitTimeout(state);
  afterGuess();
}

function onPassGuess() {
  if (state.confirmQuit || !state.inputEnabled || state.screen !== "game" || state.thinking) return;
  if (state.players[state.turn]?.ai) return;
  if (!commitPass(state).ok) return;
  afterGuess();
}

async function startAi() {
  const my = ++state.token;
  state.turn = 1;
  state.screen = "game";
  state.inputEnabled = false;
  state.review = false;
  state.thinking = true;
  state.typed = "";
  state.emojiOpen = false;
  clearTimer();
  state.deadline = Date.now() + CONFIG.turnSeconds * 1000;
  showTurnHint();
  rememberGame();
  render();
  const tick = setInterval(() => {
    const el = document.getElementById("timer");
    if (!el || state.token !== my) return;
    const left = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
    el.textContent = `${left}`;
    el.classList.toggle("low", left <= 10);
  }, 200);
  await sleep(50);
  if (state.token !== my) {
    clearInterval(tick);
    return;
  }
  const started = Date.now();
  const guess = chooseAiGuess({
    list: wordsOf(state.length),
    common: commonWords(state.length),
    opener: openerFor(state.length),
    guesses: state.guesses.filter((item) => item.word),
    level: state.aiLevel || "ebesi",
  });
  const span = CONFIG.aiThinkMaxMs - CONFIG.aiThinkMinMs;
  const wait = CONFIG.aiThinkMinMs + Math.floor(Math.random() * (span + 1));
  await sleep(Math.max(0, wait - (Date.now() - started)));
  clearInterval(tick);
  if (state.token !== my) return;
  state.thinking = false;
  state.inputEnabled = true;
  const result = commitGuess(state, guess, isValidWord, { review: false });
  state.inputEnabled = false;
  if (!result.ok) {
    state.guesses.push({ timeout: true, by: 1 });
    state.notice = "Yapay zekâ bu elde pas geçti.";
  } else if (Math.random() < 0.45) {
    showBubble(1, EMOJIS[Math.floor(Math.random() * EMOJIS.length)]);
  }
  state.deadline = 0;
  afterGuess();
}

function clearContinueTimer() {
  if (state.continueTimer) clearTimeout(state.continueTimer);
  state.continueTimer = null;
}

function showRound() {
  clearContinueTimer();
  state.askPlayer = state.turn;
  state.continueAnswers = [null, null];
  state.continueDeadline = 0;
  state.continueLeft = 0;
  state.screen = "round";
  render();
}

function onContinue(yes) {
  clearContinueTimer();
  state.continueDeadline = 0;
  const who = state.askPlayer;
  state.continueAnswers[who] = yes;
  if (!yes || allBoxesOpened()) {
    finishMatch();
    return;
  }
  if (state.mode === "ai") {
    state.round += 1;
    startRound();
    return;
  }
  const other = 1 - who;
  if (state.continueAnswers[other] === true) {
    state.round += 1;
    startRound();
    return;
  }
  showPass({
    player: other,
    next: "continue",
    title: state.players[other].label,
    body: "Devam edelim mi? Telefonu ona ver.",
    button: `${state.players[other].label} hazır`,
  });
  render();
}

function finishMatch() {
  clearTimer();
  state.inputEnabled = false;
  state.finalePhase = "done";
  if (state.mode !== "ai" && anyBoxOpened()) {
    showPass({
      player: 0,
      next: "finale",
      title: "Oyuncu 1",
      body: "Telefonu Oyuncu 1'e ver. Soru gizli cevaplanır.",
      button: "Oyuncu 1 hazır",
    });
    render();
    return;
  }
  state.screen = "finale";
  render();
}

function replay() {
  const mode = state.mode;
  const guest = state.players[1] && !state.players[1].ai ? state.players[1].fullProfile : null;
  state.token += 1;
  clearTimeout(revealTimer);
  clearTimer();
  const saved = loadProfile();
  state.players = createPlayers(mode, profileReady(saved) ? saved : null, aiProfile());
  if (guest) state.players[1].profile = guest;
  for (const player of state.players) {
    if (player.profile && !player.fullProfile) player.fullProfile = player.profile;
  }
  state.dealt = false;
  state.round = 1;
  state.meet = [null, null];
  state.consumed = false;
  state.guesses = [];
  state.secret = "";
  state.notice = "";
  state.bubbles = [];
  state.turnHint = "";
  state.confirmQuit = false;
  state.finalePhase = "done";
  state.screen = "length";
  render();
}

function onMeet(yes) {
  state.meet[state.askPlayer] = yes === "1";
  if (state.askPlayer === 0) {
    showPass({
      player: 1,
      next: "finale",
      title: "Oyuncu 2",
      body: "Telefonu Oyuncu 2'ye ver. Aynı soru ona da sorulacak.",
      button: "Oyuncu 2 hazır",
    });
    render();
    return;
  }
  state.finalePhase = "done";
  state.screen = "finale";
  render();
}

function goHome() {
  state.token += 1;
  state.revealToken += 1;
  clearTimeout(revealTimer);
  clearTimeout(secretFlipTimer);
  clearTimeout(secretExitTimer);
  clearDust();
  document.querySelector(".score-pop")?.remove();
  clearTimer();
  state.screen = "home";
  state.menuOpen = false;
  state.mode = null;
  state.players = [];
  state.pass = null;
  state.confirmQuit = false;
  state.inputEnabled = false;
  state.thinking = false;
  state.notice = "";
  state.typed = "";
  state.consumed = false;
  state.secret = "";
  state.guesses = [];
  state.inbox = [null, null];
  state.bubbles = [];
  state.turnHint = "";
  state.dealt = false;
  render();
}

function openDraft(profile) {
  const safe = profile ? migrateProfile(profile) : null;
  state.draftOn = TRAITS.map((trait) => trait.id);
  state.draftValues = { ...(safe?.values || {}) };
  state.draftAdult = Boolean(safe?.adult);
  state.draftNick = safe?.nick || state.draftNick || "";
  state.draftColor = loadColorId(state.draftNick) || "mavi";
  const meslek = String(state.draftValues.meslek || "");
  if (meslek && !MESLEK_OPTIONS.includes(meslek)) {
    state.draftMeslekOther = meslek;
    state.draftValues.meslek = "Diğer";
  } else {
    state.draftMeslekOther = "";
  }
  state.notice = "";
}

function nickTakenList() {
  const taken = [];
  if (state.profileSlot === 1 && state.players[0]?.label) taken.push(state.players[0].label);
  if (state.profileSlot !== 1 && state.players[1]?.profile?.nick) taken.push(state.players[1].profile.nick);
  const self = state.profileSlot === 1 ? "" : (loadProfile()?.nick || "");
  return taken.filter((name) => name && name !== self);
}

function continueAfterAuth() {
  const profile = loadProfile();
  state.players = createPlayers("human", profileReady(profile) ? profile : null, null);
  state.notice = "";
  if (!profileReady(profile)) {
    state.profileReturn = "length";
    state.profileSlot = "saved";
    openDraft(profile);
    state.screen = profile?.nick ? "profile" : "nick";
  } else {
    state.screen = "length";
  }
  render();
}

function scrapeProfile() {
  const values = { ...state.draftValues };
  for (const trait of TRAITS) {
    if (trait.type === "chips") continue;
    const field = document.querySelector(`[data-field="${trait.id}"]`);
    if (field) values[trait.id] = field.value.trim();
  }
  const other = document.getElementById("meslek-other");
  return {
    values,
    meslekNote: other ? other.value.trim() : String(state.draftMeslekOther || "").trim(),
    adult: Boolean(document.getElementById("adult")?.checked),
  };
}

function onSaveProfile(event) {
  event.preventDefault();
  const draft = scrapeProfile();
  const notice = document.getElementById("form-notice");
  const nick = checkNick(state.draftNick, nickTakenList());
  if (nick.error) {
    state.notice = nick.error;
    state.screen = "nick";
    render();
    return;
  }
  const result = normalizeProfile(draft);
  if (result.error) {
    state.notice = result.error;
    if (notice) notice.textContent = result.error;
    return;
  }
  result.profile.nick = nick.nick;
  if (state.profileSlot === 1) {
    state.players[1].profile = result.profile;
    state.players[1].fullProfile = result.profile;
    state.players[1].label = nick.nick;
    startRound();
    return;
  }
  saveProfile(result.profile);
  if (state.players[0]) {
    state.players[0].profile = result.profile;
    state.players[0].fullProfile = result.profile;
    state.players[0].label = nick.nick;
  }
  state.notice = "";
  if (state.profileReturn === "length") {
    state.screen = "length";
    render();
    return;
  }
  state.screen = "home";
  render();
}

function onEditProfile() {
  state.profileReturn = state.screen === "home" || !state.mode ? "home" : "length";
  state.profileSlot = "saved";
  openDraft(loadProfile());
  state.screen = "nick";
  render();
}

function onMode(mode) {
  state.mode = mode;
  state.consumed = false;
  state.dealt = false;
  state.notice = "";
  state.token += 1;
  const profile = loadProfile();
  state.players = createPlayers(mode, profileReady(profile) ? profile : null, aiProfile());
  state.round = 1;
  state.meet = [null, null];
  if (mode === "human" && !loadAccount()) {
    state.screen = "signup";
    state.draftEmail = "";
    render();
    return;
  }
  if (!profileReady(profile)) {
    state.profileReturn = "length";
    state.profileSlot = "saved";
    openDraft(profile);
    state.draftNick = profile?.nick || "";
    state.screen = profile?.nick ? "profile" : "nick";
    render();
    return;
  }
  state.screen = "length";
  render();
}

function onPassReady() {
  const pass = state.pass;
  if (!pass) return;
  if (pass.next === "profile") {
    state.profileSlot = 1;
    state.profileReturn = "round";
    openDraft(null);
    state.draftNick = "";
    state.screen = "nick";
    render();
    return;
  }
  if (pass.next === "turn") {
    state.turn = pass.player;
    openGuessScreen();
    return;
  }
  if (pass.next === "ask" || pass.next === "finale") {
    state.askPlayer = pass.player;
    state.finalePhase = "ask";
    state.screen = "finale";
    render();
    return;
  }
  if (pass.next === "continue") {
    state.askPlayer = pass.player;
    state.screen = "continue";
    render();
  }
}

function onKeyAction(key) {
  if (state.confirmQuit || !state.inputEnabled || state.screen !== "game" || state.emojiOpen) return;
  if (!Array.isArray(state.slots) || state.slots.length !== state.length) resetSlots();
  if (key === "GIR") {
    onSubmit();
    return;
  }
  if (key === "SIL") {
    playDelete();
    if (state.cursor >= 0 && state.slots[state.cursor]) {
      state.slots[state.cursor] = "";
    } else {
      let last = -1;
      state.slots.forEach((ch, index) => { if (ch) last = index; });
      if (last >= 0) state.slots[last] = "";
    }
    state.cursor = -1;
    state.typed = typedWord();
    state.notice = "";
    state.shake = false;
    paintTyped();
    return;
  }
  if (!LETTERS.has(key)) return;
  playKey();
  let index = state.cursor;
  if (index < 0) index = state.slots.findIndex((ch) => !ch);
  if (index < 0) return;
  state.slots[index] = key;
  state.cursor = -1;
  state.typed = typedWord();
  state.notice = "";
  state.shake = false;
  paintTyped();
}

function onNickSubmit(event) {
  event.preventDefault();
  const value = document.getElementById("nick")?.value || "";
  state.draftNick = value.trim();
  const result = checkNick(state.draftNick, nickTakenList());
  if (result.error) {
    state.notice = result.error;
    render();
    return;
  }
  state.draftNick = result.nick;
  if (state.profileSlot !== 1) saveColorId(result.nick, state.draftColor || "mavi");
  state.notice = "";
  state.screen = "profile";
  render();
}

function onSignupEmail(event) {
  event.preventDefault();
  const email = document.getElementById("email")?.value.trim() || "";
  state.draftEmail = email;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    state.notice = "E-postayı doğru yaz.";
    render();
    return;
  }
  state.mockCode = String(100000 + Math.floor(Math.random() * 900000));
  state.notice = "";
  state.screen = "code";
  render();
}

function onSignupCode(event) {
  event.preventDefault();
  const code = document.getElementById("code")?.value.trim() || "";
  if (code !== state.mockCode) {
    state.notice = "Kod yanlış. Ekrandaki kodu yaz.";
    const notice = document.getElementById("form-notice");
    if (notice) notice.textContent = state.notice;
    return;
  }
  saveAccount({ method: "email", email: state.draftEmail || "", verified: true });
  continueAfterAuth();
}

function mockProvider(method) {
  saveAccount({ method, email: "", verified: true });
  continueAfterAuth();
}

function onEmoji(emoji) {
  if (!EMOJIS.includes(emoji) || state.screen !== "game" || !state.inputEnabled) return;
  showBubble(state.turn, emoji);
  state.sentFlash = emoji;
  state.emojiOpen = false;
  render();
}

function moveTrait(id, direction) {
  const scraped = scrapeProfile();
  state.draftValues = scraped.values;
  state.draftAdult = scraped.adult;
  const order = state.draftOn.slice();
  const index = order.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= order.length) return;
  [order[index], order[target]] = [order[target], order[index]];
  state.draftOn = order;
  render();
}

function toggleTrait(id) {
  const scraped = scrapeProfile();
  state.draftValues = scraped.values;
  state.draftAdult = scraped.adult;
  if (state.draftOn.includes(id)) state.draftOn = state.draftOn.filter((item) => item !== id);
  else if (state.draftOn.length >= 5) {
    state.notice = "En fazla 5 özellik seçebilirsin.";
    const notice = document.getElementById("form-notice");
    if (notice) notice.textContent = state.notice;
    return;
  } else state.draftOn = [...state.draftOn, id];
  state.notice = "";
  render();
}

function finishTutorial() {
  saveTutorialSeen();
  state.tutorialStep = 0;
  goHomeNav();
}

function onInvite(event) {
  event.preventDefault();
  const result = checkNick(document.getElementById("invite-nick")?.value || "", []);
  if (result.error) {
    state.notice = result.error;
    render();
    return;
  }
  const blocked = loadBlocks().some((name) => name.toLocaleLowerCase("tr-TR") === result.nick.toLocaleLowerCase("tr-TR"));
  if (blocked) {
    state.notice = "Bu kişi engelli. Eşleşmez.";
    render();
    return;
  }
  const games = loadGames();
  games.unshift({
    id: `inv${Date.now()}`,
    mode: "invite",
    title: result.nick,
    note: "Davet bekliyor",
    yourTurn: false,
    status: "open",
  });
  saveGames(games.slice(0, 12));
  state.notice = "Davet notu duruyor. Bu denemede karşı taraf yok.";
  render();
}

function onPassword(event) {
  event.preventDefault();
  const first = document.getElementById("pass1")?.value || "";
  const second = document.getElementById("pass2")?.value || "";
  state.notice = first.length >= 4 && first === second
    ? "Not alındı. Şifre kaydedilmez."
    : "İki şifre aynı ve en az 4 harf olsun.";
  render();
}

function onContact(event) {
  event.preventDefault();
  state.notice = "Teşekkürler. Bu denemede mesaj gitmez.";
  render();
}

const SHARE_TEXT = "Profil bilgilerimin oyun sırasında rakibime adım adım açılmasını kabul ediyorum.";

function askShareConsent(pending) {
  state.pendingHuman = pending;
  state.confirm = { kind: "share", title: "Rakibe açılsın mı?", body: SHARE_TEXT };
  render();
}

function beginHumanGame(pending) {
  if (!pending) return;
  if (pending.type === "random") {
    state.pendingMode = "random";
    state.mode = "random";
    state.screen = "length";
  } else if (pending.type === "invite") {
    state.pendingMode = "invite";
    state.notice = "";
    state.screen = "invite";
  } else if (pending.type === "join") {
    state.pendingMode = "invite";
    state.screen = "soon";
  }
  render();
}

function onConfirmYes() {
  const kind = state.confirm?.kind;
  const pending = state.pendingHuman;
  state.confirm = null;
  state.pendingHuman = null;
  if (kind === "share") {
    saveShareConsent();
    beginHumanGame(pending);
    return;
  }
  if (kind === "delete") {
    localStorage.removeItem("oyunAdi.profile.v1");
    localStorage.removeItem("oyunAdi.account.v1");
    localStorage.removeItem("oyunAdi.games.v1");
    localStorage.removeItem("oyunAdi.blocks.v1");
    localStorage.removeItem("lafola.shareConsent.v1");
    goHome();
    return;
  }
  if (kind === "block") {
    const name = state.players[1]?.label;
    if (name && name !== "Yapay zekâ") {
      const blocks = loadBlocks();
      if (!blocks.includes(name)) blocks.push(name);
      saveBlocks(blocks);
    }
    state.notice = "Engellendi. Bir daha eşleşmez.";
  } else if (kind === "report") state.notice = "Şikayet notu alındı. Bu denemede gitmez.";
  else if (kind === "add") state.notice = "İstek notu alındı.";
  else if (kind === "remove") state.notice = "Listeden silindi.";
  state.traitTip = null;
  render();
}

app.addEventListener("click", (event) => {
  const el = event.target.closest("[data-action]");
  if (!el || !app.contains(el)) return;
  const action = el.dataset.action;
  if (state.confirmQuit && action !== "quit-yes" && action !== "quit-no") return;
  if (action === "key") onKeyAction(el.dataset.key);
  else if (action === "pass-guess") onPassGuess();
  else if (action === "clear-row") clearRow();
  else if (action === "emoji") onEmoji(el.dataset.emoji);
  else if (action === "mode") onMode(el.dataset.mode);
  else if (action === "home") goHomeNav();
  else if (action === "back" || action === "close-menu") goBack();
  else if (action === "signup-apple") mockProvider("apple");
  else if (action === "signup-google") mockProvider("google");
  else if (action === "signup-back") goBack();
  else if (action === "choose-ai-level") {
    state.aiLevel = aiLevelById(el.dataset.level).id;
    saveAiLevel(state.aiLevel);
    onMode("ai");
  } else if (action === "toggle-looking") {
    const name = el.dataset.looking;
    if (!LOOKING.includes(name)) return;
    const picked = new Set(canonicalLooking(state.draftValues.arayis).split(", ").filter(Boolean));
    if (picked.has(name)) picked.delete(name);
    else picked.add(name);
    state.draftValues.arayis = LOOKING.filter((item) => picked.has(item)).join(", ");
    render();
  } else if (action === "pick-color") {
    if (colorById(el.dataset.color)) {
      state.draftColor = el.dataset.color;
      render();
    }
  } else if (action === "pick-slot") {
    const index = Number(el.dataset.i);
    state.cursor = state.cursor === index ? -1 : index;
    paintTyped();
  }
  else if (action === "open-tutorial") {
    state.tutorialStep = 0;
    state.screen = "tutorial";
    render();
  } else if (action === "tutorial-next") {
    if (state.tutorialStep >= TUTORIAL.length - 1) finishTutorial();
    else {
      state.tutorialStep += 1;
      render();
    }
  } else if (action === "edit-profile") onEditProfile();
  else if (action === "choose-length") onChooseLength(el.dataset.n);
  else if (action === "pick-box") {
    const unlock = openBox(state, state.boxPicker, el.dataset.n);
    if (unlock) {
      state.aiBoxNote = "";
      openReveal(unlock);
    }
  } else if (action === "continue-yes") onContinue(true);
  else if (action === "continue-no") onContinue(false);
  else if (action === "finish-now") finishMatch();
  else if (action === "match-ready") onMatchReady();
  else if (action === "profile-back") goBack();
  else if (action === "trait-toggle") toggleTrait(el.dataset.id);
  else if (action === "trait-up") moveTrait(el.dataset.id, -1);
  else if (action === "trait-down") moveTrait(el.dataset.id, 1);
  else if (action === "pass-ready") onPassReady();
  else if (action === "meet") onMeet(el.dataset.yes);
  else if (action === "toggle-traits") {
    state.traitsOpen = !state.traitsOpen;
    render();
  } else if (action === "toggle-emoji") {
    state.emojiOpen = !state.emojiOpen;
    state.helpOpen = false;
    state.traitTip = null;
    render();
  } else if (action === "toggle-help") {
    state.helpOpen = !state.helpOpen;
    state.emojiOpen = false;
    state.traitTip = null;
    render();
  } else if (action === "open-traits") {
    state.traitTip = { who: Number(el.dataset.who) };
    state.helpOpen = false;
    state.emojiOpen = false;
    render();
  } else if (action === "replay") replay();
  else if (action === "close-pop") {
    state.helpOpen = false;
    state.emojiOpen = false;
    state.traitTip = null;
    render();
  }   else if (action === "menu") {
    state.menuOpen = true;
    render();
  } else if (action === "close-menu") {
    state.menuOpen = false;
    render();
  } else if (action === "open-new") {
    state.notice = "";
    state.screen = "newgame";
    render();
  } else if (action === "open-games") {
    state.screen = "games";
    render();
  } else if (action === "open-rules") {
    state.menuOpen = false;
    state.screen = "rules";
    render();
  } else if (action === "open-settings") {
    state.menuOpen = false;
    state.settings = loadSettings();
    state.aiLevel = loadAiLevel();
    state.screen = "settings";
    render();
  } else if (action === "open-contact") {
    state.menuOpen = false;
    state.notice = "";
    state.screen = "contact";
    render();
  } else if (action === "open-password") {
    state.notice = "";
    state.screen = "password";
    render();
  } else if (action === "pick-mode") {
    const mode = el.dataset.mode;
    state.notice = "";
    if ((mode === "random" || mode === "invite") && !loadShareConsent()) {
      askShareConsent({ type: mode === "invite" ? "invite" : "random" });
      return;
    }
    state.pendingMode = mode;
    if (mode === "invite") {
      state.screen = "invite";
      render();
    } else if (mode === "random" || mode === "fast") {
      state.mode = mode;
      state.screen = "length";
      render();
    } else if (mode === "ai") {
      state.aiLevel = loadAiLevel();
      state.screen = "ai-level";
      render();
    } else onMode(mode);
  } else if (action === "open-saved") {
    const game = loadGames().find((item) => item.id === el.dataset.id);
    if (game?.mode === "invite" && !loadShareConsent()) {
      askShareConsent({ type: "join" });
      return;
    }
    if (game && (game.mode === "ai" || game.mode === "human")) onMode(game.mode);
    else {
      state.pendingMode = game?.mode || "random";
      state.screen = "soon";
      render();
    }
  } else if (action === "set-layout") {
    state.settings = { ...loadSettings(), layout: el.dataset.layout === "f" ? "f" : "q" };
    saveSettings(state.settings);
    render();
  } else if (action === "set-sound") {
    state.settings = { ...loadSettings(), sound: !loadSettings().sound };
    saveSettings(state.settings);
    render();
  } else if (action === "set-chat") {
    const current = loadSettings();
    if (el.dataset.chat === "invite") current.chatInvite = !current.chatInvite;
    else current.chatRandom = !current.chatRandom;
    state.settings = current;
    saveSettings(current);
    render();
  } else if (action === "delete-account") {
    state.confirm = { kind: "delete", title: "Hesap silinsin mi?", body: "Rumuz, hesap ve açık oyunlar silinir." };
    render();
  } else if (action === "rival-add") {
    state.confirm = { kind: "add", title: "Eklensin mi?", body: "Bu denemede istek kaydedilmez." };
    render();
  } else if (action === "rival-block") {
    state.confirm = { kind: "block", title: "Engellensin mi?", body: "Bu kişi bir daha eşleşmez." };
    render();
  } else if (action === "rival-report") {
    state.confirm = { kind: "report", title: "Şikayet edilsin mi?", body: "Bu denemede şikayet gitmez." };
    render();
  } else if (action === "rival-remove") {
    state.confirm = { kind: "remove", title: "Silinsin mi?", body: "Kişi listeden kalkar." };
    render();
  } else if (action === "confirm-no") {
    state.pendingHuman = null;
    state.confirm = null;
    render();
  } else if (action === "confirm-yes") onConfirmYes();
  else if (action === "solve-next") onSolveNext();
  else if (action === "reveal-next" || action === "skip-reveal") {
    state.revealToken += 1;
    clearTimeout(revealTimer);
    clearDust();
    showRound();
  } else if (action === "ask-quit") {
    state.confirmQuit = true;
    render();
  } else if (action === "quit-no") {
    state.confirmQuit = false;
    render();
  } else if (action === "quit-yes") goHome();
});

app.addEventListener("change", (event) => {
  if (event.target?.id === "f-meslek") render();
});

app.addEventListener("submit", (event) => {
  if (event.target.id === "profile-form") onSaveProfile(event);
  else if (event.target.id === "nick-form") onNickSubmit(event);
  else if (event.target.id === "signup-form") onSignupEmail(event);
  else if (event.target.id === "code-form") onSignupCode(event);
  else if (event.target.id === "invite-form") onInvite(event);
  else if (event.target.id === "password-form") onPassword(event);
  else if (event.target.id === "contact-form") onContact(event);
});

document.addEventListener("keydown", (event) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
  if (state.screen !== "game") return;
  if (event.key === "Enter") {
    event.preventDefault();
    onKeyAction("GIR");
  } else if (event.key === "Backspace") {
    event.preventDefault();
    onKeyAction("SIL");
  } else if (event.key.length === 1) {
    const ch = event.key.toLocaleUpperCase("tr-TR");
    if (LETTERS.has(ch)) {
      event.preventDefault();
      onKeyAction(ch);
    }
  }
});

document.addEventListener("pointerdown", (event) => {
  const target = event.target;
  if (!(target instanceof Element) || !target.closest("input, textarea, select, label")) state.formFocus = null;
  rememberField(document.activeElement);
}, true);
document.addEventListener("focusin", (event) => rememberField(event.target));
document.addEventListener("keyup", (event) => rememberField(event.target));
document.addEventListener("selectionchange", () => rememberField(document.activeElement));

async function boot() {
  try {
    const response = await fetch("./data/words.json?v=30");
    if (!response.ok) throw new Error(String(response.status));
    ingestWords(await response.json());
    if (!dictionaryReady()) throw new Error("empty");
    try {
      const meanings = await fetch("./data/meanings.json?v=30");
      if (meanings.ok) ingestMeanings(await meanings.json());
    } catch {
      ingestMeanings({});
    }
  } catch {
    state.screen = "error";
    render();
    return;
  }
  state.settings = loadSettings();
  state.screen = "home";
  document.addEventListener("pointerdown", () => unlockAudio(), { passive: true });
  render();
  window.__oyun = {
    get state() {
      return state;
    },
    timeout: onTimeout,
    config: CONFIG,
  };
}

boot();
