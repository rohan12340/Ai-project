// Motion preferences: reduced motion and fine pointer, read from media queries.
export const QUERIES = {
  reduced: "(prefers-reduced-motion: reduce)",
  fine: "(hover: hover) and (pointer: fine)",
};

const SERVER_SNAPSHOT = Object.freeze({ reduced: false, fine: false });
let cache = null;

/** Returns a cached snapshot that changes identity only when a query result changes. */
export function readPrefs(win = typeof window !== "undefined" ? window : undefined) {
  if (!win?.matchMedia) return SERVER_SNAPSHOT;
  const reduced = win.matchMedia(QUERIES.reduced).matches;
  const fine = win.matchMedia(QUERIES.fine).matches;
  if (!cache || cache.reduced !== reduced || cache.fine !== fine) cache = Object.freeze({ reduced, fine });
  return cache;
}

export function subscribePrefs(win, onChange) {
  if (!win?.matchMedia) return () => {};
  const lists = Object.values(QUERIES).map((q) => win.matchMedia(q));
  lists.forEach((m) => m.addEventListener("change", onChange));
  return () => lists.forEach((m) => m.removeEventListener("change", onChange));
}

export const serverPrefs = () => SERVER_SNAPSHOT;
