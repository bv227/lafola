import { chooseAiGuess } from "./ai.js";
import { COLOR_HELP, CONFIG, GAME_EMOJIS, HOME_LEAD } from "./config.js";
import {
  closedBoxIndexes,
  checkNick,
  commitGuess,
  commitTimeout,
  consumeGame,
  createPlayers,
  keyColors,
  nextTurnIndex,
  normalizeProfile,
  openBox,
  pickGameTraits,
  openedCount,
  remainingGames,
  roundOver,
} from "./logic.js";
import {
  loadAccount,
  loadDaily,
  loadKeyboardMode,
  loadProfile,
  loadTutorialSeen,
  saveAccount,
  saveDaily,
  saveKeyboardMode,
  saveProfile,
  saveTutorialSeen,
} from "./storage.js";
import { aiProfile, traitById, traitLabel, TRAITS } from "./traits.js";
import { chars, KEYBOARD, LETTERS, trUpper } from "./turkish.js";
import { commonWords, dictionaryReady, ingestWords, isValidWord, openerFor, wordsOf } from "./words.js";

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
    body: "Kelimeyi bulan, rakibin kapalı bir kutusunu seçer. 5 kutu açılınca oyun biter. İstersen daha erken de bırakabilirsin.",
  },
];

const app = document.getElementById("app");
let timerId = null;
let revealTimer = null;
let hintTimer = null;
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
  draftNick: "",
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
  keyboardMode: "side",
  dailyLeft: CONFIG.dailyFreeGames,
};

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

function render() {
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
}

function screenHTML() {
  switch (state.screen) {
    case "tutorial": return tutorialHTML();
    case "home": return homeHTML();
    case "limit": return limitHTML();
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
    <button type="button" class="text-btn" data-action="tutorial-skip">Atla</button>
  </section>`;
}

function homeHTML() {
  state.dailyLeft = remainingGames(loadDaily());
  return `<section class="screen" data-testid="home">
    <p class="eyebrow">Prototip</p>
    <h1>${esc(CONFIG.appName)}</h1>
    <section class="rules" aria-label="Oyun">
      ${HOME_LEAD.map((line) => `<p>${esc(line)}</p>`).join("")}
    </section>
    <section class="card" aria-label="Nasıl oynanır">
      <h2>Nasıl oynanır?</h2>
      <p><strong>1.</strong> Bir uzunluk seç: 5, 6, 7 ya da 8.</p>
      <p><strong>2.</strong> Sistem bir kelime saklar. İkiniz de onu ararsınız. Her kelime için ${CONFIG.guessesPerWord} tahmin vardır.</p>
      <p><strong>3.</strong> Kelimeyi bulan, rakibin kapalı bir kutusunu seçer. 5 kutu açılınca oyun biter. İstersen daha erken bırakabilirsin.</p>
      ${colorHelpHTML()}
    </section>
    <button type="button" class="mode" data-action="mode" data-mode="ai" data-testid="mode-ai">
      <span class="mode-kicker">Hemen dene</span>
      <span class="mode-title">Yapay zekâyla oyna</span>
      <span class="mode-sub">Hesap gerekmez. Rakip yapay zekâdır. Gerçek bir kişi değildir.</span>
    </button>
    <button type="button" class="mode mode-quiet" data-action="mode" data-mode="human" data-testid="mode-human">
      <span class="mode-kicker">Aynı telefon</span>
      <span class="mode-title">Gerçek kişiyle oyna</span>
      <span class="mode-sub">İki kişi bu telefonda sıra sıra oynar. Hesap gerekir. İki ayrı telefon bu denemede bağlanmaz.</span>
    </button>
    <p class="daily">Bugün ${CONFIG.dailyFreeGames} ücretsiz oyun · <strong>${state.dailyLeft} kaldı</strong></p>
    <p class="subnote">${esc(CONFIG.subscriptionLabel)} — bu prototipte ödeme alınmaz.</p>
    <p class="legal">Gerçek uygulamada kimlik doğrulama ve 18 yaş sınırı zorunludur. Bu prototipte doğrulama yoktur.</p>
    <div class="home-links">
      <button type="button" class="text-btn" data-action="open-tutorial">Nasıl oynanır</button>
      <button type="button" class="text-btn" data-action="edit-profile">Profilim</button>
    </div>
  </section>`;
}

function limitHTML() {
  return `<section class="screen" data-testid="limit">
    <p class="eyebrow">Günlük sınır</p>
    <h1>Bugünkü oyunların bitti</h1>
    <p>Her gün ${CONFIG.dailyFreeGames} oyun ücretsiz. Yarın yine oynayabilirsin.</p>
    <div class="card">
      <h2>${esc(CONFIG.subscriptionLabel)}</h2>
      <p>Bu prototipte ödeme alınmaz.</p>
      <button type="button" class="btn" disabled>Ödeme kapalı</button>
    </div>
    <p class="legal">Gerçek uygulamada kimlik doğrulama ve 18 yaş sınırı zorunludur.</p>
    <button type="button" class="btn peach" data-action="home">Ana sayfa</button>
  </section>`;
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
      <input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000">
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn">Onayla</button>
    </form>
    <button type="button" class="text-btn" data-action="signup-back">Geri</button>
  </section>`;
}

function nickHTML() {
  const guest = state.profileSlot === 1;
  return `<section class="screen" data-testid="nick">
    <p class="eyebrow">${guest ? "Oyuncu 2" : "Rumuz"}</p>
    <h1>Rumuzunu seç</h1>
    <p>3 ile 15 harf veya rakam. Boşluk yok. Bu ad oyunda görünür.</p>
    <form id="nick-form">
      <label for="nick">Rumuz</label>
      <input id="nick" type="text" maxlength="15" autocomplete="off" value="${esc(state.draftNick || "")}">
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn">Devam</button>
    </form>
    <button type="button" class="text-btn" data-action="profile-back">Vazgeç</button>
  </section>`;
}

function profileHTML() {
  const guest = state.profileSlot === 1;
  const rows = TRAITS.map((trait) => `<div class="field on">
      <label for="f-${trait.id}">${esc(trait.label)}</label>
      ${fieldControl(trait, state.draftValues[trait.id] || "")}
    </div>`).join("");
  return `<section class="screen" data-testid="profile">
    ${state.profileReturn === "round" ? stageHTML(["Eşleşme"]) : ""}
    <p class="eyebrow">${guest ? "Oyuncu 2" : esc(state.draftNick || "Rumuz")}</p>
    <h1>${guest ? "Oyuncu 2 özellikleri" : "Özelliklerini yaz"}</h1>
    <p>Rumuzun: <strong>${esc(state.draftNick || "")}</strong>. Hepsini doldur. Her oyunda bunlardan 5 tanesi kutular olur.</p>
    <form id="profile-form">
      ${rows}
      <label class="check">
        <input type="checkbox" id="adult" ${state.draftAdult ? "checked" : ""}>
        <span>18 yaşından büyük olduğumu belirtiyorum. Bu bir kimlik doğrulaması değildir.</span>
      </label>
      <p class="legal">Fotoğraf bu prototipte yok. Gerçek uygulamada olsa bile en son açılır. Kimlik doğrulama ve 18+ zorunludur; burada doğrulama yapılmaz.</p>
      <p id="form-notice" class="notice" role="status">${esc(state.notice)}</p>
      <button type="submit" class="btn">Kaydet</button>
    </form>
    <button type="button" class="text-btn" data-action="profile-back">Vazgeç</button>
  </section>`;
}

function fieldControl(trait, value) {
  if (trait.type === "select") {
    const options = [`<option value="">Seç</option>`].concat(
      trait.options.map((option) => `<option value="${esc(option)}" ${option === value ? "selected" : ""}>${esc(option)}</option>`),
    );
    return `<select id="f-${trait.id}" data-field="${trait.id}">${options.join("")}</select>`;
  }
  if (trait.type === "number") {
    return `<input id="f-${trait.id}" data-field="${trait.id}" type="text" inputmode="numeric" maxlength="2" placeholder="18+" value="${esc(value)}" autocomplete="off">`;
  }
  return `<input id="f-${trait.id}" data-field="${trait.id}" type="text" maxlength="40" placeholder="${esc(trait.placeholder || "")}" value="${esc(value)}" autocomplete="off">`;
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
  const side = state.keyboardMode !== "bottom";
  const keysOn = state.inputEnabled && !state.thinking;
  return `<section class="screen screen-game ${side ? "kb-side-mode" : "kb-bottom-mode"}" data-testid="game">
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
    <div class="play-body">
      <div class="play-main">
        ${secretRowHTML()}
        <div class="guess-list" data-testid="guesses">${boardHTML()}</div>
      </div>
      ${side ? sideKeyboardHTML(colors, keysOn) : ""}
    </div>
    ${side ? "" : `<div class="dock">${bottomKeyboardHTML(colors, keysOn)}</div>`}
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
  const gifts = Array.from({ length: CONFIG.boxCount }, (_, n) => {
    const open = (player.opened || []).includes(n);
    return `<i class="hbox ${open ? "on" : ""}" aria-hidden="true">${giftSVG(open)}</i>`;
  }).join("");
  return `<div class="nick-row ${active ? "active" : "idle"}">
    <span class="nick-wrap">
      <button type="button" class="nick" data-action="open-traits" data-who="${index}">${esc(player.label)}</button>
    </span>
    <span class="hboxes">${gifts}</span>
  </div>`;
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
      <p class="trait-pop">${esc(unlock?.box || "")}. kutu: ${esc(unlock?.label || "")} — ${esc(unlock?.value || "")}</p>
      <p class="fine">Dokununca geçer.</p>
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

function boxSentence() {
  const winner = state.players.find((player) => player.solved);
  const unlock = state.justUnlocked;
  if (!winner) return "Yeni kelime geliyor.";
  if (!unlock) return "Açılacak kutu kalmamıştı.";
  const target = state.players.find((player) => player !== winner);
  const opener = winner.ai ? "Yapay zekâ" : (winner === state.players[0] ? "Sen" : winner.label);
  const verb = opener === "Sen" ? "açtın" : "açtı";
  let whose = `${target?.label || "rakibin"} adlı kişinin`;
  let boxWord = "kutusunu";
  if (target === state.players[0]) {
    whose = "senin";
    boxWord = "kutunu";
  } else if (target?.ai) {
    whose = "yapay zekânın";
  }
  return `${opener} ${whose} ${unlock.box}. ${boxWord} ${verb}: ${unlock.label}, ${unlock.value}`;
}

function roundHTML() {
  return `<section class="screen round-screen" data-testid="round">
    <h1>${esc(roundHeadline())}</h1>
    <p class="round-word">${esc(state.secret)}</p>
    ${scoreStackHTML()}
    <p class="lead">${esc(boxSentence())}</p>
    <button type="button" class="btn" data-action="continue-yes">Devam</button>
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

function scoreGifts(playerIndex) {
  const target = state.players[1 - playerIndex];
  const opened = new Set(target?.opened || []);
  return Array.from({ length: CONFIG.boxCount }, (_, n) => `<i class="hbox ${opened.has(n) ? "on" : ""}">${giftSVG(opened.has(n))}</i>`).join("");
}

function scoreStackHTML() {
  const left = state.players[0];
  const right = state.players[1];
  if (!left || !right) return "";
  const mine = openedCount(right);
  const theirs = openedCount(left);
  return `<div class="score-stack" data-testid="score">
    <p><span class="score-name">${esc(left.label)}</span><span class="hboxes">${scoreGifts(0)}</span><strong>${mine}</strong></p>
    <p><span class="score-name">${esc(right.label)}</span><span class="hboxes">${scoreGifts(1)}</span><strong>${theirs}</strong></p>
  </div>`;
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

function progressLine(viewer) {
  if (state.mode === "ai") {
    return `Açılan kutular: Sen ${openedCount(state.players[1])}/5 · Rakip ${openedCount(state.players[0])}/5`;
  }
  const me = state.players[viewer];
  const them = state.players[1 - viewer];
  if (!me || !them) return "Açılan kutular: Sen 0/5 · Rakip 0/5";
  return `Açılan kutular: Sen ${openedCount(them)}/5 · Rakip ${openedCount(me)}/5`;
}

function allBoxesOpened() {
  return state.players.some((player) => openedCount(player) >= CONFIG.boxCount);
}

function anyBoxOpened() {
  return state.players.some((player) => openedCount(player) > 0);
}

function quitBox() {
  if (!state.confirmQuit) return "";
  return `<div class="modal"><div class="card">
    <h2>Oyundan çıkılsın mı?</h2>
    <p>Harf sayısını seçtiysen bu oyun günlük hakktan düşmüş sayılır.</p>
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

function keyboardActions(toMode) {
  const label = toMode === "bottom" ? "Alt" : "Yan";
  const name = toMode === "bottom" ? "Alt klavye" : "Yan klavye";
  return `<button type="button" class="key mode-toggle" data-action="keyboard-mode" aria-label="${name}">${label}</button>
    <button type="button" class="key gir action" data-action="key" data-key="GIR">Gir</button>
    <button type="button" class="key sil action" data-action="key" data-key="SIL" aria-label="Sil">⌫ Sil</button>`;
}

function sideKeyboardHTML(colors, enabled) {
  return `<div class="kb kb-side ${enabled ? "" : "disabled"}" data-testid="keyboard">
    <div class="kb-alpha">${ALPHA.map((ch) => keyButton(ch, colors)).join("")}</div>
    <div class="kb-actions">${keyboardActions("bottom")}</div>
  </div>`;
}

function bottomKeyboardHTML(colors, enabled) {
  const row = (keys) => `<div class="kb-row">${keys.map((ch) => keyButton(ch, colors)).join("")}</div>`;
  return `<div class="kb kb-bottom ${enabled ? "" : "disabled"}" data-testid="keyboard">
    ${row(KEYBOARD[0])}
    ${row(KEYBOARD[1])}
    ${row(KEYBOARD[2])}
    <div class="kb-row kb-actions">${keyboardActions("side")}</div>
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
    <p>İsme dokununca açılan özellikler görünür. Mavi isim sırası olandır.</p>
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
  return `<div class="pop sheet" data-testid="trait-tip">
    <p>${esc(aboutWhom(player.label))}</p>
    <ul class="plain">${items || "<li>Kapalı</li>"}</ul>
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
  for (const guess of state.guesses) {
    if (!guess.word || !guess.marks) continue;
    const letters = chars(guess.word);
    guess.marks.forEach((mark, index) => {
      if (mark === "dogru") found[index] = letters[index];
    });
  }
  return `<div class="secret-slot" aria-label="Gizli kelime">
    <div class="row secret-row" style="--cols:${length}">${found.map((letter) => tile(letter, letter ? "dogru" : "")).join("")}</div>
  </div>`;
}

function boardHTML() {
  const length = state.length || 5;
  const rows = state.guesses.map((guess, index) => {
    const fresh = index === state.guesses.length - 1 ? " fresh" : "";
    if (guess.timeout) {
      return `<div class="g-row${fresh}">${whoMarker(guess.by ?? 0)}<span class="g-tiles g-timeout">Süre bitti</span></div>`;
    }
    const letters = chars(guess.word);
    return `<div class="g-row${fresh}">${whoMarker(guess.by ?? 0)}<span class="g-tiles">${letters.map((letter, i) => tile(letter, guess.marks[i])).join("")}</span></div>`;
  });
  const remaining = Math.max(0, state.budget - state.guesses.length);
  const solved = state.players.some((player) => player.solved);
  if (!solved && state.inputEnabled && remaining > 0) {
    const cells = Array.from({ length }, (_, index) => state.slots?.[index] || "");
    rows.push(`<div class="g-row current ${state.shake ? "shake" : ""}">${whoMarker(state.turn)}<span class="g-tiles">${cells.map((letter, index) => tile(letter, "", true, index)).join("")}</span></div>`);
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
  const notice = document.getElementById("notice");
  if (notice && !state.notice) notice.textContent = "";
}

function resetSlots() {
  state.slots = Array.from({ length: state.length || 0 }, () => "");
  state.cursor = -1;
  state.typed = "";
}

function typedWord() {
  const slots = state.slots || [];
  if (!slots.length || slots.some((ch) => !ch)) return slots.filter(Boolean).join("");
  return slots.join("");
}

function profileReady(profile) {
  if (!profile?.adult || !profile.values || !checkNick(profile.nick || "").nick) return false;
  return TRAITS.every((trait) => String(profile.values[trait.id] || "").trim());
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
  render();
}

function pickSystemWord(length) {
  const list = commonWords(length);
  const pool = list.length ? list : wordsOf(length);
  return pool[Math.floor(Math.random() * pool.length)];
}

function startRound() {
  if (!state.dealt) dealBoxes();
  state.secret = pickSystemWord(state.length);
  state.guesses = [];
  state.budget = CONFIG.guessesPerWord;
  state.roundUnlocks = [];
  state.justUnlocked = null;
  state.aiBoxNote = "";
  state.continueAnswers = [null, null];
  state.notice = "";
  state.traitsOpen = false;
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

function afterGuess() {
  clearTimer();
  state.inputEnabled = false;
  state.emojiOpen = false;
  if (roundOver(state)) {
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
        state.aiBoxNote = `Yapay zekâ ${pick + 1} numaralı kutuyu seçti.`;
        openReveal(unlock);
        return;
      }
      state.boxPicker = winner;
      state.screen = "boxes";
      render();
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
  const token = state.revealToken + 1;
  state.revealToken = token;
  buzz();
  render();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  revealTimer = setTimeout(() => {
    if (state.revealToken !== token || state.screen !== "reveal") return;
    showRound();
  }, reduce ? 600 : 2800);
}

function ensureConsumed() {
  if (state.consumed) return true;
  const daily = loadDaily();
  if (remainingGames(daily) <= 0) {
    state.screen = "limit";
    render();
    return false;
  }
  saveDaily(consumeGame(daily));
  state.consumed = true;
  state.dailyLeft = remainingGames(loadDaily());
  return true;
}

function onChooseLength(n) {
  const length = Number(n);
  if (![5, 6, 7, 8].includes(length)) return;
  if (!ensureConsumed()) return;
  state.length = length;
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
  afterGuess();
}

function onTimeout() {
  clearTimer();
  if (state.screen !== "game" || !state.inputEnabled) return;
  commitTimeout(state);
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
  render();
  const tick = setInterval(() => {
    const el = document.getElementById("timer");
    if (!el || state.token !== my) return;
    const left = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
    el.textContent = `${left}`;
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
    skill: CONFIG.aiSkill,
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

function showRound() {
  state.askPlayer = state.turn;
  state.continueAnswers = [null, null];
  state.screen = "round";
  render();
}

function onContinue(yes) {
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
  clearTimer();
  state.screen = "home";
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
  state.draftOn = TRAITS.map((trait) => trait.id);
  state.draftValues = { ...(profile?.values || {}) };
  state.draftAdult = Boolean(profile?.adult);
  state.draftNick = profile?.nick || state.draftNick || "";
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
    const field = document.querySelector(`[data-field="${trait.id}"]`);
    if (field) values[trait.id] = field.value.trim();
  }
  return {
    order: TRAITS.map((trait) => trait.id),
    values,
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
  const result = normalizeProfile(draft, TRAITS.map((trait) => trait.id));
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
  if (remainingGames(loadDaily()) <= 0) {
    state.screen = "limit";
    render();
    return;
  }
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
    if (state.cursor >= 0) state.slots[state.cursor] = "";
    else {
      let last = -1;
      state.slots.forEach((ch, index) => { if (ch) last = index; });
      if (last >= 0) state.slots[last] = "";
    }
    state.typed = typedWord();
    state.notice = "";
    state.shake = false;
    paintTyped();
    return;
  }
  if (!LETTERS.has(key)) return;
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
  state.screen = "home";
  state.tutorialStep = 0;
  render();
}

app.addEventListener("click", (event) => {
  const el = event.target.closest("[data-action]");
  if (!el || !app.contains(el)) return;
  const action = el.dataset.action;
  if (state.confirmQuit && action !== "quit-yes" && action !== "quit-no") return;
  if (action === "key") onKeyAction(el.dataset.key);
  else if (action === "emoji") onEmoji(el.dataset.emoji);
  else if (action === "mode") onMode(el.dataset.mode);
  else if (action === "home") goHome();
  else if (action === "signup-apple") mockProvider("apple");
  else if (action === "signup-google") mockProvider("google");
  else if (action === "signup-back") {
    state.notice = "";
    state.screen = "signup";
    render();
  } else if (action === "pick-slot") {
    const index = Number(el.dataset.i);
    state.cursor = state.cursor === index ? -1 : index;
    paintTyped();
  }
  else if (action === "open-tutorial") {
    state.tutorialStep = 0;
    state.screen = "tutorial";
    render();
  } else if (action === "tutorial-skip") finishTutorial();
  else if (action === "tutorial-next") {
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
  else if (action === "profile-back") {
    if (state.profileReturn === "round") goHome();
    else {
      state.screen = "home";
      state.notice = "";
      render();
    }
  } else if (action === "trait-toggle") toggleTrait(el.dataset.id);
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
  } else if (action === "keyboard-mode") {
    state.keyboardMode = state.keyboardMode === "bottom" ? "side" : "bottom";
    saveKeyboardMode(state.keyboardMode);
    render();
  } else if (action === "skip-reveal") {
    state.revealToken += 1;
    clearTimeout(revealTimer);
    showRound();
  } else if (action === "ask-quit") {
    state.confirmQuit = true;
    render();
  } else if (action === "quit-no") {
    state.confirmQuit = false;
    render();
  } else if (action === "quit-yes") goHome();
});

app.addEventListener("submit", (event) => {
  if (event.target.id === "profile-form") onSaveProfile(event);
  else if (event.target.id === "nick-form") onNickSubmit(event);
  else if (event.target.id === "signup-form") onSignupEmail(event);
  else if (event.target.id === "code-form") onSignupCode(event);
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

async function boot() {
  try {
    const response = await fetch("./data/words.json");
    if (!response.ok) throw new Error(String(response.status));
    ingestWords(await response.json());
    if (!dictionaryReady()) throw new Error("empty");
  } catch {
    state.screen = "error";
    render();
    return;
  }
  state.keyboardMode = loadKeyboardMode();
  state.screen = "home";
  state.dailyLeft = remainingGames(loadDaily());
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
