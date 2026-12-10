import { TRAITS } from "./traits.js?v=30";

const boxTraits = TRAITS.length;
const requiredTraits = TRAITS.filter((trait) => trait.required).length;

export const CONFIG = {
  guessesPerWord: 10,
  // 0 = ignores clues, 1 = strong solver. Default is intentionally weak.
  aiSkill: 0.5,
  aiThinkMinMs: 1000,
  aiThinkMaxMs: 5000,
  turnSeconds: 60,
  dailyFreeGames: 3,
  boxCount: boxTraits,
  minTraits: requiredTraits,
  maxTraits: boxTraits,
  minAge: 18,
  maxAge: 99,
  maxTraitLength: 40,
  appName: "Laf Olur",
  subscriptionLabel: "Abonelik (99 TL/ay)",
};

export const HOME_LEAD = [
  "Bir kelime uzunluğu seç: 5, 6, 7 ya da 8 harf.",
  "Sistem gizli bir kelime seçer.",
  "Sen ve rakibin aynı kelimeyi bulmaya çalışırsınız.",
];

// Heart and kiss marks stay out of the game. They unlock only in the
// chat after both players say yes to meeting.
export const CHAT_HEARTS = ["❤️", "😍", "💙", "😘"];

export const GAME_EMOJIS = ["😊", "😉", "🤔", "😮", "😂", "🥲", "👋", "✨", "🙌", "🍀", "😅", "😴", "🎉", "🤝", "😄", "👍"];

export const COLOR_HELP = [
  { mark: "dogru", text: "Harf doğru, yeri de doğru" },
  { mark: "yanlis", text: "Harf kelimede var ama yeri yanlış" },
  { mark: "yok", text: "Bu harf kelimede yok" },
];

export function guessBudget() {
  return CONFIG.guessesPerWord;
}
