// Local totals for now. recordWin / recordLoss / scoreOf are the seam a
// later shared leaderboard can replace without changing the game screens.
const KEY = "lafola.scores.v1";

const BY_LENGTH = { 4: 75, 5: 100, 6: 150, 7: 200, 8: 300 };

export function pointsForLength(length) {
  const n = Number(length);
  if (BY_LENGTH[n]) return BY_LENGTH[n];
  if (n >= 9) return 400;
  return 50;
}

function readAll() {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : {};
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function writeAll(map) {
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    // The running total stays in memory for this turn if storage is full.
  }
}

export function scoreOf(nick) {
  const row = readAll()[String(nick || "")] || {};
  return {
    points: Number(row.points) || 0,
    streak: Number(row.streak) || 0,
  };
}

export function recordWin(nick, length) {
  const name = String(nick || "");
  if (!name) return null;
  const all = readAll();
  const row = all[name] || { points: 0, streak: 0 };
  const word = pointsForLength(length);
  const early = 50;
  const streak = (Number(row.streak) || 0) + 1;
  const streakBonus = streak * 10;
  row.streak = streak;
  row.points = (Number(row.points) || 0) + word + early + streakBonus;
  all[name] = row;
  writeAll(all);
  return {
    word,
    early,
    streakBonus,
    streak,
    total: row.points,
    text: `+${word} kelime, +${early} önce buldun, +${streakBonus} seri`,
  };
}

export function recordLoss(nick) {
  const name = String(nick || "");
  if (!name) return;
  const all = readAll();
  const row = all[name] || { points: 0, streak: 0 };
  row.streak = 0;
  all[name] = row;
  writeAll(all);
}
