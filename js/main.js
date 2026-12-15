import { AI_LEVELS, aiLevelById, chooseAiGuess } from "./ai.js?v=30";
import { COLOR_HELP, CONFIG, GAME_EMOJIS, HOME_LEAD } from "./config.js?v=30";
import {
  blankPlayer,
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
import { playBox, stopBox, playChime, playClear, playDelete, playKey, unlockAudio } from "./sound.js?v=56";
import { aiReply, checkMessage } from "./chat.js?v=56";
import {
  baglantiKaydi, birak, cikisYap, davetCevapla, davetGeriAl, davetGonder, dinle, emojiGonder, engelle, hataMetni,
  hesabiSil, kodGonder, koduOnayla, kutuAc, kutuBasliklari, mesajGonder, mesajlar, oturum, oturumDegisince,
  oyunDurumu, oyundanCik, oyunlarim, oyunSohbeti, pasGec, profilim, profilKaydet, sikayetEt, soruCevapla,
  sunucuHazir, sureDoldu, tahminGonder, turBilgisi, turTahminleri,
  VAPID_PUBLIC, bildirimKaydet, ayarlariKaydet, sohbetinOyunu,
  rumuzDurumu, oncekiRumuzlar, nickTarih,
} from "./sunucu.js?v=56";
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
  // Eşleşme akışı: 0 = henüz soru yok, 1 = ilk soru soruldu, 2 = ikinci soru soruldu, 3 = son soru soruldu.
  matchStage: 0,
  optionalOpen: false,
  question: null,
  outcome: null,
  chat: null,
  gameId: null,
  ended: false,
  chatReturn: null,
  gamesTab: "aktif",
};

// v54: "Tanışmak ister misin?" 1. kez: biri 5 zorunlu kutu açınca YA DA 5. tur bitince (hangisi önce).
// 2. kez: biri 10 zorunlu kutunun hepsini açınca YA DA 10. tur bitince (hangisi önce). 3. soru: isteğe bağlı kutular.
// "Tur" = üstteki "Tur N" sayacı (online: rounds.round_no). Biten tur sayısı = en son biten turun numarası.
const MEET_FIRST_AT = 5;
const MEET_FIRST_ROUND = 5;
const MEET_SECOND_ROUND = 10;
const CHAT_MUTE_SECONDS = 60;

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
  el.focus({ preventScroll: true });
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
  syncRecord();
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

// v43: tarayıcı geçmişi 50 kayıtla sınırlı. Uzun oyunda geri gidilemezse doğrudan ana sayfaya dön.
function goHomeNav() {
  const depth = history.state?.depth || 0;
  if (depth > 0 && depth < history.length) {
    pendingHome = true;
    history.go(-depth);
    setTimeout(() => {
      if (!pendingHome) return;
      pendingHome = false;
      hardHome();
    }, 400);
    return;
  }
  if (depth > 0) hardHome();
  else goHome();
}

function hardHome() {
  navLock = true;
  historyDepth = 0;
  goHome();
  history.replaceState(navSnapshot(), "");
  navLock = false;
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
    case "question": return state.mode === "online" ? onlineQuestionHTML() : questionHTML();
    case "owait": return onlineWaitHTML();
    case "chat": return chatHTML();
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
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
  </section>`;
}

function homeScoreLine() {
  const nick = loadProfile()?.nick || "";
  const row = scoreOf(nick);
  return `Toplam puanın: ${row.points} · Seri: ${row.streak}`;
}

function homeHTML() {
  const waiting = [...olRecords(), ...loadGames()].some((game) => game.yourTurn && game.status === "open");
  return `<section class="screen" data-testid="home">
    <div class="home-top">
      <button type="button" class="icon-btn" data-action="menu" aria-label="Menü">☰</button>
    </div>
    <div class="home-brand">
      <img class="home-logo" src="assets/logo/lafola-logo.svg?v=36" alt="Laf Olur - El âlem ne der?">
      <img class="home-maskot" src="${MASCOT_SRC}" alt="Laf Olur maskotu" width="347" height="308">
      <p class="home-score" data-testid="home-score">${esc(homeScoreLine())}</p>
    </div>
    <p>Bir kelime saklanır. İkiniz de onu ararsınız. Hesap olmadan yapay zekâyla deneyebilirsin.</p>
    <button type="button" class="mode" data-action="open-new" data-testid="new-game">
      <span class="mode-title">Yeni Oyun</span>
      <span class="mode-sub">Nasıl oynayacağını seç.</span>
    </button>
    <button type="button" class="mode mode-quiet" data-action="open-games" data-testid="my-games">
      <span class="mode-title">Oyunlar ${waiting ? `<i class="badge" data-testid="games-badge">Sıra sende</i>` : (olBadgeCount() ? `<i class="badge" data-testid="games-badge">${olBadgeCount()} yeni</i>` : "")}</span>
      <span class="mode-sub">Aktif, biten oyunlar ve davetler.</span>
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
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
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
      <span class="mode-sub">Canlı oyun. Her tahmin 60 saniye.</span>
    </button>
    <button type="button" class="mode mode-quiet" data-action="pick-mode" data-mode="invite">
      <span class="mode-title">Rumuzla davet et</span>
      <span class="mode-sub">Arkadaşının rumuzunu yaz. Davet ona gider, iki telefonda canlı oynarsınız.</span>
    </button>
    <button type="button" class="mode" data-action="pick-mode" data-mode="ai" data-testid="mode-ai">
      <span class="mode-title">Yapay zekâya karşı</span>
      <span class="mode-sub">Hesap gerekmez. Hemen oynanır.</span>
    </button>
    <button type="button" class="mode mode-quiet" data-action="pick-mode" data-mode="human" data-testid="mode-human">
      <span class="mode-title">Aynı telefonda oyna</span>
      <span class="mode-sub">İki kişi bu telefonda sıra sıra oynar. İki telefon bağlanmaz.</span>
    </button>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
  </section>`;
}

// ---------- Oyunlar listesi (v43): Aktif, Biten, Davet ----------
// Sunucu yok: oyunlar bu telefonda saklanır, davetler karşıya gitmez.
const GAMES_KEEP = 30;

function syncRecord() {
  if (!state.gameId || (state.players || []).length < 2) return;
  if (state.mode !== "ai" && state.mode !== "human") return;
  const games = loadGames();
  const old = games.find((game) => game.id === state.gameId) || {};
  const rival = state.players[1];
  const done = Boolean(state.ended);
  const blockedName = !rival?.ai && loadBlocks().includes(rival?.label);
  const rec = {
    id: state.gameId,
    mode: state.mode,
    title: shownName(rival),
    rivalKey: rivalKeyOf(rival),
    ai: Boolean(rival?.ai),
    aiLevel: state.aiLevel,
    status: done ? "done" : "open",
    yourTurn: !done && state.turn === 0,
    length: state.length,
    round: state.round,
    req: {
      me: requiredOpened(state.players[1]),
      meTotal: requiredTotal(state.players[1]) || 10,
      rival: requiredOpened(state.players[0]),
      rivalTotal: requiredTotal(state.players[0]) || 10,
    },
    asked: Boolean(state.outcome?.asked),
    matched: Boolean(state.outcome?.matched),
    blocked: Boolean(state.chat?.blocked || old.blocked || blockedName),
    chat: state.chat ? { messages: state.chat.messages || [], blocked: Boolean(state.chat.blocked), reported: Boolean(state.chat.reported) } : (old.chat || null),
    startedAt: old.startedAt || Date.now(),
    endedAt: done ? (old.endedAt || Date.now()) : null,
    snap: {
      players: state.players,
      round: state.round,
      length: state.length,
      turn: state.turn,
      matchStage: state.matchStage,
      optionalOpen: state.optionalOpen,
      dealt: state.dealt,
      question: state.question ? { kind: state.question.kind, step: state.question.step } : null,
    },
    updatedAt: old.updatedAt || Date.now(),
  };
  const { updatedAt: _a, ...left } = rec;
  const { updatedAt: _b, ...right } = old;
  if (JSON.stringify(left) === JSON.stringify(right)) return;
  rec.updatedAt = Date.now();
  const rest = games.filter((game) => game.id !== state.gameId);
  rest.unshift(rec);
  saveGames(rest.slice(0, GAMES_KEEP));
}

// Aynı rakibi tanımak için: gerçek kişide rumuz, yapay zekâ denemesinde rakip profili.
function rivalKeyOf(rival) {
  if (!rival) return "";
  if (!rival.ai) return `n:${String(rival.label || "").toLocaleLowerCase("tr-TR")}`;
  return `ai:${JSON.stringify((rival.fullProfile || rival.profile)?.values || {})}`;
}

function markRivalBlocked(key) {
  if (!key) return;
  const games = loadGames();
  let changed = false;
  for (const game of games) {
    if (game.rivalKey === key && !game.blocked) {
      game.blocked = true;
      changed = true;
    }
  }
  if (changed) saveGames(games);
}

function agoText(ms) {
  const diff = Math.max(0, Date.now() - (ms || Date.now()));
  const min = Math.floor(diff / 60000);
  if (min < 1) return "az önce";
  if (min < 60) return `${min} dk önce`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} saat önce`;
  return `${Math.floor(hours / 24)} gün önce`;
}

function inviteRecord(game) {
  return game.status === "invite" || (game.mode === "invite" && game.status === "open" && !game.accepted);
}

function gameAvatar(name) {
  const initial = [...String(name || "?")][0] || "?";
  return `<span class="g-avatar" aria-hidden="true">${esc(initial.toLocaleUpperCase("tr-TR"))}</span>`;
}

function boxMeta(game) {
  if (!game.req) return "";
  return `<span class="g-boxes">Zorunlu: Sen ${game.req.me}/${game.req.meTotal} · Rakip ${game.req.rival}/${game.req.rivalTotal}</span>`;
}

const PLAY_ICON = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>`;
const CHAT_ICON = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z" fill="currentColor"/></svg>`;
const PEOPLE_ICON = `<svg viewBox="0 0 64 48" width="96" height="72" aria-hidden="true"><circle cx="22" cy="12" r="9" fill="#1b3a5f"/><circle cx="42" cy="12" r="9" fill="#1b3a5f"/><path d="M4 46c0-11 8-18 18-18s18 7 18 18z" fill="#1b3a5f"/><path d="M38 46c0-6-2-11-6-14 3-2.5 6.5-4 10-4 10 0 18 7 18 18z" fill="#1b3a5f"/></svg>`;

function activeRow(game) {
  const yours = Boolean(game.yourTurn);
  const status = yours ? `<strong class="g-turn">Sıra sende</strong>` : `<span>Sıra rakipte</span>`;
  const kind = game.ai ? "Yapay zekâ denemesi · " : (game.mode === "human" ? "Aynı telefon · " : (game.server ? olModeShort(game.turnSeconds) + " · " : ""));
  const len = game.length ? `${game.length} harf` : "";
  return `<li class="g-row" data-testid="game-row">
    ${gameAvatar(game.title)}
    <div class="g-main">
      <span class="nick-label ${yours ? "turn-off" : "turn-on"} g-nick">${esc(game.title)}${game.server ? olPrevHTML(game.rivalId, game.title) : ""}</span>
      <span class="g-status">${status}</span>
      ${boxMeta(game)}
      <span class="g-meta">${esc(kind + len)}${len ? " · " : ""}${esc(agoText(game.updatedAt))}</span>
    </div>
    <button type="button" class="g-btn ${yours ? "" : "g-btn-quiet"}" data-action="open-saved" data-id="${esc(game.id)}" aria-label="Oyuna dön">${PLAY_ICON}</button>
  </li>`;
}

function doneRow(game) {
  const blocked = Boolean(game.blocked) || (!game.ai && loadBlocks().includes(game.title));
  const status = blocked
    ? `<span class="g-pill g-pill-quiet">Engellendi</span>`
    : game.matched ? `<span class="g-pill">Eşleştiniz</span>` : `<span class="g-pill g-pill-quiet">${game.server ? esc(olOutcomeText(game.outcome)) : "Eşleşme olmadı"}</span>`;
  const chatBtn = game.matched && !blocked && (game.snap || game.server)
    ? `<button type="button" class="g-btn" data-action="saved-chat" data-id="${esc(game.id)}" aria-label="Sohbete dön" data-testid="saved-chat">${CHAT_ICON}</button>` : "";
  const again = game.server && !blocked
    ? `<button type="button" class="g-link" data-action="ol-rematch" data-id="${esc(game.id)}" data-testid="saved-rematch">Tekrar oyna</button>`
    : canRematch(game)
    ? `<button type="button" class="g-link" data-action="saved-rematch" data-id="${esc(game.id)}" data-testid="saved-rematch">Tekrar oyna</button>` : "";
  return `<li class="g-row" data-testid="done-row">
    ${gameAvatar(game.title)}
    <div class="g-main">
      <span class="nick-label nick-other g-nick">${esc(game.title)}${game.server ? olPrevHTML(game.rivalId, game.title) : ""}</span>
      <span class="g-status">${status}</span>
      ${boxMeta(game)}
      <span class="g-meta">${esc(agoText(game.endedAt || game.updatedAt))} bitti${game.ai ? " · Yapay zekâ denemesi" : ""}</span>
      ${again}
    </div>
    ${chatBtn}
  </li>`;
}

function inviteRow(game) {
  const incoming = game.dir === "in";
  const actions = incoming
    ? `<div class="g-actions"><button type="button" class="g-small" data-action="invite-accept" data-id="${esc(game.id)}">Kabul et</button><button type="button" class="g-small peach" data-action="invite-reject" data-id="${esc(game.id)}">Reddet</button></div>`
    : `<div class="g-actions"><button type="button" class="g-small peach" data-action="invite-cancel" data-id="${esc(game.id)}">Geri al</button></div>`;
  return `<li class="g-row" data-testid="invite-row">
    ${gameAvatar(game.title)}
    <div class="g-main">
      <span class="nick-label nick-other g-nick">${esc(game.title)}${game.server ? olPrevHTML(game.rivalId, game.title) : ""}</span>
      <span class="g-status">${incoming ? "Seni oyuna davet etti" : (game.server ? "Davet gönderildi · cevap bekleniyor" : "Davet gönderildi · bu denemede karşıya gitmez")}</span>
      <span class="g-meta">${game.server ? esc(olModeText(game.turnSeconds)) + " · " : ""}${esc(agoText(game.updatedAt))}</span>
      ${actions}
    </div>
  </li>`;
}

function gamesHTML() {
  const games = [...olRecords(), ...loadGames()];
  const invites = games.filter(inviteRecord);
  const active = games.filter((game) => game.status === "open" && !inviteRecord(game));
  const done = games.filter((game) => game.status === "done");
  if ((state.gamesTab || "aktif") === "aktif" && !active.length && !state.gamesTabPicked && invites.some((game) => game.dir === "in")) state.gamesTab = "davet";
  const tab = state.gamesTab || "aktif";
  const tabBtn = (id, label, count) => `<button type="button" class="g-tab ${tab === id ? "on" : ""}" role="tab" aria-selected="${tab === id}" data-action="games-tab" data-tab="${id}" data-testid="tab-${id}">${label}${count ? ` <i class="g-count">${count}</i>` : ""}</button>`;
  let body = "";
  if (tab === "aktif") {
    body = active.length ? `<ul class="g-list">${active.map(activeRow).join("")}</ul>`
      : `<div class="g-empty"><h2>Süren oyun yok</h2><p>Yeni Oyun ile başla. Süren oyunların burada durur.</p></div>`;
  } else if (tab === "biten") {
    body = done.length ? `<ul class="g-list">${done.map(doneRow).join("")}</ul>`
      : `<div class="g-empty"><h2>Biten oyun yok</h2><p>Biten oyunların burada durur.</p></div>`;
  } else {
    const incoming = invites.filter((game) => game.dir === "in");
    const sent = invites.filter((game) => game.dir !== "in");
    const empty = `<div class="g-empty" data-testid="invite-empty"><h2>Oyun Davetiniz Yok</h2><p>Size gelen oyun davetleri bu listede gözükecektir</p>${PEOPLE_ICON}</div>`;
    body = (incoming.length ? `<ul class="g-list">${incoming.map(inviteRow).join("")}</ul>` : empty)
      + (sent.length ? `<h2 class="g-sub">Gönderdiğin davetler</h2><ul class="g-list">${sent.map(inviteRow).join("")}</ul>` : "");
  }
  const note = state.gamesNote ? `<p class="notice g-note" role="status">${esc(state.gamesNote)}</p>` : "";
  state.gamesNote = "";
  return `<section class="screen games-screen" data-testid="games">
    <header class="g-head">
      <button type="button" class="icon-btn g-close" data-action="back" aria-label="Kapat">×</button>
      <h1>Oyunlar</h1>
      <span class="g-head-gap"></span>
    </header>
    <div class="g-tabs" role="tablist">
      ${tabBtn("aktif", "Aktif", active.length)}
      ${tabBtn("biten", "Biten", 0)}
      ${tabBtn("davet", "Davet", invites.filter((game) => game.dir === "in").length)}
    </div>
    ${note}
    <div class="g-body">${body}</div>
    ${olSignedIn() ? (ON.gamesErr ? `<p class="notice g-note">${esc(ON.gamesErr)}</p>` : "") : `<div class="g-empty"><p>Davetleri ve arkadaşlarınla oyunlarını görmek için giriş yap.</p><button type="button" class="btn" data-action="ol-login" data-testid="games-login">Giriş yap</button></div>`}
    <p class="fine g-foot">${olSignedIn() ? "Arkadaşlarınla oyunların sunucuda durur. Yapay zekâ oyunları bu telefonda saklanır." : "Yapay zekâ oyunları bu telefonda saklanır."}</p>
  </section>`;
}

function stopEverything() {
  state.token += 1;
  state.revealToken += 1;
  clearTimeout(revealTimer);
  clearTimeout(secretFlipTimer);
  clearTimeout(secretExitTimer);
  clearInterval(chatMuteTimer);
  clearDust();
  clearTimer();
  document.querySelector(".score-pop")?.remove();
}

function restoreFromRecord(rec) {
  stopEverything();
  const snap = rec.snap;
  state.mode = rec.mode;
  if (rec.aiLevel) state.aiLevel = rec.aiLevel;
  state.players = JSON.parse(JSON.stringify(snap.players));
  state.round = snap.round || 1;
  state.length = snap.length || 5;
  state.turn = snap.turn || 0;
  resetMatchFlow();
  state.matchStage = snap.matchStage || 0;
  state.optionalOpen = Boolean(snap.optionalOpen);
  state.dealt = snap.dealt !== false;
  state.meet = [null, null];
  state.consumed = false;
  state.guesses = [];
  state.secret = "";
  state.notice = "";
  state.bubbles = [];
  state.turnHint = "";
  state.confirmQuit = false;
  state.pass = null;
  state.finalePhase = "done";
  state.gameId = rec.id;
}

function resumeGame(rec) {
  if (!rec?.snap || rec.status !== "open") return;
  restoreFromRecord(rec);
  const saved = rec.snap.question;
  if (saved) {
    askQuestion({ kind: saved.kind, step: saved.step });
    return;
  }
  const next = pendingQuestion();
  if (next) {
    askQuestion(next);
    return;
  }
  startRound();
}

function freshChat(saved) {
  return { messages: [], warning: "", strikes: 0, mutedUntil: 0, draft: "", serial: 0, menu: false, blocked: false, reported: false, ...(saved || {}) };
}

function openSavedChat(id) {
  const rec = loadGames().find((item) => item.id === id);
  if (!rec?.snap || !rec.matched || rec.blocked) return;
  restoreFromRecord(rec);
  state.ended = true;
  state.outcome = { asked: true, matched: true };
  state.chat = freshChat(rec.chat);
  state.chatReturn = "games";
  openChat();
}

function canRematch(rec) {
  if (!rec || rec.status !== "done" || !rec.matched || rec.blocked || !rec.snap) return false;
  if (rec.chat?.blocked) return false;
  if (!rec.ai && loadBlocks().includes(rec.title)) return false;
  return true;
}

function rematchBody(rec) {
  const ai = rec ? rec.ai : Boolean(state.players[1]?.ai);
  return ai
    ? "Davet rakibine gider. Bu denemede yapay zekâ kabul eder. Aynı rakiple, kutular kapalı yeni oyun başlar. Sohbet saklanır."
    : "Davet rakibine gider. O da kabul ederse aynı rakiple, kutular kapalı yeni oyun başlar. Sohbet saklanır.";
}

function onRematchYes(id) {
  if (id) {
    const rec = loadGames().find((item) => item.id === id);
    if (!canRematch(rec)) {
      render();
      return;
    }
    restoreFromRecord(rec);
    state.ended = true;
    state.outcome = { asked: rec.asked, matched: rec.matched };
    state.chat = rec.chat ? freshChat(rec.chat) : null;
    state.chatReturn = "games";
  }
  if (state.chat?.blocked) {
    render();
    return;
  }
  syncRecord();
  if (state.players[1]?.ai) {
    startRematch();
    return;
  }
  // Aynı telefonda: rakip de kabul etmeden yeni oyun başlamaz.
  state.confirm = {
    kind: "rematch-accept",
    title: `${shownName(state.players[1])}, tekrar oynamak ister misin?`,
    body: "Telefonu ona ver. Kabul ederse aynı rakiple, kutular kapalı yeni oyun başlar.",
    noLabel: "Hayır",
  };
  render();
}

function acceptRematch() {
  startRematch();
}

function declineRematch() {
  if (state.screen === "chat" && state.chat) {
    state.chat.warning = "Tekrar oynama daveti kabul edilmedi. Sohbet sürüyor.";
  } else {
    state.gamesNote = "Tekrar oynama daveti kabul edilmedi.";
  }
  render();
}

function startRematch() {
  syncRecord();
  stopEverything();
  for (const player of state.players) {
    player.profile = player.fullProfile || player.profile;
    player.fullProfile = player.profile;
    player.opened = [];
    player.solved = false;
    player.guesses = [];
    player.budget = 0;
  }
  state.gameId = null;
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
  resetMatchFlow();
  startRound();
}

function acceptInvite(id) {
  const games = loadGames();
  const rec = games.find((item) => item.id === id);
  if (!rec) return;
  rec.status = "open";
  rec.accepted = true;
  rec.yourTurn = true;
  rec.note = "Davet kabul edildi";
  rec.updatedAt = Date.now();
  saveGames(games);
  state.gamesNote = "Davet kabul edildi. Bu denemede oyun sunucu gelince başlar.";
  state.gamesTab = "aktif";
  render();
}

function inviteHTML() {
  return `<section class="screen" data-testid="invite">
    <h1>Rumuzla davet et</h1>
    <p>Arkadaşının rumuzunu yaz. Davet ona gider. Kabul edince ikiniz de kendi telefonunuzda oynarsınız.</p>
    <p class="fine">Senin rumuzun: <strong>${esc(ON.profile?.nick || loadProfile()?.nick || "")}</strong></p>
    <form id="invite-form">
      <label for="invite-nick">Rumuz</label>
      <input id="invite-nick" type="text" maxlength="15" autocomplete="off" value="${esc(state.draftInvite || "")}">
      <p class="fine">Harf sayısı</p>
      <div class="segment" role="group" aria-label="Harf sayısı">${[5, 6, 7, 8].map((n) => `<button type="button" class="len-btn ${(state.inviteLength || 5) === n ? "on" : ""}" data-action="invite-len" data-n="${n}" aria-pressed="${(state.inviteLength || 5) === n}">${n}</button>`).join("")}</div>
      <p class="fine">Süre</p>
      <div class="segment three mode-seg" role="group" aria-label="Süre">${OL_MODES.map(([sec, label]) => `<button type="button" class="${olInviteSeconds() === sec ? "on" : ""}" data-action="invite-mode" data-s="${sec}" data-testid="invite-mode-${sec}" aria-pressed="${olInviteSeconds() === sec}">${label}</button>`).join("")}</div>
      <p class="fine" data-testid="invite-mode-help">${esc(olModeHelp(olInviteSeconds()))}</p>
      <p class="notice">${esc(state.notice)}</p>
      <button type="submit" class="btn" data-testid="invite-send">Davet et</button>
    </form>
    <button type="button" class="btn peach" data-action="open-games" data-testid="invite-games">Oyunlar</button>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
  </section>`;
}

function soonHTML() {
  const text = state.pendingMode === "fast"
    ? "Hızlı oyun yakında. Canlı oyunda her tahmin 60 saniye sürer."
    : "Rastgele eşleşme yakında. Rahat modda hamle süresi 24 saat ya da 12 saat olur.";
  return `<section class="screen" data-testid="soon">
    <h1>Yakında</h1>
    <p>${esc(text)}</p>
    <p>Şimdilik yapay zekâya karşı oynayabilirsin.</p>
    <button type="button" class="btn" data-action="pick-mode" data-mode="ai">Yapay zekâya karşı</button>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
  </section>`;
}

function rulesHTML() {
  return `<section class="screen" data-testid="rules">
    <h1>Kurallar</h1>
    ${HOME_LEAD.map((line) => `<p>${esc(line)}</p>`).join("")}
    <p>Kelimeyi bulan, rakibin kapalı bir kutusunu seçer. Her özellik bir kutudur. Bir oyuncunun bütün kutuları açılınca oyun biter. Oyunu bitir dersen oyun daha erken biter.</p>
    <p>“Tanışmak ister misin?” ilk kez biri 5 zorunlu kutu açınca ya da 5. tur bitince sorulur. Eşleşme olmazsa ve ikiniz de devam ederseniz, ikinci kez biri 10 zorunlu kutuyu açınca ya da 10. tur bitince sorulur. İkiniz de evet derseniz eşleşirsiniz.</p>
    ${colorHelpHTML()}
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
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
    ${olSignedIn() ? `<label class="check"><input type="checkbox" data-action="set-push" data-testid="set-push" ${olPushChecked() ? "checked" : ""}><span>Bildirimler</span></label>
    <p class="fine">Sıra sana geldiğinde, davet geldiğinde, davetin kabul edildiğinde ve yeni mesajda haber verir. ${esc(olPushNote())}</p>` : ""}
    <div class="card">
      <h2>Hesap</h2>
      <p>Rumuz: <strong>${esc(ON.profile?.nick || profile?.nick || "Yok")}</strong></p>
      <p>E-posta: <strong>${esc(olSignedIn() ? ON.email : (account?.email ? "Giriş yapılmadı" : "Yok"))}</strong></p>
      <button type="button" class="btn peach" data-action="edit-profile">${olSignedIn() ? "Profili düzenle" : "Rumuzu değiştir"}</button>
      ${olSignedIn() ? `<button type="button" class="btn peach" data-action="ol-signout" data-testid="signout">Çıkış yap</button>` : `<button type="button" class="btn peach" data-action="ol-login">Giriş yap</button>`}
      <button type="button" class="text-btn" data-action="delete-account" data-testid="delete-account">Hesabımı sil</button>
    </div>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="back">Geri</button>
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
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
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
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
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
  </section>`;
}

function confirmHTML() {
  if (!state.confirm) return "";
  return `<div class="modal"><div class="card">
    <h2>${esc(state.confirm.title)}</h2>
    <p>${esc(state.confirm.body)}</p>
    <button type="button" class="btn" data-action="confirm-yes" data-testid="confirm-yes">${esc(state.confirm.yesLabel || "Evet")}</button>
    ${state.confirm.noLabel === "" ? "" : `<button type="button" class="btn peach" data-action="confirm-no" data-testid="confirm-no">${esc(state.confirm.noLabel || "Vazgeç")}</button>`}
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
  const friendNote = ON.pendingAuth && ON.pendingAuth.type !== "settings"
    ? `<p class="friend-note" data-testid="friend-note">Arkadaşlarınla oynamak için e-postanla giriş yap</p>`
    : "";
  return `<section class="screen" data-testid="signup">
    ${friendNote}
    <p class="eyebrow">Hesap</p>
    <h1>Hesap aç</h1>
    <p>Gerçek kişiyle oynamak için hesap gerekir. E-postana 6 haneli bir giriş kodu göndereceğiz. Şifre yok.</p>
    <form id="signup-form">
      <label for="email">E-posta</label>
      <input id="email" type="email" inputmode="email" autocomplete="off" maxlength="80" placeholder="ornek@posta.com" value="${esc(state.draftEmail || "")}">
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn" data-testid="send-code">Kod gönder</button>
    </form>
    <button type="button" class="btn peach" data-action="signup-apple" aria-disabled="true">Apple ile giriş · Yakında</button>
    <button type="button" class="btn peach" data-action="signup-google" aria-disabled="true">Google ile giriş · Yakında</button>
    <button type="button" class="text-btn" data-action="home">Vazgeç</button>
  </section>`;
}

function codeHTML() {
  return `<section class="screen" data-testid="code">
    <p class="eyebrow">E-posta</p>
    <h1>Kodu yaz</h1>
    <p><strong>${esc(state.draftEmail || "")}</strong> adresine 6 haneli bir kod gönderdik. Gelen kutunu, gelmediyse Gereksiz/Spam klasörünü kontrol et. Kod birkaç dakika içinde gelir.</p>
    <form id="code-form">
      <label for="code">6 rakam</label>
      <input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="000000" value="${esc(state.draftCode || "")}">
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn" data-testid="verify-code">Onayla</button>
    </form>
    <button type="button" class="text-btn" data-action="resend-code" data-testid="resend-code">Kodu yeniden gönder</button>
    <div class="nav-row">
      <button type="button" class="text-btn" data-action="signup-back">Geri</button>
      <button type="button" class="icon-btn home-btn" data-action="home-icon" data-testid="home-btn" aria-label="Ana sayfa" title="Ana sayfa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 11.2 12 3.6l9 7.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9.6V20h4.6v-5.4h3.6V20h4.6V9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
  </section>`;
}

function colorSwatches() {
  const current = state.draftColor || "mavi";
  const buttons = PLAYER_COLORS.map((item) => `<button type="button" class="swatch ${item.id === current ? "on" : ""}" data-action="pick-color" data-color="${item.id}" style="background:${item.hex}" aria-label="${esc(item.name)}" aria-pressed="${item.id === current}"></button>`).join("");
  return `<div class="swatches"><p>Rengin</p><div class="swatch-row">${buttons}</div></div>`;
}

function nickHTML() {
  const guest = state.profileSlot === 1;
  const nickLock = !guest && olSignedIn() && ON.nickNext ? `<p class="fine nick-lock" data-testid="nick-lock">Rumuzunu 30 günde bir değiştirebilirsin. Sonraki değişiklik: ${esc(nickTarih(String(ON.nickNext).slice(0, 10)))}.</p>` : "";
  return `<section class="screen" data-testid="nick">
    <p class="eyebrow">${guest ? "Oyuncu 2" : "Rumuz"}</p>
    <h1>Rumuzunu seç</h1>
    <p>3 ile 15 harf veya rakam. Boşluk yok. Bu ad oyunda görünür.</p>
    <form id="nick-form">
      <div class="nick-pick">
        <div class="nick-field">
          <label for="nick">Rumuz</label>
          <input id="nick" type="text" maxlength="15" autocomplete="off" value="${esc(state.draftNick || "")}">
        </div>
      </div>
      ${nickLock}
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn">Devam</button>
    </form>
    <button type="button" class="text-btn" data-action="profile-back">Vazgeç</button>
  </section>`;
}

function profileHTML() {
  const guest = state.profileSlot === 1;
  const rows = TRAITS.filter((trait) => !(trait.id === "yas" && olSignedIn() && state.profileSlot !== 1)).map((trait) => `<div class="field on">
      ${trait.type === "chips"
        ? `<span class="field-label" id="label-${trait.id}">${esc(fieldLabel(trait))}</span>`
        : `<label for="f-${trait.id}">${esc(fieldLabel(trait))}</label>`}
      ${fieldControl(trait, state.draftValues[trait.id] || "")}
    </div>`).join("");
  return `<section class="screen" data-testid="profile">
    ${state.profileReturn === "round" ? stageHTML(["Eşleşme"]) : ""}
    <p class="eyebrow">${guest ? "Oyuncu 2" : `<span class="nick-label nick-self">${esc(state.draftNick || "Rumuz")}</span>`}</p>
    <h1>${guest ? "Oyuncu 2 özellikleri" : "Özelliklerini yaz"}</h1>
    <p>Rumuzun: <strong>${esc(state.draftNick || "")}</strong>. Cinsiyet, yaş, şehir, medeni durum, ne aradığın, boy, kilo, burç, meslek ve kendini anlattığın cümle gerekli. Diğerleri isteğe bağlı. Doldurduğun her özellik oyunda bir kutu olur.</p>
    <form id="profile-form">
      ${olBirthFieldHTML()}
      ${rows}
      <div class="field">
        <span class="field-label">Fotoğraf (isteğe bağlı)</span>
        <p class="fine">Fotoğraf bu denemede yüklenmez.</p>
      </div>
      ${olBirthFieldHTML() ? "" : `<label class="check">
        <input type="checkbox" id="adult" ${state.draftAdult ? "checked" : ""}>
        <span>18 yaşından büyük olduğumu belirtiyorum. Bu bir kimlik doğrulaması değildir.</span>
      </label>`}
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
  const seconds = state.inputEnabled ? timeLeft() : timeLeft() || (state.mode === "online" && G?.gs?.game?.turn_seconds) || CONFIG.turnSeconds;
  const low = state.inputEnabled && seconds <= 10;
  const colors = keyColors(state.guesses);
  const keysOn = state.inputEnabled && !state.thinking;
  const typing = !state.players.some((player) => player.solved) && state.inputEnabled && left > 0;
  const boardRows = state.guesses.length + (typing ? 1 : 0);
  return `<section class="screen screen-game kb-bottom-mode" data-testid="game">
    <header class="playbar">
      <div class="play-people">
        ${playerChip(0)}
        ${playerChip(1)}
      </div>
      <div class="play-mid" aria-live="polite">${state.turnHint ? `<p class="turn-toast" role="status">${esc(state.turnHint)}</p>` : ""}${emojiBubblesHTML() || (state.mode === "online" && G?.gs?.game ? `<span class="play-mode" data-testid="play-mode">${esc(olModeShort(G.gs.game.turn_seconds))}</span>` : "")}</div>
      <div class="play-tools">
        <span class="guess-count">${left}/${state.budget}</span>
        <strong id="timer" class="timer ${low ? "low" : ""}" ${state.mode === "online" ? `title="${esc(olModeText(G?.gs?.game?.turn_seconds))}"` : ""}>${olTimerText(seconds)}</strong>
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
  return `<div class="nick-row ${index === 0 ? "nick-self" : "nick-other"} ${state.turn === index ? "turn-on" : "turn-off"}">
    <span class="nick-wrap">
      <button type="button" class="nick" data-action="open-traits" data-who="${index}"${colorAttr(player)}>${esc(shownName(player))}${index === 1 && state.mode === "online" && player.prevNick ? `<small class="nick-prev nick-prev-chip" data-testid="nick-prev">eski: ${esc(player.prevNick)}</small>` : ""}</button>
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
  arayis: ["Ne Arıyor", "Arı"],
  cumle: ["Cümlen", "Cümlen"],
};

function shortTrait(id, length) {
  const pair = SHORT_TRAIT[id];
  if (!pair) return traitLabel(id);
  return length >= 8 ? pair[1] : pair[0];
}

function shownName(player) {
  if (player?.ai) return aiLevelById(state.aiLevel).name;
  return player?.label || "";
}

function traitColumnHTML() {
  const groups = state.players.map((player, index) => {
    if (!player?.profile?.order?.length) return "";
    const opened = new Set(player.opened || []);
    const rows = player.profile.order.map((id, n) => {
      if (!isReqId(id)) return "";
      const open = opened.has(n);
      const value = String(player.profile.values?.[id] || "");
      const title = open ? `${traitLabel(id)}: ${value}` : (id === "?req" ? "Kapalı kutu" : traitLabel(id));
      const body = open
        ? `<span class="trait-copy"><b class="trait-cat">${esc(traitLabel(id))}</b><em class="trait-val">${esc(value)}</em></span>`
        : `<span>${esc(id === "?req" ? "Kutu " + (n + 1) : shortTrait(id, state.length))}</span>`;
      return `<button type="button" class="trait-box${open ? " open" : ""}" data-action="open-traits" data-who="${index}" title="${esc(title)}">
        <i class="mark" aria-hidden="true">${open ? "✓" : ""}</i>${body}
      </button>`;
    }).join("");
    return `<div class="trait-group"><h3 class="nick-label ${index === 0 ? "nick-self" : "nick-other"} ${state.turn === index ? "turn-on" : "turn-off"}">${esc(shownName(player))}${index === 1 && state.mode === "online" && player.prevNick ? `<small class="nick-prev" data-testid="nick-prev"> (eski: ${esc(player.prevNick)})</small>` : ""}</h3><div class="trait-list">${rows}</div></div>`;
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
      <div class="mascot reveal-cast" aria-hidden="true">
        <img class="reveal-maskot reveal-body" src="data:image/png;base64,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" alt="">
        <img class="reveal-grin" alt="" src="data:image/png;base64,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">
        <img class="reveal-brow" alt="" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASgAAAErCAYAAABtkx63AAADMUlEQVR4nO3cO4vUUBgG4FfREC9kCwsROy8gLFiJ2NjYWVjZ+VP8MbYiWGoldtuIiIgLFoKNFxAsJCJkD4trsbMgi+vsuJPNXJ6nmyRzvo+BvJzkJJMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAANCXI0M3AIugqpuVJCeT3E9SJXlQuvbFsF3NPwEFE6rq5mySN0nOTvC1r0lel6693U9Xi0lAwT5VdbOR7dnRQf0sXXt6CuMsPAEFY1R1s9XT0D9K1zY9jb0QBBTsoaqbd0mu9F2ndK3zcA9Hh24AZk1VN6ujWVPv4TSqt1XVzePDqDVvBBT8oaqbtSTrA5S+W9XNswHqzjRTSxip6uZ5klsDt3G+dO2XgXuYGWZQkKSqm6cZPpyS5PPQDcwSMyjIVFbqPiX5mGQjyWaSU0kuZLJnpXa8LF17/YD9LAQBxdL7z3B6WLr23gQ1ziV5n+3gGsvK3jY/AkutqptL2Q6O/ehK156YQs1vSc6MOeyGV2UEFEuuqpvvSVbGHdfHjGbMzG2zdO3xadecN26Ss+zGvbqy1tfl1mjcD3vsPtZHzXkjoFh2/7pke1K69mafxUvXXkzy6i+7fvVZd14IKJbd5T22Pypde+cwGihdey1J2bXZuRn3oCBV3awnWd35PNQK2q57Um9L114dog9gBo1W9IbuYavHf08AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGCZ/Qao5W8KBb4hcgAAAABJRU5ErkJggg==">
        <img class="reveal-wand" src="data:image/png;base64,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nAc+o+OV1SRRIM+qxNYTKMhdShRFJEkTTzzxFCb+0yfG7Ag9PQO7g6fIu9GwCqjJBx1rJk6eRLWnF+M9MR6MxWUe60qYUGbs2Jm8tH4rK5Zc1Y9v8iwdHdv779eLCDDMAsq7PCxYsABcQa3ejcGDy/GhoLkc4/KcppY2snrKPY8+QXD9c3adMUY9KJEBMKwCyljL8ccdC3lGrdqNz2sEV6WSGHp7Oqk0JTQ3l4nLFW5/ej3Y5LWfDaEnhNC9QwLLe093twJKpL/Fg92AN+vWpUvCxRf/iCVLbwfjWbtqOTap0NzSxqgJMyiXmwlVSGIwNrB58xZWLb2eL37hrLBq1Sp2331fKpUK55x7Vjj9tFM4aP/9MHHb2xqn8t4za87uO/gORURERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERERESkf/0/+plTA11Q6qgAAAAASUVORK5CYII=" alt="">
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

// v45: kutu seçiminde zorunlu kutular başlık ve simgeyle, isteğe bağlı kutuların hepsi "Sürpriz" olarak görünür.
const BOX_ICON_PATHS = {
  cinsiyet: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c1.2-4 4-6 7.5-6s6.3 2 7.5 6"/>',
  yas: '<path d="M4 20h16v-7H4z"/><path d="M4 13c1.5-2 3-2 4 0 1.5-2 3-2 4 0 1.5-2 3-2 4 0 1.5-2 3-2 4 0"/><path d="M12 9V6"/><path d="M10.8 4.5c.6-.8 1.8-.8 2.4 0"/>',
  sehir: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  medeni: '<circle cx="9" cy="13" r="5"/><circle cx="15" cy="13" r="5"/>',
  arayis: '<path d="M4 5h16v11h-9l-5 4v-4H4z"/><path d="M8 10.5h8"/>',
  boy: '<rect x="8" y="3" width="8" height="18" rx="1.5"/><path d="M8 7h3M8 11h4M8 15h3"/>',
  kilo: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M8 9a4.5 4.5 0 0 1 8 0"/><path d="M12 9l1.8-1.6"/>',
  meslek: '<rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5"/><path d="M3.5 12.5h17"/>',
  cocuk: '<circle cx="12" cy="6" r="3"/><path d="M7 20v-4a5 5 0 0 1 10 0v4"/><path d="M9.5 20v-3M14.5 20v-3"/>',
  burc: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.9l-5.3 2.8 1.1-5.9-4.3-4.1 5.9-.8z"/>',
  renk: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.6 0-.8.7-1.4 1.6-1.4H17a3.5 3.5 0 0 0 3.5-3.5c0-4.3-3.8-7.8-8.5-7.8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>',
  yemek: '<path d="M3.5 11h17a8.5 8.5 0 0 1-17 0z"/><path d="M9 7.5c0-1.5 1-1.5 1-3M13.5 7.5c0-1.5 1-1.5 1-3"/>',
  hobi: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c-3 3-3 14 0 17M12 3.5c3 3 3 14 0 17"/>',
  kitap: '<path d="M12 6c-2-1.5-5-2-8.5-1.5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5v-13C17 4 14 4.5 12 6z"/><path d="M12 6v13"/>',
  muzik: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  film: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 9.5h17M8 5v14M16 5v14"/>',
  cumle: '<path d="M4 6.5h16M4 11h16M4 15.5h10"/>',
  surpriz: '<rect x="4" y="10" width="16" height="10" rx="1.5"/><path d="M3 7h18v3H3z"/><path d="M12 7v13"/><path d="M12 7c-1.5-3.5-5.5-3-4.5-.8.6 1.2 3 1 4.5.8zM12 7c1.5-3.5 5.5-3 4.5-.8-.6 1.2-3 1-4.5.8z"/>',
};
function boxIcon(id) {
  const paths = BOX_ICON_PATHS[id] || BOX_ICON_PATHS.surpriz;
  return `<svg class="box-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

function boxesHTML() {
  const winner = state.boxPicker;
  const rival = state.players[1 - winner];
  const order = rival?.profile?.order || [];
  const opened = new Set(rival?.opened || []);
  const boxHTML = (id, index) => {
    if (opened.has(index)) {
      return `<div class="mini-box open"><span>${index + 1}</span><strong>${esc(traitLabel(id))}</strong><em>${esc(rival.profile.values[id])}</em></div>`;
    }
    const surprise = !isReqId(id);
    const name = surprise ? "Sürpriz" : (id === "?req" ? "Zorunlu kutu" : traitLabel(id));
    return `<button type="button" class="mini-box labeled${surprise ? " surprise" : ""}" data-action="pick-box" data-n="${index}" aria-label="${index + 1}. kutu: ${esc(name)}, kapalı"><span>${index + 1}</span>${boxIcon(surprise ? "surpriz" : id)}<strong class="box-name">${esc(name)}</strong><em class="box-state">Kapalı</em></button>`;
  };
  const entries = order.map((id, index) => ({ id, index }));
  const requiredBoxes = entries.filter((e) => isReqId(e.id)).map((e) => boxHTML(e.id, e.index)).join("");
  const optionalBoxes = entries.filter((e) => !isReqId(e.id)).map((e) => boxHTML(e.id, e.index)).join("");
  const boxes = `<h2 class="box-group-title">Zorunlu</h2><div class="box-row" data-group="required">${requiredBoxes}</div>`
    + (optionalBoxes ? `<h2 class="box-group-title">İsteğe bağlı</h2><div class="box-row" data-group="optional">${optionalBoxes}</div>` : "");
  return `<section class="screen" data-testid="boxes">
    ${stageHTML(["Eşleşme", `Tur ${state.round}`])}
    <p class="progress">${esc(progressLine(winner))}</p>
    <p class="lead">Tebrikler! Kelimeyi buldun. Rakibinin bir kutusunu seç ve aç.</p>
    ${boxes}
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
    <p class="eyebrow"><span class="nick-label ${player === state.players[0] ? "nick-self" : "nick-other"}">${esc(shownName(player))}</span></p>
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
  if (state.mode === "online") {
    const out = state.outcome?.online;
    if (out === "abandoned" || out === "blocked") return "Oyun bitti";
    if (mine === theirs) return "Berabere";
    return mine > theirs ? "Kazandın!" : `${state.players[1]?.label || "Rakibin"} kazandı!`;
  }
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
      <p class="score-name nick-label nick-self">${esc(shownName(left))}</p>
      ${boxProgress(0)}
      <div class="pills">${traitPills(left)}</div>
    </div>
    <div class="score-person">
      <p class="score-name nick-label nick-other">${esc(shownName(right))}</p>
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
  const initial = [...(shownName(player) || "?")][0] || "?";
  return `<article class="card person-card">
    <div class="person-head">
      <span class="avatar ${index === 0 ? "me" : "them"}">${esc(initial)}</span>
      <h2>${esc(aboutWhom(player.label))}${index === 1 && state.mode === "online" && player.prevNick ? `<small class="nick-prev" data-testid="nick-prev"> (eski: ${esc(player.prevNick)})</small>` : ""}</h2>
    </div>
    ${openedList(player)}
  </article>`;
}

// Phone verification is planned later for "Tanışmak ister misin?".
// This prototype does not send SMS or check a phone number.
function finaleHTML() {
  const ai = state.mode === "ai";
  const outcome = state.outcome;
  let extra = "";
  if (outcome?.matched) {
    extra = `<div class="card match-card" data-testid="matched">
      <h2>İkiniz de evet dediniz. Eşleştiniz.</h2>
      ${ai ? `<p class="ai-flag">Bu bir deneme. Yapay zekâ gerçek bir kişi değil.</p>` : ""}
      <p class="fine">Sohbette isim, fotoğraf, telefon ve şehir gösterilmez.</p>
      <button type="button" class="btn" data-action="open-chat" data-testid="open-chat">Sohbeti aç</button>
    </div>`;
  } else if (outcome?.asked) {
    extra = `<p class="banner" data-testid="nomatch">Eşleşme olmadı. Oyun sona erdi.</p>`;
  } else if (ai) {
    extra = `<p class="banner">Yapay zekâ gerçek bir kişi değil.</p>`;
  }
  const blockedNote = state.chat?.blocked ? `<p class="fine">${esc(shownName(state.players[1]))} engellendi.</p>` : "";
  return `<section class="screen" data-testid="finale">
    <h1>${esc(resultHeadline())}</h1>
    ${scoreLineHTML()}
    ${personCard(1)}
    ${extra}
    ${onlineFinaleExtra()}
    ${blockedNote}
    ${personCard(0)}
    <button type="button" class="btn" data-action="replay">Tekrar oyna</button>
    <button type="button" class="btn peach" data-action="home">Ana sayfa</button>
  </section>`;
}

// ---------- Eşleşme soruları ----------

function isReqId(id) {
  return id === "?req" || Boolean(traitById(id)?.required);
}

function isRequiredBox(player, index) {
  const id = player?.profile?.order?.[index];
  return Boolean(id && isReqId(id));
}

function requiredOpened(player) {
  return (player?.opened || []).filter((index) => isRequiredBox(player, index)).length;
}

function requiredTotal(player) {
  return (player?.profile?.order || []).filter((id) => isReqId(id)).length;
}

// v43: isteğe bağlı kutular da ilk turdan itibaren seçilebilir.
// Tanışma soruları yalnızca zorunlu kutu sayısına göre gelir (5 ve 10).
function boxAllowed(player, index) {
  return Boolean(player?.profile?.order?.[index]) && !(player.opened || []).includes(index);
}

function allowedClosed(player) {
  return closedBoxIndexes(player).filter((index) => boxAllowed(player, index));
}

// Sayım, kutuları en çok açılmış tarafa göre yapılır (bütün kutular açılınca biten eski kuralla aynı).
function mostRequiredOpened() {
  return Math.max(0, ...state.players.map((player) => requiredOpened(player)));
}

function anyRequiredAllOpen() {
  return state.players.some((player) => requiredTotal(player) > 0 && requiredOpened(player) >= requiredTotal(player));
}

// finishedRounds: biten turların sayısı (bir tur az önce bittiyse state.round). Bilinmiyorsa 0: yalnızca kutu sayısına bakılır.
function pendingQuestion(finishedRounds = 0) {
  if (state.matchStage === 0 && (mostRequiredOpened() >= MEET_FIRST_AT || finishedRounds >= MEET_FIRST_ROUND)) return { kind: "meet", step: 1 };
  if (state.matchStage <= 1 && (anyRequiredAllOpen() || finishedRounds >= MEET_SECOND_ROUND)) {
    return { kind: "meet", step: 2 };
  }
  if (state.matchStage === 2 && state.optionalOpen && allBoxesOpened()) return { kind: "meet", step: 3 };
  return null;
}

function askQuestion(question) {
  clearTimer();
  state.inputEnabled = false;
  if (question.kind === "meet") state.matchStage = Math.max(state.matchStage, question.step);
  state.question = { ...question, answers: [null, null], aiPick: question.kind === "meet" ? "rastgele" : "evet" };
  if (state.mode === "human") {
    showPass({
      player: 0,
      next: "question",
      title: state.players[0].label,
      body: "Telefonu ona ver. Cevap gizli kalır.",
      button: `${state.players[0].label} hazır`,
    });
    render();
    return;
  }
  state.askPlayer = 0;
  state.screen = "question";
  render();
}

function afterReveal() {
  const question = pendingQuestion(state.round);
  if (question) {
    askQuestion(question);
    return;
  }
  showRound();
}

const QUESTION_TEXT = {
  meet: {
    title: "Tanışmak ister misin?",
    body: "İkiniz de evet derseniz eşleşirsiniz. Cevabın, diğeri seçene kadar gizli kalır.",
  },
  continue: {
    title: "Oyuna devam etmek istiyor musunuz?",
    body: "Bu sefer eşleşme olmadı. İkiniz de evet derseniz oyun sürer. 10. tur bitince ya da zorunlu kutuların hepsi açılınca aynı soru yeniden gelir.",
  },
  warn: {
    title: "Eşleşme olmadığı için oyun sona erecektir. Devam etmek istiyor musunuz?",
    body: "İkiniz de evet derseniz oyun isteğe bağlı kutularla sürer. Hepsi açılınca son bir kez “Tanışmak ister misin?” sorulur.",
  },
};

function questionStage(question) {
  if (question.kind !== "meet") return question.kind === "continue" ? "Devam" : "Son şans";
  if (question.step === 1) return mostRequiredOpened() >= MEET_FIRST_AT ? `${MEET_FIRST_AT} zorunlu kutu açıldı` : `${MEET_FIRST_ROUND}. tur bitti`;
  if (question.step === 2) return anyRequiredAllOpen() ? "Zorunlu kutular açıldı" : `${MEET_SECOND_ROUND}. tur bitti`;
  return "Son soru";
}

function questionHTML() {
  const question = state.question;
  if (!question) return "";
  const text = QUESTION_TEXT[question.kind];
  const player = state.players[state.askPlayer];
  const ai = state.mode === "ai";
  const picks = [["rastgele", "Rastgele"], ["evet", "Evet"], ["hayir", "Hayır"]];
  const aiCard = ai ? `<div class="card ai-test" data-testid="ai-pick">
      <p class="ai-flag">Deneme: rakibin yapay zekâ, gerçek bir kişi değil.</p>
      <p class="fine">Yapay zekâ bu soruya ne desin?</p>
      <div class="chips">${picks.map(([id, label]) => `<button type="button" class="chip ${question.aiPick === id ? "on" : ""}" data-action="ai-pick" data-pick="${id}" aria-pressed="${question.aiPick === id}">${label}</button>`).join("")}</div>
    </div>` : "";
  return `<section class="screen" data-testid="question" data-kind="${question.kind}" data-step="${question.step}">
    ${stageHTML(["Eşleşme", `Tur ${state.round}`, questionStage(question)])}
    <p class="eyebrow"><span class="nick-label ${player === state.players[0] ? "nick-self" : "nick-other"}">${esc(shownName(player))}</span></p>
    <div class="card ask-card">
      <h2 class="ask-title">${esc(text.title)}</h2>
      <p>${esc(text.body)}</p>
      <p class="progress" data-testid="q-progress">${esc(questionProgress(state.askPlayer))}</p>
      <button type="button" class="btn" data-action="answer" data-yes="1" data-testid="answer-yes">Evet</button>
      <button type="button" class="btn peach" data-action="answer" data-yes="0" data-testid="answer-no">Hayır</button>
    </div>
    ${aiCard}
  </section>`;
}

// Soru ekranında sayaç zorunlu kutuları gösterir (oyundaki 17'lik sayaç aynı kalır).
function questionProgress(viewer) {
  const you = state.mode === "ai" ? state.players[1] : state.players[1 - viewer];
  const rival = state.mode === "ai" ? state.players[0] : state.players[viewer];
  const req = (player) => `${requiredOpened(player)}/${requiredTotal(player)}`;
  let line = `Açılan zorunlu kutular: Sen ${req(you)} · Rakip ${req(rival)}`;
  const anyOptional = state.players.some((player) => openedCount(player) > requiredOpened(player));
  if (state.optionalOpen || anyOptional) {
    const opt = (player) => `${openedCount(player) - requiredOpened(player)}/${boxTotal(player) - requiredTotal(player)}`;
    line += ` · İsteğe bağlı: Sen ${opt(you)} · Rakip ${opt(rival)}`;
  }
  return line;
}

function aiAnswer(question) {
  if (question.aiPick === "evet") return true;
  if (question.aiPick === "hayir") return false;
  return Math.random() < (question.kind === "meet" ? 0.5 : 0.8);
}

function endWithOutcome(outcome) {
  state.question = null;
  state.outcome = outcome;
  state.chat = null;
  finishMatch();
}

function onAnswer(yes) {
  const question = state.question;
  if (!question || state.screen !== "question") return;
  question.answers[state.askPlayer] = yes;
  if (state.mode === "human" && state.askPlayer === 0) {
    showPass({
      player: 1,
      next: "question",
      title: state.players[1].label,
      body: "Telefonu ona ver. Aynı soru ona da sorulacak.",
      button: `${state.players[1].label} hazır`,
    });
    render();
    return;
  }
  if (state.mode === "ai") question.answers[1] = aiAnswer(question);
  resolveQuestion(question);
}

function resolveQuestion(question) {
  const both = question.answers[0] === true && question.answers[1] === true;
  if (question.kind === "meet") {
    if (both) {
      endWithOutcome({ asked: true, matched: true });
      return;
    }
    if (question.step === 1) askQuestion({ kind: "continue", step: 1 });
    else if (question.step === 2) askQuestion({ kind: "warn", step: 2 });
    else endWithOutcome({ asked: true, matched: false });
    return;
  }
  if (!both) {
    endWithOutcome({ asked: true, matched: false });
    return;
  }
  state.question = null;
  if (question.kind === "warn") {
    state.optionalOpen = true;
    const next = pendingQuestion(state.round);
    if (next) {
      askQuestion(next);
      return;
    }
  }
  state.round += 1;
  startRound();
}

function resetMatchFlow() {
  state.ended = false;
  state.chatReturn = null;
  state.matchStage = 0;
  state.optionalOpen = false;
  state.question = null;
  state.outcome = null;
  state.chat = null;
}

// ---------- Sohbet ----------

function openChat() {
  if (!state.outcome?.matched) return;
  if (!state.chat) state.chat = { messages: [], warning: "", strikes: 0, mutedUntil: 0, draft: "", serial: 0, menu: false, blocked: false, reported: false };
  state.chat.menu = false;
  state.screen = "chat";
  render();
  scrollChat();
}

function scrollChat() {
  const list = document.querySelector(".chat-list");
  if (list) list.scrollTop = list.scrollHeight;
}

function chatMutedLeft() {
  const left = Math.ceil(((state.chat?.mutedUntil || 0) - Date.now()) / 1000);
  return Math.max(0, left);
}

let chatMuteTimer = null;
function armChatMute() {
  clearInterval(chatMuteTimer);
  chatMuteTimer = setInterval(() => {
    if (state.screen !== "chat" || !state.chat) {
      clearInterval(chatMuteTimer);
      return;
    }
    const left = chatMutedLeft();
    const el = document.getElementById("chat-mute-left");
    if (el) el.textContent = String(left);
    if (left <= 0) {
      clearInterval(chatMuteTimer);
      state.chat.warning = "";
      render();
    }
  }, 500);
}

function chatHTML() {
  const chat = state.chat;
  const rival = state.players[1];
  const ai = Boolean(rival?.ai);
  const muted = chatMutedLeft();
  const messages = chat.messages.map((msg) => `<li class="chat-msg ${msg.mine ? "mine" : "theirs"}">
      ${msg.mine ? "" : `<span class="chat-who">${ai ? "Yapay zekâ" : esc(shownName(rival))}</span>`}
      <p>${esc(msg.text)}</p>
    </li>`).join("");
  const menu = chat.menu ? `<div class="chat-menu card" role="menu">
      <button type="button" class="btn peach" data-action="chat-block">Engelle</button>
      <button type="button" class="btn peach" data-action="chat-report">Şikâyet et</button>
      <button type="button" class="btn ghost" data-action="chat-menu">Vazgeç</button>
    </div>` : "";
  const locked = muted > 0 || chat.blocked;
  return `<section class="screen chat-screen" data-testid="chat">
    <header class="chat-head">
      <button type="button" class="icon-btn" data-action="chat-close" aria-label="Sohbeti kapat">×</button>
      <div class="chat-title">
        <h1 class="chat-nick">${esc(shownName(rival))}${state.mode === "online" && rival?.prevNick ? `<small class="nick-prev" data-testid="nick-prev"> (eski: ${esc(rival.prevNick)})</small>` : ""}</h1>
        ${ai ? `<p class="ai-flag">Yapay zekâ · gerçek kişi değil</p>` : ""}
      </div>
      <button type="button" class="icon-btn" data-action="chat-menu" aria-label="Seçenekler" aria-expanded="${chat.menu}">⋯</button>
    </header>
    ${menu}
    <ul class="chat-list" data-testid="chat-list">
      ${messages || `<li class="chat-empty fine">İlk mesajı sen yaz. Telefon, e-posta ve benzeri iletişim bilgileri gönderilemez.</li>`}
    </ul>
    ${chat.warning ? `<p class="chat-warn" role="alert" data-testid="chat-warn">${esc(chat.warning)}${muted > 0 ? ` <span id="chat-mute-left">${muted}</span> sn` : ""}</p>` : ""}
    <form id="chat-form" class="chat-form" autocomplete="off">
      <input id="chat-input" type="text" maxlength="300" placeholder="${locked ? "Sohbet şu an kapalı" : "Mesaj yaz"}" ${locked ? "disabled" : ""} value="${esc(chat.draft)}" aria-label="Mesaj" />
      <button type="submit" class="btn chat-send" ${locked ? "disabled" : ""}>Gönder</button>
    </form>
    ${chat.blocked ? "" : `<button type="button" class="btn ghost chat-replay" data-action="chat-replay" data-testid="chat-replay">Tekrar oyna</button>`}
  </section>`;
}

function onChatSend(event) {
  event.preventDefault();
  const chat = state.chat;
  if (!chat || chat.blocked || chatMutedLeft() > 0) return;
  const input = document.getElementById("chat-input");
  const text = String(input?.value || "").trim();
  const verdict = checkMessage(text);
  if (verdict === "empty") return;
  if (verdict === "abuse") {
    chat.strikes += 1;
    chat.draft = "";
    if (chat.strikes >= 2) {
      chat.mutedUntil = Date.now() + CHAT_MUTE_SECONDS * 1000;
      chat.warning = "Kurallara uymayan mesajı tekrar yazdın. Sohbetin bir süre kapalı:";
      chat.strikes = 0;
      render();
      armChatMute();
      return;
    }
    chat.warning = "Bu mesaj gönderilmedi. Küfür, taciz, saldırı ve cinsel içerik yasak.";
    render();
    document.getElementById("chat-input")?.focus({ preventScroll: true });
    return;
  }
  if (verdict === "contact") {
    chat.draft = "";
    chat.warning = "Bu mesaj gönderilmedi. Telefon, e-posta, iletişim bilgisi, buluşma ve flört içerikli mesajlar şimdilik gönderilemez.";
    render();
    document.getElementById("chat-input")?.focus({ preventScroll: true });
    return;
  }
  if (state.mode === "online") {
    olChatSend(text);
    return;
  }
  chat.warning = "";
  chat.draft = "";
  chat.messages.push({ mine: true, text });
  render();
  scrollChat();
  document.getElementById("chat-input")?.focus({ preventScroll: true });
  if (state.players[1]?.ai) {
    const serial = chat.serial++;
    const token = state.token;
    setTimeout(() => {
      if (state.token !== token || state.chat !== chat || chat.blocked) return;
      chat.messages.push({ mine: false, text: aiReply(text, serial) });
      if (state.screen === "chat") {
        const draft = document.getElementById("chat-input")?.value || "";
        chat.draft = draft;
        render();
        scrollChat();
      }
    }, 700);
  }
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
  if (state.mode === "online") {
    return `<div class="modal"><div class="card">
    <h2>Oyundan çıkılsın mı?</h2>
    <p>Oyun sürer ve Oyunlar listesinde kalır. Sıra sana gelince süren işler, 3 kez üst üste süren dolarsa oyun biter.</p>
    <button type="button" class="btn" data-action="ol-away" data-testid="ol-away">Listeye dön</button>
    <button type="button" class="btn peach" data-action="ol-leave" data-testid="ol-leave">Oyunu bırak</button>
    <button type="button" class="text-btn" data-action="quit-no">Vazgeç</button>
  </div></div>`;
  }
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
    if (player.ai && state.players[0]?.profile?.order?.length) {
      const mine = new Set(state.players[0].profile.order);
      player.profile.order = player.profile.order.filter((id) => mine.has(id));
    }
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
  if (state.mode !== "ai" && state.mode !== "human") return;
  if (!state.gameId) state.gameId = `g${Date.now()}`;
  syncRecord();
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
    const question = pendingQuestion(state.round);
    if (question) {
      askQuestion(question);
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
    const closed = allowedClosed(state.players[1 - winner]);
    if (closed.length === 0) {
      afterReveal();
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
  if (state.mode === "online") {
    olSubmit();
    return;
  }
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
  if (state.mode === "online") return;
  clearTimer();
  if (state.screen !== "game" || !state.inputEnabled) return;
  commitTimeout(state);
  afterGuess();
}

function onPassGuess() {
  if (state.confirmQuit || !state.inputEnabled || state.screen !== "game" || state.thinking) return;
  if (state.mode === "online") {
    olPass();
    return;
  }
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
  state.ended = true;
  clearTimer();
  state.inputEnabled = false;
  state.finalePhase = "done";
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
  state.gameId = null;
  resetMatchFlow();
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
  if (G) olCloseGame();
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
  state.gameId = null;
  resetMatchFlow();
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
  if (olSignedIn() && state.profileSlot !== 1) {
    const birth = ON.profile?.birth_date || String(document.getElementById("f-dogum")?.value || "").trim();
    state.draftBirth = birth;
    const age = olAgeOf(birth);
    if (age >= 18 && age <= 120) draft.values.yas = String(Math.min(99, age));
    else {
      state.notice = age >= 0 && age < 18 ? "Oyuna yalnızca 18 yaşından büyükler katılabilir." : "Doğum tarihini seç.";
      const notice = document.getElementById("form-notice");
      if (notice) notice.textContent = state.notice;
      return;
    }
  }
  const notice = document.getElementById("form-notice");
  const nick = checkNick(state.draftNick, nickTakenList());
  if (nick.error) {
    state.notice = nick.error === "Bu rumuz alınmış, başka bir tane dene." && olSignedIn() ? "Bu rumuz kullanılamaz." : nick.error;
    state.screen = "nick";
    render();
    return;
  }
  const result = normalizeProfile(draft);
  if (result.error) {
    state.notice = result.error === "Bu rumuz alınmış, başka bir tane dene." && olSignedIn() ? "Bu rumuz kullanılamaz." : result.error;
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
  if (olSignedIn()) {
    olSaveProfile(result.profile);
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

async function olLoadNickStatus() {
  if (!olSignedIn()) { ON.nickNext = null; return; }
  const st = await rumuzDurumu();
  ON.nickNext = st?.nextAt || null;
  if (state.screen === "nick") render();
}

function onEditProfile() {
  olLoadNickStatus();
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
  state.gameId = null;
  resetMatchFlow();
  if (mode === "human" && !olSignedIn()) {
    olNeedAuth({ type: "human" });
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
  if (pass.next === "question") {
    state.askPlayer = pass.player;
    state.screen = "question";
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
    state.notice = result.error === "Bu rumuz alınmış, başka bir tane dene." && olSignedIn() ? "Bu rumuz kullanılamaz." : result.error;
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
  olSendCode(email);
}

async function olSendCode(email) {
  if (!sunucuHazir()) {
    state.notice = "Sunucu bağlantısı henüz ayarlı değil.";
    render();
    return;
  }
  const wait = Math.ceil((ON.codeSentAt + 60000 - Date.now()) / 1000);
  if (state.screen === "code" && wait > 0) {
    state.notice = "Yeni kod için " + wait + " saniye bekle.";
    render();
    return;
  }
  if (ON.busy) return;
  ON.busy = true;
  state.notice = "Kod gönderiliyor…";
  render();
  try {
    await kodGonder(email.toLowerCase());
    ON.codeSentAt = Date.now();
    state.draftCode = "";
    state.notice = state.screen === "code" ? "Yeni kod gönderildi." : "";
    state.screen = "code";
  } catch (error) {
    state.notice = hataMetni(error);
  } finally {
    ON.busy = false;
  }
  render();
}

async function onSignupCode(event) {
  event.preventDefault();
  const code = (document.getElementById("code")?.value || "").replace(/\D/g, "");
  state.draftCode = code;
  const say = (text) => {
    state.notice = text;
    const notice = document.getElementById("form-notice");
    if (notice) notice.textContent = text;
  };
  if (code.length < 6) {
    say("Kodu eksiksiz yaz.");
    return;
  }
  if (ON.busy) return;
  ON.busy = true;
  say("Kontrol ediliyor…");
  try {
    const session = await koduOnayla(String(state.draftEmail || "").toLowerCase(), code);
    await olLoadMe(session);
    if (ON.profile?.deleted_at) {
      await cikisYap();
      ON.uid = null;
      ON.busy = false;
      say("Bu hesap silindi. Yeni hesap için başka bir e-posta kullan.");
      return;
    }
    baglantiKaydi("login");
    olLoadGames();
  } catch (error) {
    ON.busy = false;
    say(hataMetni(error));
    return;
  }
  ON.busy = false;
  state.notice = "";
  olAfterAuth();
}

function mockProvider(method) {
  state.notice = (method === "apple" ? "Apple" : "Google") + " ile giriş yakında. Şimdilik e-postayla giriş yap.";
  render();
}

function onEmoji(emoji) {
  if (state.mode === "online") {
    olEmoji(emoji);
    return;
  }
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
  if (olSignedIn()) {
    state.draftInvite = result.nick;
    if (ON.profile && result.nick.toLocaleLowerCase("tr-TR") === ON.profile.nick.toLocaleLowerCase("tr-TR")) {
      state.notice = "Kendini davet edemezsin.";
      render();
      return;
    }
    olSendInvite(result.nick);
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
    status: "invite",
    dir: "out",
    updatedAt: Date.now(),
  });
  saveGames(games.slice(0, GAMES_KEEP));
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
    if (!olSignedIn()) {
      olNeedAuth({ type: "invite" });
      return;
    }
    if (!ON.profileOk) {
      ON.pendingAuth = { type: "invite" };
      olAfterAuth();
      return;
    }
    state.screen = "invite";
  } else if (pending.type === "join") {
    state.pendingMode = "invite";
    state.screen = "soon";
  }
  render();
}

function onConfirmYes() {
  const confirmData = state.confirm || {};
  if (confirmData.kind === "ol-rematch") {
    state.confirm = null;
    const rec = ON.games.find((game) => "srv:" + game.id === confirmData.id);
    if (rec) olRematchFrom(rec);
    return;
  }
  const kind = state.confirm?.kind;
  const pending = state.pendingHuman;
  state.confirm = null;
  state.pendingHuman = null;
  if (kind === "share") {
    saveShareConsent();
    beginHumanGame(pending);
    return;
  }
  if (kind === "info") {
    render();
    return;
  }
  if (kind === "push-ask") {
    render();
    olEnablePush();
    return;
  }
  if (kind === "delete" && olSignedIn()) {
    olDeleteAccount().then((ok) => {
      if (!ok) return;
      for (const key of ["oyunAdi.profile.v1", "oyunAdi.account.v1", "oyunAdi.games.v1", "oyunAdi.blocks.v1", "lafola.shareConsent.v1"]) localStorage.removeItem(key);
      goHome();
      state.confirm = { kind: "info", title: "Hesabın silindi", body: "Rumuzun ve profilin hemen gizlendi. Kalan veriler 30 gün içinde tamamen silinir." };
      render();
    });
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
  if (kind === "chat-block" && state.chat && state.mode === "online") {
    const rivalId = state.players[1]?.userId;
    state.chat.blocked = true;
    state.chat.menu = false;
    if (rivalId) engelle(rivalId).catch(() => {});
    olLeaveScreen();
    return;
  }
  if (kind === "chat-report" && state.chat && state.mode === "online") {
    const rivalId = state.players[1]?.userId;
    state.chat.menu = false;
    state.chat.reported = true;
    state.chat.warning = "Şikâyetin alındı. İnceleyeceğiz.";
    if (rivalId) sikayetEt(rivalId, G?.id, G?.chatId, "sohbet").catch(() => { state.chat.warning = "Şikâyet gönderilemedi. Biraz sonra yeniden dene."; render(); });
    render();
    return;
  }
  if (kind === "rematch" && state.mode === "online") {
    olRematch();
    return;
  }
  if (kind === "chat-block" && state.chat) {
    state.chat.blocked = true;
    state.chat.menu = false;
    const name = state.players[1]?.label;
    if (name && !state.players[1]?.ai) {
      const blocks = loadBlocks();
      if (!blocks.includes(name)) blocks.push(name);
      saveBlocks(blocks);
    }
    clearInterval(chatMuteTimer);
    syncRecord();
    markRivalBlocked(rivalKeyOf(state.players[1]));
    state.screen = state.chatReturn === "games" ? "games" : "finale";
    render();
    return;
  }
  if (kind === "rematch" || kind === "rematch-saved") {
    onRematchYes(kind === "rematch-saved" ? confirmData.id : null);
    return;
  }
  if (kind === "rematch-accept") {
    acceptRematch();
    return;
  }
  if ((kind === "invite-reject" || kind === "invite-cancel") && String(confirmData.id).startsWith("srv:")) {
    olRespond(confirmData.id, false);
    return;
  }
  if (kind === "invite-reject" || kind === "invite-cancel") {
    saveGames(loadGames().filter((item) => item.id !== confirmData.id));
    render();
    return;
  }
  if (kind === "chat-report" && state.chat) {
    state.chat.reported = true;
    state.chat.menu = false;
    state.chat.warning = "Şikâyetin alındı. Bu denemede bir yere gönderilmez.";
    render();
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
  if (state.confirmQuit && action !== "quit-yes" && action !== "quit-no" && action !== "ol-away" && action !== "ol-leave") return;
  if (action === "key") onKeyAction(el.dataset.key);
  else if (action === "pass-guess") onPassGuess();
  else if (action === "clear-row") clearRow();
  else if (action === "emoji") onEmoji(el.dataset.emoji);
  else if (action === "mode") onMode(el.dataset.mode);
  else if (action === "home") goHomeNav();
  else if (action === "home-icon") {
    if (["game", "boxes", "reveal", "round", "question", "solve", "continue", "pass"].includes(state.screen) && state.mode) { state.confirmQuit = true; render(); }
    else goHomeNav();
  }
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
  else if (action === "pick-box" && state.mode === "online") olPickBox(Number(el.dataset.n));
  else if (action === "ol-away") olLeaveScreen();
  else if (action === "ol-leave") {
    state.confirmQuit = false;
    olLeaveGame();
  } else if (action === "ol-signout") olSignOut();
  else if (action === "ol-login") olNeedAuth({ type: state.screen === "settings" ? "settings" : "games" });
  else if (action === "resend-code") {
    if (state.draftEmail) olSendCode(state.draftEmail);
  } else if (action === "invite-mode") {
    state.draftInvite = document.getElementById("invite-nick")?.value || state.draftInvite || "";
    state.inviteSeconds = Number(el.dataset.s) || 60;
    render();
  } else if (action === "set-push") {
    olTogglePush(Boolean(el.checked));
  } else if (action === "invite-len") {
    state.draftInvite = document.getElementById("invite-nick")?.value || state.draftInvite || "";
    state.inviteLength = Number(el.dataset.n) || 5;
    render();
  } else if (action === "ol-rematch") {
    const rec = ON.games.find((game) => "srv:" + game.id === el.dataset.id);
    if (!rec) return;
    state.confirm = { kind: "ol-rematch", id: el.dataset.id, title: "Tekrar oynamak ister misin?", body: rec.rivalNick + " kişisine yeni davet gider.", noLabel: "Vazgeç" };
    render();
  }
  else if (action === "pick-box") {
    const rivalPlayer = state.players[1 - state.boxPicker];
    if (!boxAllowed(rivalPlayer, Number(el.dataset.n))) return;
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
  } else if (action === "replay") {
    if (state.mode === "online") {
      state.confirm = { kind: "rematch", title: "Tekrar oynamak ister misin?", body: (state.players[1]?.label || "Rakibine") + " kişisine yeni davet gider.", noLabel: "Vazgeç" };
      render();
    } else replay();
  }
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
    state.gamesTabPicked = false;
    state.gamesTab = olRecords().some((game) => game.status === "invite" && game.dir === "in") && !olRecords().some((game) => game.yourTurn) ? "davet" : "aktif";
    olLoadGames();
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
    if ((mode === "random" || mode === "invite") && !olSignedIn()) {
      olNeedAuth({ type: mode });
      return;
    }
    if ((mode === "random" || mode === "invite") && !loadShareConsent()) {
      askShareConsent({ type: mode === "invite" ? "invite" : "random" });
      return;
    }
    state.pendingMode = mode;
    if (mode === "invite") {
      if (!olSignedIn()) {
        olNeedAuth({ type: "invite" });
        return;
      }
      if (!ON.profileOk) {
        ON.pendingAuth = { type: "invite" };
        olAfterAuth();
        return;
      }
      state.notice = "";
      state.screen = "invite";
      render();
    } else if (mode === "fast" && !olSignedIn()) {
      olNeedAuth({ type: "fast" });
      return;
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
    if (String(el.dataset.id).startsWith("srv:")) {
      olOpenGame(String(el.dataset.id).slice(4));
      return;
    }
    if (game?.mode === "invite" && !olSignedIn()) {
      olNeedAuth({ type: "games" });
      return;
    }
    if (game?.mode === "invite" && !loadShareConsent()) {
      askShareConsent({ type: "join" });
      return;
    }
    if (game && (game.mode === "ai" || game.mode === "human") && game.snap) resumeGame(game);
    else if (game && (game.mode === "ai" || game.mode === "human")) onMode(game.mode);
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
    const declined = state.confirm?.kind === "rematch-accept";
    state.pendingHuman = null;
    state.confirm = null;
    if (declined) declineRematch();
    render();
  } else if (action === "confirm-yes") onConfirmYes();
  else if (action === "solve-next") onSolveNext();
  else if (action === "reveal-next" || action === "skip-reveal") {
    stopBox();
    state.revealToken += 1;
    clearTimeout(revealTimer);
    clearDust();
    if (state.mode === "online") olAfterReveal();
    else afterReveal();
  } else if (action === "answer") {
    if (state.mode === "online") olAnswer(el.dataset.yes === "1");
    else onAnswer(el.dataset.yes === "1");
  }
  else if (action === "ai-pick") {
    if (state.question && ["rastgele", "evet", "hayir"].includes(el.dataset.pick)) {
      state.question.aiPick = el.dataset.pick;
      render();
    }
  } else if (action === "open-chat") {
    if (state.mode === "online") olOpenChat();
    else openChat();
  }
  else if (action === "chat-menu") {
    if (!state.chat) return;
    state.chat.draft = document.getElementById("chat-input")?.value || "";
    state.chat.menu = !state.chat.menu;
    render();
  } else if (action === "chat-close") {
    if (state.chat) state.chat.draft = document.getElementById("chat-input")?.value || "";
    clearInterval(chatMuteTimer);
    if (state.mode === "online" && G?.fromList) {
      olLeaveScreen();
      return;
    }
    state.screen = state.chatReturn === "games" ? "games" : "finale";
    if (state.screen === "games") state.gamesTab = "biten";
    render();
  } else if (action === "chat-replay") {
    if (!state.chat || state.chat.blocked) return;
    state.chat.draft = document.getElementById("chat-input")?.value || "";
    state.chat.menu = false;
    state.confirm = { kind: "rematch", title: "Tekrar oynamak ister misin?", body: rematchBody(), noLabel: "Vazgeç" };
    render();
  } else if (action === "games-tab") {
    if (["aktif", "biten", "davet"].includes(el.dataset.tab)) { state.gamesTab = el.dataset.tab; state.gamesTabPicked = true; }
    render();
  } else if (action === "saved-chat") {
    if (String(el.dataset.id).startsWith("srv:")) olOpenSavedChat(String(el.dataset.id).slice(4));
    else openSavedChat(el.dataset.id);
  }
  else if (action === "saved-rematch") {
    const rec = loadGames().find((item) => item.id === el.dataset.id);
    if (!rec || !canRematch(rec)) return;
    state.confirm = { kind: "rematch-saved", id: rec.id, title: "Tekrar oynamak ister misin?", body: rematchBody(rec), noLabel: "Vazgeç" };
    render();
  } else if (action === "invite-accept") {
    if (String(el.dataset.id).startsWith("srv:")) olRespond(el.dataset.id, true);
    else acceptInvite(el.dataset.id);
  }
  else if (action === "invite-reject") {
    state.confirm = { kind: "invite-reject", id: el.dataset.id, title: "Davet reddedilsin mi?", body: "Davet listeden kalkar.", noLabel: "Vazgeç" };
    render();
  } else if (action === "invite-cancel") {
    state.confirm = { kind: "invite-cancel", id: el.dataset.id, title: "Davet geri alınsın mı?", body: "Davet listeden kalkar.", noLabel: "Vazgeç" };
    render();
  } else if (action === "chat-block") {
    state.confirm = { kind: "chat-block", title: "Engellensin mi?", body: "Sohbet kapanır ve bu kişi bir daha eşleşmez." };
    render();
  } else if (action === "chat-report") {
    state.confirm = { kind: "chat-report", title: "Şikâyet edilsin mi?", body: state.mode === "online" ? "Şikâyetin Laf Olur'a gönderilir ve incelenir. Karşı taraf kimin şikâyet ettiğini görmez." : "Bu bir deneme sohbeti. Şikâyet bir yere gönderilmez." };
    render();
  } else if (action === "ask-quit") {
    state.confirmQuit = true;
    render();
  } else if (action === "quit-no") {
    state.confirmQuit = false;
    render();
  } else if (action === "quit-yes") {
    if (state.mode === "online") olLeaveScreen();
    else goHome();
  }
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
  else if (event.target.id === "chat-form") onChatSend(event);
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
    const response = await fetch("./data/words.json?v=42");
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
    get online() {
      return { ON, G };
    },
  };
  olInit();
}

// =====================================================================
// v51: Gerçek iki kişilik oyun (Supabase). Sunucu kuralları denetler, gizli kelime tur bitmeden gelmez.
// =====================================================================
const ON = {
  ready: false, uid: null, email: "", profile: null, traits: [], profileOk: false,
  games: [], gamesAt: 0, gamesBusy: false, gamesErr: "", rt: "", waitInvite: null,
  pendingAuth: null, codeSentAt: 0, busy: false, unread: new Set(),
};
let G = null; // açık sunucu oyunu
let olPollTimer = 0;
let olRefreshTimer = 0;
let olClockTimer = 0;
let olGamesTimer = 0;
const OL_ACTIVE_KEY = "lafolur.aktifOyun.v1";

function olSignedIn() {
  return Boolean(ON.uid);
}

function olProfileToLocal() {
  if (!ON.profile) return null;
  const values = {};
  const order = [];
  for (const row of ON.traits) {
    values[row.trait_id] = row.value;
    order.push(row.trait_id);
  }
  return { nick: ON.profile.nick, order, values, adult: true };
}

function olReqTraitsOk() {
  const have = new Set(ON.traits.map((row) => row.trait_id));
  return TRAITS.filter((trait) => trait.required).every((trait) => have.has(trait.id));
}

async function olLoadMe(session) {
  ON.uid = session?.user?.id || null;
  ON.email = session?.user?.email || "";
  ON.profile = null;
  ON.traits = [];
  ON.profileOk = false;
  if (!ON.uid) return;
  const mine = await profilim(ON.uid);
  ON.profile = mine.profile;
  ON.traits = mine.traits;
  ON.profileOk = Boolean(ON.profile && !ON.profile.deleted_at && ON.profile.share_consent_at && olReqTraitsOk());
  if (ON.profile && !ON.profile.deleted_at && olReqTraitsOk()) {
    const local = olProfileToLocal();
    if (local) saveProfile(local);
  }
  saveAccount({ method: "email", email: ON.email, verified: true });
  dinle(ON.uid, olOnChange, (status) => {
    ON.rt = status;
    if (status === "SUBSCRIBED") olRefresh(0);
  });
}

async function olInit() {
  const keepBirth = (event) => { if (event.target?.id === "f-dogum") state.draftBirth = event.target.value; };
  app.addEventListener("input", keepBirth);
  app.addEventListener("change", keepBirth);
  if (!sunucuHazir()) return;
  try {
    const session = await oturum();
    if (session) {
      await olLoadMe(session);
      if (ON.profile?.deleted_at) {
        await cikisYap();
        ON.uid = null;
      } else {
        baglantiKaydi("open");
      }
    }
  } catch (error) {
    ON.gamesErr = hataMetni(error);
  }
  ON.ready = true;
  oturumDegisince((event, session) => {
    if (event === "SIGNED_OUT") {
      birak();
      ON.uid = null;
      ON.profile = null;
      ON.traits = [];
      ON.games = [];
      if (G) olCloseGame();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && olSignedIn()) {
      olRefresh(0);
      olLoadGames();
    }
  });
  window.addEventListener("online", () => { if (olSignedIn()) { olRefresh(0); olLoadGames(); } });
  olSwInit();
  if (olSignedIn() && ON.profileOk) olRefreshPush();
  if (olOpenFromUrl(location.href)) return;
  if (olSignedIn()) {
    await olLoadGames();
    const last = sessionStorage.getItem(OL_ACTIVE_KEY);
    const rec = last && ON.games.find((game) => game.id === last && game.status === "active");
    if (rec && state.screen === "home") {
      olOpenGame(rec.id);
      return;
    }
    if (state.screen === "home") render();
  }
}

// ---------- Oyun listesi ----------
async function olLoadGames() {
  if (!olSignedIn()) return;
  if (ON.gamesBusy) {
    ON.gamesAgain = true; // yükleme sürerken gelen değişiklik kaybolmasın
    return;
  }
  ON.gamesBusy = true;
  ON.gamesAgain = false;
  const prevGames = ON.gamesAt ? new Map(ON.games.map((game) => [game.id, game])) : null;
  try {
    ON.games = await oyunlarim(ON.uid);
    await olLoadPrevNicks();
    if (prevGames) olDiffGames(prevGames);
    olAppBadge();
    ON.gamesAt = Date.now();
    ON.gamesErr = "";
  } catch (error) {
    ON.gamesErr = hataMetni(error);
  } finally {
    ON.gamesBusy = false;
    if (ON.gamesAgain) olQueueGames(150);
  }
  if (ON.waitInvite) {
    const rec = ON.games.find((game) => game.id === ON.waitInvite);
    if (rec?.status === "active" && ["invite", "games", "home"].includes(state.screen) && !state.confirm) {
      ON.waitInvite = null;
      olOpenGame(rec.id);
      return;
    }
    if (rec && rec.status !== "invite" && rec.status !== "active") ON.waitInvite = null;
  }
  if (["games", "home", "invite"].includes(state.screen) && !state.confirm && !state.menuOpen) render();
}

function olQueueGames(ms = 300) {
  clearTimeout(olGamesTimer);
  olGamesTimer = setTimeout(olLoadGames, ms);
}

function olMyTurn(rec) {
  if (rec.status !== "active") return false;
  if (rec.question) return true;
  return rec.round?.current_turn_user === ON.uid;
}

// v55: rakip son 30 günde rumuz değiştirdiyse eski rumuzu küçük ve soluk gösterilir.
function olPrevNick(userId, currentNick) {
  const prev = userId && ON.prevNicks ? ON.prevNicks[userId] : null;
  if (!prev || !currentNick) return "";
  if (prev.toLocaleLowerCase("tr-TR") === String(currentNick).toLocaleLowerCase("tr-TR")) return "";
  return prev;
}
function olPrevHTML(userId, currentNick) {
  const prev = olPrevNick(userId, currentNick);
  return prev ? ` <small class="nick-prev" data-testid="nick-prev">(eski: ${esc(prev)})</small>` : "";
}
async function olLoadPrevNicks() {
  if (!olSignedIn()) return;
  ON.prevNicks = await oncekiRumuzlar();
}

function olRecords() {
  if (!olSignedIn()) return [];
  return ON.games.map((rec) => {
    const base = { id: "srv:" + rec.id, server: true, title: rec.rivalNick, rivalId: rec.rivalId, length: rec.length, updatedAt: rec.updatedAt, req: rec.req, turnSeconds: rec.turnSeconds || 60 };
    if (rec.status === "invite") {
      const incoming = rec.invite?.to_user === ON.uid;
      if (rec.invite?.status !== "pending" || Date.parse(rec.invite.expires_at) < Date.now()) return null;
      return { ...base, status: "invite", dir: incoming ? "in" : "out", mode: "invite" };
    }
    if (rec.status === "active") return { ...base, status: "open", mode: "invite", accepted: true, yourTurn: olMyTurn(rec) };
    if (rec.status === "finished") {
      return { ...base, status: "done", mode: "invite", matched: rec.outcome === "matched", outcome: rec.outcome, endedAt: rec.finishedAt || rec.updatedAt, blocked: rec.outcome === "blocked" };
    }
    return null;
  }).filter(Boolean);
}

function olOutcomeText(outcome) {
  return {
    matched: "Eşleştiniz",
    not_matched: "Eşleşme olmadı",
    abandoned: "Oyun yarıda kaldı",
    blocked: "Engellendi",
  }[outcome] || "Bitti";
}

// ---------- Anlık değişiklik ----------
function olOnChange(table, payload) {
  const row = payload?.new || {};
  if (table === "game_reactions") {
    if (G && row.game_id === G.id && row.user_id !== ON.uid && state.screen === "game") {
      showBubble(1, row.emoji);
      render();
    }
    return;
  }
  if (table === "messages") {
    if (G?.chatId && row.chat_id === G.chatId) olLoadMessages();
    if (payload?.eventType === "INSERT" || payload?.type === "INSERT" || !payload?.old) olMessageToast(row);
    return;
  }
  if (["invites", "games", "game_players", "meetings", "chats"].includes(table)) olQueueGames();
  if (!G) {
    if (["rounds", "guesses", "match_questions"].includes(table)) olQueueGames(600);
    return;
  }
  const gameId = row.game_id || (table === "games" ? row.id : null);
  if (!gameId || gameId === G.id) olRefresh(250);
  else olQueueGames(600);
}

// ---------- Açık oyun ----------
function olNewG(id) {
  return {
    id, gs: null, offset: 0, shownRoundId: null, shownRoundNo: 0, holding: false, reveal: false,
    seenBoxes: null, inflight: false, again: false, claimTries: 0, claimAt: 0, chatId: null, chatClosed: false,
    messages: [], lastMsgId: 0, finished: false, leftNote: "", pendingAfterHold: false, guessBusy: false,
  };
}

async function olOpenGame(id) {
  stopEverything();
  clearTimer();
  resetMatchFlow();
  G = olNewG(id);
  sessionStorage.setItem(OL_ACTIVE_KEY, id);
  state.mode = "online";
  state.gameId = "srv:" + id;
  olLoadPrevNicks().then(() => { if (G && state.mode === "online" && G.gs) { state.players = olBuildPlayers(G.gs); render(); } }).catch(() => {});
  state.players = [];
  state.guesses = [];
  state.secret = "";
  state.secretReveal = 0;
  state.mascotNote = "";
  state.bubbles = [];
  state.confirmQuit = false;
  state.inputEnabled = false;
  state.notice = "";
  state.screen = "owait";
  state.olWait = { title: "Oyun açılıyor…", body: "" };
  render();
  await olRefresh(0);
  clearInterval(olPollTimer);
  olPollTimer = setInterval(olPoll, 4000);
}

function olCloseGame() {
  clearInterval(olPollTimer);
  clearTimeout(olRefreshTimer);
  clearInterval(olClockTimer);
  olPollTimer = 0;
  G = null;
  sessionStorage.removeItem(OL_ACTIVE_KEY);
}

function olPoll() {
  if (!G || document.visibilityState === "hidden") return;
  const gs = G.gs;
  if (!gs) return olRefresh(0);
  if (gs.game.status !== "active") return;
  // Canlı bağlantı açıkken değişiklikler anında gelir; yoklama yalnızca yedek (sunucu sınırı dakikada 60 durum isteği).
  const since = Date.now() - (G.lastFetch || 0);
  const live = ON.rt === "SUBSCRIBED";
  const waiting = state.screen !== "game" || !gs.round || !gs.round.my_turn;
  if (live ? since > 12000 : (waiting || since > 15000)) olRefresh(0);
}

function olRefresh(ms = 120) {
  if (!G) return Promise.resolve();
  clearTimeout(olRefreshTimer);
  return new Promise((resolve) => {
    olRefreshTimer = setTimeout(async () => {
      await olFetch();
      resolve();
    }, ms);
  });
}

async function olFetch() {
  if (!G) return;
  if (G.inflight) {
    G.again = true;
    return;
  }
  G.inflight = true;
  const game = G;
  try {
    const gs = await oyunDurumu(game.id);
    if (G !== game) return;
    G.lastFetch = Date.now();
    G.offset = Date.parse(gs.server_now) - Date.now();
    await olApply(gs);
  } catch (error) {
    if (G !== game) return;
    const text = hataMetni(error);
    if (/rate_limited/.test(String(error?.message))) {
      setTimeout(() => olRefresh(0), 5000);
    } else if (!G.gs) {
      state.olWait = { title: "Oyun açılamadı", body: text, home: true };
      state.screen = "owait";
      render();
    }
  } finally {
    if (G === game) {
      G.inflight = false;
      if (G.again) {
        G.again = false;
        olRefresh(50);
      }
    }
  }
}

function olRival(gs) {
  return (gs.players || []).find((p) => p.user_id !== ON.uid) || null;
}

function olMe(gs) {
  return (gs.players || []).find((p) => p.user_id === ON.uid) || null;
}

function olBuildPlayers(gs) {
  const meRow = olMe(gs);
  const rivalRow = olRival(gs);
  const boxes = gs.box_openings || [];
  const local = olProfileToLocal() || loadProfile() || { order: [], values: {} };
  const myOrder = (local.order || []).slice(0, (meRow?.box_required || []).length || undefined);
  const me = blankPlayer(meRow?.nick || ON.profile?.nick || "Sen", false, { order: myOrder, values: { ...(local.values || {}) } });
  me.opened = boxes.filter((b) => b.owner_id === ON.uid).map((b) => b.box_index);
  for (const b of boxes.filter((x) => x.owner_id === ON.uid)) {
    me.profile.order[b.box_index] = b.trait_id;
    me.profile.values[b.trait_id] = b.value;
  }
  const req = rivalRow?.box_required || [];
  const titles = G?.titles?.[rivalRow?.user_id] || [];
  const order = req.map((r, i) => titles[i] || (r ? "?req" : "?opt"));
  const values = {};
  const rival = blankPlayer(rivalRow?.nick || "Rakip", false, { order, values });
  rival.opened = boxes.filter((b) => b.owner_id === rivalRow?.user_id).map((b) => b.box_index);
  for (const b of boxes.filter((x) => x.owner_id === rivalRow?.user_id)) {
    order[b.box_index] = b.trait_id;
    values[b.trait_id] = b.value;
  }
  me.fullProfile = me.profile;
  rival.fullProfile = rival.profile;
  rival.userId = rivalRow?.user_id || null;
  rival.prevNick = olPrevNick(rivalRow?.user_id, rivalRow?.nick);
  rival.left = Boolean(rivalRow?.left);
  return [me, rival];
}

function olMapGuesses(list) {
  return (list || []).map((g) => {
    const by = g.user_id === ON.uid ? 0 : 1;
    if (g.kind === "timeout") return { timeout: true, by };
    if (g.kind === "pass") return { pass: true, by };
    return { word: g.word, marks: g.marks || [], by, solved: Boolean(g.solved) };
  });
}

async function olLoadTitles(gs) {
  if (!G || G.titles !== undefined) return;
  G.titles = null;
  try {
    const data = await kutuBasliklari(gs.game.id);
    if (G) G.titles = data || null;
  } catch {
    if (G) G.titles = null;
  }
}

function olStartClock() {
  clearInterval(olClockTimer);
  const paint = () => {
    if (!G || state.screen !== "game") return;
    const left = timeLeft();
    const el = document.getElementById("timer");
    if (el) {
      el.textContent = olTimerText(left);
      el.classList.toggle("low", left <= 10);
    }
    const sr = document.getElementById("timer-sr");
    if (sr && (left === 30 || left === 10 || left <= 0)) sr.textContent = "Kalan süre " + left + " saniye";
    const round = G.gs?.round;
    if (left <= 0 && round?.status === "active" && !G.holding) olClaimTimeout(round.id, round.my_turn);
  };
  paint();
  olClockTimer = setInterval(paint, 250);
}

async function olClaimTimeout(roundId, mine) {
  if (!G) return;
  const now = Date.now();
  if (now < G.claimAt) return;
  G.claimAt = now + (mine ? 1200 : 2000);
  if (mine) {
    state.inputEnabled = false;
    resetSlots();
  }
  try {
    const ok = await sureDoldu(roundId);
    if (ok) G.claimTries = 0;
    else G.claimTries += 1;
  } catch {
    G.claimTries += 1;
  }
  olRefresh(0);
}

async function olApply(gs) {
  if (!G) return;
  await olLoadTitles(gs);
  if (!G) return;
  const prev = G.gs;
  G.gs = gs;
  if (!G.seenBoxes) G.seenBoxes = new Set((gs.box_openings || []).map((b) => b.round_id));
  state.players = olBuildPlayers(gs);
  state.length = gs.game.word_length;
  state.matchStage = gs.game.match_stage;
  state.optionalOpen = gs.game.optional_open;
  if (G.holding || G.reveal || G.guessBusy) return;
  // 1) Ekranda gösterilen tur bitti mi?
  if (G.shownRoundId && (!gs.round || gs.round.id !== G.shownRoundId || gs.round.status !== "active")) {
    const roundId = G.shownRoundId;
    G.shownRoundId = null;
    await olEndRound(roundId);
    return;
  }
  olShowLatest(prev);
}

async function olEndRound(roundId) {
  if (!G) return;
  const game = G;
  G.holding = true;
  let info = null;
  let list = [];
  try {
    [info, list] = await Promise.all([turBilgisi(roundId), turTahminleri(roundId)]);
  } catch { /* yine de devam */ }
  if (G !== game) return;
  if (!info || info.status === "active") {
    G.holding = false;
    olShowLatest();
    return;
  }
  state.guesses = olMapGuesses(list);
  state.budget = state.budget || CONFIG.guessesPerWord;
  state.secret = info.revealed_word || "";
  state.round = info.round_no;
  clearTimer();
  clearInterval(olClockTimer);
  state.inputEnabled = false;
  state.screen = "game";
  state.emojiOpen = false;
  if (info.status === "solved") {
    const solverIdx = info.solver_id === ON.uid ? 0 : 1;
    state.players.forEach((p, i) => { p.solved = i === solverIdx; });
    G.lastSolve = { roundId, solver: solverIdx, word: info.revealed_word, meaning: info.revealed_meaning, points: info.points_awarded };
    state.secretReveal = chars(state.secret).length || state.length;
    playChime();
    render();
    dustForFinder();
    setTimeout(() => olAfterHold(game, "solved"), SOLVED_BOARD_MS);
    return;
  }
  if (info.status === "exhausted") {
    state.secretReveal = chars(state.secret).length || state.length;
    state.mascotNote = "Tahmin eden çıkmadı";
    render();
    setTimeout(() => olAfterHold(game, "exhausted"), UNSOLVED_BOARD_MS);
    return;
  }
  // abandoned: oyun bitti
  G.holding = false;
  olShowLatest();
}

function olAfterHold(game, kind) {
  if (G !== game) return;
  G.holding = false;
  state.mascotNote = "";
  state.secretReveal = 0;
  clearDust();
  if (kind === "solved" && G.lastSolve) G.solveScreen = G.lastSolve;
  olFetch();
}

function olNewRoundView(gs) {
  const round = gs.round;
  const fresh = G.shownRoundNo !== round.round_no;
  G.shownRoundId = round.id;
  G.shownRoundNo = round.round_no;
  G.solveScreen = null;
  if (fresh) {
    clearDust();
    state.secretReveal = 0;
    state.mascotNote = "";
    state.secret = "";
    resetSlots();
  }
  state.round = round.round_no;
  state.budget = round.guess_budget;
  state.guesses = olMapGuesses(gs.guesses);
  state.turn = round.my_turn ? 0 : 1;
  for (const p of state.players) p.solved = false;
  const wasMine = state.inputEnabled && state.screen === "game";
  state.inputEnabled = Boolean(round.my_turn) && round.status === "active" && !round.timeout_claimable;
  state.thinking = false;
  const deadline = round.turn_deadline ? Date.parse(round.turn_deadline) - G.offset : 0;
  state.deadline = deadline;
  if (state.inputEnabled && !wasMine) {
    resetSlots();
    state.turnHint = "Sıra sende";
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { state.turnHint = ""; document.querySelector(".turn-toast")?.remove(); }, 2200);
  } else if (!state.inputEnabled && (wasMine || fresh)) {
    state.turnHint = "Sıra rakipte";
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { state.turnHint = ""; document.querySelector(".turn-toast")?.remove(); }, 2200);
  }
  state.screen = "game";
  render();
  olStartClock();
}

function olShowLatest() {
  if (!G?.gs) return;
  const gs = G.gs;
  // Yeni açılan kutu (rakip benim kutumu açtıysa) önce gösterilir.
  const fresh = (gs.box_openings || []).find((b) => !G.seenBoxes.has(b.round_id));
  if (fresh) {
    G.seenBoxes.add(fresh.round_id);
    if (fresh.opener_id !== ON.uid) {
      const unlock = { solver: 1, box: fresh.box_index + 1, traitId: fresh.trait_id, label: traitLabel(fresh.trait_id), value: fresh.value };
      state.justUnlocked = unlock;
      state.aiBoxNote = (state.players[1]?.label || "Rakibin") + " bir kutunu açtı.";
      G.reveal = true;
      clearInterval(olClockTimer);
      state.inputEnabled = false;
      openReveal(unlock);
      return;
    }
  }
  if (gs.game.status === "finished" || gs.game.status === "cancelled") {
    olShowFinale(gs);
    return;
  }
  if (gs.pending_question) {
    olShowQuestion(gs);
    return;
  }
  const round = gs.round;
  if (!round) {
    state.olWait = { title: "Oyun hazırlanıyor…", body: "" };
    state.screen = "owait";
    render();
    return;
  }
  if (round.status === "active") {
    olNewRoundView(gs);
    return;
  }
  if (round.status === "solved") {
    const opened = (gs.box_openings || []).some((b) => b.round_id === round.id);
    if (gs.box_open_pending) {
      state.boxPicker = 0;
      state.round = round.round_no;
      state.players[0].solved = true;
      state.screen = "boxes";
      clearInterval(olClockTimer);
      render();
      return;
    }
    if (round.solver_id && round.solver_id !== ON.uid && !opened) {
      const nick = state.players[1]?.label || "Rakibin";
      const word = round.revealed_word || "";
      state.olWait = { title: nick + " kelimeyi buldu", word, body: "Şimdi senin bir kutunu seçiyor…" };
      state.screen = "owait";
      clearInterval(olClockTimer);
      render();
      return;
    }
  }
  state.olWait = { title: "Yeni kelime geliyor…", body: "" };
  state.screen = "owait";
  render();
}

function onlineWaitHTML() {
  const w = state.olWait || {};
  const meaning = w.word ? meaningOf(w.word) : "";
  return '<section class="screen center" data-testid="owait">'
    + (state.mode === "online" ? stageHTML(["Eşleşme", "Tur " + (state.round || 1)]) : "")
    + '<h1>' + esc(w.title || "") + '</h1>'
    + (w.word ? '<p class="round-word solve-word">' + esc(w.word) + '</p>' : "")
    + (meaning ? '<p class="round-meaning">' + esc(w.word) + ': ' + esc(meaning) + '</p>' : "")
    + (w.body ? '<p class="lead">' + esc(w.body) + '</p>' : "")
    + (w.home ? '<button type="button" class="btn" data-action="home">Ana sayfa</button>' : '<button type="button" class="text-btn" data-action="ol-away">Oyunlar listesine dön</button>')
    + '</section>';
}

// ---------- Hamleler ----------
async function olSubmit() {
  if (!G?.gs?.round || G.guessBusy) return;
  const round = G.gs.round;
  const word = typedWord();
  if (chars(word).length !== state.length) {
    state.notice = "Kelime " + state.length + " harf olmalı.";
    state.shake = true;
    render();
    scheduleGuessToastHide();
    return;
  }
  G.guessBusy = true;
  state.inputEnabled = false;
  try {
    const rows = await tahminGonder(round.id, trUpper(word));
    const res = Array.isArray(rows) ? rows[0] : rows;
    state.guesses = [...state.guesses, { word: trUpper(word), marks: res?.marks || [], by: 0, solved: Boolean(res?.solved) }];
    resetSlots();
    state.guessFlip = true;
    render();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    await sleep(reduce ? 0 : 420);
    state.guessFlip = false;
  } catch (error) {
    const msg = hataMetni(error);
    G.guessBusy = false;
    state.inputEnabled = true;
    if (/not_your_turn|turn_expired|round_over/.test(String(error?.message))) {
      state.notice = msg;
      olRefresh(0);
      return;
    }
    state.notice = msg;
    state.shake = true;
    render();
    scheduleGuessToastHide();
    return;
  }
  if (G) G.guessBusy = false;
  olRefresh(0);
}

async function olPass() {
  if (!G?.gs?.round || G.guessBusy || !state.inputEnabled) return;
  G.guessBusy = true;
  state.inputEnabled = false;
  render();
  try {
    await pasGec(G.gs.round.id);
  } catch (error) {
    state.notice = hataMetni(error);
  }
  if (G) G.guessBusy = false;
  olRefresh(0);
}

async function olPickBox(index) {
  if (!G?.gs?.round || G.busyBox) return;
  const rival = state.players[1];
  if (!boxAllowed(rival, index)) return;
  G.busyBox = true;
  try {
    const rows = await kutuAc(G.gs.round.id, index);
    const res = Array.isArray(rows) ? rows[0] : rows;
    G.seenBoxes.add(G.gs.round.id);
    rival.opened = [...(rival.opened || []), index];
    rival.profile.order[index] = res.trait_id;
    rival.profile.values[res.trait_id] = res.value;
    const unlock = { solver: 0, box: index + 1, traitId: res.trait_id, label: res.label, value: res.value };
    state.justUnlocked = unlock;
    state.aiBoxNote = "";
    G.reveal = true;
    openReveal(unlock);
  } catch (error) {
    state.notice = hataMetni(error);
    olRefresh(0);
  } finally {
    if (G) G.busyBox = false;
  }
}

function olAfterReveal() {
  if (!G) return;
  G.reveal = false;
  state.aiBoxNote = "";
  state.olWait = { title: "Yeni kelime geliyor…", body: "" };
  state.screen = "owait";
  render();
  olRefresh(0);
}

async function olEmoji(emoji) {
  if (!G?.gs || G.gs.game.status !== "active" || !EMOJIS.includes(emoji)) return;
  showBubble(0, emoji);
  state.sentFlash = emoji;
  state.emojiOpen = false;
  render();
  try {
    await emojiGonder(G.id, emoji);
  } catch (error) {
    state.notice = hataMetni(error);
  }
}

// ---------- Sorular ----------
function olShowQuestion(gs) {
  const q = gs.pending_question;
  clearInterval(olClockTimer);
  clearTimer();
  state.inputEnabled = false;
  const same = state.question && state.question.id === q.id;
  state.question = { kind: q.kind, step: q.step, id: q.id, answered: q.answered, answers: [null, null], aiPick: "evet", note: same ? state.question.note : "" };
  state.askPlayer = 0;
  state.screen = "question";
  render();
}

async function olAnswer(yes) {
  const q = state.question;
  if (!G || !q?.id || q.answered || G.answering) return;
  G.answering = true;
  try {
    await soruCevapla(q.id, yes);
    q.answered = true;
    q.note = "";
  } catch (error) {
    q.note = hataMetni(error);
  } finally {
    if (G) G.answering = false;
  }
  render();
  olRefresh(0);
}

function onlineQuestionHTML() {
  let html = questionHTML();
  const q = state.question;
  if (!q) return html;
  const start = html.indexOf('<button type="button" class="btn" data-action="answer"');
  const end = html.indexOf("</div>", start);
  if (q.answered && start > 0 && end > start) {
    html = html.slice(0, start) + '<p class="lead" data-testid="q-wait">Cevabın alındı. Rakibin cevabı bekleniyor…</p>' + html.slice(end);
  } else if (q.note && end > 0) {
    html = html.slice(0, end) + '<p class="notice" role="alert" data-testid="q-note">' + esc(q.note) + '</p>' + html.slice(end);
  }
  return html;
}

// ---------- Oyun sonu ----------
function olShowFinale(gs) {
  if (!G) return;
  G.finished = true;
  sessionStorage.removeItem(OL_ACTIVE_KEY);
  clearInterval(olClockTimer);
  clearTimer();
  state.inputEnabled = false;
  state.ended = true;
  const outcome = gs.game.outcome;
  state.outcome = { asked: gs.game.match_stage > 0 || outcome === "matched" || outcome === "not_matched", matched: outcome === "matched", online: outcome };
  if (outcome === "abandoned" && !G.leftNote) {
    const rival = olRival(gs);
    if (rival?.left) G.leftNote = rival.nick + " oyundan çıktı.";
    else if (olMe(gs)?.left) G.leftNote = "Oyundan çıktın.";
    else {
      turTahminleri(gs.round?.id).then((list) => {
        const last = list[list.length - 1];
        if (!G || !last || last.kind !== "timeout") return;
        G.leftNote = last.user_id === ON.uid
          ? "Üst üste 3 kez süren dolduğu için oyun bitti."
          : (rival?.nick || "Rakibin") + " üst üste 3 kez süresini doldurdu. Oyun bitti.";
        if (state.screen === "finale") render();
      }).catch(() => {});
    }
  }
  if (outcome === "matched" && !G.chatId) {
    oyunSohbeti(G.id, G.rivalId || state.players[1]?.userId || null).then((chat) => {
      if (!G || !chat) return;
      G.chatId = chat.chatId;
      G.chatClosed = chat.closed;
    }).catch(() => {});
  }
  state.screen = "finale";
  render();
  olQueueGames(200);
}

function onlineFinaleExtra() {
  if (state.mode !== "online" || !G) return "";
  const outcome = state.outcome?.online;
  if (G.leftNote) return '<p class="banner" data-testid="ol-left">' + esc(G.leftNote) + '</p>';
  if (outcome === "blocked") return '<p class="banner">Bu oyun engelleme yüzünden kapandı.</p>';
  if (outcome === "abandoned") return '<p class="banner">Oyun yarıda kaldı.</p>';
  return "";
}

async function olRematch() {
  if (!G?.gs) return;
  const rival = olRival(G.gs);
  if (!rival) return;
  try {
    const id = await davetGonder(rival.nick, G.gs.game.word_length, G.id, G.gs.game.turn_seconds || 60);
    ON.waitInvite = id;
    olCloseGame();
    state.mode = null;
    state.gamesTab = "davet";
    state.gamesNote = "Tekrar oyun daveti gönderildi. " + rival.nick + " kabul edince oyun açılır.";
    state.screen = "games";
    render();
    olLoadGames();
  } catch (error) {
    state.notice = hataMetni(error);
    state.confirm = { kind: "info", title: "Davet gitmedi", body: hataMetni(error) };
    render();
  }
}

// ---------- Sohbet ----------
async function olOpenChat() {
  if (!G) return;
  ON.unread.delete(G.id);
  olAppBadge();
  if (!G.chatId) {
    try {
      const chat = await oyunSohbeti(G.id, G.rivalId || state.players[1]?.userId || null);
      if (chat) {
        G.chatId = chat.chatId;
        G.chatClosed = chat.closed;
      }
    } catch { /* aşağıda uyarı */ }
  }
  if (!state.chat) state.chat = { messages: [], warning: "", strikes: 0, mutedUntil: 0, draft: "", serial: 0, menu: false, blocked: false, reported: false };
  state.chat.menu = false;
  if (!G.chatId) state.chat.warning = "Sohbet şu an açılamadı. Biraz sonra yeniden dene.";
  state.screen = "chat";
  render();
  await olLoadMessages();
}

async function olLoadMessages() {
  if (!G?.chatId || !state.chat) return;
  try {
    const list = await mesajlar(G.chatId);
    if (!G || !state.chat) return;
    state.chat.messages = list.map((m) => ({ mine: m.sender_id === ON.uid, text: m.body, id: m.id }));
    if (state.screen === "chat") {
      state.chat.draft = document.getElementById("chat-input")?.value || state.chat.draft || "";
      const focused = document.activeElement?.id === "chat-input";
      render();
      scrollChat();
      if (focused) document.getElementById("chat-input")?.focus({ preventScroll: true });
    }
  } catch { /* bir sonraki olayda yeniden denenir */ }
}

async function olChatSend(text) {
  const chat = state.chat;
  if (!G?.chatId || !chat) return;
  chat.draft = "";
  chat.warning = "";
  chat.messages.push({ mine: true, text, pending: true });
  render();
  scrollChat();
  document.getElementById("chat-input")?.focus({ preventScroll: true });
  try {
    const verdict = await mesajGonder(G.chatId, text);
    if (verdict === "abuse" || verdict === "contact" || verdict === "muted") {
      chat.messages = chat.messages.filter((m) => !m.pending);
      chat.warning = verdict === "contact"
        ? "Bu mesaj gönderilmedi. Telefon, e-posta, iletişim bilgisi, buluşma ve flört içerikli mesajlar şimdilik gönderilemez."
        : verdict === "muted" ? "Sohbetin bir süre kapalı. Biraz sonra yeniden yaz."
        : "Bu mesaj gönderilmedi. Küfür, taciz, saldırı ve cinsel içerik yasak.";
      render();
      return;
    }
  } catch (error) {
    chat.messages = chat.messages.filter((m) => !m.pending);
    chat.warning = hataMetni(error);
    render();
    return;
  }
  olLoadMessages();
}

// ---------- Giriş, profil ve davet ----------
function olNeedAuth(after) {
  ON.pendingAuth = after;
  state.notice = "";
  state.draftEmail = state.draftEmail || "";
  state.screen = "signup";
  render();
}

function olAfterAuth() {
  const after = ON.pendingAuth || { type: "invite" };
  ON.pendingAuth = null;
  if (after.type === "human") {
    continueAfterAuth();
    return;
  }
  if (!ON.profile || !ON.profileOk) {
    const local = ON.profile ? olProfileToLocal() : loadProfile();
    state.profileReturn = "online-" + (after.type || "invite");
    state.profileSlot = "saved";
    openDraft(local);
    state.draftNick = ON.profile?.nick || local?.nick || "";
    state.draftBirth = ON.profile?.birth_date || state.draftBirth || "";
    state.screen = state.draftNick ? "profile" : "nick";
    render();
    return;
  }
  olGoAfter(after.type);
  setTimeout(olMaybeAskPush, 600);
}

function olGoAfter(type) {
  state.notice = "";
  setTimeout(olMaybeAskPush, 600);
  if (type === "games") {
    state.screen = "games";
    state.gamesTab = "davet";
    render();
    olLoadGames();
    return;
  }
  if (type === "settings") {
    state.screen = "settings";
    render();
    return;
  }
  if (type === "random" || type === "fast") {
    state.pendingMode = type;
    state.mode = type;
    state.screen = "length";
    render();
    return;
  }
  state.pendingMode = "invite";
  state.screen = "invite";
  render();
}

function olAgeOf(birth) {
  const d = new Date(birth + "T00:00:00");
  if (Number.isNaN(d.getTime())) return -1;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age;
}

function olBirthMax() {
  const now = new Date();
  const y = now.getFullYear() - 18;
  return y + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

function olBirthFieldHTML() {
  if (!olSignedIn() || state.profileSlot === 1) return "";
  const locked = Boolean(ON.profile?.birth_date);
  const value = ON.profile?.birth_date || state.draftBirth || "";
  return '<div class="field on"><label for="f-dogum">Doğum tarihi</label>'
    + '<input id="f-dogum" type="date" min="1926-01-01" value="' + esc(value) + '"' + (locked ? " disabled" : "") + '>'
    + '<p class="fine">' + (locked ? "Doğum tarihi değiştirilemez." : "Oyun 18 yaşından büyükler içindir. Yaşın bu tarihten hesaplanır.") + '</p>'
    + '<label class="check"><input type="checkbox" id="adult"' + (state.draftAdult || locked ? " checked" : "") + '><span>Doğum tarihimin doğru olduğunu ve 18 yaşından büyük olduğumu beyan ederim. Bu bir kimlik doğrulaması değildir.</span></label></div>';
}

async function olSaveProfile(profile) {
  const birthEl = document.getElementById("f-dogum");
  const birth = ON.profile?.birth_date || String(birthEl?.value || state.draftBirth || "").trim();
  state.draftBirth = birth;
  const fail = (text) => {
    state.notice = text;
    const notice = document.getElementById("form-notice");
    if (notice) notice.textContent = text;
    else render();
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) return fail("Doğum tarihini seç.");
  const age = olAgeOf(birth);
  if (age < 18) return fail("Oyuna yalnızca 18 yaşından büyükler katılabilir.");
  if (age > 100) return fail("Doğum tarihini kontrol et.");
  profile.values.yas = String(Math.min(99, age));
  if (ON.busy) return;
  ON.busy = true;
  fail("Kaydediliyor…");
  try {
    await profilKaydet({
      uid: ON.uid, nick: profile.nick, birthDate: birth, consent: true,
      order: profile.order, values: profile.values, exists: Boolean(ON.profile),
    });
    const mine = await profilim(ON.uid);
    ON.profile = mine.profile;
    ON.traits = mine.traits;
    ON.profileOk = Boolean(ON.profile && ON.profile.share_consent_at && olReqTraitsOk());
    saveShareConsent();
  } catch (error) {
    ON.busy = false;
    const text = hataMetni(error);
    if (/nick/.test(String(error?.message)) || /profiles_nick_key_uq/.test(String(error?.message))) {
      state.notice = text;
      state.screen = "nick";
      render();
      return;
    }
    return fail(text);
  }
  ON.busy = false;
  saveProfile(profile);
  state.notice = "";
  const ret = String(state.profileReturn || "");
  if (ret.startsWith("online-")) {
    olGoAfter(ret.slice(7));
    return;
  }
  state.screen = state.profileReturn === "length" ? "length" : "home";
  render();
}

async function olSendInvite(nick) {
  if (ON.busy) return;
  ON.busy = true;
  state.notice = "Davet gönderiliyor…";
  render();
  try {
    const len = [5, 6, 7, 8].includes(state.inviteLength) ? state.inviteLength : 5;
    const id = await davetGonder(nick, len, null, olInviteSeconds());
    ON.waitInvite = id;
    state.draftInvite = "";
    state.notice = "Davet gönderildi. " + nick + " kabul edince oyun burada açılır.";
    olLoadGames();
  } catch (error) {
    state.notice = hataMetni(error);
  } finally {
    ON.busy = false;
  }
  render();
}

async function olRespond(id, accept) {
  const rec = ON.games.find((game) => "srv:" + game.id === id);
  if (!rec?.invite) return;
  try {
    if (accept) {
      await davetCevapla(rec.invite.id, true);
      olOpenGame(rec.id);
      olLoadGames();
      return;
    }
    if (rec.invite.to_user === ON.uid) await davetCevapla(rec.invite.id, false);
    else await davetGeriAl(rec.invite.id);
    state.gamesNote = accept ? "" : "Davet kaldırıldı.";
  } catch (error) {
    state.gamesNote = hataMetni(error);
  }
  await olLoadGames();
  render();
}

async function olDeleteAccount() {
  try {
    await hesabiSil();
  } catch (error) {
    state.confirm = { kind: "info", title: "Hesap silinemedi", body: hataMetni(error) };
    render();
    return false;
  }
  if (G) olCloseGame();
  birak();
  await cikisYap();
  ON.uid = null;
  ON.profile = null;
  ON.traits = [];
  ON.games = [];
  return true;
}

async function olSignOut() {
  if (G) olCloseGame();
  birak();
  await cikisYap();
  ON.uid = null;
  ON.profile = null;
  ON.traits = [];
  ON.games = [];
  localStorage.removeItem("oyunAdi.account.v1");
  goHome();
}

function olLeaveScreen() {
  // Oyun sunucuda sürer; yalnızca ekrandan çıkılır.
  olCloseGame();
  state.mode = null;
  state.confirmQuit = false;
  state.gamesTab = "aktif";
  state.screen = "games";
  render();
  olLoadGames();
}

async function olLeaveGame() {
  if (!G) return;
  const id = G.id;
  try {
    await oyundanCik(id);
  } catch { /* liste yine yenilenir */ }
  olLeaveScreen();
}

async function olOpenSavedChat(id) {
  await olOpenGame(id);
  if (!G) return;
  G.fromList = true;
  if (G.gs?.game?.outcome === "matched") olOpenChat();
}

async function olRematchFrom(rec) {
  try {
    const id = await davetGonder(rec.rivalNick, rec.length || 5, rec.id, rec.turnSeconds || 60);
    ON.waitInvite = id;
    state.gamesTab = "davet";
    state.gamesNote = "Davet gönderildi. " + rec.rivalNick + " kabul edince oyun açılır.";
  } catch (error) {
    state.gamesNote = hataMetni(error);
  }
  await olLoadGames();
  render();
}


// =====================================================================
// v51: Süre modları (Canlı / Yazışmalı) ve bildirimler
// =====================================================================
const OL_MODES = [[60, "Canlı (60 sn)"], [43200, "Yazışmalı 12 saat"], [86400, "Yazışmalı 24 saat"]];

function olInviteSeconds() {
  return [60, 43200, 86400].includes(state.inviteSeconds) ? state.inviteSeconds : 60;
}

function olModeShort(sec) {
  if (sec === 43200) return "Yazışmalı · 12 sa";
  if (sec === 86400) return "Yazışmalı · 24 sa";
  return "Canlı · 60 sn";
}

function olModeText(sec) {
  if (sec === 43200) return "Yazışmalı · her hamle 12 saat";
  if (sec === 86400) return "Yazışmalı · her hamle 24 saat";
  return "Canlı · her tahmin 60 sn";
}

function olModeHelp(sec) {
  if (sec === 60) return "Canlı: ikiniz de aynı anda uygulamadasınız. Her tahmin için 60 saniye var.";
  const h = sec === 43200 ? 12 : 24;
  return "Yazışmalı: aynı anda çevrimiçi olmanız gerekmez. Her hamle için " + h + " saat var. Süre dolunca sıra rakibe geçer. Üst üste 3 kez süresi dolan oyunu bırakmış sayılır.";
}

// 60 sn'ye kadar saniye; uzun sürelerde "45 dk", "11 sa 20 dk".
function olTimerText(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s < 100) return String(s);
  if (s < 3600) return Math.ceil(s / 60) + " dk";
  const h = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  return h + " sa" + (h < 10 && mins ? " " + mins + " dk" : "");
}

// ---------- Rozet ve uygulama içi uyarı ----------
function olBadgeCount() {
  if (!olSignedIn()) return 0;
  const recs = olRecords();
  return recs.filter((game) => game.status === "invite" && game.dir === "in").length
    + recs.filter((game) => game.status === "open" && game.yourTurn).length
    + ON.unread.size;
}

function olAppBadge() {
  try {
    const n = olBadgeCount();
    if (n && navigator.setAppBadge) navigator.setAppBadge(n).catch(() => {});
    else if (!n && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch { /* desteklenmiyor */ }
}

let olToastTimer = 0;
function olToast(text, open) {
  let el = document.getElementById("ol-toast");
  if (!el) {
    el = document.createElement("button");
    el.type = "button";
    el.id = "ol-toast";
    el.className = "ol-toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.setAttribute("data-testid", "ol-toast");
    el.addEventListener("click", () => {
      el.hidden = true;
      const go = el._open;
      el._open = null;
      if (go) go();
    });
    document.body.appendChild(el);
  }
  el.textContent = text;
  el._open = open || null;
  el.hidden = false;
  clearTimeout(olToastTimer);
  olToastTimer = setTimeout(() => { el.hidden = true; }, 6000);
}

function olViewing(gameId) {
  return Boolean(G && G.id === gameId && state.mode === "online" && !["home", "games", "invite", "settings", "newgame"].includes(state.screen));
}

function olGoGames(tab) {
  if (G && !G.finished && state.mode === "online") olLeaveScreen();
  state.screen = "games";
  state.gamesTab = tab;
  state.gamesTabPicked = true;
  render();
  olLoadGames();
}

function olDiffGames(prev) {
  for (const rec of ON.games) {
    const before = prev.get(rec.id);
    if (olViewing(rec.id)) continue;
    const nick = rec.rivalNick || "Rakibin";
    if (!before && rec.status === "invite" && rec.invite?.to_user === ON.uid && rec.invite?.status === "pending") {
      olToast(nick + " seni oyuna davet etti.", () => olGoGames("davet"));
    } else if (before?.status === "invite" && rec.status === "active" && rec.invite?.from_user === ON.uid) {
      if (ON.waitInvite === rec.id && ["invite", "games", "home"].includes(state.screen)) continue; // zaten açılıyor
      olToast(nick + " davetini kabul etti. Oyun başladı.", () => olOpenGame(rec.id));
    } else if (before && rec.outcome === "matched" && before.outcome !== "matched") {
      olToast(nick + " ile eşleştiniz. Sohbet açıldı.", () => olOpenSavedChat(rec.id));
    } else if (before?.status === "active" && rec.status === "active" && !olMyTurn(before) && olMyTurn(rec)) {
      olToast(nick + " hamlesini yaptı. Sıra sende.", () => olOpenGame(rec.id));
    }
  }
}

async function olMessageToast(row) {
  if (!row?.chat_id || !row.sender_id || row.sender_id === ON.uid) return;
  if (state.screen === "chat" && G?.chatId === row.chat_id) return;
  let gameId = null;
  try { gameId = await sohbetinOyunu(row.chat_id); } catch { /* yok say */ }
  if (!gameId) return;
  ON.unread.add(gameId);
  olAppBadge();
  const rec = ON.games.find((game) => game.id === gameId);
  olToast((rec?.rivalNick || "Rakibin") + " sana mesaj yazdı.", () => olOpenSavedChat(gameId));
  if (["home", "games"].includes(state.screen) && !state.confirm) render();
}

// Bildirime dokunulunca açılacak yer: ?oyun=<id>[&sohbet=1] ya da ?ac=davet
function olOpenFromUrl(href) {
  let u;
  try { u = new URL(href, location.href); } catch { return false; }
  const game = u.searchParams.get("oyun");
  const open = u.searchParams.get("ac");
  if (!game && !open) return false;
  try { history.replaceState(null, "", location.pathname); } catch { /* yok say */ }
  if (!olSignedIn()) return false;
  if (open === "davet") {
    olGoGames("davet");
    return true;
  }
  if (/^[0-9a-f-]{36}$/i.test(game || "")) {
    olLoadGames();
    if (u.searchParams.get("sohbet")) olOpenSavedChat(game);
    else olOpenGame(game);
    return true;
  }
  return false;
}

// ---------- Web push ----------
let olSwReg = null;
const PUSH_ASKED_KEY = "lafolur.bildirimSoruldu.v1";
const IOS_PUSH_TEXT = "iPhone'da bildirim için önce Safari'de Paylaş düğmesine, sonra “Ana Ekrana Ekle”ye dokun. Laf Olur'u ana ekrandaki simgeden açınca Ayarlar'dan bildirimleri açabilirsin.";

function olPushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
function olIsIOS() {
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function olStandalone() {
  return Boolean(window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true);
}
function olPushOn() {
  return ON.profile?.settings?.push !== false;
}
function olPushChecked() {
  return olPushOn() && olPushSupported() && Notification.permission === "granted";
}
function olPushNote() {
  if (olIsIOS() && !olStandalone()) return "iPhone'da önce Safari'de Paylaş > “Ana Ekrana Ekle”.";
  if (!olPushSupported()) return "Bu tarayıcı bildirimleri desteklemiyor.";
  if (Notification.permission === "denied") return "Tarayıcı izni kapalı; site ayarlarından açabilirsin.";
  return "";
}

async function olSwInit() {
  if (!("serviceWorker" in navigator)) return;
  try {
    olSwReg = await navigator.serviceWorker.register("sw.js?v=56", { scope: "./" });
  } catch {
    olSwReg = null;
  }
  navigator.serviceWorker.addEventListener("message", (event) => {
    const msg = event.data || {};
    if (msg.type === "lafolur-push") {
      // Uygulama açıkken: anlık bağlantı zaten haber verir; bağlantı kopuksa bildirimi burada göster.
      if (ON.rt !== "SUBSCRIBED" && msg.data?.body) olToast(msg.data.body, () => olOpenFromUrl(msg.data.url || ""));
      olLoadGames();
    } else if (msg.type === "lafolur-open") {
      olOpenFromUrl(msg.url || "");
    }
  });
}

function olB64ToU8(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function olMaybeAskPush() {
  if (!olSignedIn() || !ON.profileOk || state.confirm || !sunucuHazir()) return;
  if (localStorage.getItem(PUSH_ASKED_KEY)) return;
  if (olIsIOS() && !olStandalone()) {
    localStorage.setItem(PUSH_ASKED_KEY, "ios");
    state.confirm = { kind: "info", title: "Bildirimler", body: IOS_PUSH_TEXT, yesLabel: "Tamam", noLabel: "" };
    render();
    return;
  }
  if (!olPushSupported() || Notification.permission !== "default") return;
  localStorage.setItem(PUSH_ASKED_KEY, "1");
  state.confirm = {
    kind: "push-ask",
    title: "Bildirimleri açalım mı?",
    body: "Rakibin hamlesini yaptığında, sana davet geldiğinde, davetin kabul edildiğinde ve yeni mesajda haber verelim. Mesajın içeriği bildirimde görünmez. İstediğin zaman Ayarlar'dan kapatabilirsin.",
    yesLabel: "Bildirimleri aç",
    noLabel: "Şimdi değil",
  };
  render();
}

async function olSubscribe() {
  const reg = olSwReg || (await navigator.serviceWorker.ready);
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: olB64ToU8(VAPID_PUBLIC) });
  await bildirimKaydet(sub);
  return sub;
}

async function olSetPushSetting(on) {
  if (!ON.profile) return;
  const settings = { ...(ON.profile.settings || {}), push: on };
  await ayarlariKaydet(ON.uid, settings);
  ON.profile.settings = settings;
}

async function olEnablePush() {
  if (olIsIOS() && !olStandalone()) return olInfo("Bildirimler", IOS_PUSH_TEXT);
  if (!olPushSupported()) return olInfo("Bildirimler", "Bu tarayıcı bildirimleri desteklemiyor.");
  try {
    let perm = Notification.permission;
    if (perm === "default") perm = await Notification.requestPermission();
    if (perm !== "granted") return olInfo("Bildirimler kapalı", "Bildirim izni verilmedi. İzni tarayıcının site ayarlarından açabilirsin.");
    await olSubscribe();
    if (!olPushOn()) await olSetPushSetting(true);
    olToast("Bildirimler açık.");
  } catch (error) {
    olInfo("Bildirimler", hataMetni(error));
  }
  if (state.screen === "settings") render();
}

async function olTogglePush(on) {
  if (on) return olEnablePush();
  try {
    await olSetPushSetting(false);
    olToast("Bildirimler kapandı.");
  } catch (error) {
    olInfo("Bildirimler", hataMetni(error));
  }
  if (state.screen === "settings") render();
}

// İzin daha önce verildiyse aboneliği tazele (tarayıcı uç noktayı değiştirmiş olabilir).
async function olRefreshPush() {
  try {
    if (!olPushSupported() || Notification.permission !== "granted" || !olPushOn()) return;
    await olSubscribe();
  } catch { /* sessiz */ }
}

function olInfo(title, body) {
  state.confirm = { kind: "info", title, body, yesLabel: "Tamam", noLabel: "" };
  render();
}

// v54: iPhone klavyesi açılınca ekran kaymasın. iOS, odaklanan alanı görünür yapmak için sayfayı kaydırır ve
// görünür alan (visualViewport) küçülür; sabit yüksekliği 100dvh olan ekran aşağıda kalır. Klavye açıkken uygulamayı
// görünür alana sabitleriz (html.kb-open + --vvh/--vvtop); kapalıyken hiçbir şey değişmez.
const OL_TEXT_TYPES = new Set(["text", "email", "search", "tel", "url", "password", "number"]);
let olVvBase = 0;
function olTypingEl() {
  const a = document.activeElement;
  if (!a || a === document.body) return null;
  if (a.tagName === "TEXTAREA") return a.readOnly || a.disabled ? null : a;
  if (a.tagName === "INPUT" && OL_TEXT_TYPES.has((a.getAttribute("type") || "text").toLowerCase()) && !a.readOnly && !a.disabled) return a;
  return null;
}
function olFitViewport() {
  const vv = window.visualViewport;
  const root = document.documentElement;
  if (!vv) return;
  const typing = olTypingEl();
  if (!typing) olVvBase = Math.max(window.innerHeight, vv.height);
  const base = olVvBase || window.innerHeight;
  const open = !!typing && base - vv.height > 100;
  root.style.setProperty("--vvh", Math.round(vv.height) + "px");
  root.style.setProperty("--vvtop", Math.round(vv.offsetTop) + "px");
  const was = root.classList.contains("kb-open");
  root.classList.toggle("kb-open", open);
  if (open) {
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    if (!was || typing.dataset.vvSeen !== "1") {
      typing.dataset.vvSeen = "1";
      try { typing.scrollIntoView({ block: typing.closest(".chat-screen") ? "nearest" : "center" }); } catch { /* eski tarayıcı */ }
    }
  }
}
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", olFitViewport);
  window.visualViewport.addEventListener("scroll", olFitViewport);
  document.addEventListener("focusin", () => { olFitViewport(); setTimeout(olFitViewport, 120); setTimeout(olFitViewport, 400); });
  document.addEventListener("focusout", () => { setTimeout(olFitViewport, 60); setTimeout(olFitViewport, 350); });
  window.addEventListener("orientationchange", () => setTimeout(olFitViewport, 300));
}

boot();
