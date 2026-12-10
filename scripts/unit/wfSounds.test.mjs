import { test } from "node:test";
import assert from "node:assert/strict";
import { soundsForTransition as s } from "../../src/pages/dashboard/wfSounds.js";

const ex = (status, nodes) => ({ status, nodes: Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, { status: v }])) });
const names = (r) => r.map((x) => x.name);

test("silent when not watched or on first load of a finished execution", () => {
  assert.deepEqual(s(null, ex("succeeded", { a: "succeeded" }), { watched: false, prevStatus: "running" }), []);
  assert.deepEqual(s(null, ex("succeeded", { a: "succeeded" }), { watched: true, firstLoad: true }), []);
  assert.deepEqual(s(null, ex("failed", {}), { watched: true, firstLoad: true }), []);
});

test("start on queued→running only if not already played", () => {
  assert.deepEqual(names(s({}, ex("running", {}), { watched: true, prevStatus: "queued" })), ["start"]);
  assert.deepEqual(s({}, ex("running", {}), { watched: true, prevStatus: "queued", startPlayed: true }), []);
});

test("tick per newly succeeded node with rising step", () => {
  const prev = ex("running", { a: "succeeded", b: "running" }).nodes;
  const r = s(prev, ex("running", { a: "succeeded", b: "succeeded", c: "succeeded" }), { watched: true, prevStatus: "running" });
  assert.deepEqual(r, [{ name: "tick", step: 2 }, { name: "tick", step: 3 }]);
});

test("success and failure at end of a running execution", () => {
  assert.deepEqual(names(s({}, ex("succeeded", {}), { watched: true, prevStatus: "running" })), ["success"]);
  assert.deepEqual(names(s({}, ex("failed", {}), { watched: true, prevStatus: "running" })), ["failure"]);
  assert.deepEqual(names(s({}, ex("stopped", {}), { watched: true, prevStatus: "queued" })), ["failure"]);
  assert.deepEqual(s({}, ex("succeeded", {}), { watched: true, prevStatus: "succeeded" }), []);
});
