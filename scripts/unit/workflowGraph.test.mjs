import { test } from "node:test";
import assert from "node:assert/strict";
import { validateGraph, topoOrder, removeNode, normalizeWorkflow, WF_LIMITS, planExecution, renderTemplate } from "../../api/_workflowGraph.js";

const trig = { id: "t", type: "trigger", x: 0, y: 0, settings: { event: "manual" } };
const cond = { id: "c", type: "condition", x: 0, y: 0, settings: { field: "status", op: "equals", value: "done" } };
const task = { id: "k", type: "create_task", x: 0, y: 0, settings: { title: "Follow up" } };
const valid = {
  nodes: [trig, cond, task],
  edges: [{ id: "e1", source: "t", sourceHandle: "out", target: "c" }, { id: "e2", source: "c", sourceHandle: "true", target: "k" }],
};

test("valid graph passes and orders nodes", () => {
  assert.deepEqual(validateGraph(valid), { ok: true, errors: [] });
  assert.deepEqual(topoOrder(valid.nodes, valid.edges), ["t", "c", "k"]);
});

test("rejects missing trigger, cycles, dangling and into-trigger edges", () => {
  assert.equal(validateGraph({ nodes: [task], edges: [] }).ok, false);
  const cyc = { nodes: valid.nodes, edges: [...valid.edges, { id: "e3", source: "k", sourceHandle: "out", target: "c" }] };
  assert.ok(validateGraph(cyc).errors.some((e) => /cycle/.test(e.message)));
  assert.throws(() => topoOrder(cyc.nodes, cyc.edges));
  const dangling = validateGraph({ nodes: [trig], edges: [{ id: "e9", source: "t", sourceHandle: "out", target: "x" }] });
  assert.equal(dangling.errors[0].edgeId, "e9");
  const into = validateGraph({ nodes: [trig, task], edges: [{ id: "e8", source: "k", sourceHandle: "out", target: "t" }] });
  assert.ok(into.errors.some((e) => e.edgeId === "e8"));
});

test("bad settings name the node and field; limits enforced", () => {
  const r = validateGraph({ nodes: [trig, { ...task, settings: {} }], edges: [] });
  assert.deepEqual(r.errors, [{ nodeId: "k", message: "title is required." }]);
  const many = Array.from({ length: WF_LIMITS.nodes }, (_, i) => ({ ...task, id: `n${i}` }));
  assert.equal(validateGraph({ nodes: [trig, ...many], edges: [] }).ok, false);
});

test("removeNode drops incident edges; normalize is idempotent", () => {
  const g = removeNode(valid, "c");
  assert.deepEqual(g.nodes.map((n) => n.id), ["t", "k"]);
  assert.deepEqual(g.edges, []);
  const n = normalizeWorkflow({ name: " W ", extra: 1, nodes: [{ ...trig, x: 1.6, junk: 1, settings: { event: "manual", z: 1 } }], edges: [] });
  assert.deepEqual(n, { name: "W", enabled: false, nodes: [{ id: "t", type: "trigger", x: 2, y: 0, settings: { event: "manual" } }], edges: [] });
  assert.deepEqual(normalizeWorkflow(JSON.parse(JSON.stringify(n))), n);
});
test("planExecution: trigger first, branches follow condition result, skips the other side", () => {
  const other = { ...task, id: "o" };
  const g = { nodes: [trig, cond, task, other], edges: [...valid.edges, { id: "e3", source: "c", sourceHandle: "false", target: "o" }] };
  assert.deepEqual(planExecution(g, {}), { runnable: ["t"], skipped: [] });
  assert.deepEqual(planExecution(g, { t: { status: "succeeded" } }), { runnable: ["c"], skipped: [] });
  const r = { t: { status: "succeeded" }, c: { status: "succeeded", output: { result: false } } };
  assert.deepEqual(planExecution(g, r), { runnable: ["o"], skipped: ["k"] });
});
test("planExecution: a failure skips every unfinished node", () => {
  assert.deepEqual(planExecution(valid, { t: { status: "failed" } }), { runnable: [], skipped: ["c", "k"] });
});
test("renderTemplate fills paths, blanks unknowns, never re-expands", () => {
  const scope = { task: { title: "{{task.secret}}", secret: "x" }, nodes: { a: { output: { n: 3 } } } };
  assert.equal(renderTemplate("T={{task.title}} n={{ nodes.a.output.n }} u={{nope.x}}", scope), "T={{task.secret}} n=3 u=");
});
