import { test } from "node:test";
import assert from "node:assert/strict";
import { activeEdges, edgeCurve, edgeD, isExecutionActive, pointOnCurve } from "../../src/pages/dashboard/edgePath.js";
import { createParticleLayer } from "../../src/pages/dashboard/particleLayer.js";

test("edgeD matches the SVG path format and curve endpoints", () => {
  assert.equal(edgeD(0, 0, 200, 50), "M0,0 C100,0 100,50 200,50");
  assert.equal(edgeD(0, 0, 10, 0), "M0,0 C40,0 -30,0 10,0");
});

test("pointOnCurve hits endpoints and stays within control hull", () => {
  const c = edgeCurve(10, 20, 300, 120);
  assert.deepEqual(pointOnCurve(c, 0), { x: 10, y: 20 });
  assert.deepEqual(pointOnCurve(c, 1), { x: 300, y: 120 });
  for (let i = 0; i <= 20; i++) {
    const p = pointOnCurve(c, i / 20);
    assert.ok(p.y >= 20 - 1e-9 && p.y <= 120 + 1e-9);
  }
});

test("activeEdges: succeeded source into running/pending target, matching condition handle", () => {
  const edges = [
    { id: "a", source: "t", target: "c", sourceHandle: "out" },
    { id: "b", source: "c", target: "x", sourceHandle: "true" },
    { id: "d", source: "c", target: "y", sourceHandle: "false" },
  ];
  const st = { t: "succeeded", c: "succeeded", x: "running", y: "pending" };
  assert.deepEqual(activeEdges(edges, st).map((e) => e.id), ["b", "d"]);
  assert.deepEqual(activeEdges(edges, st, { c: { handle: "true" } }).map((e) => e.id), ["b"]);
  assert.deepEqual(activeEdges(edges, { t: "running" }), []);
  assert.equal(isExecutionActive(st), true);
  assert.equal(isExecutionActive({ t: "succeeded", c: "pending" }), false);
});

test("particle layer bursts age out", () => {
  const l = createParticleLayer();
  l.addBurst(0, 0, "#fff", 10, { life: 100 });
  assert.equal(l.bursts.length, 10);
  l.step(50);
  assert.equal(l.bursts.length, 10);
  l.step(60);
  assert.equal(l.bursts.length, 0);
});
