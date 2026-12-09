import { migrateProfile } from "./logic.js?v=22";

const KEYS = {
  profile: "oyunAdi.profile.v1",
  daily: "oyunAdi.daily.v1",
  tutorial: "oyunAdi.tutorial.v1",
  keyboard: "oyunAdi.keyboard.v1",
  account: "oyunAdi.account.v1",
  settings: "oyunAdi.settings.v1",
  games: "oyunAdi.games.v1",
  blocks: "oyunAdi.blocks.v1",
  aiLevel: "lafola.aiLevel.v1",
  shareConsent: "lafola.shareConsent.v1",
};

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadProfile() {
  try {
    return migrateProfile(read(KEYS.profile));
  } catch {
    return null;
  }
}

export function saveProfile(profile) {
  return write(KEYS.profile, profile);
}

export function loadShareConsent() {
  if (read(KEYS.shareConsent) === true) return true;
  const saved = read(KEYS.profile);
  if (saved?.consent === true) {
    write(KEYS.shareConsent, true);
    return true;
  }
  return false;
}

export function saveShareConsent() {
  return write(KEYS.shareConsent, true);
}

export function loadDaily() {
  return read(KEYS.daily);
}

export function saveDaily(daily) {
  return write(KEYS.daily, daily);
}

export function loadTutorialSeen() {
  return read(KEYS.tutorial) === true;
}

export function saveTutorialSeen() {
  write(KEYS.tutorial, true);
}

export function loadKeyboardMode() {
  return "bottom";
}

export function saveKeyboardMode() {}

export function defaultSettings() {
  return { sound: true, layout: "q", chatRandom: true, chatInvite: true };
}

export function loadSettings() {
  const data = read(KEYS.settings) || {};
  const base = defaultSettings();
  return {
    sound: data.sound !== false,
    layout: data.layout === "f" ? "f" : "q",
    chatRandom: data.chatRandom !== false,
    chatInvite: data.chatInvite !== false,
    ...base,
    ...data,
    layout: data.layout === "f" ? "f" : "q",
    sound: data.sound === undefined ? true : Boolean(data.sound),
  };
}

export function saveSettings(settings) {
  const next = { ...defaultSettings(), ...settings };
  next.layout = next.layout === "f" ? "f" : "q";
  return write(KEYS.settings, next);
}

export function loadGames() {
  const data = read(KEYS.games);
  return Array.isArray(data) ? data : [];
}

export function saveGames(games) {
  return write(KEYS.games, games);
}

export function loadBlocks() {
  const data = read(KEYS.blocks);
  return Array.isArray(data) ? data : [];
}

export function saveBlocks(blocks) {
  return write(KEYS.blocks, blocks);
}

export function loadAiLevel() {
  const data = read(KEYS.aiLevel);
  return data === "lafazan" || data === "cambaz" || data === "ebesi" ? data : "ebesi";
}

export function saveAiLevel(level) {
  const next = level === "lafazan" || level === "cambaz" ? level : "ebesi";
  return write(KEYS.aiLevel, next);
}

export function loadAccount() {
  const data = read(KEYS.account);
  if (!data?.verified) return null;
  return data;
}

export function saveAccount(account) {
  return write(KEYS.account, account);
}
