const KEYS = {
  profile: "oyunAdi.profile.v1",
  daily: "oyunAdi.daily.v1",
  tutorial: "oyunAdi.tutorial.v1",
  keyboard: "oyunAdi.keyboard.v1",
  account: "oyunAdi.account.v1",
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
  const data = read(KEYS.profile);
  if (!data || !Array.isArray(data.order) || !data.values || !data.adult) return null;
  return data;
}

export function saveProfile(profile) {
  return write(KEYS.profile, profile);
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
  return read(KEYS.keyboard) === "bottom" ? "bottom" : "side";
}

export function saveKeyboardMode(mode) {
  write(KEYS.keyboard, mode === "bottom" ? "bottom" : "side");
}

export function loadAccount() {
  const data = read(KEYS.account);
  if (!data?.verified) return null;
  return data;
}

export function saveAccount(account) {
  return write(KEYS.account, account);
}
