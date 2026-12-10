// System health for admins: live dependency checks + CloudWatch metrics for the last 24 hours.
import { CloudWatchClient, GetMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import { appGet, countUsers } from "./_store.js";
import { smtpConfigured } from "./_mailer.js";
import { usageSummary } from "./_ai.js";

let cw = null;
const cloudwatch = () => (cw ??= new CloudWatchClient({}));

async function timed(fn) {
  const t = Date.now();
  try { await fn(); return { ok: true, ms: Date.now() - t }; } catch (e) { return { ok: false, ms: Date.now() - t, error: e.name || e.message }; }
}

function metricQueries() {
  const q = [];
  const add = (id, ns, name, dims, stat, label) => q.push({ id, label, MetricStat: { Metric: { Namespace: ns, MetricName: name, Dimensions: dims }, Period: 3600, Stat: stat } });
  const fn = process.env.AWS_LAMBDA_FUNCTION_NAME;
  const worker = process.env.WORKER_FUNCTION_NAME;
  const api = process.env.HTTP_API_ID;
  if (fn) {
    const d = [{ Name: "FunctionName", Value: fn }];
    add("apiInvocations", "AWS/Lambda", "Invocations", d, "Sum", "API requests");
    add("apiErrors", "AWS/Lambda", "Errors", d, "Sum", "API errors");
    add("apiThrottles", "AWS/Lambda", "Throttles", d, "Sum", "API throttles");
    add("apiP95", "AWS/Lambda", "Duration", d, "p95", "API p95 duration (ms)");
  }
  if (worker) {
    const d = [{ Name: "FunctionName", Value: worker }];
    add("workerInvocations", "AWS/Lambda", "Invocations", d, "Sum", "Agent jobs");
    add("workerErrors", "AWS/Lambda", "Errors", d, "Sum", "Agent job errors");
    add("workerP95", "AWS/Lambda", "Duration", d, "p95", "Agent job p95 (ms)");
  }
  if (api) {
    const d = [{ Name: "ApiId", Value: api }];
    add("gw4xx", "AWS/ApiGateway", "4xx", d, "Sum", "Client errors (4xx)");
    add("gw5xx", "AWS/ApiGateway", "5xx", d, "Sum", "Server errors (5xx)");
    add("gwP95", "AWS/ApiGateway", "Latency", d, "p95", "Gateway p95 latency (ms)");
  }
  for (const [id, table] of [["usersTable", process.env.USERS_TABLE], ["appTable", process.env.APP_TABLE]]) {
    if (table) add(`${id}Throttles`, "AWS/DynamoDB", "ThrottledRequests", [{ Name: "TableName", Value: table }], "Sum", `${id === "usersTable" ? "Users" : "App"} table throttles`);
  }
  return q;
}

async function cloudwatchMetrics() {
  const queries = metricQueries();
  if (!queries.length) return { available: false, reason: "Metrics are only available when running on AWS." };
  const end = new Date();
  const start = new Date(end.getTime() - 24 * 3600 * 1000);
  const out = await cloudwatch().send(new GetMetricDataCommand({ MetricDataQueries: queries, StartTime: start, EndTime: end, ScanBy: "TimestampAscending" }));
  const metrics = {};
  for (const r of out.MetricDataResults || []) {
    const isAvg = /p95/.test(r.Id);
    const vals = r.Values || [];
    metrics[r.Id] = {
      label: queries.find((q) => q.id === r.Id)?.label || r.Id,
      value: vals.length ? (isAvg ? Math.round(Math.max(...vals)) : vals.reduce((a, b) => a + b, 0)) : 0,
      hourly: (r.Timestamps || []).map((t, i) => ({ t: t.toISOString(), v: Math.round(vals[i] * 100) / 100 })),
    };
  }
  return { available: true, windowHours: 24, metrics };
}

export async function systemHealth(u) {
  const [db, metrics, users, usage] = await Promise.all([
    timed(() => appGet(u, "SETTINGS")),
    cloudwatchMetrics().catch((e) => ({ available: false, reason: `CloudWatch: ${e.name || e.message}` })),
    countUsers().catch(() => null),
    usageSummary(u),
  ]);
  const m = metrics.metrics || {};
  const apiReq = m.apiInvocations?.value || 0;
  const errRate = apiReq ? ((m.apiErrors?.value || 0) + (m.gw5xx?.value || 0)) / apiReq : 0;
  const services = [
    { key: "api", name: "API (Lambda)", ok: errRate < 0.05, detail: metrics.available ? `${apiReq} requests, ${(errRate * 100).toFixed(2)}% errors (24h)` : "Running" },
    { key: "db", name: "Database (DynamoDB)", ok: db.ok, detail: db.ok ? `${db.ms} ms read` : db.error },
    { key: "worker", name: "Agent worker", ok: !m.workerErrors || m.workerErrors.value === 0 || (m.workerInvocations?.value || 0) > m.workerErrors.value * 10, detail: m.workerInvocations ? `${m.workerInvocations.value} jobs, ${m.workerErrors?.value || 0} errors (24h)` : "Runs in-process locally" },
    { key: "ai", name: "AI (Amazon Bedrock)", ok: usage.platformMonthUsd < usage.platformMonthlyLimitUsd, detail: `$${usage.platformMonthUsd.toFixed(4)} of $${usage.platformMonthlyLimitUsd} monthly budget used` },
    { key: "email", name: "Email (SMTP)", ok: smtpConfigured(), detail: smtpConfigured() ? "Configured" : "Not configured" },
  ];
  return {
    status: services.every((s) => s.ok) ? "operational" : "degraded",
    checkedAt: new Date().toISOString(), services, users, usage, metrics,
    region: process.env.AWS_REGION || "local",
  };
}
