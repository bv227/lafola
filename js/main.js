import { AI_LEVELS, aiLevelById, chooseAiGuess } from "./ai.js?v=25";
import { COLOR_HELP, CONFIG, GAME_EMOJIS, HOME_LEAD } from "./config.js?v=25";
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
} from "./logic.js?v=25";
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
} from "./storage.js?v=25";
import { aiProfile, canonicalLooking, fieldLabel, LOOKING, MESLEK_OPTIONS, traitById, traitLabel, TRAITS } from "./traits.js?v=25";
import { colorById, loadColorId, opponentOf, PLAYER_COLORS, saveColorId } from "./colors.js?v=25";
import { clearDust, dustForBox, dustForFinder } from "./dust.js?v=25";
import { recordLoss, recordWin, scoreOf } from "./scores.js?v=25";
import { playBox, playChime, playClear, playDelete, playKey, unlockAudio } from "./sound.js?v=25";
import { chars, KEYBOARD_F, KEYBOARD_Q, LETTERS, trUpper } from "./turkish.js?v=25";
import { commonWords, dictionaryReady, ingestMeanings, ingestWords, isValidWord, meaningOf, openerFor, wordsOf } from "./words.js?v=25";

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
      <img class="home-logo" src="assets/logo/lafola-logo.svg" alt="Laf Ola - beri gele">
      <img class="home-maskot" src="${MASCOT_SRC}" alt="Laf Ola maskotu" width="347" height="308">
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
    ${state.mascotNote ? `<div class="mascot-note" role="status"><img src="${MASCOT_SRC}" alt="Laf Ola maskotu"><p>${esc(state.mascotNote)}</p></div>` : ""}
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
        <svg viewBox="0 0 120 140" class="mascot-svg">
          <ellipse cx="78" cy="78" rx="10" ry="16" fill="#8CC3A8" transform="rotate(28 78 78)"/>
          <ellipse cx="40" cy="78" rx="10" ry="16" fill="#8CC3A8" transform="rotate(-28 40 78)"/>
          <path d="M60 18 L72 42 H48 Z" fill="#2F5D8C"/>
          <circle cx="60" cy="64" r="28" fill="#FFDCCB"/>
          <circle cx="50" cy="62" r="3.2" fill="#1F2A37"/>
          <circle cx="70" cy="62" r="3.2" fill="#1F2A37"/>
          <path d="M52 74 Q60 80 68 74" fill="none" stroke="#1F2A37" stroke-width="2.4" stroke-linecap="round"/>
          <rect class="wand" x="86" y="46" width="6" height="42" rx="3" fill="#2F5D8C" transform="rotate(32 89 67)"/>
          <circle class="wand-tip" cx="108" cy="40" r="6" fill="#F4D58A"/>
        </svg>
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
    const response = await fetch("./data/words.json?v=25");
    if (!response.ok) throw new Error(String(response.status));
    ingestWords(await response.json());
    if (!dictionaryReady()) throw new Error("empty");
    try {
      const meanings = await fetch("./data/meanings.json?v=25");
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
