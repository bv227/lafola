const data = {
  openers: {},
  commonCount: {},
  common: { 5: [], 6: [], 7: [], 8: [] },
  words: { 5: [], 6: [], 7: [], 8: [] },
  sets: { 5: new Set(), 6: new Set(), 7: new Set(), 8: new Set() },
  meanings: {},
};

export function ingestWords(payload) {
  data.openers = payload.openers || {};
  data.commonCount = payload.commonCount || {};
  for (const length of [5, 6, 7, 8]) {
    const list = payload.words?.[String(length)] || [];
    data.words[length] = list;
    data.sets[length] = new Set(list);
    const everyday = payload.common?.[String(length)];
    const count = data.commonCount[String(length)] || 0;
    data.common[length] = everyday && everyday.length ? everyday : list.slice(0, count);
  }
}

export function isValidWord(word) {
  const length = [...String(word)].length;
  return data.sets[length]?.has(word) || false;
}

export function wordsOf(length) {
  return data.words[length] || [];
}

export function commonWords(length) {
  return data.common[length] || [];
}

export function openerFor(length) {
  return data.openers[String(length)] || "";
}

export function ingestMeanings(map) {
  data.meanings = map || {};
}

export function meaningOf(word) {
  return data.meanings[word] || "";
}

export function dictionaryReady() {
  return data.words[5].length > 0;
}
