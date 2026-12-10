// Drag controller for task cards: Pointer Events for mouse/pen, Touch Events with a long press.
import { useCallback, useEffect, useRef } from "react";
import { readPrefs } from "../../motion/prefs";
import {
  exceedsThreshold, resolveDropColumn, edgeScrollDelta, ghostTransform, planDrop,
  LONG_PRESS_MS, LONG_PRESS_SLOP_PX,
} from "./boardDrag";

export function useBoardDrag({ boardRef, onDrop }) {
  const session = useRef(null);
  const onDropRef = useRef(onDrop);
  useEffect(() => { onDropRef.current = onDrop; });

  const cleanup = useCallback((sess, { swallowClick } = {}) => {
    if (!sess) return;
    clearTimeout(sess.timer);
    if (sess.raf) cancelAnimationFrame(sess.raf);
    sess.listeners.forEach(([target, type, fn, opts]) => target.removeEventListener(type, fn, opts));
    sess.ghost?.remove();
    sess.el.removeAttribute("data-drag-source");
    boardRef.current?.querySelectorAll("[data-drop-target]").forEach((c) => c.removeAttribute("data-drop-target"));
    delete document.body.dataset.dragging;
    if (swallowClick) {
      const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 400);
    }
    if (session.current === sess) session.current = null;
  }, [boardRef]);

  const frame = useCallback((sess) => {
    sess.raf = 0;
    if (session.current !== sess || !sess.active) return;
    // reads
    const cols = [...(boardRef.current?.querySelectorAll("[data-drop-status]") || [])].map((el) => ({ el, status: el.dataset.dropStatus, rect: el.getBoundingClientRect() }));
    const board = boardRef.current?.querySelector(".kanban");
    const boardRect = board?.getBoundingClientRect();
    const canScrollX = board ? board.scrollWidth > board.clientWidth : false;
    const vh = window.innerHeight;
    // writes
    const over = resolveDropColumn(cols, sess.x, sess.y);
    sess.over = over;
    cols.forEach((c) => { if (c.status === over) c.el.setAttribute("data-drop-target", "true"); else c.el.removeAttribute("data-drop-target"); });
    sess.ghost.style.transform = ghostTransform(sess.x, sess.y, sess.offX, sess.offY, readPrefs().reduced);
    const dy = edgeScrollDelta(sess.y, 0, vh);
    const dx = canScrollX && boardRect ? edgeScrollDelta(sess.x, boardRect.left, boardRect.right) : 0;
    if (dy) window.scrollBy(0, dy);
    if (dx) board.scrollLeft += dx;
    if (dx || dy) sess.raf = requestAnimationFrame(sess.step);
  }, [boardRef]);

  const schedule = useCallback((sess) => { if (!sess.raf) sess.raf = requestAnimationFrame(sess.step); }, []);

  const activate = useCallback((sess) => {
    const rect = sess.el.getBoundingClientRect();
    const ghost = sess.el.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    ghost.removeAttribute("data-reveal");
    ghost.style.width = `${rect.width}px`;
    ghost.style.transform = ghostTransform(sess.x, sess.y, sess.x - rect.left, sess.y - rect.top, readPrefs().reduced);
    document.body.appendChild(ghost);
    sess.ghost = ghost;
    sess.offX = sess.x - rect.left;
    sess.offY = sess.y - rect.top;
    sess.active = true;
    sess.el.setAttribute("data-drag-source", "true");
    document.body.dataset.dragging = "true";
    const cancel = () => cleanup(sess, { swallowClick: true });
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); cancel(); } };
    const onVis = () => { if (document.visibilityState !== "visible") cancel(); };
    sess.listeners.push([window, "keydown", onKey, true], [window, "blur", cancel, false], [document, "visibilitychange", onVis, false]);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", onVis);
    schedule(sess);
  }, [cleanup, schedule]);

  const finish = useCallback((sess) => {
    if (sess.active) {
      frame(sess); // final position
      const plan = planDrop(sess.task, sess.over);
      cleanup(sess, { swallowClick: true });
      if (plan.type === "update") onDropRef.current(sess.task, plan.status);
    } else cleanup(sess);
  }, [cleanup, frame]);

  const begin = (task, el, x, y, kind) => {
    if (session.current) cleanup(session.current);
    const sess = { task, el, kind, x0: x, y0: y, x, y, t0: performance.now(), active: false, listeners: [], raf: 0, timer: 0, ghost: null, over: null };
    sess.step = () => frame(sess);
    session.current = sess;
    return sess;
  };
  const listen = (sess, target, type, fn, opts) => { target.addEventListener(type, fn, opts); sess.listeners.push([target, type, fn, opts]); };

  const onPointerDown = (task) => (e) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    if (e.target.closest?.(".icon-mini")) return; // Move left / Move right keep their own clicks
    const el = e.currentTarget;
    const sess = begin(task, el, e.clientX, e.clientY, "pointer");
    const pid = e.pointerId;
    listen(sess, window, "pointermove", (ev) => {
      if (ev.pointerId !== pid) return;
      sess.x = ev.clientX; sess.y = ev.clientY;
      if (!sess.active && exceedsThreshold(sess.x - sess.x0, sess.y - sess.y0)) {
        try { el.setPointerCapture(pid); } catch { /* element may be gone */ }
        activate(sess);
      } else if (sess.active) schedule(sess);
    }, { passive: true });
    listen(sess, window, "pointerup", (ev) => { if (ev.pointerId === pid) { sess.x = ev.clientX; sess.y = ev.clientY; finish(sess); } }, false);
    listen(sess, window, "pointercancel", (ev) => { if (ev.pointerId === pid) cleanup(sess); }, false);
  };

  const onTouchStart = (task) => (e) => {
    if (e.touches.length !== 1) { if (session.current) cleanup(session.current); return; }
    if (e.target.closest?.(".icon-mini")) return;
    const t = e.touches[0];
    const el = e.currentTarget;
    const sess = begin(task, el, t.clientX, t.clientY, "touch");
    sess.timer = setTimeout(() => {
      if (session.current !== sess) return;
      if (Math.hypot(sess.x - sess.x0, sess.y - sess.y0) > LONG_PRESS_SLOP_PX) { cleanup(sess); return; }
      navigator.vibrate?.(8);
      activate(sess);
    }, LONG_PRESS_MS);
    listen(sess, window, "touchmove", (ev) => {
      const p = ev.touches[0];
      if (!p) return;
      sess.x = p.clientX; sess.y = p.clientY;
      if (!sess.active) {
        if (Math.hypot(sess.x - sess.x0, sess.y - sess.y0) > LONG_PRESS_SLOP_PX) cleanup(sess); // a swipe: let the page scroll
        return;
      }
      ev.preventDefault(); // dragging: the page must not scroll under the finger
      schedule(sess);
    }, { passive: false });
    listen(sess, window, "touchend", (ev) => {
      if (sess.active) { ev.preventDefault(); finish(sess); } else cleanup(sess);
    }, { passive: false });
    listen(sess, window, "touchcancel", () => cleanup(sess), false);
    listen(sess, el, "contextmenu", (ev) => ev.preventDefault(), false);
  };

  useEffect(() => () => { if (session.current) cleanup(session.current); }, [cleanup]);

  return (task) => ({ onPointerDown: onPointerDown(task), onTouchStart: onTouchStart(task) });
}
