export const PLAYER_COLORS = [
  { id: "pembe", name: "Pembe", hex: "#FF7AB6" },
  { id: "mor", name: "Mor", hex: "#8B5CF6" },
  { id: "turkuaz", name: "Turkuaz", hex: "#14B8C4" },
  { id: "mavi", name: "Mavi", hex: "#3B82F6" },
  { id: "lacivert", name: "Lacivert", hex: "#1B2A4A" },
  { id: "turuncu", name: "Turuncu", hex: "#FF8A3D" },
  { id: "altin", name: "Altın", hex: "#D4A537" },
  { id: "gumus", name: "Gümüş", hex: "#A8B0BC" },
];

const KEY = "lafola.colors.v1";

export function colorById(id) {
  return PLAYER_COLORS.find((item) => item.id === id) || null;
}

function readMap() {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : {};
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

export function loadColorId(nick) {
  const id = readMap()[String(nick || "")];
  return colorById(id) ? id : "";
}

export function saveColorId(nick, id) {
  if (!nick || !colorById(id)) return false;
  const map = readMap();
  map[nick] = id;
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

export function opponentOf(hex) {
  const mine = String(hex || "").toLowerCase();
  return PLAYER_COLORS.find((item) => item.hex.toLowerCase() !== mine) || PLAYER_COLORS[1];
}
