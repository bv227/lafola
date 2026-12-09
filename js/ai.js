import { sameMarks, scoreWord } from "./logic.js?v=20";

function markKey(marks) {
  let key = "";
  for (const mark of marks) {
    key += mark === "dogru" ? "D" : mark === "yanlis" ? "Y" : "N";
  }
  return key;
}

function sampleEven(list, count) {
  if (list.length <= count) return list;
  const out = [];
  const step = list.length / count;
  for (let i = 0; i < count; i += 1) out.push(list[Math.floor(i * step)]);
  return out;
}

export function consistentWord(word, guesses) {
  for (const guess of guesses) {
    if (!guess.word || !sameMarks(scoreWord(guess.word, word), guess.marks)) return false;
  }
  return true;
}

function pickFrom(list, rng) {
  if (!list.length) return "";
  return list[Math.floor(rng() * list.length)];
}

function strongGuess({ list, common, opener, guesses }) {
  const tried = new Set(guesses.map((guess) => guess.word));
  if (guesses.length === 0 && opener && !tried.has(opener)) return opener;
  const remaining = list.filter((word) => consistentWord(word, guesses));
  const fresh = remaining.filter((word) => !tried.has(word));
  if (fresh.length === 0) return (common || list).find((word) => !tried.has(word)) || opener;
  if (fresh.length <= 2) return fresh[0];

  const pool = [];
  const seen = new Set();
  const push = (word) => {
    if (!word || tried.has(word) || seen.has(word)) return;
    seen.add(word);
    pool.push(word);
  };
  for (const word of fresh.slice(0, 30)) push(word);
  for (const word of (common || []).slice(0, 60)) push(word);

  const sample = sampleEven(remaining, 700);
  const freshSet = new Set(fresh);
  let best = null;
  let bestMax = Infinity;
  let bestInside = false;
  for (const guess of pool) {
    const buckets = new Map();
    for (const answer of sample) {
      const key = markKey(scoreWord(guess, answer));
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }
    let max = 0;
    for (const count of buckets.values()) if (count > max) max = count;
    const inside = freshSet.has(guess);
    if (max < bestMax || (max === bestMax && inside && !bestInside)) {
      best = guess;
      bestMax = max;
      bestInside = inside;
    }
  }
  return best || fresh[0];
}

function clueSets(guesses) {
  const greens = {};
  const grays = new Set();
  for (const guess of guesses) {
    if (!guess.word) continue;
    for (let i = 0; i < guess.word.length; i += 1) {
      const letter = guess.word[i];
      if (guess.marks[i] === "dogru") greens[i] = letter;
      else grays.add(letter);
    }
  }
  for (const letter of Object.values(greens)) grays.delete(letter);
  return { greens, grays };
}

export const AI_LEVELS = [
  {
    id: "lafazan",
    name: "Lafazan",
    picker: "Lafazan (Kolay seviye)",
    line: "Lafı uzatır, doğru kelimeye geç varır.",
  },
  {
    id: "ebesi",
    name: "Laf Ebesi",
    picker: "Laf Ebesi (Orta seviye)",
    line: "Ne çok acele eder ne de uyur; dengeli oynar.",
  },
  {
    id: "cambaz",
    name: "Laf Cambazı",
    picker: "Laf Cambazı (Zor seviye)",
    line: "Kelimeyi havada kapar, az tahminle bitirir.",
  },
];

export function aiLevelById(id) {
  return AI_LEVELS.find((item) => item.id === id) || AI_LEVELS[1];
}

const LEVEL_PLAY = {
  lafazan: {
    focus: [0, 0.05, 0.15, 0.35, 0.62, 0.82, 0.92, 0.97, 1, 1],
    green: 0.3,
    avoidEarly: 4,
    waste: [0.78, 0.58, 0.38, 0.2, 0.1, 0.06, 0.04, 0.03, 0.02, 0.02],
    sloppy: 0.5,
  },
  ebesi: {
    focus: [0, 0.06, 0.18, 0.66, 0.86, 0.94, 0.98, 1, 1, 1],
    green: 0.78,
    avoidEarly: 3,
    waste: [0.72, 0.42, 0.18, 0.08, 0.05, 0.04, 0.03, 0.02, 0.02, 0.01],
    sloppy: 0.2,
  },
  cambaz: {
    focus: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    green: 1,
    avoidEarly: 0,
    waste: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    strong: 0.82,
    sloppy: 0.015,
  },
};

function knownWords(common, list, tried) {
  const base = common && common.length ? common : list;
  return base.filter((word) => !tried.has(word));
}

function withGreens(words, greens) {
  const entries = Object.entries(greens);
  if (!entries.length) return words;
  return words.filter((word) => entries.every(([index, letter]) => word[index] === letter));
}

function noisyGuess({ list, common, guesses, rng }, play) {
  const tried = new Set(guesses.map((guess) => guess.word).filter(Boolean));
  const prior = guesses.filter((guess) => guess.word).length;
  if (play.sloppy && guesses.aiSloppy == null) guesses.aiSloppy = rng() < play.sloppy;
  const sloppy = Boolean(guesses.aiSloppy);
  const known = knownWords(common, list, tried);
  const { greens } = clueSets(guesses);
  const consistent = known.filter((word) => consistentWord(word, guesses));
  const consistentSet = new Set(consistent);
  const greensOk = withGreens(known, greens);
  const waste = sloppy ? 0.9 : (play.waste?.[Math.min(prior, play.waste.length - 1)] ?? 0);
  if (rng() < waste) {
    const loose = known.filter((word) => !consistentSet.has(word));
    if (loose.length) return pickFrom(loose, rng);
  }
  const focus = play.focus[Math.min(prior, play.focus.length - 1)] ?? 1;
  let pool = known;
  if (rng() < focus && consistent.length) pool = consistent;
  else if (rng() < play.green && greensOk.length) pool = greensOk;
  if (play.avoidEarly && prior < play.avoidEarly && consistent.length && consistent.length <= 80) {
    const loose = (greensOk.length ? greensOk : known).filter((word) => !consistentSet.has(word));
    if (loose.length) pool = loose;
  }
  const choice = pickFrom(pool, rng);
  if (choice && !tried.has(choice)) return choice;
  return known.find((word) => !tried.has(word)) || list.find((word) => !tried.has(word)) || "";
}

export function chooseAiGuess({ list, common, opener, guesses, rng = Math.random, skill = 0.5, level }) {
  const play = LEVEL_PLAY[level];
  if (play?.strong && rng() < play.strong) return strongGuess({ list, common, opener, guesses });
  if (play) return noisyGuess({ list, common, guesses, rng }, play);
  const numeric = Math.min(1, Math.max(0, Number(skill) || 0));
  if (numeric >= 0.95) return strongGuess({ list, common, opener, guesses });

  const tried = new Set(guesses.map((guess) => guess.word).filter(Boolean));
  const known = (common && common.length ? common : list).filter((word) => !tried.has(word));
  const { greens, grays } = clueSets(guesses);
  const greenOnly = known.filter((word) => Object.entries(greens).every(([index, letter]) => word[index] === letter));
  const consistent = known.filter((word) => consistentWord(word, guesses));
  const prior = guesses.filter((guess) => guess.word).length;
  let choice = "";
  const careful = prior >= 1 && rng() < numeric;

  if (careful && consistent.length) {
    const pool = consistent.slice(0, Math.max(1, Math.ceil(consistent.length * 0.45)));
    choice = pickFrom(pool, rng);
  } else if (Object.keys(greens).length && rng() < 0.6 && greenOnly.length) {
    choice = pickFrom(greenOnly.slice(0, 40), rng);
  } else if (known.length) {
    choice = pickFrom(known.slice(0, Math.min(known.length, 80)), rng);
  }

  if (!careful && rng() < 0.45 * (1 - numeric) && grays.size && known.length) {
    const reused = known.filter((word) => [...word].some((letter) => grays.has(letter)));
    if (reused.length) choice = pickFrom(reused.slice(0, 30), rng);
  }

  if (!choice || tried.has(choice)) {
    choice = known.find((word) => !tried.has(word)) || list.find((word) => !tried.has(word)) || opener;
  }
  return choice;
}

export function pickAiSecret(lengthPools, avoid, rng = Math.random) {
  const length = 5 + Math.floor(rng() * 4);
  const pool = lengthPools(length);
  for (let i = 0; i < 24; i += 1) {
    const word = pool[Math.floor(rng() * pool.length)];
    if (word && word !== avoid) return word;
  }
  return pool.find((word) => word !== avoid) || pool[0];
}
