import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutNodes, nodeLook, graphKey, STATUS_COLORS } from "../../src/three/workflowGraph3d.js";

test("layoutNodes centers nodes and flips y", () => {
  const m = layoutNodes([{ id: "a", x: 0, y: 0 }, { id: "b", x: 220, y: 110 }]);
  assert.deepEqual(m.get("a"), [-1, 0.5, 0]);
  assert.deepEqual(m.get("b"), [1, -0.5, 0]);
  assert.equal(layoutNodes([]).size, 0);
});

test("nodeLook maps execution status to colors (Req 6.4)", () => {
  assert.equal(nodeLook("#123456").edge, "#123456");
  assert.equal(nodeLook("#123456", "running").edge, STATUS_COLORS.running);
  assert.equal(nodeLook("#123456", "running").pulse, true);
  assert.equal(nodeLook("#123456", "succeeded").edge, STATUS_COLORS.succeeded);
  assert.equal(nodeLook("#123456", "failed").edge, STATUS_COLORS.failed);
  assert.ok(nodeLook("#123456", "skipped").opacity < 1);
  assert.ok(nodeLook("#123456", null, true).scale > 1);
});

test("graphKey changes on structure, not on statuses", () => {
  const n = [{ id: "a", type: "trigger", x: 0, y: 0 }];
  assert.equal(graphKey(n, []), graphKey([{ ...n[0] }], []));
  assert.notEqual(graphKey(n, []), graphKey([{ ...n[0], x: 5 }], []));
  assert.notEqual(graphKey(n, []), graphKey(n, [{ id: "e", source: "a", target: "a" }]));
});
