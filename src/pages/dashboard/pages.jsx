import { lazy, Suspense, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import {
  Activity, AlertTriangle, ArrowRight, Bell, Bot, Check, CheckCircle2, Cpu, Database, DollarSign, Download,
  FileBarChart2, FileText, Gauge, ListTodo, Mail, Plug, Plus, RefreshCw, Server, ShieldCheck, Sparkles, Trash2, Users,
} from "lucide-react";
import { get, post, patch, del, enc } from "../../api";
import { useWorkspace } from "../../workspace";
import { useRole } from "../../orgs";
import CopilotPanel from "../CopilotPanel";
import { useGmailReturnNotice } from "../../email";
const EmailDraftPanel = lazy(() => import("../EmailDraftPanel"));
const AmplifyCloudPanel = lazy(() => import("./AmplifyCloudPanel"));
const Workflow3DPanel = lazy(() => import("./Workflow3DPanel"));
const Feature3DHub = lazy(() => import("./Feature3DHub"));
const SystemHealthStudio = lazy(() => import("./SystemHealthStudio"));
import ReportDownloads from "./ReportDownloads";
import PasswordField from "../../components/PasswordField";
import {
  Button, SectionHead, Modal, Loading, ErrorNote, EmptyState, Pill, Stat, BarChart, LineChart, DataTable, Markdown, useApi,
  fmtNum, fmtUsd, timeAgo, fmtDate, downloadCsv, STATUS_LABEL,
} from "./ui";
import { TaskBoard } from "./tasks";
import { ProjectCard, ProjectForm, IntegrationForm, IntegrationsTable } from "./projects";
import { OrbitMapSection } from "./orbit";

const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function DaysSelect({ value, onChange }) {
  return (
    <select className="select-btn" value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="Period">
      <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
    </select>
  );
}

/* ═══ Overview ═══ */
export function DashboardHomePage() {
  const { user, settings } = useWorkspace();
  const ins = useApi(() => get("/api/insights?days=30"), []);
  const projects = useApi(() => get("/api/projects"), []);
  const agents = useApi(() => get("/api/agents"), []);
  const activity = useApi(() => get("/api/activity?limit=6"), []);
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const t = ins.data?.totals;
  const series = ins.data?.series || [];
  const name = user?.name || user?.email?.split("@")[0] || "there";
  const isNew = Boolean(projects.data && !projects.data.projects.length);

  return (
    <div className="page-wrap">
      <div className="hero-strip">
        <div>
          <span className="eyebrow">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</span>
          <h2>Your command center, {name}.</h2>
          <p>{settings?.workspaceName} · {t ? `${t.openTasks} open tasks, ${t.overdueTasks} overdue` : "Loading your workspace…"}</p>
        </div>
        <Button onClick={() => setCreating(true)}><Plus size={17} /> New project</Button>
      </div>

      <ErrorNote error={ins.error} retry={ins.reload} />
      <div className="stats-grid">
        <Stat label="Open tasks" value={t ? fmtNum(t.openTasks) : "…"} icon={ListTodo} note={t ? `${t.overdueTasks} overdue` : null} spark={series.map((s) => s.created)} />
        <Stat label="Completed (30 days)" value={t ? fmtNum(t.tasksCompleted) : "…"} change={t?.tasksCompletedChange} icon={CheckCircle2} color="violet" spark={series.map((s) => s.completed)} />
        <Stat label="Agent runs (30 days)" value={t ? fmtNum(t.agentRuns) : "…"} change={t?.agentRunsChange} icon={Bot} color="amber" spark={series.map((s) => s.runs)} />
        <Stat label="Run success rate" value={t ? (t.runSuccessRate == null ? "—" : `${t.runSuccessRate}%`) : "…"} icon={ShieldCheck} note={t ? `AI cost ${fmtUsd(t.aiCostUsd)}` : null} />
      </div>

      <OrbitMapSection projectsQ={projects} agentsQ={agents} onCreateProject={() => setCreating(true)} showOnboarding={isNew} />

      <Suspense fallback={null}><AmplifyCloudPanel /></Suspense>

      <Suspense fallback={null}><Workflow3DPanel activeFeature="projects" /></Suspense>

      <div className="overview-copilot"><CopilotPanel /></div>

      <div className="dashboard-grid overview-grid">
        <article className="chart-card glass-panel">
          <div className="card-head"><div><span className="eyebrow">Last 30 days</span><h3>Tasks completed</h3></div><Link className="text-link" to="/dashboard/analytics">Analytics <ArrowRight size={13} /></Link></div>
          <div className="chart-total"><strong>{t ? fmtNum(t.tasksCompleted) : "…"}</strong><span>{t ? `${t.completionRate}% of all tasks done` : ""}</span></div>
          <BarChart points={series.map((s) => ({ label: dayLabel(s.day), value: s.completed }))} />
        </article>
        <article className="activity-card glass-panel">
          <div className="card-head"><div><span className="eyebrow">Live feed</span><h3>Recent activity</h3></div><Link className="text-link" to="/dashboard/activity">View all <ArrowRight size={13} /></Link></div>
          <div className="activity-list">
            {(activity.data?.activity || []).map((a, i) => (
              <div className="activity-item" key={a.id}><span className={`activity-marker m${i % 4}`} /><div><p>{a.message}</p><small>{timeAgo(a.createdAt)}</small></div></div>
            ))}
            {activity.data && !activity.data.activity.length ? <p className="muted">Nothing yet. Your actions and agent runs show up here.</p> : null}
          </div>
        </article>
      </div>

      {projects.data?.projects?.length ? (
        <>
          <div className="section-heading compact-heading"><div><span className="eyebrow">Workspaces</span><h2>Projects</h2></div><Link className="text-link" to="/dashboard/projects">All projects <ArrowRight size={13} /></Link></div>
          <div className="project-grid">{projects.data.projects.filter((p) => p.status !== "archived").slice(0, 3).map((p) => <ProjectCard key={p.id} p={p} />)}</div>
        </>
      ) : null}
      {creating ? <ProjectForm close={() => setCreating(false)} onSaved={(p) => navigate(`/dashboard/projects/${p.id}`)} /> : null}
    </div>
  );
}

/* ═══ Tasks ═══ */
export function TasksPage() {
  const projects = useApi(() => get("/api/projects"), []);
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Execution layer" title="Tasks" />
      <Suspense fallback={null}><Feature3DHub current="tasks" title="3D Execution Kanban" awsTag="DynamoDB · Rule Triggers" /></Suspense>
      {projects.loading && !projects.data ? <Loading /> : <TaskBoard projects={(projects.data?.projects || []).filter((p) => p.status !== "archived")} />}
    </div>
  );
}

/* ═══ Copilot (full page) ═══ */
export function CopilotPage() {
  const { canWrite } = useRole();
  const [notice, setNotice] = useGmailReturnNotice();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTo = searchParams.get("to") || "";
  const initialPrompt = searchParams.get("prompt") || "";
  const mode = searchParams.has("gmail") || searchParams.get("mode") === "email" ? "email" : "chat";
  const setMode = (next) => setSearchParams(next === "email" ? { mode: "email" } : {});
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(t);
  }, [notice, setNotice]);
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Amazon Bedrock" title="Copilot" />
      <p className="page-lede">Copilot answers from a snapshot of your projects, tasks and agent runs. It can't change data. History is kept for 90 days.</p>
      {canWrite ? (
        <div className="email-tabs" role="tablist" aria-label="Copilot mode">
          <button type="button" role="tab" aria-selected={mode === "chat"} className={mode === "chat" ? "active" : ""} onClick={() => setMode("chat")}><Sparkles size={14} /> Chat</button>
          <button type="button" role="tab" aria-selected={mode === "email"} className={mode === "email" ? "active" : ""} onClick={() => setMode("email")}><Mail size={14} /> Draft email</button>
        </div>
      ) : null}
      {canWrite && mode === "email" ? <Suspense fallback={<Loading />}><EmailDraftPanel key={`${initialTo}|${initialPrompt}`} onToast={setNotice} initialPrompt={initialPrompt} initialTo={initialTo} /></Suspense> : <CopilotPanel full />}
      <Suspense fallback={null}><Workflow3DPanel activeFeature={mode === "email" ? "email" : "copilot"} /></Suspense>
      {notice ? <div className="nx-toast email-toast" role="status" aria-live="polite">{notice}</div> : null}
    </div>
  );
}

/* ═══ Analytics ═══ */
export function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useApi(() => get(`/api/insights?days=${days}`), [days]);
  const t = data?.totals;
  const s = data?.series || [];
  const exportCsv = () => downloadCsv(`nexora-analytics-${days}d.csv`, ["Day", "Tasks created", "Tasks completed", "Agent runs", "Failed runs", "AI cost (USD)"],
    s.map((x) => [x.day, x.created, x.completed, x.runs, x.failedRuns, x.costUsd.toFixed(6)]));
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Intelligence center" title="Analytics" action={<><DaysSelect value={days} onChange={setDays} /><Button onClick={exportCsv} disabled={!data}><Download size={15} /> Export CSV</Button></>} />
      <Suspense fallback={null}><Feature3DHub current="analytics" title="3D Intelligence Telemetry" awsTag="DynamoDB · Cost & Run Metrics" /></Suspense>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : null}
      {data ? (
        <>
          <div className="stats-grid">
            <Stat label="Tasks created" value={fmtNum(t.tasksCreated)} change={t.tasksCreatedChange} icon={ListTodo} spark={s.map((x) => x.created)} />
            <Stat label="Tasks completed" value={fmtNum(t.tasksCompleted)} change={t.tasksCompletedChange} icon={CheckCircle2} color="violet" spark={s.map((x) => x.completed)} />
            <Stat label="Agent runs" value={fmtNum(t.agentRuns)} change={t.agentRunsChange} icon={Bot} color="amber" spark={s.map((x) => x.runs)} />
            <Stat label="AI cost" value={fmtUsd(t.aiCostUsd)} icon={DollarSign} note={`${fmtNum(t.aiTokens)} tokens`} spark={s.map((x) => x.costUsd)} />
          </div>
          <div className="dashboard-grid">
            <article className="chart-card glass-panel">
              <div className="card-head"><div><span className="eyebrow">Daily</span><h3>Agent runs</h3></div></div>
              <LineChart points={s.map((x) => ({ label: dayLabel(x.day), value: x.runs }))} />
            </article>
            <article className="activity-card glass-panel">
              <div className="card-head"><div><span className="eyebrow">All time</span><h3>Tasks by status</h3></div></div>
              <div className="breakdown">
                {Object.entries(data.byStatus).map(([k, v]) => (
                  <div key={k} className="breakdown-row"><span>{STATUS_LABEL[k]}</span><div className="progress-bar"><span style={{ width: `${t.tasks ? (v / t.tasks) * 100 : 0}%` }} /></div><b>{v}</b></div>
                ))}
              </div>
            </article>
          </div>
          <div className="dashboard-grid">
            <article className="chart-card glass-panel">
              <div className="card-head"><div><span className="eyebrow">Daily</span><h3>Tasks completed</h3></div></div>
              <BarChart points={s.map((x) => ({ label: dayLabel(x.day), value: x.completed }))} color="var(--secondary)" />
            </article>
            <article className="activity-card glass-panel">
              <div className="card-head"><div><span className="eyebrow">This period</span><h3>AI usage by model</h3></div></div>
              {data.byModel.length ? (
                <div className="breakdown">
                  {data.byModel.map((m) => (
                    <div key={m.key} className="breakdown-row wide"><span>{m.label}</span><small>{m.runs} runs · {m.copilotReplies} chats · {fmtNum(m.tokens)} tokens</small><b>{fmtUsd(m.costUsd)}</b></div>
                  ))}
                </div>
              ) : <p className="muted">No AI usage in this period.</p>}
            </article>
          </div>
          <h3 className="sub-heading">Projects</h3>
          <DataTable headers={["Project", "Tasks", "Done", "Progress", "Agent runs"]} empty="No projects yet."
            rows={data.byProject.map((p) => ({ key: p.id, cells: [<Link key="n" to={`/dashboard/projects/${p.id}`}>{p.name}</Link>, p.tasks, p.done, `${p.progress}%`, p.runs] }))} />
          <h3 className="sub-heading">Agents</h3>
          <DataTable headers={["Agent", "Action", "Runs", "Success rate", "AI cost"]} empty="No agents yet."
            rows={data.byAgent.map((a) => ({ key: a.id, cells: [<Link key="n" to={`/dashboard/agents/${a.id}`}>{a.name}</Link>, a.action, a.runs, a.successRate == null ? "—" : `${a.successRate}%`, fmtUsd(a.costUsd)] }))} />
        </>
      ) : null}
    </div>
  );
}

/* ═══ Reports ═══ */
function ReportView({ id, close }) {
  const { data, error, loading } = useApi(() => get(`/api/reports/${enc(id)}`), [id]);
  const r = data?.report;
  const exportCsv = () => {
    const s = r.snapshot;
    const rows = [
      ["Section", "Name", "Metric", "Value"],
      ...Object.entries(s.totals).map(([k, v]) => ["Totals", "", k, v ?? ""]),
      ...s.byProject.flatMap((p) => [["Project", p.name, "tasks", p.tasks], ["Project", p.name, "done", p.done], ["Project", p.name, "agentRuns", p.runs]]),
      ...s.byModel.map((m) => ["Model", m.label, "costUsd", m.costUsd.toFixed(6)]),
      ...s.series.map((d) => ["Daily", d.day, "completed/runs/costUsd", `${d.completed}/${d.runs}/${d.costUsd.toFixed(6)}`]),
    ];
    downloadCsv(`${r.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`, rows[0], rows.slice(1));
  };
  return (
    <Modal eyebrow={r ? `${r.kind === "agent" ? "Written by an agent" : `Last ${r.days} days`} · ${timeAgo(r.createdAt)}` : "Report"} title={r?.title || "Report"} close={close} wide>
      {loading ? <Loading /> : null}
      <ErrorNote error={error} />
      {r && !r.snapshot ? (
        <>
          {r.summary ? <Markdown text={r.summary} /> : null}
          {(r.sheets || []).map((s) => (
            <section key={s.name}>
              <h4>{s.name} <small className="muted">({s.rows.length} rows)</small></h4>
              <DataTable headers={s.columns} rows={s.rows.slice(0, 50).map((row, i) => ({ key: i, cells: row.map((c) => (c === null ? "" : String(c))) }))} empty="No rows." />
            </section>
          ))}
          <div className="row-actions"><ReportDownloads id={r.id} formats={r.formats} small={false} /></div>
        </>
      ) : null}
      {r?.snapshot ? (
        <>
          <div className="report-kpis">
            <span><b>{r.snapshot.totals.tasksCompleted}</b> tasks completed</span>
            <span><b>{r.snapshot.totals.tasksCreated}</b> created</span>
            <span><b>{r.snapshot.totals.agentRuns}</b> agent runs</span>
            <span><b>{r.snapshot.totals.runSuccessRate ?? "—"}{r.snapshot.totals.runSuccessRate == null ? "" : "%"}</b> run success</span>
            <span><b>{fmtUsd(r.snapshot.totals.aiCostUsd)}</b> AI cost</span>
          </div>
          {r.summary ? <section className="ai-output"><div className="ai-output-head"><Sparkles size={14} /> AI summary (Amazon Nova Lite)</div><Markdown text={r.summary} /></section> : null}
          {r.summaryError ? <p className="form-error">AI summary failed: {r.summaryError}</p> : null}
          <DataTable headers={["Project", "Tasks", "Done", "Progress", "Runs"]} rows={r.snapshot.byProject.map((p) => ({ key: p.id, cells: [p.name, p.tasks, p.done, `${p.progress}%`, p.runs] }))} empty="No projects." />
          <div className="row-actions"><ReportDownloads id={r.id} formats={r.formats} small={false} /><Button onClick={exportCsv}><Download size={14} /> Download CSV</Button><Button variant="secondary" onClick={() => window.print()}><FileText size={14} /> Print / PDF</Button></div>
        </>
      ) : null}
    </Modal>
  );
}

export function ReportsPage() {
  const { canWrite } = useRole();
  const { data, error, loading, reload } = useApi(() => get("/api/reports"), []);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: "", days: 7, aiSummary: true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(null);
  const create = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { const res = await post("/api/reports", form); setCreating(false); reload(true); setOpen(res.report.id); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Intelligence archive" title="Reports" action={canWrite ? <Button onClick={() => setCreating(true)}><Plus size={16} /> Generate report</Button> : null} />
      <p className="page-lede">A report is a saved snapshot of your workspace numbers for a period, with an optional AI-written summary.</p>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : (
        <DataTable headers={["Report", "Period", "Tasks done", "Agent runs", "AI cost", "Created", ""]} empty="No reports yet. Generate one to capture this week's progress."
          rows={(data?.reports || []).map((r) => ({ key: r.id, cells: [
            <button key="t" type="button" className="link-btn" onClick={() => setOpen(r.id)}>{r.title}</button>,
            r.kind === "agent" ? (r.format === "xlsx" ? "Agent spreadsheet" : r.format === "docx" ? "Agent document" : "Agent report") : `${r.days} days`, r.headline?.tasksCompleted ?? "—", r.headline?.agentRuns ?? "—", r.headline ? fmtUsd(r.headline.aiCostUsd) : "—", timeAgo(r.createdAt),
            <span key="a" className="cell-actions">
              <button type="button" className="table-action" onClick={() => setOpen(r.id)}>Open</button>
              <ReportDownloads id={r.id} formats={r.formats} />
              <button type="button" className="table-action" onClick={async () => { await del(`/api/reports/${enc(r.id)}`); reload(true); }} aria-label="Delete report"><Trash2 size={12} /></button>
            </span>,
          ] }))} />
      )}
      {creating ? (
        <Modal eyebrow="Report" title="Generate a report" close={() => setCreating(false)}>
          <form className="modal-form" onSubmit={create}>
            <label>Title <small className="muted">(optional)</small><input className="form-input" value={form.title} maxLength={100} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Weekly progress" /></label>
            <label>Period<select className="form-input" value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label>
            <label className="check-inline"><input type="checkbox" checked={form.aiSummary} onChange={(e) => setForm({ ...form, aiSummary: e.target.checked })} /> Add an AI summary (Nova Lite, under $0.001)</label>
            {err ? <small className="form-error">{err}</small> : null}
            <Button type="submit" disabled={busy}><FileBarChart2 size={14} /> {busy ? "Generating…" : "Generate"}</Button>
          </form>
        </Modal>
      ) : null}
      {open ? <ReportView id={open} close={() => setOpen(null)} /> : null}
    </div>
  );
}

/* ═══ Activity ═══ */
export function ActivityPage() {
  const [limit, setLimit] = useState(50);
  const { data, error, loading, reload } = useApi(() => get(`/api/activity?limit=${limit}`), [limit]);
  const [query, setQuery] = useState("");
  const items = (data?.activity || []).filter((a) => a.message.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Audit trail" title="Activity" action={<Button variant="secondary" onClick={() => reload()}><RefreshCw size={15} /> Refresh</Button>} />
      <Suspense fallback={null}><Feature3DHub current="activity" title="3D Live Audit Stream" awsTag="DynamoDB · Event Log" /></Suspense>
      <div className="toolbar"><div className="search-box"><Activity size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter activity" aria-label="Filter activity" /></div></div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : (
        <DataTable headers={["Event", "Type", "When"]} empty="No activity yet."
          rows={items.map((a) => ({ key: a.id, cells: [a.message, <Pill key="p">{a.type.replaceAll("_", " ")}</Pill>, <span key="w" title={new Date(a.createdAt).toLocaleString()}>{timeAgo(a.createdAt)}</span>] }))} />
      )}
      {data && data.activity.length >= limit && limit < 200 ? <div className="row-actions"><Button variant="secondary" onClick={() => setLimit(200)}>Load more</Button></div> : null}
      <p className="muted small">Activity is kept for the retention period set in Settings.</p>
    </div>
  );
}

/* ═══ Notifications ═══ */
export function NotificationsPage() {
  const { refreshCounts } = useWorkspace();
  const { data, error, loading, reload } = useApi(() => get("/api/notifications"), []);
  const markAll = async () => { await post("/api/notifications/read", {}); await reload(true); refreshCounts(); };
  const clear = async () => { if (!window.confirm("Delete all notifications?")) return; await del("/api/notifications"); await reload(true); refreshCounts(); };
  const markOne = async (n) => { if (!n.read) { await post("/api/notifications/read", { ids: [n.id] }); reload(true); refreshCounts(); } };
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Signal inbox" title="Notifications" action={<><Button variant="secondary" onClick={markAll} disabled={!data?.unread}><Check size={15} /> Mark all read</Button><Button variant="ghost" onClick={clear} disabled={!data?.notifications.length}><Trash2 size={15} /> Clear</Button></>} />
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : null}
      {data && !data.notifications.length ? <EmptyState icon={Bell} title="You're all caught up" text="Agent results and failures appear here. Turn them off in Settings." /> : null}
      <div className="notif-list">
        {(data?.notifications || []).map((n) => (
          <div key={n.id} className={`notif-item glass-panel${n.read ? "" : " unread"}${n.level === "error" ? " error" : ""}`}>
            <span className="notif-icon">{n.level === "error" ? <AlertTriangle size={16} /> : <Bot size={16} />}</span>
            <div><b>{n.title}</b><p>{n.body}</p><small>{timeAgo(n.createdAt)}</small></div>
            <div className="cell-actions">
              {n.link ? <Link className="table-action" to={n.link} onClick={() => markOne(n)}>Open</Link> : null}
              {!n.read ? <button type="button" className="table-action" onClick={() => markOne(n)}>Mark read</button> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ═══ Integrations (all projects) ═══ */
export function IntegrationsPage() {
  const { canAdmin } = useRole();
  const projects = useApi(() => get("/api/projects"), []);
  const { data, error, loading, reload } = useApi(() => get("/api/integrations"), []);
  const [adding, setAdding] = useState(false);
  const list = projects.data?.projects || [];
  const pName = Object.fromEntries(list.map((p) => [p.id, p.name]));
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Connected by project" title="Integrations" action={canAdmin ? <Button onClick={() => setAdding(true)} disabled={!list.length}><Plus size={16} /> Connect</Button> : null} />
      <Suspense fallback={null}><Feature3DHub current="integrations" title="3D Cloud & Webhook Mesh" awsTag="Secrets Manager · Gmail OAuth" /></Suspense>
      <p className="page-lede">Integrations belong to a project. When that project's agents finish or fail, or a task is done, NEXORA posts to Slack, Discord, or emails you.</p>
      <ErrorNote error={error} retry={reload} />
      {!list.length && projects.data ? <EmptyState icon={Plug} title="Create a project first" text="Integrations are connected per project." action={<Link className="btn btn-primary" to="/dashboard/projects">Go to projects</Link>} /> : null}
      {loading && !data ? <Loading /> : list.length ? <IntegrationsTable items={data?.integrations || []} projectName={pName} reload={reload} /> : null}
      {adding ? <IntegrationForm projects={list} close={() => setAdding(false)} onSaved={() => { setAdding(false); reload(true); }} /> : null}
    </div>
  );
}

/* ═══ Usage (replaces billing) ═══ */
export function UsagePage() {
  const { refreshCounts } = useWorkspace();
  const usage = useApi(() => get("/api/usage"), []);
  const ins = useApi(() => get("/api/insights?days=30"), []);
  const u = usage.data;
  const pct = u ? Math.min(100, Math.round((u.todayUsd / u.dailyLimitUsd) * 100)) : 0;
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Plan & limits" title="AI usage" action={<Button variant="secondary" onClick={() => { usage.reload(); ins.reload(); refreshCounts(); }}><RefreshCw size={15} /> Refresh</Button>} />
      <Suspense fallback={null}><Feature3DHub current="usage" title="3D Bedrock Metering" awsTag="Amazon Bedrock · Token Quota" /></Suspense>
      <ErrorNote error={usage.error || ins.error} retry={usage.reload} />
      {u ? (
        <div className="billing-hero glass-panel">
          <div>
            <span className="eyebrow">Today (UTC)</span>
            <h3>{fmtUsd(u.todayUsd)} of {fmtUsd(u.dailyLimitUsd)} daily AI limit</h3>
            <div className="progress"><i style={{ width: `${pct}%` }} /></div>
            <p>The limit resets at 00:00 UTC. AI runs pause when it's reached.</p>
          </div>
          <strong>{pct}%<small> used today</small></strong>
        </div>
      ) : <Loading />}
      {ins.data ? (
        <>
          <div className="stats-grid">
            <Stat label="AI cost (30 days)" value={fmtUsd(ins.data.totals.aiCostUsd)} icon={DollarSign} spark={ins.data.series.map((s) => s.costUsd)} />
            <Stat label="Tokens (30 days)" value={fmtNum(ins.data.totals.aiTokens)} icon={Cpu} color="violet" />
            <Stat label="Agent runs" value={fmtNum(ins.data.totals.agentRuns)} icon={Bot} color="amber" />
            <Stat label="Copilot replies" value={fmtNum(ins.data.totals.copilotReplies)} icon={Sparkles} />
          </div>
          <h3 className="sub-heading">By model (30 days)</h3>
          <DataTable headers={["Model", "Agent runs", "Copilot replies", "Tokens", "Cost"]} empty="No AI usage yet."
            rows={ins.data.byModel.map((m) => ({ key: m.key, cells: [m.label, m.runs, m.copilotReplies, fmtNum(m.tokens), fmtUsd(m.costUsd)] }))} />
          <h3 className="sub-heading">Daily AI cost</h3>
          <article className="chart-card glass-panel"><BarChart points={ins.data.series.map((s) => ({ label: dayLabel(s.day), value: s.costUsd }))} format={fmtUsd} color="var(--amber)" /></article>
        </>
      ) : null}
      <p className="muted small">Costs use Amazon Bedrock on-demand prices for ap-south-1. Payments and paid plans are not enabled yet.</p>
    </div>
  );
}

/* ═══ System health (admin) ═══ */
export function SystemHealthPage() {
  const { user } = useWorkspace();
  if (!user?.isAdmin) return <Navigate to="/dashboard" replace />;
  return <Suspense fallback={<Loading />}><SystemHealthStudio /></Suspense>;
}

/* ═══ Profile ═══ */
function FormMsg({ m }) {
  return m ? <small className={m.isError ? "form-error" : "form-success"}>{m.text}</small> : null;
}

export function ProfilePage() {
  const { user, setUser } = useWorkspace();
  const [name, setName] = useState(user?.name || "");
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [msg, setMsg] = useState({});
  const say = (k, text, isError = false) => setMsg((m) => ({ ...m, [k]: { text, isError } }));

  const saveName = async (e) => { e.preventDefault(); try { const r = await patch("/api/me", { name }); setUser(r.user); say("name", "Saved."); } catch (x) { say("name", x.message, true); } };
  const savePw = async (e) => {
    e.preventDefault();
    if (pw.newPassword !== pw.confirm) { say("pw", "The new passwords don't match.", true); return; }
    try {
      const r = await post("/api/me/password", { currentPassword: pw.currentPassword, newPassword: pw.newPassword });
      setUser(r.user); setPw({ currentPassword: "", newPassword: "", confirm: "" });
      say("pw", "Password updated. Other devices have been signed out.");
    }
    catch (x) { say("pw", x.message, true); }
  };
  const initials = (user?.name || user?.email || user?.phone || "U").replace(/^\+/, "").slice(0, 2).toUpperCase();

  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Account" title="Profile" />
      <div className="profile-panel glass-panel">
        <div className="profile-avatar">{initials}</div>
        <div><h3>{user?.name || user?.email || user?.phone}</h3><p>{user?.email || "No email"} · member since {fmtDate(user?.createdAt)}{user?.isAdmin ? " · Admin" : ""}</p></div>
      </div>
      <div className="settings-cards">
        <form className="glass-panel settings-card" onSubmit={saveName}>
          <h3>Display name</h3>
          <input className="form-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
          <Button type="submit" small>Save</Button><FormMsg m={msg.name} />
        </form>
        <form className="glass-panel settings-card" onSubmit={savePw}>
          <h3>{user?.hasPassword ? "Change password" : "Set a password"}</h3>
          {!user?.hasPassword ? <p className="muted small">You signed in with a code. Add a password to also sign in with email + password.</p> : null}
          {user?.hasPassword ? <PasswordField autoComplete="current-password" placeholder="Current password" aria-label="Current password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /> : null}
          <PasswordField autoComplete="new-password" minLength={8} placeholder="New password (8+ characters)" aria-label="New password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
          <PasswordField autoComplete="new-password" minLength={8} placeholder="Confirm new password" aria-label="Confirm new password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
          <Button type="submit" small disabled={pw.newPassword.length < 8 || !pw.confirm}>Update password</Button><FormMsg m={msg.pw} />
        </form>
      </div>
    </div>
  );
}
