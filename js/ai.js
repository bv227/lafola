import { sameMarks, scoreWord } from "./logic.js?v=27";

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
  // minLetters: do not name an everyday answer until this many letters are known.
  // lateFrom: guess index (0-based) after which a still-open list may be tried,
  // and only once two letters are already known.
  // solveChance: even when allowed, the AI only sometimes commits to an answer.
  // fromTurn: the AI's own turn number (1-based) from which it may commit to an answer.
  lafazan: { fromTurn: 4, minLetters: 4, solveChance: 0.15, probe: "random" },
  ebesi: { fromTurn: 4, minLetters: 4, solveChance: 0.22, probe: "random" },
  cambaz: { fromTurn: 4, minLetters: 3, solveChance: 0.35, probe: "split" },
};

function revealedLetters(guesses) {
  const present = new Set();
  for (const guess of guesses) {
    if (!guess.word || !guess.marks) continue;
    for (let i = 0; i < guess.word.length; i += 1) {
      if (guess.marks[i] === "dogru" || guess.marks[i] === "yanlis") present.add(guess.word[i]);
    }
  }
  return present.size;
}

function splitScore(guess, sample) {
  const buckets = new Map();
  for (const answer of sample) {
    const key = markKey(scoreWord(guess, answer));
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }
  let max = 0;
  for (const count of buckets.values()) if (count > max) max = count;
  return max || sample.length;
}

function probeWords({ list, common, guesses, tried }) {
  const everyday = new Set(common || []);
  const found = [];
  const step = Math.max(1, Math.floor(list.length / 70));
  for (let i = 0; i < list.length && found.length < 36; i += step) {
    const word = list[i];
    if (!word || tried.has(word) || everyday.has(word)) continue;
    if (!consistentWord(word, guesses)) continue;
    found.push(word);
  }
  if (found.length) return found;
  for (const word of list) {
    if (!word || tried.has(word) || everyday.has(word)) continue;
    if (!consistentWord(word, guesses)) continue;
    found.push(word);
    if (found.length >= 24) break;
  }
  return found;
}

function infoProbe({ list, common, guesses, tried, candidates }) {
  const options = probeWords({ list, common, guesses, tried });
  if (!options.length) return "";
  const sample = sampleEven(candidates.length ? candidates : options, 60);
  let best = options[0];
  let bestMax = Infinity;
  for (const guess of options.slice(0, 10)) {
    const max = splitScore(guess, sample);
    if (max < bestMax) {
      best = guess;
      bestMax = max;
    }
  }
  return best;
}

function cleverProbe({ list, common, guesses, tried, candidates }) {
  const pool = [];
  const seen = new Set();
  const push = (word) => {
    if (!word || tried.has(word) || seen.has(word)) return;
    if (!consistentWord(word, guesses)) return;
    seen.add(word);
    pool.push(word);
  };
  for (const word of probeWords({ list, common, guesses, tried })) push(word);
  if (!pool.length) return "";
  const sample = sampleEven(candidates, 80);
  let best = pool[0];
  let bestMax = Infinity;
  for (const guess of pool) {
    const max = splitScore(guess, sample);
    if (max < bestMax) {
      best = guess;
      bestMax = max;
    }
  }
  return best;
}

export function chooseAiGuess({ list, common, opener, guesses, rng = Math.random, skill = 0.5, level }) {
  const numeric = Math.min(1, Math.max(0, Number(skill) || 0));
  const play = LEVEL_PLAY[level] || (numeric >= 0.95 ? LEVEL_PLAY.cambaz : LEVEL_PLAY.ebesi);
  const tried = new Set(guesses.map((guess) => guess.word).filter(Boolean));
  const answers = (common && common.length ? common : list).filter((word) => !tried.has(word) && consistentWord(word, guesses));
  const prior = guesses.filter((guess) => guess.word).length;
  const revealed = revealedLetters(guesses);
  const turnNo = Math.floor(prior / 2) + 1;
  const maySolve = turnNo >= play.fromTurn && revealed >= play.minLetters && answers.length > 0;
  if (maySolve && rng() < play.solveChance) {
    return pickFrom(answers, rng);
  }
  if (play.probe === "clever" && revealed >= 2) {
    const clever = cleverProbe({ list, common, guesses, tried, candidates: answers });
    if (clever && !answers.includes(clever)) return clever;
  }
  const options = probeWords({ list, common, guesses, tried });
  if (play.probe === "random" && options.length) return pickFrom(options, rng);
  const probe = infoProbe({ list, common, guesses, tried, candidates: answers });
  if (probe) return probe;
  const filler = list.find((word) => word && !tried.has(word) && !(common || []).includes(word));
  return filler || list.find((word) => !tried.has(word)) || opener || "";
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
