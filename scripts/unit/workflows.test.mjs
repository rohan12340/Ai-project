// Workflow API (api/_workflow_routes.js): CRUD, validation, server-only checks, limits,
// workspace isolation and roles. Runs through dispatch() against the in-memory store.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { sanitizeEnv } from "../test-server.mjs";

let dispatch;
before(async () => {
  const clean = sanitizeEnv(process.env, { port: 4198 });
  for (const k of Object.keys(process.env)) if (!(k in clean)) delete process.env[k];
  Object.assign(process.env, clean);
  ({ dispatch } = await import("../../api/handler.js"));
});

let ipSeq = 0;
async function call(session, method, path, body, ws) {
  const [p, query = ""] = path.split("?");
  const headers = {};
  if (ws) headers["x-workspace"] = ws;
  return dispatch({
    method, path: p, query, headers, cookies: session ? [session] : [],
    rawBody: body === undefined ? "" : JSON.stringify(body), sourceIp: `10.8.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250}`,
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

async function setup(ws) {
  const s = ws?.session || await signIn(uniq("wf"));
  const p = await call(s, "POST", "/api/projects", { name: "WF base" }, ws?.id);
  assert.equal(p.status, 201, JSON.stringify(p.body));
  return { s, project: p.body.project };
}
const graph = (projectId, extra = [], name = "Flow") => ({
  projectId, name,
  nodes: [{ id: "t", type: "trigger", x: 0, y: 0, settings: { event: "task_created" } }, ...extra],
  edges: extra.map((e, i) => ({ id: `e${i}`, source: "t", sourceHandle: "out", target: e.id })),
});
const taskNode = { id: "c", type: "create_task", x: 200, y: 0, settings: { title: "Follow up" } };

test("create, list, get, update and delete a workflow", async () => {
  const { s, project } = await setup();
  const c = await call(s, "POST", "/api/workflows", graph(project.id, [taskNode]));
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const wf = c.body.workflow;
  assert.equal(wf.projectId, project.id);
  assert.equal(wf.nodes.length, 2);

  const l = await call(s, "GET", `/api/workflows?projectId=${enc(project.id)}`);
  assert.equal(l.status, 200);
  assert.deepEqual(l.body.workflows.map((w) => w.id), [wf.id]);

  const g = await call(s, "GET", `/api/workflows/${enc(wf.id)}`);
  assert.equal(g.status, 200);
  assert.equal(g.body.workflow.name, "Flow");

  const u = await call(s, "PUT", `/api/workflows/${enc(wf.id)}`, { ...graph(project.id, [], "Renamed") });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  assert.equal(u.body.workflow.name, "Renamed");
  assert.equal(u.body.workflow.nodes.length, 1);
  assert.equal((await call(s, "GET", `/api/workflows/${enc(wf.id)}`)).body.workflow.name, "Renamed");

  assert.equal((await call(s, "DELETE", `/api/workflows/${enc(wf.id)}`)).status, 200);
  assert.equal((await call(s, "GET", `/api/workflows/${enc(wf.id)}`)).status, 404);
});

test("invalid graphs are rejected with errors", async () => {
  const { s, project } = await setup();
  const noTrigger = { projectId: project.id, name: "Bad", nodes: [taskNode], edges: [] };
  const r = await call(s, "POST", "/api/workflows", noTrigger);
  assert.equal(r.status, 400);
  assert.ok(Array.isArray(r.body.errors) && r.body.errors.length > 0, JSON.stringify(r.body));

  const cyc = graph(project.id, [taskNode, { ...taskNode, id: "d" }]);
  cyc.edges.push({ id: "x1", source: "c", sourceHandle: "out", target: "d" }, { id: "x2", source: "d", sourceHandle: "out", target: "c" });
  const r2 = await call(s, "POST", "/api/workflows", cyc);
  assert.equal(r2.status, 400);
  assert.ok(r2.body.errors.length > 0);
});

test("run_agent must reference a non-autonomous agent in the project (2.6)", async () => {
  const { s, project } = await setup();
  const node = (agentId) => ({ id: "a", type: "run_agent", x: 200, y: 0, settings: { agentId } });
  const missing = await call(s, "POST", "/api/workflows", graph(project.id, [node("nope")]));
  assert.equal(missing.status, 400);
  assert.equal(missing.body.errors[0].nodeId, "a");

  const auto = await call(s, "POST", "/api/agents", { projectId: project.id, name: "Auto", action: "autonomous" });
  assert.equal(auto.status, 201, JSON.stringify(auto.body));
  const r = await call(s, "POST", "/api/workflows", graph(project.id, [node(auto.body.agent.id)]));
  assert.equal(r.status, 400);
  assert.match(r.body.errors[0].message, /Autonomous/);

  const plain = await call(s, "POST", "/api/agents", { projectId: project.id, name: "Plain", action: "summarize" });
  assert.equal(plain.status, 201, JSON.stringify(plain.body));
  assert.equal((await call(s, "POST", "/api/workflows", graph(project.id, [node(plain.body.agent.id)]))).status, 201);
});

test("notify must reference an integration in the project", async () => {
  const { s, project } = await setup();
  const r = await call(s, "POST", "/api/workflows", graph(project.id, [{ id: "n", type: "notify", x: 200, y: 0, settings: { integrationId: "missing", message: "hi" } }]));
  assert.equal(r.status, 400);
  assert.equal(r.body.errors[0].nodeId, "n");
  assert.match(r.body.errors[0].message, /integration/);
});

test("a project can have at most 20 workflows (2.8)", async () => {
  const { s, project } = await setup();
  for (let i = 0; i < 20; i++) assert.equal((await call(s, "POST", "/api/workflows", graph(project.id, [], `W${i}`))).status, 201);
  const r = await call(s, "POST", "/api/workflows", graph(project.id, [], "W21"));
  assert.equal(r.status, 400);
  assert.match(r.body.error, /20/);
});

test("other workspaces and non-members get 404 (7.1, 7.2)", async () => {
  const { s, project } = await setup();
  const wf = (await call(s, "POST", "/api/workflows", graph(project.id))).body.workflow;
  const other = await signIn(uniq("other"));
  assert.equal((await call(other, "GET", `/api/workflows/${enc(wf.id)}`)).status, 404);
  assert.equal((await call(other, "PUT", `/api/workflows/${enc(wf.id)}`, graph(project.id))).status, 404);
  assert.equal((await call(other, "DELETE", `/api/workflows/${enc(wf.id)}`)).status, 404);
  assert.deepEqual((await call(other, "GET", "/api/workflows")).body.workflows, []);

  const owner = await signIn(uniq("owner"));
  const ws = (await call(owner, "POST", "/api/orgs", { name: "WF Org" })).body.org.id;
  const op = (await call(owner, "POST", "/api/projects", { name: "Org proj" }, ws)).body.project;
  const owf = (await call(owner, "POST", "/api/workflows", graph(op.id), ws)).body.workflow;
  assert.ok(owf?.id);
  assert.equal((await call(other, "GET", `/api/workflows/${enc(owf.id)}`, undefined, ws)).status, 404);
});

test("viewers can read but get 403 on writes (7.3)", async () => {
  const owner = await signIn(uniq("owner"));
  const ws = (await call(owner, "POST", "/api/orgs", { name: "WF Roles" })).body.org.id;
  const p = (await call(owner, "POST", "/api/projects", { name: "Org proj" }, ws)).body.project;
  const wf = (await call(owner, "POST", "/api/workflows", graph(p.id), ws)).body.workflow;
  const email = uniq("viewer");
  const inv = await call(owner, "POST", `/api/orgs/${ws}/invites`, { email, role: "viewer" });
  const viewer = await signIn(email);
  await call(viewer, "POST", `/api/invites/${inv.body.link.split("/invite/")[1]}/accept`);

  assert.equal((await call(viewer, "GET", `/api/workflows/${enc(wf.id)}`, undefined, ws)).status, 200);
  assert.equal((await call(viewer, "GET", `/api/workflows?projectId=${enc(p.id)}`, undefined, ws)).status, 200);
  assert.equal((await call(viewer, "POST", "/api/workflows", graph(p.id), ws)).status, 403);
  assert.equal((await call(viewer, "PUT", `/api/workflows/${enc(wf.id)}`, graph(p.id), ws)).status, 403);
  assert.equal((await call(viewer, "DELETE", `/api/workflows/${enc(wf.id)}`, undefined, ws)).status, 403);
});
async function waitForExec(s, wfId, execId) {
  for (let i = 0; i < 100; i++) {
    const r = await call(s, "GET", `/api/workflows/${enc(wfId)}/executions/${enc(execId)}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    if (!["queued", "running"].includes(r.body.execution.status)) return r.body.execution;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error("execution did not finish");
}
test("run now starts a manual execution and lists it (3.4, 5.1)", async () => {
  const { s, project } = await setup();
  const wf = (await call(s, "POST", "/api/workflows", { ...graph(project.id, [taskNode]), enabled: true })).body.workflow;
  const task = (await call(s, "POST", "/api/tasks", { projectId: project.id, title: "Seed" })).body.task;
  const r = await call(s, "POST", `/api/workflows/${enc(wf.id)}/run`, { taskId: task.id });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.execution.event, "manual");
  assert.equal(r.body.execution.taskId, task.id);
  const done = await waitForExec(s, wf.id, r.body.execution.id);
  assert.equal(done.status, "succeeded", JSON.stringify(done));
  assert.equal(done.nodes.c.status, "succeeded");
  const l = await call(s, "GET", `/api/workflows/${enc(wf.id)}/executions`);
  assert.equal(l.status, 200);
  assert.equal(l.body.executions[0].id, r.body.execution.id); // newest first (task creation may also have fired the trigger)
  assert.equal((await call(s, "GET", `/api/workflows/${enc(wf.id)}/executions/nope`)).status, 404);
});
test("run now rejects disabled workflows and foreign tasks", async () => {
  const { s, project } = await setup();
  const off = (await call(s, "POST", "/api/workflows", graph(project.id, [taskNode]))).body.workflow;
  assert.equal((await call(s, "POST", `/api/workflows/${enc(off.id)}/run`, {})).status, 400);
  const on = (await call(s, "POST", "/api/workflows", { ...graph(project.id, [taskNode]), enabled: true })).body.workflow;
  const other = (await call(s, "POST", "/api/projects", { name: "Other" })).body.project;
  const t = (await call(s, "POST", "/api/tasks", { projectId: other.id, title: "Elsewhere" })).body.task;
  assert.equal((await call(s, "POST", `/api/workflows/${enc(on.id)}/run`, { taskId: t.id })).status, 400);
});
