// One place to ask "should motion be off?" for the workflow builder (Req 8.12).
// Uses the app's existing motion prefs (src/motion/prefs.js) so every surface agrees.
import { usePrefs } from "../motion/usePrefs.js";
import { QUERIES } from "../motion/prefs.js";

/** True when the user asked the OS/browser for reduced motion. Safe without a window. */
export function prefersReducedMotion(win = globalThis) {
  try { return Boolean(win?.matchMedia?.(QUERIES.reduced)?.matches); } catch { return false; }
}

/** Live reduced-motion flag; re-renders when the media query changes. */
export function useReducedMotion() {
  return usePrefs().reduced;
}
