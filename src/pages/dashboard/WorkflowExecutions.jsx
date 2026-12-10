// Executions list for the workflow editor, plus the per-Node output view used while viewing a run.
import { Pill, runTone, timeAgo, RUN_LABEL, ErrorNote } from "./ui";
const OUTPUT_MAX = 4000;
const clip = (s) => (s.length > OUTPUT_MAX ? `${s.slice(0, OUTPUT_MAX)}\n…` : s);
const tone = (s) => (s === "skipped" ? "neutral" : runTone(s));
export function ExecutionList({ executions, selectedId, onSelect, error }) {
  return (
    <div className="wf-exec-panel">
      <strong>Executions</strong>
      {error ? <ErrorNote error={error} /> : null}
      {!executions.length ? <p className="wf-exec-empty">No runs yet.</p> : (
        <ul className="wf-exec-list" aria-label="Executions">{executions.map((x) => (
          <li key={x.id}>
            <button type="button" className={`wf-exec-item${x.id === selectedId ? " is-selected" : ""}`}
              aria-pressed={x.id === selectedId} onClick={() => onSelect(x.id)}>
              <Pill tone={tone(x.status)}>{RUN_LABEL[x.status] || x.status}</Pill>
              <span>{x.event || "manual"}</span>
              <span className="wf-exec-time">{timeAgo(x.startedAt || x.createdAt)}</span>
            </button>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
export function NodeResult({ node, result }) {
  if (!node) return <p className="wf-exec-empty">Select a node to see what it did in this run.</p>;
  const status = result?.status || "pending";
  let body = null;
  if (result?.error) body = <pre className="wf-node-error" role="alert">{clip(String(result.error))}</pre>;
  else if (result?.output != null) {
    let text;
    try { text = typeof result.output === "string" ? result.output : JSON.stringify(result.output, null, 2); } catch { text = String(result.output); }
    body = <pre className="wf-node-output">{clip(text)}</pre>;
  } else body = <p className="wf-exec-empty">No output stored.</p>;
  return (
    <div className="wf-node-result" data-node-id={node.id}>
      <strong>{node.id}</strong> <Pill tone={tone(status)}>{RUN_LABEL[status] || status}</Pill>
      {result?.ms ? <span className="wf-exec-time"> {result.ms} ms</span> : null}
      {body}
    </div>
  );
}
