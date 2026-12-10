import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity, ArrowUpRight, BarChart3, Bot, Cloud, Cpu, Database, FileText, FolderKanban,
  Globe, Layers, ListTodo, Mail, Plug, RefreshCw, ShieldCheck, Sparkles, Zap,
} from "lucide-react";
import View3D from "../../components/View3D";
import { get } from "../../api";
import { useWorkspace } from "../../workspace";
import { fmtNum, fmtUsd } from "./ui";
import { playWaterDrop, playWaterSwipe } from "../../lib/waterSound";
import cloudCoreImg from "../../assets/cloud-core.jpg";
import "../../amplify3d.css";

const SERVICES = [
  {
    id: "cloudfront",
    name: "CloudFront & S3 Edge",
    tier: "Hosting & CDN",
    resource: "AWS Amplify / CloudFront",
    detail: "Global edge distribution serving the React 19 + Vite 3D bundle with Brotli/Gzip compression and HTTPS.",
    href: "/dashboard/system-health",
    cta: "Inspect edge health",
    icon: Globe,
    tone: "teal",
  },
  {
    id: "api",
    name: "API Lambda (Node 22)",
    tier: "Backend Compute",
    resource: "NexoraStack-ApiFunction",
    detail: "Serverless REST API handling workspace auth, projects, tasks, agent orchestration, and Gmail OAuth.",
    href: "/dashboard/system-health",
    cta: "View API metrics",
    icon: Zap,
    tone: "amplify",
  },
  {
    id: "worker",
    name: "Agent Worker Lambda",
    tier: "Autonomous Runtime",
    resource: "NexoraStack-WorkerFunction",
    detail: "Asynchronous execution engine running multi-step tool loops, project planning, reports, and email delivery.",
    href: "/dashboard/agents",
    cta: "Manage agents",
    icon: Cpu,
    tone: "violet",
  },
  {
    id: "bedrock",
    name: "Amazon Bedrock AI",
    tier: "Foundation Models",
    resource: "Bedrock Runtime (ap-south-1)",
    detail: "Powers Copilot chat, email drafting, and autonomous agent reasoning with per-user daily budget tracking.",
    href: "/dashboard/usage",
    cta: "Check AI usage",
    icon: Layers,
    tone: "teal",
  },
  {
    id: "dynamodb",
    name: "Amazon DynamoDB",
    tier: "NoSQL Persistence",
    resource: "AppTable & UsersTable",
    detail: "Single-digit millisecond storage for workspaces, tasks, agent runs, reports, and encrypted session state.",
    href: "/dashboard/projects",
    cta: "Browse workspace data",
    icon: Database,
    tone: "blue",
  },
  {
    id: "auth",
    name: "Auth & Gmail OAuth",
    tier: "Identity & Secrets",
    resource: "Secrets Manager · nexora/app",
    detail: "httpOnly session cookies, OTP verification, role-based org permissions, and encrypted Gmail OAuth tokens.",
    href: "/dashboard/integrations",
    cta: "Configure integrations",
    icon: ShieldCheck,
    tone: "pink",
  },
];

const PIPELINE = [
  { id: "cloudfront", label: "Frontend Build", sub: "Vite + 3D Chunks" },
  { id: "api", label: "API Gateway", sub: "REST + Auth" },
  { id: "worker", label: "Agent Worker", sub: "Tool Loop" },
  { id: "bedrock", label: "Bedrock & DB", sub: "ap-south-1" },
];

const MODES = [
  { id: "arch", label: "3D Architecture", icon: Layers },
  { id: "metrics", label: "Live AWS Telemetry", icon: Activity },
  { id: "features", label: "3D Feature Launcher", icon: Sparkles },
];

const FEATURE_TILES = [
  { label: "Projects", sub: "Workspaces & goals", to: "/dashboard/projects", icon: FolderKanban },
  { label: "Kanban Tasks", sub: "Drag-and-drop board", to: "/dashboard/tasks", icon: ListTodo },
  { label: "AI Agents", sub: "Project Planner", to: "/dashboard/agents", icon: Bot },
  { label: "AI Copilot", sub: "Workspace Bedrock", to: "/dashboard/copilot", icon: Sparkles },
  { label: "Draft Email", sub: "Gmail AI delivery", to: "/dashboard/copilot?mode=email", icon: Mail },
  { label: "Reports", sub: "Markdown & CSV", to: "/dashboard/reports", icon: FileText },
  { label: "Analytics", sub: "Runs & velocity", to: "/dashboard/analytics", icon: BarChart3 },
  { label: "Integrations", sub: "Slack, Discord, Email", to: "/dashboard/integrations", icon: Plug },
];

function StaticCloudFallback({ selectedId, onSelect }) {
  const coords = {
    cloudfront: [220, 46],
    api: [110, 130],
    worker: [330, 130],
    auth: [220, 130],
    dynamodb: [120, 215],
    bedrock: [320, 215],
  };
  const edges = [
    ["cloudfront", "api"], ["cloudfront", "auth"], ["api", "worker"],
    ["api", "dynamodb"], ["worker", "bedrock"], ["worker", "dynamodb"],
  ];
  return (
    <svg viewBox="0 0 440 260" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {edges.map(([a, b]) => (
        <line key={`${a}-${b}`} x1={coords[a][0]} y1={coords[a][1]} x2={coords[b][0]} y2={coords[b][1]}
          stroke="rgba(103,232,210,.28)" strokeWidth="1.5" strokeDasharray="4 4" />
      ))}
      {SERVICES.map((s) => {
        const [cx, cy] = coords[s.id];
        const active = s.id === selectedId;
        return (
          <g key={s.id} className="orbit-node" onClick={() => onSelect(s.id)} style={{ cursor: "pointer" }}>
            <circle cx={cx} cy={cy} r={active ? 22 : 17} fill="rgba(10,28,42,.92)"
              stroke={s.tone === "amplify" ? "#ff9900" : s.tone === "violet" ? "#a78bfa" : "#67e8d2"} strokeWidth={active ? 2.5 : 1.5} />
            <text x={cx} y={cy + 30} textAnchor="middle" fill="#a3aec4" fontSize="10">{s.name.split(" ")[0]}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** AWS Amplify-inspired post-login 3D Cloud & Backend Architecture Studio wired to live AWS data. */
export default function AmplifyCloudPanel() {
  const { user } = useWorkspace();
  const [selectedId, setSelectedId] = useState("api");
  const [viewMode, setViewMode] = useState("arch");
  const [health, setHealth] = useState(null);
  const [awsData, setAwsData] = useState({ usage: null, insights: null, gmail: null, admin: null });
  const [checking, setChecking] = useState(false);
  const labelRef = useRef(null);

  const probeAws = useCallback(async () => {
    setChecking(true);
    try {
      const [h, u, ins, gm, adm] = await Promise.all([
        get("/api/health").catch(() => null),
        get("/api/usage").catch(() => null),
        get("/api/insights?days=7").catch(() => null),
        get("/api/gmail/status").catch(() => null),
        user?.isAdmin ? get("/api/admin/health").catch(() => null) : Promise.resolve(null),
      ]);
      setHealth(h ? { ok: true, dbMs: h.dbMs ?? null, status: h.status || "operational" } : { ok: false, dbMs: null, status: "degraded" });
      setAwsData({ usage: u, insights: ins, gmail: gm, admin: adm });
    } finally {
      setChecking(false);
    }
  }, [user?.isAdmin]);

  useEffect(() => { probeAws(); }, [probeAws]);

  const selectService = useCallback((id) => {
    setSelectedId(id);
    playWaterDrop(1.05);
  }, []);

  const selected = useMemo(() => SERVICES.find((s) => s.id === selectedId) || SERVICES[0], [selectedId]);
  const sceneProps = useMemo(() => ({ selectedId, onSelect: selectService, labelRef }), [selectedId, selectService]);
  const SelectedIcon = selected.icon;

  const totals = awsData.insights?.totals;
  const cw = awsData.admin?.metrics?.metrics || {};
  const liveMetricFor = (id) => {
    if (id === "dynamodb") return { label: "Live DynamoDB latency", value: health?.dbMs != null ? `${health.dbMs} ms` : "Operational" };
    if (id === "bedrock") return { label: "Today's Bedrock spend", value: awsData.usage ? `${fmtUsd(awsData.usage.todayUsd)} / ${fmtUsd(awsData.usage.dailyLimitUsd)}` : "Active" };
    if (id === "worker") return { label: "7-day agent runs", value: totals ? `${fmtNum(totals.agentRuns)} runs (${totals.runSuccessRate ?? "—"}% ok)` : "Ready" };
    if (id === "api") return { label: cw.apiInvocations ? "24h API invocations" : "API runtime", value: cw.apiInvocations ? `${fmtNum(cw.apiInvocations.value)} (${cw.apiP95 ? `${fmtNum(cw.apiP95.value)} ms p95` : "ok"})` : "Node 22 · Operational" };
    if (id === "auth") return { label: "Gmail OAuth status", value: awsData.gmail?.connected ? `Connected (${awsData.gmail.email})` : "Not connected" };
    return { label: "CloudFront edge", value: `${window.location.host} · HTTPS` };
  };
  const metric = liveMetricFor(selected.id);

  return (
    <section className="amplify-panel glass-panel" aria-labelledby="amplify-cloud-title">
      <div className="amplify-head">
        <div>
          <div className="amplify-badges">
            <span className="amplify-badge"><Cloud size={12} /> AWS Amplify Console UI</span>
            <span className="amplify-env"><i /> {awsData.admin?.region || "ap-south-1"} · Live</span>
            {health ? (
              <span className={`amplify-latency${health.ok ? "" : " degraded"}`}>
                <Activity size={12} /> {health.ok ? `DB ${health.dbMs ?? "—"} ms · Operational` : "Degraded"}
              </span>
            ) : null}
          </div>
          <h3 id="amplify-cloud-title">3D Cloud &amp; Backend Architecture</h3>
          <p className="amplify-sub">Connected to live AWS telemetry · Drag to rotate the 3D topology or switch dashboard modes below</p>
        </div>
        <button type="button" className="btn btn-secondary small amplify-refresh" onClick={() => { playWaterDrop(1.2); probeAws(); }} disabled={checking}>
          <RefreshCw size={13} className={checking ? "spin" : ""} /> {checking ? "Syncing AWS…" : "Refresh AWS data"}
        </button>
      </div>

      <div className="amplify-mode-tabs" role="tablist" aria-label="3D Console views">
        {MODES.map((m) => {
          const Icon = m.icon;
          const active = viewMode === m.id;
          return (
            <button key={m.id} type="button" role="tab" aria-selected={active}
              className={`amplify-mode-tab${active ? " is-active" : ""}`}
              onClick={() => { playWaterSwipe(); setViewMode(m.id); }}>
              <Icon size={13} /> {m.label}
            </button>
          );
        })}
      </div>

      <div className="amplify-body">
      {viewMode === "arch" ? (
        <>
          <div className="amplify-pipeline" role="list" aria-label="Deployment pipeline">
            {PIPELINE.map((step, idx) => (
              <button key={step.id} type="button" role="listitem"
                className={`amplify-stage-chip${selectedId === step.id ? " is-active" : ""}`}
                onClick={() => selectService(step.id)}>
                <span className="stage-idx">0{idx + 1}</span>
                <span><b>{step.label}</b><small>{step.sub}</small></span>
              </button>
            ))}
          </div>

          <div className="amplify-grid">
            <div className="amplify-stage">
              <View3D kind="cloud" sceneProps={sceneProps} fallback={<StaticCloudFallback selectedId={selectedId} onSelect={selectService} />} />
              <div className="orbit-label" ref={labelRef} aria-hidden="true" />
              <span className="amplify-stage-hint">3D Interactive · Drag to orbit · Click node</span>
            </div>

            <div className="amplify-inspector">
              <div className="amplify-node-list" role="tablist" aria-label="Backend services">
                {SERVICES.map((s) => {
                  const Icon = s.icon;
                  const active = s.id === selectedId;
                  return (
                    <button key={s.id} type="button" role="tab" aria-selected={active}
                      className={`amplify-node-btn tone-${s.tone}${active ? " is-selected" : ""}`}
                      onClick={() => selectService(s.id)}>
                      <span className="amplify-node-icon"><Icon size={15} /></span>
                      <span><b>{s.name}</b><small>{s.tier}</small></span>
                    </button>
                  );
                })}
              </div>

              <div className="amplify-detail-card">
                <div className="amplify-detail-head">
                  <img src={cloudCoreImg} alt="" loading="lazy" style={{ width: 42, height: 42, borderRadius: 10, objectFit: "cover", border: "1px solid rgba(103,232,210,.3)" }} />
                  <span className={`amplify-detail-icon tone-${selected.tone}`}><SelectedIcon size={18} /></span>
                  <div>
                    <span className="eyebrow">{selected.tier}</span>
                    <h4>{selected.name}</h4>
                  </div>
                </div>
                <code className="amplify-resource">{selected.resource}</code>
                <div className="amplify-live-metric">
                  <span>{metric.label}</span>
                  <b>{metric.value}</b>
                </div>
                <p>{selected.detail}</p>
                <div className="amplify-detail-foot">
                  <span className="amplify-status-pill"><i /> Live in {awsData.admin?.region || "ap-south-1"}</span>
                  <Link className="btn btn-primary small" to={selected.href} onClick={() => playWaterDrop(1.1)}>
                    {selected.cta} <ArrowUpRight size={13} />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {viewMode === "metrics" ? (
        <div className="amplify-aws-grid">
          <div className="amplify-aws-card">
            <small>Amazon DynamoDB</small>
            <strong>{health?.dbMs != null ? `${health.dbMs} ms` : "—"}</strong>
            <span>{health?.ok ? "Operational · AppTable & UsersTable" : "Checking…"}</span>
          </div>
          <div className="amplify-aws-card">
            <small>Amazon Bedrock (Today)</small>
            <strong>{awsData.usage ? fmtUsd(awsData.usage.todayUsd) : "—"}</strong>
            <span>{awsData.usage ? `of ${fmtUsd(awsData.usage.dailyLimitUsd)} daily limit` : "Loading…"}</span>
          </div>
          <div className="amplify-aws-card">
            <small>7-Day AI Tokens &amp; Cost</small>
            <strong>{totals ? fmtNum(totals.aiTokens) : "—"}</strong>
            <span>{totals ? `${fmtUsd(totals.aiCostUsd)} · ${fmtNum(totals.copilotReplies)} Copilot chats` : "Loading…"}</span>
          </div>
          <div className="amplify-aws-card">
            <small>Agent Worker Lambda (7d)</small>
            <strong>{totals ? `${fmtNum(totals.agentRuns)} runs` : "—"}</strong>
            <span>{totals?.runSuccessRate != null ? `${totals.runSuccessRate}% success rate` : "Autonomous runtime"}</span>
          </div>
          <div className="amplify-aws-card">
            <small>Gmail OAuth Integration</small>
            <strong>{awsData.gmail?.connected ? "Connected" : "Not linked"}</strong>
            <span>{awsData.gmail?.connected ? awsData.gmail.email : "Connect in Integrations"}</span>
          </div>
          <div className="amplify-aws-card">
            <small>{cw.apiInvocations ? "CloudWatch API (24h)" : "CloudFront Edge"}</small>
            <strong>{cw.apiInvocations ? fmtNum(cw.apiInvocations.value) : "HTTP/2"}</strong>
            <span>{cw.apiP95 ? `${fmtNum(cw.apiP95.value)} ms p95 latency` : window.location.host}</span>
          </div>
        </div>
      ) : null}

      {viewMode === "features" ? (
        <div className="amplify-feature-grid">
          {FEATURE_TILES.map((f, i) => {
            const Icon = f.icon;
            return (
              <Link key={f.to} to={f.to} className="amplify-feature-tile" onClick={() => playWaterDrop(0.95 + (i % 4) * 0.08)}>
                <span className="amplify-node-icon"><Icon size={15} /></span>
                <span><b>{f.label}</b><small>{f.sub}</small></span>
              </Link>
            );
          })}
        </div>
      ) : null}
      </div>
    </section>
  );
}
