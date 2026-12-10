// Workflows end to end through dispatch() against the in-memory store: task triggers, loop guard,
// disabled workflows, async start, role re-check, time limit, run_agent, notify and activity
// (Requirements 3.1–3.6, 4.7–4.11). Covers what workflows/workflowEngine/workflowTriggers tests don't.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { sanitizeEnv } from "../test-server.mjs";
let dispatch, engine;
before(async () => {
  const clean = sanitizeEnv(process.env, { port: 4196 });
  for (const k of Object.keys(process.env)) if (!(k in clean)) delete process.env[k];
  Object.assign(process.env, clean);
  ({ dispatch } = await import("../../api/handler.js"));
  await import("../../api/_store.js");
  engine = await import("../../api/_workflowEngine.js");
});
let ipSeq = 0;
async function call(session, method, path, body, ws) {
  const [p, query = ""] = path.split("?");
  const headers = {};
  if (ws) headers["x-workspace"] = ws;
  return dispatch({
    method, path: p, query, headers, cookies: session ? [session] : [],
    rawBody: body === undefined ? "" : JSON.stringify(body), sourceIp: `10.9.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250}`,
  });
}
async function signIn(email) {
  const send = await call(null, "POST", "/api/otp", { action: "send", channel: "email", email, purpose: "login" });
  assert.equal(send.status, 200, JSON.stringify(send.body));
  const verify = await call(null, "POST", "/api/otp", { action: "verify", channel: "email", email, code: send.body.code, purpose: "login" });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  return verify.cookies[0].split(";")[0];
}
let n = 0;
const uniq = (name) => `${name}${++n}-${Date.now()}@example.com`;
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function project(s, ws) {
  const p = await call(s, "POST", "/api/projects", { name: "E2E" }, ws);
  assert.equal(p.status, 201, JSON.stringify(p.body));
  return p.body.project;
}
const trigger = (event) => ({ id: "t", type: "trigger", x: 0, y: 0, settings: { event } });
async function workflow(s, projectId, event, extra = [], { enabled = true, ws } = {}) {
  const r = await call(s, "POST", "/api/workflows", {
    projectId, name: `On ${event}`, enabled,
    nodes: [trigger(event), ...extra],
    edges: extra.map((e, i) => ({ id: `e${i}`, source: "t", sourceHandle: "out", target: e.id })),
  }, ws);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.workflow;
}
const execs = async (s, wfId, ws) => (await call(s, "GET", `/api/workflows/${enc(wfId)}/executions`, undefined, ws)).body.executions;
async function settled(s, wfId, count = 1, ws) {
  for (let i = 0; i < 200; i++) {
    const list = await execs(s, wfId, ws);
    if (list.length >= count && list.every((e) => !["queued", "running"].includes(e.status))) return list;
    await sleep(20);
  }
  throw new Error("executions did not finish");
}
const createTaskNode = { id: "c", type: "create_task", x: 200, y: 0, settings: { title: "Follow up {{task.title}}" } };

test("task_created and task_done start executions; disabled workflows and other events don't (3.1, 3.2, 3.5)", async () => {
  const s = await signIn(uniq("trig"));
  const p = await project(s);
  const created = await workflow(s, p.id, "task_created");
  const done = await workflow(s, p.id, "task_done");
  const off = await workflow(s, p.id, "task_created", [], { enabled: false });
  const task = (await call(s, "POST", "/api/tasks", { projectId: p.id, title: "Ship" })).body.task;
  const c = await settled(s, created.id, 1);
  assert.equal(c.length, 1);
  assert.equal(c[0].event, "task_created");
  assert.equal(c[0].taskId, task.id);
  assert.equal(c[0].status, "succeeded", JSON.stringify(c[0]));
  assert.equal((await execs(s, done.id)).length, 0);
  const patched = await call(s, "PATCH", `/api/tasks/${enc(task.id)}`, { status: "done" });
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  const d = await settled(s, done.id, 1);
  assert.equal(d.length, 1);
  assert.equal(d[0].event, "task_done");
  assert.equal((await execs(s, created.id)).length, 1);
  assert.equal((await execs(s, off.id)).length, 0);
});

test("loop guard: a task created by a workflow doesn't trigger task_created again (3.3)", async () => {
  const s = await signIn(uniq("loop"));
  const p = await project(s);
  const wf = await workflow(s, p.id, "task_created", [createTaskNode]);
  await call(s, "POST", "/api/tasks", { projectId: p.id, title: "Seed" });
  await settled(s, wf.id, 1);
  await sleep(100); // give a (wrong) second execution time to appear
  const list = await settled(s, wf.id, 1);
  assert.equal(list.length, 1);
  assert.equal(list[0].status, "succeeded", JSON.stringify(list[0]));
  const tasks = (await call(s, "GET", `/api/tasks?projectId=${enc(p.id)}`)).body.tasks;
  assert.equal(tasks.length, 2);
  assert.ok(tasks.some((t) => t.title === "Follow up Seed"));
});

test("run now returns a queued execution before it finishes, then it succeeds (3.4, 3.6)", async () => {
  const s = await signIn(uniq("async"));
  const p = await project(s);
  const wf = await workflow(s, p.id, "manual", [createTaskNode]);
  const r = await call(s, "POST", `/api/workflows/${enc(wf.id)}/run`, {});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.execution.status, "queued");
  assert.equal(r.body.execution.event, "manual");
  const [done] = await settled(s, wf.id, 1);
  assert.equal(done.id, r.body.execution.id);
  assert.equal(done.status, "succeeded", JSON.stringify(done));
});

test("an actor demoted to viewer before the execution runs makes it fail (4.7)", async () => {
  const owner = await signIn(uniq("owner"));
  const ws = (await call(owner, "POST", "/api/orgs", { name: "E2E Org" })).body.org.id;
  const p = await project(owner, ws);
  const wf = await workflow(owner, p.id, "manual", [createTaskNode], { ws });
  const email = uniq("member");
  const inv = await call(owner, "POST", `/api/orgs/${ws}/invites`, { email, role: "member" });
  const member = await signIn(email);
  assert.equal((await call(member, "POST", `/api/invites/${inv.body.link.split("/invite/")[1]}/accept`)).status, 200);
  const m = (await call(owner, "GET", `/api/orgs/${ws}/members`)).body.members.find((x) => x.email === email);
  const u = `org:${ws}`;
  const exec = await engine.enqueueExecution(u, wf, { event: "manual", actorId: m.userId }, { start: false });
  assert.equal((await call(owner, "PATCH", `/api/orgs/${ws}/members/${enc(m.userId)}`, { role: "viewer" })).status, 200);
  const out = await engine.executeWorkflow(u, exec.sk);
  assert.equal(out.status, "failed");
  assert.match(out.stopReason, /no longer run/);
  assert.equal(out.nodes.c.status, "skipped");
});

test("time limit stops an execution with 'Time limit reached' (4.8)", async () => {
  const s = await signIn(uniq("clock"));
  const p = await project(s);
  const wf = await workflow(s, p.id, "manual", [createTaskNode]);
  const userId = (await call(s, "GET", "/api/auth/me")).body.user.id;
  assert.ok(userId);
  const u = userId; // personal workspace partition is the user id
  let t = 0;
  const exec = await engine.enqueueExecution(u, wf, { event: "manual", actorId: userId }, { start: false });
  const handlers = { ...engine.NODE_HANDLERS, trigger: () => { t += engine.TIME_LIMIT_MS; return { task: null }; } };
  const out = await engine.executeWorkflow(u, exec.sk, { handlers, now: () => t });
  assert.equal(out.status, "stopped");
  assert.equal(out.stopReason, "Time limit reached");
  assert.equal(out.nodes.c.status, "skipped");
});

test("run_agent goes through the real agent run path so AI spend limits apply; activity records the failure (4.9, 4.11)", async () => {
  const s = await signIn(uniq("agent"));
  const p = await project(s);
  const agent = (await call(s, "POST", "/api/agents", { projectId: p.id, name: "Sum", action: "summarize" })).body.agent;
  const wf = await workflow(s, p.id, "task_created", [{ id: "r", type: "run_agent", x: 200, y: 0, settings: { agentId: agent.id } }]);
  const task = (await call(s, "POST", "/api/tasks", { projectId: p.id, title: "Summarize me" })).body.task;
  const [exec] = await settled(s, wf.id, 1);
  // The test env has a $0 daily AI limit, so the agent run itself is refused by the spend check.
  assert.equal(exec.status, "failed", JSON.stringify(exec));
  assert.match(exec.nodes.r.error, /AI limit/);
  const runs = (await call(s, "GET", "/api/runs")).body.runs || [];
  const run = runs.find((x) => x.agentId === agent.id);
  assert.ok(run, JSON.stringify(runs));
  assert.equal(run.trigger, "workflow");
  assert.equal(run.taskId, task.id);
  const acts = (await call(s, "GET", `/api/activity?projectId=${enc(p.id)}`)).body.activity;
  assert.ok(acts.some((a) => a.type === "workflow_failed" && a.entityId === wf.id), JSON.stringify(acts.map((a) => a.type)));
});

test("notify delivers through a project integration; activity records success (4.10, 4.11)", async () => {
  const s = await signIn(uniq("notify"));
  const p = await project(s);
  const integ = await call(s, "POST", "/api/integrations", { projectId: p.id, type: "email" });
  assert.equal(integ.status, 201, JSON.stringify(integ.body));
  const wf = await workflow(s, p.id, "manual", [{ id: "n", type: "notify", x: 200, y: 0, settings: { integrationId: integ.body.integration.id, message: "Done {{task.title}}" } }]);
  const task = (await call(s, "POST", "/api/tasks", { projectId: p.id, title: "Ping" })).body.task;
  const r = await call(s, "POST", `/api/workflows/${enc(wf.id)}/run`, { taskId: task.id });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await settled(s, wf.id, 1);
  const exec = (await call(s, "GET", `/api/workflows/${enc(wf.id)}/executions/${enc(r.body.execution.id)}`)).body.execution;
  assert.equal(exec.status, "succeeded", JSON.stringify(exec));
  assert.equal(typeof exec.nodes.n.output.delivered, "boolean"); // false here: no SMTP in the test env
  const i = (await call(s, "GET", `/api/integrations?projectId=${enc(p.id)}`)).body.integrations[0];
  assert.ok(i.lastDeliveryAt, JSON.stringify(i));
  const acts = (await call(s, "GET", `/api/activity?projectId=${enc(p.id)}`)).body.activity;
  assert.ok(acts.some((a) => a.type === "workflow_succeeded" && a.entityId === wf.id), JSON.stringify(acts.map((a) => a.type)));
});
