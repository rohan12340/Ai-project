import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity, Bot, Cpu, Database, DollarSign, Gauge, Globe, Mail, RefreshCw, Server, Sparkles, Terminal, Users, Zap,
} from "lucide-react";
import { get } from "../../api";
import { BarChart, Button, DataTable, ErrorNote, LineChart, Loading, Pill, SectionHead, Stat, fmtNum, fmtUsd, timeAgo, useApi } from "./ui";
import Feature3DHub from "./Feature3DHub";
import { playWaterDrop } from "../../lib/waterSound";
import "../../health3d.css";

const hourLabel = (iso) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", hour12: true });
const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default function SystemHealthStudio() {
  const healthQ = useApi(() => get("/api/admin/health"), []);
  const usageQ = useApi(() => get("/api/usage"), []);
  const insQ = useApi(() => get("/api/insights?days=30"), []);
  const actQ = useApi(() => get("/api/activity?limit=40"), []);
  const [flowId, setFlowId] = useState("api");
  const [logFilter, setLogFilter] = useState("all");

  const refreshAll = () => {
    playWaterDrop(1.15);
    healthQ.reload();
    usageQ.reload();
    insQ.reload();
    actQ.reload();
  };

  const data = healthQ.data;
  const m = data?.metrics?.metrics || {};
  const svcs = Object.fromEntries((data?.services || []).map((s) => [s.key, s]));
  const ins = insQ.data;
  const u = usageQ.data;

  const flowNodes = useMemo(() => [
    {
      id: "edge", name: "CloudFront Edge", sub: "Static UI & HTTPS", icon: Globe,
      ok: true, metric: "HTTP/2 · CDN",
      explain: "Serves the React + Three.js 3D UI from Amazon S3 via CloudFront edge caching and routes /api/* to API Gateway.",
    },
    {
      id: "api", name: "API Lambda", sub: "Node 22 REST", icon: Zap,
      ok: svcs.api?.ok ?? true, metric: m.apiInvocations ? `${fmtNum(m.apiInvocations.value)} req (24h)` : svcs.api?.detail || "Operational",
      explain: "Handles auth cookies, projects, tasks, analytics, and dispatches asynchronous agent runs to Worker Lambda.",
    },
    {
      id: "db", name: "DynamoDB", sub: "App & Users Tables", icon: Database,
      ok: svcs.db?.ok ?? true, metric: svcs.db?.detail || "Single-digit ms",
      explain: "Stores workspaces, Kanban tasks, reports, activity logs, and encrypted sessions with zero-throttle capacity.",
    },
    {
      id: "worker", name: "Worker Lambda", sub: "Agent Tool Loop", icon: Bot,
      ok: svcs.worker?.ok ?? true, metric: m.workerInvocations ? `${fmtNum(m.workerInvocations.value)} jobs (24h)` : svcs.worker?.detail || "Ready",
      explain: "Executes autonomous multi-step planning, creates tasks/reports, and triggers email delivery.",
    },
    {
      id: "ai", name: "Amazon Bedrock", sub: "LLM & Copilot", icon: Sparkles,
      ok: svcs.ai?.ok ?? true, metric: u ? `${fmtUsd(u.todayUsd)} today` : svcs.ai?.detail || "Active",
      explain: "Powers Copilot chat, AI email drafting, report summaries, and autonomous agent reasoning in ap-south-1.",
    },
    {
      id: "email", name: "Gmail / SMTP", sub: "Notifications", icon: Mail,
      ok: true, metric: svcs.email?.ok ? "SMTP + Gmail" : "Gmail OAuth",
      explain: "Delivers full project reports and alerts to recipients via connected Gmail OAuth or workspace integrations.",
    },
  ], [svcs, m, u]);

  const activeFlow = flowNodes.find((f) => f.id === flowId) || flowNodes[1];

  const logs = useMemo(() => {
    const items = actQ.data?.activity || [];
    return items.filter((it) => {
      if (logFilter === "errors") return /fail|error/i.test(it.type) || /fail|error/i.test(it.message);
      if (logFilter === "agents") return /agent|run|report/i.test(it.type) || /agent|report/i.test(it.message);
      if (logFilter === "email") return /email|gmail|integ/i.test(it.type) || /email|gmail/i.test(it.message);
      return true;
    });
  }, [actQ.data, logFilter]);

  const icons = { api: Server, db: Database, worker: Bot, ai: Sparkles, email: Mail };

  return (
    <div className="page-wrap">
      <SectionHead
        eyebrow="Admin · AWS Infrastructure & AI Observability"
        title="System health"
        action={
          <>
            {data ? <Pill tone={data.status === "operational" ? "ok" : "bad"}>{data.status === "operational" ? "All systems operational" : "Degraded"}</Pill> : null}
            <Button variant="secondary" onClick={refreshAll}><RefreshCw size={15} /> Refresh all</Button>
          </>
        }
      />

      <Feature3DHub current="analytics" title="3D AWS System Health, Logs & AI Observability" awsTag="CloudWatch · Lambda · DynamoDB · Bedrock" />

      <ErrorNote error={healthQ.error} retry={healthQ.reload} />
      {healthQ.loading && !data ? <Loading /> : null}

      {data ? (
        <>
          {/* Visual Understandable AWS Architecture Flow */}
          <section className="sh-flow-card" aria-label="AWS request and AI execution flow">
            <div className="sh-flow-head">
              <div>
                <span className="eyebrow">Live Architecture Flow · {data.region}</span>
                <h3>How requests &amp; AI jobs flow through AWS</h3>
              </div>
              <small className="muted">Checked {timeAgo(data.checkedAt)} · Click any stage</small>
            </div>
            <div className="sh-flow-track">
              {flowNodes.map((n) => {
                const Icon = n.icon;
                return (
                  <button key={n.id} type="button" className={`sh-flow-node${flowId === n.id ? " is-active" : ""}`}
                    onClick={() => { playWaterDrop(1.05); setFlowId(n.id); }}>
                    <div className="sh-flow-top">
                      <Icon size={16} />
                      <span className={`health-dot${n.ok ? "" : " bad"}`} />
                    </div>
                    <b>{n.name}</b>
                    <small>{n.sub}</small>
                    <span className="sh-flow-metric">{n.metric}</span>
                  </button>
                );
              })}
            </div>
            <div className="sh-flow-detail">
              <span><strong>{activeFlow.name}:</strong> {activeFlow.explain}</span>
              <Pill tone={activeFlow.ok ? "ok" : "bad"}>{activeFlow.ok ? "Healthy" : "Attention"}</Pill>
            </div>
          </section>

          {/* Service Status Cards */}
          <div className="service-grid">
            {data.services.map((s) => {
              const Icon = icons[s.key] || Server;
              return (
                <article className="service-card glass-panel" key={s.key}>
                  <div className="service-top"><span className={`health-dot${s.ok ? "" : " bad"}`} /><strong>{s.name}</strong><Icon size={18} /></div>
                  <div><small>Status</small><b>{s.ok ? "Operational" : "Needs attention"}</b></div>
                  <div><small>Detail</small><b className="detail-text">{s.detail}</b></div>
                </article>
              );
            })}
          </div>

          {/* Key Infra + AI KPIs */}
          <div className="stats-grid">
            <Stat label="API requests (24h)" value={m.apiInvocations ? fmtNum(m.apiInvocations.value) : "—"} icon={Activity} color="violet" spark={m.apiInvocations?.hourly.map((h) => h.v)} />
            <Stat label="API p95 duration" value={m.apiP95 ? `${fmtNum(m.apiP95.value)} ms` : "—"} icon={Gauge} note="Lambda, 24h" />
            <Stat label="Platform AI spend (mo)" value={fmtUsd(data.usage.platformMonthUsd)} icon={DollarSign} color="amber" note={`of ${fmtUsd(data.usage.platformMonthlyLimitUsd)} budget`} />
            <Stat label="Registered users" value={fmtNum(data.users)} icon={Users} note={ins ? `${fmtNum(ins.totals.aiTokens)} tokens (30d)` : null} />
          </div>

          {/* Live CloudWatch & AI Usage Graphs */}
          <div className="dashboard-grid">
            <article className="chart-card glass-panel">
              <div className="card-head"><div><span className="eyebrow">AWS CloudWatch · 24h</span><h3>API requests per hour</h3></div></div>
              {m.apiInvocations?.hourly?.length ? (
                <LineChart points={m.apiInvocations.hourly.map((h) => ({ label: hourLabel(h.t), value: h.v }))} />
              ) : <p className="muted">Hourly CloudWatch points appear once traffic is recorded on AWS.</p>}
            </article>
            <article className="chart-card glass-panel">
              <div className="card-head">
                <div><span className="eyebrow">Amazon Bedrock · 30d</span><h3>Daily AI spend</h3></div>
                <Link className="text-link" to="/dashboard/usage">AI usage</Link>
              </div>
              {ins?.series?.length ? (
                <BarChart points={ins.series.map((s) => ({ label: dayLabel(s.day), value: s.costUsd }))} format={fmtUsd} color="var(--amber)" />
              ) : <p className="muted">Loading AI spend series…</p>}
            </article>
          </div>

          {m.workerInvocations?.hourly?.length ? (
            <div className="dashboard-grid" style={{ marginTop: 16 }}>
              <article className="chart-card glass-panel">
                <div className="card-head"><div><span className="eyebrow">AWS Lambda · 24h</span><h3>Agent worker invocations</h3></div></div>
                <BarChart points={m.workerInvocations.hourly.map((h) => ({ label: hourLabel(h.t), value: h.v }))} color="var(--secondary)" />
              </article>
              <article className="chart-card glass-panel">
                <div className="card-head"><div><span className="eyebrow">Bedrock · 30d</span><h3>Usage by model</h3></div></div>
                {ins?.byModel?.length ? (
                  <div className="breakdown">
                    {ins.byModel.map((mod) => (
                      <div key={mod.key} className="breakdown-row wide">
                        <span>{mod.label}</span>
                        <small>{mod.runs} runs · {mod.copilotReplies} chats · {fmtNum(mod.tokens)} tokens</small>
                        <b>{fmtUsd(mod.costUsd)}</b>
                      </div>
                    ))}
                  </div>
                ) : <p className="muted">No model usage recorded yet.</p>}
              </article>
            </div>
          ) : null}

          {/* Live Logs Viewer */}
          <section className="sh-logs-card" aria-label="Live platform and agent logs">
            <div className="sh-logs-bar">
              <div>
                <span className="eyebrow"><Terminal size={11} /> Live Platform Logs</span>
                <h3 style={{ margin: "4px 0 0", fontSize: "1rem" }}>Recent AWS API, Agent &amp; Email Events</h3>
              </div>
              <div className="sh-log-tabs" role="tablist" aria-label="Filter logs">
                {[["all", "All"], ["errors", "Errors"], ["agents", "Agents & Reports"], ["email", "Email & Integrations"]].map(([k, lbl]) => (
                  <button key={k} type="button" role="tab" aria-selected={logFilter === k}
                    className={`sh-log-tab${logFilter === k ? " is-active" : ""}`}
                    onClick={() => { playWaterDrop(1.0); setLogFilter(k); }}>{lbl}</button>
                ))}
              </div>
            </div>
            <div className="sh-log-list">
              {logs.length ? logs.map((l) => {
                const isErr = /fail|error/i.test(l.type) || /fail|error/i.test(l.message);
                return (
                  <div key={l.id} className={`sh-log-row${isErr ? " is-err" : ""}`}>
                    <span className="sh-log-time">{new Date(l.createdAt).toLocaleTimeString("en-US", { hour12: false })}</span>
                    <span className="sh-log-type">{l.type}</span>
                    <span className="sh-log-msg">{l.message}</span>
                  </div>
                );
              }) : <span className="muted">No matching log events in this filter.</span>}
            </div>
          </section>

          {data.metrics.available ? (
            <>
              <h3 className="sub-heading">CloudWatch 24-Hour Metrics</h3>
              <DataTable headers={["Metric (last 24h)", "Value"]} rows={Object.entries(m).map(([k, v]) => ({ key: k, cells: [v.label, fmtNum(v.value)] }))} />
            </>
          ) : <p className="muted">{data.metrics.reason}</p>}
        </>
      ) : null}
    </div>
  );
}
