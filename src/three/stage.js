// WebGL stage: renderer lifecycle, visibility-aware render loop, frame-rate check, cleanup.
import { WebGLRenderer } from "three";

export const MAX_DPR = 1.5;
export const pixelRatioFor = (dpr, max = MAX_DPR) => Math.min(Math.max(dpr || 1, 0.5), max);

/** Frame-rate verdict over the first `windowMs` of visible rendering. */
export function createFpsCheck({ windowMs = 3000, minFps = 30, onVerdict } = {}) {
  let elapsed = 0, frames = 0, last = null, verdict = null;
  return {
    frame(now) {
      if (verdict) return verdict;
      if (last !== null) { // pause() resets `last`, so hidden or scrolled-away time never counts
        elapsed += now - last;
        frames += 1;
      }
      last = now;
      if (elapsed >= windowMs) {
        verdict = frames / (elapsed / 1000) < minFps ? "fail" : "pass";
        onVerdict?.(verdict, frames / (elapsed / 1000));
      }
      return verdict;
    },
    pause() { last = null; },
    get verdict() { return verdict; },
  };
}

export function createStage(host, { onFailure, onFirstFrame, onFrame, onResize, maxDpr = MAX_DPR }) {
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (error) {
    onFailure("webgl-context-failed", error);
    return null;
  }
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  renderer.setPixelRatio(pixelRatioFor(window.devicePixelRatio, maxDpr));
  renderer.setClearColor(0x000000, 0);
  host.appendChild(canvas);

  let raf = 0, visible = document.visibilityState === "visible", inView = false;
  let disposed = false, failed = false, firstFrame = true, sizeDirty = true, lastT = null;
  let width = 1, height = 1;

  const fail = (reason, error) => {
    if (failed || disposed) return;
    failed = true;
    host.dataset.loop = "failed";
    onFailure(reason, error);
  };
  const guard = (fn) => (...args) => {
    if (failed || disposed) return undefined;
    try { return fn(...args); } catch (error) { fail("render-error", error); return undefined; }
  };
  const fps = createFpsCheck({
    onVerdict: (v, rate) => {
      host.dataset.fps = v;
      host.dataset.fpsRate = rate.toFixed(1);
      if (v === "fail") fail("low-frame-rate", new Error(`${rate.toFixed(1)} fps over 3 s`));
    },
  });

  const shouldRun = () => visible && inView && !disposed && !failed;
  const resize = () => {
    const r = host.getBoundingClientRect();
    width = Math.max(1, Math.round(r.width));
    height = Math.max(1, Math.round(r.height));
    renderer.setPixelRatio(pixelRatioFor(window.devicePixelRatio, maxDpr));
    renderer.setSize(width, height, false);
    onResize?.(width, height);
  };
  const tick = guard((t) => {
    raf = 0;
    if (!shouldRun()) { host.dataset.loop = "paused"; fps.pause(); lastT = null; return; }
    if (sizeDirty) { resize(); sizeDirty = false; }
    const dt = lastT === null ? 1 / 60 : Math.min((t - lastT) / 1000, 0.1);
    lastT = t;
    onFrame(t / 1000, dt);
    host.dataset.loop = "running";
    if (firstFrame) { firstFrame = false; onFirstFrame?.(); }
    fps.frame(t);
    schedule();
  });
  function schedule() {
    if (!raf && shouldRun()) raf = requestAnimationFrame(tick);
    else if (!shouldRun()) { host.dataset.loop = disposed ? "disposed" : failed ? "failed" : "paused"; fps.pause(); lastT = null; }
  }

  const ro = new ResizeObserver(() => { sizeDirty = true; schedule(); });
  ro.observe(host);
  const io = new IntersectionObserver((entries) => {
    inView = entries.some((e) => e.isIntersecting);
    schedule(); // resumes in the same callback when the canvas comes back into view
  });
  io.observe(host);
  const onVisibility = () => { visible = document.visibilityState === "visible"; schedule(); };
  document.addEventListener("visibilitychange", onVisibility);
  const onLost = (e) => { e.preventDefault(); fail("webgl-context-lost", new Error("WebGL context lost")); };
  canvas.addEventListener("webglcontextlost", onLost);
  host.dataset.loop = "paused";

  return {
    renderer, canvas, guard, fail,
    size: () => ({ width, height }),
    render(scene, camera) { renderer.render(scene, camera); },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      host.dataset.loop = "disposed";
    },
  };
}

/** Radial glow texture drawn once on a 2D canvas (no external textures). */
export function glowCanvas(size = 96) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

export function cssColor(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export const isFinePointer = () => window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;
