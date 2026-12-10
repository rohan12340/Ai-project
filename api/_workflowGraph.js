// Workflow graph rules shared by the API and the browser.
// Pure module: no server-only imports.
import { validateInput } from "./_schema.js";

const str = (max) => ({ type: "string", maxLength: max });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const OUT = ["out"];

export const NODE_TYPES = {
  trigger: { label: "Trigger", outputs: OUT, schema: obj({ event: { type: "string", enum: ["manual", "task_created", "task_done"] } }, ["event"]) },
  condition: {
    label: "Condition",
    outputs: ["true", "false"],
    schema: obj({
      field: { type: "string", enum: ["status", "priority", "title", "dueDate"] },
      op: { type: "string", enum: ["equals", "not_equals", "contains"] },
      value: str(200),
    }, ["field", "op"]),
  },
  run_agent: { label: "Run agent", outputs: OUT, schema: obj({ agentId: { type: "string", minLength: 1, maxLength: 100 } }, ["agentId"]) },
  create_task: {
    label: "Create task",
    outputs: OUT,
    schema: obj({
      title: { type: "string", minLength: 1, maxLength: 200 },
      description: str(2000),
      priority: { type: "string", enum: ["low", "medium", "high"] },
      dueInDays: { type: "integer", minimum: 0, maximum: 365 },
    }, ["title"]),
  },
  update_task: {
    label: "Update task",
    outputs: OUT,
    schema: obj({
      status: { type: "string", enum: ["todo", "in_progress", "done"] },
      priority: { type: "string", enum: ["low", "medium", "high"] },
    }),
  },
  create_report: {
    label: "Create report",
    outputs: OUT,
    schema: obj({
      title: { type: "string", minLength: 1, maxLength: 200 },
      markdown: str(20000),
      format: { type: "string", enum: ["md", "docx"] },
    }, ["title"]),
  },
  notify: {
    label: "Notify",
    outputs: OUT,
    schema: obj({ integrationId: { type: "string", minLength: 1, maxLength: 100 }, message: { type: "string", minLength: 1, maxLength: 2000 } }, ["integrationId", "message"]),
  },
};

export const WF_LIMITS = { nodes: 25, edges: 50, perProject: 20 };

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const trimStr = (v) => (typeof v === "string" ? v.trim() : "");
const round = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);

function normalizeSettings(type, settings) {
  const props = NODE_TYPES[type]?.schema.properties;
  if (!isObj(settings)) return {};
  const out = {};
  for (const [k, v] of Object.entries(settings)) {
    if (props && !props[k]) continue; // drop unknown keys for known types
    if (v === undefined || v === null) continue;
    out[k] = typeof v === "string" ? v.trim() : v;
  }
  return out;
}

/** Trims strings, drops unknown keys and rounds positions. Idempotent. */
export function normalizeWorkflow(input) {
  const w = isObj(input) ? input : {};
  const nodes = (Array.isArray(w.nodes) ? w.nodes : []).filter(isObj).map((n) => {
    const type = trimStr(n.type);
    return { id: trimStr(n.id), type, x: round(n.x), y: round(n.y), settings: normalizeSettings(type, n.settings) };
  });
  const edges = (Array.isArray(w.edges) ? w.edges : []).filter(isObj).map((e) => ({
    id: trimStr(e.id),
    source: trimStr(e.source),
    sourceHandle: trimStr(e.sourceHandle) || "out",
    target: trimStr(e.target),
  }));
  return { name: trimStr(w.name), enabled: w.enabled === true, nodes, edges };
}

/** Returns a new graph without the node and every edge touching it. */
export function removeNode(graph, nodeId) {
  return {
    ...graph,
    nodes: (graph.nodes || []).filter((n) => n.id !== nodeId),
    edges: (graph.edges || []).filter((e) => e.source !== nodeId && e.target !== nodeId),
  };
}

/** Kahn's algorithm. Throws when the edges form a cycle. Ignores edges to unknown nodes. */
export function topoOrder(nodes, edges) {
  const ids = nodes.map((n) => n.id);
  const known = new Set(ids);
  const indeg = new Map(ids.map((id) => [id, 0]));
  const next = new Map(ids.map((id) => [id, []]));
  for (const e of edges) {
    if (!known.has(e.source) || !known.has(e.target)) continue;
    next.get(e.source).push(e.target);
    indeg.set(e.target, indeg.get(e.target) + 1);
  }
  const queue = ids.filter((id) => indeg.get(id) === 0);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const t of next.get(id)) {
      indeg.set(t, indeg.get(t) - 1);
      if (indeg.get(t) === 0) queue.push(t);
    }
  }
  if (order.length !== ids.length) throw new Error("The workflow has a cycle.");
  return order;
}

/** Checks structure, limits and node settings. */
export function validateGraph({ nodes = [], edges = [] } = {}) {
  const errors = [];
  if (nodes.length > WF_LIMITS.nodes) errors.push({ message: `A workflow can have at most ${WF_LIMITS.nodes} nodes.` });
  if (edges.length > WF_LIMITS.edges) errors.push({ message: `A workflow can have at most ${WF_LIMITS.edges} connections.` });

  const byId = new Map();
  for (const n of nodes) {
    if (!n.id) { errors.push({ message: "Every node needs an id." }); continue; }
    if (byId.has(n.id)) errors.push({ nodeId: n.id, message: "Duplicate node id." });
    byId.set(n.id, n);
    const def = NODE_TYPES[n.type];
    if (!def) { errors.push({ nodeId: n.id, message: `Unknown node type "${n.type}".` }); continue; }
    for (const msg of validateInput(def.schema, n.settings ?? {})) errors.push({ nodeId: n.id, message: msg });
  }

  const triggers = nodes.filter((n) => n.type === "trigger");
  if (triggers.length !== 1) errors.push({ message: `A workflow needs exactly one trigger (found ${triggers.length}).` });

  const edgeIds = new Set();
  for (const e of edges) {
    if (edgeIds.has(e.id)) errors.push({ edgeId: e.id, message: "Duplicate connection id." });
    edgeIds.add(e.id);
    const src = byId.get(e.source);
    const dst = byId.get(e.target);
    if (!src || !dst) { errors.push({ edgeId: e.id, message: "Connection points to a node that does not exist." }); continue; }
    if (dst.type === "trigger") errors.push({ edgeId: e.id, nodeId: dst.id, message: "Nothing can connect into the trigger." });
    if (e.source === e.target) errors.push({ edgeId: e.id, nodeId: src.id, message: "A node cannot connect to itself." });
    const outputs = NODE_TYPES[src.type]?.outputs;
    if (outputs && !outputs.includes(e.sourceHandle)) errors.push({ edgeId: e.id, nodeId: src.id, message: `Output "${e.sourceHandle}" does not exist on this node.` });
  }

  try { topoOrder(nodes.filter((n) => n.id), edges); } catch { errors.push({ message: "The workflow has a cycle." }); }

  return { ok: errors.length === 0, errors };
}
const FINAL = new Set(["succeeded", "failed", "skipped"]);
/**
 * Pure scheduler step. `results` maps nodeId -> { status, output }.
 * Returns nodes that can start now and nodes that will never run.
 */
export function planExecution(graph, results = {}) {
  const nodes = graph?.nodes || [];
  const edges = graph?.edges || [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const statusOf = (id) => results[id]?.status || "pending";
  const unfinished = nodes.filter((n) => !FINAL.has(statusOf(n.id)));
  if (nodes.some((n) => statusOf(n.id) === "failed")) {
    return { runnable: [], skipped: unfinished.filter((n) => statusOf(n.id) !== "running").map((n) => n.id) };
  }
  const runnable = [];
  const skipped = [];
  for (const n of unfinished) {
    if (statusOf(n.id) !== "pending") continue;
    if (n.type === "trigger") { runnable.push(n.id); continue; }
    const incoming = edges.filter((e) => e.target === n.id && byId.has(e.source));
    if (incoming.some((e) => !FINAL.has(statusOf(e.source)))) continue;
    const active = incoming.some((e) => {
      const r = results[e.source];
      if (r?.status !== "succeeded") return false;
      if (byId.get(e.source).type !== "condition") return true;
      return e.sourceHandle === String(r.output?.result === true);
    });
    (active ? runnable : skipped).push(n.id);
  }
  return { runnable, skipped };
}
/** Replaces {{a.b.c}} paths from scope. Unknown paths become "". Inserted values are not re-expanded. */
export function renderTemplate(text, scope = {}) {
  return String(text ?? "").replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, path) => {
    let v = scope;
    for (const key of path.split(".")) {
      if (v === null || typeof v !== "object" || !Object.prototype.hasOwnProperty.call(v, key)) return "";
      v = v[key];
    }
    if (v === null || v === undefined) return "";
    return typeof v === "object" ? JSON.stringify(v) : String(v);
  });
}
