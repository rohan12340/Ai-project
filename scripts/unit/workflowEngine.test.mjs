// Workflow_Engine examples against the in-memory store (no AWS, no network).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { sanitizeEnv } from "../test-server.mjs";

let store, engine;
before(async () => {
  const clean = sanitizeEnv(process.env, { port: 4198 });
  for (const k of Object.keys(process.env)) if (!(k in clean)) delete process.env[k];
  Object.assign(process.env, clean);
  store = await import("../../api/_store.js");
  engine = await import("../../api/_workflowEngine.js");
});

let seq = 0;
async function setup(nodes, edges, task = { id: "t1", title: "Fix bug", status: "todo", priority: "high" }) {
  const u = `wfuser${++seq}`;
  const wf = { id: `wf${seq}`, projectId: "p1", name: "Flow", enabled: true, nodes, edges, runs: 0, failures: 0 };
  await store.appPut(u, `WF#${wf.id}`, wf);
  await store.appPut(u, `TASK#${task.id}`, task);
  const exec = await engine.enqueueExecution(u, wf, { event: "task_created", task, actorId: u }, { start: false });
  return { u, wf, exec };
}
const trig = { id: "a", type: "trigger", x: 0, y: 0, settings: { event: "task_created" } };
const cond = { id: "c", type: "condition", x: 0, y: 0, settings: { field: "priority", op: "equals", value: "high" } };
const node = (id, type = "create_task", settings = {}) => ({ id, type, x: 0, y: 0, settings });

test("enqueueExecution writes a queued execution with every node pending and a 30-day ttl", async () => {
  const { u, exec } = await setup([trig, node("b")], [{ id: "e1", source: "a", sourceHandle: "out", target: "b" }]);
  assert.ok(exec.sk.startsWith("WFX#wf"));
  const saved = await store.appGet(u, exec.sk);
  assert.equal(saved.status, "queued");
  assert.deepEqual(Object.values(saved.nodes).map((n) => n.status), ["pending", "pending"]);
  assert.ok(saved.ttl - Date.now() / 1000 > 29 * 86400);
});

test("condition branches: matching branch runs, other is skipped; templates render; counters and activity update", async () => {
  const seen = [];
  const handlers = { ...engine.NODE_HANDLERS, create_task: (_ctx, s) => { seen.push(s.title); return { ok: s.title }; } };
  const { u, wf, exec } = await setup(
    [trig, cond, node("yes", "create_task", { title: "Follow up {{task.title}} ({{nodes.c.output.result}})" }), node("no", "create_task", { title: "no" })],
    [{ id: "e1", source: "a", sourceHandle: "out", target: "c" }, { id: "e2", source: "c", sourceHandle: "true", target: "yes" }, { id: "e3", source: "c", sourceHandle: "false", target: "no" }],
  );
  const out = await engine.executeWorkflow(u, exec.sk, { handlers });
  assert.equal(out.status, "succeeded");
  assert.equal(out.nodes.c.output.result, true);
  assert.equal(out.nodes.yes.status, "succeeded");
  assert.equal(out.nodes.no.status, "skipped");
  assert.deepEqual(seen, ["Follow up Fix bug (true)"]);
  const fresh = await store.appGet(u, `WF#${wf.id}`);
  assert.equal(fresh.runs, 1);
  assert.equal(fresh.failures, 0);
  assert.ok(fresh.lastRunAt);
  const acts = await store.appQuery(u, { prefix: "ACT#" });
  assert.ok(acts.some((a) => a.type === "workflow_succeeded" && a.entityId === wf.id));
});

test("a failing node fails the execution and skips the rest; outputs are clipped to 2 KB", async () => {
  const handlers = { ...engine.NODE_HANDLERS, create_task: () => ({ big: "x".repeat(5000) }) };
  const { u, wf, exec } = await setup(
    [trig, node("b"), node("f", "notify")],
    [{ id: "e1", source: "a", sourceHandle: "out", target: "b" }, { id: "e2", source: "b", sourceHandle: "out", target: "f" }],
  );
  const out = await engine.executeWorkflow(u, exec.sk, { handlers });
  assert.ok(Buffer.byteLength(JSON.stringify(out.nodes.b.output)) <= 2048);
  assert.equal(out.nodes.f.status, "failed");
  assert.equal(out.nodes.f.error, "Integration not found.");
  assert.equal(out.status, "failed");
  assert.equal((await store.appGet(u, `WF#${wf.id}`)).failures, 1);
});

test("time limit stops the execution and skips unfinished nodes", async () => {
  let t = 0;
  const handlers = { ...engine.NODE_HANDLERS, create_task: () => { t += 150_000; return {}; } };
  const { u, exec } = await setup(
    [trig, node("b"), node("d")],
    [{ id: "e1", source: "a", sourceHandle: "out", target: "b" }, { id: "e2", source: "b", sourceHandle: "out", target: "d" }],
  );
  const out = await engine.executeWorkflow(u, exec.sk, { handlers, now: () => t });
  assert.equal(out.status, "stopped");
  assert.equal(out.stopReason, "Time limit reached");
  assert.equal(out.nodes.b.status, "succeeded");
  assert.equal(out.nodes.d.status, "skipped");
});

test("an actor without a role fails the execution before any node runs", async () => {
  const { u, wf } = await setup([trig], []);
  const exec = await engine.enqueueExecution(u, wf, { event: "manual", actorId: "someone-else" }, { start: false });
  const out = await engine.executeWorkflow(u, exec.sk);
  assert.equal(out.status, "failed");
  assert.equal(out.nodes.a.status, "skipped");
});

async function runNodes(nodes, extra = async () => {}) {
  const edges = nodes.map((n, i) => ({ id: `e${i}`, source: i ? nodes[i - 1].id : "a", sourceHandle: "out", target: n.id }));
  const ctx = await setup([trig, ...nodes], edges);
  await store.appPut(ctx.u, "PROJ#p1", { id: "p1", name: "Proj", status: "active" });
  await store.appPut(ctx.u, "TASK#t1", { id: "t1", projectId: "p1", title: "Fix bug", status: "todo", priority: "high" });
  await extra(ctx.u);
  return { ...ctx, out: await engine.executeWorkflow(ctx.u, ctx.exec.sk) };
}
test("create_task, update_task and create_report write records attributed to the workflow", async () => {
  const { u, out } = await runNodes([
    node("ct", "create_task", { title: "Follow up {{task.title}}", priority: "low", dueInDays: 3 }),
    node("ut", "update_task", { status: "in_progress" }),
    node("cr", "create_report", { title: "Summary", markdown: "# Hi", format: "docx" }),
  ]);
  assert.equal(out.status, "succeeded", JSON.stringify(out.nodes));
  const t = out.nodes.ct.output.task;
  assert.equal(t.title, "Follow up Fix bug");
  assert.equal(t.createdBy, "workflow");
  assert.equal(t.projectId, "p1");
  assert.equal(t.dueDate, new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10));
  const updated = await store.appGet(u, "TASK#t1");
  assert.equal(updated.status, "in_progress");
  assert.equal(updated.updatedBy, "workflow");
  const rep = await store.appGet(u, `REPORT#${out.nodes.cr.output.reportId}`);
  assert.equal(rep.format, "docx");
  const acts = await store.appQuery(u, { prefix: "ACT#" });
  assert.ok(acts.some((a) => a.type === "task_created" && a.actorId === u));
});
test("notify returns delivered for an enabled email integration and fails for a disabled one", async () => {
  const integ = (enabled) => async (u) => store.appPut(u, "INTEG#i1", { id: "i1", projectId: "p1", type: "email", email: "a@example.com", enabled, events: [] });
  const ok = await runNodes([node("n", "notify", { integrationId: "i1", message: "Done {{task.title}}" })], integ(true));
  assert.equal(ok.out.status, "succeeded");
  assert.equal(typeof ok.out.nodes.n.output.delivered, "boolean");
  const off = await runNodes([node("n", "notify", { integrationId: "i1", message: "x" })], integ(false));
  assert.equal(off.out.nodes.n.status, "failed");
});
test("run_agent enqueues a workflow-triggered run and rejects autonomous agents", async () => {
  const agent = (action) => async (u) => store.appPut(u, "AGENT#g1", { id: "g1", projectId: "p1", name: "Bot", action, model: "nova-lite", enabled: true });
  const { u, out } = await runNodes([node("r", "run_agent", { agentId: "g1" })], agent("summarize"));
  assert.ok(out.nodes.r.status === "succeeded" || out.nodes.r.error, JSON.stringify(out.nodes.r));
  const runs = await store.appQuery(u, { prefix: "RUN#" });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].trigger, "workflow");
  assert.equal(runs[0].actorId, u);
  if (out.nodes.r.status === "succeeded") assert.equal(out.nodes.r.output.runId, runs[0].id);
  const auto = await runNodes([node("r", "run_agent", { agentId: "g1" })], agent("autonomous"));
  assert.equal(auto.out.nodes.r.error, "Autonomous agents can't run in a workflow.");
});
test("write nodes require the member role", async () => {
  const { exec } = await setup([trig], []);
  await assert.rejects(engine.NODE_HANDLERS.create_task({ role: "viewer", wf: { projectId: "p1" }, u: "x" }, { title: "t" }), /role/);
  assert.ok(exec);
});
