import { TRAITS } from "./traits.js?v=16";

export const CONFIG = {
  guessesPerWord: 10,
  // 0 = ignores clues, 1 = strong solver. Default is intentionally weak.
  aiSkill: 0.5,
  aiThinkMinMs: 2000,
  aiThinkMaxMs: 4000,
  turnSeconds: 60,
  dailyFreeGames: 3,
  boxCount: TRAITS.length,
  minTraits: TRAITS.length,
  maxTraits: TRAITS.length,
  minAge: 18,
  maxAge: 99,
  maxTraitLength: 40,
  appName: "Tek Kelime",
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
