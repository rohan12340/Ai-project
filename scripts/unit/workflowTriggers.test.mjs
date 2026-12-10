// Workflow triggers and loop guard (Requirements 3.1, 3.2, 3.3, 3.5) against the in-memory store.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { sanitizeEnv } from "../test-server.mjs";
let store, engine, agents, ops, ws;
before(async () => {
  const clean = sanitizeEnv(process.env, { port: 4197 });
  for (const k of Object.keys(process.env)) if (!(k in clean)) delete process.env[k];
  Object.assign(process.env, clean);
  store = await import("../../api/_store.js");
  engine = await import("../../api/_workflowEngine.js");
  agents = await import("../../api/_agents.js");
  ops = await import("../../api/_ops.js");
  ws = await import("../../api/_workspace.js");
});
let seq = 0;
const flow = (id, event, { enabled = true, projectId = "p1" } = {}) => ({
  id, projectId, name: id, enabled, edges: [],
  nodes: [{ id: "a", type: "trigger", x: 0, y: 0, settings: { event } }],
});
async function seed(wfs) {
  const u = `trig${++seq}`;
  for (const wf of wfs) await store.appPut(u, `WF#${wf.id}`, wf);
  return u;
}
const fire = (u, event, task) => ws.actorStore.run({ actorId: "actor1" }, () => engine.fireWorkflows(u, event, task));

test("fires only enabled workflows in the task's project with a matching trigger event", async () => {
  const u = await seed([flow("w1", "task_created"), flow("w2", "task_done"), flow("w3", "task_created", { enabled: false }), flow("w4", "task_created", { projectId: "p2" })]);
  const execs = await fire(u, "task_created", { id: "t1", projectId: "p1", title: "x" });
  assert.deepEqual(execs.map((e) => e.workflowId), ["w1"]);
  assert.equal(execs[0].actorId, "actor1");
  assert.equal(execs[0].event, "task_created");
  assert.equal(execs[0].taskId, "t1");
  const done = await fire(u, "task_done", { id: "t1", projectId: "p1", title: "x", status: "done" });
  assert.deepEqual(done.map((e) => e.workflowId), ["w2"]);
});

test("loop guard: agent/workflow-created or workflow-updated tasks fire neither workflows nor rules", async () => {
  const u = await seed([flow("w1", "task_created"), flow("w2", "task_done")]);
  for (const task of [
    { id: "t1", projectId: "p1", createdBy: "agent" },
    { id: "t2", projectId: "p1", createdBy: "workflow" },
    { id: "t3", projectId: "p1", updatedBy: "workflow" },
  ]) {
    assert.equal((await fire(u, "task_created", task)).length, 0);
    assert.equal((await fire(u, "task_done", task)).length, 0);
    assert.equal((await agents.fireRules(u, "task_done", task)).length, 0);
  }
});

test("patchTaskRecord marks the writer; a user patch clears a workflow mark so later changes fire", async () => {
  const u = await seed([flow("w1", "task_done")]);
  const task = { sk: "TASK#t9", id: "t9", projectId: "p1", title: "x", status: "todo" };
  await store.appPut(u, task.sk, task);
  const { next: byWf } = await ops.patchTaskRecord(u, task, { status: "in_progress" }, { updatedBy: "workflow" });
  assert.equal(byWf.updatedBy, "workflow");
  const { next: byUser, becameDone } = await ops.patchTaskRecord(u, byWf, { status: "done" });
  assert.equal(becameDone, true);
  assert.equal(byUser.updatedBy, null);
  assert.equal((await fire(u, "task_done", byUser)).length, 1);
});
