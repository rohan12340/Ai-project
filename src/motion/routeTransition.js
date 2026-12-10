// Page transition logic (pure, testable without React).
import { TOKENS } from "./tokens.js";

const PERSPECTIVE = `perspective(${TOKENS.perspectivePx}px)`;
export const PAGE_ENTER = [
  { opacity: 0, transform: `${PERSPECTIVE} rotateX(${TOKENS.pageRotateDeg}deg) translate3d(0, 16px, -80px)` },
  { opacity: 1, transform: `${PERSPECTIVE} rotateX(0deg) translate3d(0, 0, 0)` },
];
export const FADE_IN = [{ opacity: 0 }, { opacity: 1 }];

/** A transition runs only when the pathname changes (not for query or hash changes). */
export function shouldTransition(prevPath, nextPath) {
  return typeof prevPath === "string" && prevPath !== nextPath;
}

/** Runs the newest transition, cancelling the one still running. */
export function createTransitionController() {
  let current = null;
  return {
    run(el, reduced) {
      if (!el?.animate) return null;
      current?.cancel();
      current = el.animate(reduced ? FADE_IN : PAGE_ENTER, {
        duration: reduced ? TOKENS.reducedMs : TOKENS.pageMs,
        easing: reduced ? "linear" : "cubic-bezier(.22,1,.36,1)",
      });
      return current;
    },
    cancel() { current?.cancel(); current = null; },
  };
}
