// Settings panel for the selected workflow node. Fields come from NODE_TYPES schemas.
import { NODE_TYPES } from "../../../api/_workflowGraph.js";
const LABELS = {
  event: "Event", field: "Field", op: "Operator", value: "Value", agentId: "Agent", title: "Title", description: "Description",
  priority: "Priority", dueInDays: "Due in days", status: "Status", markdown: "Report body (Markdown)", format: "Format",
  integrationId: "Integration", message: "Message",
};
const OPTION_LABELS = {
  manual: "Run by hand", task_created: "When a task is created", task_done: "When a task is done",
  not_equals: "not equals", in_progress: "in progress", todo: "to do", md: "Markdown", docx: "Word (.docx)",
};
const TEXTAREA = new Set(["description", "markdown", "message"]);
const TEMPLATED = new Set(["value", "title", "description", "markdown", "message"]);
const Help = () => <span className="wf-help">You can use placeholders such as <code>{"{{task.title}}"}</code> or <code>{"{{trigger.title}}"}</code>.</span>;
export default function WorkflowSettings({ node, errors = [], readOnly, agents = [], integrations = [], onChange }) {
  if (!node) return <p className="wf-muted">Select a node to edit its settings.</p>;
  const def = NODE_TYPES[node.type];
  const props = def?.schema.properties || {};
  const required = new Set(def?.schema.required || []);
  const s = node.settings || {};
  const set = (key, value) => onChange({ [key]: value === "" && !required.has(key) ? undefined : value });
  const field = (key, prop) => {
    const val = s[key] ?? "";
    const label = `${LABELS[key] || key}${required.has(key) ? " *" : ""}`;
    let input;
    if (key === "agentId" || key === "integrationId") {
      const items = key === "agentId" ? agents : integrations;
      input = (
        <select value={val} disabled={readOnly} onChange={(e) => set(key, e.target.value)}>
          <option value="">Choose…</option>
          {items.map((it) => <option key={it.id} value={it.id}>{it.name || it.type || it.id}</option>)}
        </select>
      );
    } else if (prop.enum) {
      input = (
        <select value={val} disabled={readOnly} onChange={(e) => set(key, e.target.value)}>
          {!required.has(key) ? <option value="">No change</option> : null}
          {prop.enum.map((o) => <option key={o} value={o}>{OPTION_LABELS[o] || o.replace("_", " ")}</option>)}
        </select>
      );
    } else if (prop.type === "integer") {
      input = <input type="number" min={prop.minimum} max={prop.maximum} value={val} disabled={readOnly}
        onChange={(e) => set(key, e.target.value === "" ? "" : Math.trunc(Number(e.target.value)))} />;
    } else if (TEXTAREA.has(key)) {
      input = <textarea rows={key === "markdown" ? 6 : 3} maxLength={prop.maxLength} value={val} disabled={readOnly} onChange={(e) => set(key, e.target.value)} />;
    } else {
      input = <input type="text" maxLength={prop.maxLength} value={val} disabled={readOnly} onChange={(e) => set(key, e.target.value)} />;
    }
    return <label key={key}>{label}{input}{TEMPLATED.has(key) ? <Help /> : null}</label>;
  };
  return (
    <>
      <h4>{def?.label || node.type} <span className="wf-muted">({node.id})</span></h4>
      {Object.entries(props).map(([k, p]) => field(k, p))}
      {node.type === "run_agent" && !agents.length ? <span className="wf-muted">This project has no single-action agents yet.</span> : null}
      {node.type === "notify" && !integrations.length ? <span className="wf-muted">This project has no integrations yet.</span> : null}
      {errors.map((e, i) => <span key={i} className="wf-error">{e.message}</span>)}
    </>
  );
}
