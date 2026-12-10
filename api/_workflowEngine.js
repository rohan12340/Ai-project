// Workflow_Engine: runs a saved Workflow graph in the worker Lambda (event kind "workflow-run").
// Each Node result is persisted as soon as it finishes so the UI can poll the Execution.
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { appGet, appPut, appQuery } from "./_store.js";
import { InputError } from "./_http.js";
import { resolveActorRole } from "./_tools.js";
import { planExecution, renderTemplate } from "./_workflowGraph.js";
import { nowIso, timeKey, logActivity, actorStore, deliver } from "./_workspace.js";
import { roleRank, ROLE_DENIED } from "./_http.js";
import { mustGet, createTaskRecord, patchTaskRecord, createMarkdownReport } from "./_ops.js";
import { enqueueRun } from "./_agents.js";

export const EXEC_TTL_DAYS = 30;
export const TIME_LIMIT_MS = 100_000;
export const MAX_OUTPUT_BYTES = 2048;
const FINAL = new Set(["succeeded", "failed", "skipped"]);
let lambda;

/** Clips a node output to 2 KB of JSON; oversized outputs are replaced by a truncated preview. */
export function clipOutput(output) {
  if (output === undefined) return null;
  const json = JSON.stringify(output);
  if (json === undefined) return null;
  if (Buffer.byteLength(json) <= MAX_OUTPUT_BYTES) return output;
  return { truncated: true, preview: Buffer.from(json).subarray(0, MAX_OUTPUT_BYTES - 64).toString("utf8") };
}

function conditionResult(task, { field, op, value } = {}) {
  const actual = String(task?.[field] ?? "").toLowerCase();
  const expected = String(value ?? "").toLowerCase();
  if (op === "equals") return actual === expected;
  if (op === "not_equals") return actual !== expected;
  if (op === "contains") return actual.includes(expected);
  throw new InputError(`Unknown condition operator "${op}".`);
}

export const AGENT_WAIT_MS = 60_000;
const RUN_FINAL = new Set(["succeeded", "failed", "canceled", "cancelled", "stopped"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WRITE_TYPES = new Set(["run_agent", "create_task", "update_task", "create_report", "notify"]);
function requireMember(ctx) {
  if (roleRank(ctx.role) < roleRank("member")) throw new InputError(ROLE_DENIED);
}
function requireTask(ctx) {
  if (!ctx.task) throw new InputError("This step needs a triggering task.");
  return ctx.task;
}
async function inProject(ctx, type, id, label) {
  const item = await mustGet(ctx.u, type, id, label);
  if (item.projectId !== ctx.wf.projectId) throw new InputError(`${label} not found.`);
  return item;
}
/** Node handlers: (ctx, settings) => output. ctx = { u, wf, exec, task, actorId, role, results, remainingMs }. */
export const NODE_HANDLERS = {
  trigger: (ctx) => ({ task: ctx.task || null }),
  condition: (ctx, settings) => ({ result: conditionResult(ctx.task, settings) }),
  run_agent: async (ctx, s) => {
    const agent = await inProject(ctx, "AGENT", s.agentId, "Agent");
    if (!agent.enabled) throw new InputError("This agent is paused.");
    if (agent.action === "autonomous") throw new InputError("Autonomous agents can't run in a workflow.");
    const task = requireTask(ctx);
    const run = await enqueueRun(ctx.u, { agent, task, trigger: "workflow" });
    const waitMs = Math.max(0, Math.min(AGENT_WAIT_MS, ctx.remainingMs?.() ?? AGENT_WAIT_MS));
    const until = Date.now() + waitMs;
    let cur = run;
    while (!RUN_FINAL.has(cur?.status) && Date.now() < until) {
      await sleep(Math.min(500, Math.max(0, until - Date.now())));
      cur = (await appGet(ctx.u, `RUN#${run.id}`)) || cur;
    }
    if (!RUN_FINAL.has(cur?.status)) return { runId: run.id, status: "queued", output: null };
    if (cur.status === "failed") throw new InputError(cur.error || "The agent run failed.");
    return { runId: run.id, status: cur.status, output: cur.output ?? cur.result ?? null };
  },
  create_task: async (ctx, s) => {
    const days = Number(s.dueInDays);
    const dueDate = s.dueInDays !== undefined && s.dueInDays !== "" && Number.isFinite(days)
      ? new Date(Date.now() + Math.round(days) * 86400_000).toISOString().slice(0, 10) : undefined;
    const task = await createTaskRecord(ctx.u, {
      projectId: ctx.wf.projectId, title: s.title, description: s.description, priority: s.priority || undefined, dueDate,
    }, { createdBy: "workflow" });
    return { task };
  },
  update_task: async (ctx, s) => {
    const cur = requireTask(ctx);
    const task = (await appGet(ctx.u, `TASK#${cur.id}`)) || cur;
    const { next } = await patchTaskRecord(ctx.u, { ...task, sk: task.sk || `TASK#${task.id}` }, { status: s.status || undefined, priority: s.priority || undefined }, { updatedBy: "workflow" });
    const { sk: _sk, ...marked } = next;
    return { task: marked };
  },
  create_report: async (ctx, s) => {
    const report = await createMarkdownReport(ctx.u, {
      title: s.title, markdown: s.markdown, projectId: ctx.wf.projectId, format: s.format === "docx" ? "docx" : undefined,
    });
    return { reportId: report.id };
  },
  notify: async (ctx, s) => {
    const it = await inProject(ctx, "INTEG", s.integrationId, "Integration");
    if (!it.enabled) throw new InputError("This integration is turned off.");
    let delivered = true, status = "ok";
    try {
      await deliver(ctx.u, it, { title: `Workflow "${ctx.wf.name || "Workflow"}"`, text: String(s.message || ""), link: `/projects/${ctx.wf.projectId}` });
    } catch (e) { delivered = false; status = `failed: ${e.message}`.slice(0, 120); }
    await appPut(ctx.u, it.sk || `INTEG#${it.id}`, { ...it, sk: undefined, lastDeliveryAt: nowIso(), lastStatus: status });
    return { delivered };
  },
};
for (const [type, fn] of Object.entries(NODE_HANDLERS)) {
  if (WRITE_TYPES.has(type)) NODE_HANDLERS[type] = async (ctx, s) => { requireMember(ctx); return fn(ctx, s); };
}
async function startWorker(u, execSk) {
  const fn = process.env.WORKER_FUNCTION_NAME;
  if (fn) {
    lambda ??= new LambdaClient({});
    await lambda.send(new InvokeCommand({
      FunctionName: fn, InvocationType: "Event",
      Payload: Buffer.from(JSON.stringify({ kind: "workflow-run", u, execSk })),
    }));
  } else {
    setTimeout(() => { executeWorkflow(u, execSk).catch((e) => console.error("[workflow-run]", e)); }, 0);
  }
}

/** Writes a queued Execution (every Node pending) and starts the worker. Returns the Execution. */
export async function enqueueExecution(u, wf, { event = "manual", task, actorId } = {}, { start = true } = {}) {
  const key = timeKey();
  const execSk = `WFX#${wf.id}#${key}`;
  const exec = {
    id: key, workflowId: wf.id, projectId: wf.projectId, event, taskId: task?.id || null, actorId: actorId || null,
    status: "queued", stopReason: null, createdAt: nowIso(),
    nodes: Object.fromEntries((wf.nodes || []).map((n) => [n.id, { status: "pending", output: null, error: null, ms: 0 }])),
    ttl: Math.floor(Date.now() / 1000) + EXEC_TTL_DAYS * 86400,
  };
  await appPut(u, execSk, exec);
  if (start) await startWorker(u, execSk);
  return { ...exec, sk: execSk };
}

/** Starts every enabled workflow in the task's project whose trigger listens for `event`.
 * Tasks created by agents/workflows, or last changed by a workflow, never fire (loop guard). */
export async function fireWorkflows(u, event, task) {
  if (!task || task.createdBy === "agent" || task.createdBy === "workflow" || task.updatedBy === "workflow") return [];
  const wfs = (await appQuery(u, { prefix: "WF#" })).filter((w) => w.enabled && w.projectId === task.projectId
    && (w.nodes || []).some((n) => n.type === "trigger" && n.settings?.event === event));
  const actorId = actorStore.getStore()?.actorId;
  const execs = [];
  for (const wf of wfs) execs.push(await enqueueExecution(u, wf, { event, task, actorId }));
  return execs;
}
/** Runs a queued Execution. deps.now: clock (ms), deps.handlers: node handler map (tests). */
export async function executeWorkflow(u, execSk, deps = {}) {
  const now = deps.now || Date.now;
  const handlers = deps.handlers || NODE_HANDLERS;
  const exec = await appGet(u, execSk);
  if (!exec || exec.status !== "queued") return exec;
  const { sk: _sk, ...rest } = exec;
  const state = { ...rest, nodes: { ...exec.nodes } };
  const save = () => appPut(u, execSk, state);
  const startMs = now();
  Object.assign(state, { status: "running", startedAt: nowIso() });
  await save();

  const wf = await appGet(u, `WF#${exec.workflowId}`);
  const skipUnfinished = () => {
    for (const [id, r] of Object.entries(state.nodes)) if (!FINAL.has(r.status)) state.nodes[id] = { ...r, status: "skipped" };
  };
  const finish = async (status, stopReason = null) => {
    skipUnfinished();
    Object.assign(state, { status, stopReason, finishedAt: nowIso() });
    await save();
    if (wf) {
      const fresh = (await appGet(u, wf.sk || `WF#${wf.id}`)) || wf;
      const { sk: _wsk, ...wfItem } = fresh;
      await appPut(u, `WF#${wf.id}`, {
        ...wfItem, runs: (fresh.runs || 0) + 1, failures: (fresh.failures || 0) + (status === "succeeded" ? 0 : 1), lastRunAt: nowIso(),
      });
    }
    const name = wf?.name || "Workflow";
    const message = status === "succeeded" ? `Workflow "${name}" succeeded`
      : status === "stopped" ? `Workflow "${name}" stopped: ${stopReason}` : `Workflow "${name}" failed${stopReason ? `: ${stopReason}` : ""}`;
    await logActivity(u, { type: `workflow_${status}`, message, projectId: exec.projectId, entityId: exec.workflowId, actorId: exec.actorId });
    return { ...state, sk: execSk };
  };

  if (!wf) return finish("failed", "Workflow not found.");
  const role = await resolveActorRole(u, exec.actorId);
  if (!role || role === "viewer") return finish("failed", "The user who started this workflow can no longer run it.");

  const task = exec.taskId ? await appGet(u, `TASK#${exec.taskId}`) : null;
  const graph = { nodes: wf.nodes || [], edges: wf.edges || [] };
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const n of graph.nodes) state.nodes[n.id] ??= { status: "pending", output: null, error: null, ms: 0 };

  for (;;) {
    const { runnable, skipped } = planExecution(graph, state.nodes);
    for (const id of skipped) state.nodes[id] = { ...state.nodes[id], status: "skipped" };
    if (skipped.length) await save();
    if (!runnable.length) break;
    for (const id of runnable) {
      if (now() - startMs >= TIME_LIMIT_MS) return finish("stopped", "Time limit reached");
      const node = byId.get(id);
      state.nodes[id] = { ...state.nodes[id], status: "running" };
      await save();
      const t0 = now();
      const scope = { task, nodes: Object.fromEntries(Object.entries(state.nodes).map(([k, r]) => [k, { output: r.output }])) };
      const settings = Object.fromEntries(Object.entries(node.settings || {}).map(([k, v]) => [k, typeof v === "string" ? renderTemplate(v, scope) : v]));
      try {
        const handler = handlers[node.type];
        if (!handler) throw new InputError(`Unknown node type "${node.type}".`);
        const ctx = { u, wf, exec: state, task, actorId: exec.actorId, role, results: state.nodes, remainingMs: () => TIME_LIMIT_MS - (now() - startMs) };
        const output = await actorStore.run({ actorId: exec.actorId, actorName: `${exec.actorName || "User"} via workflow`, orgId: u.startsWith("org:") ? u.slice(4) : undefined }, () => handler(ctx, settings));
        state.nodes[id] = { status: "succeeded", output: clipOutput(output), error: null, ms: now() - t0 };
        await save();
      } catch (e) {
        if (!(e instanceof InputError)) console.error("[workflow-run]", e);
        const error = e instanceof InputError ? e.message : "The step failed unexpectedly.";
        state.nodes[id] = { status: "failed", output: null, error, ms: now() - t0 };
        return finish("failed", error);
      }
    }
  }
  return finish("succeeded");
}
