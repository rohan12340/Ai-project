// Decides whether this browser tab may run WebGL scenes. Never imports three.js.
import { useSyncExternalStore } from "react";
import { usePrefs } from "../motion/usePrefs.js";

export const SESSION_KEY = "nexora-3d-disabled";
export const FAILURE_REASONS = ["chunk-load-failed", "webgl-context-failed", "webgl-context-lost", "low-frame-rate", "render-error"];

let probeResult = null;
/** Checks once per page load that a WebGL 2 context can be created, then releases it. */
export function probeWebGL2(doc = typeof document !== "undefined" ? document : null) {
  if (probeResult !== null) return probeResult;
  try {
    const canvas = doc.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    probeResult = Boolean(gl);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    probeResult = false;
  }
  return probeResult;
}

/** Save-Data, a 2g/slow-2g connection, 2 or fewer CPU cores, or 2 GB or less memory. */
export function hasLowPowerSignal(nav = typeof navigator !== "undefined" ? navigator : {}) {
  if (nav.connection?.saveData) return true;
  if (nav.connection?.effectiveType === "slow-2g" || nav.connection?.effectiveType === "2g") return true;
  if (typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 2) return true;
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory > 0 && nav.deviceMemory <= 2) return true;
  return false;
}

const listeners = new Set();
let memoryFailure = false;

export function readSessionFailure(storage = safeSession()) {
  if (memoryFailure) return true;
  try { return storage?.getItem(SESSION_KEY) === "1"; } catch { return false; }
}

export function writeSessionFailure(storage = safeSession()) {
  memoryFailure = true;
  try { storage?.setItem(SESSION_KEY, "1"); } catch { /* storage blocked: the in-memory flag still applies */ }
  listeners.forEach((l) => l());
}

function safeSession() {
  try { return typeof sessionStorage !== "undefined" ? sessionStorage : null; } catch { return null; }
}

export function is3DCapable({ reduced, webgl2, lowPower, sessionFailed }) {
  return !reduced && webgl2 && !lowPower && !sessionFailed;
}

const subscribeFailure = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };
const failureSnapshot = () => readSessionFailure();
const serverFailure = () => true;

/** True while the tab may render 3D. Re-renders when reduced motion changes or a view fails. */
export function use3DCapability() {
  const { reduced } = usePrefs();
  const sessionFailed = useSyncExternalStore(subscribeFailure, failureSnapshot, serverFailure);
  if (reduced || sessionFailed) return false;
  return is3DCapable({ reduced, webgl2: probeWebGL2(), lowPower: hasLowPowerSignal(), sessionFailed });
}

/** Returns fail(reason, error): the first call warns once and calls onFail; later calls do nothing. */
export function createFailureReporter(kind, onFail, warn = (...a) => console.warn(...a)) {
  let done = false;
  return (reason, error) => {
    if (done) return;
    done = true;
    const detail = error?.message || (typeof error === "string" ? error : "no details");
    warn(`[nexora-3d] ${kind} view replaced by static view: ${reason} (${detail})`);
    if (reason === "low-frame-rate") writeSessionFailure();
    onFail(reason, error);
  };
}
