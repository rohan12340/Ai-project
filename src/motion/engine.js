// One shared listener set and one requestAnimationFrame batch for tilt, glow and parallax.
import { readPrefs } from "./prefs.js";
import { TOKENS } from "./tokens.js";

export const TILT_SELECTOR = ".feature-card, .price-card, .project-card, .agent-card, .stat-card, .hero-console";
export const GLOW_SELECTOR = ".feature-card, .agent-card, .project-card, .stat-card, .price-card, .task-card";

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Rotation (deg) that turns a card toward the pointer, at most `max` per axis. */
export function tiltFor(rect, x, y, max = TOKENS.tiltMaxDeg) {
  if (!rect.width || !rect.height) return { rx: 0, ry: 0 };
  const px = clamp((x - rect.left) / rect.width, 0, 1) - 0.5;
  const py = clamp((y - rect.top) / rect.height, 0, 1) - 0.5;
  return { rx: Math.round(-py * 2 * max * 100) / 100, ry: Math.round(px * 2 * max * 100) / 100 };
}

/** Background shift for a scroll position: up by 20 % of the distance, at most 120 px. */
export const scrollShift = (scrollY) => -Math.min(Math.max(scrollY, 0) * TOKENS.scrollParallax, TOKENS.scrollParallaxMaxPx);

/** Background shift away from the pointer offset, at most 24 px in total. */
export function pointerShift(x, y, w, h, max = TOKENS.pointerParallaxMaxPx) {
  if (!w || !h) return { dx: 0, dy: 0 };
  let nx = clamp((x - w / 2) / (w / 2), -1, 1);
  let ny = clamp((y - h / 2) / (h / 2), -1, 1);
  const len = Math.hypot(nx, ny);
  if (len > 1) { nx /= len; ny /= len; }
  return { dx: Math.round(-nx * max * 10) / 10, dy: Math.round(-ny * max * 10) / 10 };
}

/**
 * Listeners only store the latest input and request at most one frame. Each frame reads
 * all geometry first, then writes. Tilt, glow and pointer parallax need a fine pointer,
 * a "mouse" or "pen" pointerType and motion allowed; scroll parallax needs motion allowed.
 * When those conditions stop holding, the next frame clears everything the engine wrote.
 * `win` and `doc` are parameters so tests can pass fakes.
 */
export function createMotionEngine({ win = globalThis.window, doc = globalThis.document } = {}) {
  let prefs = readPrefs(win);
  let raf = 0;
  let pointer = null; // latest mouse / pen input: { x, y, target }
  let pointerDirty = false;
  let tiltEl = null;
  const glowEls = new Set(); // cards that carry --mx / --my written by the engine
  let running = false;

  const pointerAllowed = () => !prefs.reduced && prefs.fine;
  const request = () => { if (!raf && running) raf = win.requestAnimationFrame(frame); };

  function clearTilt(el) {
    if (!el) return;
    el.style.removeProperty("--tilt-rx");
    el.style.removeProperty("--tilt-ry");
    el.style.removeProperty("--tilt-z");
    el.removeAttribute("data-tilting");
  }

  function clearGlow() {
    glowEls.forEach((el) => { el.style.removeProperty("--mx"); el.style.removeProperty("--my"); });
    glowEls.clear();
  }

  function frame() {
    raf = 0;
    const motionOk = !prefs.reduced;
    const pointerOk = pointerAllowed();
    const p = pointerOk ? pointer : null;
    // ── reads ──
    const bgScroll = doc.querySelector(".bg-scroll");
    const bgPointer = doc.querySelector(".bg-pointer");
    let target = null, rect = null, glow = null, glowRect = null;
    if (p?.target?.closest) {
      target = p.target.closest(TILT_SELECTOR);
      if (target) rect = target.getBoundingClientRect();
      if (pointerDirty) {
        glow = p.target.closest(GLOW_SELECTOR);
        if (glow) glowRect = glow === target ? rect : glow.getBoundingClientRect();
      }
    }
    const sy = win.scrollY || 0;
    const vw = win.innerWidth, vh = win.innerHeight;
    const scrollNow = bgScroll ? bgScroll.style.transform : "";
    const pointerNow = bgPointer ? bgPointer.style.transform : "";
    // ── writes ──
    if (tiltEl && tiltEl !== target) { clearTilt(tiltEl); tiltEl = null; }
    if (!pointerOk) clearGlow();
    if (target && rect) {
      const t = tiltFor(rect, p.x, p.y);
      target.style.setProperty("--tilt-rx", `${t.rx}deg`);
      target.style.setProperty("--tilt-ry", `${t.ry}deg`);
      target.style.setProperty("--tilt-z", `${TOKENS.tiltLiftPx}px`);
      target.setAttribute("data-tilting", "true");
      tiltEl = target;
    }
    if (glow && glowRect) {
      glow.style.setProperty("--mx", `${Math.round(p.x - glowRect.left)}px`);
      glow.style.setProperty("--my", `${Math.round(p.y - glowRect.top)}px`);
      if (!glowEls.has(glow)) {
        glowEls.forEach((el) => { if (el.isConnected === false) glowEls.delete(el); });
        glowEls.add(glow);
      }
    }
    if (bgScroll) {
      const next = motionOk && sy > 0 ? `translate3d(0, ${scrollShift(sy)}px, 0)` : "";
      if (next !== scrollNow) bgScroll.style.transform = next;
    }
    if (bgPointer) {
      let next = "";
      if (p) { const s = pointerShift(p.x, p.y, vw, vh); next = `translate3d(${s.dx}px, ${s.dy}px, 0)`; }
      if (next !== pointerNow) bgPointer.style.transform = next;
    }
    pointerDirty = false;
  }

  const onPointerMove = (e) => {
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") {
      if (pointer) { pointer = null; request(); }
      return;
    }
    pointer = { x: e.clientX, y: e.clientY, target: e.target };
    pointerDirty = true;
    request();
  };
  const onPointerOut = (e) => { if (!e.relatedTarget) { pointer = null; request(); } };
  const onScroll = () => request();

  return {
    start() {
      if (running) return;
      running = true;
      win.addEventListener("pointermove", onPointerMove, { passive: true });
      doc.addEventListener("pointerout", onPointerOut, { passive: true });
      win.addEventListener("scroll", onScroll, { passive: true });
      win.addEventListener("resize", onScroll, { passive: true });
      request();
    },
    stop() {
      running = false;
      win.removeEventListener("pointermove", onPointerMove);
      doc.removeEventListener("pointerout", onPointerOut);
      win.removeEventListener("scroll", onScroll);
      win.removeEventListener("resize", onScroll);
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      pointer = null;
      clearTilt(tiltEl); tiltEl = null;
      clearGlow();
      const s = doc.querySelector(".bg-scroll"); if (s) s.style.transform = "";
      const p = doc.querySelector(".bg-pointer"); if (p) p.style.transform = "";
    },
    /** New { reduced, fine }; the next frame applies it (and clears what no longer applies). */
    setPrefs(next) {
      prefs = next;
      if (!pointerAllowed()) pointer = null;
      request();
    },
  };
}
