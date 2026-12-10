// Task board drag-and-drop decisions (pure functions).
import { STATUSES, STATUS_LABEL } from "./taskStatus.js";

export const DRAG_THRESHOLD_PX = 6;
export const LONG_PRESS_MS = 300;
export const LONG_PRESS_SLOP_PX = 10;
export const EDGE_PX = 40;
export const MAX_SCROLL_STEP = 18;
export const DRAG_TILT_DEG = 3;

export const nextStatus = (status, dir) => STATUSES[STATUSES.indexOf(status) + dir] || null;
export const applyStatus = (tasks, id, status) => tasks.map((t) => (t.id === id ? { ...t, status } : t));
export const moveAnnouncement = (title, status) => `${title} moved to ${STATUS_LABEL[status] || status}`;
export const movedTaskNotice = (title, runs) => (runs ? `${runs} automation run(s) started for "${title}".` : "");

/** What a drop means: a status update only for a different column. */
export function planDrop(task, dropStatus) {
  if (!dropStatus) return { type: "cancel" };
  if (dropStatus === task.status) return { type: "none" };
  return { type: "update", status: dropStatus };
}

export const exceedsThreshold = (dx, dy, px = DRAG_THRESHOLD_PX) => Math.hypot(dx, dy) > px;

/** Touch: a long press starts a drag; moving more than the slop before it scrolls instead. */
export function touchDecision({ elapsedMs, dx, dy }) {
  if (Math.hypot(dx, dy) > LONG_PRESS_SLOP_PX && elapsedMs < LONG_PRESS_MS) return "scroll";
  if (elapsedMs >= LONG_PRESS_MS) return "drag";
  return "wait";
}

/** Status of the column under (x, y), or null. columns: [{ status, rect }]. */
export function resolveDropColumn(columns, x, y) {
  for (const c of columns) {
    const r = c.rect;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return c.status;
  }
  return null;
}

/** Scroll step toward an edge when the pointer is within EDGE_PX of it (negative = toward start). */
export function edgeScrollDelta(pos, start, end, edge = EDGE_PX, max = MAX_SCROLL_STEP) {
  if (end - start <= edge * 2) return 0;
  if (pos < start + edge) return -Math.round(max * Math.min(1, (start + edge - pos) / edge));
  if (pos > end - edge) return Math.round(max * Math.min(1, (pos - (end - edge)) / edge));
  return 0;
}

export function ghostTransform(x, y, offX, offY, reduced) {
  return `translate3d(${Math.round(x - offX)}px, ${Math.round(y - offY)}px, 0)${reduced ? "" : ` rotate(${DRAG_TILT_DEG}deg)`}`;
}
