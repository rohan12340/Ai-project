// Small accessible dropdown state: Escape / outside click close, focus returns to the trigger.
import { useCallback, useEffect, useRef, useState } from "react";
export function useMenu() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const first = menuRef.current?.querySelector("a[href], button:not([disabled])");
    first?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(true); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...(menuRef.current?.querySelectorAll("a[href], button:not([disabled])") || [])];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next].focus();
    };
    const onDown = (e) => {
      if (menuRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return;
      close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open, close]);
  return { open, setOpen, toggle: () => setOpen((o) => !o), close, triggerRef, menuRef };
}
const KEY = "nexora:sidebar-collapsed";
export function readCollapsed() {
  try { return globalThis.localStorage?.getItem(KEY) === "1"; } catch { return false; }
}
export function saveCollapsed(v) {
  try { globalThis.localStorage?.setItem(KEY, v ? "1" : "0"); } catch { /* storage unavailable */ }
}
