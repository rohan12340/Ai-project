import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowUpRight, Bot, ChevronLeft, ChevronRight, Droplets, FileText, FolderKanban,
  ListChecks, Mail, Rocket, Send, Sparkles, Volume2, VolumeX, Workflow,
} from "lucide-react";
import View3D from "../../components/View3D";
import { enc, get, patch, post } from "../../api";
import { useApi } from "./ui";
import { useWorkspace } from "../../workspace";
import { useRole } from "../../orgs";
import { isSoundEnabled, playWaterDrop, playWaterSwipe, setSoundEnabled } from "../../lib/waterSound";
import "../../workflow3d.css";

const STEPS = [
  {
    id: "projects",
    label: "Projects & Tasks",
    sub: "1. Workspace",
    href: "/dashboard/projects",
    icon: FolderKanban,
    tone: "teal",
    desc: "Organize goals, Kanban tasks, due dates, and team automation rules inside isolated workspaces.",
  },
  {
    id: "workflows",
    label: "Workflows",
    sub: "2. Automate",
    href: "/dashboard/projects",
    icon: Workflow,
    tone: "teal",
    desc: "Build n8n-style visual automations in each project's Workflows tab: connect triggers, conditions, and actions on a drag-and-drop canvas.",
  },
  {
    id: "planner",
    label: "Project Planner",
    sub: "3. AI Agent",
    href: "/dashboard/agents",
    icon: ListChecks,
    tone: "amber",
    desc: "Autonomous Bedrock agent that breaks any goal into 5–10 prioritized tasks and executes tool loops.",
  },
  {
    id: "reports",
    label: "Project Report",
    sub: "4. Save report",
    href: "/dashboard/reports",
    icon: FileText,
    tone: "blue",
    desc: "Saves structured Markdown plans, milestones, and risk analyses — ready to view or email.",
  },
  {
    id: "copilot",
    label: "AI Copilot",
    sub: "5. Bedrock AI",
    href: "/dashboard/copilot",
    icon: Sparkles,
    tone: "violet",
    desc: "Ask natural-language questions across your live projects, tasks, and agent run history.",
  },
  {
    id: "email",
    label: "Draft & Send Email",
    sub: "6. Particular email",
    href: "/dashboard/copilot?mode=email",
    icon: Mail,
    tone: "pink",
    desc: "Drafts and delivers full project reports directly to any recipient address via connected Gmail.",
  },
];

function StaticWorkflowFallback({ selectedId, onSelect }) {
  const pts = [
    { id: "projects", x: 52, y: 80, c: "#67e8d2", label: "Projects" },
    { id: "workflows", x: 98, y: 30, c: "#34d399", label: "Workflows" },
    { id: "planner", x: 145, y: 150, c: "#ff9900", label: "Planner" },
    { id: "reports", x: 240, y: 75, c: "#7c9cff", label: "Report" },
    { id: "copilot", x: 335, y: 150, c: "#a78bfa", label: "Copilot" },
    { id: "email", x: 428, y: 80, c: "#f47ab6", label: "Email" },
  ];
  return (
    <svg viewBox="0 0 480 220" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {pts.slice(0, -1).map((p, i) => (
        <line key={p.id} x1={p.x} y1={p.y} x2={pts[i + 1].x} y2={pts[i + 1].y} stroke="rgba(103,232,210,.35)" strokeWidth="2" />
      ))}
      <line x1={52} y1={80} x2={240} y2={75} stroke="rgba(103,232,210,.18)" strokeDasharray="4 4" />
      <line x1={145} y1={150} x2={428} y2={80} stroke="rgba(244,122,182,.22)" strokeDasharray="4 4" />
      {pts.map((p) => (
        <g key={p.id} onClick={() => onSelect(p.id)} style={{ cursor: "pointer" }}>
          <circle cx={p.x} cy={p.y} r={selectedId === p.id ? 22 : 17} fill="rgba(10,28,42,.92)" stroke={p.c} strokeWidth={selectedId === p.id ? 2.5 : 1.5} />
          <text x={p.x} y={p.y + 32} textAnchor="middle" fill="#a3aec4" fontSize="10">{p.label}</text>
        </g>
      ))}
    </svg>
  );
}

/**
 * Connected 3D Feature Workflow Studio: links Projects, Project Planner, Reports, Copilot & Draft Email.
 * Includes swipeable 3D feature cards, realistic water-ripple sound effects, and one-click report+email launcher.
 */
export default function Workflow3DPanel({ activeFeature = "projects", defaultProjectId = "" }) {
  const navigate = useNavigate();
  const { meta } = useWorkspace();
  const { canWrite } = useRole();
  const projectsQ = useApi(() => get("/api/projects"), []);
  const agentsQ = useApi(() => get("/api/agents"), []);
  const [selectedId, setSelectedId] = useState(activeFeature);
  const [soundOn, setSoundOn] = useState(isSoundEnabled);
  const [rippleKey, setRippleKey] = useState(0);
  const [swipeDir, setSwipeDir] = useState("next");
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [emailTo, setEmailTo] = useState("");
  const [goalNote, setGoalNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const labelRef = useRef(null);
  const swipeStart = useRef(null);

  const selectStep = (id, dir = "next", useSwipeSfx = false) => {
    setSwipeDir(dir);
    setSelectedId(id);
    setRippleKey((k) => k + 1);
    if (useSwipeSfx) playWaterSwipe();
    else playWaterDrop(1 + STEPS.findIndex((s) => s.id === id) * 0.08);
  };

  const stepIdx = Math.max(0, STEPS.findIndex((s) => s.id === selectedId));
  const stepByDelta = (delta) => {
    const next = (stepIdx + delta + STEPS.length) % STEPS.length;
    selectStep(STEPS[next].id, delta > 0 ? "next" : "prev", true);
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playWaterDrop(1.15);
  };

  const projects = (projectsQ.data?.projects || []).filter((p) => p.status !== "archived");
  const agents = agentsQ.data?.agents || [];
  const chosenProjectId = projectId || defaultProjectId || projects[0]?.id || "";
  const chosenProject = projects.find((p) => p.id === chosenProjectId) || null;
  const sceneProps = useMemo(
    () => ({ selectedId, onSelect: (id) => selectStep(id, "next", false), labelRef }),
    [selectedId],
  );

  const buildPrompt = () => {
    const projText = chosenProject ? `project "${chosenProject.name}"` : "a new project";
    const extra = goalNote.trim() ? ` Focus on: ${goalNote.trim()}.` : "";
    const to = emailTo.trim();
    return to
      ? `Create a comprehensive project report for ${projText} and send the report by email to ${to}.${extra}`
      : `Create a comprehensive project plan and report for ${projText}.${extra}`;
  };

  const runConnectedWorkflow = async (e) => {
    e.preventDefault();
    if (!canWrite || busy) return;
    const to = emailTo.trim();
    if (!to || !to.includes("@")) {
      setError("Enter a particular recipient email address (e.g. name@example.com).");
      return;
    }
    playWaterDrop(1.25);
    setBusy(true);
    setError("");
    try {
      let targetProjectId = chosenProjectId;
      if (!targetProjectId) {
        const created = await post("/api/projects", {
          name: goalNote.trim().slice(0, 60) || "Workflow Report Project",
          description: goalNote.trim() || "Created from 3D Connected Workflow",
          color: "cyan",
        });
        targetProjectId = created.project.id;
      }

      let agent = agents.find((a) => a.action === "autonomous" && (!targetProjectId || a.projectId === targetProjectId))
        || agents.find((a) => a.action === "autonomous");

      if (!agent) {
        const plannerTpl = (meta?.agentTemplates || []).find((t) => t.key === "planner");
        const allTools = [...new Set([...(plannerTpl?.allowedTools || []), "create_report", "send_email", "finish"])];
        const res = await post("/api/agents", {
          projectId: targetProjectId,
          name: plannerTpl?.name || "Project Planner",
          action: "autonomous",
          template: plannerTpl?.key || "planner",
          allowedTools: allTools,
        });
        agent = res.agent;
      } else if (!(agent.allowedTools || []).includes("send_email") || !(agent.allowedTools || []).includes("create_report")) {
        const nextTools = [...new Set([...(agent.allowedTools || []), "create_report", "send_email", "finish"])];
        await patch(`/api/agents/${enc(agent.id)}`, { allowedTools: nextTools });
      }

      const runRes = await post(`/api/agents/${enc(agent.id)}/run`, {
        goal: buildPrompt(),
        projectId: targetProjectId,
      });
      navigate(`/dashboard/agents/${agent.id}?run=${enc(runRes.run.id)}`);
    } catch (err) {
      setError(err.message || "Could not start workflow.");
      setBusy(false);
    }
  };

  const openInDraftEmail = () => {
    playWaterSwipe();
    const params = new URLSearchParams({
      mode: "email",
      to: emailTo.trim(),
      prompt: buildPrompt(),
    });
    navigate(`/dashboard/copilot?${params.toString()}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const activeStep = STEPS[stepIdx];
  const ActiveIcon = activeStep.icon;

  return (
    <section className="wf3d-panel glass-panel" aria-labelledby="wf3d-title">
      <div className="wf3d-head">
        <div>
          <span className="eyebrow"><Droplets size={11} /> 3D Connected Workflow</span>
          <h3 id="wf3d-title">Projects → Workflows → Project Planner → Report → Copilot → Particular Email</h3>
          <p className="wf3d-sub">Swipe cards or click any 3D node to jump between features, or launch the full report &amp; email workflow below.</p>
        </div>
        <div className="wf3d-head-actions">
          <button type="button" className="btn btn-secondary small wf3d-sound-btn" onClick={toggleSound}
            aria-pressed={soundOn} title={soundOn ? "Mute water sound effects" : "Enable water sound effects"}>
            {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span>{soundOn ? "Water SFX" : "Muted"}</span>
          </button>
          <Link className="btn btn-secondary small" to={activeStep.href}
            onClick={() => { playWaterDrop(1.1); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
            Open {activeStep.label} <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>

      <div className="wf3d-chain" role="tablist" aria-label="Connected workflow features">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const active = selectedId === s.id;
          return (
            <button key={s.id} type="button" role="tab" aria-selected={active}
              className={`wf3d-step tone-${s.tone}${active ? " is-active" : ""}`}
              onClick={() => selectStep(s.id, i >= stepIdx ? "next" : "prev", false)}>
              <span className="wf3d-step-icon"><Icon size={15} /></span>
              <span><b>{s.label}</b><small>{s.sub}</small></span>
            </button>
          );
        })}
      </div>

      {/* Swipeable 3D Feature Card Deck */}
      <div
        className={`wf3d-swipe-deck tone-${activeStep.tone}`}
        onPointerDown={(e) => { swipeStart.current = e.clientX; }}
        onPointerUp={(e) => {
          if (swipeStart.current == null) return;
          const dx = e.clientX - swipeStart.current;
          swipeStart.current = null;
          if (Math.abs(dx) > 40) stepByDelta(dx < 0 ? 1 : -1);
        }}
        onPointerCancel={() => { swipeStart.current = null; }}
      >
        <button type="button" className="wf3d-swipe-nav" onClick={() => stepByDelta(-1)} aria-label="Previous feature">
          <ChevronLeft size={16} />
        </button>

        <div key={`${activeStep.id}-${rippleKey}`} className={`wf3d-swipe-card dir-${swipeDir}`}>
          <span className="wf3d-ripple-ring" aria-hidden="true" />
          <div className={`wf3d-swipe-icon tone-${activeStep.tone}`}><ActiveIcon size={20} /></div>
          <div className="wf3d-swipe-copy">
            <span className="eyebrow">{activeStep.sub} · Swipe left or right</span>
            <h4>{activeStep.label}</h4>
            <p>{activeStep.desc}</p>
          </div>
          <div className="wf3d-swipe-dots" aria-label="Feature slides">
            {STEPS.map((s, i) => (
              <button key={s.id} type="button" className={`wf3d-dot${s.id === activeStep.id ? " is-active" : ""}`}
                aria-label={s.label} onClick={() => selectStep(s.id, i >= stepIdx ? "next" : "prev", true)} />
            ))}
          </div>
        </div>

        <button type="button" className="wf3d-swipe-nav" onClick={() => stepByDelta(1)} aria-label="Next feature">
          <ChevronRight size={16} />
        </button>
      </div>

      <div className="wf3d-grid">
        <div className="wf3d-stage">
          <View3D kind="workflow" sceneProps={sceneProps}
            fallback={<StaticWorkflowFallback selectedId={selectedId} onSelect={(id) => selectStep(id, "next", false)} />} />
          <div className="orbit-label" ref={labelRef} aria-hidden="true" />
          <span className="wf3d-stage-hint">3D Interactive · Drag to orbit · Click any feature node</span>
        </div>

        <form className="wf3d-launcher" onSubmit={runConnectedWorkflow}>
          <div className="wf3d-launcher-head">
            <h4><Bot size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />Create Project Report &amp; Send Email</h4>
            <Link className="wf3d-link-pill" to="/dashboard/integrations" onClick={() => playWaterDrop(1.1)}>
              Gmail setup <ArrowUpRight size={11} />
            </Link>
          </div>

          <label className="wf3d-field">
            <span>Project</span>
            <select value={chosenProjectId} onChange={(e) => { playWaterDrop(0.95); setProjectId(e.target.value); }}>
              {projects.length ? projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              )) : <option value="">Auto-create new project from goal</option>}
            </select>
          </label>

          <label className="wf3d-field">
            <span>Particular recipient email</span>
            <input type="email" value={emailTo} onChange={(e) => setEmailTo(e.target.value)}
              placeholder="e.g. mugalerohan45@gmail.com" />
          </label>

          <label className="wf3d-field">
            <span>Goal / report focus <small className="muted">(optional)</small></span>
            <textarea rows={2} value={goalNote} onChange={(e) => setGoalNote(e.target.value)}
              placeholder="e.g. Summarize milestones, risks, and next week's priorities" />
          </label>

          {error ? <small className="form-error" role="alert">{error}</small> : null}

          <div className="wf3d-actions">
            {canWrite ? (
              <button type="submit" className="btn btn-primary small" disabled={busy}>
                <Rocket size={13} /> {busy ? "Starting workflow…" : "Run Planner & Send Email"}
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary small" onClick={openInDraftEmail}>
              <Send size={13} /> Open in Draft Email
            </button>
          </div>

          <div className="wf3d-links">
            <Link className="wf3d-link-pill" to="/dashboard/projects" onClick={() => playWaterDrop()}>Projects</Link>
            <Link className="wf3d-link-pill" to="/dashboard/agents" onClick={() => playWaterDrop()}>Project Planner</Link>
            <Link className="wf3d-link-pill" to="/dashboard/reports" onClick={() => playWaterDrop()}>Reports</Link>
            <Link className="wf3d-link-pill" to="/dashboard/copilot" onClick={() => { playWaterDrop(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Copilot</Link>
            <Link className="wf3d-link-pill" to="/dashboard/copilot?mode=email" onClick={() => { playWaterDrop(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Draft Email</Link>
          </div>
        </form>
      </div>
    </section>
  );
}
