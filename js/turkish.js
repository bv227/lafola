export const LETTERS = new Set("ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ");

export const KEYBOARD = [
  ["E", "R", "T", "Y", "U", "I", "O", "P", "Ğ", "Ü"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L", "Ş", "İ"],
  ["Z", "C", "V", "B", "N", "M", "Ö", "Ç"],
];

export function trUpper(value) {
  return String(value ?? "").toLocaleUpperCase("tr-TR");
}

export function trLower(value) {
  return String(value ?? "").toLocaleLowerCase("tr-TR");
}

export function chars(value) {
  return [...String(value ?? "")];
}

export function onlyTurkish(word) {
  return chars(word).every((ch) => LETTERS.has(ch));
}
