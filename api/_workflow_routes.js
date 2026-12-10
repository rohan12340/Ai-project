// Workflow API: CRUD for project workflows (WF#<id> in the App table).
// Reads need viewer, writes need member (defaultRole in _http.js); non-members get 404 from inWorkspace.
import { appPut, appDelete, appGet, appQuery } from "./_store.js";
import { ok, created, fail, inWorkspace, InputError, limit } from "./_http.js";
import { enqueueExecution } from "./_workflowEngine.js";
import { newId, nowIso, actorStore } from "./_workspace.js";
import { strip, list, mustGet } from "./_ops.js";
import { normalizeWorkflow, validateGraph, WF_LIMITS } from "./_workflowGraph.js";

const guarded = (fn, opts) => inWorkspace(async (req, ws, user) => {
  const actor = { actorId: user.id, actorName: user.name || user.email || user.phone || user.id, orgId: ws.orgId };
  try { return await actorStore.run(actor, () => fn(req, ws.u, user, ws)); }
  catch (e) { if (e instanceof InputError) return fail(e.status || 400, e.message); throw e; }
}, opts);

const invalid = (errors) => ({ status: 400, body: { error: errors[0]?.message || "The workflow is invalid.", errors } });

/** Graph rules plus server-only checks against the project's agents and integrations. */
async function checkWorkflow(u, projectId, wf) {
  if (!wf.name) return [{ message: "Give the workflow a name." }];
  if (wf.name.length > 100) return [{ message: "Workflow name must be at most 100 characters." }];
  const { errors } = validateGraph(wf);
  if (errors.length) return errors;
  const needsAgents = wf.nodes.some((n) => n.type === "run_agent");
  const needsInteg = wf.nodes.some((n) => n.type === "notify");
  const [agents, integs] = await Promise.all([needsAgents ? list(u, "AGENT#") : [], needsInteg ? list(u, "INTEG#") : []]);
  const out = [];
  for (const n of wf.nodes) {
    if (n.type === "run_agent") {
      const a = agents.find((x) => x.id === n.settings.agentId && x.projectId === projectId);
      if (!a) out.push({ nodeId: n.id, field: "agentId", message: "This agent does not exist in the project." });
      else if (a.action === "autonomous") out.push({ nodeId: n.id, field: "agentId", message: "Autonomous agents can't run from a workflow." });
    }
    if (n.type === "notify" && !integs.some((x) => x.id === n.settings.integrationId && x.projectId === projectId)) {
      out.push({ nodeId: n.id, field: "integrationId", message: "This integration does not exist in the project." });
    }
  }
  return out;
}

const listWorkflows = guarded(async (req, u) => {
  let items = await list(u, "WF#");
  if (req.query.projectId) items = items.filter((w) => w.projectId === req.query.projectId);
  return ok({ workflows: items.map(strip).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")) });
});

const createWorkflow = guarded(async (req, u, user) => {
  const project = await mustGet(u, "PROJ", req.body.projectId, "Project");
  const existing = (await list(u, "WF#")).filter((w) => w.projectId === project.id);
  if (existing.length >= WF_LIMITS.perProject) return fail(400, `A project can have up to ${WF_LIMITS.perProject} workflows.`);
  const wf = normalizeWorkflow(req.body);
  const errors = await checkWorkflow(u, project.id, wf);
  if (errors.length) return invalid(errors);
  const now = nowIso();
  const item = { id: newId(), projectId: project.id, ...wf, createdBy: user.id, createdAt: now, updatedAt: now, lastRunAt: null, runs: 0, failures: 0 };
  await appPut(u, `WF#${item.id}`, item);
  return created({ workflow: item });
});

const getWorkflow = guarded(async (req, u) => ok({ workflow: strip(await mustGet(u, "WF", req.params.id, "Workflow")) }));

const updateWorkflow = guarded(async (req, u) => {
  const current = await mustGet(u, "WF", req.params.id, "Workflow");
  const wf = normalizeWorkflow(req.body);
  const errors = await checkWorkflow(u, current.projectId, wf);
  if (errors.length) return invalid(errors);
  const next = { ...strip(current), ...wf, updatedAt: nowIso() };
  await appPut(u, current.sk, next);
  return ok({ workflow: next });
});

const deleteWorkflow = guarded(async (req, u) => {
  const wf = await mustGet(u, "WF", req.params.id, "Workflow");
  await appDelete(u, wf.sk);
  return ok({ ok: true });
});

const runWorkflow = guarded(async (req, u, user) => {
  const wf = await mustGet(u, "WF", req.params.id, "Workflow");
  if (!wf.enabled) return fail(400, "Turn the workflow on before running it.");
  let task;
  if (req.body?.taskId) {
    task = await mustGet(u, "TASK", String(req.body.taskId), "Task");
    if (task.projectId !== wf.projectId) return fail(400, "The task must be in the workflow's project.");
  }
  const limited = await limit(`wfrun:${u}`, 30, 300, "Too many workflow runs. Try again in a few minutes.");
  if (limited) return limited;
  const exec = await enqueueExecution(u, wf, { event: "manual", task: task && strip(task), actorId: user.id });
  return created({ execution: strip(exec) });
});
const listExecutions = guarded(async (req, u) => {
  const wf = await mustGet(u, "WF", req.params.id, "Workflow");
  const items = await appQuery(u, { prefix: `WFX#${wf.id}#`, desc: true, limit: 20 });
  const executions = items.map((x) => {
    const e = strip(x);
    return { ...e, nodes: Object.fromEntries(Object.entries(e.nodes || {}).map(([k, v]) => [k, { status: v.status, error: v.error, ms: v.ms }])) };
  });
  return ok({ executions });
});
const getExecution = guarded(async (req, u) => {
  const wf = await mustGet(u, "WF", req.params.id, "Workflow");
  const exec = await appGet(u, `WFX#${wf.id}#${req.params.execId}`);
  if (!exec) return fail(404, "Execution not found.");
  return ok({ execution: strip(exec) });
});
export const workflowRoutes = [
  ["POST", "/api/workflows/:id/run", runWorkflow],
  ["GET", "/api/workflows/:id/executions", listExecutions],
  ["GET", "/api/workflows/:id/executions/:execId", getExecution],
  ["GET", "/api/workflows", listWorkflows],
  ["POST", "/api/workflows", createWorkflow],
  ["GET", "/api/workflows/:id", getWorkflow],
  ["PUT", "/api/workflows/:id", updateWorkflow],
  ["DELETE", "/api/workflows/:id", deleteWorkflow],
];
