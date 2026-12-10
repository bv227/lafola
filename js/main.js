import { AI_LEVELS, aiLevelById, chooseAiGuess } from "./ai.js?v=27";
import { COLOR_HELP, CONFIG, GAME_EMOJIS, HOME_LEAD } from "./config.js?v=27";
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
} from "./logic.js?v=27";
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
} from "./storage.js?v=27";
import { aiProfile, canonicalLooking, fieldLabel, LOOKING, MESLEK_OPTIONS, traitById, traitLabel, TRAITS } from "./traits.js?v=27";
import { colorById, loadColorId, opponentOf, PLAYER_COLORS, saveColorId } from "./colors.js?v=27";
import { clearDust, dustForBox, dustForFinder } from "./dust.js?v=27";
import { recordLoss, recordWin, scoreOf } from "./scores.js?v=27";
import { playBox, playChime, playClear, playDelete, playKey, unlockAudio } from "./sound.js?v=27";
import { chars, KEYBOARD_F, KEYBOARD_Q, LETTERS, trUpper } from "./turkish.js?v=27";
import { commonWords, dictionaryReady, ingestMeanings, ingestWords, isValidWord, meaningOf, openerFor, wordsOf } from "./words.js?v=27";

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
const MASCOT_SRC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAVsAAAE0CAYAAACCbZBiAAEAAElEQVR4nOy9d7gkV3Xu/duhqsMJk5M0yjkhCRSQEEFICDDB4ECw8bXxdcAB21wbbF/b2OZifG1srsEXLgZjG/hMxiQBkkASSijnnCWkUZh4YndX1d57fX/squ4+fcKciRJo1jz1nDl9qivsqnpr7bXe9S7YZ88ZC6Elz/Qx7LN99lw19UwfwD7bPeZdLoJFUGR3X8HGzVvZMjbOY3oNY2MTTLdaiAhKKay11Go10jSlVqvRbDZZ034Eawyjw8MkiaWWJqRJQueAk0jTlCRJMMYAoLVGa1AKpIRvpcAAIjm6PKYQAsY29t1j+2yfsQ9sf6yt02lJkITs7iu48Y57uPT+KQrVYOu2CSYnpwBQSiMSEAw2ScjzHK3iZQ8ieO/RSmG1wVgQHDqBxFi0NRg0JrXUbIpKDEuGRkgalofvvZt6s0GjVqfWqFNPa6S1hJGhOvXU0mg0qNVq1Ot1Vk09Rr2WUksThhoNksRSHPwC6vU6aQniWmuUEnQoUFrQKAICQRAFGoVSCm1q++7ZffZjaftu3B8zc6GQqVbOthu+z1U33sr9+X5ce92NiBNGl65gybLVhPKqKq3QyhIkApYxBvHxcwAJvaiCUQpRggseMQEdAo6A8oIYhRHwCop2hiOgg1CIA+/JvUdLAKDIinLbIe43xN/j/wM2SVBKYYwhTVMazRpDQ8MMDw8xVEtZOrKEe+6+qQvizXqjBPUUay2jo6NYa7teeaNWY+XUfaRJQmIN9VoNaw1pkpAdcBJJkpAkCTVr4vmX3r3WGhFBStdcacEojVCgRLovqX2e+T7bXbbvRvoxsSAiYzddwte+9wPGlh7DtdfcTOFgyYo11NMmQTRaKXLv0BiCBCQIQQJaJ4hRhCCIBJTSKDEoE9AkKB1QQSOhIJgqCOC7+66A03tPmqZICAgRpLSO29UlgBuTzDjual0pwbiyCsxCEHzIERFCCEjhUEr1fhfB+7z7vTzLumAdty8oX6C0xpjomSepIjEWkyakxpImKbWaxSYJy0aXUK/Xuffu26nVar2lnlKzCY1GjbQWPfNGo8FQo8nK6Udo1GokiaVRr2ONIUks+YEnkyQJ1lqstTG0Ih6lBKMsEPrOV6G0YE1dFa4tqi96bpOG8q4twD5w/wm2fRf2WW4iXjZdfzEf/Oq1PPrkOM3mMqjVSJMGokz0KkvA8yHHotGikRIzldJoDN57CucwRqOVRkQheBSm+9N7j9Wm+z2gC6IhuDkBMx5jABU9Ri9gTYouvUgJgRAcxhiUVngfQVyCgI5gW+3Hz7HfmTv02G5EmPK4Aogrt2cBcKLQEj1z040pa7RWtKda8XsUJZD77ksJIM8jsBsB7wtcUfSOuXwBGWNIbAx/2NRgjMaWv9dqllrdMlwfYWR0iIcfvIdGo0G9XsdazcjQMNoaakk6A+jTNCU1mvXuCeq1lGVLRqkd82KWjAxjjaAIqODR6T4w/nG1fRfuWWwbr7tI/vlb13PHvY9Sb65i+er9KIKhKDyu9O68ywk6JqeUFnBgUIimC2Qi0dNSWs0IHVSm+oHNl2AXAoVIN3xg8BEMRRClsFohSqMk4IJgEERrontnkBDKbUeP2/novVprB3beA1uA3MeQhxIGfvaAvjoHpRVWacAjEr/vSRDijS2A6b4sIrAmiSUEwQTf3YYuAT5IQErP3Ejllcf1uuuUv3e9cu8Bj9YJSgWcm+mZO5fNeKFknRbKKDQaUUAI3ZmBRUAFfO5IUsNws8mSJSNk01s556ilnHLCMex/xmtBHDZN9j27P2b2jF8w53KxNlUihSi17wZqddqSe8snP/Eprrj6Jmr1pSxfuRZl6ngPzgteG6ppfgVqWughEz1wALpeW7/1/32udbRAUGBKUFACntD9XAug9SxQHNze9o5jLqu2P/iz2t6s7ZQ7r/5WrS9GY8L8xzOfzRXTrrYx1/kIoTsIvm/9KhHZv83qyvX/rKyaOYiE6HGLkOc5nfYUU1MTuHaLdetWsv+aUV73U6/k5BOPZaiZkqbpc/65+XGwZ+wiieTy1DWX8JHv3MQPr72Gn33dq3nHb76dNK0/Z28cFwr5/mU3cP53ruRHG55g/X4H0ylAaUu7nZGkSdfzqhJPerajuihbCGyrpBHEWONcny/W+r8/134Xa/1gOQi23SRX6VHujPUfZ7+nO/j79l4ejtn77wdtNVd4ZI51o8etEFXFph0SPEoc27Y+TT41zkEHrubA/Vbw5lMP5KCXvAGrHclz+Pl5ttszdmFanWn5lV//Ay747vdYe8Ch3H/HzfzgB9/lpS964XPyZmlN5/KRj32CCy+9noMPPRJra/hCg02QAGiNTWp0XIwp6nIajBp4uGXXhm9nwap/qtxvg2C7ve0Prj/4XaPNvGALzPn3fhsE0v7PAHzw8x7DYsbG9321H2QX61knpgx7oPA+dMMjAEoJPnhGh5p02uP4zjRF3mFs22Zede45nHTi4Zxx6sk0h/Z5us9Gs9tfZc/YY1dcwIXf+z7HnHgG2jb40fAjXHvTPbiQidXPHS5lnrVl2y2X83f/+C9ce+OdHHXkiST1OmPbJlHWUNMJHVdglKLVaqFTSwiuD2Pn9kIXazsCrv2sg8HPd3b7OwrGQcK86yil8OVLaK5j0lrhxc/6fK7P+o9lZ8Z11r4X6dFnJdtCqkQlMbFYJfisqjExnVEzDWrNBjrJWD+6ilvueoiLLr2CU066hm9+8yI55+Uvpdk0KG2fM8/Ss92eEbDNi5Z88SP/QLtToNMRJlodlq45jG9+50J+77d+8Zk4pGfERLz84Iob+PDHvsnSpftx+JEvYHJykrYrqDeXkOeePPfU6kOxGCG1M0Gk36sVVVZzzQ9EM/e9HVAbANZqv3OBWD9LwcnCoDJ7Gt3bnlaK7Ud1BVRJ+eqLrcb/93izc83Zgsh2p/HVPvqPpfpKqI5xjrHrerFzDGv/PudKUPZbrVab8bsTCF7w4kA0aWoQr8gQjNFg6zgNJh1i/0OX88ATm7n1rvO55a6HeMFJR5FlmaRaUMm+8MIzbc8I2Fpb4752nVpjiMwLzsOSFSv54VVXsHXr2DNxSHvdRLz81zcu4mOf/BIHHnIsNh1i20SLNE0IQciyAm0NKEO73Ua0KpMp84QPtru/heOac4Fo/2cVoM6ge81h25suVzSqQdNK4+d5UfTbIFhW4LXYuOhcYNmfyKr+1r/OfP8f3O98tph1KquoZxDLoj0x8We0RilNlrWoNWqgdHwBa4ULkDsHQG1oOcuWr+FHT4xxy21f5Y477+OFLzgeCSJK7wYXfZ/ttD1jYYSiKMiyDBEXbxgfOZObr//+M3VIe82cy+VT//FlvvBfF3PIYSehTI3J6Ska9QYoQydr0WyOAJBlHUyagvIRqESAgCu3pUtPUpWunNIzPdDBaf9igXZXbK4kUvWZMWYW+PSDYz8YzwfYgwA7K3k2N56jlaaYK4zQvy+lyxeKn+E99+9vMbZY5sXsg+zxEzyRgoYEIkwGtIGiyGIpMxDKBJq2Cm0MrSwj94HUDLFq/VHc9cBTXH31zZz/7e+zdcukjAzXSGr7YrrPhD0jYCsSoaKqvkmCJ7GxjHPD05ueiUPaa+Z9IZ//yvl85gsXcvDhzyMXi888ppaSi4cip9ls4ooOACZNyYsOWimUikC7kA0C51zhgDkLBuawmd/TM6hJCx5DmbXvj696KRNPcwFh+Vk/uG4PaAeZAdX/5/teBZo6zB/mUFoRfCy2qBR2BgF3oe/C/J77Yq1bTtzHupAgBFXEEuMQSNM0VvQR0AqceHLnQQyNoSZFpyD3gbxVMDqykv0aozzy5BP8wXv+mp9/wyvxXsSYfV7u3rZnBGy10tTTFE0gFBlGp4Q8YG3KfZ06P6mc28K15Tvfu4JP/NvXOfzoU3AhYbrdptFooMVHnqbVZC7rxhzFZcQK2gi0g9NYVZbfVtaviwDlg9qt/1dg1Ay8kyDdfQUJ3QqtXuXYzFJbGdhf/9+U0r34Zvl5PzugApK5bLEJpH6PcfD/821fK70D0/3uAHaBVkrvcnCfM2wnMHauWYZgEIlYr1Vk4yqt0KXHa7UQXFYeokLEowFrDUEZik6GVgqjEqRm6WRgdMroqgMQN8XHPv0lbr/3QZ7YuElWrxjBmn2x3L1lzwjYBu9ZunQUJVEAJTiPMSmJNoyNTeD9T57sapZPy33f+yb/9LELOfCwY5guAhrP8PAwgYK8nWOsRrpg0efZlImv+UJuIgGlE0qVGSh1EWatt4hpcQWmCzMM5gYckTDL7+4H2oVsEMR2pAihsvmAfDFUsO42+sZn0KPd2dDAjtPpNNWLtTq63jZ6YQYdqhBIOWPQAQIoY7rVbUErvGjwoCTl8KNP5oprb+Ub53+Hf/mjt+CKTGzy3GH/PJP2jICtsXX1pa9+UzQKS0JAgcDokjVs2zoOLP4B+3GxbTddyR9+4mJWrDkMlQxhEPK8TWdqnFqtgTEpRscpYcCBmFnbqJSz+s2XHk8IEpNmoaxoKm0QTBby8HQF1POBaeXpzZOMkiAsREYIIaD17BUWolbtKMDJHAewUF6oS16YI1TQX2CA0qhST2Jxx7ErDkPopgqrIglT5UUHjtNgQEBrCxKrzhADyqOMRBEgFT/zOmHjlhZHHnsajz10Ny/6pT/mw//gCHkmOt0HuHvanrEE2eHJRPyPaIw25EWGUSmHHnYkyvxkge1Eqy3/+OHPkAytYGRkJZvGttEYqpGmCbpm8JmnXm8y3WqB7U3rZwBrCYSD1mMZlPxScb2vzAEyO+MxztjfAFjPBcA7vM0BpsRC4DtXUcL2veb5ZwWVed//glIzvreoEMQugeviTcKgJ15WmPmoByzKx/skSNdnEQAFCotoxYanNrP/gUfy0z/zy/zab7yThx54ECmcqGQfJ3dP2jMGtmtWLicgiNEUuUcZi2iYmp5+pg5pj1gQkY98/DNcctn1HHXsKWybaLFkdBmdbJLgHEIBDqbDJNUUUbyKgKt6tf2Dnq5Xg9Nux6CJCLMn9tX683iMFdDPBXqmRxvr91KVos+jne2RV6b1/H+L+4QoKjN/McFC1WPxmObeRxW3HgTduTizg3+fP3wz13fNrNnHjphQdP8fx7ck/HXjCQMvyTJRqMuXrZYyzk6AMhwnRpWSmDrSCakxPtFi6er9eM0bf4kP/O8P8djjT+xLnO1he8bAtnbMS1iz7sCoiuQNtVoNMYpi5+/TZ5157+XxK7/Nhd+/juOfdwqT0xmNRoPWdAubJlgC3itqQylZJ8cYcCFELxaAXnJJoZAuU99TSaAgc0/NK1uo2mp73xkE3P5t9e9zzkRPCCg9GMKY++IOrte/3R0pxqiy9Qttc3vgOhewVoAbvzv390PoXafdZXO+PNTsMQzlK9WW+9biZ5QNR7m2gBDIAww3mkyMbyMv4LAjjuHlr3kzn/3sF1l/8OG77dj32Wx7xubrjaEGRx17NK1OG6wilPeUMWaX6/ufLZbnms9etxWlG0xMjNNqTePyKWpWo73COY0xDVrTOToxtF0rdgnwAeUV2qtYrokBKX/OsFg1FYLHS1xCCN0HH+j+HsJsj3C+Zb715rNZ2w5hxs/B/w/agn8bOLb+85lr6d/mziz9RQ3VZ9XvcbsKCWre/e6KKa0xQleDF8BLsZ0lJ6iCoDo4yUFFbd+4HYUpnyVVRqeMErKixfBQkzRN2Tw+yYGHHc3zznglf/v+D/BzP/cmEcl/8jLUzwJ7xsDWGsVRRx3GdGuMejNFKAjKk6aGRdJAn9XmvcgXv/x1LrzwcvY/4FByLzSadZSGIAXihbqpE1w13XckydwTjVD+PXRBR/cB0NwgOggCscfXAomoOYBjLkAZBJbBz0MoEHw3kTQXYHWPtVoHX4qMFzsNXt3znmNZrFUAGwXFQ/f7c708dtYWOr7FvHSiZ92/UCqCCWiPC4FQFmTEWLNBlzEIJZEi5gpHu9MmaIVSKYJh3YGHc8SJZ/KVr32HX/u130HkJ5AS9AzbMxZGEF/QtIHxjQ+zctVK8jIm+aNHHnymDmm32raJNt/87hUcePixTOcFTsDnOakxoEDrQOFjJZDR4FwRQwNeyqmjo3qYZhQXDFRAKWXKDPTM/Q9OwSsAmy/kMNfn/Z9VIFh9NgiIWpdMBiWAR0mvAwTEWKJGRXoalTqWEJQHpAu8VRXyQvuaK7yg1a7fylrNZBtUu4g02yoBWY3JPMUTfTHvOf8+x2czyoHLC9mtCKzYEvQdzCwrGSm+DKXMqB1x8VDL7+WdHGstooTWdEaj0aTwngMOPpT77ruHU1/yWj71qc/z/FPPJM9z2aeVu/vsGfNsE6M5++ARXJ6RKAM+ksj3X7cGmUeFaXdalrVlw4bHZOPTG3b7GzyIyGc++3mmWzn1epN2J8cklnqzgSupVSEIITjA95IfDJbXxi4AQVx3GfR+Fprez12au30PdqHp+XyeZwiBXtJ+4URYdWw9r3wefmzfvgZDGYP/n8tj3Bkvd66wyYzPlI8LRHqVUrGHW/kTQHDxjJTf6QjujrEbVHfZ3nXsf0kZY8nznLyI99XJp5zOfQ89yUkveQ2/81u/x4Yffncnj36fzWXPGNgak6jjjzyMhq3TnuwwlDQx3vKCVRq9h2XhLrj4MvmdP/wbXn7e2zjueS/ha1//tkjYfXGqiekO1998N+vWH8DkVItGfQhXCIUrBtY0vaUbk52dVOpf+j9bjG0v1rrYKftCcd3+dbRYtFgUFoXBSFx66+iSC1uea+gteg5u8eA5zAZBXcZRtz/V7w8NLAaI5zpXJWXVHj626hEXXcq+n0oCJvjeT3oL8yyi4jLX/hcz9jti3kedjf5uw1PT06xds5ZDDz2Cqek26494Hm/4ww8xvm1sXzhhN9kzSmhdfdp56hff8lamt20ikYKxjY9w4tFH7LH9Pf70Y/JXH/w/8sY3/TcuvfwWVu13DGvWH8dH/u+/o/TumS55cfLFL32VTZvHsWUrm8I7rLVkWU4IgguRTyBSgqhXXWpkZYOxzrkAYS7QnfOzRTywCyXMFrt+9dJADCHouIjMSUuL1geu5XdmxqMXAPY5QHUhwB18UQ2+wKCK2VbAXR1b1SlB9ZJoQeb9aUL8RpCAKhtJKj//PvvPf7G2KwDcZZqEXnlzYhOyTofJyUnOPONFTE1krF9/MPfccw/v/pM/R8K++O3usG6gS6QjgqDV3u3e+cvnHMGXvvBZrnvodv74T/6Y1c8/Z7fvw7u23HfJ+fzSr72L66+/jeNOfgUu1+hkGG0aHHr4IXzvokKs3nU9hum256prbmP5ijVMTncwaZNO7qjVbGRa9MsWKrrVPmDK6q/KzDzT3rkqnfp/M93P5qM/QcVp3b2mlcKESFczqNi8EMpDFpTqtUA3AVB9gCa6t/52rAeGem7gYm7AXXh70UpFh1gtJgotqiQSm55sAh4VNKosj1biy+ICHy9qAI0B8T1VrioW3S1Y6d9fyUEuecY7Yzvq8Sqty4aUpShUmpIXBVkn4/jjn8f999zOyae9nH/99//kzW9+004d0z6baVbctNz5vfN513v+Cq01Xz//2/KaV56HIrA3aqZPeu0vqCsvuURuuPFW3v6rvwwh3/6XdsBEvFx6xTX8/p9/jGlnOemU85juOJpDw3if8+hDt/CZv3g9eg7+4o6aD5lcdMm1PPrYJtYfdDReUgonpGnKdHuKRjNB8sFQQnWgEXQXQ7Lvt7lI+tVn/VzX7fFPu4cRZvNj51uvMtVNZOkZXXAj0FZT5TkAXjxBosiKkoAo3+3mu719DX6+O0xpjfhe3FypEgCleoHpMi5rAOm9LFQ1HTelJq+O3q3aEW81znRMXzPPPWFVlZ6EgDIGYwzBe2q1OoUryLKC/dYfwH333UcnC+x38LH87Qf/meBF9L6Ch10y+8BlF/KyX/ljMm/Z76Aj+NSnv8qZZ72Et/3863BexIQClezZjORZL3+5AviDd79rt25XxMv3vn8Fv/grv8n+B53A8tGldNqOmrVoN8VtN13C//n7v+T4V/0MWu36iyUvPHfd+xhDS1fgxVB4ypbiAZskeO9nxG0ipUv6UGjH3c25wHkQcHfUFgvMs9cv9x+K6MGJB4Ewo115XMmVPp0GQvBl5VNZjqvmP24Jisrr7y+rhYU1EBZ7HgqZMVOYMboqsgKCyByc58GViUUo3TLq8hj7ClPi773vKqrzVkS1rz0X5atEbpRSKGMoXEHwnjwULF26lAMOOpjHHn2QlSvXc/EPLuWT//45siyTWm2fhsLOmr7/kccYH29z8vNfzsjoeo57/it4ZMME7/jd9/Dm//b7XHn97ciOkBWfJSYuk4u+dxlv+aXf4MBDn099dA2IpWZTtM+5/caL+eAH/oJf/dW3YJPdEzqZbhd879IrWLlqPzIfPdrKkzDaIN4TJC5SMhG6Xp9anDdTeUD9y47YfDHDheK/C8U5B9cPofLcfam52juvIDGWGXwEzBnfjZknHNtP/vUXHgzemotlJcyfJBtMXgEzzqHcNz1OsGd2ojFAV+K9d4wzt1eFVKJcjGPQo93ZwoyFliLPUUp1PVrnHFprgvckaYpSgenpSQ468CAy53E6Yb8DjuHP3vvXZPtqHXbJ7OknHc9RR5/A5s2bqS9ZSTsXmqNrOPbUc7ntvsd51evfwq/+0psZG2/JSDPF/JiIVfzwult5y3/7NfY/4lSS0VUUeUG9njK59Ummtz7Bf/zrh3nD685FKbPbzufKq64h84F2Hh+awrnS3fP4IkdbhSqFRHp0r/lBdrFAOrieUnoGCM3l8c0HaLvqJTpiMhBfeoqJ6YnHeEWS1MhchjIGrQ1Z1iKxlnqa0mpNo2264HEt5P3vuk/gSY3Ce4+b0ePMAzG8UhVKE4XAUEqjjEIF8KFAa9OLnyrfF7OOod9I94sSmMoEEtug8Bk4jzYpMWpdsVRmHtvusApkoaxYI7ITlNY4FylgzglLly5lxeq1jE+MM7x0ORufeJAP//P/Izgv2u6+Z+a5ZCrvFPLD62/l9T/zVlbufyTrDjySbWNTAKxbs5LpyW08+sh9HLr/at7zrl/n9T/1cp7tvYweu/Lbcu7v/D2muZzRVQcyNdVi1aoVbHjkXlKZ4p/+/r2c85IXonZDQqyyrOjIu//n33D/hjZDI2vwHjRRXEcpjXMdlJYZMc04iZw/rrejXmtl/X3Cqv/Pd8kWAqiduczGGNrtKZTWNJtNptstAKypxZimj+sopXAuw+rYCSbL2qRpivezhV9mHuPi46CLte44i0ecx1iNMra774oyppUCoyMIB0MIPkpbGtV9oXRbwynfVUPrKa1BYlKKPEMbg0jAFY4kTWmkhiwrEDUX0MLOgO1iXpyDoQqjFYVz1GsNxifGuf6661ixbAQpJtj6xP3cftPVrFm74ln9/D9bTaf1RJ15xglc97m/5cjDV3DzVd9i6ZBi6WiTRx59jI4zHHfiWUwWKW97++/wm7/7HjqdZ+98YtvYlLzz/36HyVbCyLID8D5hZHQp9913K+vXj/CtD76Tc176gt0KtABZITy84WmajRF8iBnsoGK4IHIy/Rw9GgMSirj0hQR2Jjwwn1Xb2RmS/84UCbRaLZpDo9RrTYrcM9RoUk9rSPBoNKlJY6bfCbWkCTqh3cnRNokJqTn2G20+ENqNpgz1+hBapYRCCEWks6VpgzSN/eGCA5/Hv4Wg0dpiSCAogivF8L3HZXFRYkhUGtfxUBQ+hlN8QCtDM22AC0xPFog3BNGzxjb+rvuq12ba9q7NglziwfCHxPBXXuQsGV1CrV6n1WpRT4fZNj7JV7/xLbJ251n7/D+bzQKkNga9p7Jp+chH/pV//NDHGF1xCAcedhTtDDY88QTNxijHveBlfP4r3+SBh37EA5d8TQ576atRz6K2GhJy+R9//H7OP/98XnT2z5AHBQTuvet2fuGtr+Y97/wlVi+voVRztx/zpmsuZMOGpznyhCNot313Ohm8H/Asogp/TyN1UNWqv1pr+/f0YvuJVdtW8+jYDnbPXawNPsCjo8uYnJzEJpo8byOk4D01k5LnbYIzNJeMkuc5nXaHJLU0GsMURUbh3U5VXO3qi6n/nLOswGiDMTGc4XygXfQxZFRsHVSxVzyA+FLkxRMKwSpVShlC8AXOe7TWWJMiIZDWmnjvyYscm9ap1+u4wqG0Ju9j48yX/Nzd1p/g9F7Kyrjo2ddqNYpOIBdYf9AxfP6L3+A3fu2Xd/sxPBdsRkH5cG1IuSKTX3nRkXzw6zfx8U98ksOPP50lw8sIQCtznPbi1/HoA3dw+i++h797/+RuUXkPYUq0Ht5lAHz0igv4l0/+G6eefg4SAk9v2EDRmeQ9v/0Wfu933k4z2TMSN94X8vWPf4isiIR+7wusNgRKBSfnMRhUkG4Wfr4SVVgcyM637lzgO1usZiHBk/kBeTHWnppGBUfN1LC1lBAKjBFEchJr0NYwNb6FRr2BWIN3OUan8ZikamrZb7s/zDLfdjQJYiwuSK8JJYJVGmNi+MM7ITiPE0diLc0y2eS9x0tBo14jhIDoKjRhkKDJBcR7rEnJOhlaWRq2QSsr0EpjE4vLXazqWmSydGdsodBCCIIqtW/Fe7AJK0aX8lSrheQFShuuvOpy7rzgC3vs+H6SbZZ6R8WtdXkhZ515Ev/w4X/ljpsu5egTX4Qxlk1bxxldcQAjI0v53Xf9T26//XYkeFF6x4Pm3rXF2Ia66Zv/xR3f/aIcevbradZ3jhkgviV/9J6/oF6v08mnefSRBznvFS/nT3/2RA4/+2cwds/FmZWy3LgpodlYMkPxH+JN3SuNVBgMfp6HaTEgO9hgcXvrDG5f6+0D1GI84PmOIbEWaxXtTot6TaFUhhXN1m0bWbp0BUkSGB1OybOMNK2ReWGqNU6jORQz+vNWmy18brtqIQiBHKtTQum1KhOlCr2P+gGhldNoptRrgA+0O9t4cssWxsbGaGdThCCMbXocEWF42RqGhoZYvnQVS1esoNkYIanX6bQmMcaWoAZG90TVk7SXvFqMzZXkXCxdbC7QrcRuRBRKa1QILB0d5cknHifPYXhkhObwCP/ftQ/jghe7E8/8c9nmlUqyaS+m+ff/55/l379wPhs356xYtT/N5lLQiqOOO4uPfuKzjIyM4F1HjN2xkMKGJzbxjt99t7z9ff9Brb6c079z686fSelhTE1v48QTD+Gc33ozv/iWn0PvjWSeguElaxgefYzgwZjYajo2YtRQOIxNKEIMKRhhhvhMLPMsM8M74NXMNfXfXuvyxXjC1bYX4+EOgp8POcHlLF0yTNEZ47obruHBe29BOh2S4VEOO/wETjrpFKyuMTE+RXN4BF1v4FwxIJRtym1v/+Wyq9Y/JlmYjpV+gOtkWC3UapaG1WixPPbIgzz59OM88sCd5NNTlFUQlFqZgKC0ZtOmRyNxGAXKkjZHqDWanP6ic1m97gC0genpaQIaZT3eRVZAYpM5j3GWaM88Yk1zFYAsBMqzimRQdLKM4cYwEgRrE2omwRgYG9vKmvUH8clPfoK/+rM/2t6w7rMBWxQQBcnk6U0t/vljn+KLX72YzdumGRoaYfXKUfDT3HvHVVzzhX/mxNf+wqKBzblc3vPH7+WGW+7jgIOPZHIiZ9NTGzj7rKP5m/f/6U7Hgm89/3Ny6Lmvp5EYrNk7pcc+iPz6732ADZumGB5dEbuZSuSbJsqQZRmNtEnue16bmEr/tSxflVg5NFg9NWhzeXZzgZDWqrvt/v/PZzsS+53PTIjT7nqqmJ7ezAXf+RKtsU1AABPLWPGg60P87Jt+lcbQcrZNZIwsX87E5CRJkpaA5ZGdFJDfpfMUX9KgIEiGVUK9Zsjb49x/7z3cdduN+NZ02S2hZCEIVCp1ilDyqsvjV5F1EZQuGWs6DkVzhBNe8EKOOuZ5JGmTiekCRJPWG/iir5ybstChjy2BMvMC7c7YrG4aKpCkKUU7p56k4IUrfnAJw6N1XNGi3rTcfce1fOtrX+Q1552zz7PdAVuUCGhVXeWKTH7/t/87X/7qN/jOBZfyg0u/x9BQkzzP2bxtDCk6opLFgWThYLIdOOiggzj88P0ZHV3KlZdn3HXvBr75rUsI0pad0WnYEcDfXdbqODZseIL6yNroKUivJDfzDqwh99lMIB3AzMqjjbFL3ysFLUtFDRFUKy+l3wPuSlIqg63oZN6XnvLCAKTK7cfNeYyOhQdVl1opEyXxV09ROGoNi+vkkaoVokdmSdAKUhPIWtu48FufozWxEZ1oQpFBAWiFsQm+M843v/ZZ3vK236Ke1pie7MRsPyDiyrPdsXBBdY7SjfFWANgPTKVOAQlBRQ3h6u/KO2q1GioIebtNvQmGgntuvZbbbrqakLfRRqGNhqgigvjYjqYL4EoRfJwRaB2r3GKxQ+gdk1KQeW654jvcedMPOfsVr2f/g45hbLyDLxwoSwiRaxsUJNoQfI7SQuEcM/xeZWI1cf9syEvvPPtfLNvxhPs93VhwI/jgSGxKY2SYVj6FtYo89ww1R7nljnspvJPE/Hjw7p8NtkOKy1U8N/hCfuO/v42LL/kBl19+OYcddggv/vm3oZLF0akyNylPX30RmzZtZXR0iF950cHs9+LXknUyHn3wCb7+rUt44Tqz2xJne9ra7TbtTk5ziZ6XTbA9j7UypaQshNCzvFiRvrYtzN2IUEIohVPK7y7QqThSzHocUaiANnqXXkURc40tz0Wo1Wp02tMMNeJLVkKgWRuK/8fTbk/yvW9/nunxzYBHisgw0BpQxIRYrUk2OcFdd97JkceeSnARNLz3u6VLR6lpM6d5B16XAubeM9Ss431OEGi3prEEVi0dZsMTD3Hl5efTHt8EeIwtixvEUxXdmnJsfeiNmVZRtaxbSadMya/uDjrB5RhjKFqTXPS1L3LcKS/hRS87j6c3jVEEzcjoMrLMkZiE3HVQqiS+dYWMVJ+IT3xh9gC39/nMl+zii1Widx9fQwlgUgsF3U7Dy1eu58orr+UPfufXtrutfdaznQqCaZOoNLXqVa88iw/8zf/k1/7721VaXzxvVauEux94GKU0+x+wjqXPP49QwG+87BBE5ey//gA+eeE95J3azhzeXjd54BomWlNg57vRF7GNfp5t6OPZlmLVvlyC6ilHxbhwqQ/bL3oiUZDca3o83nIB3+X1VtsPVH8DEcGr6uUQS1Z9Xympyz1Gakgee6RpgU57ksR6fDHJBd/+ApNjG+MDqqJyljEpEgzeq1jYUCpN3X3nDSSpIS+mIhjvIHE/CrDLrLFWoSen3bPS2yuvUVHk1Gp1Ou02rVYLrRW1umL5kpQfXv4dvvfNz9Ee24apNUCneAdBFFSUvuDwvsD7AhU8WgJWR/FuEUFrYsWgruQXQ6n9EHWLvS/TUUZx5w1X8MXPfpTRUcOS4TrbtmxEC3iXYbClsL5CK1OWPMdzlvIih7IFzsIt1yNPeT4O7gy9ZIkaFnE1g7VJXEcbMi8MjYzywysup3375Tt0vZ7rtksZB6XqSqkdj60qaly7IaBVgs9aDDdTXNFi6ckv59XnvZjpiTGMqvN3f/dhxD/7dRkmp6dxRaTtzPXwL2SDBQze+/Lmn3uZdzvz/X2gUKCn6zp7u46AQ8188BS9zgQYEptQs5YgDpdniM8YqsP4lif42pc+SWvsacAhPiaMjE6ipnb0b/s6BcTtZ3mLJE1weRu9A/Os+cZYy2DooO87ZYcMgFqzUfKAPaNDTSCQKM9XvvhJHrj/JtAeZTW+kxHL3hLAxnNRlOchaCUoLWgE7yVWxxkIqK7ObbwOUUXMhVIVTMeW5yp4lBXGtzzB17/wbyRWaNRStOQE57E2PqJF4frE5003/BPP2bBYPdxBjeTe2FSebwT0nshPIDFp330ZMCqhKDx33veT0cJqb9kz0oNMKTB2iFUrV3LiCccRfI4OBa7T4vWvP4/7H7gXKTSFS/n61y5AvIh6Fsu7jU1MAvPrDcBs5sBciS4J86hJQa9HV/n36mcYWN9Xal/9es+q1wR9vleXQ/rEVU1v3arMX2KBSJ7lUZfWO4YaFmOEO2+/kVuvvQTwYENJlyqiwEnwgEJjCMQYpk4NQRS2ZmKUw8eH3YQoXbgr9K5KprEcDVw1W1BR/EZExa4IHtKawece79s06pZvfvk/mdr6VDcGIT6W5opIBFylSpc5clER8KEsPzYKHWJYJo6birW7fTMOEV32Q44hCaNKDV9XoDRMbn6Sqy/7Pi99xevYtHmcIOB9jNJqa1Dadq9rvJ69+LSid63mHRvpyWfOq5jmA4igVCwtFy3lGGjEK2xSIy88Sqdc+aMOedGSNNn9RUI/ibbXwTbLMmnfeQWPPvIIK1cu5+BD1qNVlLZDHJ32BL/1jrfz53/2N7gCvvrV2zh6dAqRXJR6djafeyJZ26ULbQ8o5gPZynriJzvm0FelrhLKHllzjJR0s/yBqpJt5k9ivDhUE564ftXOxaLRNiA+o9nUjG97gssu+SbtyW1gYrxZigLRYEycyAuC0eVUt6RFhTwmgo45/mR8iImqxDZwIWb057NFVdT5UPadrZKGlIAXx8eLYIzGaJiammT5SB2F8M2vfJqpLRuxicW7NiKgVNSuVYoyJqtKV1+DKsMAKoZRfSVoLoBKoxCChJkAKIDWsXRZabQG5wsUAYNBjOL+267hoEMOZ8Wa/ckLcK6DYDDWdDUWou1Y6XJ/iErpmUJF0E8Bi5Q7L7G/WtW3rJqRaCKF0RgLpo41cwsH7bPZttfb4ihluP/hH1G4jNVrl3PsMUdQZNNYpQkuR4mnlhr+5I//gKmpzRxw0Dr+6auXsHnT5r19qIu2sYnJsrxzx2v3B0FVeY3y/QmrstGjVK26A0ECXhS+7CYgosAHxBd4CjyuuwTlu4soQVQgqND9GdtDVBnz8v+hWhR4HfuIhYDCYaXFUF245cbLuOCbn6U9vhEkB9dBXAdjYhgieE/wBUZHcA+ErpALChrLlnPkEUczMTZFYlNcqUNAmD2GiwnNDIZjFGVPt37PUsWuxt7nONdhZDgl+A7333ULU5ufRBlwRRaLDYwiNgx2SHBYoyB4jEniy8gnSEgQapAOUxtdyfCKtSxZsY7RlesYXrqGdGgFKh2FZAh0HZSOzBEtoByFz1EItbSGDz7GsrXmh5ddQN3GpqhKRS/Tl3KInjBjCVJ0Y+5VrH8hGc4Y4++FigaX4D1KaXxfcUW3lY5I1GeWwNLl67jhlpvJZ/XV22fz2V73bI0x3LwtJa2nbNr4GMPDQ6jQQTqOWpJS4Oi0pli9Zhnvfut5/O1nz2fVmtV85J//H853xD6LtBgqa7Va212nAlXVl26fy3vtCsfsIPWpawNp+LnapajyHav6vdnSQnCYvu8YARWERAeUznjogXu56fpLoZgGHWUCxYeY4BLi/5UmSEARy28L7zAmidV1TsDWOeeVr2e642gMj5AVHmPrOFcwSCTa0URjv1XvrP4taGNwnRb1eg3tM1xnipuuvJgYZw7ddST40ruNIxU1AyzegUqaLFu6iiOPfwErVq/C1FKMiToCOpRyixKvrw+esfGtPPLIQzz8wK341iTomGBTJvJvs7xAKxtjusrRGtvMls2bSJtLIRhMYnHeY3S/dztXXHr7Y1XdfwsVPGhVUtpKedDqPvXek6aGPC8wieXee+6lnu7dNlo/zrbXwVYBd999N0PDQ5y4UiEqRP9axztb+8gU9VmHY877ad4wqfne939Au5Xzmc98GRcKMSrexACaSLXRCMr2LrzIpCg1ssdvBO868sEPfzKW44bZE4VBQJ0vPFA9RGbODgChC4jeB5rNJp1WHuk5Pqdeq5PnOcoElMSW8EpHSldVR9HtGKFNPIaBFjxGKGlNcTHGoA00EkO7Pc0999zFnbf9EPI2aIc2geB8l3gfQ5kGoWxyWD7MhXdxSt0Nuae8/LyfY7i5glYHlPFoXUckoMsp9o6GUGYkGLutagbBKKquifOkxuDbLRoNzQ133Ay4yC8ORSxTlcg8EBGUjiAYPKT1EU4/42yWrd6PJaMr6AShnRU4IIih6FDqYER2iFbxZbNsxf4sX7mOk089nScff4hrr/o+xdRk5LMqHXVuJc4qjNV4PHfefgsvO+en2Dqekecd0lqT3Bfl9elrnbOTd3i3aKTL564EzT3eK7RSFD4n0RZRAWtV98XtvadWtzz26L08+fRTsm7N2n2Auwjb62A7PtmiUV+Kp+DYIw4ghJi5rqd1Qh6naSmgxFN0pviZN76Oxx7bwBNPbqbdEv7j3z/PAQesp15PybIM8fHiFy7j61//uhgdqDcbfPe7l/Ht735HVnU2UUuSPVbsICJ02nlXJan7+SIBIywY462m+D3TSjE9NYUETb1Rp16rMzE1xshIk+mpNolO8QjWQzABgyZoVQKijqwJoodTeZFdXmjwLBmpo1TA5W2eeuopbr/5asa3PA3Bg3KoRCHeEVxZ+aaJIOkEKaW1tTEx1mc01ia4wuOdgGlw9ivfyOq1B1IEAxrEJDGOWB6DWWRka0ExnSBUxNZuzq8bC3fUU0vm22iteeSBe+J6oYilFCGehVKGJK1RFAEh5cyXnMshhx1DFsCh2NpyeBQmrcUxFyHvZKQ2JZT78kGwonBBsGVxyf4HHM3Pvukg7r7rdm694SqkaGOswRU5IHhXgEl49OF7cMU55RhXL1pPTA1UgDtwtwg7zVOe1bmZ0NVK6O8m4r3vUg8L5/EP3LRzO3wO2l4FW1e05dErLiDLclauWsHq01+F1baUoctjn648x9RSCJXn5XjHb/0a73rXn5K3M558cpz77n2cLVs2kedRjm56eoo89yRJQpHlaGPZMj5JLWmQ5zmFz/iLv/ig/OmfvpNmc/eGIWzSUO/+0/eJSWxsTz4HyC4MqDOt3x+L1UdVZVSlTGWo1ZoAZJ2MYDKGaglZa4rECAYfM9YShUXE6+7sUkLAao0uEzdGm5J4oAiSoILnoQfu4v57bmRs2yZweS/ZZmJlm7hy28qgUbFddxAUOnqz4tDW4DNBvCLyuTTUmpxz3htZveowsgI6HR9VwRz4kFGzgJJeYmvAtpt4DL1ij7m8vSocYY2h3e5gtY73TxAUcRaglcKHKIcoWIpcGFm6jrNf+QbqjVEmvcajItEgLRkWomnnDoOlXh/BF31FLThcpB5QBIMItCbajAwNcdyJL2L1mgO44uJv0pncAgqSxFL4WJQSioKp6SnSdBlOa7I8jy+i4ImMjV5CK94fMmMc+k0NIPCc63S3E587QxmjFR/zBrgYHgoBY0Dr2FNvYnJqweuyz3q2V8FW2zr3PfIjUIbHHnuAJcND5NkE9dRSKirHLHaIb1BrDK7ISG2dv/yVn+L62+7i+OedxvRUm6IoCPhISm+3ybOM8YkppqfbrF1zMFu2TbNl2yRZVjA5sZUv/9c3OPmkoxGXibK7r2ldkXfk9/7wvaRpOiu+uCMgW1k1xZ8z/CYGpSx5nqOVjlVN3sXwi3KMDDcR53GuDLEoNcNjqZIe3ue4LGdieoLxiXE2b97M0088gmtPxX2HAnCgQ/zZTwGDmIkXHYGt9JkNMXONURQl20AlKSH31EdXcPYrXs/KVQcyPuERlaKNRZkERQdFVSTguzqysHiA3RErcs9QrYlzbUQ8zkd6lhdfhj8s2iQ4rxlduY5Xv+YX8TplrJ1HJoEq/UoLNonJQ8RE+poH0YYgHl0OWJRUjuW7giat15icajFtM0aX788b3vR2vvXVzzA9/jRFUWlneFSaosvZkmsXeAnUG3UKN/fLaD7K4I6Ok8JEwA0xrDOXGR1fTEqg3ckWve3nuu01sC18LpkTrn8ilmwee9SRpIkhd4rgAjqmgIlPdaSbkCSoIkPpgjWnvZjXnnY2VZLUWAsEsk4bbSPZPi9iZtR7CzpFKfjwP3+a6659gjRNWLZiCXO0S9hlO+yIo3ngqbtndM/dHtAu/gEoKTfddtqxaozgsVahjMK7jCVDNe6773buufO60vuhfFh6hQQhBDqdDs45Ql6Ar0pKyxJfVRJHVUnjCj3hHGMi7zaUdNM+/I0lqpQVVkKMA0qKFIZDjzuVk15wCjppsGWihZZhTNLA+YzcF1EnNrGID6UntWvj1vt+GQOv+p9VYCSQCxhjsbWUg486iYfuvBaw2KROEaIA+NLV+/Oq170V52tMdjxJbRixFhCUz/EhxxUFKDDKxlJk76PgTp9piZ6lAARFkjagrhE8uevgUJz7Uz/Pt772WULWQhkFopGswJiULHMobajZBF9U4uqqB67lfRHKir8dpRfNfZ8qdKWN0VcI06UlekWwglKKqRUH7eAen7u2x8E2KzqibY2t113Ety6+gieeKFg6uoyjRjoEn5GmFrzrKx8VEEGnUeHfJAl51kIRs7JaIiE+a01jrSaxgnMZhVcx0+wcStVwQeHvuYpbb7mDsbExzn3F2bz0pS9Gqd1bHCEitKan0WX5UwhqjuTMznlhszcSSfmNep3gOhRFC6M8Q8OW+x+4h+uvuAh8i54bqsrKhCotL6VIQcn/rJgLKhLZezJTfauWW/O+t9lYjhpXquhocTsm7ksl2Poop7zwbA4+5HCmsxzfDmBqOAcinsJ7hLzshykQwNraDum59lsPNPqSR+Xn/doPjeEm7akWzgSsTTjuuJPY8KMHyKbGomepDMedchYvOPUsxqYdhXeIsjgfMBYKF+lsadLA+xxxHq8ChgRtepoVihCHXnkkGETHwW3nkbmiCIjS+GBIk2Fe87q38a3/+jTiY+y8NroC74j3lUnKMt2Che9eQ+gTQdJzqMFtd7YlZsb9G6mFuizwMCWvuGTWKMXwlkcX3t4+69oeBVvnp+WH193O57/4NbaOTZEXOQes3Y/x8afZb/URkceYxQSZTmrRbYrOWMyOBsEXnrQ5DL7AueiNmSSNvEcRCDF2FrPYBdZA4XMatRE+fvWTOBcYGlrCH73hVFyx+xXw01pD/elfflCgkjKc+fddBdlu0riLnzHWGFxBog2JFYqsw3VXXQw+j2DZFaMpUTN+EShdU2Z6f/06AtYainKc4nNZ0sRUrPO31lIUOaES+a6eZ6GMz6YcfcJpnHjimaBrjE20SNI6yioKFyIgKYeplS8mIm9YvC45uYuz+UGjqrSrzi/S0KoauqmpNvV6LNV1AvXRZbz6jW/lyccfYePGTaxefyCHHHQkW6YzRKLXbYidGIpObGQZQlWzpUhM7B7sfSnPaE059n1vJ+VRJW1Z6Uh/dIXHaIX3Bl8IQyP7cfLpr+bmH34blaaccea5GJsSvCHrFIg4ajWLL2cjvtsJQpVTf2Z1udjZMJbSBq8piy2q3EG8B7ROynsyPqhJ8owUof5Y2m4fKVdk4gP84PKLefuv/Q5T0xqd1lgyNMSaZU1+7g3nccrJJ1KzAcnaAOhaDclzVBKnaTFNHalgJknAe8Q5rDaUTHNMWWvvncdojUpSnCsQgXpjhG9/60L+68v/xeiy5bz0zBew7oWv2mNdgTuFL1tU0/UKdosn2299te9BCtJEo4gE/U2bN0De6RWDEUBi+KB6COPUvzomKXWrdJlokS4mF0VJ5ypjctEfi/9CEIo8j1tRxNiCj9fL1huMLFnBmWe9mqHhFbQLaGct0rSBI8ZKrU1BhyhtqAUlPjInEovCkBcdEmuRmOefcxjmBJB+XYAZs4rZnp1JEgrvSZKUTtZBgqNmU9auP4yDDjuBImi2Teakaa0sJBCUylEqITHSpUxVrInY9tyhtCJJUpzrEIyerTpWHpcKUIRYyux9iN10jWWqlXPIoceybNkQQmDJ8jUUPtDJM0zaQKPJJbI1/EC3DSnZCSJhZ5lg81ip79D1ZMsXry75tyLzxnX32WzbbWCbFS0JusbXvn0xl15xLY889BBrVixnZNixYmmD33zVqRz18tdFdynEuGwZHCQmBOJPgi7/VNWWEzPG2paeLFF5yTtUqvFFjqk3ydod0toQRTBs3tzmk5/8PIceejjr1i7jXX/w63sMaMfGp+Xd7/0HrFUE36HrCZZtrHfUpHzPVLfwYIjZB0+jXqfIWrgiY+WyYe65ezNxflfGuqvMssRxli46Uv5dleWl1U7pxnUpaWJVxZqqfMK+Y0LZGB10BmyN9Ycex+GHH8OKtWuZyjzjuUYwqDShIMZxlbExrug8WpXXUcqXQOFReBINoWx4KOWJmz7uchChksjoFtmJmQHM1RR39siXgBGKskIKIPKC8zIH2CkKtEnQ2uJcvD9jGXRV5twb2y6kK6BsceNcgVJJb+LAjP92zWDKSI5CKXAhShp2xNNYtj8SAh0X48/aKjwxGYyKQCt9LxFVgXgVshjYl2JmOGHwZTXrHlUxKG8qarfyeJ+TpgnOBYwJpUKckCSGRm1fue5ibbeAbe4K+a9vfIdvXngZ99//GOtWr6HZGOWwww7jxWeczEvOOg2Uw3Umscb2xRG7RM9Sj1NX6SBmTnUlei/lVNXnHUw9JeQ5ab2OLwrStE7WcSTNIf78vX/GsmWrKDo57/ipE1Cy5zKmLgjZHOGJxfNsB/iNEh/yUJ139TkORJMmdaamphhqpGiVkuc5jXojjmlikSLrfi92Dai2KzN+QkygdTUVSnClLOWsXnTd95uyaG3xIbbVrg2NcuyJL2K/9QcTSClCYHxaQKUEoteKURh0V5NFS6yME4ktv1HRi0XpKmYxYLNbtwSRMsPfHbDosVdhk+04WhWdKY6NxPNXCoUdEHfpNzPwc6Ht71w7oegwR3pY6MaOqkBICaJ9qmWzOk4s0E6pAlit9KLuSwkSObtBCGX3ikobQmtNUXm6Gur1Hw8Z1GeD7TLY/sM/fkTe9KbfYsPGcVauXM3K4SUcc+gBvOiMk3nVq15OkghFZwKjBVVRicpQQK9uXaNI4wVVVYKjAhvVS39DjNlaS8jzGH4oQwfBQ9po8q3zv0O7kzE6vIxjjzmc/V74avakYphzgXY7j7EsZoPszraelqp/VRWDLJW4sqxDrV5DgscVBaZeZ/8DD+TWG1PwnVgBRUxCzW7OGB/SCDhqoItAVcIbx10pG7vGohAX8Fi8Slm2djXHnHAaK9esJy9gou0wicGYBs51UDq+2FTpTZf6WBHIgoqeqFZUw6RV2m0iIHikBJiIn5r+4auSXaLi+cVxgS7JfxFXuaI0zVXGHG3X4/rztYVfjJqZiC7fGxWjpHdS/dTCLugObkCrOf8ex3zHYrhRktLHQo9IkphhSinMoc/foW0+l22nwfbpjY/Lz7/l7Xz8019k/X6HYUwN7QNveO3Leetb38jQcEqRTUeSuAooXWZWffmA6wpUyzYuSDeHM9s09E1zJTh0LUFcRuEhrQ2RZ572VIuPfvSjvOC0F7Fq2Wp++3d+eY+FDyprPnFzLJVVTXwIc05pd8Z6vaH6tqECSZp0+bImSdk6NslQvckRx7+A+2++mjjxB5QFFbrhARHplmJ2UUlVtLDeU6R1rP6SAE4lpM0h1h1wOPvtfyDLV63DJk06zjPRidfO1OsAFL5AgpAa2z1+rWKXVgmhOzORylUuy1kjCcIjmCiuncQeW0rN9Ca7qlV7IETYD7zzkVV6ccvF3047IxVZedwwG2ijJ77w/ufTkugWfQzck4OPx2D4ay46nlaKEGJJ99q1+0p1F2s7BbYScvnYv36WK6+9mTNefC7rD9mfnz52CS972x+wctiCdAidbSRGxSSKSvBZFgsWVAwRCEXvQRcDUh6KcuW0sLy5KyAIFR8JlNW4rINSirQ5TNbxKNvgD373d6jV6tx8wzV84QPvotNZuC327jDnohqTrRvcbthdN0Zb3sJlX8ieqEoQXOEQYxhqNBA8OtWc+LzTWLl8BbdefxmuyCiKAnE5M5+tiupRWpesUL3MNCYZZd1+h7J2v/1ZtmI59eERtEnxHjInTE7HgopQtu2xpY6CKB/jwMHE8ICAVNq9IRAUZVLIlxVbvutDKhW930q/AaKSmdaanixvVAuTUJWOVvGRAWbFdt5vgwmdfvJ+VR01aP0A1gO7uUMKu0rj7gmTmxnXLnq7vRCF7GDTx/le/LM+DxFglYn3SnCh5A/3xijuX1i1Zj+efOQuqdeffeJQz0bbOc9WJTz86BMcdNixDC9Zxm+85BBefMapdEZqZJ0JrMoxVhNcEelQmSv1L22XljSTptJHT+r+rXzDd4OOxDs5xNbRNjGI0mStDrXmMr729e/y8EOPggq8+91/xNKTz97tnNq5LC8K8jwnbeoyFhg/3/nwQfmSMYOfx5vciy/DCMLY1CTN1DLdzglFwdp1B3Pwzx/G9NQ4E+MTTE5PkbXb5D6LfFAEfOg2EjRJQrM+RHN4mOFmE5s2qNVHwaQED+08Y6rj0cqjdBKn8SQYbcqWjNGb9ZXajTKIaHyIcooBH7vPVqyzEMprW13fKhQgBN8/9e5/sHevKzsIrv2mKw7yM2zzhTgWk/mfywPf0XsxhIAohRAiY6Ib74+l26I8rnDst25VV8d5n23fdgpsi6LgnJedzaf+7bP4Q4/mb75yM2/fuJmf/u2TSBtNfB4BURkhOI+upSAqerdJ1R+0ukgV0LrSuxpwD7s3ShVGiLQT7zym1qTWrPHYYxv46tfP55Wv+Wk6U2P81E+dt1eAFiLYdgpHM6hueeWO3NyzJe7MjM97BQPl34yi1enQbDaxUiPzjlQlmLqh7YR2BzBLGV66giVrTOzOquiCrVU6inujo2yMA48QCk9AGJ/KIYntXQRFYm0vFEBUE6sSNUoSrDEkNiZe2kWOSmLcV8rmh92weyXO4j1KCf2zXR8CWsdmhiFYdHSv4pR2nqu4Kx7kQqWoM9fr92j7ulfE/81zYDt323UBtqoIK3vCbe8457vXqu3tzKujH+wL8TiERMWZhtYa76K+7urV+8B2R2ynwDZNU9XuOHn/X/05//nFb9FoDPOBz13Lj9TneNspy1n3wlcxPT1Go1Yj+IJQOKzSEWilpHN1n6IqKwx0q5FCX8yuz/qCuqasFtM24cqvfoZmcwQX4J2vO3VWYcGetKJwuKIo46hmu0C7UOuc7VsZJzWGoogUKa0UuQjGld6ajrFRL0BbIpVKz55yKqVn9LGqxtvUEkQcwem+rhEeLSWzVEHwPjYiVCAOpvOCVNvIqVUuTl6CUAUKugUZpqT99W0XYnw3lC/Zqol5xPTY3RfTu017XlaPaD/zvLYPdgsB2K7o5+6sDcaM5+OvzvTEqzDb7rf+OH9lscVRwBhDHoQQPEuXLt2hGPZz3XY6QdaoW+VdLucdPsK/XHgvV197C9/4+nf54eVLePWrx3nzm34GEosyGT6fglTFwgVdxmjRiA+o1KKKIj5lWlBBysKnigrWX0KlEO9RtZKNYBOUUpx24nHcsulubr3lNu4+yHLWKbtjaBZnk60WQQSdWDptR2J6gLszwFolgOby3JSOU3RVebkQs/vdh8KjdMD3AZIyuidZWurcSijVtUpvBYi9wkQw3kQFL9F9bpF0wdiJoLotgAQvsdV1kAieXsAo010/BBd1LyD2/UJRZBk1myICtryGSWLJQ9RKyPMcrRUewfv4rug++KbiC5e92KpjrDzPOdgEg4AwGD6Yue78nlp/8mq+mG1VqbbQS1fPM8WPCUPXPb49UTAweE8O7j+U+y2cI00NOI/yfUpmISZpN218mP3Xr9/tx/eTbLtE/TI2VeJzef8Zr+XCi6/iG9+9lAcefISvfOP7PPjoE7zy3DN50ekvoFZfgi+mQBG7AEgAbVHWIHkRf4rv49hWD8xMWhIElDGEPC/LRzXOew5+2euRi24D4Os3Pc5Zb9mVs9ox62QZEmJsa3c+HN3689ADGan6XFXrBOkCGUDAlHE1jxJDUD6Kqwep3lVRyMuYqDmDJ3jBhRyjbBkv9eBjPFXZyBjw2L5kluryLo0xXVHpSsxdSdUDDKwSEg1Gq6iEJR7vA0nIGd+ymRAKsnaH8clJXJ6zdesT1Jet5cSTTsLaGlonpSi7x5o0UpHmm74vYIvJ4s9n/QkhYLvT5sWEkBZKVpm+F+DgcSyOjTAQh97OsVTA32W/DIJxFc7qjkPsIo0SVi5dtp2t77N+22WerTKpEj8lr/2pF/Hil5zGP33sE9x02108uXETn/jU5/nO+d/lj974Qlad8jKMdniXY4wuM+WCrtep0viuKLBKlwyE/oteJkq6lJiYPffeI2isgjNPP4177v4CLlgmb72MLJ+WWjq0x+c4T9UOLBNDlP2p4rnM5dUu5kGUUnOge+DdVuTl3yvd0nK90HVby9XL0IARg5SNBD2xE4OHmCATsCi0MrGzg7KYYGIJrQqI9VFvwoATG+v+RXcfTJukEaxdDsGjgie1CamJjL7YMy1QFBntqUnGtmzhR4/eQ3tqkrzoQAjdmGQ1XlpHbdjpsU3c5D0veenLabdzUm3JXY63sXpOlxKMs8phd8FmxnD7QyuqVDsTKgegt66fsV7Pdi0M4f0AWM77Au+pBM3gdu/EHd/fIicKyce+ZSGoLs1QayGEyM3WBoLz/OiR+3eYFfFctt1SQabMsAJwvi1/9ie/z+Yffpcv3zHGVZdfxbZtbd77b5fwgls28Au/8LOMjA4R8hbaalQIEByhFNewSa2Ul5oDaMvPJASUVTEB5yGxmjxrc8aZp3H+BRezcdNmbr/3AV504ot3x6lt11qtTjzKsupqvnt9Vzi3/TYvFbk0Dd0kiym7IZguAMdprvYl1bXkwqakBC2xDFMJXsfpv5SvPWVt90YR56P0oi8wCLVEkVpNpzXF2PgWnnp6AxufeoTJyXF8pwPdGHxkHYiE8kUUOcC1evRe8zxHxCJoxh5/EGvPQ+uiJ+5CDDnsbEh1MMPfD5D9gNbvGfY+93Ou2/uOQ6k4q9DKIDpEdToVY90eN+P3oOLsASNoieursixZ2ySOUX/V3Dxhjy5neSesv4W5hDDj/uzfd1TRGyjOCDFBtnTp0v6M4T7bju1WIRprYg+wQjJ555kJh65bybVX38bmzdu4/oZ7uPTS3+cdv/V2XvayFxHcdOyJRaQDKa3LnvVQcSpnlOxWIhjWRMAt2ysHHwVO1qxeTvDTQMKF94xx5l5qHNxqtbpJFe9j3f8uJcGqsstu8qoHlIFIu+kHXNVtWVJ+MOPeD4MfoHR/7NHPAK8gQu49SZqijYqasy7HpgXGGFQQrImtt33eZmpyK09ufZrHH32Q6clx8rwdg81VwNnoqD4gQvA+xuhVVMoKAdI0odOJib4VK1cy3fEkjRUceuypJWtBU5SC4t5BUrdUgsaRk9sXbwyVpz9zOAfLWrc3Da+iBP3ebGUifu6KLhWrrKKcokApRC4q/kTFsEugQJHEaxwiNU6RRO9QTKmvkHf3320frnV5v/cxIXcTyM0E2R6P16AxEsFWa1UytDVGG1SI3Z5HR0f3Jch2wPaIPlqiakrctLzmp17G2S97GV/7+vk8/fQWtm5dzp//xfv42w/8NWeddUopKuLxWR4bEfpSyKM/O1TNF7uZo97FVWVVlBIPUnDMUUdy271P8qMnttBu750Wy1NTsS1ITCrEaTjM7ckutm5+Pps5eZ3bfFUMIbEQwtJ1onCE2N3GxpY2hXgoPMFoUm3QiSXxgeBzJHhqiaU+mmKtpjU1ztTEFjY9vYENj97P1MQ44jpQ9klTSjClnquUbXfwkRWhVNnBXMUutbE9O7SzKNzzvve9jz/78z/jvX/9d3z/its56PBjmZ7u0MkLavUhChdjtZLnOzx+g1oCc/JQ5/Rme9Y/Vc7zovd93Ws62lX1ouqy4cvb2EfFDxWwFddCAC2lclhvPUUUNa+m8jOPofd63VWgHUyKdT+nKpiIs8nKg51xHEG6hSQjIyO7dBzPNdtjYpTKxnipSC5ve9sb2Lptiv/8/Bc54aRTuPqaGzjrrLMonEeLw5bc2+6DJCp6tkpFcnVFFyMmeJS2pafrS8HwAmtTXnnsWm64/Uc8vfEpHrvym3vq1GbY1NRU+SDrMq61HerXdko4qxbmuuuqzpOQ6XrAMbSipfTqlAGlcWUqyVVSJqVXVCCo4LvdFVRS6rECLm9TTzVKcpxrM/b0NjZtfJINj91H1m5ByKl0WrUSrDWIkm4pqajIdFBKo1VF4qIsFS6BL8YTUFqRpimZ81z+w6t5j8CZB9S5vDnE1ESHwhUE0SAaY2xUcwx96bGunmsZS+0OzHYSWEG6+hBzhRIqcImylL2/x3swdpXt2RwSjqguO2SuoolQFvUMgroqmQCekh1ZnV7Q3eRY7EBcMUHKsIP0vt89zv7zXXA0th/eijOMatsB7yEx0dMeGRnZbR72c8H2uPKvitqJBBE55pijuO/+R3AhCkkbYzAqQVwRvdNSgSl+0cQ2592QQqkSpjXeOYwCURrxHqMNPu9w7Hk/x5rLHmCqPc1XbnwcEZE9Xdww1WojQZeJjf6Hc6YYyaJESOhN+kvywOyQRB+WBAkRc5Tpsg3ivlR3RSk9piABCa6b3SfkJMZgbXxptdtt2lPbeOCRB9n4xAPkralYracEpTwqBJSOIGvKtrxFkSGASQxQ8p6V7ZNoDHN6kt57tEnI8xyb1rj4kkvYfPV3OObwQ8iy22iOgkMz1GjSytpYW8OVVWnbv5yVJ9YbKC1EPQ0V4vGLR+vIvlBd4Ivl4yY1VDKUEEqAKbvK4simHEIRxVl8jg+xp5sUsVGia2flWEevcFD8RZcvmupn/2dKRe1nbQ1WG5JaQpo0sMagtEV0gnMOmdGNokfD68lrLj5pNVusaKYc4yzPtgR8o6HZaCx6P/tsL/YgUzhqiWbzli0Mj9TAxkSJK3KsqerpY0+toshJbJ3CFSRJrawmsjgX25QoneC8i00W8wIk4FygPjSEdxPYJPDIo5sJe1gawblc3vXHf4tSFglF19vot3lBNszhgVXFB1WXWTGzoMP7GDcMBBKb4IqAUglOPAYTx8xaMLrbfThJFEZFHQeNJ9WQWEWrvY1HH3yUhx64k9b0JBR5meSTWK0AJCZ2x/XBoUTwEjBYli9fzvDwMA89/CixdUrP0+xOeJWKwkESutpfqmRtKKVw3kfVNoTb7n2Al57+fLQxFC42XsyrMmACRpVVa1XMdIagLKViWE+43UgNrW2kU2mP1R5tc/AZEjr4AqZbLXzuyLKMdnuKdtZi68an431WFDhfRPZGCKU4T2ybU5Waizi0TqK3KtL1srsTNF8KLWkdY83GzKJWlRvqORkiYHQpVWGQoFA2IUmGeMGZr2D5ynV0/ExvPs6rbN8MsHdvDfqdSoUFvdHyFMmDx5hA5jPECMHFLh7eC/hIOdzfbUCbZF/QdpG2F3taeEa2PYL3ni3bxskzR70sKKtoXCiDFAGb1smyQFJrsm3bBFd8+dMcftABrD3tPJYuG0WrSC/KixytktJD9hRFwXlHruH/PvQkdz52P3de9IU9ekZKGTpZgahYyFC1wt5lm69GFUhsBBDvS0GYACIdrIqUqHpicK6DD5DY6MV638EoGEo8mzY+xcanH+Oxh++laLdLkVkHeGyS4IosshS0whhFcDk+eNauWcvzTjyel770pRx99NGcccYZvPWtb+X+Bx4CDzZNonRh1VKnewqhL7ETC1biC0OTpmls0inCQ0WdMw59EUnyBUIQjOm9uKRPx7UKA8xnWsUS00TrOE5ZTn04ZXriaW647mKCa9PpTCE+dpBVAuJcDMvEWAWVYD1QgmCInjAhgl8Ftt6jTIEq6WBKq1jEQZTeTNPoIAQfsNbiXNb1zGdM+6vJnIrhszRJ6XQ6Zcm0JnQ65FnBzdf9gHNf8wul/G85HhQoMRgEV+H5wPD0v/AHqVqDIxkTcRqtQ9fzV6rs1aFi0syUDVNq6T7h8B2xvQe24knThFarxUknvYD2VE4ynFDTCViDloJAwGiLd3E61Jp2vPuP/pzm0HJ++FDOstu+xMZNj3PooQfzvBOP4+gjDmd4pInSGmMteSG88sUv5KMX3svQ6DCfvexRgi9kT719lVIcctgx3Hb/lcAiWThzebRd6+N4Djgf3TKPMjuc2DgNb6Q1bFKnPTlFKAW/ne+Q2IREG9r5BE8++SMevudWsvExqoQWRpX6wqDLnKQr2uWLS9FsNjn4kAN5yYvO4tWvfjWnnHIKK1cuB2PoTE+TNups27YFrSFJErLCgQhWJVQdImaOVQTcJImeoC89RmMM3jna7TZLN97K0FCTqU6c0VSMhBgT7iUX546LRxaEJ6CVISvaWJ0yMtokz6Z5+OFHmdy0CYht2nWagitQWpPULM5BcEU3hGBsFf6pOlb0WDNKxeKGEDTWxkfIGIMxhjS1ZdK0wLnQxySYeQsuJDbT6XQYHh7Ge0+7XZAOjZB3hE7miM0Xe2NavdVkQLRnZ+QdB79bhYG01ojrHW91rkON+k7v47loey+MoIfUg5d+XWpJg40bN+EfuIbklHMR53DT01hrYyddF0tDlTa8/2/ex8GHHM345CRZ7njwgYc46OBDeeCBJ7jpxrsZGqljpOCYY4/i2CWeIw46gOVLRzn22BO49477KAo1K+a0W89JKSYmxrtVRXM9QIPAoBaawgUAXRIv5n5YtI7nZFRCLUkpXE7WnqRWq5EmhpC18HmHjU//iAfuv4Xpsa1Q8mexMUSQGENwsQ13kEAoYMmSJscccyLHHXc85557LmeddRarV68mSSy+VDbrZO0ucGhjqNfraK3JsoJaox65srAgEThSiXrJqGrMajYmSev1BhOtNiHMTDYuioUgJnaCCJ5a2kC8otVqkSSKFStW8EhSg9wRpQMLarXItBgZHiZJEpYuHWVoaIhGo8Ho6DBLlixhdHSU0dFRRkZGqNVqDA0NkSQJtVqNJEloNBoYY0iSGtZGYH3729/Oww8/irW2W3FXefMLlQr32xlnnMFfvPev+M4F3+OT//oZamvXccyJp+BdQCSKC8V2NyXYao0SFfUodiBnNdf9KeXsIV6DmcfrSxlMYwzNfWC7Q7ZXW2OODDVJk4Snn9zEVKvFWmMIReR1Yi1F5tBJAx8Uf/qnf8b99z3EoYceSe4ErSyiNM3hJaxNG6xc5fA+54rLLuP6G++m3miQ1BJGV6zC2maZfNF7tCGdiDA52cKWQDGXNzF43y8QIQBiaEL1OYZBlRVW5aXyQaMNeFdQqyWEok1qNUY5Hrj3Xh68+wZcnsX2OCqgbaR04QMiHu8K8sKRWM1++63lpS99CT/7xp/mzDNfyMpVq4hth/LoVYrDdWJzwkYtpSji7MP5QA0hSZKux1ZlzKMEX/8ZlfxoAUQwZSfa2LxT4X0srthPTdLe7ySS5FslWyAmp6oXWeXlbs+sTvGV66c9Ps9JkpR1a9ZzyhnnMr71cX77N36Jcw4dYnR4iDRJGDr2dKy1aK1JEjPDE+22C2J2IUQo+d5FUVA1gty8ZQvT023q9XpMZpVlzc65RQFtLCIwZEXO6aefzknPP537H9nE+BTYdBgnOnq3UjJX+sMqpQTiwoyYAXAd/LNRXYngyrONjUOr/USp95Hlq/EH7uvSsCO2V8F29Wnnqf/29v8hY+NTTE23cS4jL3KaOkUKhbYNpqYK/uqv38+mjROc9+qf4fbbbkHQGAOHHXUCY1OTbNmyhacef5yPvus1/NKZb+LLNzzF5s3buPuee7jzjltwhSfVDd722y/F2HSPBfC990xNT6MwxDYzu4EGE1SXzyN9faWqB96HmElPTMLU1Dij9ZSkBtddfQVPPXQHSIExpRerNIjDdRypTVi1ajUvfOELeeNZz+MVZ53OypPPQttYOu19AcFRZG2SWixqCM6hTNRJyIsygx9iLBLgkEMO5sqrrqVeT8kKh7WWhao3Y/mrwYcYL9XEuG2WZRx92CGxRbj35RR9dox2cTxlQ9Xu3RioN1LyIiP3wvr1B7J8WZOfPWktq894DVK0ULF1JYqSYuUFr2KZc1ABLRrRghZdes3Vy0V1Pbx4bnG6fffdd7Nt27auUHq9Xu8mKrfv2Up57jAxMYETcF5YvnwNW8efJmQFJunFSZUYBBcTh1SlttsZnu1YFbKpyoAHBdW1CnjvaDZrJPv6j+2Q7VWwbbVa8gd/9L/Z+tgGHgyjnJgokmDxSuO8Zer2q/jERfdxz31PcOIJp/LEk9s4+OATaLsC7wvGxrcwOTlGvZ7ywx9+j7H//lIOetnP8QcvChijeHrjk9z3wEM8evX3OeuUEzn87DcCv7jHzseVsUaoQMH2WprPssXpfs4onOuaL5MeJiaVSsqULhkaU60JnnrwbrAailiL60PBkiUjnPqCU3jZy17GOS87h1NOOQVbS8AFRAokOEJeoI3GJinBO5I0wZXgYMoKPa01xhpy50jrTYrcUXQ6vPyEo/lPDVkWO0JEgfGi9IRMN3YbY57RW8yLHK3LcIgL4D1Llixh3emvxnuYmppGqVrXq/XeE8JiYpGRleF9VDCrpSkh5LQ7LZLEYo1lYmyaTZs2smVsnJXBobWgFbisg9U1rCkFkaQMb6iAiI7Vb6IRFaL+BZQh4oD4QHCh5Mlatm3bRlEUNJtN0jTt3h8xQTY/PabUze+GvcbGxmIHEFsjyz0BQ82kXb90sJ2Nx81iIuyc9d6WvjxvUBSSk5QcaogFDdVLd58tzvbqaFmbMjKylLGJKR7fsIE8BHyIpPUN11zIR797FzfccAOHHnYkT23aRHNkCVvGptDG4EOGUgHvMvKiRQiOm+68hyPOBWvMjDsv+I6ooPd4/zEXPEWeE3xsLr2Q17X4hEW/VzvoJvooOagtWZbRqDdw7WlqtTrNpctobXuaFStW8ra3vYmfeePrOPLIw1m9cgVaG4osR+HAlYpeuuxPFoRQauOqsqJP6UjtiYmgakqvSa2haE2DsWijecWLTgOBNK1RFH5WfDyCbu//0bNVvam5ij/POPNMli4dIb/7Kqanp0gaO+cxxTE2pGkdV0xGD6weE2155qgNj+CfhHuzFRyjNeICedEhNSqWFfui9FBVSYGLPw1Vr7ZKVU3Ffnr0vFWtDdZYvHPd0ILWuu+FsfD1r9hfFe83yk7Gl0cnyzAmJQ+gdS8RpozM3ZR4p8YtmjamG9pRfSE4XTJUfFka2Bwe6fab22eLs70jIFCasYYlK5bRaec8/tRGjK7jqXHVNbfwR5+8kK+dfwHHHX8kL3/5Gdxxx81s27aFTuaYmGoxNtEic4FWO6fTLli1Zj23PNUBmV2Wq01dqWTPhQ8qyzPH+MQk2phujLGyyD3tLYu1IAVBCirBlrj42IKmbx/GpGQdh9GW4OHFLz2PZGiEr3/rfP7p/3yIM844nRXLRgm+DX6aJBWMzZEwBdLGhzbetxEpYjPOqvmjUrEKKmbPZi5EMEjSFOcc6049mzPPPCPSp8oSU6Xi9FrwBHEoTIy3i3RjmCJxJlAvgfAP//APAcjygqeeejryp8sEWaQhqUXHbJWAL6IHaUuNXA/opOria9i0ZVv8u7VYDUktJdK7IqiY6JdjFN1FI3EpY88SXGw472I5rpKADzGUUoUWKk+2GpO5CjJmiZ8jWKtZtmwJJtEMP3EjWe7oZDmJrSotAwE3Z/J3oZf6nDmFvs9CEET185V791vN1IgdjD2+cCwbGd2j+ZCfRNuro6UUPLnhEZQ1DI+uIQBXXnUD7/+bD3HHnffzMz//Rt73v97La193HijHlq0b2bJlI50sI03rjG2bop0FwDLUWMJdd94zazq1N805R6eTEbQuu8MK0fvZRXdDeXrBz7njwFVlkidK4QmG/fY/kocefARRYBIbufQhh1TTmd4GPo/bVkX50xHbEIXernpKJzMPqfSCI5fWkRhL4XI+9MF/oCgKrDZo3ZMglJLoX4kF9TzbSo5SU7jAscceyznnnM3kdMbE1DRZVuDK3nWDL7DFmFa6rMjSA58rRBvQCU89tRER1WVGhDwnOrOBGa5iVLGfMRZKSXwZqbmXNWvW4L0vvdKyGWaVZCp/DtLBesm4WDiQZQUnnHAc3nuyLGfz5k00GkMEqRgCLt4fZbv6agkU5XbCnMvg3+K+dfclVr3UJEQxpcK5bil2xaiwSuF9wfJlSwiy5xuq/iTZ3gVbAitXLmXp0qXcefuDfPCDn+T/fez/Y9vWFueedzZ/8rrjsYmn2bCsXbecDRseQVRkHYxNTTKd5TgXaLUCI8Mr2fDYOO3JZ+6C53lOq9Xq3rCie1PZ+azy2OZbKs2DIDJj0WFm5rhylmNFbYKEhP3XH8wNN92FC7FPnLKRgO/aU9Tr9bLgvgKTEmSrzyq1Lgk9Qj9AFxRKgZ0QYk+ykn956mmn8Zvv+HVilZcuASVOwatpNfQKGYrCU6vF2HNRFHz4wx/Ge0jTlPsefhQRoSh617Tfw10M8AYJscyUgCiiP6o0TmLCauWKVdSay/Gu7BJBWZ5bMfUrcfuqeLqrYlaOkyaGGCSgJBD7DIdYbh48hx56MCtWLIvjryqPXM2gB/a0DnqzhThNNxidYIziFccfWca4CzZt3UK90cD1jUs8pF17qc/1MtOhx/Hu/c3M8GKdc6xavXrBSrR9Ntv2KtgGX3DA+tVs2fwE61av5fIfXMe9d93HG9/wOt7/1heyctVKlg2NqNRozn35OTx0311kWcZku8XE5CQoTSEw2epg02Huu+9enrzpgr15CjPMPnZbN9MMIH5hL3sxbIVBfmmEWBVBtws8pWyhAq8M2ibkXrFk6Wq+/4PLKe66EucVIcQ4ua3VSk0JYcYlrzrdqlB6SgPH19WpqM4rYBNDkXfQsfckvvRujzn2KHxwGKNwZcKo8uRqtVp5bp40tYQQaLU6/MVf/AXnnPtyssKTpIpv3rGVoaHhBSvEFmMyxzgHCThRDC9ZyhVXXgUPXIl3McQTfOm9etePNLPHo/q8Al4RRHzU/i1BdP/99+eQQw7pglM1Dq6M5fa0GPqHeaZ37L1wzpmnobVmarrF2PhkfKn2sTIqL3bGdmTnkmOzALe83lEydHZcdnpyS9l/bB/Y7ojt5ZhtXf3G239RvfF15/Klz32cO26+gp99w3m8652/xvDzXow6+GQF4HPP6NSj5FlAAmRZgU4TJtvTtApPx+U48bSKjFvuvo/Qcc/IVc/yPIrB6PmLJ2Z4rYuwnhhNFHcxYkrx78ozKgBPVXYZNWdSvDGIsYSQcP3td1FvNDG2jvOCz2LhgjE1EBMXbPllBf2aDqKQbnF/CcTVAhA82sSppE6iZkKtUePCC7/LEUccilZCs1HrJoZEhCzLUECzUS/jl8If/8l7eN/73kenk5c0KZiYzlixYnm3agzY4XBCDCGEEng0SsfzVSaJIQZtuPvu+3j8qY0IOvKKkRn6BKJCFEHS/cBaLiF6sOIdEnwU9ZGAeIeSmAj75V/+ZfI865brpmVZa/Rmo5KB1hatLcYkGJPEl6JNSdM6xxx1LGte+ApcEbjv4R+BSnAi8XhLDYjeTMf0LYuYOQ3YrHVEytmB4AqHCoLpvn8qOl7goQfunTMGvc/mt2ckwv2PH3iv+sD7/4Qvf/7f+cD/+p+MLqmpWl9CK6ml6sznP49QdGh32hSl0pHSSdSMtU2cMihjufzucVTyzLRTnmq1Z02ltndz74hFkBlMoFSeiC8z0xErlbJkhbBq9Xo+e/mPgKi9mqa1SN2t17tT+vJIZ2wzxkDmeXiqcywpCkbHhFDWniZNLN7lrFm1kptvvpk3v/nNtNtZlwKXJKV2hTa0Wh1GR4f51Kf+lb/9279lqjVdUqaEVstx62130mwO9WKQC1SQzT2+njCQMBWv6YV1DKKh3hjm+lvvjEUhQUjTehSNsSY2Hd2OuljvmofeoqKX2+m0+fVf/3WWLBntbqcnCJTM+H7VGrx3jorJiUn++q//mrxwpInm/HvHWb16LUHUjITVzANa/GO80P2pVZgxKyjK+6UnxFOUvzuGhhv7wHYH7Rnjbvzqr/6qEj8tysx9xY555c+rJUv2l7GxMVbudwh57nFBYW0K2hKcsG790TzwyOM4t3eEwgdtut1eVDnwjiR5RKnu7B6iVyZ4dPB4HRM0UX0KlDaEEHDBY9M6Pi8YGl3DfQ8+QbsDVmtCKNAacDkmUQgF/QDR31I+onbJja0iCDOARRGCR9saBE+tViOEAu8FpSwa4TOf+TQf+tCH+NznvsA1V1/HYxueoNFocOjBB3HOuWfzyle+gpGREdrtdvmwRjGdm2++lbGxMZatCvjgUSrphhP6CxwGbSFhmiCBkuGLwaC0osg9a9fvx42bm7x+OkeHgtQYvARsKdLVr8M7aPFu7f+8vFgCqNjJABX45Cc/yc///JtpNGpkWYbWNiYS7Uzxlir5VFG9Tj/1dH7+TT/H5HSLRpLy5NPjLF++PHqZerZToUvN36oX3SBBYFA8faEwbxAp5R/BBNDlrE1rjQoQ+vqwLVmyZF/MdgftGeVuKDN/Q8aQZ/La176OJ3/0AIjDJimm1iCg6eQOH2D1ujV8/+KLmG539uZhx+MrWrK5eQBF/807T3eGnTFRMfbo+rZpQtUzqgw0GANecHlPbyBJGzy5eYwfXnMD1qZ4V9GVorKXqsTJYUZnXoCZXRSrUIIuHyoNyqBtbE1jkgRf5GgJJJGOSmI0weUsGWny+7//u3z+C5/lyisv4cKLvsW/fOKj/OzPvpHhZoO80waJTSKdcxitue6mu1i9ar9YkxFiJVV/OGGhsZxvBqFJIke2zP6jFZkThkeWcsGFl9C+4wfYpEFeeGyaRi6s9J07saCvWqrxgCpvFpNk/WOnceRZi5/7uTfyzt99B+12Rr3eLMG01o3h9vNujVGkqaXRqPGVD/85rvAkSY2Jmy7h5htvZ3R0WbeFe+9aVeGgwevWG5P+cal+j+Cp5nlBVWDee8l1w1XVkEhkJQwNNRC/c/f2c9WetUQ5pYRDD9mPyfEteJfjsg7KO9rZBEJO0J5ly5ZTBM8FF34fCdlefc16pdg22SLoighe3pRz0G0WY93kl1TFDD6iqwl4Fb1aX7ZpQ2mUGIrMkyaWNFH4IkMbmMzbrN5/P776jW9Ez1dpYjPCkisrsaMuYlHYWGoMkQVRenVKdFwwRP1WG582T0QdFaUIjdIQysy8d+jgMSKkWig6E3Ta22i3t5HlE7Q7E+SdSYwOGB1IlFC0W4DCPnQ1n/qPzzG64gCUTmPPMR9pTf2gsDDPNsYtpdRm6IVbIhb5ktXhtcFpS0iG+PalVyK6RiCJLxKtI4CFGO/1SBm7jefsqzhw0DGZFnzJSJD4WRASHHXtyKbH+cg/f4R3/9H/oN1uUxRRMD2xkVucGEstsYiPDU/3X7+GKz73cdadcQ6Fa4M2XHr19Yhp0ikkVojZWEmounH3SiA+EIIrlwpk/TzLTCBWWqG0Kh3zSCHsNoOcMfZlgYoFHzJWLl9Bvd7cF0fYAXv2gm1SV6ecejLB5xSdFkEcLs+p2ThN896T+YKhoREuvewK8mIvv2WVodXJEGUJChIdRXUWY4tJXPTMz2LazlDT76OMKR0fsqXLlnPBJdew9frvEcpW5d4pSCqVpgimMwoutIrlqYoyNis9rlmlc1L9pOIB91HGuokkR/AOJQFrDcZqtILEQK1u6bQmKTptNFFjYaiZ8tmvfQcvNWqNkbILwY7bXGNaAa5IgUgRY/9aMd1yrFl3IJ+49FF8UAi2zH1JnGdLDAuYfrKdSBlSKZOFVbihr8GlRgi+wBpFohVZa4r//b8/wGWXXcrZZ78UrTyt9gS1xFIUGc7nHLD/Ot75zndy7dXXcMwrXk+WtQgiJAlc/LBldHQF2iQURYafUVVo4jGHUJYTFwQWT4McLGaofmqterTCklcNvd526PjZ6PDQjl6i57w9q+vtTjnl+dg0YXxijCWNUcDgXcnn9IF2lrH+gCN5fMNGlNq7STKlDJOTk2WbmRjrCi5HzwEWO5IoG4yxVdYtex1Yv3poQohiPXmek1hhqDHKJy7fwP88dYSsPYm1Ka6TYUxf8qdbFRZ7p0rsgIWn1EVQsQVgUCUFVQEhxN8Hx6M3MLHktRQ2h0iQ9yJoo6g3kljeXK/TnirI8oKPffd+jjrmBMYnW7POfTFhhN45QNVSvP+4hBiPFCnQuk7hPcuWL+HeH93Npz/7eX7zV99Kqz3GUKMBRQcqWpUKsaux+BJopft5P3uh+kzQiBjwOqqtBaHdmeD000/mkku+w4arLuHGO+9hi25QrzU48MADed7xJzKydAl5lpHnPt7HyjJ248VccOH3Oeq40xmbmCCtJ6Uwe8m7jqr7M++FGb91e3vM+LQrNDPH+HZ/V8zTEqfHC17rNs17LfbZ3PasBts1q5fzvOcdzwMPP8ySFetRqcJ1HB5IjaVwQrM5zMMPPsrExNRePTalFNPT06WavodgSn3RmbazjIT5QBci6AyS/KtmfNYmtFoZxx93Cp/45Gc45aRjOPslpyFuGmUDQRxGSV8QTtPt49JVHAuESjqxVMYJSvd93qvP7yaTKq9XBG00Cg1eUKJJjSmz9QVFlpPUGkxsG2d46Vo+9PcfZeOWrex3SANVRP2LnbFqLLS2EQfFxGSeVpGpXIZjE6UxzSZPP72RI485jv/80td461t+huHaMM51sLqiw8VjBzCEeIKamJyk4l3F2UH1Z4VCa4MPEvetFKnVKAqydsaqF5zG6898CShDyKKUonOO4HKC89SGm+SFJ6nV+OT1Y6xcvR6HUKs1QQu5a2Pnmoua+LLU6BmIG8dkfqW07amoVWAbQujSAVWZwF06MrwDV2efwbM4jACxpPOA9WtptaYo8jZ5OyvVoiCIxiQWwfDwow9yz73379Vjk6CYnmrN0Fs1ZqZXuzNA25vax5hcCHrGghjE69jJpordlUtwYHRswTI+0eKwo07m7z70r7RzxVQWKIKN9U4lfzZGCiIjoN+06O0uVUy3u3RbzfdRyiT6y1QZfBFsUqMIMDS6gq03fp8vfu0ijn/eCxifnJwldrZYr7bfvETPLXTpY27GdtqdmEyNnX1jSOGD//ARTGpp50Kg7CsjGkK5SIzH9irrypmAAqHkJUvs1SYorLXkeUYI0SM2mthcU2tC1qGYmoSQo5TH6oCQk6SQZW0chieu+hYf/uePs3LVGjqtPGpKhECa9DMZopcrs7Kcg5Vhhhk94hZpFUti0KJWhWZkXxhhh+1ZDbZK19Qpzz8Zl7VxnTbeO7TSpRhzQXBR1tAVgVtvvRVXtPdqkqzybBUGT+g1I9yOzVe7vsMPROX9Kh21RyWQ53EKPNXJSdImWyc9H/rn/2BodBTRKQ6NC5qZrdKqOvn5hq/nBccQpZ45he5fU2ucOKSsxlIKcJ6QFwSvKbwmyzWYhL/9xu3Y2gjBpChj0UkvC74zQBvHJMygC8c6/8jE0MRuzFprjE4IDtbsfwhf+/al3H/RV6g1RyiCIYiNL7Cq27NQUhJAiY2hCiIIx/5cJnryEmlSzjma9Xrs1CAecR5NIORZbJhhYhw7z6bxIce5HB8KvPfUapb3/McVrDvgcJK0iTEpxhgK5ygGKI7xZRIIIYqXh+3cQzvyt/5S4+r3aj1r7b6WODthz2qwBXjRmS+E4Oi0p7GqVFnSCu8DhSsICmrNIa65/jqU2XunoxQcePgxGJOWv2t8H01rIa92oalbvzDIXObLMt3+Ftn9/5eqr5cPZE7Yf/3BfPrzX+HP/vLvsbUGSjVApQhJTEb1Y6auSkbnKlOlL3CsZlaW9S1d7qUKKO1jx2AdVbewKbm3DI0s42/+98f51ncjqOQu0PHZnOO2M9Q5pUsxmr5xrE7TWkveLlAqwQVF4Q2jy9fxzv/3PVoZoIfwNPDKMmNwlAGVxEUiLa03XqoscdVdpS8pE2rGpJVmDDZtROaGEoLkGCOY1JTdLzzN4VE++H8+wfU33cG6/Q5k69gkgiJ4aKRNxIVu3jJyiHek5VOPvTBoIqGcfPSHpXraDdXvEGdwaZoSDj5lB/a9z+DHAGxPPvGk2ASvPU3wPS+gApXYyltx4403stj+TrvDRMHk5GQ3pmr66F8LAW3FcaxAdXBZrFXx4ei59TxcpTWddpuklpD7grHpKQ45/Fj+6/zL+ccPfRJrmyjdBF1DmRR0CbgKpOuZL3AclUc7T9WSlyi6omzsNBucAwTvoZ0rhkaW8J9fuoDPfPkCjjj2JKZbGcFDM23i8vZ2z3t7TI4gEtuPq/7PYsaestS5Z4bCeVasXs+PntjK333oU4hWBFOLMwD6BGm0InbGLD3e7jVUJQskmjUpNkkILkoRujzHpGmk4eV5uR2JnioB5wVl6tSHl3LPhV/lM5/7JiecdAabxybQ2pKmKbqsQrPWxpBAiN2Au3Fy1XvB7KgNvsx6CVfpllv3l+mKCCtWr+nqXeyzxduzHmyXLlvC6aeezqanHgECSVqCmtaYWkrmHctWruO++x9g29jYXjkmKabFe9i2ZZzUNiIHc6Cdy4z1+2XwujfxroUS+sn2/cDSSOplmaXHWk07m0IlhsOOOJZP/PtX+eCHPolJUnJvKEraE9oQiBxeFwCTENC4AKIMLoDzAUxcV8p/qMg7dQJBFOhyii0KVxRom+JRtAvB6TrNoSV8+3vX81d/93EOOPgoUDZ6vIDLcrSYGS1wqvHqH9O5CPn9wKvpAYXzvuv1VyEeaxO8j+pxjUaDvICJyTZHHH0C/98Xv8q73vO/EK3IPThULOE1GozBuRwUeIkx+wB4CbGySsdkVOxya6LmQb2OTWuELKcCbBc8HkHXEjwWT40gDaZuu5r/8fHvsf9BxzA5naF0DZQhL3yX9zojIQo9bq1IWcq7uDDWjBd7GYvutkavfvoyudgXToiqba4UodlHsd1Re9aDLcAB61cjzmOJ1TdV+2gRRWItSie4wnPHHXftleNRyZAKAVqtSFWSUJV3hjnZA/22GDCdD3QX+m4lLVgUjsRafCgI5DSaQ3TaGZ1cOPrY5/OJf/8v3v0nf4e2dYJq0HGBQjQOjUlSlDF454mas7E7rC1bVxNCLGLQGkXUqa30a2PHAkA0zitEJeSF4ElI6kswtsnnvnIRf/Anf8MRx5xE0hhi28RklDrUKYYEq9N5ZwU7rjkx9xQ7z3PSNEVEaLdzhoaGEVGMT0xz3PNewNe/ewW/94fvxdaGMckw05nHBU0nL7BpDScKZVKUqYOkiEpisYOx0ds1miLPgIDkEWR1rQ5i0LaGbQ6TOUXuLaIbtJ1GP3wD7/in77Fxk8OTzADNmQpmvTBANQbSxczFpStm6dmW92v1U5dFDmGee817z9DwMHZOWsQ+W8ie/SMWPK98/sEUnRZ53sb7HKWjaLYPQtoYIq3VAc0lF1+O+M5eSZKJwMTEFMrGB6CfibCrEoG9fczv8c7yiMvKKSeBWr1G7GdVjZWnnRU4nXDs807ngotv5A//9B/YctNFJM1RxDTJnaJwulQRMBgUUia2EEoecRFb6EgZhzUqKmlVCSQfY8ra1sA0KUKCrS0n8ynvff8/8b6//zjHnnAKHedpt9vUahaUj3FOFzCiUWFm5nxHx1Lm6TjZLXEuqUv11OLzDOcKrE3I80Dh4MTnn873LruBP/6rf2DspsswtaU4VQfTJJeEECwhWJxLMckoxoygdZPCCTqtgdHoRENi8RK6yTWPJSs07bah1lyNmFFyXyN9+Cbe/qELuPe+jaxcfTBCiheN+JIb3PfSCEHwQfB9YDwjZL6oOz/GbsvIUdzGXPTC/iqzPi/WuYJVK1fOYt7ss+3bs5pnC6CsVXdd+CUBR551qDcaQBmfNBZtIWkMYetDXHLZ5fwv/ed75bi8h8nxaYyxFCLzDuQud23Ywe15H8jzUHJCBV8UJCZF1ROmJjoMNVIOOOQobr3zPl76/Yv4b7/0ML/1jv/O6PASxOVIUHhxGGPRVoMvCMFFGpcxkGgIsdFh1KuNJbIIoBO0rcdOvCqlPpxw30Vf5h++eTc/vP52jjj2JCamWogypEMNOlPT1JMGLotJl8I5GHjuZylT6dldjPvHZME+cCGyI1rTLZpDTZRW5HnBcEljmpiYpFGvcfwJp3H55TfyU1ddyzvf0eFNP/c6gotdZdM0RYKw5aaLmJxuMTLUYNnJ51BrjFDkHbzPMUqhAdts4juBwgVqjRG0hrGbL+LfrnyYVu7JfeD+Bzfw0MMbWbPuYDJXFa+FyA9RgMRiEwk7kgxbePwGx2TG+kTgLlxRztSSXjGDDkyNbWLNmjU7dSzPdXvWgy3Afqe+kqUrlrF548McumoNBcSYmI419NrUaTRHue32O1Aq2SvBpCzPmWhNoWvLCb58QMpyx12VVtwVS6wlL9rYRJOaGnnhEPEkSR2VQlYILZ9TH13BUatW89VvXcG3vvsDfuVtP8vb3vImas0UQoErMoIrSKyOcdrgUdrEWKzWaJtQ5qKiaYMoiwspzadvY9PGTfyvL13HD664kVVrD+bgI46jkxWIMtgkoTM1jVaxe4KyhqCj6Lg2moqXNp/KV2VzvXiqXFUVx67Kf6tvGeUxFpzL0BpSZcnbkQkxOrSE4Aq2bplg3X6HMzm+hb/82//HLXc+ym+ctZZDD9yfC6+8lqsfhxuvu47COdbut4799rsVxPHLLzmcY1/1ZpQKZNk0ygdMklKr1ZmcDHzwQx/lm9+9nLTRpD7cJMtzTK3BshUrybyn8BLzld072MewDX3JMD2zMqyiNVcV1ottdxelJ6HqDNIb01iZFptU9vrKVZ05xHlW7+vSsFP2YwG2I0M1jjnyCG644+7YEFGlYAxKGYIXEttg/wOO4p6bL+W2b39enveat+5xwK09eg2dLKPZNDO6yOwsP3R3Wpo0YrZaILGm7GXVwtoayoIoRcfFrq3LVh2IkoL/+4kv8R+f/hovPfN4XvXKczjj9FNpNCxSNjoM4shdgbIpYg0+QEBh0gRVxmtbmeeqa27i5tse4rOf+zIjw0s5+PCTaBUF4xPTpGmdgNDpRKCNpb+CMcLE1ATNZpP5W8FH296YVrFGQWYlcSogsYlFgqCNQYmhk2VoVcYpxdBoDDE52WJ4ZDlHLV/BZVfdzCWXZRx+0IE8/tgjLBkd4robr2d6ehprU17xqjfQyTw/ff5lvPgbt/LnbzqVQ17+RvIix5qU7118ORdceD033/4ABxxyLAHLdN7CakdSiyW+uc+p1xoUPmdmvHk+j9bM+psEmZEsnXN8qvuzqribZ/1BMI1OTWQkPPmjR6ILvs92yH4swFYp4fkvOImrb7iRPM8grYMyuKCxGIxpMDS0FJPUufLRbXv8eKToyNM3XtbrnqoVg+VPuwNo+2/4Hql84Zu8XWTUkgTxoERI04QkMWTekbsM0ZDUmjgXBRfxBl/AQQefQN6Z5rLrHuVrF/0dS4eanHvuy1m+LOW05W1WLl/K0tEREhvb2rSzjInJKe5nfx548GEmpj2XXv5DxifaLF+1jiOOOZXpqQ6bJzpYq6nVmmRZq0eSNwZtLN7HROPISJ08b7MQF3Su8ZmVFe+rYKtaB0HP43VFzN7XjAXnETzNmsUr4vEFjRXLULPJloltNIaajK5Yjcs826Y8Bx18JONjGxnbvAnEU2CRpMbypat54dojeOyRh3jTn32eP3n3EK97/Xls2jLOtskWjeGEpctXsnFbC4dFVKDRrON8TmI1zrUpjClV36pz8Ug3EFuOi5iuNypB9XFje+ET0cylujhjLLuj1pVp7NOTmAeBTamfPDq6r7PuztiPBdiihKOOOhIkUlISFEELzuVYDE5CTOwkNe686749fjgeIctzXKk0ZmRwKraz9f1zgEff3xZjaZpEEWgMRqtek0ATq7swilarRaMxgoTIKmjUh9iybRJrFUNL11IfWQXKc+nVt7J12xY+2p7GWkWtnmBMDOEA5FnUSKg1hhkaHqa5bC3Dy+oUhefpjdtihwYbhWGyLMP0FZ1EOlGKcznaxoKQ3DtsKQnZ00gY7DI88yEXkRnAIirM6KwbQbanQau1xRBjl0WRxVCGhSLPMcZgrSUEYSrrlJ62Inee1NbwrkOr1eK+++6NG0sTGs2lmCRh05ZJ6vVh6iOrWZ4k/NUHPsbzl05z+GGHcP+jT/Mvn/4yRx19EtouYSit4RGKIkcEOj6jXm/MTO6V4Ke0mhVXRQwy0JGiyx7YQa5tj3UgJZ0sXlMnvnsNtI6hnRgic9TrKfNo/u+zBezHAmx10lRXX32t4B2ddgedOBIbcOIhAcTRzh2r9j+cTVtbuLwQm+652K0oaLU7tDo5a8rKscJ5UlPD7UB750EArWJju3RsFSdT+8iZ7VolqmKopyXBXoQA5EGR1C1aK1qdTq9QI6mzes362AZHCVopCufK4omyakpFPVzvPVlbEJkGnZDWLODxvogJNTyeBGstroz1aogcZaVwYhFdQ6mknM5rjI1C1TFxFkhMSnAhgnEg6u1C7JFVgpOnpOKJ6dGayvV0XxWcQ6NMipeAuABadycnwXswdGcu1lpca5JmzaCV8PD9t0bX0XkazRo+eJJkiCyPnrJPE1RzOf/3qjbbvvptvvadSzjjhS+j3clxvqC6RZR4FLEv2iwdAtFzx//L1jSz1N/KDyrRnfnvj5nCQYP3h64Sq5Ij5cvRe7Aqlh57l7N6zXJcWfG3zxZvPxZgC3DooQezau1aNj3+MIc9b/94Q3iP17EVidIptcYIV1xxOU8+vXGPHotSiul2NeWNx6Fn3f5zW79M3WBoYHcnHWYUeZVec/ehFunzEVVMdnm6lUFVQYFIoOj204ztb4QoJD6zbU1UIfOiwfuugxXFsQSjYvFCljkwinq9RlGU3XZFcHkbq5LuERkVE2Yu95jUYE1Kkeeo8pYVbbqgMtjUOBBpabOEgGdYX8PMvjY4efB4EVKjuzMXiyJXjlpquOfuW8BlYAVc4PjnnUan5ZlqT1NvjEb9Dp2wavX+XHLpDxEJnHjS6UxO5yVTIsyipy3ELa6sy4tVg5793BVgO2tV2KUnQF6bqSSphOGhJkla3+fa7qD92AReVq9ezUtfdg5T28ZxHYd4QyMZIjhLkVsITdL6UjZu3Mi99969Zw9GKX6UHNb9daHqsR2xPc1iqEovq3DFYGPD2HK7wLn/n733jpPkqs7+vzdUVadJm3eVVlkCCSEhEQwiG4xNtI0TYIwDGBsccOS1MbZxNvi1sX+Or42NTTS2MdjGZAmBQALlnKXVBm2YndCxqm74/XGre3pme2Z6Zme1K2kePs1ququrqis8de655zxP3utyA5BS9V5huVDba62d1w0XlnVI2Vcb7CVBhziYGwBooei0Oti8hbdtXF5H2Q6aFGEzvDVknRThFdXSGFpUsB2JFBWEiOnmL60Eq2zxIrykwkuFxfRccp3IcSLHyhxDipU5jhRHiiBHYHsv6zrURkqkmcOL4HfXTDuUKopma4q7b7kmRNHWEZVqTIxvoZN5UAKDQRQiSQAbNkwwMjLSa6KApUvTlsJi31vt+hZDN7e9GGl77xkfH1/TbT5R8JghW3Bs2TQGLqfdbmDyFjrSvUhNKdW7QK677rpjvjetVivkHQsCWmlf+qBodq2aIdYaizdWzJH34O+FNlBvRSHeLSiVKgCUEk2lFJG161RjGCkJpGvgbAMpDHGkUATyz7NwnEV/BxX0Ugeu7zWnFRGU2LrOsM7nWJ/jsTiXz73vHN4JhBU451BScHhmkjiOEKLQeXCWUiT42lWfAZ8jhQcnufDCZ5B1BAhJVErIXVYI0oQHcNdVNzRwJEcddQ4i1qNZ52LnzvmuX1kYRfRPhnnvOXldOHxVeMyQrRBKvPTJ20HkpOkUwjXIs2mk6KBkCqKD9zlCab7+jWvxpnnMwkTvBZ1OJ0R1IlyMbhFCOvJ3HJk+OB7oJ8r+m24xUZxBN+ag6Nh5g7U5xuU9WViURigdNAaso9Ns0ak3cGnKeLXEXbdez/9++iMc2vcQ5YoE0SH3LXKXkbs8TO5pWazT4kQGYq5ESnuQViCtKPzTCAIGVvbSJX3uNUDI8yqvei/pFdIF37E4img0ZhHCkzammRiv8LUrP0Nan0JGwWmiVBnl5NPOoZN7PIrMFkSO6eV6K5UqQki0jooJwpV3XS3XRbgaDFL0mnv4i/BwNEHuYe798JskgrHaunD4avCYydkCXPaUJ4HLmNp/H5s3bqGTtYhUgseQ2xylFFFU5uabb0PoxZ171wKNRiPU+fqgMBWiqQFtjwMIajEMO0G2XFfQatDdL1c0FMzpmHYV+sNySw0vw4J97zkPQofPfJjssQQL9EgBrk2jMc2ue28Fm3Lbt66CpMTmLTtwWtFqp5SSKl4I2q0UHQt61QnezmmSO4lEID2FmLboK2XqS5OIovDfe0yRb1deFfPwxdIyaD5o5RC2zkRNcc9t1zG1bw9Ca1xuQJe56GnPw/okTNKignaHDgI8URTjvSuMHjOkTHqTYCtNNy2Xo10plrq+5pUaLlgujAI8cRJRrZSPah+eqHjMRLYAO77tZWLbju20Gk2Ec2gcCInNHNLGCJ+wadMZ7N4zyR2f/ddjGDZKpqZmiArFqq4zwEIsNbxeyfv9WK6rajksp9Z0ZB63X7FsEd2BefXAoVJBCY3w9A3Xw2RbZg1KKbKsHW7eOEbFoUkF4Larv8LMwUnKWlFSmizLyU2K0oBSR0yGCSxa5CiXI3yOJAsvHyoDPBZXyBGGYgRVvMC6wrm4eBnvMLmh3W4Sy5xqlLH7gZu59/ZrAVNULZQ568nPZMOOM5lKcyxhZBPhiJBoqcjzjCQJ4tojIyMES3aL1tGj0F24uG7tsOi3Wp/z8/QI60I6ZOfFR7+bT0A8psjW2dxffPHFYA3tTh2BC7373oTC9DynXB0h66RcfcPNeNs6Jle2EIJGo0GkY7wNLglezI9CBubC3OL5zUcLS+ZXl8i/wmCiXri8syHSnC+LKJEKlA4uG5k1qCTGeIsUmvMvvCwM+4UGPDd89XPcfeuNjFdiqgmQZ0RK4PMUVVh4S+JQ3kVBwIXtO4TqBEP4Lc7L3gsRJs+8CPlcX1h2eWHxLsdjwOeMVSOka3DNVZ/h9pu+DrZTnFvFKedcylnnP43pVooTEh2XQnWBM5isXbgtJDSbDZyzRfdeitb6yPKuRc/R6uU3B6WHhjm3g9YDoYxO9p33OI57qnvrWBkeU2QrpOTl3/kyyDParToub+Nti1IkaDamKZUjKpUEnZS44vY9Qey5gPcN7319TZjOOUe93iiG/S60f3qPJV/ye6sd7i8nLbiWE2vLRb7L3rzOhbraHjEUPmAiRJjWGyw5xlmMFzRzz+Ydp/CUZ7woCJljQOQ8cPs3+NJnPkY+O8nmagltM0ootBdEPgav8S7GeA0qIVcxmZDkBGIVMkHoElKV8DLBioTcanILxgukiMKkpgiW7EJZFBllDQcefoCvfel/mJl8BK27+XXF+OaTOff8i2l0HJ4IKxSZCeIz0oOwHuHD5JjWukew3UaJpY9rn+zhgImwYUXm585foe4lNEKsjBydC5UmUTR3/8gixTWxcQvl8noaYTV4zDyivvTFz/o//uP38dkvXgHC8dA9tyKjEpXqCBNbd5IkFXwLIg1Ceg4ePMQ9X/w0P/XWt/h77rmHCy64jFKpxNve/hb/gz/wfXzbM56O0COrYinnHGeecwFfufbe4m9fGCcGHE30ejxFbNYCXZughRoHvqjbdErgvUQqHfy6sgzrYsY3ncQlz3ohN3/ry5hOE6E1aafOV7/474xt2MpTL30updIIuVFk1gUvOh2RA6mxCOELcaIgluKcx+YeIUOZWyRVUZZlkMLjTBuTZ5RiSEqaPO3QrM9w/U3XkjWmgZwoDrW9oDjrvKdy5pMuo2kITRndOmIpkbjgJFw0ISynT9A7JovmvwdrGS90VF4MC8v5jhYeixcW5y3jY7X1yHaVODFrjQCfN71H8KUvfpl3//Z7uPrr19BznVXBZTbMbhcTInGJKEmIlCTSAkxKp9UkSy1xXEJFCZ2sjctboByv+77v5kMf/tdV/f5mq+Pf80cf5tOf+ypjm7aE4bBfmw6w5Sx1hv38aKPdwSIuc1jontB7v8ux3iKkxIv+5oGiNraYKIqEwmY5EkiURMoMaw5z47euonHoIAiH0BE+ywHN2MRmzj3/6YxObCIuj9JsG9rWIpTCaUlucrQFJSVSCITQSBEqRazLwVgiKVB4khiEzJmdOcxdd9zAzNQkNu3Q7YQQWoQcLZILLn0Op595IQdn2giV4Lu2OEVJlHBHqo0thuWrVRYn1P7P+ptj5mN+vvbI63HpVEZofMnZu+uekEa3kjiOyUwb6VPOOXMr//3vH0RLdcJyx4mKE/IR5W3bTx48zM++4xf46Mf+DWuhNraZOCkjI41SEWmeoaOYPM8xxtFupeStFrk3QdDbZZSTCqPlClFcoTK6lbhUwrgmB/fdy4c+/G887ZKn+P/51KfYevLOFV04zjmmp6eJtMb7kNNaqytvflfWwu0uTeT9nx8t6S730Fh0vbKoCug3WxQCISwe0CiE1giv8B50nIDzpCbDGYfUJS55zkt4+KF7eeDW6/EmRSYRwjpmpvZx7dX/jUoqjNQmOOn08xib2IyKKjhAS0cSRVDoBiifFTsAeA+RJc/azExN8dD9tzNbP4zNU8AAwUsscJnEG0F1YguXPvOFxJVxDkw3EToO3WlCBDfdVRYGLJYGGC5qlUWUu1j0OkfCg9vBl9+/hbnl7uSvMTkTGyZW5XW2jhOUbHd97Qu84m2/xs03305cHmXjxCY2bz8D6wRpHmazJ7TGq4g07VAu10KHUtrgoQduxLRmkJFC6ZiznvRUdFTFihrtLKWmczZs3MJDd93IdTfcwRt+5CdWvH/eC5rNNjoq4b1HqNA6uths/WqwFOmeiOjup1LFJVUUxgeeC8I4QdBcEimJIzQfOFn4iukYLWOML9OxhlNPv5ht207n9huuZmb/bvAWlEBIi81mmJ6cZXryYdAxMoqJSwlJXCrEZoJNjyxaqbMsI+uk5CbF5Tngi8jXh0GSD5USXaKtjG/kvAueycTEZnIX02oLongMVBCvoWcE2W2kUb2qBBZxihgGc2V2R0a385yCF3zeT6xdm6LVjrAWrtvLvlGJtevdY0eBE45sDz7ykL/8BS/izjsfoDq+kdPOuAjrFLnVWBEjo3CZt1ODlA5BmTwFJTUqqfGkJz+dO++4lqxVp15vMFtvEVVj0CYY7BmolkqcdvYldFptPveFK/jrv/hz/5a3/hhCVYYKA40xtFqtI4rUu+Lhq8FikejRipGvVVphufV3kXdlJ3v1sEGFK6hzBfEaa+dK5RTBdl14i5QJeBVcMDoZSta4+JkvIUsb3Hnj1Rzevxdvs1D0Kwt7CNfBtTt02tABEGqO8IQvAj0HQiGED9/1HkeITn1hiaDiMpXqCGc/+RKqE5tQqkYnEwhVRklNZg0us8XDpDuUN8wJuCwera5Freyg7j3or4cWS+5H/3eWQ/857V+/c56NG7cMv9PrmIcTjmx//hd+ibvuvp/yyDhJeQTnNT4qk2YgUeHCFQ4vPUJrlIIsswghUVKTdjLOOe8yHrz3RhpTk9x7302cfcEzED5BqDIQ08kdia9w1jlP46brvszv/cF7+cm3vX1oNsrznE4ndAR5IQqVqdUR2kpSA7B68l1r0l2sscIW0b0kqFb1urZ8yHMqFYMxCG9QSiJE6LvyLsdkOXFcxnpQpTLOexqtDK3HuegZryLPmxw6tIdd995Ma/owmJy5Rt2gt2q9AyEKTi0iUBHOT3EEippejReaeGSM0899Kps3bSUuVTAS0twibYyKI6yRdNopUiniJMa4DJA4XF8pj0W4wlp+QPPHsOS6lMTmwuWW+v7SpDrf6WExBNJ2PfL2gJPwyJ5dQ6Ui1nEkTiiy/fIX/tu/4Nu/CxFVqI5MsP2UczB5qGVVUpF7EDgkIWnvnOu5pUop8dYj4gpCOs4892ncctNXce0WD99/G6c/6XKMFOQpRCpEP3FcpToyxsO79/Iv//wB//o3vGnoyDa3OV7ECCGx3oL1RYnP8MPIYfOyaxntLhV9O+d7GqZCDC6MlwR91f7WVykdQgYbci3jIL/oQ6rUOYV3Bu9D7i/Pmkgh0EricRgTJsuEKuNsRrvdoBSVC1sWSVIawVrLbCtFqRKbtp3Otu2n4LM2jdlpGocnObh/F1m7Q2pyrAlpgrB7NuyEAqGiMCmXlNi8fSfjG7czOjZOVBoBH2Gcp20ttugoE0KSGY/sGWjKYGXeUzOTvY406CPUo3iWDWsP3k+oC4l1qY7FYSJbKcP8g1cC6eenLoSBarU61D6u40icUGT7m+/5AyChNraFTdvPxpqIzIN3oSBeeknuQglKV6tVRiWMB+ENQgTL7dwrtHOcfvoF3HfnNbSnDpKlLaJSJWgYWMLstYfaaI1m/QD/+cn/Hno/1a7rqbfrEG/AmBChyShesmh9rXKva7GexdYhhEOJoB8bxRU6nYw4qeC8RwmHzQxSepy1VEsVGoWMl6WoCrGexWeNuu28Ib9Z1dBKs+A7JjXGChARcRRjMMVIwZHnKd47lAq6slmeYlAoNUZtwwijm87gpLMu6W0ls3mvA6ob6QXB8ziQupBYH4RxrHWkGXRDNYFCWgGEiFyJkH5w3obqiiJCnoOaN2wPQjaarhFmtwtrJehWbwxyyl2MSOe/v1DIfmXbd2ZO7c1JEDZHCEmkFIdmDrJ5w8ajSUs/oXFCkK33Lf+1r36D51z+YlR5IxObT0eoBOslCo3ru6B1pEOffb/dtRC9YY53ECUKlZdJogqJjkizDq3GDGOliV6huVAKkzvGNm3h4N6HuPvue5k6eMBPbN6ybHiRG0uWZ8RxiAS6N/ews70rxXLlXsMuuxy89+TWILUqRgyheN3kBqEdUlsMEUjVI9rVopkBIkZHIIXBC4ExHpQOQigYZJEmstb3Cu3xIXVjLDgZhZPe35sjohBdyvCPEEEU3HnI+3Y5EIpcQJ6DAtP5zDI3gdSnQObmyrH6W11XA1dcQHKI03hMuhGFm1cjLYvGIOUU3nuq5crgJ8E6lsUJQbY4eO973wdCUh0ZpVSpAsHMUSiJKBrbvXTBB8nLICPSX+spNF6AdYauanZSqhDHJdI04/C+BxkZ34IUZRw5xoQcsJIl4rjE3r17abebQ+1unhva7ZykpvHeFgSXo7UeSLZrWVFwrGUYo7hClmVoHWOsJYpjBBnlJKGVzpGaUgJr537XeK3E084/jSTbz7lbBGMjNTZvmGB8tMZJ27ahlcR5z+59jzA1U+eRg4d4pBnxSKfGf119GyXdwStFs90IUWgh3OKKmtzuZOTchI0qjvXiw+buxNTC2tSFy83//vKNA2GZrgPw/M/6iXZQDnYlwkSPNrwPou/ehWs6jAR0735yzjE6VmPVNW9PcJwQZCtURdRqFR+Xy0xsPAmlYqwD6wWRkAgBxoVuHTeAzfoN6oQMkzTGOGqVOGhyCoG3WdDAVSEnlWeWWqLIiwkV6x1y73D+ZWmW4awtolqBUnM5tPllOGsfARzbUjBFnlu0jnEoolhhTIojp5XGc0v1Ee1rX3Qxp6iHOP/MnTzlvLOX3cKZp558xHvP3Znz8es7fOumG0iiKhYZJh05cnZdSrlo5LhwcqhLiHMz9Yr5JVP9Whbz319Jd1f/9pf6e/D6FmtOOH6wrkgl+BgpVfC0K0ZwtVqFhU4T6xgOJwTZ7rn6f/ypl78CKyKkjvFChRZBJXFC4n0g0VA2NOdoO98FtJg9FQJrshBx+DAcRhRtmz7DG4WOKvhiqOScJ89zRJ8ly3JotttBWrEQlgk3sV3TOtvjCSE0EkmaZmgJkZ4/KWKt5+XPeTLP35lz+WXnAOf0PnPO96anBKEqYOEkjffMW+a5l13Mtk27+NVDMxw8eAhjLNY54ijutdh2u85CWlwyiJuWmo0XIlRH9KfVF2uLXRm6Kxxulr9/v+c/GLoLrHDzxwAL5x66aRPvPeVy+ajSJE9kHPdWEG9b/qpv3hjUkkqVYkZfYoVCyainOSCFwHk7j2QXinIILwtnWfDaMzM7TZq2wTm0FGHCw+e4PEUJjzcZ1mZYF25kefoFQ+3zvmRb778HdW09lqF1gveeLM+Kh9uR5PHM02Pe+d1P4vLLLg4aBIWEIoQ0h5IytMxKMTDaW7hMZiznnH4q33V2SuaD4WMcxTjvSdNgLBh0YJe+yZ0Lk17925qbRHJDq24thUFiMMdbyW2tEFIzMoxaupbpwoML2hNCwLZ0D0lSPgEeCY89HHeyxQtu3j8bis5VhFCa3IVOIylUV5EUJ4M6qReADJFqv9f9HMJ1YGzGAw/cjnOhFjOONNoGZSZrOuBzvE3Z/8guwLF501a2bD1pqItott4I0nyyO0HmeiTSr861ML96tMLP3XX2v44F0jQl0TFaScrJkYOfP/qpV6CVxDrXI86j2RddND1cftlTKSUaa30Rxdqen5fWSW+yZrFtLey6W6nE4DB+XgvlDuc7GQxP5svtixPL6yysBN31LbteL/FeFMfCAhbnQgOREpJatUK73X58PF0eZRx/slWKyclJ8KFOVUel4gNR5GjnCtYBPK7ws+q+BhOYMSlpfTp0FKmIWGm8M2ihUB583gaR0ajPAI5t27bhTb7sReRN23ejLblAaHtQ3m2lJLScdmm/3OKxiKStzSmVSlgXTB8H5ciTOJQ3qSW6lVaC7jE667RTufyiM4mSMlkWmkZKpTJCiJ7VDCwtOanUkcTfjXC7hpULMVdFYJcl5sXIu78Mazk3hMFpjiNHAQt/66MxchJHCNlYEFlIw0lPpZQc8314vOL4ky2QpjnBClsEFX0hQAkyG6IaKWRvqL8UvHMoJD43JEnC2OZtIDVYz6GD+zmw9wHSrEWn06LemOXu224sylgcO08/lWFmWYUuizTNQ+7Pd2fI5+pM+yPOhTfIMJHTcpqlxyqinb/ewttLi95EVT+G7XRaCZwPx25q/30AJHHS2/ZS5LWQgJYmusUn1ga9VoLFfL2GTTEstuzCkcxKiXfhb5FD/C6Xmd7IAhEqUrIsw3tPpVwKbc/rWDGOO9kKEQsAHUXYYoa/m5OVQvYUhrxzA2/8LrqfmTwjimKMcZx8+nmcce5TEFGCSVMOPbKPe++8nl333Mwj991J3m5TqZYQWnPxxRcidLLslWjytm80GmjdL0w+fHpgKRX+tUgzHD2CmDaEnv5B9Z7Hcub8/NO2hm3IUH2yVPXBsFguSj3WOBbbGFRfPYiEF/7GQSOVfigRUjiIENx4J8izDIWgXE5wpz+dUmk4DZF1zMdxJ1vvM1+rVXrDRO+CFZ90EExPRJ9banBKXbjT3nmkB4lHxxJjOlgLeeooj2xgfMPmEMFKF/rk8VTGxxkd30g5LhNFihefs2Oo/ZVSUp9tEkVzuUxflMYMg+WU9o835kVBi/ymVidIF64liXRXddpEkQN1IQc61zDglmwzXn79/Q6yi7vLLufhtdoHzdESe5dIB42cFv7+/vcWy9EOet97S6fdQEgbOsesI4nKSJFgrWXLph0k0QlRwPSYxAlx15966qlQdN4YkwfpPe96T+Fu1CpkYbPcMxF0c40NfUMbpRSlpETmwXjFtpPPRCUx4ChXy5zxpAs47bRz2LbjNKamptixbRvnveR7h76L2lkaVJAW3Dz9fy9HAMPanAzCsc7dhVZX0ZuQWojrb70dWHkr6FLoclg3J2gXpBDW6gE1TD51OQ+vYxnZe+fnvfqJ0xflhscqfyuBJInwPqQRHKHkrqRjpIyKJof1FMJqcdzJVohYXHLJJSgtcc6QZZ0wlAGEs8HXyXlE3+SG8HP/7YUt+snDy3TaQaTGOyId4WxoiEiSBLxDa025XMZ7z+TBvXhvee5zn4O3jaGuIu89xpieUEuPBIRbpDpi2OMwHOk+muVlzrkjJkwA9h86DMzVyq4FuiV+G8bHKMW6d76dc6Esrye+M2hscyxw9C61awEvitcyKabuckeLRqvO1OGD6EhSqVQwucFh8N4yMjIyz5dsHSvDcSdbgIsuuihEqrnBZp2gIiXcEVHIMCnNKErodNLiIgEvFELpIFwjNUKEwnilodNp4a3hh9/4OoSqDX2ppmkauoycm6eONczkw1rmaY9VnlfKMFT0DuwAwtk9Gz5fO3+Kucj2rJ072TIx0nu/vxtvqd/6aM3WH+s8b7eOfGHTzjAPY7EGZYH79u1j8uEHuPu263no3luJkjBR2kkbJKVo3X/sKHBCkO2GiTGeetFFuDxnevIRKCT8hLM4QmG1ciAGlfp4i+prH5RS4xzoRCGVQ0QCESmyZhssOC8ol8s0Gg2a9WnOPucMXvyC7xj6yhRCcNKpO+dVRjjnhyLaxXA0xLvW+V/XrWXuPkQG/K402bLYR6tGd2heK8eUkq5y1tznRx6bEzPCXWvSH3YuAOZrhSy3H/1pirltSXZsP4mzL3w6paREp9ng/juv5967b0AIy1lnn4HJl3aQXsfiOCHIVumSeN0P/gAIi8nbYDt4b+aUvYrxkfFd88D+4fr8m6Gd5STVCq00JzUGbEbabgW9EiGIlaQxO8nk/gfAdPg/v/qLK9pXj2Tq8Cwq+KngXB5yaQwnz3E0udpB6zpW6K16wCYe2HuYNDOLtsYeLVRRgSClRhajESFk8YDrP8prH9X3zwcM07G2ms+GRZcQ+7Fc5LqQZBd+fzEIIfBIRBRTro1w9pMv5cJLLmdiyymknQ4P3HUr//D//pZXvfp7+PKXvrCeuF0FTgiyBXj9615LtaxpNybpdKaJVbCrtsYj44S2ydCRxhGS98oDxs672TNnUZEgMwYZKbTWxMIzted+KKoVlGsy9cg9NGYPcM55Z/CmN/74iuIzKzT1ZgdnQ7VEEA2XGONRKsZ7i/d23s3QjcoWvrdQ/GQp8jx2KYP5N65E4K0BZ/AYnEuP+M7t9+/jtnvuLfZr7falW7+7bdMoJZUE0XgVYy1YcqzvNjYc+WgLv2NuiLuSCHO+U7Cf9+rOBQzz3bn9WN0wXoggut59KSF6r0Hr7N/WwuW6r8Ui426awguwfq470yDJvcKKBPQIJ51yHhde+nx2nPFkhC7xxS9cwQte/DJ+8Ae/3++/5rPe58114h0SJwzZbt2ymTf9yOvBpBx65AFMFtSmyuUSMzOzVCplrDeFrmkoPQqRjuqJiyQqAu9ptZpoofA2I4ksjdlJwKKEpDE7y8zh/Qhhefe7f23F++kcNFvmiJl6KQVumUhrYYPDSiLcYxXFHhEJFeypEFCQW2VB+XEnMxyeng3Lr+EkWRdbxmuF0pRG+KL7S0j8QNLrkuGRQ/1hCO9oItC1bjA5ETQWug1FghjrBBZBUhph49aTOOu8ixnZvB1VGuMjH/kk57/sdfz1X/89Pmt7n6638C6HE4ZsRVQVv/T9L6dSKdOYnabdblBNYjrtOiMjJYzJscYQRRHG+CA0jSJSmiRSKBE0D7RVVGQJhaVWibn9tuuwWRNwIAWdToc8t7ztbW/j+1772hXvpzWO2dnZIIzj5tfXhjZiifdyxZ1jw8wmHyvCnU8YKgzd5Vz3mBuw2Tv2hYh3bSPb8O/999wa9qu/FXoZUjvaxoeVdGQ9HhHKLT3eBnEmYzKMTUnTlCzL0VGVkfHNnPXkZ3HuBc9kbPPJHJ5Neevb38FLXvYKdn/zi3jXWSfcJXDCkC3AqZd/O7/0i++APGP/7ntoNaaJY8g7dVyezrksCEGSJEgpSNOUtJOSmw6xgERaxsoRttPi9huvpTMzBUhK1RE8suj8koyNjK5qWG6MoV6vI9WcNurjRXLuCKFrEWxfBqllPbDv8Jpvvxsl1ypBO1dJGfKW3g9ZFtfn3jGAnNdq8urxSLgLKx+iWKK1RgpBbh2dLKeTORBlongDZ533dM46/zJKtY18/ktf4amv/lH+5UMfw7v1CHcxnFBkK0RJ/NZv/ZZ4+jMuJW1O88C9NxJrS60ag8jAZAjrQr7WFp5YQpCUNVpLhLJkrUnuv+sbPHjvzdhWA0TMhu2n8tRLX0xSGsejiaOYv/3bvyWOqiu+a4KNeTO0kfqgTua9BBTeCuZmyRd7BfTqJ9eoPnIt0N9hJVBzXUj2yPtHjezAOoeSazdJ1l1NrZzQcWuvv9DF40EKc61whC60lWDD30oppJJIFQTEMyvxMsLKBK9HqIzu4MJLX8jYlpOZnGnxhh/5CX7sx98KBOnU4/F7TmScUGTbxT/99jsYGSlhszq33vA1bF4njiRJBFoB1vcEpaM4dLXsfugu7rnjeu6+81pmDu/FtZqgIk5/yrdxxvlPJ6mMM77ldIwJcogHDxzgxv/68IoviCzLyHNDN0fYnbhyrDznFrrkHv2oeGGd7+KykDLYogzALffupdXJjwkhVpKo2M/+XPLgBos5zNluw+oJdaHK1sLXo6WncKyxWJWCcxbnIM8cWZ5hrcULj9QKhKDZSjFO0UgdPqpQ73hOO/8yzr3kcuLaBv7hAx/mqZdc7PddcyXer0e5/Tghyfa8l7yK//j3j1KtaGxa56F7bsGlM3ib4vM2pRjKiSRSFps2OHzgEZoHD5A3Z8C10ZFkbPNmnvGclzG64STKte20ckF5ZAwIw0AlFZ++/k68nV3RBRHtui5cgM71RHLCdJKgX2Z/0A0Z3lu+PvRYi9MMOyHXa08dYOgx20q57e5gI7RW3NObnFNdz6v8CKeHxRAeEvPTHesR7OI4IgdeaI8IoVEq7j24HC5Ev0IgI0VcSshdRhSX8CpCl0axroLWY5z95G9jbNNJ3HjTnZz38h/mS1d8DefWI9wuTkiyFSIWL3rh5XzuM59my+ZR2rMHuPfOGzn4yH3EGoTPcaaNcylRIilXImQlIapUQQiq1Srnnv9UrFDoqMyhmQaZh8rYOCqJSfMM5xUf/cgnEGp0RaFZnpt5RCqkOjLX2TccX/heP/pVzeaWWwurlsXRjVwXVkJ03+/mxLv/PQi68CB7aM8+YHklqdWie8xCCdZwjQULz8VKCXdh6dSjIdb+aGJQ8003yvXeYYzp1TjjFM6HNJL3Plwb0qPjmNSmtNvtMCGMRqgREGVOP/tpbNh8CrNTTV78kpfzoQ9/DO/XCRdOULIFEKomvu3Zl3LTf/wzz3/+s3Fpg8k9D3L/XTfwyJ57sKaNFJY8a1CrlhgfH6VSqyJUhdl6Tid1SBWTZhkyUWTCYEWGl6Lwo1Lcfsfd3PaZj63oQkizjCzLyKwNJpFCYu2cLUy/WEm/oPScgLUHHDh3hCP0ojWRR1mF0E/Wi5FP932tdS9FE8dxEV0fWUsKMG1GjljPWmAQYXZJYo7w5MDl+89F//eHfW8xLDe5thoN3OOFbrOEUgrpg4aT1rrnzhBFEmOCfm2sSigZgQ/6tlmWIZwh1oI4jgs3DY9zAiUrOFHi5NMv4ownPQNPxBve+BP8y4c+erx/8gmBE7rRWYiR3tX7vj/5Q/++P3k/e3cfoN1qUJ85TFIJKv5CKqIkJreeKC6TdXKmp2fZWNmAKlWwSiNcjoqT4ELgM4TTGOv4rQ/8B95nvquruxxMEe31hlkFkQkfisP1AMLsvwm7N2w/gXbXIQfUWK2WaOeEW5gXvS5GGHLBbHTYVxceDjKYaS78DQ/smyyWX9UuHoHucSrFet7f3jucFzjvEEdE0apoJDm2wdNyUe1jLY/rCk823zd6cS4nNy2MC3XNWidIIM9Ci245TnDOYzEY44plJKBxxpIZjxIxWkeMTShOO/spPHTndbzhh3+MT/zbR/z3vOaVCLnySenHC07YyHYh3vFzb+PG667h93//tznt5M1k7Wnqk48we/gQMwf3c2jPPuqHp8kyA4JgWCgBHHme4Ywi1jWSuEJuBbk1xHGZT3zyP7nrC58aej/SNJs31IbC5FApZNG+6r3pvbrdTt4brM2PSAmIbrcQMuhBrFEt7UqGz/M72/wRdbcL0V3z+JYzgbUVpAEo2a6q2HwsTLkcDzxWotelIKRAUbiL0M3PO5yzCGFRMuhGe5shnEeikeg5PV2vCO0OFoFDYFE4vLBYL8mcoJl5JjadzDkXPQOhq7z2B97Al6/86vH94ccZx//qHRJCVsWWrSeLd77zneKhhx4Qn//cfzExMQrCE1drnHruRZz+pIuDbq2A6cndCCxaShIVEcdlbG7ZcfKZuDynVKkxMjaBM57XvON38G55/zGANM976mPWup61ui+EroML6Vw+tNc2KRY3RexKCC6WT11LDMo9Dlb4d4Vi/5G6vV1MzjbWdN+6PFYtl8N+9WnZSiF6qlbHEst5fj3WIliYr5HbdR8edF1meSfIKboU6zK8NViTIbHFKxyfbkcfgMlzTJ6Ct2gt0EmE9RKdVPAiQqoa4xu34X3Ma773dez7+mceewdwjfCYIduFeOELnsv5550FzlIul4njMpXKCOVKDK5Dp9UgazWw7QyRW2Kp0IQIFBmRGcOmHaeyYdsp3HHHvbz+DT+Kt9myF8LhsTMxeES3zMgH91HnDEiLUhKtQGDBhQvRmQyBJdILLbDnR7lrIl5ylJNpfp6CmkQMaGrokmDei4yOapNHoFathH3p+ynOz4myBIGax+yl+6jBDRCywTmwg+1znHM8cMdNtOp1ImWRwuB9hie8cpOG1IP3oULFd92vPVZ2G3wM1mZ4FLlTxJWNnHzmU9m49VRmJpu85h2/82j9/BMOj9krVumyeOazLgNRiHkjscZRKpXC+NNk2DQlliC9BZciMDyy+x7AgpdkuWLLqecjkiof+tDHecMb3gSwZNthmocIVgqBFIG8lSK8JNg8Jcsy0rRDq9Wi2WjQarVI0w5ZFjQd+qOKfhyLMq9BhL6YeEr47yDiHpYNv3OxqoRGo01m7Jqpf3XTESMF2faLsffcO9ycU0c/1rJMbqnqgxO9nGw5J4fuNee7OdvunIMQaKnYcdKZPLL7Pu648ZscOvQIQhqUzIMgkcjBGxx575rQKgnmkEBuDV5Y4pImyzKiuILxMc5XOOW0i6hu3Mo3rr2BX3vX//HeP/Faex+zZAvwc69+KThDnhk6nRzvI7afdCYqroAXPLLrHoRpgKkzNXkfe3ffwcz0QXCWuFSjWt2CjEc59exLiCuj/MuHP8ZFFz7F3/Tf/4a3gy8Gay0ChdJB8lUojyMntx1y06HdadJq1Wm3m3TSFlnWppO2aLcD+VrTwTtTVCbMv5mPRdpgxe4PzoWKYSF7vnCLRZH1Tsa+/QfWYjfnoUe2HDs34cWw3LYe6+VfgydCg350UE1TnHrak9i+/XQO7r6P22+8mgfuvQnn28SJREiLdxaH72VskQlCRCBFkEGWnnK5RJoavNMomeBVhdNOfwpKl/j9P3wfX//GNcfnABxHPKbJ9tTLXy5e9KIXkzXqzEzuDk9bF5OUxkAkTE5Nc8dt3+LuW7/Bfbd/k9333UKadkiqo+w88ynIqEzatkSlUU4+83ySygg33XIHT33FG/j+H/xhbvmfj3pvs/DKOz43zksRvJgUHuEsJu+QtVOajTr1mWmyLOs1PSiliOOYSGugWLb4vBs9whzZrcWNvFrC7rXmOgleIaTDOYOQEiXnT5J1A8hmO6WTds0fV7/PC6GUDO66QuNEiJwlDi0W6tn2NZWsUY57tfoJj5ZTxNGiv0Kle7157zC5wRSdkZnJKY9U2XnuBUFo/9BB7rv9OlpTe5G+jRQGhQVrKNQ4odAdscaTpXnwMHOe3BocCmMdpepGTjv7ElwmefdvvucJV3/72H5MA1dddaW//PIXUxndzLZTn0SptBFnLbsfupVGcwbSNigPSQLGkIyMseOUc6lUt5DbYiglDNq1kTbnwL77aDdnaTdmQMBFF1/E8573PJ5y4UVs2rydr339ej7xn19kdHwLnTxHCElqDHFSKH31+6N5d0TZlVYaHUWMjIwghSZLbbDsFjoM6dTc9Xc8b14pBdYbtIzCpMqAK6VSjnj/m57Cheee1ZupPhp065Hv27Wbd/zjzRycbQNgckMpkmRZju9VRxTH1XddYnO8ACX0UcsmHiusRbplvvbuoFK+buplYRVJ9zr089JCwluc90RaMz09yeGZQygNOEEsJeVE06lP88DtXwccE9tO4qSdT0JFNYyLaTtFpBKkDs4qxphgneODrFAwD/UkUmFNho7h9huuwDT3cfXXvsi3Peu5j3kOGhYndJ3tMHjOs5/F93zva/i3T/wnuA5KSayXnHL2U+k0p9ERtNsNZg7vZ+upZyFEGRkn5NaRmyBkEwmNlyWEitly0nkoYWm0Ztnz8D3cdOMd3HTDbeGOlgpVGuXCi59Ds9UiLlfwhYlkmCSan9scFGkZaxCy6M5S84kZFifYudza8q2+wyy3OEJNrRMUtVehtMcPKAFrp3mhE7G2OHXHdk7b9jAHZzKsmG/DIvxC4Z65GuBQEXLkMYX5ucr+vxdiUD570Oer08o9+gfSIAHxlTxclmzc6D4IvEIpQWYt6WwTmWe88Y0/zG233sS3rruBTqfDmedcjFc1qqUJOqnDpQYpQyrCe4GzBqU1UgVyt0KhdIyXsHH7mey/Zz/vfd//xbrUK5k8IQj3MZ1GABAyFn/+jjehtOThh+6h1a6TlEJnS218Ap2MMLppO6edewla19A6QViJyw3KQyS7gjIaiHGijNRVRke2cO6Tnsn5T302pz/56UxsO5kdZ17EOedfRqNlUDJBomjUW0ipsCZMnvXf4P2TNv0XeZ6buehCSbwIXO4WeG4NIotHE847LK5nK74Q3kFmAhmuhYi4EALrHJFWnLptIwBKFKI0zvf0dVeDhcdzsQm1YStEVtttNkjcZqn1rB2GM24SXvVy9kopRkZGmJzcy2WXXcYVV1zBd3zXy2hPT/HQPTejbIcsbRBHofMsWJ0LrHXzJt6A3rnLMsuGjVsgLvHZz36eJwrRwuOAbAG2Pv1FvO99f0TebnDokXtxpJQrMZ3UYKyi1QJHidwq0tSEiR/hUTqc556ak1DFDGpC7mKsjxFxjXJtnJN3XsCGLTvwMgIZHHsbaUZ5ZIw0z+hkKeVSudBfLURkuvWNXXWtgmC9p+cuMZc3OzJiWqhb0I/FyGKx3OVai9p0N9Gt21wrdIOre+68qfi7+7Ba/p70q9CqHJZwl4t4+5ddKQYR71wOfen1rSUhe+d6DTqhcUfSajV7ZWFRrPjQP3+Ql37nS6jPHGbf7rvwpkNuWqGzzFqklPOuadt1R/aezIWLPo4jkiSh2WjxkY986AmTt31ckC1Yfu5n3y4uftqFzEzuoX54L+3WTKi/LVdAxhgb4YVGKI3WmkhphHNQXABCCLxUtDKDtQJkhNQlPBGeGEeEdQIZRcSVMm2ToZTC5B2SUsLIyAhZXkwWDapvLLB4t5XFe0O/ZfdiRLAwQlsOKyHZE6V+deuGru5CMfw/4ngu/E1HpjmGHQ0M6wXX66BapClkGOJb7lwMo9mwku2taNveo4VEWIHyoBHElTLeW0ZHR4kjTbVS4oPv/mm2bBzj0CMPk+d1Ig1xHBcphNDc0J1UFSiQoQPNWxH+9ZJSpQpIPvLRT6zoNzyWcWLcWUcJpcsC4BN/+Csobdmz6zZKCjrtGVqtJlGkMd6iVNz7jnfBvVdIj9YCiqd5Ka4goyAfZ4JeDN4LjIc0NTTaQe1Ia0mkBU6CtYap2emi6iCgKyozTwFfzg2pQuTreuS6VK62n4CXwyB5xsU60gbJOHbrV4d1Zc3N2uZsuw0SZ0yE9fbNFyKkXJCvLbqhimUGtfOupZvxMFiuVO1o92E1kWz/OV7sOnLeI6wjljEmzSiVytiuRY536CTcO43ZGbZc9kLe9a5fBpcy/cgD2LQNLlQghCi4G5XP6TWLQmQ+NEEo4igBHXHbnXet5jA8JvG4INsuznzha8Sf/snvYdpT3Hv3dQjXoVoGk3cQzpLnKdY6cmuxRS830uPk3EXYzlpktgNCICKFcWH4IyJJXImpVMqUywleODomBTxZ2qacxBibL72DFBe1lHiCcE23YmG1EyervXkX3nTL3ZCxnD+X2lXhmm00V7X95bB5wzhSup6JpvN+oDxgPxaqqA1cZok0y3JY7Bwt5ny7GixKhkNHsor+KH+x9XVdoOcQOsPStEOlUiUvRmlJUkJKONkdxBpDtRxRnznMa7/n1WzcOMLUgX3EUXgQmrTI33vfm2yTIlgbOYKBJ4TW68rIRkBy+PBhdu3a9YRIJTyuyBbg7T/9c+Itb/lRWjOH2LfrdvLWNMq3iYRFCYeOgs2HVxIrFKl1oaTIeZQSVMoxXlgy08YWHTFAT17OmJy0k/ZufmsyklKC9znO2t5F1tMIXaaTB+h1k3XfGxSNDSKJhX8vXA8cTa52cfvufszU11YfoYso0kFJrb9MaWCKY3WdZMM+pBZ2ky1FeP3LrEUudSGJL/W7VtP80Zsn6HuIJUkp1KLrGIQt6mUd42MjWJcTRxFJpNm6ZTOXXHwROIOxGQqHVHKeUI9Sat7ITmrVa5QpV0KaqNNOad157Yr2+7GKxx3ZAvzNX/0/8R0veQGzB/dxYNddlERO3jxMpEIuNbeGNLPoKMELhZIRUilMbsiyDrFSxEp1q7WRcs4KxflAwAqBRBJHETY3CB9Uv7QQvYM6398pODR0mx26ExHAisqnQnuwGpgSmEdMQw6fj/y8zzSxiEqC39rgG/1wViu2P/RPGAoTo6NFdntu3/p/nxeDHgbLNzf0p06GOUaDSHNhznShEtjRlHfNk95cQNpL/a7FCH7QA3ruAS56I63QaDP3faUkcRz3WsxrhZyp1LqXahobGwMRTFe1jvDe9MgUQsDi3ZwDdWhr71b/eKIoGth6/XjF45JsAf73fz8nvu2ZlzF1cA+77r2FkWqEz+rEunviNe00KHjFcYwCIqVQFDdY0bkUyC1CqVAK451EeNWrMsCHvwPZ6jkylKEEptuZ0+0qgyDUrHXUu8j6O3mWw1I31VJVCMPk7bqfua4OwRIeaV06OTSztmmEbpS1acM42zaF6EcI3dOiCCiqOoTFD1HO1I/lyLX/2CyMaPsnyPo/6z2IVzlx9Whj4fnvHtfu+0lSopV2yFJLqZT0XHattWRpGtp6leK22+8EpVBCY0yOkHORbahfV3jrEI4gfpMHQXrrLM7n5GlKFEVE0WO+3H8oPG7JFuDTn/wE3/Hi51Of3s+dN38D6Q3WtBAmI441lXIJ4aHV7CBRyCLXJb1DWInyCuUVGHqvWGg0Co1COUlI+wqkF6hC/DtNU/JOimL+0FdHEUJGlEqV3mQCHNsa2pWuWwzgLjfPb20+MjNcumHo7Rc36+kn76BaTMr0AkWvGDa9sY6A5R7gUgSVA5hLeWV5RpIkCCHJslB1o7Xu/aujmDs+/ynuuvt+hE6o1mrFqMMWQkYuEK+UIOeqfay1NJt1lAxuvVJLxsZHGX/K5cf0GJwoeFyT7cZtJ4n//cLnxdt/6s10Woe54+avsf+hO4gjkDYlbbaolRMiKcnSNp1Oa94QXUoRCNhJcBKJmpcasM7ivey9rLN0WmlPEwHCcKxULveGZHEcE0fhs4WR7bEi3aWiuSPEzIs6SXXEpTHYA2yt62z7Ua0kQGiuWFhD648R6Q4axi+sf10sej3RfMqWJdoFOXArIS4lREkcRGS8o1ouo4uINYoiWmmG0BF/8R9fxjlBpVIjTUPqQNhQvuOdDf9NQeDSIlRIR5XjBOFNEBv3nm2bN7F58+YT56AdQzyuybaLP/vz9/Ln7/8jImWYmdzLrruuJWtMUZEp1nRQMmdipEaS6NBaaC3WOGweCrX7h9O5s+TOhqGQ8/S0bAk3YhSHlEMUaZIkQamIPMt7nl7lcgkI5WRCBGLvlnYtd7Meqxt5ybTCYiVpxb+nnvFkYLCR4GrRJbJsZlfhgFHkGLvD9hPk1hzGYuh4YdhJ0fBwlUHJy1kO16ex1hYBQxmTORQaecZltNttklKJXV/9DP/4zx9GxRU2bj0dT4TWEWkaJo67DQ6+KP3qTRYLC8KS5zn79jyINznnnnf2sTwMJxSeEGQrVFm8/WfeIa668nNcctE5tGcOcP/tX2f3g7fiOtPEwnLo8G6cTxFFF033Bu/PWQbS9YBHSJAKlBZEsUTJYlIhiXDO0+mEetxGo0G700EpxcTEBHEU4/ycGMhivfeDsNpc4Eps0X1PXHpBXm8RAtk3OUPXSmetXAy6FR2nbp1Aibk2kONBsosds4W53GFacB8NEl7uPB9R8rdggmrDhgksocvLGIPJcrbt2Emso2LUp3j9u/+MVrNDpTZBdWQCY3wYtSUh99rv1NzVIbbWonw4t5VKiTzNwFte/cpX4RaRM3284QlBtl084xkXcf3114v/93fv55STNjF76GHuu/M67r7jGpJIorTDkSOER8cKFQnQsvfyKuQPpSZI+GjwyuOkxyqDETn1+jTBb8zSbDZw1jIxMcGGiU2hm4ZwgXeH9V0B526EeyyxMl8yOS9/e0QXU0GIB6eba5637ZL2aLXUi7KOhzYELJ3aOREi2LVA/0Oy3mz2JnKdc+hIU61UiOMYgeLn3/GLfPWqrxFXRjll55MwThGXK72qhe617F03oOimFXLwFu9yZuuHybIOMlI897nPQarS4+NALoMnFNkKOSYAfuxH38DDDz8k/vT//gFbN1XpzB7kzlu/yp03fY0Du28nbUxi2tNk6Sw+ryNda+5FBliUtwjXwecZxqRkWZt2u01mYXK6TqedMjaxkVNPO42xsQ29fegVexcpg34Vqf5qgUGv/u8txFIRzVIaC0ceo5CfC+LmMuSoxZETU91NHZyq88iBg8uudyXoTpJVSzHehbywl938cFH54eNQFbIKEl4qQl4u+l8q0h10bhYTI3o0MUhWQohwHJ2Xc8N9ESZxy+UK7XaHWEX4PGPHjq0k5TJ/8Ed/zF/8xV8Bmp1nXYSKysgooZOlyCgmL9JqYLHFaRFShSYe55ESSgr2PXAHzmQ8/zmXs23bjicE0cLjQM/2aOB9ywtREf/5qX/zH/iHf+K/P/O/5LkAJ1FJmXKtikASa40SAo9C1DaDisDm6Cii086ISxW8kuAjatURKrUxapUKKtJFPnZOCWmpSar+TrKjlVoc9J1hoNBYmyMjgcMTyA20lJgB6xmtJPztTz+d00/eQVeP9mhhnUNJyae++BXe95nZIGDigoSfcAJrw9BUKoWQRceSsSAFxrpCfFz2hH+kUiBsL0pOjaEUKZy12DwnSUo4a0N5kz/x448jJjULd1wI+rQAXoRRlBOhclpiAVU4OWucD23meIvQYGybg4cOoWWCACIB+A4+a/GqV76Uk7eO8PM/9zMQldh51pOZmDiZtgHjVe/hpVSoPc+zvOiSVEgdnHidyakmkrw5zX13fhPTnuH6T32Ai17+Q08YDnpiFLgtAiEqAuCVr3gZr3rl94j9jzzsr7zqKr75rRv5+tXXcNdd9zA9fZhMhqIwR4TMLaXxbUyMjQMwOrIRHZfQcZnKyAgm9ygVZAGNmcvNDtub30+yi6l6rfx3Lm4yOXAfRKES6x1BSuTRHUp3s7TbNm0kyw+hoohm2iZWETZ3lJIE5UukeRuHRWuJjjXOWWIVhdFD4Z8G4bcIQkF+J02plMs0Gw2qtRo4EbQvTN6rEjmeWOyBvNx3hoPFWrDWo5Qm0hrnAOlJWznOepJSjHQWZ1O0hD37H+CTn/w37rvtJtAJExNbGaltximNNUXpohRFbhZsPke0SZIwOzvLyGiFWDhMp86uB24hbU7x6ld+J0/5zu8FfmhFv/WxjCc02XbRJd2t204R3rb897127mn78Ff/yx+enqXZ7pBtOY+PfvprXPX16xitjQMQJWUy63BeYnKP1kW5kpvryFnYmrsW6lDHGsNOdnVy07PGWWvUqmVQlsxDqZqQtprUaiNkWYpzhqgSorcsy8izNgqN1oALnlpKdY+7w9swiVeLyzgHtUqNPLVonZBlOUpWQmpkUKHxGmI5Mh1GHH4po1Av+h8YNoj0CItw4PBoHeNVsDxyNsc5Q61Uo+EVkRdIk9FuTFGuKoxpk5s2991/B0Qxoxu2sOPUJyGTMsZ4nLXoKOgdWA/SaqzIkFKhdESr1aI6UqLTrlPWkLXrtJsNwPPLv/gOhIyfMFEtrJPtERCqMu8COOU5L+/97Z33V11/H1lmcQiUiEgNeCJQYbGugEf3hui2J8LKcnbDdDitVZQ7bz0rTCumuaFeiNF4P6fatRaQUlKKI2bbKZ20yUilTKM5Q6QjtJZYG2a040QSyTJaSNqZR891QeAJuTIhw1+ZLdpJbU4URXRaHeI4Io5LdNIOUgW/uGNhKz+sW8Ry61kcai4h3a/KY+eOg3GFw7MQSC1xaaGalnaIsODqjI/FNFozPPzg3WSNWZCKHWc8hc1bT8Y6yHJH7op2dCHxHpRXSBHuhTjStDptlHC43DBaKeGyOnsfvhubNvnJN/8Yz3rmZUP+pscP1sl2BcjyjHq9TlSqoJMyeQqgUVFE2knRke453SwUfz4RCt4XRkVrMcPvHTRawSts7pY+OnQJu5wknLZtI/ftm8RmoL0g0tXCDFKgUFgnsVl3+m4FUWkhoVmrCDqZIc8zpA6OA8cKg5TW+rFaNbJ5y4s5nhUujFC6nZFOWIQMLeQWRSJjIjQmzbBpnUimSJ9x/733Up+aAQEiqbLzrKdQqlSxXpADCIXUElWca2EJFQeRQjhBu9MmiWK0BmdaOGt48N5baNUnOfXU7fzOb/8GIq48oaJaWCfbFUEJGVpxc0OeWVBRb7jtlSC1KWU1v9YQ5vfVD0L/BMdyN9dyIisruWEHRVj9IiX4QiO29+/CbrPwVrPdXnKfV4tTtm9jy/he7tm1D60lnazblQSmLwRPYsml553GlokRpvbfx5O3CkZHqj1tC2MM7U7Kbncan/jSTfO20XGSSGcY75EiWlNBnZWS51Kf9UfF/ed5oMC8IPjGec9cIgWkVwgKxbvcYTNHSUUk2oLrsHfPHczWp8B5EDFJpcbOsy5EJWWkikhtcDORAgQaupOQLkMrhZTgJQgf4bwhbadUSlCfPkjanAGb87d/8+ds2nbSE45oYZ1sVwQdR+Jn/s+f+K7YTFwq0Wg0aXcyolKE8wJn5jRquzlDKYcj3NXiaAh6ELr7uJgeQhdKCAyeVrtT7MeKNrMoul5kSkqqlRhjPcaGlZ+0ZYzzTttG2Rzg5FrKeWfuZLRW4clnn1l8+/wl173/4bu56p75D4ecGCkynOuWua3cSLGLhd9bTfXIICwXFQeEigMvLMKHSNYDos/xudOxJEmCjkD6DEmH6ZmDPLz7VlrTh0DFoBNO3XkBYxObUbKE0DH1VpO4XCKzJugaqEKFzeUhopUO5yE3oVMy0TEd2yBttthz/51krRn+6A/fw3e87BVPSKKFdbJdMZr1BqUkITeGbKZOuVYhzTtIb8nTDnFcxVpZSB72EdcapRAGDT2PV8F/F2l2bCbIAHaUmnzP0zdz9mbBxolxLr3wyVRKg6sGusaUg0jfOkesFa951ml89b47FwbpWGvRUXzUD4wu0S5FjotNcK3EDn4xl1+BBWd7cX9XijIQrqIUR3jrwWU4WhyY2s1dt10LaQtUTGl0gpPPeDLl0ih5CkJG5KkliavkxqKEmouchQclUVLgUKRpSimO0VLQbk5TSxS33HoDafMwP/z6H+SXf+WdT1iihXWyXTHS1OA8KBkjZEgreO9AQBLFQSFLzlfL78dS0dLRiF6vJoJabJgb3ndFSU/xnhSLp0SPQa2+KkRSfuKVzxz4uSmETrrlXULMfWfw+sJyl1zwJC48c5ab79k77/M4TshNqBVdqhLjaCcoF66jf119c6lDiMgM5i3vbU9gJsvbaK2QypE2LeXyCC51JFphXYubb/4SzcN7w+SuKrHznKdRHtuIkxJjQUYK42xoTPAxEodWklbawAtDpVLBWYuxFpBUqjWEy3C2SaIst9z4DdJOne/93lfxwX/55yc00cITrINsLWDyfN7NqFSMlBHeBdWv7jAUVq7YfzReWWsd4Xo/Z1p5PCNn5zzWOYwNlurdY6+VRCvZm3hcrpmi+3k5idCd/Ud8Hs7j8LHHcsdkoTD5UudnLY+vLKzIc9shjjWWHOd80JFNUwQGa2e4/daraE4fAGGIayOcfcEzKY9tJhcaT4SVCttHD847pId6vY4UkrHqCNZm5MYEDWcZVO1M3iIWOffc8U3S+jTf+5qX8/EP//Oa/b7HMtbJdoWY81YKXTjChxIw6SOUL61Ylm8xHO/UAMwX4TlekFKgZCBW1SdOvRp0z93TdyZHfNaf11wKK3GCWE4A6FilgLztO0Y+wrvw21TkKJcybr7h88wcehhcRm3DVs47/xmURzdjvcIjujaaC3Y2x3vDaK1MuVyi0WzhDSgUwktKiUYLi3Y5d91yDa3pg/zAD7yGT3zi40LG5Sd8VAvrZLsiZGnbS60K3YBC7q9oAhc2EPBqsfCmPF5NDfMaMIYkgjzedKx255hgfLR2xHvtPF2TVuPlHDMGvTcsOQ+3A0GUPtJRyLEWmUJvM5LIc+/9N9KceQQwjG/dztnnXUYn1xivjmhV9iJo3OJtEJEhI8872E6HWCjIPdVSAjan3ZiGvMHtt15Ns3GYH/qh1/LRj354nWT7sE62K4BAIYTDYsNMr/C9GV8r18ZRdWgpxLW4MZdAl3jEEL+pky3vKnwioNsGvGXjhkWWWH2N7cJzcbwmLr0AlECg8VYiidFeUYo0hw48xO67bwCfU9u4lZNOfTLWVXGujHcCpRc2uISI2EqHlQ6vLVZ4kEG4plSKyZsNlOvQmtrNbTdeiWlP8/M/8xY+/OF/WSfaBVgn2xVASkkURRhnsRiQHi8cCI/18w0XV4Nh0wzHMuqdRxhDVlKYY+jWsJboBq7bNm8c+Pla6PEuFqE+WuQb1JYV3mtilUBuEc6iVcadt34TAFkZZeeZT8GJCmkuKddGMS6I5CspUIUbieh/+IiuqI/DSY+WHpe3cLbJA3dcy4Hdt0Ne5//7i/fyx3/8u8f8dz4WsV6NsAJIKamMjhDaOQ1eaZxxKKmR0hGaeFd/Qy1FagsbDx7NNINzfrHiioDHiPTznL/ZSQM/d4Wd/erW/eiek0FwvYIRgXCKSEicaBGJjP17HsK2GhBVOOPMp+HVGDoqk6Y59eYs5UpMbizCRAjpAIvD9UjWAb6QY0xiQbs1zcGH76I5O4lNZ6lUNJ/65Mf4rpe/DKWq61HtAKyT7QoxXhtBSxU0Qn1QOgIQIrgbDCMk0sVct9biqlzDzHp3sdpC/Pnr86ENU0pscesu55BgH2NW1Is91OaEa1aHYSQyjzW6ClwoSZ5nxEqhhOW+u68DCUllhKS8Ce+iot0cklj15Ce9tajihPef1S7RKqXodFrcf9s3wbTAtdm5cwcf+ZcP8MxnPwMh1ol2MayT7UrgLVP7Hw7yg7kjKY9AnoELs+RK+sKIcLiZ7UHttQv/HkbfdrHvLPW93ve7uiVSBEESB9ZlQIQXEhnFWNsm0hGpeWzkZlcLi+lNKK2GLIMN/OoIe6n22/5lrLVHNjJ0RY8An+WoWJO6Nk55Iq2YPtwgazVBwilnnU8WpJOC9KQDj8MJj8ehRITxrq9pIuo9dAG8MyTaoxOFMY6dO0/j6x/+C7Y/60XrJLsM1nO2K4HznLLjJBrTs0Fw2juULIi1z1dsKQxTdzlvk4vc9IutY+GNOJw7g5j330JER3zPsjjRRnq4h8uJj6P7HcOcz8XOW7/mwVKNK4sRLQQBGi0E3nqE8qF7TDomZ6YBiOKYKCkjlCJUh4W2XikkUgVjxvmOIGreqEYUzRJJqUKlXCOuVHj44Yd77drrWBrrZLsCiDgWJ5+yg3a7gZQCk5t5F/9SDrNHUzmwVJS1kih2EAZVG0gx1yTgXB48wPziD5LHC9n2n79VV5aI4V4WF3KsC15dDNs0ccT7hTiMElE4jxj277oTgEp5BCWjUKngHQYH3dSJVyAUEPW9AOuQjuIlkEaRNi1nn/M0Il3BGsn3/NxvrupYPdGwTrYrxNnxISItcblF2G6zgsM7h45KDIqOBpV2rVXZ1nJuvCshYCfAO4mX83+DEL7XEDAIjxeyZUBjw1pLYwaH5qM774tGviIUrwkhEE4SIXGuQ9aZBQSbNp6KEDEOjy2uDePzwi9MIrzGW4Hwal6Th6fryCDxXqBlgjEeJRPK1TFuve0u3vyjb3qMTJMeP6yT7Qpx6o5tVGKNVEE0pOuBhVfzO3cYLpodTs1peKymW22x7QspkDgkNvhVLYIoO7SqbZ1osDIQVi/KVKL338NGrEeLtXgQS6nxDiQCZ5uAAQRxXMZZQgSrdG9U453D+1DB4KWamxjtm/j0eJyzJElEu9NipDaO9Z52q8XI2Bh/94F/5LbPfGydcJfAOtmuEGMXvZix0Qq2v5BfeqTUOO9XdbOs9gY7Jk0NqmiJ7ZuZd1bMu/Eer/Bu8QfKMM0dw0AKOXRn3qqhZE9A3OW2p+cuZbFtJ4NYjYpABs+2bidkiI0trsjR+wV1fZ2sjYwk1mU0G3VQCuPAe8Enr7sD72bXCXcRrJPtClEuxzzt4qfQaTULgea5G3QlNbZHIzqzcB2rxaDhsRCiEKEJhonedy3NF08VxHG06n04HjgRmjBWS7jL5nKVKJTnwtUopS7EkRzOzQUIpi9B3MtVS4sXGV4YvDd4PF39OoVFYRHCMLGxyi03fxXyFirWtNMOQmpyEwxC1zEY62S7QggM5cjRac+gJXgbLuC5nObwZV+9dQ4g3kG5wkF/97+3Elm+xfOQRWTj+/O0EqWO1JC1xee1aqX4HUtu/rijm1q5+Y67j/gsKUuEPLqgbJhcbDdnu3DZbsS70mqVhRBCYG2OkOGaVLJUUKZjemYvyEI5zdgw1yDAC4VQYX8UBC2EQfvuPHEcseuhB2hMHkTVykxMjAVZSucplUoIOXKCXwXHD+tku0JoHYuXvuSF7H3gNpQI1iNKSUxujqr0ZyEG5V274tILSbb7d7+55KDPF65r8X30iGIcKn0oaB80wu7yRaV0pIrWiQjnwzF9cM++Iz6zFrzrOlQsyL13pSaXSSUMG612ibV/+YUEvFiKaLkHqnNB8tDaUEUiVYlIl0EJ2mkTYzokJY3WGmMMQgq0jnBu7pz3T4Z2ryspQwXD7j172HffHaAU55x/IdtPOhVXpJji+PhbwZ/IWG9qWAUuveQitmzZRr0+jSxVyI0uLJ1hOTGTQUXpcGQ32aBlhp34Wo5Yl5pdd11WVTLcfF4XqQUoSU1nAOuuVFOgf/n+ry7MDw63ruWXESKI0OgiD/21e2aPWMbZuXbeQZUXfpUTjgvRfSB219cl3GErFIaLdm2xDYGgxIYtO9n/wH6yvAMup9OeRYqEWrkSND1MXuyXxTvQKkKhyE2GtaC1pN3uMDV1mOk9D5CMjXHWmeeilWXvrnuIooRcddi5c+dKD8cTCutkuwpsmBjhVS9/KV/6+s2USxvpZB4pRBAPl0v3yC9XRtQtbD+W7Z7D2K/0RtS9KC+0a9aUoGG7kV6IbuvNVsjzDthl5zwej0D0VtUvZTg/iDy2I1DnPF/8+rV866H5DwwlJcaAjCOcPdLip9cCuwYYtJ611A3uf5CFNI9mw+ZT2H//N2m1WjgyIl3G5Ckm9zgvyPOMJI4BhZJJqKoQniiROJNjvEPFCaMTG9m8aStKS7SwWNMCL2i320g83/3d37ueQlgC62S7CgghxAc//B/+Y5/8H0ojm3BOkZRL1Ot1VLycY8BgHYSF/72YT9WgyGa5xoZBn/e8shbsrugt192eAVQgBCExXqHMNFbXeoaPhzqlgkAX2/b8jaSZYfcjjwQftywnyw3GGqx1A6Nk5z3GmOBqbC15nofv5uG9LNpEmhvSzJCZ7r8W7wOZp5nh9LMu5O6HD/DN23fNW/d4bZSpmQZJpUwra6MHnL61ItrwW+bOczeqnZd+8EunChZzUJ63DeeQyuOsAAFj4xPoygimXWfXPbdx5nmXooQOtjmlGkLE+KIb0nqBMw4hwiRbcdpJkoRyuYxNLXGkyLMm3jrSdhufZ7z2ta/h4x//+NEdnMc51p9Eq8Se/Yf8S1/9Bia2nM9s21CNS+RZjhOr7z7qjzhXMjkyLNkO+mwh2SohEA4QYZJMSA0o8AIhJCZLGR2LaNYP4aMxvIOLzz2Jn33pyZx3xmnFvoeVprnhGzfczP5Dk9y612BK2wGYqbc4PNuknRmarZRmmmHto18xFClHlivKSYXp+izVWgXv83lphIX52qMlXufd0rndoyixEyKUfHmfIzRYA4iYSHseefBGHrjtGlAJZ5x/MbXqCLlXuKiCM4HwI61JsyL3LzzWthHSo7XGO0m73SaJY5SzRLFl9tA+dt13Izad5atXfZHnXP68dT5ZAusHZ5Wwzvvf+bO/59P/ex0yrpE129SqNdpZ2ltmJaQ7SIjkaNTA+r/Xv+4jvrdAUlAVKWdHGGqLri+XnxsEZXmLckkifUbqykPtx/HAppEKVjry3ARxFQOgepNIWZZhjCSOElSsSNMWSske2fYT61qR7SDMi3aPcvWiWJXQYLzFeEmiBbY5yW3XfYXO7CS6WuW0M85hdHQLTZNgnEJriVaqkKgBKT3OmaKMLFwzxuTEkULhaTYOsn/XbTQO7eV5z3smV3zpswhVWueTJbBejbBKWJdxxinb2b17D3EcE+kI67KB1QJLYTnhkf5/l1t+GCy/X30VDULgizIgJ3yIgqVE6QSDwoiY5FFMRFUSQSkWlMqScimiXIqIowitNJFOiKOIWAm0hFgmTDVzDk3XmWm2aWdgZIyRikZqSbF4CXEpwWKxeQuJmxfV9lcfeOeHI1rnwDmEZ+Cr+3n/S/qCZNcwuveFxY0XltSkJKURzjzrqRBFmOYsux+8i2ZjGqkklUoFIQTGWpxLybImWdYGAmG3sw4WR1KKyLKUNJ9h30O305g5hI7g79/9c2GGcZj9KpoevKn7J1oDxPqT6ChwaKbpX/BdP0p1bBveB/tnpboF/oNKd/prcBe/OFebQoC5VEG/tu1SaYZ+iUUo3Fm7N46wICUgsXi8DQ0PpXKZNG0hvEWpCJPmlKISSimMN+hY9OQAne0q/CukFNje9otZ+e5P9SqkLvIMj+npFHRTEt4HDQoZxaGbrfu5lHQvY+88ShY5y8Ll2HqLUx6BIjc5SkVIAdZmJFrTSVOUUmgBxphQc7rgmK4omnWDRya9dS0zchlm8nIxCCHxxobqEQlOWAyhQaWEIpaew/vv4/Zbvw5ZiihVOfWsSxjbdDJZu42M59JN3hU29kIhNUHVzrTwps2e+24jbdXxWZ2/+es/481vfhNCLB3VGpP5yckp7rz7Lg4dnsYYw9b0IFs2TLDpkuczPj5KHD96kbHLW15GFXHo4D5vHWzduv2Yb3udbI8CxmT+t//w/+MfPvRpTj3zInKjUVKHi1UanA8ND9ZayvEIaSfvlR+FmRALygOFlJ2XPW/T5TBowkxKQe7s6ruTupq2y6CfsHs5ZhcmsoSanx9ejjgGmyw6hhl0+QGNJKI7ju69Z+fLBIoIX5yXkN+cP2HYn1ZZimQHTXQtxMLIeLn1wOrTCN39V6KIzotOQOMsCIUWMfgOsTCYdIbrrv0Srt0EFVEd38DpZ5yHUBonFN5LyuUqzoDzEuvaeFL2PXQbzdlZ0tkZhJC8/8/ey9ve9uMIGQ08ydZa37jlK3z6i1dxZ7qFL195Nc1OjtYRxuRU4hJKQq1WYecpm3n7y57EuS98LSo6Nu0xxhjfuOUqvvyNb/HF+xpUxjZxeLKOk5JTtu+gOXuA51/+HF70/GegsMTxoOnS1WOdbI8Sew9M+gsvfjbnX/ZSWi2IoxG88zQ6h6mNVFFK0mw0qZRG8Y5epEe3zVd5vFDgJVaCPkoNgtWKofSIYcBQdqm63YVR80qjsqUcbfsrE1bjfLsaT7F+mcNhybYLKWTv/UEEPKhrbOH7R52zLdI+FhP0laVGygjhFDhHJDOiyLJn113seehO0kY9RONCMbJxE1u37SQ3hkgnxb6BtYb9e28nbdfxeYfTTtvJ+//v+3nlK78ToY484d4Zv2//FH/1tx/gC1d9k0bHM7HhFMY3biU3Dq0jpAdHjnSWUjlmcnKSqf0P88YfeDU/8L0vYfOWGkIMJvGVwtncz978VX7jw1dw9TdvIzUwsmEbSbmGIgjvdBop1mbMTh7kwiedztt/4ge4/NkXIdbCcrnAOtkeJZz3/t2/86e898/+hqd92yvIcoX3jtpojcNT+4MWrBQoInyPCW1vxh8Z9aJaK0EV6lorKf2at9xRnlEx5M2+mAXP6ofACxXTFhNNF0dlzLjYg6ILu2DdC8lz2JrYxcjWe9/7rQs7yIodOKIiZSViQ8KBUB7jsmB1I+MgkmSK1InydNJpZqf243yHqQN7yPOcdr0DNguF00qAM0EdTOrwPhmbNo/x0z/1k/zUT76VLVu2I+SRhm3Oe3/nZ/+Vd/3zlezZe5ixzSdRKo+SO0GnlfcmXHURNKZZizgKnWflSLL3obvZvqnKH7/1pZz9olch5dFFl9Z6/4F//jh/+4+fIPOaU087G5MBQlFvN/GZJ6rESCcQwhMngiyd5YE7b+GtP/79/MLPvgWxlFD1CrBOtmuA/Ycb/lnPfTWnnPlkWm2JUAm5zRAqlM3EcUxjpk4cxz0xkN5tJkOO13ff8YsrTw3CEaTcd0YHRVmLRVe99Q3BY4vlgJfuTBsurXCsMaxNUG/5BekCW+SzFz4c+sl4NWmcfrKFoygfzIOXmMXgyFEixnuPzcP6R6sxu/c8iMnrqCL6VUqRp5apQ7tJW1NcdNH5ZFmHqakpqtURnnHp03j5y7+d73vtDwlvG16o2sCd8976L1x1A7/4zt9jZGwj4xu20mkZDBopIqq1Kkop2u0GzjqiOOqNBjqZoZQISpHkwCMPYpp1PvLbP8Tpz3vlqi+YeqPl//5Dn+TP//aDnHPOxThRIu3keCcpRVFR4hbOZ5bleOXodJpUSxHa53zjqs/wMz/94/zGr70DuQYX7jrZrgGs8/4DH/wEb/6pd/C873wdndQV4h/QarWI4zhMMmCZJzLgVRHtKjyhKaDfPnpYX6p+DCKLQWS7aJ5xlWS73LU4bEfco0XG/RFsP6GqAbniheVzCzFoomuYSc5B61rsOC3nRdf93FoKjYNiogyDNeFGj7SmXZ/lwKG9lGJBu91gdGwMay1pMyWJHMpOcu9dt/ZOgrMdL1VJeN/yQlQWPTnepf7W//0PXvHOD3D2+ZeSm2JfvCYpJSRJlWZjhjxLUWpOR6GTZ9RqozgPnbRDHIPA0pmqk8gO//qh9zE+tvh2F8P+A4f8r//u+/jmDfdzylkXUG8anJEooRHeIpzHdDo4DKIQv/fKoRNFvV5n08g4SRzxpc98mPf/39/nDa97BXqR3PSwWO8gWwMoKYTz3v/P567klrvuYtNJO8nTnLhUYWRkrGiTtAjhFpa19uHoxb6B0O7Th4VEu9ZaqmtNjkcTAS/MGS9J8CtY/XIPvdUJxiw/Iugn7uXy4b0JMqWxNkMIhfc2tJArQSSC9sFMfZrR0VGczYgd5DmkHcPExk00pw7wkuc9j3vvunVu34ra2aWJNvMHDs3ylvd9jK0nnwGqhLcOqQWRTsiNoTk5SZJoarUqWksQFusdZV1CKkVuLdXREWabM5SihLHNo+y593Z+/4/+H3nmfRQPP5Q/cHjG//pv/THX3/oAO04/l6mZDsYryjpCIcOp94akHKGiMkIKjPNYDMZZqtUx2kbRyXOe/aLX8uu/86e8aGdMO6v7crx6VbP1Ots1ghRC/P6bXsD9d11LIi1JHGyhs9ySlCpIQi2oI8y1h9Kl7ivAi/nlYKsRB1/MdmUt+++P1g1i2G0sts3FXsPs2zCOCoPE3NdapH2YeuyFNdXDHO8Q0/YtZx0KkHjazTrWWozxzNZbKJ2gdIKOS0g0e3fdxyte/vIV/xbrI/7y7z5CveXYtHEb9XodLwVOeKywiAhGJ6ok5Zi88E/PilZtKSUOQ6vVpNmqkyQalODgoWnOffLT+OCHP8VH/vW/ybLOUBfbVCPzv/u+f+AbN93D5u1n0mpaIpUwWqmQmw7GtHGmTZo3sD7HCksr79DIGrSzDkIKrIPcgBMJIh7hpNPO43f/4zp0VFvxsenHOtmuIc558Xfzrl/7Za74349TihwuzyhHGikEWWZwTiJQiAUkC0cS7WJYeMOttMlhLTywVoOlSGUx4hlEnP3LroU/2GLHYhCxrcXDZaFe7dE0qAxCqJHttpFZwKNUmLSdmZmlXC6HsqvKCErFWGuJVUSzXec5z3shL37xi1e0vTTN/RevuIYPfPATnHHWBTQbTcZGaghviLXAZi2ENzgM7ayFjBSNZgPvBXFcopNnSCEYrZbCCr3H5ZbKSI2Dh2d4yiXP5nf/6K+pt5a/P7LU+V/4ld/mf6+4llNOfzJZJlBxgsOQ5W2UcChtSaoJ5ZEyTnkym2KcRcYRcaUcTFyFCKk/ETEz22LLttP4zBeu4oqrriFN26u+CNbJdg0hhBC/8ks/w2te+xq+ccWnqZUkWdrGW0OlVMUbh/AROIExwfepK22HNXPNBEugn1zm2VgXN64ivBZ2LnXf73UrLdLlNMz2j9bRdyFWGikPimiHgZRi2QnCfivvhcdXKTXU9hYj0+WaHIBCO3b1D5Q07VAql/He4YylFMe4PKXRmMV7hwXamUFGMVJKsiyjOlLi4Xtv5fXf/2qiFT68vNR84J//jTPOehImF0RSkUiIpQXXplJRONchz1s4lyOEIC5VUComyyzluEKWZeTGMDFahdTg0hyFQ2hFqTQOeoQ//8u/x7jFW+y89/5v/vFjfPGrt3PO+U+jk4JFEkkFNidrt6hWy8RRTKvdITcOITVRXKZWG8VkjghNEsVIBx6L1FAqxzRaKaeeejaf+dzVSFVa0fHpxzrZrjGE6/C3P/PdeNvhkb33YdrTmCztTYyZ3CFEEG+G0O3UvZGRdkVRz2K5wqVew2Dhsqsh2EFpgLXAsUxd9EMIOfD49ZdlLTw/i52vpc7lYiV+C7GYYPxCIk7KESbN0HJOBD3LMmZmZiiVYkyeU6vW8M6T5zljtVHa9VnOPudcfuAHXoMqrazU6v4v/StXfOVqNmzagY4TBJ5H9j3MgX27mZ2Zot2sk0SSSAnGR2uFFKfHWku1XAPriXWJWGmytkGhwTmSUkyWdZhptzn7nIv40Mf+m5l6e9H9ePDKT/Fnf/kRnvaMy8k6FpN7tFA0m3WiKGZ8fJw0TWm0Wqg4ARUhdIxSEa1Wi5FKhXazRSIVWnhwGdamZFmKlzA+voUvfelqDl/3ObJOuqqLcJ1s1xiluCxGLnw2//QPf8Xt3/wS3rXo1A8ihCWJonADeBkaHJzHWocxOcbkyAE3+HJYa2v0xbBQmnHQZ4PeP9a53ZXAOd+L6pfDsMdyoej7WmExMl/OLilWGrDkxqCjCGstzWYTKQPB6SjCeYcWwVuuVtHcd9d1vPXHf5BEr/z6+cyddUrlGkmlzK6HH+LGb13Lzddeyb5dD3LP7bdy1ec/xXXf+hb333sfeZpRq5YZqZRJdIw1GYnS5GmG9IpOM6Wiy8QiJmu3UDqM/DJv6aSW//6fz+J9dsTF1Eit/9UPXsfp5z6Ndjsja6coIcA6KuUglNRqtcitIymN4KVGxRVMDiaHJCpDDqPlCo2ZabR0RNqjRE5SErg8QyhNo5nxtetuArE6z711sj0GKJUq4rWv/k5+4zd+heuv+SzO1tn10F10sjrlskbpMJx1zqIUJEkUWhjz42NE2E/U3eHzoImZpQion1BPBHJd7uHTTScsTCsst+/9x6J/G8NOpg072lj42VJk3r/PeZ4WIyVwzlKv1+l0OiRJQsdkmDwn0hprLZUkYvLgfp53+XP44dd9L1G0eK3MIFib+ztuv4udO89gpl7n4YcfREjPhk3bGR8bYWRkhO0nnUlJRxzYt4drrv4Kt99yPSav05o5QFkHdbnRahlrLaOVKt5BpVQmyzPAkruM3BrOOPtcrrjymiO6+nLj/F//3b9w810PMb5hM51WisOSaBUm3wwY44mihKgoN4uFwrTblJMYDSQCxiplYiUZrSZoYRAuo9WcRUvQsSBrdahVR/n8XU1Y5TzBeunXMYJQUliT+Vtuv4VP/88XOfO8y9iz6x5GJzYzNjpBOS6TZQ5rOuAUjrWPjo4GK6kX7aLfI+14EO5ywtrzUiMe8O6IaGOYx90wbcmDjt9KRh6DtI0Xfn/gMfYOITxlHXN4epJms0EURbTzjCiKET0BH9DCs/uhO/i7/+9jjNZWTgXGGMbGt+EfajIzdYgsa2Mah9i09VSsg2a9Q6VaQeSWWhKTZW0maoqP/+qL+fWP3sI3vnEdGzbvoNFoE5VG6GQGl+XoSBElcaiqsA7nHEkywic/+Une88PPn78Pd13NR//1i5xx1oW0OjmlSgLWkJqMPDeUyyWkcaEJxTo8hjxtU6tUyJp1IqWZnpniwN59pJ0WnXaD6ek9jGzagfOCuDzGtq3b2LpxM7VqDR3XEMN5uh6BE+fufhxC6Vj8xyc+Il7/hu/j4QdvZqSqmDl8gIOH9tNoHi46zCJyY3DOEserT76vFZzzi5LCsMS7FNEeq3THSmpgl8KydkELhvHL5dcHRb7LYVDKxns3xOjBomSYZDs8dZh6vU4UqV6Ls1IKESk6acrIyAh333k9b3rj63jec56F0itX3PJe0Gp1GB8fx9qMKFFUJjYhY40hPCxqSQ0pJIlWNKf2csmFZ5BUKvzKL/44l152LgcfeZAklqTNejChxGMkWCewBiqVEmmaUi2PsmHjTr509TcxJqQSstz7d/7j11C6SlIqMduaISvkIJ0rotmoBChsZtAKRisS8hb7H7qLM0+p4V2db3zl0xye2svBA/citCWONZEWJLHi4O672PPwLhr1GeI4Zv/+/eT5MgdmEayT7aOA3//dX+cZz7yMXfffTJRApznDI/sfYXbmMEI4yuUykSrhzPFJI3SxmuL81a5/tRN4w+7jwohyGDuZ7veWmqQcNnIeZvnFsHDyqz/F07/Mwu8EG3NDq9lganoS7x1aKrz3JEkFYwyddpvNmzYxPT3NGWeex5/99CtXnD6Y+22KLDUIr2g3UhpT+2k0J+m4lMyHaoJW1sHZDIElS2e55KJzaO+4gGoFfv2dP83lz7+U+x+4kziOyYxBxQoVReTe0co6GGOoVqscPlRn27bTeSjbCiIizYzff83/8Lkvfott28+g0ZolSRReQivtEJcqJOUy0zMzCOGpJBpp2tx98/W84BkX8tF3fzd/+t5f5XnPuxipc7L8ICPbNtFqHEBImJ1+BOcMYxu3kWVtZmZnSUoh+k/TI33qhsF6GuFRwPZN28T+az7rX/97CV/7yjfYtO0shJIcOrCX2ekpxjZspFYdRUiJ9P1NDkeuK7T3DleTuxqEFIA8ghj7MWz+cBishoyWIs7+z7oVBStd98L9GrStQakE5+ZqWo8WoWssJ4iAW6Q88ladI2NLt2673Wlz+OAhKpUKSkG90aBUKiELI9JSEpG2Z3jormv4z//4OO70y1a/j96xcWKch/beR6VawTtBrbYRb0JTD9rRSVuMVBK0z7FZSm2kipaORrtBpVThN151EbOH61x33f1MbNmGLleYnpmkVhlFesiNIYkibBQRixpXXn0dP93yaCX4nY9dTW10grgSNA8sBpPnlJMqUgharRYlrRgtaw498hAyb/HuX/kJvue7X0ar1cE5kCIHLEJJWjOTVMa3oDyIKKKTZj2pynpzhtyMs2HD1p5zxUqxHtk+Stj6jJeKj/3D3/DKl76UfQ/cSlVCLVHkWYPZqYPs2fcAMzOTCNehkmgiIfDGotBILwuSLZoiRPAFc27OhVcKjxAe7y1OWJAeJ2zfq+gskhIngpSgF4QhlwCPwqPIne29h5S9V3c9SI8X9oiXJcd7h1KSSEZF60b/kNv29q//hQ31vjKoXSO9POK/Fbp3HIRXvf/uvoRXCK+QdCNROy9SHrZ5QAhJ939BXmBw5N0t1evPpfbKwqwLylvFC+vmvYf18z5f+J6UQdvAubwoBXQozbxj1z0tzpnwt/JkJqXenObwgUlqpRpSetK0hYwlUTlmpjGN1pKRquKOG6/knb/003zHi55BtbKMQ+kS0NJh3RS5rbNxw0Y2bDmTalQhdhKXdoi1AJFRb02jKwlxtcbVX/s6WmmkM6TNOsn5z+Jdr30qkZumM3sAm7eIlQCTU00iWjMNauUaubNEtRq79xwiv+MLpLd/metvvo8t27bTSVtkHUPsE4QIAjPOWrTpsGW0zD23XMPFZ23n3//oTbz21S8gbR6ikx5Cy4xWawYhBLq2herETpSLmD18kO7z0ipPuzNJbbxGK2txxhlnEkWrS9quk+2jiA0bR8Vf/+Uf8ws/9zbuvfubaCwjpYh2a5pIWWZmD7J33x4euv8+pqYnKUUKRIZUQZLO2hxPhvcGITxKUTRFBIFyawpFMSHxdr6KFDY4Hdg8x1qLN6FvvqufKoUoJhEK8vbFTL0LHWddTW5rba8LbZ6Ai1JBbcpC7oJZpCWUG4V8Y3gthJdzEbwXRUQnXLCGL3zQLKYoyDf4oofdeY/r7pQMVvKLteEOm6bw3uHd3GtYrKQbbJA8avc9IYO7BYCUEkkUZtStCMfd2Z6bjrVBaEYVAW+7NcOBA/spJSWUFtTrddCKSqXCzMw0iY4oRXD3Tdfw1jf/GO9+1y+QHKU4tozL4nmXP4u9e3YxPj4enDpMMAk9fHAXuUmJSyVkFLNv/ySnnn4hH/v4J5mdbaFURClRzEwfZOul384vv+MtTO7fhSLFmRzpM7QIlj2z9XrwHJWO2XqLRw5OcsU3vsXkTIuxjWPkhSypdxBHCVmWoYRhrFLihuuu5C0/8lr+7E/ezYanPJvpqb0420QJS5p1+N9Pf5o4TvCZQ6OZObyPzdtOJ01zpAwt9nluOeWUUzhwYB8bW7chVqjM18V6GuFRxviGEdHptLyXGX/83vdzxrkXc9LWLRyYnEXJCFUGj6HVnuLAwYcpj9Qol6pURmp451A6hm7khQokqSTKl/BCktsU70ErhfU+zJwKEbzDhEIhsPjgUiAIkRcea1NQEoXA+yLiwodmexFMJbwMebpuFkNK0dPP8Q4sFqXiUFlB8CwTKLzziOK5bp2l3+oGVwz5cWFVMsMJi0fhhEUg8cKGKgHhUUoExS4fImzrHQ6LLdYTHj4KIRbPoS41Aejl/HKrhWzUs68pPjhC2GcJvu2mHhYT2/G4QkBmoVCNQgsdpBCNQSKQWoNwzMwcZmpqEusyxkfLKAXTU1Mk1QpxVKLTSklUwsToCAf3PMiFTzqf3/r1X6QUJ2uiIPSiF7+As/7p35meneTMc87h9ltuRCpNddNJqDghM4IkGsN22ngS6g3DH/zx+/nt9/wyzfphqrUy0zOHeOUrXswVV36F//z81zj3KU8jNTmd1gwqLpPbDO8tQipSLPsPHeZTt3fYuH0rk/UZZpttJjZup15voDyM1Kpo2tz8za/w2lc+n7e97fW0Zg6SdmYpl4MWhDeO6ak6d955D9t3nE2WRbRbTUZGt/QCB+8VrqPYsf1cRuIqnXqd5z/9Esql1Y0G1sn2OKBUqgjvc/+85z+XN77xJ9i/V3DGOReRZVDvtPCA1prx8RGc88zMHmJ65iBOQBxH4BXSqeKiCDdhJGOKIBevJBqBFcF1x0uBFhIrQMgYJyzKK4QGJRVSunBxKdnXV69QwtL1BkPFOEywShEhveG8RfpAikoEEXRrsyJlAeH/C/m6QtKwP7ITQoDqIz7vQSropkIAS45EYsnBEx4KvXX3OUyo7qz/8iVZR6ssFrZXSB4ubP9dsNxCacT+Ol1XPCAGEfBc2Zfufc9mOXGcAI52u8lM/TDtdh0hPeVIYm1Gu51RqlXwHvJOis8NtVLCg7dfhxQp//oPv8KWzRNrJtXmveNV3/VC/uC9f8vlL3opD+8eZ3JykpGRCrm1ZFlOuVwlihKajZTTzriI9//F3/CG55zF+S/9bmZnD6OloD59mN/+0Rdz/559TDWmIB5Bqog0bxfXeYjm4+oIn324REvWKI9MkBtLbXyMNE2xzlFNKpi8yS03fI1Xfcczec9v/RJZ+zC5bTAyUgalabQ7VGsb+cv3vpd2K6fTTJk8uIeNm09BacGeh++kOnESkY5pzbY476xz2fPgA3zHC5/L9me+dNXHal3P9jgiNy0/c8PV/Po/fYG//3//xPkXPh0rFLm3pJ0UlAhlL6Nj1Ot1yuVSMcxUaObyhdZarO0ntCBF7gAlBQhRqOUyR45EoBxaxiA9SmiQEim6VtYRQri5f4UGHEpFOOWJ0Djl0Wh88a8V8/2+pJTg5+e3siwr9lHMX67333rgJNvCiavF/pZ9oeViqYB+4vdDJtLcCu6UxZwk+m3Bu+g/Dt57tIgI5pZhqNrVSuh6vPnM0U4b1GdnyLI2OoYk0dg8pZ2lxOVSITADppmxaXyMxswhpg/dwxf/4T089RWvW9N7Pm13fMcq/s+7/4CvX3srZ51/EVd+9Wqkt0SRZLZep5pUKZdrCOtptxuUSpYtG2L+9eMfYMNICUzG7PQ0Exu28bkrvsFP/9Jv8+TLnst0PUOrGOHBmQ5xHDE922TzSdswRSrFZoZKpcLUVJ1SFLF5tMI1X/sCv/gzb+Ttb/1BOo2DGNOgFCukjmg0c3QySuOWaznrO36UDVt2Yr2iVh4hMyn7D9zL5pNO49C+/ejSRqqlCZ7zbc/if/7zH/nnf/gLXvOal64+x72WB34dK0Okg0aod94/69Kn8ku/+i4aqeGUM85jtFKm3mlRScqYtEOtVMUai80cUnqcCvWTQnm0kr0T6Q1hzC9UccN6umN9AXgRkn65z8FCTqcX7QlU8ENjfv5xYXF9972Qp+xGYkU6oNBXlkL3lg/fD/8dxzFCiF7fvpASLwRChlQEKu5tQ0gZ0iSFw284Vt3Iu7tUMawvfqO1BZl7hRd24L+OHJxCKI93imAAqeY0KgZAerciwh0W/TY5c7BI2Wcj74NLsclzGjOz4UEMVGplvM1pNZoI4ajVqmQWWq2UchSzZdMY9995HdJ3+PI//i4Xfedrgdet6f4n5ZLIOql/+3ecz5VXXkl9dooLz7uAW267AWs9GzdspD47g23m4FVoMpCWm2+5nde9/qf4+O++mc0XPxdvLe1Og+962Yu49oY7+Ph/f4VtJ5+D8UHjIJISk+aMjIzQaqbEpRp4iY4UWaeDyzI2bR7nwbtv5vtf80Le/KPfR2N2Em+bVEoaIQSNZkpSmaCVSt74Bx/C+JgoGUU6aHdSMtsBKfESyiNbmDl0gKc/9VncevN1vPIVr+A7XvrCozpW65HtCQKfd/xsK+cXf/Xd/P0HPki5WuPMsy7CGEs7NXinizRC6PV2LliaWHIQc5NVkQxk5q0MpLIAIRe1UCTG9RRQuxdEd5mF7ZELh83dz3vvFsN/WQx/Re9fVWxrfsmUEHNkEwrvY/ACKWTwbiseKv373/1MFuQolURKWZB4QfoyaAR4FTGXzpj/bzdy7/4dpDDnaihF8QDpPwKDJvn6j9e8fPQRyyzdlSeEQDhZPEQN4MjyDu12g1arRZZlxFKFY9TdF+vRkQ4PYCfIrUcLqJZjHrrvRs7YeQr/9oc/zZkvfM0xvde9y/1nPnslP/623+TSZ387rVaTW265BXBE5e4xhmLOk5KK6DSmOXXHRv7mnd/PBS97LTOTh4ijGnu+9Vm+/Wf+hgsvfQ4HDk1RLiVUlGJmZpbRTZsgimm2c8rVKnmzGZoVyiWmDz2Myg7ysY/8DXHkwbcpR+GctlNLbXwTk4czfuKtv8h/febznHr2RXgUxhiEcBw++AAjW7YzfWAvacNx2dNfxNZNG7nx+qv48Af/hOc++9KjOobrZHuCwXvv7/niv/O7H/kyH/rQRxgb3cD2U87FE5FljiwvWmKVwhelBJYcV8zULwy/AgF5EEUu1AvoWYXP/euRIdLL52p43QDCWMz7rkg/onrU1I0QC/Lzc1UTon8oXZBzj9SXGNd392fQPvSIUah5UbcsIufuMnPfFQVJq2L+MJB60DEVIBTBXkYhhQOCr5dC46RFOrXkv1h5RERtyYPxZzfnveB73WoEk3fopB3anQZZ1gy1wzLU8CYqwTobcufOEckYraNCFDynpGNGamVuvemrvOCFl/Mv7/oRNl324kflPre58R/79y/wi+/8I847/wJq4xPceMvNpLZFbpokSQnvBCVdxncgiRWP7LoVrQ1/8Ee/yQ//0PcTgvmEP/jzf+KzV3yD2thGsswisgxk6ArzUYwsVQEJpoNJm9SU4M6br+aDf/9envnMp9Bu1pEScpMihaZcHeeLX/46b/iRtzA1m7L99AvwxOTOgrA4ZzAuw3nP1L7dXHjh5Zy8fQef+c9/4v1/+nu85cd/iHiVzR9drKcRTjAIIYSxTf93z3sZ3/Oal/J//+Qv+Po3riVOKmzadDrVyjjGgzUemwdbPx1FRDLCigydCLzzvQjUiyBIEiItiypuzGD0F7aZmw6lpEJuMrRS5FlWRJB9JOZcKLfq8W/48iDiy7KMUlIhyzMqcYUsy3HOoCNdRLJz0aHtEqHqrtgxv2ljblgvi+3N+aiF73bLpYSU4C3Sx+Atxtt5edLeckL0IlrvRVHDKnpNCWFbCqQL1cIShJc4BbHUWOGJhcYpUF6Ev6VGRgrhwvNCC9X71wmH8haEI7SkWLzNMTgwjtRmuMxincEYExTgJEjpEd4RaxlaWY0hK8S2pYxQKibRJdqdDt45Ris1vG1z6w1X8K5f/zV+5u1vYnSk/KgFVCrSwjvvt23dzHve837uvWMfTz7/Sdx2z+3keYcsz6gmCe3WNBtGNtFupmw76VzSvM6b3/pz3HPfLn7yRRew7Rmv5OXnSj767/sZGd+IMSlahYdLWj9MZXwDwiXk1uLylLFKzIO338iPvP7VPPOZF3Noch+16ihOCMrVUQ5968v83bf28PM//wtURzex49TzcFaSmhZoBR5SkxXlk3DW+U9jx7atfPa/P8w73vFTvOXNrydWR++wux7ZPgbw9a9f4z/20X/nwx/7Nw48cphybYQdp5xHuTqC9Q6TB3K1LsPkaTFxJULzgg81qFIVKkjOIbXqTZThBNYbbO57EZzzphiqWrwTOG+KtMBcdQGEdQsUzufB4FJYvPWUkuA7BaC8Io4jTG6C5Yh1cyQp5yJaIVzI37o8lKv5bhfYfOvy7t/eCfrTAkJGBRF3l52L2Adj7nh0MX/yShVi18HLSxQ58DARaRBCI4TDe4n3hpDn9kipi8aDQObdv0Uvhx7213vRe78bQUN4OJTLwUEhtymR1jjve8cv1kEYXHqFVCposZYqjIyOcGD/gxzcfTe//7u/wc/97E+umQX3SuGs9/7+b/KuD32Lz3zpGsa3bKXeOMxDD92PcCYIdFuN8Io0bTE6WqWdz3Jg732UlODHfuzHeOf3Xc5P/tWXufv+/ZSrVbRUmLRNkpQYHR3F6hjjBNgc05pmcxn+7i9/Hyk71EaqZMZz5+f+jQ99/SHe//73kxvYdtJZlCsj5JmlbTIiHeGAVtbBC8XY6BgbxzexYXyEr3/5v/ipt/44v/ueX6K0BkQL62T7mMMXPn+F//f/+BRfuvIa7r7nDlRUJo5KjG3cRrU2AoBzYq6OdgGElEVEBV56lFegIWtlRLHCWRDSY0UgK2cDEXaH1V0ziW7JlUTPGy53CUDrUNWgi3xqN8JcSJ4QcqLOddupCORdtAwvVL/q365QHokOKRQrEAQiF9ZgEEgV6nznRb4Uk2yiEGhhLr+qlOpNwC02wRapEo4cbyVCuWLCzYAL4u/WEFIj3ZK5Zf7tHj9JhFDBkDMMfQU60j3PMCViklJCp91GCIkWAiE91UoFZzJuveUavv1Fz+dP3/4qzn/JaxBH6QQ7LHKbeSUjPJ4sNXRu/yr37drNvoOTXD9V45qb7mP3/klKSYIQkn27HsQZi+1kocXXG5pZC6nBu4zW4b006w3OPPepbNy6g3YeY6UmkjHtdpPN4xNs2LKJVuqZbTUYKUfcfev1/Nfv/yAXvPT7mbn5Cv7niq/x8Wsf5JOf+ARJdYJtp5yLkBopJGmaIpUkURKvBGknJTOeanWEiYlN1Go1kgje/MbX8MpXXE672WK8Vl0n2ycqvM+9tYKD3/w819x0G1+5bxpjJQ88+DB79xxgttXm4N5dpCZHOB8i3KKDS8mom6FFaoW3DqEkExu3AwKtSshIYXKHV0U1gVpkQqfIwzpf+F4JR5ZljIxXsdlcl01uDInSdPI2kYzxSvbqfyHke6Wj12yBEkgX/hU+vC9dWE6hQ1bYe6xzobmBkFKQwiOswfmw7/Mnq8IEWD/xeuewfq5iQoROiLnft6DSAorJxAUPi0HLDTxe/eVuxSRZL91TrNOarOjEC/sZx4X7a+ZRnqIVNSNJNEmkuOOOb+FNzm/+1rt4x8++lWQFLrQrgctS75Dk1jE9U6dx21d4eN9+bppNuPfeezFOc/c9d7P3oYfZ9fCDdHKHVxGbTzufDRu3URvbSFnHjNUq7Ht4N1OTh5icPECndRCpBaWJjWQzh9gwsZnmzAGy1LH5lLPZuOU0kMFCJ4o0J23fAVLSbHWo1WrMzB4iJuPNz93I9fs1f/lX72emPsvI6Ca2nXw2qBIHDh2mVhvD2oxKpUKWtcnSFgAjI+Ns2bqDsbENSBR79z7C85//LJ51yemc4Xdx0tbNbH7Gt+NMTpIcXUpmnWwf43C244WQ5LklTspi/yOTXj18A61Oh3YnpdXusD/ZzuzsLK1Wi6nDM8w06swcnuLknWcwdfAwkzPTKKW4/oabufXWO9m49VRM7lBxVOR21SLD7f6a1kAWWgtSm6KRPLLvfjZvOwXvLY2pg2zYtg2beZAChcQShuFWQCwVaIVygsxZMJa8aCcOTRoarySm3YFIEYnQhCH+//beO16267rv++5yzply2+sVeHgPlcAjSIJgE0GKoiTSKlGXHJpyFNsfK3FJPo5juSQfl0iK4li2JFu25UTSJ7ZkSZZtUba6KJlNZgcBiCDRH4DX++1Tzjm75I+1z8zc++59AAmQKJqFz+C+O3fKmZkza6+91q/4MErekJJVttE/TA5QTvU6jCnO0nLQo9cjr/GFi8hsxvdODgRjCJsGdRujqWYLIzuDfr+fBndtqkGfPLNkOnLm9BP0eyv89//d+/jHf+W76R6/jzz/8nUOmgjVICprqKvI4vIKKw//Ec+cOct/fbZPvwx86CMf4+TJp1ld6wk93BR0u10O33Qbs7ML2Kxg9/6DLC4tYbst+r0SFyMqGvK8RYam2yoocoNVsL6+xKMnvkA5HLB+9RzaObIsI3jNjt2HMcUcc/O7CMrQnV1gx45dKGNwtQcCK4sXeeThT9O/cgqrAweP3IwLYLKCclhReU1nZk4gdpml3++T5znz83MsLCzQKmaIzrGyvMrS0iquVqysXmF18QkIJUWuufeeN/HffPO3ciS7xJvuvpMDb/lTdDotYnCEELDZ82PjTZPtn4AI1SAqrUVhXqlkySOCyipBXwKRz/z6L/DO7//bzCzsAiQp1bUbbbW1HicmpRSd2V2Cp23wsCoSfM3q8gUOHD7Km9/yRp498RSr6yucfvYEVTWkTtoMPslJKmOTIpW0FwSfK5Ava8WrTWtNu7uL3tpV5nfsEziY1tcktRAj2prR8YnfVbpN0KLnoMxGNARjbK1Uk8+hnxBCev5UNU9qzMaI2WYXcL0Yw9VkuOl9WmRihOgp8gyloBqWnD/9OEVu+NPf+53879//jdzw9m9C6Rc2Jfe+F8+dW+T+z/0xn7n/QUmq/+UjPPXkYwwrhzEZ+w4eY9eevew5dBitLHlnhna7BVFMMDOtCMowGFYjQMzaYI12u41SkFmh4SwvLrGydJX+8hJK1ezZtZP9+/eysKPDk088zrkzZzjz9Als3kpYccWBG+5g74Ej7Ni7H21ynJfEldnI6Wcf5+qFk/RXzrFjl8gv+gA7d+xgMCipXcC02vQHA0zRZueuvbRnOhht6a0PWbxyFedqdiwssHNhDyYvKIqCuZkMqz1XLp9j+cpVlq8ucvLZRxgO1pmZafHur/s6Dh/ey7tu3slbXn+c/W/9Jog11m6/4E2T7TRG8ce//Svx9d/+g8zvPCB+VdZS1/Uo2UoC2x5HCgFrFEZFsszy1FNPYDRU1ZDoHfrZ+1lZW6c3GLC4vMpZs4eVtXVWVlZYWV6j3+9z09HbWVld4fKly1y6dGkkgj0cDKmqiiuXL+C9p6oqnBuzrOTZAZWlCjVhcK30ZjszuwFot2cSPlkL9IsMH5rWQiCGTSIj2yTPEINoPmi1kQixyQB2cwXbJNRrH6+h8SrarTbeV+RGEfE8+egDaCL3vf2dfPM3vpP3ve+7OXhgD+Y6X+wvJT71qU/E7/ju7+fC+UWymXn2HbmDG4/cyK4de2klJ1yPonQV0cuORKckG2PAoMmMwVFjs1zw0koGq8tXr3Dx8kmuXj5Pt2W44/abee1r76QF3LNH8fo7b2PXG96DNVrQFk9+gitLyzx18gyfX8p56qkTBN3iwYceYe/hY7Tnd1PkHdZWl/jUxz/E4unH0MZTtGSoSDQURYFKi1be7rBjzw0cuekWugu7WR1WrPUdy2vrBDQH9u5j7+5dWBS1LwlI28u5AF5IFKGuaBcF3le4sqI/6HH50hmefux+VleuQl1x5/HX801/6t3csG+Ob3ndTdz69dfimqfJdhqjePajvxFvf+/76czvZVh6rM0JwW2Y2m814BqrVkV8XdEucsphn7Mf/RWK17yTGCrB+hLQ2o4qU4lrk9nkwysF3osTbF3XlMMae+ZB1np91no9Vtf7XM72sby8zFqvx/LqOmvrfdbX1ynLkqM338bi1WWW19apa89nPvMAw7LG+SjOGMpQVTUxBLLcjKpJQAaJgCA0xm0S5xzri+eT8pbAxWbm98ktG+jYhBW63oDgCBsqWbnOE5zsCrz3LC9eoK6GhOC49957+Yav+xr+/LvuZL9sX1/U72yMVfzrf/Pv8c//5b/h/T/wP3FhtUeIila7Q7vVRitLXTsCGqKmamB3PqDwZFbTsoZ6OGR1fZWLF0+z3ltH+ci+fbt521vu/LNeeAAAVGFJREFUZa4L33bXPIff+e3MdIv0joqI0bA/xJUVioDzkaI7Q9CaomWwzz7I6soqZy5c4uf/6CIf/MjH2X/4ZrIiZ21xkXe99U5e99rb8M9+gtW5m9i9ezeH6vN0221ijJRVxeLsMZ588gS/8/sf4bd/5/dQeYcbbr+X/TfcyML8LvK8TVkOiZWnKHKCdbTyDiEaoldUVU1eaOrhkBhriqxNVQ1oFRp8CbFipsi5dOkSJ595gie++GlUGPDj/+jH+Ov/6w9t+KymyXYaG2J2ZkcMpo3KZimdaOQW1uCdG4GpVGoZoAIqahEGUwq0IgZHkVlWlq7w9B/8Invu/XpMdMRQY6xKkK0xUkKpOHESbhwWbfzZDLISw6qRhGRi8BQ1AZVaJHF0/xDABUWnO8uP//hP8zf/t7/L7PxOQlQoZUZyhQCm0VpQE8dIek5gdn43y1dPc/yu4xw9eiMnn32as2dO0u8P8SHgXMDFQPDy/FGRMLxh1CYBKZi1FpU1m2kOHjzG7p1zzM9Ybr31GO+47z7e/OZ7OXBwDzoGVPbiJtkmfCjjT/8/v8zf/ts/wve8/69y8uwZ+mXJ+mpfqlYNcwu7mJlfoD0zjzGaUJcY5eivXGHx4hmGgz7GGO695/Xs3dniG26b5fhtNzN/z3uwFmoX0QypXUVwXt5RlRODwO86nZwQYGlljYcefpQHHnqY0+eX+S8f/ghPPfYo7blDHDt2CzcduxnvhfJ96uQTWOX4lvd8DX/1G2+lfffXYhWUayVZZjCFIiCylALd1iw9/DH+6/0P8dnLM/zKf/iPnDn7LDcefS1Hb76TubnDmNzSW78k5xltvNITi7CgdaLz+NrhygFVXbK6ukSv1xNJS2ButkUYrnHm6Qd58tEHOHDw8Ohzm5IaprEhjJWqZt/Ru1kdRFYWL9NfvYCqA8Yq5uYP0OtdhuiIQRGJghU1Ag2LKmNmxx4Wr1zk8tUl9mtQ3hODI7oJOmt6PhWl4lUTiVZt8bPB3UY/cd+thky6wcXK/RSy3bXRgC9YXVmEWKMJhAg+JUGT7GOi90lMnVGyVMqgkeS+dvUMg7UVvu4db+SHf/jvk2dGXbp0KYJGnXyQYVnifKCuHWVVUVYVV2aPUJeO2jtxf00wuHa74LC/yJ6dC3Tv+lp2LsyhdQBXofKvEhkhajQWn3Ry9+6VaX90oPGs9tbpDwdcOH+efnkapRULnTb91Yscv+NG7vvmt/Ntd+3i8H3fzcJ8TqgiCie7kP4qPiuIeFysCdHTarWJ0RB9zvCJD/PAFx/nd794hdMXLnP/A3+MD4Z2d5Z9+2/g+Ou/hje+7b2UNQyHNVXSbHax5vANR7l04Sw//a/+DT/6f57hf/xLf5X3vvutvPfdbwcitauI2hNDRWE0wUUW7ngz3/G6r+c7M81f+yvv55Of/gy/+Vsf5I+/8DRfeOAhdu09xE1H9wtcMDryVocri1eIxlPV6ywvXqEalri6Jjo/2qG02m1a3Xm6nVl0rhhERR0Mzm/8CKfJdhobotXu4pQmKkN3thDfpYN78Wt9aldy+cJpMGC1wWjNzNzeUdW23ruCQbO+cpUYI09VXd5gLTHWKGMwSthTADqVjWPyLEAY9xBiHCfaiZisaJu0O6qAE3IrhIDS4msRGxEeZUApzl+8INRlbWWoF5U4HpAGbFogZHJ4Ch8DMXh8Q77QAnGLMUAU7Ym9e/dumxi9G8aoEgMtRqzJidGlYw6oENFfrcS6RcQY+cLDD4mwfIDV9b7oWYRIZi3WFuzaNcuO3XuxOqfX73Ph7AnuecNd/NLf+hbW976WzAhqYn1lgPIVRZ5hjUWpjBgN1hb0yyHrn/8Qv/u5P+a/PLHCiaev8vgTJ1DGsvfgAQ7feBNvfdd3iSyjC5RlyeV1R1xbRZk8ySzm2E4LfE0ZAwv7DvG1R2+msPDxzz3Cz/38z/J1b387f/Evvp93vPudaAVW5fTKPt2shc7Al+vEqNk1a/jW99zHt3/zuymHkY/80Wf45Oce4Z//7L+m3Vmg093L6vqAGCKtjsWHIUWRMTc3B0CWFRSFIEbyLCcGS1EUDKo+lVkS1qHa2G6bJttpjCL6Kh695ThL616IEdZgswJrQGlhhc0t7GFQ9emtr7K6eJarVy+gtaY7v3fUt2wZWL5yiYsXLwJJDyFG0KAY7c0lGjJDDKAiavTnccthHNsJuEibQQFRRXmcqFJPVKFCBKOJKBYXFzEmUZZDI88Ixmi0TrRkgjy/Sslda5SSQzZaEVxFZjV5/txb+y/HtfarHZPQPmNylLHgY0KjxDSMjERKtAoszM6wc36G8vAb0GWfQa+HVorCWpRVECVZ5q0FPvnph/jlX/0AJ06d4TOf/gQLew4xu7CHGw/dzju/4W6qULE27LNeKlYur6KV6DQrU5C3MkF3WAPO432QNpa2ZIVB+5wrV5dotzMO3XgLx47dwtLF0/zp7//zfOefeR9//Rvv4p7XHac8dCvel5gYMa0Moqfs9RI6xtN/5knuueu1fP273saVK2f4mZ/9t9z9phvYvWc3tY9U1YCipfG+xtBYwWcjPLQPUJfCLmwwiMYYsizb8D5Pk+00xqEUc3NzXFy+JMIyMeKcaOVmaDJbEDXkVlMULeYXduGcEBnKsqSsS4oMlpcuErXi/MVLo6pT6wbKJBXdlk8/KgQm1LEmp2Xb2dqoCCMJxMRSC6lnGsQ3Qinpmy4uLqEzK7QOnYTNQ5DKVYHRFqIXfYnUn9baYI3BaDh48CArVy/QauV4N4jGvnRV6YsVWdZo6Nb4ENCIkE4da7FO0iLerYzB10OyzLB7YR4F1FWfdiGfk1K1+LYpTWdmgR/6W/+Af/Ezv8DhY6/n0E1Heed7/wzRQxWhcpYzF5ZQFmy3IOu2UQRaapySvA84V+OHfWkJaQ0KQlUTakOrkzMz0wVgWFY4B1l3B+98z/fxuYdO8M5f+wDf9z3fxg//7f+ZvQstBoNVyvV1Vp5+lvYNB2jlGTpGigP70PUivRXDnt3zKB1ZmJ9laWkVkxVYqwnBjzDnTUSviF6hjcVkCpMZqqocQfc2k1ymyXYa41Cwe/duvvDE2ZEoi7VglMIEcLVLyCZD1EHsTwpLux2lnxYqghPDvv7aMhcuXECLURpaQfQVGwQLVUONDajR9ZMJVRLl+PbjQdmG66L81CRGltIyvFORqCIKwe4657h05QpGWxlaNfRdLdWvQoR2tM6Ynd+DaVnyrIW1lnbWxmpo20CWteh0Zng1JFqlZEDXIDCUiaMkkZlsxNCr6xpChY2Ksj/AWoXV0MozYhiCD2RFRogabE7E0Ors4e1f+50cuuk1nDx/hsdPnCOEQKvdYXZ2gU6ng8o1WitcrFE6oyxLVIyikaE0SkOmG2wzqOCJOfT7a6yulHgnUqO9tQFlWTKs1uh0WrS787zhLV/Pv/65f81rjh7iL//576N/4gStGw6x+7aj5NbifY1Wkdk8l9ZSoTHKYxRUQ2GYKTwBSZ5KxZFqXYadSLyGEDzOuW31kGGabKexKfbs2UMINVlmcTEQA9S1qIGpANqIMIqPHuVBI1jTLMsxwVC0C+oiZ/lSi1ZbtBq896Ad3jmsNtLzbNoFG9paW1Sum4dg2+jpTt5eGgZqlNcbuFpVOZaXV4WhpDREaM3swdiMVp5jM+m7NR5U8twyOHMOfF2SmYy69mhlCdUgvpT91hclVMBaKzsIsRTGhwHRQ/CK4AMmt+S5YJZD6cjztuCtoyA1irwAH6idI2pDvz+g6HY5f3kZ3Zpl3cHM/F7u3HeQtfVlqn6f9V6flZWrBBw6U8zOLLCwsECnaKOUTjjeAL5iWPZZXe8xKHvUZc1wMKDyTsgvWtTQWkWHHXNdjJnDazA2QyvDTHeBHXM7MBhaR25Ek7Q2oiazbTKrca7Cx5qsaBYfQ12XWCuuId47fDJdbdoIIUaCcwQCWifDU6sI3mF147AxrWynsW1E9uzZDUqhfMR5kUW0NqPQBhdqEVrRQZhowqXFAbGuCTpiXOPSYDh79qxs0b3gMXVuxq6/wCi5pjbA84rNJIFNv4cw4XwQI9K5CIToKevA6uoqre5O9hy8FdOaGYmb60gC6YtVTojCT5DDEg+3zHQIoQJl01T9lZ1nQd76Bu5mEEKKCPzKBkFciaWVRPAQIzrTuFreW6UUg/5w5MARVMDmlixXBKvoVSV5VVF0O6yuL1O0WnTynB07d6Kix/uKtf46a2t9Lp47R6fVJvrIcLhOb3WNcthHEUbY7DzLKArLQnuBoKDIclzwZCZnWA4ByJRhOKyZaxWUZU2W5dI/rS3BO7Q2OOfJIlR1EDhZuwVa2JQxRqw2DEtHTB5/LjgpPIJL7iFVEkFq2i+I80k1kPeyWbAnYppspzGOGEXooyrxdYm2LYyKDP0QG4Qy2oh9j+4SwoTet8KYjOFgwNzOA5w5c4Z+v09hrUzgQxihDjYNasePt42mwXahBKM1+t1oGdDENEhpLNuzTob7wsfp94ccPHqQaEQPdjgsiUaNtBU0OT69Lk/EmgLnRBbQ1RWFySFCZ6aLZ5sX8QoKlXDL0p934vCbqjeLxms9JmgoCyriSk0M0oevUWibE7UaaQNrDWXl0TriQ4XNFGtry6KOFi2NFCfBoxXMt+dZ6O4iKlhfX+Wppx6n0+nQnu0yv2sHyjupvlNEvOR9LZogXosdks6NCKrFSJ7lyclZk2etpJ7m0AllopUlJJlNhaYKUOgM5wIKTV2JfOeIwq2hqisMORhDphQ+VBibJWKLMAljksRUSrGwsLDh5J0m22lsiB0758X40RgaV2/DWKHKRINXXib+QU58HcQgQgeovB/JK547d47e+oBiIRc4ljzKxifcLut+uRFTZTYaxslWN0bFWm8gi0NQI6JBUBoVJaFU3qNVIEYDSl51s5D4hEZopvZ5nm/9/K+02OSBJi3vCCRqdtSAvB9Ka3xd4zXUUUB8McpgMcaJgaTySe5SHCYalwlFxCCJVqfev44QMKiYEfHMLswxMzdLK0/tHKWoQ6Sxd8+Sa3T6MPBaC+QviRrZdJZF3ajKRbRhrOsRAxDFay9hqKMSnRCUGmlzTIZKlb4hR4eG9SdMw0DCaodE+dnCRbqJL101Yxqv3oiR/Xv3oWLERE+IHu9rlIKA39AfVVvs+iPypbBZgTE5vV6P4ZOfvfaGCZ61XaKVUVW6jJhcestLVJLom8voKSbkElWSW1xaWYUokDZtDCGZW2pt8OnxxI3CEZXHRQeIbUoMNV5VeEpQnk6nTf4CJfdeLmGMgShaxUZZFAXEXDR2MTR0ZUcqZwl47+Rz0ZGgxh52Bo0JGhuN+OH5IIsxbuT2AWlNDBCwgCImbHfwHufHPnABoTVrk6NNjk+mpFEZ0Nk1Gx9nwOsknK+jDLd0U3E3VlBB+vpR/t344DW9/dbMbojNYmNSu0jkORs50RhqeS0+QpAKPsQaCMQtXJRhWtlOYyJiCBxgCZT0WY3OCD4NFEJkVOo2oZJTQhyTB5poFQWDwYDV9R6HlEoVRbhuJRuVbE/jVrfZpmK4RhBn4u8h4WRJX6RzZqfAu0yOUnpLy3StVBKfCeLCrqJoF0ShIgsGKdJuF9u+jldSBOIo2QpRw6C0VHuTSBBF8nXTddLU9aPujdSsPr01GoMkKIsSOw4QNAuk5NWIriMoCDXGongvy16M0kvVWqXPqbrGLHRzS6uJqJO7XkqeTe9U0AyJFKMn0S/j19rsXIKSHRFJyyIEKTaiinLrJuluWuSbc2qrZDutbKcxCp111MLsLJk2eF+lakC+ZJPCKgAhbZlivDaBeo94ZlUVy6tro+snE2PcfJl47MnCd1wAhw0XFQMq6d1OXiD1kSd0FYR2q1leXkUq2bTVHHmZ2ZFcozFGRFIQmJEKifqrI0aLmDkhsmP9zAt6r18uEWOU4VGMhBBxAbwLou6lBOvcOBiPk1akrssNa6dIZShAi8uGAqz4sKksR2cFNsvSLn6sHxxUwOOpVInXHk3EkITg8ajoIdSy0KWfzSW4Wk4271FRWInRS9sjxJho136M8U4hLjfpzJvYommlRonzekLwTbtEdkFhLOOZIsTIzt37rrnfNNlOY0PMdNu0223xvFLjpNSs2F6P5QAba0YXJ09YEb/O8xxi5DxzW2sYbBOTIjNbXUaxpcTjxsfZ/HN5eVmqXKR9IIlX9HgbTd7oPMpHoo9jN1+EGKSUxtU1KEW3037er+nlHs3wSapAUNZIKZoihDTcDDWa5G+XKlBIxX5QicMHQQfQSkS+kS23J+IaSyWarbk8ZzMDiMETvQcHekJXQGkwRiHrsSy2sZHFDJJkTUi9ZcxIs6DRBDbGpEWSVDVPnjuTdO6N6AGprv2Eu8fErmnUo2Z0mxgjoXHYyK7t6U/bCNPYEOrwa2m321RVRXO6eO+xSqcqdnuAQEyJ2GhBJaAtly9fRk1sEyVEbzY9Y3Pv9GtTnqoNv157oE1PdvMNmm2iTkgFhUo25cvLyyKyMqlRq0S1rHFQUF4Rok9bYy3WPzEABu0rnHegNTOdzrbv4SstbJ6NWi1K6YTkgKijiPqQNtpx4tNqdgWpolUiACHtB6WJGnTmCcrhVcT7SnY82kzgnw0RJ1aXviZqjVIWpTOizoiJweZFyoYYJsTZjRGVuWjSw2WoqNBRBp6yMMg5YEwGSSJydCENAZNcUUyLr/eewdpl0vRXxNyVWBIF70XoPigMcp54QEUliZk62RxJsVGXVcyKsebwNNlOY0Noa8laGd5VxOiEETQRIbgJ8ZiNf5Pzs0aZOMIcLK2sEtEEKXbGt2VTmkxf1ueMSZ8wNfEoEXmCBo2gVOqpqREsaXW9BynxNsLXGGmJhBixPqCb4ZtR6CDuFkrp0aHVdYnSUOTZFgf3yguFkQSYDDKdK8FYoldkzYs2SnQFtMH7gFIG5/3I8UNHcWHWWksCMh6DSx9DGAmsi+6EIAekr+slUYX0fvuNJBWlNDHZuRuj8fgJ9+RAFkxCJRjJpZt2O9oIysAaNVJtQzVQt9GtxGoekef0SRrTGIPLEFGiKFKNIcRR+8wH0TuePKdD1OBFnMhmVjQmJo/nxfrQpvHqCJtput02K8tnicGhTcDVaSrvI8YFuYSNp05MvauIVDERj85yzl26TFQWdCYYy6ik8ogiq6iSyaPAd1LZPFE6R7XpQtx0nZZ+r9IJvaAJUrSMwhiDd5EDB4/IcAyDT9NqpcDVVcIQj3t43gt+09U+kavkAVeWTjMzkxNuvPsr/El8tUIzPzMPRLQvyVDoCEU7o/Y1dfDEqJPgik+uDRplc6IFjBAZBKEbpaXkHbmJKF8m9bAM7QOZ0kmRTeNiSUzVavCQkY+1KnTAhwqQXqxBgwcz8Z+Ir0V08AlOVhGVByPICJUsnZRSFEVBWZYYJRgXYyd6tmkXE5wXwSIvuy4P+BCpvMPmBcSGpCAWQF4HtBF2oTKaVlFgCKiAIDDUtT5z02Q7jQ2xe88+VRTFuF9bh+SqYDZM78PkUECF1C0b93c9CmU0qytr+ADeie7tZIwK2ZHmwZd/Oo7zc6N7G0fXNQOyy5evorXd0JtrtsMGmXxHDdGEDRNm3bQldMS5SvQiXpjt18smgvPM9Z8FP2Sm28Ik8Z1GdCUzBVYZrDIUNhcrImWpkhFY5UoaLGsctSIMCsXczIwIFJUVhmRtrzVeSWMgpKpXNQMt72WgpiMxSXE2g0uBW43POTsxUI14lAqjAVc0AsXy3kPwzK2eElv79LoaO6VJBxKtQWXi2tGZ2y09WIRMUTuHj1VKyDUxOqzSGKOx1go0MnpCcHTbhnaRM9NtXdPgmibbaVwT3W4XosyFxY1Wi07C6Gxp1LKu3far1NuNMWJtTtGaBfRGJMJXME+JStf4tJ7897PPPivb2Ynbh01bzxAcdXSpgg4bPMi8EkGWdrvLnj37XhXZNitydffttzIz0+I///ovMRiuiT1PVWKtJrMaowPeldR+KEkJj9XC3lWIRKYrh5JMoiUGja+hlc+iVY7CErwnuGuTJjESVU0IlbgqABFDxAjcTsm/UYYYxyafLiZHDG1waFzCSFfVAI0n04YsS4I61uJdpKy9wNqC9GmNGRMYnHOEsuLWW15Dt2iT7iptEBXoFG0Ka0e05CZxe+/AB3w1JIaS4IY8+JkPcWj/DhGCn4hpz3Ya18Tx197DQ194JuFrZas+3uonIQ5tIPp0XZN+pVJUSQXJGMNTTz1JYxYZkO2VwgMNwJzUr30RX0Dq1zZdiYZ+eur06aTdOtZMaLzQpCLXuCRiE1JfMaTWSIiB4MUPrd1+9SARAG6870/x27/zn/jJn/7/+KNPf4rZhf2odsb87E467Tazs7MopchNhslzfFULzTnB7azSaKuJUVoOSluMtbTaHQaDAVpr8rxFNVgT+Moo60iLRtw+PD71TjdrTsQYBOfd/D6RrDdjpTNtkjpXBbQAaLcKlNFoDMF5olYjDQSxIrdIdT7WRnDOye6IxjJJ430lpAvnhGDh5eVEVzIc9vB1n+ULT/M93/u9/MgP/32YIGfANNlOY4vYu3cPzjmsMdSpyogxoHWGj0EGRsi0ejP9NgaZ7zaT28cefRTvI9ZmBF+jN3QS9Ite5oq7Q4KmhTAaodd1zbPPPI2ZGFpM2qELYD4l6C0fV5Ky955Wq/WiHvNLHVneUmU5iP/fzJB7vv/HKArDsA6cO38aX9XMtrtkhSVvd5if30mmA2Eo8/t2t4sbrKGNpipritYMK70erc4Mj33hIaqqoq5rVBIgEpprwEiaEoeMEDCIZX3wYSQINF7CAS0DKq1M0jlutv/j80crlaQ8a4J3qFDLIpFl1HWNjg7vHa2slcRkTBqAJefoCay1wBcLah+oXc16vw/eofH0ygEoy3A4HMMRg2Plykm+69u/nX/7b34auwXecZpsp3FNXLl4doQXtFrhUCI8YgzRCXQnTLB3JntRSiuMMhAN1lrW1lYYDAbsmCtwrhl+yUz6KxHyxWE0cW62fP1+n36/z+zuY4kptTHp4hOM5xqYWsrXWpwfvPevusoWoCjaaml5PWrl6c62uOnAEcqyolzvMyyHLK8ssXTpCpcvXaJd5DBY4qf+yT/l625dYOfCPIde90Y68wtUgyHzc7OiQ5sbCmsorGattyY9WQXG6xEbLPpARDFykN+UokaLIGwgo6gNt3GAQSknbgrRkKW+vFIKm+zsrcmlskWYcxrBGIvlfYuqdtz/2fsBWVRLN2R1fV36zFWFr0oKq6hcJU7SCU+eZZpO1mH1cmDf/p3b9manyXYa18TOhYUEd5FhiMIzEtBPgyGNIqbtlYpxBAMTiI2oLc3vOMCpqxepn/wM6o1fm5xxZZs+ove+yDlX+O1hggQhUB/31GcZDofsmFSPSiyg7eWeE0NZCaNJE8E7uq8Squ7maBWGLBOXi10LC1Q+wIIsqmVZUlUVZy9eYGXxKlcvnebSpSWePTzHA6ceJn/kCfbvP8ChGw5x+KabmF/YS6tlqes+xgaKLKMMUUgxIchi7hUmjt99T0BbYfA1zEEto1ahyjb+dUqNeu1KTe6uRArTqIgzAV8JGiGzFmMyFIGi3cI5R//Us1R1zfLqOosrqwxbXR558hS/9Tv/ic7u2wirq1QeeoMBnVaBQRZcr6HdblO0ZlA2o7AapQKFNjxZVSxeOo/atNtrYppsp3FNdGfaApPxNdpkeCWsnBDrkTDJdqF8JJokwacUsa5ZXe+xN0aiNiSGvChxbXNSvtAYbQtTlRujoj8cUleVsImU3TLJW6Vx0UndHYX/TgSLYvI7/apR/NoUMUaKIqN2JSBDowbGZIwhaxUcPXoUc/QIZxY6DMoh+/YdoB6uEZaXOXv2LKfPniR86pMcOXoLmkj0FUtXr9C2hbDAFIh0oZPFNyrR09UK5aEZX2qlRfsgIrOBDR9YcxsYJ9ogdO0YRVNBCW44LzKG+++kfPRzXFlaZjEqer01Vs6LZXlZVnR272TW5OIIPKzZNzvL6qBmdnaeuYUFVITcKFqZeNeJEFommOMQhF9hNdE5uu32tuzGabKdxjVxYN9eovfkRUYVIjhPVmSUpUcbYegElYYHARoxGgCURutACFB0ZkBbzl26zG15QSzLNHBDBh5f4Xl+4zuWG8P5S1cARavoCPRHW6QB4okhYFOfThmLjgGtjHD/QxQh7eDTbR07F+aJbhDVq8AWZzJym1EUBcuDIR5FiIqqcmR5TghQVQ5bCKFhx459oCz3veOdLN95C0uPPczK2joXfWB5dYUzZ06R55bLF56hYoZO1mJubp72TJdWp02R56gY0N4QNNTBo7RACjUCsSIIdttYi9UGH1xikAkWVqraOBp01T7SW1snb1nW13sEP8B7z8c+9jEGJ79INi/OIVkmg7Aiz9l/7Ca63S5zCzspBj10Ztm1Zx9zXmGyljAprcJVJVEL0qWuBa1Se49VCj2RXGe6c9eKI6WYJttpXBN79u4CFQjO46OiaLXp9/obBJzHLDJpCego6kdeycTepn4cwOkwLxCfIKQDouLazuiLGXokQCMHqTirdgIQjE692eePepw8Vu89e/bsSVKDr76w1lJVA5xLbrFRFL5CEBhW7QRr7J3n6LHXYooWC7t2s+u+bwTvwEJVDrn8+Qf54pNP8xOIApyvPYtXr1JevEjWssy22sx0u8zNLJAVOdoojNG0tCKzklCzxNKT9sG4gq3rGuccde1wrk7HmvQL8PSHiqGraaVeb3ftLKbbYdfBg7TbBe2ypHPTEeZnZugeOUZWFJgs53TVw9gcTD5yGPHeU2HAxVG2dInkErwi5poQakIU9mKr1UKprdPqNNlO45rY65aJaFzwGFvgXE3RsmhlwSHCIWyhuIhBa1GNMrnB1YA2nDpzVv7ebO2bO0xQdNXztcV5jlCIWXqIIZEohLp74cKFaxLk5mfUWuHjxNQc+fKqoISLn6Lb7aJ08aqqakG0CtqdAndhTbRbg/RRiSaNkxD1L59j88jS6hreR4bDIbnJCcERBjV5q2Dv3W+hXeQcOXYX+2+4idXFFfq9PtqXOO9ZWVlkeekqeX6BoiWuDJ3uDJVpdGMDIcGuyrJpa5QM+4MNurggLYPGhmZQeaw1tNs5Mzkc3f8m3vr64/gQmDlyM0WRkWUZw0raWVVVEUIgOsdgWBKjGgmVY9RGGFpUOBoVOVAJgx0wgjmPik5nZtv3d5pspwFArHsRo4kOLn7uo0SlyUxOv3boXAZCde3IEl2yEWVqemlhC6isUhq05uzZs4J9fZ7yBy9GTKIRAK5eXUyDrm2wXZtChjCN2pO0G7RSEAKz8wtU1TDmeetVlXCVUsy2u9TurECjlAbqsVwlhuCdiMwYy+rqOkH0WvAxYrTF5qKfUPuAP3IvzkVa7S7tfS2MMSz3enhfUQ7WqYZ9hoOKftVn9fIadsmSG0uoHShpDQjmtcZaTVmWFDYDYwTbOwH7UkqjM8Ou2RlMIT31WK2xe/cOdrzuXbjeVaLrUZaltB1cQI92ajoZmzqcD0nBS11zPscYhY5OwGKEsusVYzJhEELQNjFNtn/C4twnfjc+9OgTfPbMMqfOnObKpcssr67wnm/+Lnbv3s3x48e5Y0FjszZXV3vM7tiLCx6VAOgoITM0Z2LUIzmBtN1L9im+Qqce14ULF7Y+mK9E5k1f0JisXUj2N0tLSyM5RTwjy3OdIEINbXfEgCMmHd9GSNIkzzHN3MJOjC2oKhe9r0W714nif6v1yk3AcvwZg5VLWLToBHgR7LF5jvOeLM8k+XrPsHQ477E2T4xrcaptnA1EByEJ+RiDC5J4bT6LDrPSI8cwLEtWVlfoDdYoe0OGdTk6Jq1lV5HnGSpVsGJxYzBJY1drnQThhaxANBgL3hpmZ5PDs6vQQXQ4vK9xzpM3yIhEbCh3H9sg4ykmoA7vDcEJRjwoqWJDbBYDjY+e6BzESKfTmQ7I/qRGjFU8+/E/4F/+zsf59x/4z9z8nu9nWNaiGxoAkyxiGmO7X/mPgIViHpuJ46gCqkHNTLdLPaxGeqEhqXVHDWGUcNkgwGGM4dKlS2MFfGQs9dXMSDHC5atXx+LX0WzgUoQtWhhN8g3BjXVZvSwyTz9zip/8p/+Cz3/+8yxeuUJndidLS4uEEHndPW+JO3YucOTwDbzmjtu4776v4b777lOvCNtzpei020Qf0KiEX01EFeF7MBwkB9toGAwGOBewRhEqJ+QEJfoSOhoCkSzPcdGDl22+QAaNDFe1wuqcuVaH7vwC3lesry5z/uwZXD12do4xkBeGjo9Ya0cDsbFAfKLOkjC4HjAWV9d0up2RHkKmPdrI7qbB11qbulnKUNf16K2Q1+6TY0nCoaE2DL+0j2BkcCrnfKDbbY/O9c0xTbav0ohhEE985Pf4c3/uB/m3/+4/4J2mPTNP3t7Jjn17KdodrLVYk2OzjBBqFJFuHnBRc3U9oG2LcugwxlAUBYPhAJsorCFN6ZtoRMA0mhAcRuuRyv/ly5dlqq2vMxbbpGP7ZYdSSb5x3N4wwMWLF1MVND7ltbYQnCweTcJVnjBxlLrpy0WRibTdGX7qJ/+pTEmMQSuLzXNaRYeyLLGZpv/w4xA/gdaQGcWNNxyLP/S3/ncufeaDcc+b3oVS+csz6arA7GxH1N4m8MeuceTAUxQizJJpS1n2E9Mw+ZglYZnoHC5qTJYTEhFEeWh12qwNetigIYrIfOPcEJXCZpbduwqWlpbwqYrWCnwatDZzKj+y5GneRj1qDSllMLkcuXOR2dlZsizDZxbjHaT7+8BIKlEl+cW69iMXhqaV0FSpskszAqJJ7QvVGEqGpPaJYqbbTYaZ18Y02b5K40d+9P/mH/+Tn2Z1rceOPYe46ebj9PsVRXuGOoJRuYDIo8FriLHAWM/6sI82hpnZOYLK8EG2ZjY3qIR7bBSxYpCts6hoNSu/nKiFtcRa+oCrq6vUdUlWTCg1qbFsIfDitRRSn1X6aynpaoWx7USqUFgNFTL8iumpGz6cUZbYYIGT91rUSloPyrDv4K0ULUW3PYuKhlbeRRlFvz+g1W4Tk41OVVWsry2zvnyRK0sr/MRP/Qy/+Mu/yg/+xb/AlcsX466d8yjz8ms5nDt1cvRvpZX056tqVOV67wl1gMJQu8YtoakwxVonikgahckoTEarKOg7IUUYnRO9yBeaZCcfg8Kl3mxUFbWryZJDs/dB9CmCMLaMajzJUoLftEeKqlk3pWXQbrUhpKq7eV1KkZlUeRvRsY1KMxiOtQyMVmil8SqkVlQEvAwKvWg54JMkp0IwwSqwMDi1LdJlmmxfRRH9MF66/6N829/4Uf7e//F/0Z7dxfF734pSOWXMydozeC0W3TLtNaiocUG2jc5ZTDErdjdJc5YYsYbUX1P4iaSom4pidFVEZ2CCSdsvSytrsb66RK/Xo1NMDg/0hoGZaqT0Xmj6SYgD1bgrmIyqdDz6yMPYrCBUJSHm4icW4riiTcI4IcSRcE2TgZMYFSYrWNh9Eyq5ySqdUQZ5CN0uqJqHwUPRYiafpbPjELuGPc6feYKVwSo/+n/+E37hl/49v/JLv0BdDWP2shqyyYDHuwhW4YIId9vMggmEylFkBVUoMSZnfb3CBeljK+3RIRKVkgXcB/LcYg0M+0OyvJAtfkw6r4mN1by5GiGRRO/RSifYYBpmBvENa/RuxZ9yo/dX42FntGjMZkZkIDvtPJEpND4osVZPQ1KNEkdclaG1Zm1tHaUMPoBFU5UVNs8IwVOTXCZCFHnN6DAqyGLhS5GaVLAwOzMSEN8c02T7KokYqvjF3/913vM//h3OXbzMzn03svfgzah8huA0SuVi6Je2ZCNGjm7YXAatVLLvZuNtUohwy9aOpk34pveLGSne90pH/9HPEN/x7lQhiqeXPMnEhO3FiMa6J02OY4DBsKQ/KNGmsbLxxGCuxa6hNwzKrnltGGIU3QcQ76v0h5F6WPPamx6LVQrbydh/5E6GZZ/FC89w6uxlvuG938bP/T8/TfRVVObl01YQnKjU/FGD8Rk1tdBVTYBkCRM1lMNyhG+F9J6n7b1GmGHtCS8ur1KLcysC4sTQdfLxNv4eRp/LNZ/PJt2X5vzKsk2+YkGBlvNCNSI0eIIXGFicUErSKmICBKNQfgJjHiJRjxXjtFZCV1eRdqvYdpc2Tbavkrj/0/fzLf/d/8LllVV27NrPkZvupKwirhaRD5NFvDaj81l0SH0qJZu+5AvfyjeqX03M7TrAlUunOHvpCkcSp11Um5oDebEpuw20S44iKKif/Cy9Xo+DNx2VFsjzeJnbJ91xJRxiHA0DR7J/JomnpPs7LSQOW7SZbxUj1bPe6hLv/7M/QKj/35cVG63T6RCi25BEgQ3axdL7NpRlSefcQ6hb30BjGd/cShADmk6ng2PrEBdkNbFQSYQYRlobo8HqFuemfEZJInPiQ1UTn8lTjz0iPfyJz6o5ATaLFQ2HQ9qzu9Nnvn1RIUk/l7ZJjOLPFwJaa2a7nSmD7NUcZz/+O/Frvu/PsLLa49itr0PnHdb7FUV3HqPbVAScEtnDzArjK244mZoEcj1Jlq1js42zMoZYRzDitGuMUHmfrQq+BhmEyNb9K5hbkk9ZjAI9W1pdoy5rMluw2UG1iUlxk+cbm21PNoY8j/fiTOtNwBJZ2LGXVqvNqccfphc9P/iX/go3HT38JT3vVyxipCiKNOnffhFUWqG1wrma2nlaiayikyfcaJuuod1qsVx5TMaE6E9z7qU+aBowibD41p+BVoowMZG93vE1UTtHUWwSDRot7uNEHZJK3HA4FHH5pCqmtBohVUSEftO5rsQ/TekwcrZQR9+AzjpbnhivTs7hn7D48//gpzh99hLd+V1k+RxFe4F2dxfEnGFf+kdGG7Jk8eFcLeZ1m05sPVFl6kQAaC5qg+jHOK6t/OKE9bNOYuOa8xeuiLEfQLz2tIuKhI19gRHFMVUYcFJtXF1akQQ/cl1o5PcmHB3iBvfubV7bZASxQtl8Se9pSBeUBaPxUeNQrKz3icpy9DVvYGZmJ4Nh4M/9hb/E5Svnv0p0j+tE8usKYWK7rsfsrCZiOne899S1k/c8xg1WQunh6HS7CXVwveR4/dZUOhAmF2ildLpsY3WPtLSKVjbq744q3olFtbEkV0rRHw5GsMZr3xo1+in4a50WGLm9qx1Zll1XpGiabF/h8fM/9//G3/+DD7Nrz0EOHH4NIRqIOTEYqkok67QxVHVF7cqk9br1x369ym5kXZ2qmuYCkyd+GlKkL2ZofMW04eLFSwlKs9Vzf2XUv0ChleWZugPKYLQd9VuV3roq3fxarjnSLRaprWLyCy0JyxIx5FmXQE6Ill2HbmZ21x6eOvEMP/qjP07t+i95wm21Whsq2xjittUmQFlVBLX1uaOUtCU2V6HXe//0Np/LlxLNZxuTVkETMQmWj3FizWtUYDTDQTVq81xvcdh8jDFGKlfSarXYsWPHti9gmmxf4fEjP/KPwBQs7DxEWQVa3QWislTOQWZQecbQCaQlz/MtkyU0W7imHru2anve4QNZno++YNYUoC07dh8QT6m4sbrY6Jz7IsRIWjFVOlpx9sJ5wd82lXqqtnXDbmpA69cMzL78MErJMDHG0cOGGBlUJcN+hYsZne4CczsPM7NzHz/9Mz/LqT/64Iv2/F9WJAZUjDFpIzT90jDaTouBgpw7IWr6w2GC1JmJBWb8PkqlHK/py24fRqzJtw216bIxJgkFMYRRpRkb6vUWrZ/muqaNwBbnu55I4Cq5BMcQRoVFIyo/HA63PY2nyfYVHD/xj/9JPHnqLAsLe4m2xdz8HlyULY3XsmuWL42j02lR19WoMttcXSitn9cXYvL+W1Uo3odkKyJiIcpIJr14cUzZ1RP/H8eLV9RNfuFCCCwuLkNUaJ0Bgiu+fr/1+TzH1sfrXD0iAMBEbzElolbRxrYKAcgHxfzOvUQsAcv/8Yu//ZJWtzGKv5qawLLGRPz3IaJJVN0kqemCp6omWVfXLlZfTe3fZmsPabuvNVmWlMMmVOBksOWS8eMYRVGW5ei8UFpf21KI5pqKd1xFB3bv27vBYPSa43vhL3EaL1X883/5M9i8w869N4EuGCZmVzCyhXPeEUONtYaqGqJNQiAov2krpHm+w7HtKuMmjIWyHCbeek6IGp3nnD59WrC6cfyl0AhwvDHz26rq+HKiqTZijGgtDDaIYE3qYjRjmrihPfJ8ZBev99oBrCG5DHhsjCiVePROtH+992Q2YzAY0Gp1AcPeA0dptTv8x1/7AJnderjy1QgV4kQbIaK1xifcK2xMps171UuGjsCGRNfE7OwsIUjPtklkzXs3SZMOE2SULLPXoCHGluPbf0YhBKHzpvOpqiparRZiRDkpKK82JObmuuFQxOX9REUPG5EYNsvSwq0TFFIoxMNhyezs7DTZvhrjiT/8QDx95jw2z4nGULTnwGRiOT5xaU7iEN211Vgc40Hh+n2qzTFZ2U4mIKUUxoI1OdoaopET88qVJREJgYTBRHpmDag9CX1vjs0DkOe6TOqQai2JfPHqEmQZmbUQpH0gs7pxZSMmgy9SG6HxZxu1JcKGBB2igOH7ZUVmClqdLlpb+v0hv/Zrvx6DL1+S6jbGSNFqmFvNtrtJpPI5hlQNNh51l7tHRlXjJBW6iXarLSxDJKE2KJjNGG55su3bVU0S2+oc2SrBaaXpr10ib4RzaHYZ1yIKmhbI7bffuU0vf3zd5ucXWm+kv3aVoihGr3XL17DtX6bxso5fv/8x6sqx58AxsvYsGE05HI56kNKHDOnnFidxnJwuB2KQ7eBztQk2x+YKr7EKr4MfwWGyLOOJxx8R0DjSC1TRi9h0Yq/B1mCw5ov8fC/KKKyxGCVbyEZ1TKUqrfkyabLxNnFiaPdcCfe53hcdNrZ+DWOaKMrjE7soz3NcEj5ptWfIsxYow6/+u//Al7Dmvaih87ZqSA3OTbQHmvek8Z/TmsqLZkZvfQDJfnyraf9TT3we4Hm1qDbeZmMhsO0xb3rc8XkgiVEq24hRInDfVLej26lm8YC1Qf+a1sHm37fD0IYQmJ+fv+7ubJpsX4ERYz9++EMfRWcFNm+T5zm1F2jTRo3P7T/4Jmk8VzW7XfLdbistzrVmw3Q6yzJWVpZwdUkry8U4kUSg1zqxf1J1aoxc9MTPJGqz5c/mfo1seBryiWWPfJnWVlbIbYbS9prJemONPRqWbdNK2Px6t1uQNjhETIaa0MaNMdm7MHJo3bFrP3nR5sSJExtgVl/tkOpsomcbgzjRbpEsjTEMh8PR8HEymt9brdY1LYGNt/vyU9B1t+xJAKfT6eCTpXnEb9nqaAa0/X4fpe3E38afw2gXt4ULQ2O/tLCwcN3jnZIaXonhIucuXEQrK70wk4+qSGJAKztOAk1VGzd+gRtp5GY71xR3WxG6vhQ4TvCi9KUQm5PgUyU0GDB4/HOEt7wDN+yDq9PjCjU0bE5SSUhmRPhKv2++fvLvzbFqbXA+4nSJdZq1tTX5slUOdAbBELVHJciSUoyMVxTXMprSK9v+NU8m3IbBG6RfvPl+eZbjXE1ZllJtTyAVjDEsLi6itH3J+rZZlo22wkopfIygGgD/RnagRlhkTQsnREE4C5tM9CNardaoSt4Ow/p8YjvZwtGxaL3lFr/d3ih5qBGabiD1apNwODQDsmSptM3zqUaUKP29IXh475mbm7vuMU6T7SswVNZVt9xyWzSZJc+LkUiz86lQnPzyR3PdXtjzie22zZuV8mHsHiNbdql+5nbtY/nis5w4dQZ14FkGq4vo4KSHGlWqQ+OGakNHxGAvqYxN/vQTnmfNT3nNaXuoFSiNyjpg+6yvr5NlHWxmqSbeitEAJAZC0An4fu3EGbbpMW4TWtkEwr82nKuF5ou0EkJdSXtFJVuXcsjpU8/GG2686SVJuDvXT24Dj9LSa0YSjY4KrJbKlrSkpIWriRCEkVbXLp2D11bsL1qffIuIjNsIzaInEDAhQ0S1cfGoqmrUZhot/ukG0tf1owVn7G8nJ5T3noWFhW3bDDBNtq/YaMDaIUacc+isSHKBBrV5CBHNqJLdHKN2ZYMtHNHHv7ytbLPKey9OvJoGHRA40Q8ci1JDWmOSQJcgEhRSPTVOpZsrVwWyXUVO2snrQ+rRyfNrfAgEpTBFweXlFcpySGd+x1gXlYa8EAkm0Taf4zu/eSewXUTVODqEVMkJzbO5l3OyyJiRLKVcNxI2V/El9ZJsN0I03pMljYBmeKiVTN+NMaNKfDAYjPqgY6bhOIpCBm5aqaQut/2LE8nOxNDapgX2XIOykLCvTYFQFAXXIyZOLizDYfllVt+BGL30bK9zq2nP9hUWFz71exFg357dlMM+3pUUuUE122ilUVpO8MkEuxWOdpyM/QZI2HYX2B761KAfqkoIFFmeUVhFqErWrp7HWEPZH4ygX0ZbdFIG02gMUsU29GA5fjb8pKk2Nv1sKg1BFTh8EN8say3r6+tUVcWuHftwtVRh6MaJ1aKTNY41FmOy0fu03eX5R5wghQgLK0ZNnuUYkxGiaN4276MxsiWf6bZxwyGPf/4z8cmHPxXPnXggLp1++KuGTiiS/UzTZ9VqTEQxygLSroqhxmYZw9rR0K5M0gseR8Bm48W/oUNPDuyTNtuWxzKZ+Lbqzz5Xa0FFmF1+unmETT8TRG90vJq6unYH6Jv2mkqIkihQuM30YBXhyUe/wPVW7Wll+zKOxWcfjuVgwHA4pKoqau85e+EST37+0/GXfvXX+chHP87VC0+Tt7p05vZQJnmlMm3tbJYRfLLsUJYQxi4ESjeJTbaHze5HhmYqVVhqfN1ou2cS1z2iJznzykM0tFs5VV3Rzg3aDalcn0wL8kArRXQKqwupMjUYzOj8VGr7Lx6M8ZBbhVwfCMGR5wX99GbUlSPGSF4Yhr6iM6NQ0eA8xKhR6X2pQsSkb4Nsl3UiZ3hJikpRtFpY1Oj1Axt0bTxip2KMxqiN0LiI6KRqbSiHNb52zM90qKs+Vit8VePLIa8//lbaGfSqIRjF2vKA1eB4/P4/jFprWq0W7Xab3Uff8BVpM+RZxlx3BkIk1AEfxd7ce49BC1ov1ISgsdbSG1ZEpTGNtvEGYlegVRjwJSqCUePB6WQhoNOORRS4xkPeEMO2lexWyVcYgxaQc1dF6LQK2flpTQgao+UztcjmLQSH1gUuBCrvxQLJC/AiALGuwehR6wdS3zakwVqIqCA7s5lO57oa+NNk+zKK5VNfjFcWLwse0UeuXLogYstaU2SWVp7RPXqU0tW8/33fxz/9F/+SXn+Fy+eeZKGqaXV3UrpA0W5hgP6wkpPEWmIQ0ZAiN7jgibWnSmr2UXkUjbUJKB2J0VHVfgQAV1phUbi6JLOWrMgJoQbGup7BVwz768TgWFpd58q5p7HKgRuiouOeu49DcKNqFJBBSvP7qF+wdTwf0oO1lrIsyfM2zjm8q/Gu4sql0yzsv4ne+hVs1iHPOkJqCAFjx4pOde0wWokpYF2hjaHTaeO9p9/rUxhRMlNZsrX2NR7Ik5ebjobaleLFpknqWI4QPEpbemvrdDsdYiaC2yqUVMOaKxefIdQD/tvv/S5CPaTTyvG+lsVAJ6EcY6gGQ1xZceJzH4pKKbrdWfbdfu+LlnizzLJz9x6ofdqOS1Mk0wYf6jRBtSgEpVCVQaxilEmL5cbPy2pBAahIssvcItJC/VyxeQi2FexLa0MMTgwUdMQay1jha4teNICKuBDpD4ebjtAn8aIJvTEfiarBFWcoDFpHDIp20eJ6MU22L4N4+qE/iv1+n7Nnz9LptmT4oDQqSjIkOQr4EAjeoXVGp5Xxj37sR/mLf/mvsa4Ug94aB4/cRT6zExUcznlaeS54TldTDR2ddo4fVhijsCYnGBlZjEcXYl6nEhQrGkVUaU4f5QuTZ0gi7q3hfC0ye7VjbfkS3tfEIKy1st8j1AMMgYP7dvCv/tnPcvOxG1lfXkTjGrRXUsaaqFrj80uqW4eQGHKbiTaErrnjtlt4131v4eOfeojV1WVM0cHYgl37jmK0xXtJYnme4xXkqbxttSxKaZwLVMM+0Si6Mx3KcoiPARW06J4rTSRQ1g5f1+RZh+AVwcckVOUIocaYnMxqWiZHqYq6GrK6ukamPBfOPEFvbYm3v+1NvPO+t9FbvpJ6zxGjNVZbMWFUss333stAUivW11d57FO/H1utDjNzc+w+9roXlHjjkdfRahfUbog2oBHMtFY5rpnAq/GqOBwO2W4mJGywLLHHNJvnrHpS1/g5okms14N7NdEkZPHOyzcu7hPHBnrk3FA7J2gEra/bvhcasIIgam4EjacmKPFYu15pO022L2Gc/OLHY2+tTwiBubk56rqmrmsMMmhQSfEeLRq0Rims1lTRs7Z8le/41m9iZWWVH/o7f4/IOs88dj9Ze5as1WbXrkMYmxHyFtoYMmVQMZDn4BAF+jpEovOoENIJ5qldCUrcS72vWFm8iPMVhDhyXHVVhXNObExixIcarTVZZsgMzHTbHHvNXbz53tfz9e96B2943XHqqmR18RJWA8SxPQljcY8Xg67rfURbQ2ENVVXTyiO/+su/yD/88Z/gt37ng5w8c5aq8ixdPoO1bbQW0oW1Fh8VNiuY3blfWghKmHB5nmPJCW6NbqtFiJKAALS1KJUlREMkuJp2XmD1xOQ7tV7CYIXKe/qDHlcvnESpGjdcw9dDbrzhAP/sJ/8hoR5K/9l7NGH03pDaEs0wKgTpded5jrWWunZcvnyZk1/8eDxy19u/7DfSWou1GudLlJZWglYKT53oqYnskPqzt95xd1o4lcwN9IQDbYyyiPkw2nqr65l+XidCCNdNtM25o7UZy7trTZEYZFqpTVW3GcEFibL7EBibRSE7CRXA6wBaE6NHa0tMxYAxeqx/n4RprtHO3RTTZPsSxbNf+K+x1+vR6YjeZ6/XoygKWlku/bKA/JzosSoFVV2S5Tlaw+ULp/mB9/9p3vsN38BP/bN/wX/8T7/Jyup5hmuatStnMFmGqFtpkfhTChUUUYu1SQOZmrSFVjpSVSXRy5fLIFtqEVSWKbsFOu02u3YtsG/fPo4cOcJtt93CDTce4jW33caNRw6yMDePVpHlxctUvRWCq4SAFKOQGhKqpnGWiapRkP7yZ7bSCrEQwdcBYmB9eZHWTM3f+Rv/M3/nb/4vnDx9ls9+7gE++enP8MTjT3Py5GmuXLlCP3gi0vNbWTyPtTaRRCxKG6zNE29eEtLcnsPkeTYaDsnzG0xs4V2J9xV1XUKoCL5iZekCrpJE6l2JjoFy2EPHkve8+x38wx/7YQ7u28nK1Su0ciuLm2mossKyk/s6EXfJVNKTlWGgMZqs1aLf73Px2Qfjvpu+vJ7uzp071dve9adiHZy0QGLAGov3DqMUNWY0MLOZFSKAbEhGEMQmWcUo0K8GyfB8pDSvBwV7rhbChtsmtIQ/dDcx9oFEPtgEMYxBoYwiO/MwzkWMjkSEmDNy0Z14aO89OrMbKnJjDEopOp0O25b5TJPtSxbDJE3XwKQ6nQ7Re0LjWBobZpWEUnIxRqGVeCh1OzmLl88x1+7y4z/2D/j7f/d/4+Of/jT3P/gADzzwEKdOnWJpcYXhsIevSbJw8ph+08ZKI71ZYzWtlqadz9DuFHTbHfbs2cWxIzdx6PABbr/1VnbtXGD//v3s2jGfPKsiBOllra2v4IfrnLl6QeiyBNkCG/GkilEm0IJbbM5Z+bbKeXotw+dLCqUITjJ5p1Xggqeu1lkarKG1ZudswXd8yzfyvu/+dlyIrK/2uHjpCk8+/iSPP/kEDz78BU6dPcPpM+fo9dZwQarlUb/PyAK2fOkcmIRQaDyogJjG11aBVpHgSpyr0kKgUEScq9gxP8t73/1u/oe/8AO85c1vZG3lMmvLl8mtITiPsVqqV61xzpHbbNRqqb0jOhlQZlmWesKB6KUF9EKVtmZnZ7m8tFGSMEY1egsa0L8xhl5vPX1uje7Axt6rVLb+eX+ez8Uoez5tBK21DIa1FnPG0WMnl5K0a5SRaiQqPRqENikxJszw5uPRibnY6J1rrWiEbrrdLtezN5om25cout0ug6SYFEIgJJEW0hdKmbStbmiTSVPAajPCZbqqop1lRD/k4rmTtNpd3n3fm3jv1789fRF6XL2yyNLSEuvrfQaDAVWazjdVgjU5RVHQbgvtd25+hqIomJmZYW5uRpr+Ksi03NWCq0y6B/VwldXeEjFK6vbRk+UF3nta1hCDnPDKGNnqDkupGFFiHx0nktjoR5z8dRRb8e63iqqqyHPp0/X664KzDIF2ZpOdtaO3fJk1DybLsTrj4J55bj78Dr79W7+RoKCqa9bX+ywuL3H16hLnL17k3LkLXLp8hbNnz9Pr9VheXmV1fZ2qctRekl2Y0HmwGqzVFNlO5mY67N69m4WFBV5711285S1v4YbDB5ntFtSDHovnTpFnFhsCNs+ofCU22aRqUamR3m8ErLEEH6WHHxxRK0LQhMqzY+cOdhy86wX1Y+Znd3DmwiIgSAHvPdmEGlYTWml6vT5BgCWipCVHLYspY4lFSZIT4jaK0e8vNISxJv/2wSf6rGNuYQ9aa/RmCwkmNBSSeFLtPGU5RLW66Y32G4qd5vWqCSq10YKkaWBys7Oz1z3OabJ9ieKG17xNXX7mwbi8uDJKftbatJoqYmTj9p4IqTfUrO5Ga5HuU4pukQMyqLLW0kjk7Z7vsnfHLEopsqwYfXknK5bmeZRSuIRR9b5mZfEiy96lpC8mgFYb2WaRupGN6ooKZCrDBY/RapR0nPMYa3FlJcOSyQTbPEr6skjS1lsOGZ4ryTZRtHLpJ6cKL3qHBlwttNLKVVhtRaPaV4Im8Ia1QZ/VFenPaYMk4V1z3LB/N2+8+w6MziBB3UIIuDrggse5QF3XVK7GOUeMHqOk1ZBZSyvLRoI4oPC1o6pLqmrA4qUlGZoVOb4ckuUZVVmRpSFY81yyQIHzHpsIBcLnl15j9JG52QUOvEiohHa7TVkOiV6jVEaoK2ynoCz7KGXSQp1BNJRlX3rJ6XzzTFTESo2OvdFbMM+D+n296nar3m2MYxREiAFrpEjRWmNGCXMTlXfT+eS9p6xr2sVzoyJE6UvRVPHNDmRPef6695sm25cw9iSs5Pq5x+Pq6ir9fj9BowJayxdbG0mcTf9WpS13k7AaXc4YPXjIlUnwFOnH1uVg9HxD+tceRJhQzVIQVGBDQ6p5Oi3DB0ELbCW4ovExSG84pOIgRozOCD6Ctrgw8UVqmJDNYEMwZzS9hettO7dLvFGlKmNy8Ja290Y10+wJrVuFDPmCRysSfTOKVXUIVPWQ0BNApWA4G5aXQmFGRoFaKdpaQZ4g+jESYwnVkEEZGYyOWY8ShVKKPBNXAOci1mSpf6hxPiR6LLLApv4nxlA7LzRlZSnabXbPzjJ38I4XFXM7253HlZ6YKtpgDGtra8x22lS+TkgJ6VWurKxKgaBBKtpmxyJthbwYSzYaY5js3Cqt0GHrAf5mm50G87xdG6F5XqMivnJgTRpkGYJryC8x9beNDFK1JqbFvqpTMWEzyton0SInOukxYK20Q8Q1WcSLfPBYZbBGKun52Znrvq/TZPsyiJmDt2/4siyefCgOewP65ZAwHBKALOnCKqNHK7m0Sq/V54wpYcVUJEaVTmgdUm914wne9IPTAxJUQAVFUAEd9SipNI8vJ9vW1FXnwzUMIdT4ODYMEFRIJpCCg1Rqwhp84nYbBhrPVeHqxCgL456cSotTU+03j6maY2ueB0XwTpIZgahAo0dbzVGaiMK7V6MWT3MJaKtkCBjH763IDzK6/+Sgx6TJZ7OhNtrio7QkPILfxGiMNVil6MzNseum17+oyXVz7JjrUlU1mbWsrfco8hatTs5gOCAqjzG5vFatEgojoGMUcsyEfUyMkT0rTyDMRE2MdZOVR/FivxClVXJKDlibjBnHHYzRsUFanNMiWDuHd4BRmGDQQRGS2aX3TgalRJSXasOPABdhhEQo8uy6xzZNti/D2Hlk45dp9dwjsRxU1HVNv98fnciiYLSJNqj0RHWlMEpJKlMhTf5jSm1bSAFGaU1opKfW4CDT3YDJikOGXaMqpalQLUnfYGPSbKCZG6oYpdL1E9V6A8DdeFgb7rPx18nXHgl4OabEIBo/lkZa4JOPNpn4Yzr+bMNtmkq8uS5u2o5ufD0B7za6Foyeqbm/Tp9N6iM6JdWgUY0AukYbS56II628uGYx/krHhfOnWLl6Gk3EKk1Vl3gUeZaPNG3L2qFjZDisBNNtLYaISz3TZsdUFNmISee9TwSSLz2ut8gqdS2czNViYy6tja3vMxllVeFcna4XzzQdBHMbJ24aYsBGDSqgrFTbZTXAGCXCSteJabJ9BcTcwTu3/LKtnnk0Ntjc4By199S1J+CJPowqWKkohaOfWTuSwmuiOfEMiqqsNyWw9O/RFnosuN3kxfHtRZDDp634ZIyABqPbxhF7h4mfm79TzzXFnrQ2EfPe8ZdZKtTRHheilnYB8n7EhD2W90lUoBoRm0ZNbDMUaYSY2OrLH8EHx3b1WlCiLyCC6gXWyr+ttRRZ/lVPqtuFMQqUoyz7uFDRandxpccHP/KYg4at5wQNoQMEB1p2YI1uYSthT5Ue26N/qTHZp70e3na0+9IaX3lmW+0JUZ8tdoDpp9KaqzNHxSVYI1jhZrehRv+T+wVp3bkgQj1RRWJ63m6nfd3XMU22r+CYO/ya5/xyrp57JJauJtQOFwO+rkbJcFKxHoAoyUlFPbp+JCLtN3pAxVG9oEfthBi9zAwm9FA3Q7kmWw9bqTFpozdUMc2/nhONoNRIAWwyXIDxFy1AInBoZMAkTYwguGMaaT1FiEmrK4zfnzF1Wbb/o9/Tz6Cgk2VoZdFaJ4KAZfbQi9tT/UpGDP34Q3/j7+KqAYWFQRXwdYm1gioQnYEMgifLLOu1w7mALsRZwXsHzfumI0Wej1TCstyAl/f+ejiE56uf3CRekUJM7bMgqTG4ks5cZ/R36WDFLW1vtNaJ0GBQZGglC4P06RV6AvudZXbUqvPeE5wTFwgi6ugbrnu802T7Ko/tquLnG+tnHo2Nz1KMkboSH6mA3pCsG51Z7xv+/GRi3Ohs2oSQKsbP1ah2bdavbX5GrYSEMXF9Q85ofh8/2Lg3OwoV0CbDNC0GLdhfdMIuA9bmo+TZJFJjDPOHnntheyXH0qnPxwuPPc7TH/0gg+EakZqsAFsLpG9Y9WnlHfI8F/iT83g0/d6A9un70Xd+DQoz8plrIs8sNrPUVUWIlhxh5nHNxn/7eD7Y2g23T3C1TrfYcN+mmh0nXyUjZyWKa01hITsi0NoSJuFqOhCdHu1qlBbPO5cQO+VgyOL5E3HngZu3PFemyXYa142Z51E9T+OVG5dO3B+vPPk05x95jFZREIl87R1H+Xkd+cC//9e86Z3fTHd+gV2dWdaGJd4FrJYhqTEGVztq5/E+Ub83VY6ZtbSKgto5tBFFLmgGWduzyp6v1fyG6paUSI2QFJqe7XiBbyCOBhJ9GCQJV1U1ISup0dESlBNiymbYmPepG5ack+uabqeFe+ZBLvQHnPjwf4pGa+aP3cyOG8aY52myncY0/gTHhceepFXkWGOp6ppI5J7jd/DBn/sxPndF8w9+5EdZH5TcetsbueP467FZh6hyQu3QwVPVlSQza1DKEpy4OMvGQZFllnaRo1QYQa4aWRg9cuwVASQAo5MZKDCZiMfaB8+/yrVZRtQJhqYENqmjHrHh5G8RdMS5AEFaGKInr9FeKO7SILEYBcpWycrIo+qaGPpoSnbtmk+MNUPr4CF6p09z/pEv8sQffiDOz3bZ95b3vgBToGlMYxqv+Ni3eyd17Vjt9QBhRQ3LisMH9vH+77yPT/zC/82P//BfY9/skN//wM/zyQ/9PheeOsG8hUM7FqCq6A+GOOWpYo1N+FalLWXlsMaQGw3eYa3GR/BK45xUmzJs8xAcVnt08GRGE12FjkEScQyj9kTD1APGUEg1vl6jwAfwgfm5OSBicnCxwliFwkIwIl9poDz5DB7PYL0HXm0gG5s8w+o21nYEmeBEba2dW5Tro9wyvneRL97/h9x26w2jMdr6qVPENIyGyNWlFS48dX+cVrbTmMaf4Nj3lvcqgCvPPhSvPPEUZXKP6PUHrP3xg7TynPe99W6++413cnV5hV/92JN8+lOP8Hsf+D1uPHobV68+w0c+/Tm+403vZqY1Syj7gle1GXkxw9rBN9PKf5n+YB2VtdCmhbGGaC1VNWBQlVhryHJNrEqC1ULlNpqoDbqhr6dqt6G3i4B7Y7o4HlKWZcmObpdl79m3Zy9Ka/pPPkP75oPULhBcwGYtfJReqzl2A9pkLK+uy2MpjdWB2g0I3tDOcnITcK5kOFzjzPmTXD7/JMSKVgE3HTnIX/7BP8v3veNNIuuZQidstvcijaqUmrYRpjGNacDuRJRYPv1EXHzqEfrDEpPowIvLq1hr2TE/x1//3rdTfvub+ONH38ZvfOIxPvSRZ/mBv/lj3PSv/h3f+s3fxPu+709z/PhxWnmXqoa58/eT5QUzrRkC4H1FWVVkeUGW5/gq4UFcJKgMrXKiahOpQLWIsSZGUMm4VHnIlEUZndiyqeXgRQ6yawtC7fCuZHZ2huAD5qabIEH8bKtDVTq0LchyQ7SaVnsGpTOUzqjLgUh0qkBvsMLpM5e5cOYJcCXtVsZtN9/Ad73nu/iaOw5wx803cWjfXpx31LWjqmphlRlxt65qsYjadcsx9t38xi9XWmka05jGqz3Wzj4WLz/xGGVdJ2hxTJA2w0yngz10M2snvshnP/8Iv/JfPscH/+APGfT73HzsZr7ne9/HX/m2e5l74zfxA3/ub3H+yhq7DxwW2rYHpQ3BCxElNxb0WBzpwsWLrKysULRa0OjnBqkalVaYEAhRCZ02RaPFEYhkFlaunOdb3vtmfuIf/31Wly+iQ01hC3TMCVHRK9d55uRTfObBz/H44yf59P1P87nPPkjezgkhkGnF7bffwcF989z9urt425F57jh2hE67nYRravqD4Qg/bq1hMCzJs4yqrjFaS5K9ZaxXMU2205jGNJ4z1s98Mfb7PVZOn6Gu3SjxtlqFOILceCdPPfMMv//BD/Kff+u3efgLj2FMm7/3wz/B7/3Bx0DPsnPPIYYBIgZtBLdrM9FLHgx65IWhyAwXLp5jeWWZPMtHAkkNosB7j0qW8w00rwmtFJWvabUzTp54jD/7Pd/MT/4P72Vx4TbKRz7G6QsX+eQTa3z4wx/mk5/9KEtLV3EIX2ffviPce8+9vPHu47xmX4vbjx1hz64dZIduYXjqCQbDUqCPTrz0fOoRW2vwXn62ioLW/oPMznWZ3QJyOU2205jGNL6kWLvwhXjl8adZ7/UxaQJf5BkzR28nb7cY1o7P3v8Qv/lbH+Q//+YHWV4doLMZ7nnTN7B7/41EcqIxDMoSZRQk2mun00b7kvMXzqRkmyWXB8RYcSuyQxJdIkibILOaSMVgfZnv/2+/myz0efrJE/z6v/93rC4tAYqF2RnuuO0odx2/jeOvv5Pje3dyy5HD2BvvJA+O+sIz9IdDBsMy2bOLbc5Gy3lFnmXsOHoLe295flZE02Q7jWlM48uOi0/dH/tnz7G4tEK7VRCB+Zkus7e+BqUzLj98P7//yDl+94Mf4mN/9BkclhuO3cXtr7mHrDtLr1+jTU4VRYSobTXnz59hdXmZLE+tBh0nBMgbjYpahlkodJ6RKS3Gi65kfe0yJx7/POvLl+h2W+zfu4fXvuZO7r7rOG97zUFuPLiPnfPz0rbYvUfQA4xxuqJdERObUP5SZBlFnjF37Ah5njO7/0snC02T7TSmMY0XJRaffjAunTzJ8uoaRZ6LLfpMh/zIrdSnTnDi1Bn+wycf4aOf/BwPfPZB5nbt5643vIP9B24E0yJEEeK5ePEcK8vL5JkGF4iNA3PwKBMwBjKhgLG+vsby8jKXzj9DPejTyjR33n6Md7zzrbzl2F5uPLif/bt3MnfL3agI1dkn6A+HuERg8D5gUjuidk4sfbQmyyzdGw+hry6z7y3veVHy5DTZTmMa03jR45mP/kbsDySpaaUo8px2q6A4diu9Jx7l/ocf5Rc/9AAf/sgn6A0ct97xBg7feDPzuw5y6eoSK1evgA60sgyrAsEPiD6wvnKZC+eeZtBbQ6vIbLfDgYP7eeub7uWdx2/gza+7i/ljryUvNL1nHqOsZMDmQ6Cq6pEiHoikpjGGmRtvpJUXmMyycPiF0duvF9NkO41pTOMrFkunPh+vPnWCwbAcCYjPz84we+tx0DlXHv4Uv/HAKX7tA7/OA3/8KCqf5cDhO+jOtAmuYm31KhfPPI2rh3RalptuPMQdtx3jnte/jnuO7OL2ozeycOtd0hLwnsUTjyZsq0clDeM6Jfw8y8ispXPDIVqtFguHj39V89802U5jGtP4qsTK6cfi1ROPs7K6lmyLMoosY89db6Asax79xEf43YdOcer0ZX73d3+DIrccO3aU1919nLfftp87bznGzoU5WkUOu/ez9PSTVFWN8yL92LgMayVtgFaRM3vTDXB58UVrBbyQeMkPYBrTmMafzDj5sd+MK2vrVHVNnmXMz87QPnonAUM4/ShKKTrH7ib4mqXHH2K938c5Lw4RSG81txZrDTuO7CMv2mjbZubAy1M86WV5UNOYxjT+ZMXSMw/FS0+dQCnFsCxH+FrvA9poWnlOllk6Bw+LTnAmesEv18S6Vfz/L0IhucizXH0AAAAASUVORK5CYII=";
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
    const response = await fetch("./data/words.json?v=27");
    if (!response.ok) throw new Error(String(response.status));
    ingestWords(await response.json());
    if (!dictionaryReady()) throw new Error("empty");
    try {
      const meanings = await fetch("./data/meanings.json?v=27");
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
