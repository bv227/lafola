import { CONFIG, guessBudget } from "./config.js?v=30";
import { canonicalLooking, canonicalMeslek, TRAITS, traitLabel } from "./traits.js?v=30";
import { chars, LETTERS, onlyTurkish, trLower, trUpper } from "./turkish.js?v=30";

export const MARK = {
  DOGRU: "dogru",
  YANLIS: "yanlis",
  YOK: "yok",
};

const RANK = { yok: 1, yanlis: 2, dogru: 3 };

export function scoreWord(guess, answer) {
  const g = chars(guess);
  const a = chars(answer);
  if (g.length !== a.length || g.length === 0) return null;
  const marks = Array(g.length).fill(MARK.YOK);
  const counts = Object.create(null);
  for (const ch of a) counts[ch] = (counts[ch] || 0) + 1;
  for (let i = 0; i < g.length; i += 1) {
    if (g[i] === a[i]) {
      marks[i] = MARK.DOGRU;
      counts[g[i]] -= 1;
    }
  }
  for (let i = 0; i < g.length; i += 1) {
    if (marks[i] === MARK.DOGRU) continue;
    if ((counts[g[i]] || 0) > 0) {
      marks[i] = MARK.YANLIS;
      counts[g[i]] -= 1;
    }
  }
  return marks;
}

export function isSolved(marks) {
  return Array.isArray(marks) && marks.length > 0 && marks.every((mark) => mark === MARK.DOGRU);
}

export function sameMarks(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  return left.every((mark, index) => mark === right[index]);
}

export function keyColors(guesses) {
  const best = {};
  for (const guess of guesses || []) {
    if (!guess.word || !guess.marks) continue;
    for (let i = 0; i < guess.word.length; i += 1) {
      const ch = guess.word[i];
      const mark = guess.marks[i];
      if (!best[ch] || RANK[mark] > RANK[best[ch]]) best[ch] = mark;
    }
  }
  return best;
}

export function roundOver(state) {
  if (!state.budget) return false;
  if (state.players?.some((player) => player.solved)) return true;
  return (state.guesses?.length || 0) >= state.budget;
}

export function nextTurnIndex(state, from) {
  if (roundOver(state)) return null;
  return 1 - from;
}

export function sıraPhrase(label) {
  if (label === "Sen") return "Sıra sende.";
  if (label === "Yapay zekâ") return "Sıra yapay zekâda.";
  if (label === "Oyuncu 1") return "Sıra Oyuncu 1'de.";
  if (label === "Oyuncu 2") return "Sıra Oyuncu 2'de.";
  return `Sıra ${label}'de.`;
}

export function guessesLeft(player) {
  return Math.max(0, player.budget - player.guesses.length);
}

export function assignBudgets(state) {
  for (let i = 0; i < 2; i += 1) {
    const opponent = state.players[1 - i];
    state.players[i].budget = guessBudget(chars(opponent.secret).length);
    state.players[i].guesses = [];
    state.players[i].solved = false;
  }
}

export function openedCount(player) {
  return player?.opened?.length || 0;
}

export function closedBoxIndexes(player) {
  const total = player?.profile?.order?.length || 0;
  const opened = new Set(player?.opened || []);
  const closed = [];
  for (let index = 0; index < total; index += 1) {
    if (!opened.has(index)) closed.push(index);
  }
  return closed;
}

export function openBox(state, solverIndex, boxIndex) {
  const opponent = state.players[1 - solverIndex];
  const order = opponent.profile?.order || [];
  const index = Number(boxIndex);
  if (!Number.isInteger(index) || index < 0 || index >= order.length) return null;
  if (!Array.isArray(opponent.opened)) opponent.opened = [];
  if (opponent.opened.includes(index)) return null;
  opponent.opened.push(index);
  const traitId = order[index];
  const unlock = {
    solver: solverIndex,
    box: index + 1,
    traitId,
    label: traitLabel(traitId),
    value: opponent.profile.values[traitId],
  };
  if (!state.roundUnlocks) state.roundUnlocks = [];
  state.roundUnlocks.push(unlock);
  state.justUnlocked = unlock;
  return unlock;
}

function afterSharedGuess(state, solved) {
  if (solved) {
    state.notice = "Bildin!";
    return;
  }
  if (state.guesses.length >= state.budget) {
    state.notice = "Haklar bitti.";
    return;
  }
  state.notice = `Bu kelime değil. ${sıraPhrase(state.players[1 - state.turn].label)}`;
}

export function commitGuess(state, raw, isValidWord, { review = true } = {}) {
  if (!state.inputEnabled || state.review) return { ok: false, reason: "kapali" };
  const player = state.players[state.turn];
  const word = trUpper(String(raw || "").trim());
  const expected = state.length;
  if (chars(word).length !== expected) {
    state.notice = "Harf eksik";
    state.shake = true;
    return { ok: false, reason: "length" };
  }
  if (!onlyTurkish(word)) {
    state.notice = "Yalnızca Türkçe harfler yaz.";
    state.shake = true;
    return { ok: false, reason: "letters" };
  }
  if (!isValidWord(word)) {
    state.notice = "Uygun kelime değil";
    state.shake = true;
    return { ok: false, reason: "dict" };
  }
  if ((state.guesses || []).some((guess) => guess.word === word)) {
    state.notice = "Bunu zaten denedin";
    state.shake = true;
    return { ok: false, reason: "repeat" };
  }
  const marks = scoreWord(word, state.secret);
  state.guesses.push({ word, marks, by: state.turn });
  state.typed = "";
  state.shake = false;
  state.inbox[state.turn] = null;
  state.sentFlash = "";
  const solved = isSolved(marks);
  if (solved) player.solved = true;
  afterSharedGuess(state, solved);
  if (review) {
    state.inputEnabled = false;
    state.review = true;
  }
  return { ok: true, solved, unlock: null };
}

export function commitPass(state) {
  if (!state.inputEnabled || state.review) return { ok: false, reason: "kapali" };
  if (state.players?.[state.turn]?.ai) return { ok: false, reason: "ai" };
  state.guesses.push({ pass: true, by: state.turn });
  state.typed = "";
  state.shake = false;
  state.inbox[state.turn] = null;
  state.sentFlash = "";
  if (state.guesses.length >= state.budget) state.notice = "Pas geçtin. Haklar da bitti.";
  else state.notice = `Pas geçtin. ${sıraPhrase(state.players[1 - state.turn].label)}`;
  state.inputEnabled = false;
  state.review = true;
  return { ok: true };
}

export function commitTimeout(state) {
  if (!state.inputEnabled || state.review) return { ok: false };
  state.guesses.push({ timeout: true, by: state.turn });
  state.typed = "";
  state.shake = false;
  state.inbox[state.turn] = null;
  state.sentFlash = "";
  if (state.guesses.length >= state.budget) state.notice = "Süre bitti. Haklar da bitti.";
  else state.notice = `Süre bitti. ${sıraPhrase(state.players[1 - state.turn].label)}`;
  state.inputEnabled = false;
  state.review = true;
  return { ok: true };
}

export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function remainingGames(saved, date = new Date()) {
  const key = todayKey(date);
  if (!saved || saved.date !== key || !Number.isFinite(saved.count)) return CONFIG.dailyFreeGames;
  return Math.max(0, CONFIG.dailyFreeGames - saved.count);
}

export function consumeGame(saved, date = new Date()) {
  const key = todayKey(date);
  const count = saved && saved.date === key && Number.isFinite(saved.count) ? saved.count : 0;
  return { date: key, count: count + 1 };
}

export function migrateProfile(data) {
  try {
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (!data.values || typeof data.values !== "object" || Array.isArray(data.values)) return null;
    const values = {};
    for (const [key, value] of Object.entries(data.values)) {
      if (value == null) continue;
      values[key] = Array.isArray(value) ? canonicalLooking(value) : String(value).trim();
    }
    if (values.arayis) values.arayis = canonicalLooking(values.arayis);
    if (values.yas) values.yas = String(values.yas).trim();
    return {
      nick: typeof data.nick === "string" ? data.nick : "",
      order: Array.isArray(data.order) ? data.order.filter((id) => typeof id === "string") : [],
      values,
      adult: Boolean(data.adult),
      synthetic: Boolean(data.synthetic),
    };
  } catch {
    return null;
  }
}

export function profileComplete(profile) {
  if (!profile?.adult || !profile.values || typeof profile.values !== "object") return false;
  return TRAITS.filter((trait) => trait.required).every((trait) => {
    const raw = profile.values[trait.id];
    const value = trait.id === "arayis" ? canonicalLooking(raw) : String(raw ?? "").trim();
    return Boolean(value);
  });
}

export function normalizeProfile(draft) {
  const source = draft?.values || {};
  const values = {};
  const order = [];
  for (const trait of TRAITS) {
    let value = "";
    if (trait.id === "arayis") {
      value = canonicalLooking(source.arayis);
      if (!value) return { error: "Ne arıyorum? için en az birini seç." };
    } else if (trait.id === "meslek") {
      const read = canonicalMeslek(source.meslek, draft?.meslekNote);
      if (read.error) return read;
      value = read.value;
    } else {
      value = String(source[trait.id] ?? "").trim();
    }
    if (trait.id === "yas" && value) {
      const age = Number(value);
      if (!/^\d{1,2}$/.test(value) || age < CONFIG.minAge || age > CONFIG.maxAge) {
        return { error: "Yaş 18 ile 99 arasında olmalı." };
      }
      value = String(age);
    }
    if (trait.required && !value) return { error: "Cinsiyet, yaş, şehir, medeni durum, ne aradığın, boy, kilo, burç, meslek ve kendini anlattığın cümle gerekli." };
    if (!value) continue;
    const max = trait.max || CONFIG.maxTraitLength;
    if ([...value].length > max) {
      return { error: max > CONFIG.maxTraitLength ? "Bu satır en fazla 80 harf olabilir." : "Bir satır en fazla 40 harf olabilir." };
    }
    values[trait.id] = value;
    order.push(trait.id);
  }
  if (!draft?.adult) return { error: "Devam etmek için 18+ onayını işaretle." };
  if (order.length < CONFIG.minTraits) return { error: "Cinsiyet, yaş, şehir, medeni durum, ne aradığın, boy, kilo, burç, meslek ve kendini anlattığın cümle gerekli." };
  return { profile: { order, values, adult: true } };
}

export function pickGameTraits(profile) {
  const source = profile?.values || {};
  const order = TRAITS.map((trait) => trait.id).filter((id) => String(source[id] ?? "").trim());
  const values = {};
  for (const id of order) values[id] = String(source[id]).trim();
  return {
    order,
    values,
    adult: Boolean(profile?.adult),
    synthetic: Boolean(profile?.synthetic),
    nick: profile?.nick || "",
  };
}

export function formatTime(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function blankPlayer(label, ai, profile) {
  return {
    label,
    ai: Boolean(ai),
    profile: profile || null,
    secret: "",
    guesses: [],
    solved: false,
    budget: 0,
    opened: [],
  };
}

const NICK_BLOCK = ["amk", "orospu", "siktir", "yarak", "amcik", "pezevenk", "gavat", "kahpe"];
// TODO: when accounts exist, the owner barisvural can claim the reserved nickname "lafola".
const NICK_TAKEN = ["admin", "test", "yapayzeka", "lafola"];
const NICK_KEEP = /[a-zçğıöşü]/;

export function nickKey(raw) {
  const lower = trLower(String(raw ?? ""))
    .replace(/ı/g, "i")
    .replace(/0/g, "o")
    .replace(/1/g, "l")
    .replace(/4/g, "a")
    .replace(/@/g, "a");
  return [...lower].filter((ch) => NICK_KEEP.test(ch)).join("");
}

export function checkNick(raw, taken = []) {
  const nick = String(raw ?? "").trim();
  const key = nickKey(nick);
  const reserved = new Set([...NICK_TAKEN, ...taken].map((item) => nickKey(item)).filter(Boolean));
  if (key.includes("lafola") || reserved.has(key)) {
    return { error: "Bu rumuz alınmış, başka bir tane dene." };
  }
  const len = [...nick].length;
  if (len < 3 || len > 15) return { error: "Rumuz 3 ile 15 harf olsun." };
  const upper = trUpper(nick);
  if (![...upper].every((ch) => LETTERS.has(ch) || (ch >= "0" && ch <= "9"))) {
    return { error: "Yalnızca harf ve rakam kullan." };
  }
  const flat = trLower(nick);
  if (NICK_BLOCK.some((word) => flat.includes(word))) {
    return { error: "Bu rumuz uygun değil. Başka bir rumuz dene." };
  }
  return { nick };
}

function matchAiOrder(humanProfile, aiProfileData) {
  const order = humanProfile?.order;
  if (!aiProfileData || !Array.isArray(order) || !order.length) return aiProfileData;
  return { ...aiProfileData, order: order.filter((id) => aiProfileData.values?.[id] != null) };
}

export function createPlayers(mode, humanProfile, aiProfileData) {
  const mine = humanProfile?.nick || (mode === "ai" ? "Sen" : "Oyuncu 1");
  if (mode === "ai") {
    return [
      blankPlayer(mine, false, humanProfile),
      blankPlayer("Yapay zekâ", true, matchAiOrder(humanProfile, aiProfileData)),
    ];
  }
  return [blankPlayer(mine, false, humanProfile), blankPlayer("Oyuncu 2", false, null)];
}
