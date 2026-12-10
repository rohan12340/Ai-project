// Metrics computed from the user's real data: tasks, projects, agent runs, Copilot usage.
import { appQuery } from "./_store.js";
import { MODELS } from "./_ai.js";

const dayOf = (iso) => (iso || "").slice(0, 10);

function dayRange(days) {
  const out = [];
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) out.push(new Date(d.getTime() - i * 86400000).toISOString().slice(0, 10));
  return out;
}

export async function computeInsights(u, days = 30) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const prevSince = new Date(Date.now() - 2 * days * 86400000).toISOString();
  const [projects, tasks, agents, runs, msgs] = await Promise.all([
    appQuery(u, { prefix: "PROJ#" }),
    appQuery(u, { prefix: "TASK#" }),
    appQuery(u, { prefix: "AGENT#" }),
    appQuery(u, { from: `RUN#${prevSince}`, to: "RUN#\uffff" }),
    appQuery(u, { from: `MSG#${since}`, to: "MSG#\uffff" }),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const inPeriod = (iso) => iso && iso >= since;
  const inPrev = (iso) => iso && iso >= prevSince && iso < since;

  const periodRuns = runs.filter((r) => inPeriod(r.createdAt));
  const prevRuns = runs.filter((r) => inPrev(r.createdAt));
  const finished = periodRuns.filter((r) => r.status === "succeeded" || r.status === "failed");
  const succeeded = finished.filter((r) => r.status === "succeeded");
  const assistantMsgs = msgs.filter((m) => m.role === "assistant");

  const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
  const aiCost = sum(periodRuns, (r) => r.costUsd) + sum(assistantMsgs, (m) => m.costUsd);
  const tokens = sum(periodRuns, (r) => (r.inputTokens || 0) + (r.outputTokens || 0)) + sum(assistantMsgs, (m) => (m.inputTokens || 0) + (m.outputTokens || 0));

  const openTasks = tasks.filter((t) => t.status !== "done");
  const overdue = openTasks.filter((t) => t.dueDate && t.dueDate < today);
  const completedPeriod = tasks.filter((t) => t.status === "done" && inPeriod(t.completedAt));
  const completedPrev = tasks.filter((t) => t.status === "done" && inPrev(t.completedAt));
  const createdPeriod = tasks.filter((t) => inPeriod(t.createdAt));
  const createdPrev = tasks.filter((t) => inPrev(t.createdAt));

  const pct = (cur, prev) => (prev ? Math.round(((cur - prev) / prev) * 100) : null);

  // Daily series
  const daysList = dayRange(days);
  const idx = Object.fromEntries(daysList.map((d, i) => [d, i]));
  const series = daysList.map((d) => ({ day: d, created: 0, completed: 0, runs: 0, failedRuns: 0, costUsd: 0 }));
  for (const t of createdPeriod) { const i = idx[dayOf(t.createdAt)]; if (i !== undefined) series[i].created++; }
  for (const t of completedPeriod) { const i = idx[dayOf(t.completedAt)]; if (i !== undefined) series[i].completed++; }
  for (const r of periodRuns) {
    const i = idx[dayOf(r.createdAt)]; if (i === undefined) continue;
    series[i].runs++; if (r.status === "failed") series[i].failedRuns++; series[i].costUsd += r.costUsd || 0;
  }
  for (const m of assistantMsgs) { const i = idx[dayOf(m.createdAt)]; if (i !== undefined) series[i].costUsd += m.costUsd || 0; }

  // Breakdowns
  const byStatus = { todo: 0, in_progress: 0, review: 0, done: 0 };
  for (const t of tasks) byStatus[t.status] = (byStatus[t.status] || 0) + 1;

  const byProject = projects.map((p) => {
    const pt = tasks.filter((t) => t.projectId === p.id);
    const done = pt.filter((t) => t.status === "done").length;
    return {
      id: p.id, name: p.name, color: p.color, status: p.status,
      tasks: pt.length, done, open: pt.length - done, progress: pt.length ? Math.round((done / pt.length) * 100) : 0,
      runs: periodRuns.filter((r) => r.projectId === p.id).length,
    };
  }).sort((a, b) => b.tasks - a.tasks);

  const byModel = Object.entries(MODELS).map(([key, m]) => {
    const rs = periodRuns.filter((r) => r.model === key);
    const ms = assistantMsgs.filter((x) => x.model === key);
    return {
      key, label: m.label, runs: rs.length, copilotReplies: ms.length,
      tokens: sum(rs, (r) => (r.inputTokens || 0) + (r.outputTokens || 0)) + sum(ms, (x) => (x.inputTokens || 0) + (x.outputTokens || 0)),
      costUsd: sum(rs, (r) => r.costUsd) + sum(ms, (x) => x.costUsd),
      avgLatencyMs: rs.length ? Math.round(sum(rs, (r) => r.latencyMs) / rs.length) : null,
    };
  }).filter((m) => m.runs || m.copilotReplies);

  const byAgent = agents.map((a) => {
    const rs = periodRuns.filter((r) => r.agentId === a.id);
    const ok = rs.filter((r) => r.status === "succeeded").length;
    const fin = rs.filter((r) => r.status === "succeeded" || r.status === "failed").length;
    return { id: a.id, name: a.name, action: a.action, runs: rs.length, successRate: fin ? Math.round((ok / fin) * 1000) / 10 : null, costUsd: sum(rs, (r) => r.costUsd) };
  }).sort((a, b) => b.runs - a.runs);

  return {
    days, generatedAt: new Date().toISOString(),
    totals: {
      projects: projects.filter((p) => p.status !== "archived").length,
      tasks: tasks.length, openTasks: openTasks.length, overdueTasks: overdue.length,
      tasksCreated: createdPeriod.length, tasksCreatedChange: pct(createdPeriod.length, createdPrev.length),
      tasksCompleted: completedPeriod.length, tasksCompletedChange: pct(completedPeriod.length, completedPrev.length),
      completionRate: tasks.length ? Math.round((byStatus.done / tasks.length) * 100) : 0,
      agents: agents.length, activeAgents: agents.filter((a) => a.enabled).length,
      agentRuns: periodRuns.length, agentRunsChange: pct(periodRuns.length, prevRuns.length),
      runSuccessRate: finished.length ? Math.round((succeeded.length / finished.length) * 1000) / 10 : null,
      copilotReplies: assistantMsgs.length, aiCostUsd: aiCost, aiTokens: tokens,
    },
    series, byStatus, byProject, byModel, byAgent,
  };
}
