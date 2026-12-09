import { AI_LEVELS, aiLevelById, chooseAiGuess } from "./ai.js?v=21";
import { COLOR_HELP, CONFIG, GAME_EMOJIS, HOME_LEAD } from "./config.js?v=21";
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
} from "./logic.js?v=21";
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
} from "./storage.js?v=21";
import { aiProfile, canonicalLooking, fieldLabel, LOOKING, MESLEK_OPTIONS, traitById, traitLabel, TRAITS } from "./traits.js?v=21";
import { colorById, loadColorId, opponentOf, PLAYER_COLORS, saveColorId } from "./colors.js?v=21";
import { clearDust, dustForBox, dustForSolve } from "./dust.js?v=21";
import { recordLoss, recordWin, scoreOf } from "./scores.js?v=21";
import { playBox, playChime, playClear, playDelete, playKey, unlockAudio } from "./sound.js?v=21";
import { chars, KEYBOARD_F, KEYBOARD_Q, LETTERS, trUpper } from "./turkish.js?v=21";
import { commonWords, dictionaryReady, ingestMeanings, ingestWords, isValidWord, meaningOf, openerFor, wordsOf } from "./words.js?v=21";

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
  if (!el || !el.matches("input, textarea, select")) return;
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
  if (winner && !winner.ai) dustForSolve();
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
      showSolve();
      return;
    }
    showRound();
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

document.addEventListener("pointerdown", () => rememberField(document.activeElement), true);
document.addEventListener("focusin", (event) => rememberField(event.target));
document.addEventListener("keyup", (event) => rememberField(event.target));
document.addEventListener("selectionchange", () => rememberField(document.activeElement));

async function boot() {
  try {
    const response = await fetch("./data/words.json?v=21");
    if (!response.ok) throw new Error(String(response.status));
    ingestWords(await response.json());
    if (!dictionaryReady()) throw new Error("empty");
    try {
      const meanings = await fetch("./data/meanings.json?v=21");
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
