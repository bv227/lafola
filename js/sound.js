import { loadSettings } from "./storage.js?v=19";

let audioCtx = null;

export function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume();
}

function soundOn() {
  return loadSettings().sound !== false;
}

function env(startFreq, endFreq, seconds, peak, type = "sine") {
  if (!soundOn()) return;
  unlockAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + seconds);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + seconds + 0.02);
}

export function playKey() {
  env(640, 280, 0.09, 0.045);
}

export function playDelete() {
  env(320, 140, 0.08, 0.04);
}

export function playClear() {
  env(380, 120, 0.14, 0.04);
}

export function playChime() {
  if (!soundOn()) return;
  unlockAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  [523, 659, 784].forEach((freq, index) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const at = now + index * 0.07;
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.05, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(at);
    osc.stop(at + 0.24);
  });
}

export function playBox() {
  env(440, 660, 0.18, 0.04, "triangle");
}
