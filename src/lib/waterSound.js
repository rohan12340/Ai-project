// Web Audio API realistic water droplet & liquid swipe sound synthesizer (zero external audio files).
const KEY = "nexora:sound";
let audioCtx = null;

export function isSoundEnabled() {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}

export function setSoundEnabled(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* ignore storage errors */ }
}

function getCtx() {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

/** Soft, realistic water droplet "bloop" with harmonic bubble overtone. */
export function playWaterDrop(pitch = 1) {
  if (!isSoundEnabled()) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  // Primary droplet pitch sweep (upward resonant chirp)
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(380 * pitch, now);
  osc.frequency.exponentialRampToValueAtTime(920 * pitch, now + 0.085);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.14, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.17);

  // Subtle secondary ripple echo
  const osc2 = ctx.createOscillator();
  const gain2 = ctx.createGain();
  osc2.type = "sine";
  osc2.frequency.setValueAtTime(620 * pitch, now + 0.045);
  osc2.frequency.exponentialRampToValueAtTime(1180 * pitch, now + 0.12);
  gain2.gain.setValueAtTime(0.001, now + 0.045);
  gain2.gain.linearRampToValueAtTime(0.055, now + 0.06);
  gain2.gain.exponentialRampToValueAtTime(0.0008, now + 0.19);

  osc2.connect(gain2);
  gain2.connect(ctx.destination);
  osc2.start(now + 0.045);
  osc2.stop(now + 0.2);
}

/** Smooth liquid-whoosh swipe sound for card/tab transitions. */
export function playWaterSwipe() {
  if (!isSoundEnabled()) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  const len = Math.floor(ctx.sampleRate * 0.18);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);

  const src = ctx.createBufferSource();
  src.buffer = buf;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.setValueAtTime(4.5, now);
  filter.frequency.setValueAtTime(420, now);
  filter.frequency.exponentialRampToValueAtTime(1450, now + 0.16);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
}
