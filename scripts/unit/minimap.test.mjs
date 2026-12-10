import { test } from "node:test";
import assert from "node:assert/strict";
import { MINI_W, MINI_H, minimapLayout, toMini, centerViewAt } from "../../src/pages/dashboard/minimap.js";

const nodes = [{ x: 0, y: 0 }, { x: 800, y: 400 }];
const size = { w: 1000, h: 600 };

test("minimapLayout returns null with no nodes", () => {
  assert.equal(minimapLayout([], { x: 0, y: 0, k: 1 }, size, 200, 58), null);
});

test("visible rect follows pan/zoom and fits in minimap", () => {
  const view = { x: -100, y: -50, k: 2 };
  const L = minimapLayout(nodes, view, size, 200, 58);
  assert.deepEqual(L.vis, { x: 50, y: 25, w: 500, h: 300 });
  const a = toMini(L, L.vis.x, L.vis.y), b = toMini(L, L.vis.x + L.vis.w, L.vis.y + L.vis.h);
  for (const p of [a, b]) { assert.ok(p.x >= 0 && p.x <= MINI_W); assert.ok(p.y >= 0 && p.y <= MINI_H); }
});

test("centerViewAt puts the clicked world point at canvas center", () => {
  const view = { x: 0, y: 0, k: 1.5 };
  const L = minimapLayout(nodes, view, size, 200, 58);
  const m = toMini(L, 300, 200);
  const v = centerViewAt(L, m.x, m.y, view, size);
  assert.equal(v.k, 1.5);
  assert.ok(Math.abs(300 * v.k + v.x - size.w / 2) < 1e-6);
  assert.ok(Math.abs(200 * v.k + v.y - size.h / 2) < 1e-6);
});
