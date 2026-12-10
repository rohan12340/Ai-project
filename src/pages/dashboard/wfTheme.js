// Workflow builder color theme (project-workflows Req 9.1): saved in localStorage, default neon.
export const THEME_KEY = "nexora:wf-theme";
export const THEMES = ["neon", "aurora", "solar"];
export const DEFAULT_THEME = "neon";
export const normalizeTheme = (v) => (THEMES.includes(v) ? v : DEFAULT_THEME);
export const readTheme = (storage = globalThis.localStorage) => {
  try { return normalizeTheme(storage?.getItem(THEME_KEY)); } catch { return DEFAULT_THEME; }
};
export const writeTheme = (theme, storage = globalThis.localStorage) => {
  const t = normalizeTheme(theme);
  try { storage?.setItem(THEME_KEY, t); } catch { /* storage off */ }
  return t;
};
