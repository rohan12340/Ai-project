// Live step timeline for an autonomous agent run (lazy-loaded from agents.jsx).
import { useState } from "react";
import { Brain, CheckCircle2, ChevronDown, ChevronRight, CircleStop, TriangleAlert, Wrench } from "lucide-react";
import { Button, Markdown, Pill, Loading, ErrorNote, RUN_LABEL, runTone, fmtUsd } from "./ui";
import { useRunPoll, RUN_ACTIVE } from "./useRunPoll";
import ReportDownloads from "./ReportDownloads";

const REPORT_TOOLS = { create_report: ["docx"], create_document: ["docx"], create_spreadsheet: ["xlsx", "docx"] };
/** Reports saved during the run, read from successful report-tool results. */
function savedReports(steps) {
  return steps.filter((s) => s.type === "tool_result" && s.ok && REPORT_TOOLS[s.tool]).map((s) => {
    try { const r = JSON.parse(s.output).report; return r?.id ? { id: r.id, title: r.title, formats: REPORT_TOOLS[s.tool] } : null; } catch { return null; }
  }).filter(Boolean);
}

function ToolStep({ call, result }) {
  const [open, setOpen] = useState(false);
  const failed = result && result.ok === false;
  return (
    <li className={`ar-step ar-tool${failed ? " ar-failed" : ""}`}>
      <button type="button" className="ar-chip" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <Wrench size={12} /> <code>{call.tool}</code>
        {result ? <span className={`ar-tag ${failed ? "bad" : "ok"}`}>{failed ? "error" : "ok"}</span> : <span className="ar-tag">…</span>}
      </button>
      {open ? (
        <div className="ar-io">
          <span>Input</span><pre>{call.input}</pre>
          {result ? <><span>{failed ? "Error" : "Output"}</span><pre>{result.output}</pre></> : null}
        </div>
      ) : null}
    </li>
  );
}

/** Pairs each tool_call with the tool_result that follows it. */
function group(steps) {
  const out = [];
  for (const s of steps) {
    if (s.type === "tool_result") {
      const call = [...out].reverse().find((x) => x.kind === "tool" && !x.result && x.call.tool === s.tool);
      if (call) { call.result = s; continue; }
    }
    out.push(s.type === "tool_call" ? { kind: "tool", key: s.i, call: s } : { kind: s.type, key: s.i, step: s });
  }
  return out;
}

export default function AgentRunTimeline({ runId, canCancel }) {
  const { run, error, cancel, cancelling } = useRunPoll(runId);
  if (!run) return error ? <ErrorNote error={error} /> : <Loading label="Loading run…" />;
  const steps = run.steps || [];
  const active = RUN_ACTIVE(run.status);
  const finalStep = [...steps].reverse().find((s) => s.type === "final");
  return (
    <div className="ar-wrap">
      <div className="ar-head">
        <Pill tone={runTone(run.status)}>{RUN_LABEL[run.status] || run.status}</Pill>
        {run.demo ? <span className="ar-demo">Demo run (AI off)</span> : null}
        <span className="muted small">{run.modelCalls || 0} steps · {run.toolCalls || 0} tool calls · {fmtUsd(run.costUsd || 0)}</span>
        {active && canCancel ? (
          <Button variant="secondary" small onClick={cancel} disabled={cancelling || run.cancelRequested}>
            <CircleStop size={13} /> {run.cancelRequested ? "Stopping…" : "Cancel"}
          </Button>
        ) : null}
      </div>
      <p className="ar-goal"><b>Goal:</b> {run.goal}</p>
      <ErrorNote error={error} />
      <ol className="ar-steps" aria-live="polite">
        {group(steps).map((g) => {
          if (g.kind === "tool") return <ToolStep key={g.key} call={g.call} result={g.result} />;
          if (g.kind === "thought") return <li key={g.key} className="ar-step ar-thought"><Brain size={13} /><p>{g.step.output}</p></li>;
          if (g.kind === "error") return <li key={g.key} className="ar-step ar-failed"><TriangleAlert size={13} /><p>{g.step.output}</p></li>;
          return null;
        })}
        {active ? <li className="ar-step ar-pending"><span className="ar-dot" /> {run.status === "queued" ? "Waiting for the worker…" : "Working…"}</li> : null}
      </ol>
      {finalStep ? (
        <section className="ai-output ar-final">
          <div className="ai-output-head"><CheckCircle2 size={14} /> Final answer</div>
          <Markdown text={finalStep.output} />
        </section>
      ) : null}
      {savedReports(steps).map((r) => (
        <p key={r.id} className="ar-note"><b>{r.title}</b> <ReportDownloads id={r.id} formats={r.formats} /></p>
      ))}
      {run.status === "stopped" ? <p className="ar-note">Stopped: {run.stopReason}</p> : null}
      {run.status === "failed" ? <p className="form-error">{run.error}</p> : null}
    </div>
  );
}
