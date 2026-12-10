// Pure minimap math: world bounds, world->minimap scale, visible rect, click-to-center.
export const MINI_W = 160;
export const MINI_H = 110;
const PAD = 40;

// Bounds covering all nodes plus the current visible area, so the viewport rect stays on the map.
export function minimapLayout(nodes, view, size, nodeW, nodeH) {
  if (!nodes.length) return null;
  const vis = size.w && size.h
    ? { x: -view.x / view.k, y: -view.y / view.k, w: size.w / view.k, h: size.h / view.k }
    : null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) {
    x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + nodeW); y1 = Math.max(y1, n.y + nodeH);
  }
  if (vis) {
    x0 = Math.min(x0, vis.x); y0 = Math.min(y0, vis.y);
    x1 = Math.max(x1, vis.x + vis.w); y1 = Math.max(y1, vis.y + vis.h);
  }
  x0 -= PAD; y0 -= PAD; x1 += PAD; y1 += PAD;
  const s = Math.min(MINI_W / (x1 - x0), MINI_H / (y1 - y0));
  // Center the content inside the minimap.
  const ox = (MINI_W - (x1 - x0) * s) / 2 - x0 * s;
  const oy = (MINI_H - (y1 - y0) * s) / 2 - y0 * s;
  return { s, ox, oy, vis };
}

export const toMini = (L, x, y) => ({ x: x * L.s + L.ox, y: y * L.s + L.oy });

// View that centers world point under minimap point (mx, my), keeping zoom.
export function centerViewAt(L, mx, my, view, size) {
  const wx = (mx - L.ox) / L.s, wy = (my - L.oy) / L.s;
  return { x: size.w / 2 - wx * view.k, y: size.h / 2 - wy * view.k, k: view.k };
}
