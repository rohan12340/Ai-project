// Shared dashboard UI: atoms, charts, data hook, formatters, safe Markdown renderer.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, TrendingDown, TrendingUp } from "lucide-react";
import { registerModal } from "../../components/overlays";
import { STATUS_LABEL as TASK_STATUS_LABEL } from "./taskStatus";

/* ── formatting ── */
export const fmtNum = (n) => (n == null ? "—" : Number(n).toLocaleString("en-US"));
export function fmtUsd(v) {
  if (v == null) return "—";
  if (v === 0) return "$0.00";
  if (v < 0.0001) return "<$0.0001";
  if (v < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}
export function timeAgo(iso) {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
export const fmtDate = (d) => (d ? new Date(`${d.length === 10 ? `${d}T00:00:00` : d}`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
export const todayStr = () => new Date().toISOString().slice(0, 10);
export const STATUS_LABEL = TASK_STATUS_LABEL;
export const RUN_LABEL = { queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed", stopped: "Stopped" };

/* ── data hook ── */
export function useApi(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const alive = useRef(true);
  const seq = useRef(0);
  const load = useCallback(async (quiet = false) => {
    const mine = ++seq.current; // latest call wins: older responses never overwrite newer ones
    if (!quiet) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await loader();
      if (alive.current && mine === seq.current) setState({ data, error: null, loading: false });
      return data;
    } catch (e) {
      if (alive.current && mine === seq.current) setState((s) => ({ ...s, error: e.message, loading: false }));
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; };
  }, [load]);
  const setData = (fn) => setState((s) => ({ ...s, data: typeof fn === "function" ? fn(s.data) : fn }));
  return { ...state, reload: load, setData };
}

/* ── atoms ── */
export function Button({ children, variant = "primary", small = false, onClick, type = "button", disabled, title }) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className={`btn btn-${variant}${small ? " small" : ""}`}>
      {children}
    </button>
  );
}

export function SectionHead({ eyebrow, title, action }) {
  return (
    <div className="section-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      {action ? <div className="section-actions">{action}</div> : null}
    </div>
  );
}

export function Modal({ eyebrow = "NEXORA", title, close, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  useEffect(() => registerModal(), []);
  // Rendered on <body> so transformed page containers can't shrink the fixed backdrop.
  return createPortal(
    <div className="modal-backdrop" onClick={close}>
      <div className={`modal glass-panel${wide ? " modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={close} aria-label="Close">×</button>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Loading({ label = "Loading…" }) {
  return (
    <div className="skeleton-wrap" role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="skeleton-cards" aria-hidden="true">
        {[0, 1, 2].map((i) => <div className="skeleton-card" key={i}><i className="sk sk-line w40" /><i className="sk sk-block" /><i className="sk sk-line w70" /></div>)}
      </div>
      <div className="skeleton-rows" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <div className="skeleton-row" key={i}><i className="sk sk-dot" /><i className="sk sk-line" /><i className="sk sk-line w20" /></div>)}
      </div>
    </div>
  );
}

export function ErrorNote({ error, retry }) {
  if (!error) return null;
  return (
    <div className="state-box error" role="alert">
      <AlertTriangle size={16} /> {error}
      {retry ? <button type="button" className="table-action" onClick={() => retry()}>Retry</button> : null}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="empty-panel glass-panel">
      {Icon ? <div className="empty-icon"><Icon size={22} /></div> : null}
      <h3>{title}</h3>
      {text ? <p>{text}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div className="tab-row" role="tablist" aria-label={label}>
      {tabs.map(([key, text]) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} className={value === key ? "active" : ""} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export function Pill({ tone = "neutral", children }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}
export const runTone = (s) => ({ succeeded: "ok", failed: "bad", running: "warn", queued: "neutral", stopped: "warn" }[s] || "neutral");

/* ── stat card with optional real trend + sparkline ── */
function sparkPath(values) {
  if (!values?.length) return null;
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? 180 / (values.length - 1) : 180;
  return values.map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)} ${(46 - (v / max) * 40).toFixed(1)}`).join(" ");
}
export function Stat({ label, value, change, icon: Icon, color = "cyan", spark, note }) {
  const colors = { cyan: "#67e8d2", violet: "#a78bfa", amber: "#f4bd6b" };
  const d = sparkPath(spark);
  const up = change != null && change >= 0;
  return (
    <article className="stat-card glass-panel">
      <div className={`stat-icon ${color}`}><Icon size={18} /></div>
      <div className="stat-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        {change != null ? (
          <small className={up ? "" : "down"}>{up ? <TrendingUp size={11} /> : <TrendingDown size={11} />} {Math.abs(change)}% <em>vs previous period</em></small>
        ) : note ? <small className="muted">{note}</small> : null}
      </div>
      {d ? (
        <svg className="sparkline" viewBox="0 0 180 50" preserveAspectRatio="none" aria-hidden="true">
          <path d={`${d} L180 50 L0 50Z`} fill={colors[color]} opacity=".1" />
          <path d={d} fill="none" stroke={colors[color]} strokeWidth="2.5" />
        </svg>
      ) : null}
    </article>
  );
}

/* ── bar chart for real series: points [{label, value}] ── */
export function BarChart({ points, format = fmtNum, color = "var(--primary)" }) {
  const max = Math.max(...points.map((p) => p.value), 0);
  const every = Math.ceil(points.length / 10);
  if (!max) return <div className="chart-empty">No data in this period yet.</div>;
  return (
    <div className="bar-chart-wrap" role="img" aria-label="Bar chart">
      {points.map((p, i) => (
        <div key={p.label} className="bar-col" title={`${p.label}: ${format(p.value)}`}>
          <span className="anim-bar" style={{ "--bar-h": `${Math.max(2, Math.round((p.value / max) * 92))}%`, "--bar-color": color, "--bar-delay": `${Math.min(i, 20) * 0.03}s` }} />
          <span>{i % every === 0 ? p.label : ""}</span>
        </div>
      ))}
    </div>
  );
}

/* ── line chart for real series ── */
export function LineChart({ points, format = fmtNum, color = "#67e8d2" }) {
  const max = Math.max(...points.map((p) => p.value), 0);
  if (!max) return <div className="chart-empty">No data in this period yet.</div>;
  const w = 700, h = 230;
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const xy = points.map((p, i) => [i * step, h - 12 - (p.value / max) * (h - 30)]);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const every = Math.ceil(points.length / 6);
  return (
    <div className="line-chart">
      <div className="chart-labels">
        {[1, 0.75, 0.5, 0.25, 0].map((f) => <span key={f}>{format(max * f)}</span>)}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Trend chart">
        <defs>
          <linearGradient id="lcFill" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={color} />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${d} L${w} ${h} L0 ${h}Z`} fill="url(#lcFill)" opacity=".2" />
        <path d={d} fill="none" stroke={color} strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="chart-months">
        {points.filter((_, i) => i % every === 0).map((p) => <span key={p.label}>{p.label}</span>)}
      </div>
    </div>
  );
}

/* ── table ── */
export function DataTable({ headers, rows, empty = "Nothing here yet." }) {
  return (
    <div className="table-wrap glass-panel">
      <table>
        <thead><tr>{headers.map((h, i) => <th key={`${h}-${i}`}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.length
            ? rows.map((row) => <tr key={row.key}>{row.cells.map((c, j) => <td key={j}>{c}</td>)}</tr>)
            : <tr><td className="table-empty" colSpan={headers.length}>{empty}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/* ── safe Markdown subset (headings, lists, code, bold, inline code). No HTML injection. ── */
function inline(text, keyBase) {
  const parts = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    parts.push(tok.startsWith("**") ? <strong key={`${keyBase}-${i++}`}>{tok.slice(2, -2)}</strong> : <code key={`${keyBase}-${i++}`}>{tok.slice(1, -1)}</code>);
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
export function Markdown({ text }) {
  const lines = String(text || "").split("\n");
  const out = [];
  let list = null, code = null;
  const flushList = () => { if (list) { out.push(list.ordered ? <ol key={`l${out.length}`}>{list.items}</ol> : <ul key={`l${out.length}`}>{list.items}</ul>); list = null; } };
  lines.forEach((raw, n) => {
    if (raw.trim().startsWith("```")) {
      if (code) { out.push(<pre key={`c${n}`}><code>{code.join("\n")}</code></pre>); code = null; }
      else { flushList(); code = []; }
      return;
    }
    if (code) { code.push(raw); return; }
    const line = raw.trimEnd();
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (h) { flushList(); out.push(<p key={n} className="md-h">{inline(h[2], n)}</p>); }
    else if (bullet || num) {
      const ordered = Boolean(num);
      if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
      list.items.push(<li key={n}>{inline((bullet || num)[1], n)}</li>);
    } else if (!line.trim()) { flushList(); }
    else { flushList(); out.push(<p key={n}>{inline(line, n)}</p>); }
  });
  if (code) out.push(<pre key="cend"><code>{code.join("\n")}</code></pre>);
  flushList();
  return <div className="md">{out}</div>;
}

/* ── CSV download ── */
export function downloadCsv(filename, headers, rows) {
  const esc = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  const csv = [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}
