import { lazy, Suspense, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Archive, Bot, Calendar, Check, FolderKanban, Mail, Plug, Plus, Search, Send, Trash2, Workflow, Zap } from "lucide-react";
import { get, post, patch, del, enc } from "../../api";
import { useWorkspace } from "../../workspace";
import { useRole } from "../../orgs";
import { Button, SectionHead, Modal, Loading, ErrorNote, EmptyState, Tabs, Pill, DataTable, useApi, timeAgo, fmtDate } from "./ui";
import { TaskBoard } from "./tasks";
import { AgentCard, AgentForm } from "./agents";

const Workflow3DPanel = lazy(() => import("./Workflow3DPanel"));
const WorkflowsTab = lazy(() => import("./WorkflowsTab"));

const COLORS = ["cyan", "violet", "amber", "blue"];
const EVENT_LABEL = { run_succeeded: "Agent finished", run_failed: "Agent failed", task_done: "Task done" };

export function ProjectForm({ project, close, onSaved }) {
  const [form, setForm] = useState({ name: project?.name || "", description: project?.description || "", color: project?.color || "cyan", dueDate: project?.dueDate || "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { setError("Give your project a name."); return; }
    setBusy(true); setError("");
    try {
      const body = { ...form, dueDate: form.dueDate || null };
      const res = project ? await patch(`/api/projects/${enc(project.id)}`, body) : await post("/api/projects", { ...body, dueDate: form.dueDate || undefined });
      onSaved(res.project);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal eyebrow="Project" title={project ? "Edit project" : "Create a project"} close={close}>
      <form className="modal-form" onSubmit={submit}>
        <label>Name<input autoFocus className="form-input" value={form.name} onChange={set("name")} maxLength={80} placeholder="e.g. Website relaunch" /></label>
        <label>Description <small className="muted">(agents read this)</small><textarea className="form-input" rows={3} value={form.description} onChange={set("description")} maxLength={500} placeholder="What is this project about?" /></label>
        <div className="form-row">
          <label>Color<select className="form-input" value={form.color} onChange={set("color")}>{COLORS.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <label>Target date<input type="date" className="form-input" value={form.dueDate} onChange={set("dueDate")} /></label>
        </div>
        {error ? <small className="form-error">{error}</small> : null}
        <Button type="submit" disabled={busy}>{project ? <><Check size={14} /> Save</> : <><Plus size={14} /> Create project</>}</Button>
      </form>
    </Modal>
  );
}

export function ProjectCard({ p }) {
  return (
    <Link className="project-card glass-panel" to={`/dashboard/projects/${p.id}`}>
      <div className={`project-accent ${p.color}`} />
      <div className="project-card-head">
        <span className="project-tag">{p.agentCount} agent{p.agentCount === 1 ? "" : "s"}</span>
        {p.status === "archived" ? <Pill>Archived</Pill> : null}
      </div>
      <h3>{p.name}</h3>
      <p>{p.description || "No description yet."}</p>
      <div className="project-progress">
        <div><span>{p.doneCount}/{p.taskCount} tasks done</span><strong>{p.progress}%</strong></div>
        <div className="progress-bar"><span style={{ width: `${p.progress}%` }} /></div>
      </div>
      <div className="project-foot">
        <span><Calendar size={13} /> {p.dueDate ? `Target ${fmtDate(p.dueDate)}` : `Updated ${timeAgo(p.updatedAt)}`}</span>
      </div>
    </Link>
  );
}

export function ProjectsPage() {
  const { canWrite } = useRole();
  const { data, error, loading, reload } = useApi(() => get("/api/projects"), []);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const navigate = useNavigate();
  const visible = (data?.projects || [])
    .filter((p) => showArchived || p.status !== "archived")
    .filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="page-wrap">
      <SectionHead eyebrow="Workspaces" title="Projects" action={canWrite ? <Button onClick={() => setCreating(true)}><Plus size={16} /> Create project</Button> : null} />
      <p className="page-lede">Each project has its own tasks, AI agents, automation rules and integrations.</p>
      <div className="toolbar">
        <div className="search-box"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects" /></div>
        <label className="check-inline"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
      </div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : null}
      {data && !data.projects.length ? (
        <EmptyState icon={FolderKanban} title="No projects yet" text="Start with one project. Add tasks to it, then give it an agent." action={canWrite ? <Button onClick={() => setCreating(true)}><Plus size={15} /> Create project</Button> : null} />
      ) : null}
      {visible.length ? <div className="project-grid">{visible.map((p) => <ProjectCard key={p.id} p={p} />)}</div> : null}
      <Suspense fallback={null}><Workflow3DPanel activeFeature="projects" /></Suspense>
      {creating ? <ProjectForm close={() => setCreating(false)} onSaved={(p) => navigate(`/dashboard/projects/${p.id}`)} /> : null}
    </div>
  );
}

/* ── project → automations ── */
function RulesTab({ project, agents }) {
  const { canAdmin } = useRole();
  const { meta } = useWorkspace();
  const { data, error, loading, reload } = useApi(() => get(`/api/rules?projectId=${enc(project.id)}`), [project.id]);
  const [form, setForm] = useState({ trigger: "task_created", agentId: "" });
  const [err, setErr] = useState("");
  const agentName = Object.fromEntries(agents.map((a) => [a.id, a.name]));
  const add = async (e) => {
    e.preventDefault(); setErr("");
    const agentId = form.agentId || agents[0]?.id;
    if (!agentId) { setErr("Create an agent in this project first."); return; }
    try { await post("/api/rules", { projectId: project.id, trigger: form.trigger, agentId }); reload(true); } catch (x) { setErr(x.message); }
  };
  return (
    <>
      {canAdmin ? (<form className="inline-form glass-panel" onSubmit={add}>
        <Workflow size={16} />
        <select className="form-input" value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })} aria-label="Trigger">
          {(meta?.triggers || []).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <span className="muted">run</span>
        <select className="form-input" value={form.agentId || agents[0]?.id || ""} onChange={(e) => setForm({ ...form, agentId: e.target.value })} aria-label="Agent" disabled={!agents.length}>
          {agents.length ? agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>) : <option>No agents yet</option>}
        </select>
        <Button type="submit" small disabled={!agents.length}><Plus size={13} /> Add rule</Button>
      </form>) : <p className="muted small">Only admins can change automations in this organization.</p>}
      {err ? <small className="form-error">{err}</small> : null}
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : (
        <DataTable headers={["Rule", "Agent", "Fired", "Last fired", "Enabled", ""]} empty="No automation rules. Rules run an agent automatically when tasks are created or finished."
          rows={(data?.rules || []).map((r) => ({ key: r.id, cells: [
            r.name, agentName[r.agentId] || r.agentName, r.fires || 0, r.lastFiredAt ? timeAgo(r.lastFiredAt) : "never",
            <input key="e" type="checkbox" checked={r.enabled} aria-label="Enabled" disabled={!canAdmin} onChange={async (e) => { await patch(`/api/rules/${enc(r.id)}`, { enabled: e.target.checked }); reload(true); }} />,
            canAdmin ? <button key="d" type="button" className="table-action" onClick={async () => { await del(`/api/rules/${enc(r.id)}`); reload(true); }} aria-label="Delete rule"><Trash2 size={12} /></button> : null,
          ] }))} />
      )}
      <p className="muted small">Subtasks created by agents never trigger rules, so automations can't loop.</p>
    </>
  );
}

/* ── project → integrations ── */
export function IntegrationForm({ projectId, projects, close, onSaved }) {
  const { meta, user } = useWorkspace();
  const [form, setForm] = useState({ projectId: projectId || projects?.[0]?.id || "", type: "slack", url: "", events: ["run_succeeded", "run_failed"] });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toggleEvent = (ev) => setForm((f) => ({ ...f, events: f.events.includes(ev) ? f.events.filter((x) => x !== ev) : [...f.events, ev] }));
  const submit = async (e) => {
    e.preventDefault(); setError(""); setBusy(true);
    try { const res = await post("/api/integrations", { ...form, url: form.type === "email" ? undefined : form.url }); onSaved(res.integration); }
    catch (err) { setError(err.message); setBusy(false); }
  };
  const help = {
    slack: "In Slack: Apps → Incoming Webhooks → Add to a channel, then paste the https://hooks.slack.com/services/… URL.",
    discord: "In Discord: Channel settings → Integrations → Webhooks → New webhook → Copy URL (https://discord.com/api/webhooks/…).",
    email: `Sends to your account email${user?.email ? ` (${user.email})` : ""}.`,
  };
  return (
    <Modal eyebrow="Integration" title="Connect an integration" close={close}>
      <form className="modal-form" onSubmit={submit}>
        {!projectId ? <label>Project<select className="form-input" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label> : null}
        <label>Type<select className="form-input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{(meta?.integrationTypes || []).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
        <small className="muted">{help[form.type]}</small>
        {form.type !== "email" ? <label>Webhook URL<input className="form-input" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…" autoComplete="off" /></label> : null}
        <fieldset className="check-group"><legend>Send when</legend>
          {(meta?.integrationEvents || []).map((ev) => <label key={ev} className="check-inline"><input type="checkbox" checked={form.events.includes(ev)} onChange={() => toggleEvent(ev)} /> {EVENT_LABEL[ev]}</label>)}
        </fieldset>
        {error ? <small className="form-error">{error}</small> : null}
        <Button type="submit" disabled={busy || !form.events.length}><Plug size={14} /> {busy ? "Connecting…" : "Connect"}</Button>
      </form>
    </Modal>
  );
}

export function IntegrationsTable({ items, projectName, reload }) {
  const { canAdmin } = useRole();
  const [msg, setMsg] = useState({});
  const test = async (it) => {
    setMsg((m) => ({ ...m, [it.id]: "Sending…" }));
    try { await post(`/api/integrations/${enc(it.id)}/test`); setMsg((m) => ({ ...m, [it.id]: "Sent ✓" })); }
    catch (e) { setMsg((m) => ({ ...m, [it.id]: e.message })); }
    reload(true);
  };
  return (
    <DataTable headers={["Integration", ...(projectName ? ["Project"] : []), "Target", "Events", "Last delivery", "On", ""]} empty="No integrations. Connect Slack, Discord or email to get agent results where you work."
      rows={items.map((it) => ({ key: it.id, cells: [
        <span key="n" className="integ-name">{it.type === "email" ? <Mail size={14} /> : <Plug size={14} />} {it.label}</span>,
        ...(projectName ? [projectName[it.projectId] || "—"] : []),
        <code key="t">{it.target}</code>,
        it.events.map((e) => EVENT_LABEL[e]).join(", "),
        it.lastDeliveryAt ? <span key="l" className={it.lastStatus === "ok" ? "" : "form-error"}>{it.lastStatus === "ok" ? "OK" : it.lastStatus} · {timeAgo(it.lastDeliveryAt)}</span> : "never",
        <input key="e" type="checkbox" checked={it.enabled} aria-label="Enabled" disabled={!canAdmin} onChange={async (e) => { await patch(`/api/integrations/${enc(it.id)}`, { enabled: e.target.checked }); reload(true); }} />,
        <span key="a" className="cell-actions">{canAdmin ? <>
          <button type="button" className="table-action" onClick={() => test(it)}><Send size={12} /> Test</button>
          <button type="button" className="table-action" onClick={async () => { if (window.confirm("Disconnect this integration?")) { await del(`/api/integrations/${enc(it.id)}`); reload(true); } }} aria-label="Disconnect integration"><Trash2 size={12} /></button>
          </> : null}{msg[it.id] ? <small>{msg[it.id]}</small> : null}
        </span>,
      ] }))} />
  );
}

function IntegrationsTab({ project }) {
  const { canAdmin } = useRole();
  const { data, error, loading, reload } = useApi(() => get(`/api/integrations?projectId=${enc(project.id)}`), [project.id]);
  const [adding, setAdding] = useState(false);
  return (
    <>
      {canAdmin ? <div className="tab-actions"><Button small onClick={() => setAdding(true)}><Plus size={13} /> Connect</Button></div> : null}
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : <IntegrationsTable items={data?.integrations || []} reload={reload} />}
      {adding ? <IntegrationForm projectId={project.id} close={() => setAdding(false)} onSaved={() => { setAdding(false); reload(true); }} /> : null}
    </>
  );
}

function AgentsTab({ project, agentsQ }) {
  const { canWrite } = useRole();
  const [creating, setCreating] = useState(false);
  const toggle = async (a) => { await patch(`/api/agents/${enc(a.id)}`, { enabled: !a.enabled }); agentsQ.reload(true); };
  const agents = agentsQ.data?.agents || [];
  return (
    <>
      {canWrite ? <div className="tab-actions"><Button small onClick={() => setCreating(true)}><Plus size={13} /> New agent</Button></div> : null}
      {agentsQ.loading && !agentsQ.data ? <Loading /> : null}
      {agentsQ.data && !agents.length ? <EmptyState icon={Bot} title="No agents in this project" text="Add an agent to summarize, draft, or break down this project's tasks." action={canWrite ? <Button onClick={() => setCreating(true)}><Plus size={15} /> New agent</Button> : null} /> : null}
      {agents.length ? <div className="agent-grid">{agents.map((a) => <AgentCard key={a.id} agent={a} onToggle={canWrite ? toggle : undefined} />)}</div> : null}
      {creating ? <AgentForm projects={[project]} defaultProjectId={project.id} close={() => setCreating(false)} onSaved={() => { setCreating(false); agentsQ.reload(true); }} /> : null}
    </>
  );
}

function ActivityTab({ project }) {
  const { data, error, loading, reload } = useApi(() => get(`/api/activity?projectId=${enc(project.id)}&limit=100`), [project.id]);
  if (loading && !data) return <Loading />;
  return (
    <>
      <ErrorNote error={error} retry={reload} />
      <div className="activity-card glass-panel"><div className="activity-list">
        {(data?.activity || []).map((a) => (
          <div className="activity-item" key={a.id}><span className="activity-marker" /><div><p>{a.message}</p><small>{timeAgo(a.createdAt)}</small></div></div>
        ))}
        {data && !data.activity.length ? <p className="muted">No activity yet.</p> : null}
      </div></div>
    </>
  );
}

export function ProjectDetailPage() {
  const { canWrite } = useRole();
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "tasks";
  const { data, error, loading, reload } = useApi(() => get(`/api/projects/${enc(id)}`), [id]);
  const agentsQ = useApi(() => get(`/api/agents?projectId=${enc(id)}`), [id]);
  const [editing, setEditing] = useState(false);
  if (loading && !data) return <div className="page-wrap"><Loading /></div>;
  if (error) return <div className="page-wrap"><ErrorNote error={error} retry={reload} /><Link className="text-link" to="/dashboard/projects">Back to projects</Link></div>;
  const project = data.project;
  const setTab = (t) => { const p = new URLSearchParams(params); p.set("tab", t); p.delete("task"); setParams(p, { replace: true }); };
  const archive = async () => { await patch(`/api/projects/${enc(id)}`, { status: project.status === "archived" ? "active" : "archived" }); reload(true); };
  const remove = async () => {
    if (!window.confirm(`Delete "${project.name}" with all its tasks, agents, rules and integrations? This can't be undone.`)) return;
    await del(`/api/projects/${enc(id)}`);
    navigate("/dashboard/projects");
  };
  return (
    <div className="page-wrap">
      <SectionHead eyebrow={<Link to="/dashboard/projects">Projects</Link>} title={project.name}
        action={canWrite ? <><Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button><Button variant="ghost" onClick={archive}><Archive size={15} /> {project.status === "archived" ? "Unarchive" : "Archive"}</Button></> : null} />
      {project.description ? <p className="page-lede">{project.description}</p> : null}
      <div className="project-summary">
        <span><b>{project.progress}%</b> complete</span>
        <span><b>{project.doneCount}/{project.taskCount}</b> tasks done</span>
        <span><b>{project.agentCount}</b> agents</span>
        {project.dueDate ? <span>Target <b>{fmtDate(project.dueDate)}</b></span> : null}
      </div>
      <Tabs label="Project sections" value={tab} onChange={setTab} tabs={[["tasks", "Tasks"], ["agents", "Agents"], ["rules", "Automations"], ["workflows", "Workflows"], ["integrations", "Integrations"], ["activity", "Activity"]]} />
      {tab === "tasks" ? <TaskBoard projectId={project.id} projects={[project]} /> : null}
      {tab === "agents" ? <AgentsTab project={project} agentsQ={agentsQ} /> : null}
      {tab === "rules" ? <RulesTab project={project} agents={agentsQ.data?.agents || []} /> : null}
      {tab === "workflows" ? <Suspense fallback={<Loading />}><WorkflowsTab project={project} /></Suspense> : null}
      {tab === "integrations" ? <IntegrationsTab project={project} /> : null}
      {tab === "activity" ? <ActivityTab project={project} /> : null}
      <div className="settings-foot">{canWrite ? <button type="button" className="danger-link" onClick={remove}><Trash2 size={14} /> Delete project</button> : null}<span className="foot-note"><Zap size={12} /> Created {timeAgo(project.createdAt)}</span></div>
      {editing ? <ProjectForm project={project} close={() => setEditing(false)} onSaved={() => { setEditing(false); reload(true); }} /> : null}
    </div>
  );
}
