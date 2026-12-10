import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Bot, Calendar, Check, ListTodo, Play, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { get, post, patch, del, enc, waitForRun } from "../../api";
import { useWorkspace } from "../../workspace";
import { useRole } from "../../orgs";
import { useAnnouncer } from "../../components/useAnnouncer";
import {
  Button, Modal, Loading, ErrorNote, EmptyState, Pill, Markdown, useApi,
  STATUS_LABEL, RUN_LABEL, runTone, fmtDate, todayStr, timeAgo, fmtUsd,
} from "./ui";
import { STATUSES } from "./taskStatus";
import { applyStatus, moveAnnouncement, movedTaskNotice, nextStatus } from "./boardDrag";
import { useBoardDrag } from "./useBoardDrag";

const PRIORITIES = ["high", "medium", "low"];

/* ── create task ── */
export function CreateTaskModal({ projects, defaultProjectId, close, onCreated }) {
  const [form, setForm] = useState({ projectId: defaultProjectId || projects[0]?.id || "", title: "", description: "", priority: "medium", dueDate: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setError("Add a task title."); return; }
    setBusy(true); setError("");
    try {
      const res = await post("/api/tasks", { ...form, dueDate: form.dueDate || undefined });
      onCreated(res.task, res.triggeredRuns);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  if (!projects.length) {
    return (
      <Modal title="Create a task" close={close}>
        <p className="modal-copy">Tasks live inside projects. Create a project first.</p>
        <Link className="btn btn-primary" to="/dashboard/projects">Go to projects <ArrowRight size={14} /></Link>
      </Modal>
    );
  }
  return (
    <Modal title="Create a task" close={close}>
      <form className="modal-form" onSubmit={submit}>
        {!defaultProjectId ? (
          <label>Project
            <select className="form-input" value={form.projectId} onChange={set("projectId")}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        ) : null}
        <label>Title<input autoFocus className="form-input" value={form.title} onChange={set("title")} maxLength={160} placeholder="e.g. Write the onboarding email" /></label>
        <label>Details <small className="muted">(agents read this)</small><textarea className="form-input" rows={4} value={form.description} onChange={set("description")} maxLength={4000} placeholder="Goal, context, constraints…" /></label>
        <div className="form-row">
          <label>Priority
            <select className="form-input" value={form.priority} onChange={set("priority")}>{PRIORITIES.map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}</select>
          </label>
          <label>Due date<input type="date" className="form-input" value={form.dueDate} onChange={set("dueDate")} /></label>
        </div>
        {error ? <small className="form-error">{error}</small> : null}
        <Button type="submit" disabled={busy}><Plus size={14} /> {busy ? "Adding…" : "Add task"}</Button>
      </form>
    </Modal>
  );
}

/* ── task detail: edit + run agents ── */
export function TaskModal({ taskId, projects, close, onChanged }) {
  const { canWrite } = useRole();
  const { data, error, loading, reload } = useApi(() => get(`/api/tasks/${enc(taskId)}`), [taskId]);
  const task = data?.task;
  const agentsQ = useApi(() => (task ? get(`/api/agents?projectId=${enc(task.projectId)}`) : Promise.resolve({ agents: [] })), [task?.projectId]);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [running, setRunning] = useState(null); // { agentName, status }

  useEffect(() => {
    if (task) setForm({ title: task.title, description: task.description || "", status: task.status, priority: task.priority, dueDate: task.dueDate || "" });
  }, [task]);

  const project = projects.find((p) => p.id === task?.projectId);
  const dirty = form && task && (form.title !== task.title || form.description !== (task.description || "") || form.status !== task.status || form.priority !== task.priority || form.dueDate !== (task.dueDate || ""));

  const save = async () => {
    setSaving(true); setErr(""); setMsg("");
    try {
      const res = await patch(`/api/tasks/${enc(taskId)}`, { ...form, dueDate: form.dueDate || null });
      setMsg(res.triggeredRuns ? `Saved. ${res.triggeredRuns} automation run(s) started.` : "Saved.");
      await reload(true); onChanged();
    } catch (e) { setErr(e.message); }
    finally { setSaving(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete "${task.title}"${data.subtasks.length ? ` and its ${data.subtasks.length} subtasks` : ""}?`)) return;
    try { await del(`/api/tasks/${enc(taskId)}`); onChanged(); close(); } catch (e) { setErr(e.message); }
  };
  const run = async (agent) => {
    setErr(""); setMsg("");
    try {
      const { run: r } = await post(`/api/agents/${enc(agent.id)}/run`, { taskId });
      setRunning({ agentName: agent.name, status: r.status });
      const final = await waitForRun(r.id, { onUpdate: (u) => setRunning({ agentName: agent.name, status: u.status }) });
      setRunning(null);
      if (final.status === "failed") setErr(`${agent.name} failed: ${final.error}`);
      else setMsg(`${agent.name} finished (${fmtUsd(final.costUsd)}).`);
      await reload(true); onChanged();
    } catch (e) { setRunning(null); setErr(e.message); }
  };

  return (
    <Modal eyebrow={project ? project.name : "Task"} title={task ? task.title : "Task"} close={close} wide>
      {loading && !data ? <Loading /> : null}
      <ErrorNote error={error} retry={reload} />
      {task && form ? (
        <div className="task-detail">
          <div className="task-detail-main">
            <label>Title<input className="form-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={160} /></label>
            <label>Details<textarea className="form-input" rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={4000} placeholder="Add context so agents do better work." /></label>
            <div className="form-row three">
              <label>Status<select className="form-input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></label>
              <label>Priority<select className="form-input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
              <label>Due<input type="date" className="form-input" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></label>
            </div>
            {canWrite ? <div className="row-actions">
              <Button onClick={save} disabled={!dirty || saving}><Check size={14} /> {saving ? "Saving…" : "Save changes"}</Button>
              <button type="button" className="danger-link" onClick={remove}><Trash2 size={14} /> Delete task</button>
            </div> : null}

            {task.lastAi ? (
              <section className="ai-output">
                <div className="ai-output-head"><Sparkles size={14} /> <b>{task.lastAi.agentName}</b> · {task.lastAi.action === "steps" ? "Break into steps" : task.lastAi.action === "draft" ? "Draft" : "Summary"} · {timeAgo(task.lastAi.at)}</div>
                <Markdown text={task.lastAi.text} />
              </section>
            ) : null}

            {data.subtasks.length ? (
              <section className="subtask-list">
                <h4>Subtasks ({data.subtasks.filter((s) => s.status === "done").length}/{data.subtasks.length} done)</h4>
                {data.subtasks.map((s) => (
                  <label key={s.id} className="subtask">
                    <input type="checkbox" checked={s.status === "done"} onChange={async (e) => { await patch(`/api/tasks/${enc(s.id)}`, { status: e.target.checked ? "done" : "todo" }); reload(true); onChanged(); }} />
                    <span className={s.status === "done" ? "done" : ""}>{s.title}</span>
                  </label>
                ))}
              </section>
            ) : null}
          </div>

          <aside className="task-detail-side">
            <h4><Bot size={14} /> Run an agent</h4>
            {agentsQ.data?.agents?.length ? agentsQ.data.agents.map((a) => (
              <div className="agent-run-row" key={a.id}>
                <div><b>{a.name}</b><small>{a.action === "steps" ? "Break into steps" : a.action === "draft" ? "Draft" : "Summarize"} · {a.modelLabel}</small></div>
                <button type="button" className="table-action" disabled={Boolean(running) || !a.enabled} onClick={() => run(a)} title={a.enabled ? "Run on this task" : "Agent is paused"}><Play size={12} /> Run</button>
              </div>
            )) : (
              <p className="muted small">No agents in this project yet. <Link to={`/dashboard/projects/${task.projectId}?tab=agents`}>Add one</Link>.</p>
            )}
            {running ? <p className="run-progress"><span className="live-dot" /> {running.agentName}: {RUN_LABEL[running.status] || running.status}…</p> : null}
            {msg ? <small className="form-success">{msg}</small> : null}
            {err ? <small className="form-error">{err}</small> : null}

            <h4>History</h4>
            {data.runs.length ? data.runs.slice(0, 8).map((r) => (
              <div className="run-row" key={r.id}>
                <Pill tone={runTone(r.status)}>{RUN_LABEL[r.status]}</Pill>
                <span>{r.agentName}</span>
                <small>{timeAgo(r.createdAt)}{r.trigger === "rule" ? " · auto" : ""}</small>
              </div>
            )) : <p className="muted small">No runs yet.</p>}
            <p className="muted small">Created {timeAgo(task.createdAt)}{task.createdBy === "agent" ? " by an agent" : ""}.</p>
          </aside>
        </div>
      ) : null}
    </Modal>
  );
}

/* ── kanban board ── */
export function TaskBoard({ projectId, projects }) {
  const { canWrite } = useRole();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState(projectId || "all");
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState("");
  const { data, error, loading, reload, setData } = useApi(() => get(`/api/tasks${projectId ? `?projectId=${enc(projectId)}` : ""}`), [projectId]);
  const openId = params.get("task");
  const pName = useMemo(() => Object.fromEntries(projects.map((p) => [p.id, p.name])), [projects]);
  const today = todayStr();

  const { dataVersion } = useWorkspace() || {};
  const [boardError, setBoardError] = useState("");
  const [liveText, announce] = useAnnouncer();
  const boardRef = useRef(null);
  const seenVersion = useRef(dataVersion);

  // Something was created elsewhere (e.g. the command palette): reload the board.
  useEffect(() => {
    if (seenVersion.current === dataVersion) return;
    seenVersion.current = dataVersion;
    reload(true);
  }, [dataVersion, reload]);

  const tasks = (data?.tasks || [])
    .filter((t) => projectFilter === "all" || t.projectId === projectFilter)
    .filter((t) => `${t.title} ${t.description || ""}`.toLowerCase().includes(query.toLowerCase()));

  /** The one path for every status change: drag-and-drop and the Move buttons. */
  const setStatus = async (t, next) => {
    if (!next || next === t.status) return;
    const previous = t.status;
    setBoardError("");
    setData((d) => ({ ...d, tasks: applyStatus(d.tasks, t.id, next) }));
    announce(moveAnnouncement(t.title, next));
    try {
      const res = await patch(`/api/tasks/${enc(t.id)}`, { status: next });
      const msg = movedTaskNotice(t.title, res.triggeredRuns);
      if (msg) setNotice(msg);
    } catch (e) {
      setData((d) => ({ ...d, tasks: applyStatus(d.tasks, t.id, previous) }));
      setBoardError(e.message);
    }
    reload(true);
  };
  const move = (t, dir) => setStatus(t, nextStatus(t.status, dir));
  const dragProps = useBoardDrag({ boardRef, onDrop: (t, status) => setStatus(t, status) });
  const openTask = (id) => { const p = new URLSearchParams(params); p.set("task", id); setParams(p, { replace: true }); };
  const closeTask = () => { const p = new URLSearchParams(params); p.delete("task"); setParams(p, { replace: true }); };

  return (
    <>
      <div className="toolbar">
        <div className="search-box"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" /></div>
        {!projectId ? (
          <select className="select-btn" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Filter by project">
            <option value="all">All projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : null}
        {canWrite ? <Button onClick={() => setCreating(true)}><Plus size={15} /> New task</Button> : null}
      </div>
      {notice ? <p className="form-success notice-line">{notice}</p> : null}
      {boardError ? <p className="form-error notice-line" role="alert">{boardError}</p> : null}
      <div className="sr-only" aria-live="polite" aria-atomic="true">{liveText}</div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : null}
      {data && !data.tasks.length ? (
        <EmptyState icon={ListTodo} title="No tasks yet" text={projects.length ? "Add a task, then run an agent on it to summarize, draft, or break it into steps." : "Create a project first, then add tasks to it."}
          action={!canWrite ? null : projects.length ? <Button onClick={() => setCreating(true)}><Plus size={15} /> New task</Button> : <Link className="btn btn-primary" to="/dashboard/projects">Create a project</Link>} />
      ) : null}
      {data && data.tasks.length ? (
        <div className="kanban-wrap" ref={boardRef}>
        <div className="kanban">
          {STATUSES.map((s) => {
            const col = tasks.filter((t) => t.status === s);
            return (
              <section className="kanban-column" key={s} aria-label={STATUS_LABEL[s]} data-drop-status={s}>
                <div className="kanban-head"><span>{STATUS_LABEL[s]}</span><b>{col.length}</b></div>
                {col.map((t) => (
                  <article className="task-card glass-panel" key={t.id} {...dragProps(t)}>
                    <button type="button" className="task-open" onClick={() => openTask(t.id)} aria-label={`Open ${t.title}`}>
                      <span className={`priority ${t.priority}`}>{t.priority}</span>
                      <h3>{t.title}</h3>
                      <p>{!projectId ? `${pName[t.projectId] || "Project"} · ` : ""}{t.dueDate ? <span className={t.status !== "done" && t.dueDate < today ? "overdue" : ""}><Calendar size={11} /> {fmtDate(t.dueDate)}</span> : "No due date"}</p>
                      {t.lastAi ? <small className="ai-chip"><Sparkles size={11} /> {t.lastAi.agentName}</small> : null}
                      {t.parentId ? <small className="muted">Subtask</small> : null}
                    </button>
                    <div className="task-meta">
                      <button type="button" className="icon-mini" disabled={s === "todo"} onClick={() => move(t, -1)} aria-label="Move left"><ArrowLeft size={13} /></button>
                      <button type="button" className="icon-mini" disabled={s === "done"} onClick={() => move(t, 1)} aria-label="Move right"><ArrowRight size={13} /></button>
                    </div>
                  </article>
                ))}
                {!col.length ? <p className="kanban-empty">Empty</p> : null}
              </section>
            );
          })}
        </div>
        </div>
      ) : null}
      {creating ? (
        <CreateTaskModal projects={projects} defaultProjectId={projectId} close={() => setCreating(false)}
          onCreated={(task, triggered) => { setCreating(false); setNotice(triggered ? `Task added. ${triggered} automation run(s) started.` : "Task added."); reload(true); }} />
      ) : null}
      {openId ? <TaskModal taskId={openId} projects={projects} close={closeTask} onChanged={() => reload(true)} /> : null}
    </>
  );
}
