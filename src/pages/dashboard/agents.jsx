import { lazy, Suspense, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowUpRight, Bot, Check, Clock3, DollarSign, ListChecks, Pause, Play, Plus, Rocket, Search, Settings, Trash2, Zap } from "lucide-react";
import { get, post, patch, del, enc } from "../../api";
import { useWorkspace } from "../../workspace";
import { useRole } from "../../orgs";
import { useGmail } from "../../email";
import {
  Button, SectionHead, Modal, Loading, ErrorNote, EmptyState, Pill, Stat, Markdown, DataTable, useApi,
  RUN_LABEL, runTone, timeAgo, fmtUsd, fmtNum,
} from "./ui";

const AgentRunTimeline = lazy(() => import("./AgentRunTimeline"));
const Workflow3DPanel = lazy(() => import("./Workflow3DPanel"));
const COLORS = { summarize: "cyan", draft: "violet", steps: "amber", autonomous: "blue" };
const ACTION_NAME = { summarize: "Summarize", draft: "Draft", steps: "Break into steps", autonomous: "Autonomous" };
const ACTION_HELP = {
  summarize: "Reads a task and writes a short summary: goal, details, risks, next action.",
  draft: "Writes a first draft of what the task asks for (doc, message, plan, config, code).",
  steps: "Breaks a task into 3–8 steps and adds them as subtasks.",
  autonomous: "Works toward a goal you give it: plans, then calls workspace tools (projects, tasks, reports) step by step. Can send email when explicitly requested. Uses GPT OSS 120B.",
};

function ToolPicker({ tools, value, onChange }) {
  const toggle = (name) => onChange(value.includes(name) ? value.filter((n) => n !== name) : [...value, name]);
  return (
    <fieldset className="tool-picker">
      <legend>Tools it may use</legend>
      {tools.map((t) => (
        <label key={t.name} className="tool-option" title={t.description}>
          <input type="checkbox" checked={t.name === "finish" || value.includes(t.name)} disabled={t.name === "finish"} onChange={() => toggle(t.name)} />
          <code>{t.name}</code>{t.write ? <small className="tool-write">writes</small> : null}
        </label>
      ))}
    </fieldset>
  );
}
export function AgentForm({ projects, agent, defaultProjectId, template: presetTemplate, close, onSaved }) {
  const { meta } = useWorkspace();
  const editing = Boolean(agent);
  const allTools = (meta?.agentTools || []).map((t) => t.name);
  const preset = (meta?.agentTemplates || []).find((t) => t.key === presetTemplate);
  const [form, setForm] = useState({
    projectId: agent?.projectId || defaultProjectId || projects[0]?.id || "",
    name: agent?.name || preset?.name || "", action: agent?.action || (preset ? "autonomous" : "summarize"), model: agent?.model || "", instructions: agent?.instructions || "",
    template: preset?.key || "", allowedTools: agent?.allowedTools || preset?.allowedTools || allTools,
  });
  const autonomous = form.action === "autonomous";
  const pickTemplate = (key) => {
    const t = (meta?.agentTemplates || []).find((x) => x.key === key);
    setForm({ ...form, template: key, allowedTools: t ? t.allowedTools : allTools, name: form.name || t?.name || "" });
  };
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const defaultModel = meta?.actions.find((a) => a.key === form.action)?.defaultModel;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { setError("Give the agent a name."); return; }
    setBusy(true); setError("");
    const body = { name: form.name, action: form.action, model: form.model || defaultModel, instructions: form.instructions };
    if (autonomous) { delete body.model; body.allowedTools = form.allowedTools; if (!editing && form.template) body.template = form.template; }
    try {
      const res = editing ? await patch(`/api/agents/${enc(agent.id)}`, body) : await post("/api/agents", { ...body, projectId: form.projectId });
      onSaved(res.agent);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  if (!projects.length && !editing) {
    return (
      <Modal title="Create an agent" close={close}>
        <p className="modal-copy">Agents belong to a project and work on its tasks. Create a project first.</p>
        <Link className="btn btn-primary" to="/dashboard/projects">Go to projects</Link>
      </Modal>
    );
  }
  return (
    <Modal eyebrow="AI agent" title={editing ? `Configure ${agent.name}` : "Create an agent"} close={close}>
      <form className="modal-form" onSubmit={submit}>
        {!editing && !defaultProjectId ? (
          <label>Project<select className="form-input" value={form.projectId} onChange={set("projectId")}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        ) : null}
        <label>Name<input autoFocus className="form-input" value={form.name} onChange={set("name")} maxLength={60} placeholder="e.g. Brief writer" /></label>
        <label>What it does
          <select className="form-input" value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value, model: "" })}>
            {(meta?.actions || []).map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select>
          <small className="muted">{ACTION_HELP[form.action]}</small>
        </label>
        {autonomous ? (
          <>
            {!editing ? (
              <label>Template
                <select className="form-input" value={form.template} onChange={(e) => pickTemplate(e.target.value)}>
                  <option value="">Custom instructions</option>
                  {(meta?.agentTemplates || []).map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
                </select>
                {form.template ? <small className="muted">{(meta?.agentTemplates || []).find((t) => t.key === form.template)?.description}</small> : null}
              </label>
            ) : null}
            <ToolPicker tools={meta?.agentTools || []} value={form.allowedTools} onChange={(allowedTools) => setForm({ ...form, allowedTools })} />
          </>
        ) : (
          <label>Model
            <select className="form-input" value={form.model || defaultModel || ""} onChange={set("model")}>
              {(meta?.models || []).map((m) => <option key={m.key} value={m.key}>{m.label}{m.key === defaultModel ? " (recommended)" : ""} — {m.best}</option>)}
            </select>
          </label>
        )}
        <label>{autonomous ? "Instructions" : "Extra instructions"} <small className="muted">(optional)</small>
          <textarea className="form-input" rows={autonomous ? 5 : 3} value={form.instructions} onChange={set("instructions")} maxLength={2000}
            placeholder={autonomous ? (form.template ? "Leave empty to use the template's instructions, or write your own." : "How should it work toward a goal? e.g. Plan in small tasks, always write a report.") : "e.g. Write for a technical audience. Use Terraform for infra examples."} />
        </label>
        {error ? <small className="form-error">{error}</small> : null}
        <Button type="submit" disabled={busy}>{editing ? <><Check size={14} /> Save</> : <><Plus size={14} /> Create agent</>}</Button>
      </form>
    </Modal>
  );
}

export function AgentCard({ agent, projectName, onToggle }) {
  return (
    <article className="agent-card glass-panel">
      <div className="agent-top">
        <div className={`agent-orb ${COLORS[agent.action] || "cyan"}`}><Bot size={20} /></div>
        <span className={`status ${agent.enabled ? "" : "offline"}`}><i />{agent.enabled ? "Active" : "Paused"}</span>
      </div>
      <h3>{agent.name}</h3>
      <p>{ACTION_NAME[agent.action] || agent.action} · {agent.modelLabel}{projectName ? ` · ${projectName}` : ""}</p>
      <div className="agent-metrics">
        <div><span>Runs</span><strong>{fmtNum(agent.runs)}</strong></div>
        <div>
          <span>Success rate</span><strong>{agent.successRate == null ? "—" : `${agent.successRate}%`}</strong>
          <div className="rate-bar"><span style={{ width: `${agent.successRate || 0}%` }} /></div>
        </div>
      </div>
      <div className="agent-controls">
        {onToggle ? <button type="button" onClick={() => onToggle(agent)}>{agent.enabled ? <><Pause size={11} /> Pause</> : <><Play size={11} /> Resume</>}</button> : null}
      </div>
      <div className="agent-foot">
        <span><Clock3 size={11} /> {agent.lastRunAt ? `Last run ${timeAgo(agent.lastRunAt)}` : "Not run yet"}</span>
        <Link to={`/dashboard/agents/${agent.id}`}>Details <ArrowUpRight size={13} /></Link>
      </div>
    </article>
  );
}

export function AgentsPage() {
  const { canWrite } = useRole();
  const navigate = useNavigate();
  const projectsQ = useApi(() => get("/api/projects"), []);
  const { data, error, loading, reload, setData } = useApi(() => get("/api/agents"), []);
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState("");
  const { meta } = useWorkspace();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const projects = projectsQ.data?.projects || [];
  const pName = Object.fromEntries(projects.map((p) => [p.id, p.name]));
  const toggle = async (a) => {
    setData((d) => ({ ...d, agents: d.agents.map((x) => (x.id === a.id ? { ...x, enabled: !a.enabled } : x)) }));
    try { await patch(`/api/agents/${enc(a.id)}`, { enabled: !a.enabled }); } finally { reload(true); }
  };
  const visible = (data?.agents || [])
    .filter((a) => `${a.name} ${pName[a.projectId] || ""}`.toLowerCase().includes(query.toLowerCase()))
    .filter((a) => filter === "all" || (filter === "active" ? a.enabled : !a.enabled));

  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Autonomous workforce" title="AI agents" action={canWrite ? <Button onClick={() => setCreating(true)}><Plus size={16} /> Create agent</Button> : null} />
      <p className="page-lede">Each agent belongs to a project and works on its tasks with an Amazon Bedrock model. Run them from a task, or automate them with rules.</p>
      {canWrite && meta?.agentTemplates?.length ? (
        <div className="agent-templates">
          {meta.agentTemplates.map((t) => (
            <article key={t.key} className="agent-template glass-panel">
              <div className="agent-orb blue"><ListChecks size={18} /></div>
              <div><h3>{t.name}</h3><p>{t.description}</p></div>
              <Button small onClick={() => { setTemplate(t.key); setCreating(true); }}><Rocket size={13} /> Use template</Button>
            </article>
          ))}
        </div>
      ) : null}
      <div className="toolbar">
        <div className="search-box"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search agents" aria-label="Search agents" /></div>
        <select className="select-btn" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter agents">
          <option value="all">All</option><option value="active">Active</option><option value="paused">Paused</option>
        </select>
      </div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : null}
      {data && !data.agents.length ? (
        <EmptyState icon={Bot} title="No agents yet" text="Create an agent in a project, then run it on any task in that project." action={canWrite ? <Button onClick={() => setCreating(true)}><Plus size={15} /> Create agent</Button> : null} />
      ) : null}
      {visible.length ? <div className="agent-grid large">{visible.map((a) => <AgentCard key={a.id} agent={a} projectName={pName[a.projectId]} onToggle={canWrite ? toggle : undefined} />)}</div> : null}
      {data && data.agents.length && !visible.length ? <EmptyState icon={Search} title="No matching agents" text="Try another name or filter." /> : null}
      <Suspense fallback={null}><Workflow3DPanel activeFeature="planner" /></Suspense>
      {creating ? <AgentForm projects={projects} template={template} close={() => { setCreating(false); setTemplate(""); }} onSaved={(a) => { setCreating(false); setTemplate(""); reload(true); if (a?.action === "autonomous") navigate(`/dashboard/agents/${a.id}`); }} /> : null}
    </div>
  );
}

function RunGoalModal({ agent, close, onStarted, onUpdated }) {
  const { meta } = useWorkspace();
  const projectsQ = useApi(() => get("/api/projects"), []);
  const canSendEmail = (agent.allowedTools || []).includes("send_email");
  const { status: gmail } = useGmail();
  const [goal, setGoal] = useState("");
  const [projectId, setProjectId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [enablingEmail, setEnablingEmail] = useState(false);
  const lim = meta?.agentLimits;
  const enableEmail = async () => {
    setEnablingEmail(true); setError("");
    try {
      const nextTools = [...new Set([...(agent.allowedTools || []), "send_email", "finish"])];
      await patch(`/api/agents/${enc(agent.id)}`, { allowedTools: nextTools });
      onUpdated?.();
    } catch (err) { setError(err.message); } finally { setEnablingEmail(false); }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (goal.trim().length < 3) { setError("Describe the goal."); return; }
    setBusy(true); setError("");
    try {
      const { run } = await post(`/api/agents/${enc(agent.id)}/run`, { goal, ...(projectId ? { projectId } : {}) });
      onStarted(run);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal eyebrow={`Run ${agent.name}`} title="What should it do?" close={close}>
      <form className="modal-form" onSubmit={submit}>
        <label>Goal
          <textarea autoFocus className="form-input" rows={4} maxLength={2000} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder={canSendEmail ? "e.g. Plan the launch, create a report, and send an email to alex@example.com with the summary" : "e.g. Plan the launch of our new mobile app by the end of next month"} />
        </label>
        <label>Project <small className="muted">(optional)</small>
          <select className="form-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Let the agent decide / create one</option>
            {(projectsQ.data?.projects || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {canSendEmail ? (
          <small className="muted">
            {gmail?.connected
              ? `Gmail connected (${gmail.email}${gmail.demo ? ", demo" : ""}). Include the recipient's exact email address and ask to send it.`
              : <>To email the report, <a className="text-link" href="/api/gmail/connect">connect Gmail</a> first, then include the recipient's exact email address in your goal.</>}
          </small>
        ) : (
          <small className="muted">
            Email sending (<code>send_email</code>) is turned off for this agent.{" "}
            <button type="button" className="table-action" onClick={enableEmail} disabled={enablingEmail}>
              {enablingEmail ? "Enabling…" : "Enable email tool"}
            </button>
          </small>
        )}
        {meta?.aiDemo ? <small className="ar-demo">Demo run (AI off): a scripted local planner runs instead of the model.</small> : null}
        {lim ? <small className="muted">Limits per run: {lim.maxSteps} steps, {lim.maxToolCalls} tool calls, {fmtUsd(lim.maxCostUsd)}. AI cost counts toward your daily limit.</small> : null}
        {error ? <small className="form-error">{error}</small> : null}
        <Button type="submit" disabled={busy}><Rocket size={14} /> {busy ? "Starting…" : "Start run"}</Button>
      </form>
    </Modal>
  );
}
export function AgentDetailsPage() {
  const { canWrite } = useRole();
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data, error, loading, reload } = useApi(() => get(`/api/agents/${enc(id)}`), [id]);
  const [editing, setEditing] = useState(false);
  const [openRun, setOpenRun] = useState(null);
  const [goalOpen, setGoalOpen] = useState(false);
  const timelineId = params.get("run");
  const openTimeline = (runId) => setParams(runId ? { run: runId } : {}, { replace: true });
  if (loading && !data) return <div className="page-wrap"><Loading /></div>;
  if (error) return <div className="page-wrap"><ErrorNote error={error} retry={reload} /><Link className="text-link" to="/dashboard/agents">Back to agents</Link></div>;
  const { agent, project, runs } = data;
  const autonomous = agent.action === "autonomous";
  const finished = runs.filter((r) => r.status === "succeeded" || r.status === "failed");
  const cost = runs.reduce((a, r) => a + (r.costUsd || 0), 0);
  const avgLatency = finished.length ? Math.round(finished.reduce((a, r) => a + (r.latencyMs || 0), 0) / finished.length) : null;

  const toggle = async () => { await patch(`/api/agents/${enc(id)}`, { enabled: !agent.enabled }); reload(true); };
  const remove = async () => {
    if (!window.confirm(`Delete agent "${agent.name}"? Its automation rules are removed too. Run history is kept.`)) return;
    await del(`/api/agents/${enc(id)}`);
    navigate("/dashboard/agents");
  };

  return (
    <div className="page-wrap">
      <SectionHead eyebrow={project ? <Link to={`/dashboard/projects/${project.id}`}>{project.name}</Link> : "Agent"} title={agent.name}
        action={canWrite ? <>{autonomous && agent.enabled ? <Button onClick={() => setGoalOpen(true)}><Rocket size={15} /> Run</Button> : null}<Button variant="secondary" onClick={toggle}>{agent.enabled ? <><Pause size={15} /> Pause</> : <><Play size={15} /> Resume</>}</Button><Button onClick={() => setEditing(true)}><Settings size={15} /> Configure</Button></> : null} />
      <div className="detail-hero glass-panel">
        <div className={`agent-orb ${COLORS[agent.action] || "cyan"}`}><Bot size={24} /></div>
        <div>
          <h3>{ACTION_NAME[agent.action] || agent.action} · {agent.modelLabel}</h3>
          <span className={`status ${agent.enabled ? "" : "offline"}`}><i /> {agent.enabled ? "Active" : "Paused"}</span>
          {agent.instructions ? <p className="muted small agent-instructions">Instructions: {agent.instructions}</p> : null}
          {autonomous ? <p className="muted small">Tools: {(agent.allowedTools || []).join(", ")}</p> : null}
        </div>
        <strong>{agent.successRate == null ? "—" : `${agent.successRate}%`}<small> success rate</small></strong>
      </div>
      <div className="stats-grid">
        <Stat label="Total runs" value={fmtNum(agent.runs)} icon={Zap} note={`${agent.failures} failed`} />
        <Stat label="Last run" value={agent.lastRunAt ? timeAgo(agent.lastRunAt) : "—"} icon={Clock3} color="violet" />
        <Stat label="Avg. model latency" value={avgLatency == null ? "—" : `${(avgLatency / 1000).toFixed(1)} s`} icon={Bot} color="amber" note="last 50 runs" />
        <Stat label="AI cost" value={fmtUsd(cost)} icon={DollarSign} note="last 50 runs" />
      </div>
      <h3 className="sub-heading">Run history</h3>
      <DataTable headers={["Status", autonomous ? "Goal" : "Task", "Trigger", "Tokens", "Cost", "When", ""]} empty={autonomous ? (canWrite ? "No runs yet. Press Run and give it a goal." : "No runs yet.") : "No runs yet. Open a task in this project and press Run."}
        rows={runs.map((r) => ({ key: r.id, cells: [
          <Pill key="s" tone={runTone(r.status)}>{RUN_LABEL[r.status]}</Pill>,
          r.action === "autonomous" ? <span key="t">{r.taskTitle}</span> : <Link key="t" to={`/dashboard/tasks?task=${r.taskId}`}>{r.taskTitle}</Link>,
          r.trigger === "rule" ? "Automation" : "Manual",
          fmtNum((r.inputTokens || 0) + (r.outputTokens || 0)), fmtUsd(r.costUsd || 0), timeAgo(r.createdAt),
          r.action === "autonomous" ? <button key="v" type="button" className="table-action" onClick={() => openTimeline(r.id)}>Timeline</button>
            : r.output || r.error ? <button key="v" type="button" className="table-action" onClick={() => setOpenRun(r)}>View</button> : "",
        ] }))} />
      <div className="settings-foot">{canWrite ? <button type="button" className="danger-link" onClick={remove}><Trash2 size={14} /> Delete agent</button> : null}</div>
      {editing ? <AgentForm projects={[]} agent={agent} close={() => setEditing(false)} onSaved={() => { setEditing(false); reload(true); }} /> : null}
      {goalOpen ? <RunGoalModal agent={agent} close={() => setGoalOpen(false)} onStarted={(run) => { setGoalOpen(false); openTimeline(run.id); reload(true); }} onUpdated={() => reload(true)} /> : null}
      {timelineId ? (
        <Modal eyebrow={`${agent.name} · run timeline`} title="Agent run" close={() => { openTimeline(null); reload(true); }} wide>
          <Suspense fallback={<Loading label="Loading timeline…" />}><AgentRunTimeline runId={timelineId} canCancel={canWrite} /></Suspense>
        </Modal>
      ) : null}
      {openRun ? (
        <Modal eyebrow={`${RUN_LABEL[openRun.status]} · ${timeAgo(openRun.createdAt)}`} title={openRun.taskTitle} close={() => setOpenRun(null)} wide>
          {openRun.error ? <p className="form-error">{openRun.error}</p> : <Markdown text={openRun.output} />}
          <p className="muted small">{openRun.model} · {fmtNum(openRun.inputTokens)} in / {fmtNum(openRun.outputTokens)} out · {fmtUsd(openRun.costUsd || 0)}{openRun.latencyMs ? ` · ${(openRun.latencyMs / 1000).toFixed(1)} s` : ""}</p>
        </Modal>
      ) : null}
    </div>
  );
}
