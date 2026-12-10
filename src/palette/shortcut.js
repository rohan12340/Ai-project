// ⌘K on macOS, Ctrl+K elsewhere.
export function isMacPlatform(nav = typeof navigator !== "undefined" ? navigator : {}) {
  const p = nav.userAgentData?.platform || nav.platform || nav.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(p);
}

export function isPaletteShortcut(e, mac) {
  if (e.key !== "k" && e.key !== "K") return false;
  if (e.altKey || e.shiftKey) return false;
  return mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

export const shortcutHint = (mac) => (mac ? "⌘K" : "Ctrl K");
