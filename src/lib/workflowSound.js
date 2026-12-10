// Web Audio synthesized workflow sounds (no audio files). Shares the on/off setting with waterSound.js.
import { isSoundEnabled, setSoundEnabled } from "./waterSound.js";

export { isSoundEnabled, setSoundEnabled };

export const WF_SOUNDS = ["place", "connect", "remove", "saved", "start", "tick", "success", "failure"];
export const COLLAPSE_MS = 80;
const PRIORITY = { failure: 3, success: 2, start: 1 };
const priorityOf = (name) => PRIORITY[name] || 0;

/** Tick frequency: 600 Hz × 1.06^step, step clamped to [0, 12]. */
export function tickFrequency(step = 0) {
  const s = Math.max(0, Math.min(12, Math.floor(Number(step) || 0)));
  return 600 * Math.pow(1.06, s);
}

function tone(ctx, dest, { type = "sine", from, to, start, dur, peak = 0.12, detune = 0 }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  if (detune && osc.detune) osc.detune.value = detune;
  osc.frequency.setValueAtTime(from, start);
  if (to && to !== from) osc.frequency.exponentialRampToValueAtTime(to, start + dur);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peak, start + Math.min(0.01, dur / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(start);
  osc.stop(start + dur + 0.01);
}

function lowpass(ctx, freq) {
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = freq;
  f.connect(ctx.destination);
  return f;
}

const SYNTH = {
  place: (ctx, t) => tone(ctx, ctx.destination, { from: 660, start: t, dur: 0.09 }),
  connect: (ctx, t) => {
    tone(ctx, ctx.destination, { from: 520, to: 780, start: t, dur: 0.12, peak: 0.08 });
    tone(ctx, ctx.destination, { from: 520 * 1.5, to: 780 * 1.5, start: t, dur: 0.12, peak: 0.04 });
  },
  remove: (ctx, t) => tone(ctx, ctx.destination, { type: "triangle", from: 400, to: 180, start: t, dur: 0.14 }),
  saved: (ctx, t) => {
    tone(ctx, ctx.destination, { from: 880, start: t, dur: 0.18, peak: 0.08 });
    tone(ctx, ctx.destination, { from: 1320, start: t, dur: 0.18, peak: 0.06 });
  },
  start: (ctx, t) => tone(ctx, lowpass(ctx, 1800), { type: "sawtooth", from: 220, to: 660, start: t, dur: 0.35, peak: 0.07 }),
  tick: (ctx, t, step) => tone(ctx, ctx.destination, { from: tickFrequency(step), start: t, dur: 0.06, peak: 0.06 }),
  success: (ctx, t) => {
    // C6, E6, G6 arpeggio; longer decays on later notes give a soft tail.
    [1046.5, 1318.5, 1568].forEach((f, i) =>
      tone(ctx, ctx.destination, { from: f, start: t + i * 0.08, dur: 0.6 - i * 0.08, peak: 0.07 }));
  },
  failure: (ctx, t) => {
    const lp = lowpass(ctx, 900);
    tone(ctx, lp, { type: "square", from: 180, to: 110, start: t, dur: 0.5, peak: 0.06 });
    tone(ctx, lp, { type: "square", from: 180, to: 110, start: t, dur: 0.5, peak: 0.04, detune: 12 });
  },
};

function defaultAudioFactory() {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

/**
 * Create an isolated sound player. All options are injectable for tests.
 * @param {{ audioFactory?: () => any, enabled?: () => boolean,
 *           setTimer?: (fn: Function, ms: number) => any }} opts
 */
export function createWorkflowSound({
  audioFactory = defaultAudioFactory,
  enabled = isSoundEnabled,
  setTimer = (fn, ms) => setTimeout(fn, ms),
} = {}) {
  let ctx = null;
  let pending = null; // { name, step }

  function getCtx() {
    try {
      if (!ctx) ctx = audioFactory() || null;
      if (!ctx) return null;
      if (ctx.state === "suspended") {
        if (typeof ctx.resume === "function") ctx.resume().catch?.(() => {});
        return null;
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function flush() {
    const item = pending;
    pending = null;
    if (!item || !enabled()) return;
    const c = getCtx();
    if (!c) return;
    try { SYNTH[item.name](c, c.currentTime, item.step); } catch { /* silent */ }
  }

  function playWf(name, { step } = {}) {
    try {
      if (!SYNTH[name] || !enabled()) return;
      if (pending) {
        if (priorityOf(name) > priorityOf(pending.name)) pending = { name, step };
        return;
      }
      pending = { name, step };
      setTimer(flush, COLLAPSE_MS);
    } catch { /* silent */ }
  }

  return { playWf, flush };
}

const defaultInstance = createWorkflowSound();
export const playWf = defaultInstance.playWf;
