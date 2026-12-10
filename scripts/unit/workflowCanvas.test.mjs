import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { workflowReducer, initGraph } from "../../src/pages/dashboard/workflowReducer.js";

const base = () => initGraph({ name: " W ", nodes: [{ id: "trigger", type: "trigger", x: 10.4, y: 20, settings: { event: "manual" } }], edges: [] });

test("initGraph normalizes the stored workflow", () => {
  const g = base();
  assert.equal(g.name, "W");
  assert.equal(g.nodes[0].x, 10);
});

test("addNode adds a node of that type at the position with a unique id", () => {
  let g = workflowReducer(base(), { type: "addNode", nodeType: "create_task", x: 100.6, y: 50 });
  g = workflowReducer(g, { type: "addNode", nodeType: "create_task", x: 0, y: 0 });
  assert.equal(g.nodes.length, 3);
  assert.deepEqual([g.nodes[1].x, g.nodes[1].y, g.nodes[1].type], [101, 50, "create_task"]);
  assert.notEqual(g.nodes[1].id, g.nodes[2].id);
  assert.equal(workflowReducer(g, { type: "addNode", nodeType: "trigger" }), g, "second trigger ignored");
  assert.equal(workflowReducer(g, { type: "addNode", nodeType: "bogus" }), g);
});

test("connect adds edges, supports condition handles and rejects bad links", () => {
  let g = workflowReducer(base(), { type: "addNode", nodeType: "condition" });
  g = workflowReducer(g, { type: "addNode", nodeType: "notify" });
  const [, c, n] = g.nodes.map((x) => x.id);
  g = workflowReducer(g, { type: "connect", source: "trigger", target: c });
  g = workflowReducer(g, { type: "connect", source: c, sourceHandle: "false", target: n });
  assert.deepEqual(g.edges.map((e) => [e.source, e.sourceHandle, e.target]), [["trigger", "out", c], [c, "false", n]]);
  for (const bad of [
    { source: n, target: "trigger" },
    { source: n, target: n },
    { source: c, sourceHandle: "out", target: n },
    { source: c, sourceHandle: "false", target: n },
    { source: "missing", target: n },
  ]) assert.equal(workflowReducer(g, { type: "connect", ...bad }), g);
});

test("removeNode drops the node and every connected edge", () => {
  let g = workflowReducer(base(), { type: "addNode", nodeType: "create_task" });
  g = workflowReducer(g, { type: "addNode", nodeType: "notify" });
  const [t, a, b] = g.nodes.map((x) => x.id);
  g = workflowReducer(g, { type: "connect", source: t, target: a });
  g = workflowReducer(g, { type: "connect", source: a, target: b });
  g = workflowReducer(g, { type: "removeNode", id: a });
  assert.deepEqual(g.nodes.map((x) => x.id), [t, b]);
  assert.equal(g.edges.length, 0);
});

test("property: after any action sequence, edges only reference existing nodes and ids are unique", () => {
  const types = ["condition", "run_agent", "create_task", "notify"];
  const action = fc.oneof(
    fc.record({ type: fc.constant("addNode"), nodeType: fc.constantFrom(...types), x: fc.integer(), y: fc.integer() }),
    fc.record({ type: fc.constant("connect"), s: fc.nat(6), t: fc.nat(6), sourceHandle: fc.constantFrom("out", "true", "false") }),
    fc.record({ type: fc.constant("removeNode"), s: fc.nat(6) }),
  );
  fc.assert(fc.property(fc.array(action, { maxLength: 30 }), (actions) => {
    let g = base();
    for (const a of actions) {
      const ids = g.nodes.map((n) => n.id);
      const pick = (i) => ids[i % Math.max(ids.length, 1)];
      if (a.type === "connect") g = workflowReducer(g, { type: "connect", source: pick(a.s), target: pick(a.t), sourceHandle: a.sourceHandle });
      else if (a.type === "removeNode") g = workflowReducer(g, { type: "removeNode", id: pick(a.s) });
      else g = workflowReducer(g, a);
    }
    const ids = new Set(g.nodes.map((n) => n.id));
    assert.equal(ids.size, g.nodes.length);
    assert.equal(new Set(g.edges.map((e) => e.id)).size, g.edges.length);
    for (const e of g.edges) assert.ok(ids.has(e.source) && ids.has(e.target));
  }));
});
