// Workspace API: projects, tasks, agents, runs, rules, integrations, activity, notifications,
// settings, Copilot, insights, reports, usage, admin health.
import { appGet, appPut, appDelete, appQuery } from "./_store.js";
import { ok, created, fail, inWorkspace, adminOnly, limit, str, oneOf, bool, dateOnly, defined, InputError } from "./_http.js";
import {
  newId, nowIso, timeKey, getSettings, SETTINGS_DEFAULTS, RETENTION_CHOICES, logActivity,
  INTEGRATION_TYPES, INTEGRATION_EVENTS, publicIntegration, deliver, dispatchProjectEvent, actorStore,
} from "./_workspace.js";
import { fireWorkflows } from "./_workflowEngine.js";
import { ACTIONS, RULE_TRIGGERS, enqueueRun, enqueueAutonomousRun, fireRules, defaultModelFor, validModel } from "./_agents.js";
import { TEMPLATES, templateCatalog, LOOP_LIMITS, AGENT_MODEL } from "./_agentLoop.js";
import { TOOL_NAMES, toolCatalog } from "./_tools.js";
import { converse, aiErrorMessage, aiDisabled, modelCatalog, usageSummary, MODELS, DEFAULT_COPILOT_MODEL, isModel } from "./_ai.js";
import { computeInsights } from "./_insights.js";
import { systemHealth } from "./_health.js";

import { COLORS, LIMITS, strip, list, mustGet, createProjectRecord, createTaskRecord, patchTaskRecord } from "./_ops.js";
import { FILE_TYPES, formatsFor, fileName } from "./_reportFormats.js";

/** Runs a handler and turns validation errors into 400/404 responses. */
/**
 * Every workspace route goes through here: the X-Workspace header is resolved once (membership + role,
 * see inWorkspace in _http.js) and the handler receives the partition key `u` of that workspace.
 * Personal workspace: u = user id (unchanged). Organization: u = "org:<id>".
 * The acting user is kept in async context so activity and agent runs record who did what.
 */
const guarded = (fn, opts) => inWorkspace(async (req, ws, user) => {
  const actor = { actorId: user.id, actorName: user.name || user.email || user.phone || user.id, orgId: ws.orgId };
  try { return await actorStore.run(actor, () => fn(req, ws.u, user, ws)); }
  catch (e) { if (e instanceof InputError) return fail(e.status || 400, e.message); throw e; }
}, opts);
const ADMIN = { role: "admin" };

/* ═══ meta + usage ═══ */
const meta = guarded(async () => ok({
  models: modelCatalog(),
  actions: Object.entries(ACTIONS).map(([key, a]) => ({ key, label: a.label, defaultModel: a.defaultModel })),
  triggers: Object.entries(RULE_TRIGGERS).map(([key, label]) => ({ key, label })),
  integrationTypes: Object.entries(INTEGRATION_TYPES).map(([key, t]) => ({ key, label: t.label, needsUrl: t.needsUrl })),
  integrationEvents: INTEGRATION_EVENTS,
  copilotModel: DEFAULT_COPILOT_MODEL,
  agentTools: toolCatalog(),
  agentTemplates: templateCatalog(),
  agentLimits: { maxSteps: LOOP_LIMITS.maxSteps, maxToolCalls: LOOP_LIMITS.maxToolCalls, maxCostUsd: LOOP_LIMITS.maxCostUsd },
  aiDemo: aiDisabled(),
}));
// AI spend is always counted against the acting user, in any workspace.
const usage = guarded(async (req, u, user) => ok(await usageSummary(user.id)));

/* ═══ settings ═══ */
const getSettingsRoute = guarded(async (req, u) => ok({ settings: await getSettings(u), retentionChoices: RETENTION_CHOICES }));
const patchSettings = guarded(async (req, u) => {
  const b = req.body;
  const patch = defined({
    workspaceName: str(b.workspaceName, { field: "Workspace name", max: 60 }),
    timezone: str(b.timezone, { field: "Timezone", max: 60 }),
    inAppNotifications: bool(b.inAppNotifications, "In-app notifications"),
    emailOnAutomationFailure: bool(b.emailOnAutomationFailure, "Email on automation failure"),
    activityRetentionDays: b.activityRetentionDays === undefined ? undefined : oneOf(Number(b.activityRetentionDays), RETENTION_CHOICES, "Retention"),
  });
  if (patch.timezone) { try { new Intl.DateTimeFormat("en", { timeZone: patch.timezone }); } catch { throw new InputError("Unknown timezone."); } }
  const next = { ...(await getSettings(u)), ...patch };
  await appPut(u, "SETTINGS", next);
  return ok({ settings: next });
}, ADMIN);

/* ═══ projects ═══ */
function projectStats(project, tasks, agents) {
  const pt = tasks.filter((t) => t.projectId === project.id);
  const done = pt.filter((t) => t.status === "done").length;
  return { ...strip(project), taskCount: pt.length, doneCount: done, progress: pt.length ? Math.round((done / pt.length) * 100) : 0, agentCount: agents.filter((a) => a.projectId === project.id).length };
}
const listProjects = guarded(async (req, u) => {
  const [projects, tasks, agents] = await Promise.all([list(u, "PROJ#"), list(u, "TASK#"), list(u, "AGENT#")]);
  return ok({ projects: projects.map((p) => projectStats(p, tasks, agents)).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")) });
});
const createProject = guarded(async (req, u) => {
  const project = await createProjectRecord(u, req.body);
  return created({ project: { ...project, taskCount: 0, doneCount: 0, progress: 0, agentCount: 0 } });
});

const getProject = guarded(async (req, u) => {
  const p = await mustGet(u, "PROJ", req.params.id, "Project");
  const [tasks, agents] = await Promise.all([list(u, "TASK#"), list(u, "AGENT#")]);
  return ok({ project: projectStats(p, tasks, agents) });
});
const patchProject = guarded(async (req, u) => {
  const p = await mustGet(u, "PROJ", req.params.id, "Project");
  const b = req.body;
  const next = { ...p, ...defined({
    name: str(b.name, { field: "Project name", max: 80 }), description: str(b.description, { field: "Description", max: 500 }),
    color: oneOf(b.color, COLORS, "Color"), status: oneOf(b.status, ["active", "archived"], "Status"), dueDate: dateOnly(b.dueDate, "Due date"),
  }), updatedAt: nowIso() };
  await appPut(u, p.sk, next);
  return ok({ project: strip(next) });
});
const deleteProject = guarded(async (req, u) => {
  const p = await mustGet(u, "PROJ", req.params.id, "Project");
  const owned = (await Promise.all(["TASK#", "AGENT#", "RULE#", "INTEG#"].map((pre) => list(u, pre)))).flat().filter((it) => it.projectId === p.id);
  await Promise.all(owned.map((it) => appDelete(u, it.sk)));
  await appDelete(u, p.sk);
  await logActivity(u, { type: "project_deleted", message: `Deleted project "${p.name}" and ${owned.length} related items`, entityId: p.id });
  return ok({ ok: true });
});

/* ═══ tasks ═══ */
const listTasks = guarded(async (req, u) => {
  let tasks = (await list(u, "TASK#")).map(strip);
  if (req.query.projectId) tasks = tasks.filter((t) => t.projectId === req.query.projectId);
  tasks.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  return ok({ tasks });
});
const createTask = guarded(async (req, u) => {
  const task = await createTaskRecord(u, req.body);
  const runs = await fireRules(u, "task_created", task);
  const execs = await fireWorkflows(u, "task_created", task);
  return created({ task, triggeredRuns: runs.length, triggeredWorkflows: execs.length });
});

const getTask = guarded(async (req, u) => {
  const task = await mustGet(u, "TASK", req.params.id, "Task");
  const runs = (await appQuery(u, { prefix: "RUN#", desc: true, limit: 300 })).filter((r) => r.taskId === task.id).slice(0, 20).map(runSummary);
  const subtasks = (await list(u, "TASK#")).filter((t) => t.parentId === task.id).map(strip);
  return ok({ task: strip(task), runs, subtasks });
});
const patchTask = guarded(async (req, u) => {
  const task = await mustGet(u, "TASK", req.params.id, "Task");
  const { next, becameDone } = await patchTaskRecord(u, task, req.body);
  let triggeredRuns = 0, triggeredWorkflows = 0;
  if (becameDone) {
    triggeredRuns = (await fireRules(u, "task_done", next)).length;
    triggeredWorkflows = (await fireWorkflows(u, "task_done", next)).length;
    await dispatchProjectEvent(u, task.projectId, "task_done", { title: `Task done: ${task.title}`, text: task.description || "Marked as done.", link: `/dashboard/tasks?task=${task.id}` });
  }
  return ok({ task: strip(next), triggeredRuns, triggeredWorkflows });
});

const deleteTask = guarded(async (req, u) => {
  const task = await mustGet(u, "TASK", req.params.id, "Task");
  const subs = (await list(u, "TASK#")).filter((t) => t.parentId === task.id);
  await Promise.all([...subs, task].map((t) => appDelete(u, t.sk)));
  await logActivity(u, { type: "task_deleted", message: `Deleted task "${task.title}"${subs.length ? ` and ${subs.length} subtasks` : ""}`, projectId: task.projectId, entityId: task.id });
  return ok({ ok: true });
});

/* ═══ agents ═══ */
/** Run lists leave out the step timeline (GET /api/runs/:id has it). */
const runSummary = (r) => { const { steps, ...rest } = strip(r); return steps ? { ...rest, stepCount: steps.length } : rest; };
function allowedToolsInput(v) {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.some((n) => !TOOL_NAMES.includes(n))) throw new InputError(`Allowed tools must be a list of: ${TOOL_NAMES.join(", ")}.`);
  return [...new Set([...v, "finish"])];
}
const publicAgent = (a) => {
  const s = strip(a);
  const finished = (a.successes || 0) + (a.failures || 0);
  return { ...s, runs: a.runs || 0, successes: a.successes || 0, failures: a.failures || 0, successRate: finished ? Math.round(((a.successes || 0) / finished) * 1000) / 10 : null, modelLabel: MODELS[a.model]?.label || a.model };
};
const listAgents = guarded(async (req, u) => {
  let agents = await list(u, "AGENT#");
  if (req.query.projectId) agents = agents.filter((a) => a.projectId === req.query.projectId);
  return ok({ agents: agents.map(publicAgent).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")) });
});
const createAgent = guarded(async (req, u) => {
  const b = req.body;
  const project = await mustGet(u, "PROJ", b.projectId, "Project");
  if ((await list(u, "AGENT#")).length >= LIMITS.agents) return fail(400, `You can have up to ${LIMITS.agents} agents.`);
  const action = oneOf(b.action, Object.keys(ACTIONS), "Action", { required: true });
  const autonomous = action === "autonomous";
  const template = autonomous && b.template ? oneOf(b.template, Object.keys(TEMPLATES), "Template") : undefined;
  // Autonomous agents always use GPT-OSS 120B (tool use + reasoning).
  const model = autonomous ? AGENT_MODEL : b.model ? oneOf(b.model, Object.keys(MODELS), "Model") : defaultModelFor(action);
  const id = newId();
  const agent = {
    id, projectId: project.id, name: str(b.name, { field: "Agent name", max: 60, required: true }), action, model,
    instructions: str(b.instructions, { field: "Instructions", max: 2000 }) || (template ? TEMPLATES[template].instructions : ""), enabled: true,
    ...(autonomous ? { template: template || null, allowedTools: allowedToolsInput(b.allowedTools) || (template ? [...TEMPLATES[template].allowedTools] : [...TOOL_NAMES]) } : {}),
    runs: 0, successes: 0, failures: 0, createdAt: nowIso(), lastRunAt: null,
  };
  await appPut(u, `AGENT#${id}`, agent);
  await logActivity(u, { type: "agent_created", message: `Created agent "${agent.name}" (${ACTIONS[action].label}) in ${project.name}`, projectId: project.id, entityId: id });
  return created({ agent: publicAgent(agent) });
});
const getAgent = guarded(async (req, u) => {
  const agent = await mustGet(u, "AGENT", req.params.id, "Agent");
  const runs = (await appQuery(u, { prefix: "RUN#", desc: true, limit: 500 })).filter((r) => r.agentId === agent.id).slice(0, 50).map(runSummary);
  const project = await appGet(u, `PROJ#${agent.projectId}`);
  return ok({ agent: publicAgent(agent), project: strip(project), runs });
});
const patchAgent = guarded(async (req, u) => {
  const agent = await mustGet(u, "AGENT", req.params.id, "Agent");
  const b = req.body;
  if (b.model !== undefined && !validModel(b.model)) throw new InputError("Unknown model.");
  const next = { ...agent, ...defined({
    name: str(b.name, { field: "Agent name", max: 60 }), instructions: b.instructions === "" ? "" : str(b.instructions, { field: "Instructions", max: 2000 }),
    action: oneOf(b.action, Object.keys(ACTIONS), "Action"), model: b.model, enabled: bool(b.enabled, "Enabled"), allowedTools: allowedToolsInput(b.allowedTools),
  }) };
  if (next.action === "autonomous") { next.model = AGENT_MODEL; next.allowedTools ||= [...TOOL_NAMES]; }
  await appPut(u, agent.sk, next);
  if (b.enabled !== undefined && b.enabled !== agent.enabled) {
    await logActivity(u, { type: "agent_toggled", message: `${b.enabled ? "Resumed" : "Paused"} agent "${agent.name}"`, projectId: agent.projectId, entityId: agent.id });
  }
  return ok({ agent: publicAgent(next) });
});
const deleteAgent = guarded(async (req, u) => {
  const agent = await mustGet(u, "AGENT", req.params.id, "Agent");
  const rules = (await list(u, "RULE#")).filter((r) => r.agentId === agent.id);
  await Promise.all([...rules, agent].map((it) => appDelete(u, it.sk)));
  await logActivity(u, { type: "agent_deleted", message: `Deleted agent "${agent.name}"`, projectId: agent.projectId, entityId: agent.id });
  return ok({ ok: true });
});
const runAgent = guarded(async (req, u) => {
  const agent = await mustGet(u, "AGENT", req.params.id, "Agent");
  if (!agent.enabled) return fail(400, "This agent is paused. Resume it first.");
  if (agent.action === "autonomous") {
    const goal = str(req.body.goal, { field: "Goal", max: 2000, min: 3, required: true });
    const targetProject = req.body.projectId ? await mustGet(u, "PROJ", req.body.projectId, "Project") : null;
    const limited = await limit(`run:${u}`, 60, 3600, "You started too many agent runs this hour. Try again later.");
    if (limited) return limited;
    const run = await enqueueAutonomousRun(u, { agent, goal, targetProject });
    return created({ run: strip(run) });
  }
  const task = await mustGet(u, "TASK", req.body.taskId, "Task");
  if (task.projectId !== agent.projectId) return fail(400, "That task belongs to a different project than this agent.");
  const limited = await limit(`run:${u}`, 60, 3600, "You started too many agent runs this hour. Try again later.");
  if (limited) return limited;
  const run = await enqueueRun(u, { agent, task, trigger: "manual" });
  return created({ run: strip(run) });
});
/* ═══ runs ═══ */
const listRuns = guarded(async (req, u) => {
  const max = Math.min(Number(req.query.limit) || 50, 200);
  let runs = await appQuery(u, { prefix: "RUN#", desc: true, limit: 500 });
  if (req.query.agentId) runs = runs.filter((r) => r.agentId === req.query.agentId);
  if (req.query.taskId) runs = runs.filter((r) => r.taskId === req.query.taskId);
  if (req.query.projectId) runs = runs.filter((r) => r.projectId === req.query.projectId);
  return ok({ runs: runs.slice(0, max).map(runSummary) });
});
const getRun = guarded(async (req, u) => ok({ run: strip(await mustGet(u, "RUN", req.params.id, "Run")) }));
// Queued runs stop at once; running autonomous runs stop between steps (the loop checks cancelRequested).
const cancelRun = guarded(async (req, u) => {
  const run = await mustGet(u, "RUN", req.params.id, "Run");
  if (run.status === "queued") {
    const next = { ...run, status: "stopped", cancelRequested: true, stopReason: "Cancelled by the user.", finishedAt: nowIso() };
    await appPut(u, run.sk, next);
    return ok({ run: strip(next) });
  }
  if (run.status !== "running") return fail(400, "This run has already finished.");
  if (run.action !== "autonomous") return fail(400, "Single-action runs can't be cancelled; they finish in one step.");
  const next = { ...run, cancelRequested: true };
  await appPut(u, run.sk, next);
  return ok({ run: strip(next) });
});

/* ═══ rules ═══ */
const listRules = guarded(async (req, u) => {
  let rules = await list(u, "RULE#");
  if (req.query.projectId) rules = rules.filter((r) => r.projectId === req.query.projectId);
  return ok({ rules: rules.map(strip) });
});
const createRule = guarded(async (req, u) => {
  const b = req.body;
  const project = await mustGet(u, "PROJ", b.projectId, "Project");
  const agent = await mustGet(u, "AGENT", b.agentId, "Agent");
  if (agent.projectId !== project.id) return fail(400, "Pick an agent from this project.");
  if (agent.action === "autonomous") return fail(400, "Autonomous agents run from a goal, not from automation rules.");
  if ((await list(u, "RULE#")).length >= LIMITS.rules) return fail(400, `You can have up to ${LIMITS.rules} rules.`);
  const trigger = oneOf(b.trigger, Object.keys(RULE_TRIGGERS), "Trigger", { required: true });
  const id = newId();
  const rule = {
    id, projectId: project.id, agentId: agent.id, agentName: agent.name, trigger,
    name: str(b.name, { field: "Rule name", max: 80 }) || `${RULE_TRIGGERS[trigger]}, run ${agent.name}`,
    enabled: true, fires: 0, createdAt: nowIso(), lastFiredAt: null,
  };
  await appPut(u, `RULE#${id}`, rule);
  await logActivity(u, { type: "rule_created", message: `Added automation "${rule.name}" in ${project.name}`, projectId: project.id, entityId: id });
  return created({ rule });
}, ADMIN);
const patchRule = guarded(async (req, u) => {
  const rule = await mustGet(u, "RULE", req.params.id, "Rule");
  const next = { ...rule, ...defined({ enabled: bool(req.body.enabled, "Enabled"), name: str(req.body.name, { field: "Rule name", max: 80 }) }) };
  await appPut(u, rule.sk, next);
  return ok({ rule: strip(next) });
}, ADMIN);
const deleteRule = guarded(async (req, u) => {
  const rule = await mustGet(u, "RULE", req.params.id, "Rule");
  await appDelete(u, rule.sk);
  return ok({ ok: true });
}, ADMIN);

/* ═══ integrations (per project) ═══ */
const listIntegrations = guarded(async (req, u) => {
  let items = await list(u, "INTEG#");
  if (req.query.projectId) items = items.filter((i) => i.projectId === req.query.projectId);
  return ok({ integrations: items.map(publicIntegration) });
});
const createIntegration = guarded(async (req, u, user) => {
  const b = req.body;
  const project = await mustGet(u, "PROJ", b.projectId, "Project");
  if ((await list(u, "INTEG#")).length >= LIMITS.integrations) return fail(400, `You can have up to ${LIMITS.integrations} integrations.`);
  const type = oneOf(b.type, Object.keys(INTEGRATION_TYPES), "Type", { required: true });
  const events = Array.isArray(b.events) && b.events.length ? b.events : ["run_succeeded", "run_failed"];
  if (!events.every((e) => INTEGRATION_EVENTS.includes(e))) throw new InputError("Unknown event.");
  const item = { id: newId(), projectId: project.id, type, events: [...new Set(events)], enabled: true, createdAt: nowIso() };
  if (type === "email") {
    if (!user.email) return fail(400, "Add an email to your account first.");
    item.email = user.email; // solo workspaces: only the account owner's address, so it cannot be used to spam others
  } else {
    const url = str(b.url, { field: "Webhook URL", max: 300, required: true });
    if (!INTEGRATION_TYPES[type].pattern.test(url)) throw new InputError(`That is not a valid ${INTEGRATION_TYPES[type].label} incoming webhook URL.`);
    item.url = url;
  }
  await appPut(u, `INTEG#${item.id}`, item);
  await logActivity(u, { type: "integration_added", message: `Connected ${INTEGRATION_TYPES[type].label} to ${project.name}`, projectId: project.id, entityId: item.id });
  return created({ integration: publicIntegration(item) });
}, ADMIN);
const patchIntegration = guarded(async (req, u) => {
  const it = await mustGet(u, "INTEG", req.params.id, "Integration");
  const b = req.body;
  if (b.events !== undefined && (!Array.isArray(b.events) || !b.events.length || !b.events.every((e) => INTEGRATION_EVENTS.includes(e)))) throw new InputError("Pick at least one valid event.");
  const next = { ...it, ...defined({ enabled: bool(b.enabled, "Enabled"), events: b.events ? [...new Set(b.events)] : undefined }) };
  await appPut(u, it.sk, next);
  return ok({ integration: publicIntegration(next) });
}, ADMIN);
const deleteIntegration = guarded(async (req, u) => {
  const it = await mustGet(u, "INTEG", req.params.id, "Integration");
  await appDelete(u, it.sk);
  await logActivity(u, { type: "integration_removed", message: `Disconnected ${INTEGRATION_TYPES[it.type]?.label || it.type}`, projectId: it.projectId, entityId: it.id });
  return ok({ ok: true });
}, ADMIN);
const testIntegration = guarded(async (req, u) => {
  const it = await mustGet(u, "INTEG", req.params.id, "Integration");
  const limited = await limit(`integ-test:${u}`, 10, 600, "Too many test messages. Wait a few minutes.");
  if (limited) return limited;
  const project = await appGet(u, `PROJ#${it.projectId}`);
  let status = "ok";
  try {
    await deliver(u, it, { title: "NEXORA test message", text: `This integration is connected to the project "${project?.name || "unknown"}".`, link: `/dashboard/projects/${it.projectId}` });
  } catch (e) { status = `failed: ${e.message}`.slice(0, 120); }
  await appPut(u, it.sk, { ...it, lastDeliveryAt: nowIso(), lastStatus: status });
  return status === "ok" ? ok({ ok: true }) : fail(502, `Delivery failed (${status.replace("failed: ", "")}).`);
}, ADMIN);

/* ═══ activity + notifications ═══ */
const listActivity = guarded(async (req, u) => {
  const max = Math.min(Number(req.query.limit) || 50, 200);
  let items = await appQuery(u, { prefix: "ACT#", desc: true, limit: 1000 });
  if (req.query.projectId) items = items.filter((a) => a.projectId === req.query.projectId);
  return ok({ activity: items.slice(0, max).map(strip) });
});
const listNotifications = guarded(async (req, u) => {
  const items = await appQuery(u, { prefix: "NOTIF#", desc: true, limit: 200 });
  return ok({ notifications: items.map(strip), unread: items.filter((n) => !n.read).length });
});
const readNotifications = guarded(async (req, u) => {
  const ids = Array.isArray(req.body.ids) ? new Set(req.body.ids) : null;
  const items = (await appQuery(u, { prefix: "NOTIF#", limit: 200 })).filter((n) => !n.read && (!ids || ids.has(n.id)));
  await Promise.all(items.map((n) => appPut(u, n.sk, { ...n, read: true })));
  return ok({ updated: items.length });
});
const clearNotifications = guarded(async (req, u) => {
  const items = await appQuery(u, { prefix: "NOTIF#", limit: 500 });
  await Promise.all(items.map((n) => appDelete(u, n.sk)));
  return ok({ deleted: items.length });
});

/* ═══ Copilot ═══ */
async function workspaceContext(u) {
  const [projects, tasks, agents, runs, settings] = await Promise.all([
    list(u, "PROJ#"), list(u, "TASK#"), list(u, "AGENT#"), appQuery(u, { prefix: "RUN#", desc: true, limit: 8 }), getSettings(u),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const pName = Object.fromEntries(projects.map((p) => [p.id, p.name]));
  const open = tasks.filter((t) => t.status !== "done")
    .sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]) || (a.dueDate || "9").localeCompare(b.dueDate || "9"))
    .slice(0, 60);
  const lines = [
    `Today: ${today}. Workspace: ${settings.workspaceName}.`,
    `Projects (${projects.length}):`,
    ...projects.slice(0, 25).map((p) => {
      const pt = tasks.filter((t) => t.projectId === p.id);
      return `- ${p.name} [${p.status}] — ${pt.filter((t) => t.status === "done").length}/${pt.length} tasks done${p.dueDate ? `, due ${p.dueDate}` : ""}${p.description ? `. ${p.description.slice(0, 120)}` : ""}`;
    }),
    `Open tasks (${tasks.filter((t) => t.status !== "done").length}, showing up to 60):`,
    ...open.map((t) => `- "${t.title.slice(0, 100)}" (${pName[t.projectId] || "?"}; ${t.status}; ${t.priority}${t.dueDate ? `; due ${t.dueDate}${t.dueDate < today ? " OVERDUE" : ""}` : ""})`),
    `Agents (${agents.length}): ${agents.map((a) => `${a.name} (${ACTIONS[a.action]?.label}, ${a.enabled ? "active" : "paused"}, ${pName[a.projectId] || "?"})`).join("; ") || "none"}`,
    `Recent agent runs: ${runs.map((r) => `${r.agentName} ${r.status} on "${(r.taskTitle || "").slice(0, 60)}"`).join("; ") || "none"}`,
  ];
  return lines.join("\n").slice(0, 9000);
}
const COPILOT_SYSTEM = `You are NEXORA Copilot, the assistant inside the user's NEXORA workspace (projects, tasks, AI agents).
Answer using the workspace snapshot below. If the answer is not in the snapshot, say so plainly and suggest where in NEXORA to look.
Never invent projects, tasks, numbers or dates. Be concise: short paragraphs or bullet lists, under 200 words unless asked for more.
You can explain how to use NEXORA: create projects and tasks, add agents to a project (Summarize, Draft, Break into steps), add automation rules, and connect Slack, Discord or email per project.
You cannot change data yourself; tell the user which page and button to use.`;

const copilotHistory = guarded(async (req, u) => {
  const msgs = await appQuery(u, { prefix: "MSG#", desc: true, limit: 40 });
  return ok({ messages: msgs.reverse().map(strip) });
});
const copilotAsk = guarded(async (req, u, user) => {
  const message = str(req.body.message, { field: "Message", max: 2000, required: true });
  const modelKey = req.body.model && isModel(req.body.model) ? req.body.model : DEFAULT_COPILOT_MODEL;
  const limited = await limit(`copilot:${u}`, 60, 3600, "You've sent a lot of messages this hour. Try again later.");
  if (limited) return limited;
  const [context, history] = await Promise.all([workspaceContext(u), appQuery(u, { prefix: "MSG#", desc: true, limit: 10 })]);
  const past = history.reverse().map((m) => ({ role: m.role, text: m.text }));
  while (past.length && past[0].role !== "user") past.shift(); // Converse requires starting with a user turn
  let result;
  try {
    result = await converse({ userId: user.id, modelKey, system: `${COPILOT_SYSTEM}\n\nWorkspace snapshot:\n${context}`, messages: [...past, { role: "user", text: message }], maxTokens: 900 });
  } catch (e) {
    console.error("[copilot]", e.name, e.message);
    return fail(e.name === "LimitError" ? 429 : 502, aiErrorMessage(e));
  }
  const userMsg = { id: timeKey(), role: "user", text: message, createdAt: nowIso(), ttl: Math.floor(Date.now() / 1000) + 90 * 86400 };
  await appPut(u, `MSG#${userMsg.id}`, userMsg);
  const reply = {
    id: timeKey(), role: "assistant", text: result.text, model: modelKey, inputTokens: result.inputTokens, outputTokens: result.outputTokens,
    costUsd: result.costUsd, latencyMs: result.latencyMs, createdAt: nowIso(), ttl: Math.floor(Date.now() / 1000) + 90 * 86400,
  };
  await appPut(u, `MSG#${reply.id}`, reply);
  return ok({ message: strip(userMsg), reply: strip(reply) });
});
const copilotClear = guarded(async (req, u) => {
  const msgs = await appQuery(u, { prefix: "MSG#", limit: 1000 });
  await Promise.all(msgs.map((m) => appDelete(u, m.sk)));
  return ok({ deleted: msgs.length });
});

/* ═══ insights + reports ═══ */
const daysParam = (q) => oneOf(Number(q.days) || 30, [7, 30, 90], "Days");
const insights = guarded(async (req, u) => ok(await computeInsights(u, daysParam(req.query))));

const listReports = guarded(async (req, u) => ok({ reports: (await appQuery(u, { prefix: "REPORT#", desc: true, limit: 100 })).map((r) => { const s = strip(r); s.formats = formatsFor(r); delete s.snapshot; delete s.sheets; return s; }) }));
const getReport = guarded(async (req, u) => { const r = strip(await mustGet(u, "REPORT", req.params.id, "Report")); return ok({ report: { ...r, formats: formatsFor(r) } }); });
/** GET /api/reports/:id/download?format=xlsx|docx — builds the file now (nothing is stored as a file). */
const downloadReport = guarded(async (req, u) => {
  const format = oneOf(req.query.format, Object.keys(FILE_TYPES), "Format", { required: true });
  const r = await mustGet(u, "REPORT", req.params.id, "Report");
  if (!formatsFor(r).includes(format)) return fail(400, `This report can't be downloaded as ${format}.`);
  const limited = await limit(`report-dl:${u}`, 60, 300);
  if (limited) return limited;
  const { buildXlsx, buildDocx } = await import("./_files.js"); // heavy libraries: load on first download only
  const file = format === "xlsx" ? await buildXlsx(r) : await buildDocx(r);
  const name = fileName(r.title, format);
  return { status: 200, binary: file, headers: { "Content-Type": FILE_TYPES[format], "Content-Disposition": `attachment; filename="${name}"` } };
});
const deleteReport = guarded(async (req, u) => { const r = await mustGet(u, "REPORT", req.params.id, "Report"); await appDelete(u, r.sk); return ok({ ok: true }); });
const createReport = guarded(async (req, u, user) => {
  const days = daysParam(req.body);
  const title = str(req.body.title, { field: "Report title", max: 100 }) || `Workspace report, last ${days} days`;
  const data = await computeInsights(u, days);
  const snapshot = { totals: data.totals, byProject: data.byProject, byModel: data.byModel, byAgent: data.byAgent, byStatus: data.byStatus, series: data.series };
  let summary = null, summaryError = null, summaryCostUsd = 0;
  if (req.body.aiSummary) {
    const limited = await limit(`report-ai:${u}`, 20, 3600);
    if (limited) return limited;
    try {
      const r = await converse({
        userId: user.id, modelKey: "nova-lite", maxTokens: 600, temperature: 0.3,
        system: "You write short, factual workspace reports. Use only the numbers given. No invented figures. Output Markdown: a 2-sentence overview, then 'Highlights' and 'Watch' bullet lists (max 4 bullets each).",
        messages: [{ role: "user", text: `Period: last ${days} days.\nData (JSON):\n${JSON.stringify({ totals: data.totals, byProject: data.byProject.slice(0, 10), byModel: data.byModel, byAgent: data.byAgent.slice(0, 10), byStatus: data.byStatus })}` }],
      });
      summary = r.text; summaryCostUsd = r.costUsd;
    } catch (e) { summaryError = aiErrorMessage(e); }
  }
  const id = timeKey();
  const report = { id, title, days, createdAt: nowIso(), summary, summaryError, summaryCostUsd, headline: { tasksCompleted: data.totals.tasksCompleted, agentRuns: data.totals.agentRuns, aiCostUsd: data.totals.aiCostUsd }, snapshot };
  await appPut(u, `REPORT#${id}`, report);
  await logActivity(u, { type: "report_created", message: `Generated report "${title}"`, entityId: id });
  return created({ report });
});

/* ═══ admin ═══ */
const adminHealth = adminOnly(async (req, user) => ok(await systemHealth(user.id)));

export const appRoutes = [
  ["GET", "/api/meta", meta],
  ["GET", "/api/usage", usage],
  ["GET", "/api/settings", getSettingsRoute],
  ["PATCH", "/api/settings", patchSettings],

  ["GET", "/api/projects", listProjects],
  ["POST", "/api/projects", createProject],
  ["GET", "/api/projects/:id", getProject],
  ["PATCH", "/api/projects/:id", patchProject],
  ["DELETE", "/api/projects/:id", deleteProject],

  ["GET", "/api/tasks", listTasks],
  ["POST", "/api/tasks", createTask],
  ["GET", "/api/tasks/:id", getTask],
  ["PATCH", "/api/tasks/:id", patchTask],
  ["DELETE", "/api/tasks/:id", deleteTask],

  ["GET", "/api/agents", listAgents],
  ["POST", "/api/agents", createAgent],
  ["GET", "/api/agents/:id", getAgent],
  ["PATCH", "/api/agents/:id", patchAgent],
  ["DELETE", "/api/agents/:id", deleteAgent],
  ["POST", "/api/agents/:id/run", runAgent],

  ["GET", "/api/runs", listRuns],
  ["GET", "/api/runs/:id", getRun],
  ["POST", "/api/runs/:id/cancel", cancelRun],

  ["GET", "/api/rules", listRules],
  ["POST", "/api/rules", createRule],
  ["PATCH", "/api/rules/:id", patchRule],
  ["DELETE", "/api/rules/:id", deleteRule],

  ["GET", "/api/integrations", listIntegrations],
  ["POST", "/api/integrations", createIntegration],
  ["PATCH", "/api/integrations/:id", patchIntegration],
  ["DELETE", "/api/integrations/:id", deleteIntegration],
  ["POST", "/api/integrations/:id/test", testIntegration],

  ["GET", "/api/activity", listActivity],
  ["GET", "/api/notifications", listNotifications],
  ["POST", "/api/notifications/read", readNotifications],
  ["DELETE", "/api/notifications", clearNotifications],

  ["GET", "/api/copilot", copilotHistory],
  ["POST", "/api/copilot", copilotAsk],
  ["DELETE", "/api/copilot", copilotClear],

  ["GET", "/api/insights", insights],
  ["GET", "/api/reports", listReports],
  ["POST", "/api/reports", createReport],
  ["GET", "/api/reports/:id", getReport],
  ["GET", "/api/reports/:id/download", downloadReport],
  ["DELETE", "/api/reports/:id", deleteReport],

  ["GET", "/api/admin/health", adminHealth],
];

export { SETTINGS_DEFAULTS };
