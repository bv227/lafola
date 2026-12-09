import { sameMarks, scoreWord } from "./logic.js?v=18";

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

export function chooseAiGuess({ list, common, opener, guesses, rng = Math.random, skill = 0.5 }) {
  const level = Math.min(1, Math.max(0, Number(skill) || 0));
  if (level >= 0.95) return strongGuess({ list, common, opener, guesses });

  const tried = new Set(guesses.map((guess) => guess.word).filter(Boolean));
  const known = (common && common.length ? common : list).filter((word) => !tried.has(word));
  const { greens, grays } = clueSets(guesses);
  const greenOnly = known.filter((word) => Object.entries(greens).every(([index, letter]) => word[index] === letter));
  const consistent = known.filter((word) => consistentWord(word, guesses));
  const prior = guesses.filter((guess) => guess.word).length;
  let choice = "";
  const careful = prior >= 1 && rng() < level;

  if (careful && consistent.length) {
    const pool = consistent.slice(0, Math.max(1, Math.ceil(consistent.length * 0.45)));
    choice = pickFrom(pool, rng);
  } else if (Object.keys(greens).length && rng() < 0.6 && greenOnly.length) {
    choice = pickFrom(greenOnly.slice(0, 40), rng);
  } else if (known.length) {
    choice = pickFrom(known.slice(0, Math.min(known.length, 80)), rng);
  }

  if (!careful && rng() < 0.45 * (1 - level) && grays.size && known.length) {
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
