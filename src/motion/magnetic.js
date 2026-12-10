// Magnetic primary buttons: one shared, rAF-batched pointer listener.
// Fine pointers with motion allowed only; touch and reduced motion get nothing.
import { readPrefs, subscribePrefs } from "./prefs";
export const MAGNETIC_SELECTOR = ".btn-primary, .magnetic";
export const MAGNETIC_MAX_PX = 6;
/** Offset toward the pointer, clamped to ±max px (pure, unit-testable). */
export function magneticOffset(rect, x, y, max = MAGNETIC_MAX_PX) {
  const dx = (x - (rect.left + rect.width / 2)) / (rect.width / 2 || 1);
  const dy = (y - (rect.top + rect.height / 2)) / (rect.height / 2 || 1);
  const c = (v) => Math.max(-1, Math.min(1, v));
  return { x: Math.round(c(dx) * max * 10) / 10, y: Math.round(c(dy) * max * 10) / 10 };
}
let users = 0;
let stop = null;
/** Starts the shared listener (ref-counted). Returns a release function. */
export function startMagnetic(win = globalThis.window) {
  if (!win?.document) return () => {};
  users += 1;
  if (!stop) stop = attach(win);
  return () => { users -= 1; if (users <= 0 && stop) { stop(); stop = null; users = 0; } };
}
function attach(win) {
  let active = null;
  let pending = null;
  let frame = 0;
  const reset = (el) => { if (el) el.style.translate = ""; };
  const enabled = () => { const p = readPrefs(win); return p.fine && !p.reduced; };
  const flush = () => {
    frame = 0;
    if (!pending) return;
    const { el, x, y } = pending;
    pending = null;
    if (active && active !== el) reset(active);
    active = el;
    if (!el) return;
    const o = magneticOffset(el.getBoundingClientRect(), x, y);
    el.style.translate = `${o.x}px ${o.y}px`;
  };
  const onMove = (e) => {
    if (e.pointerType && e.pointerType !== "mouse") return;
    const el = enabled() && e.target instanceof win.Element ? e.target.closest(MAGNETIC_SELECTOR) : null;
    const target = el && !el.disabled ? el : null;
    if (!target && !active) return;
    pending = { el: target, x: e.clientX, y: e.clientY };
    if (!frame) frame = win.requestAnimationFrame(flush);
  };
  const clear = () => { pending = null; reset(active); active = null; };
  win.document.addEventListener("pointermove", onMove, { passive: true });
  win.document.addEventListener("pointerleave", clear);
  win.addEventListener("blur", clear);
  const unsub = subscribePrefs(win, () => { if (!enabled()) clear(); });
  return () => {
    if (frame) win.cancelAnimationFrame(frame);
    clear();
    unsub();
    win.document.removeEventListener("pointermove", onMove);
    win.document.removeEventListener("pointerleave", clear);
    win.removeEventListener("blur", clear);
  };
}
