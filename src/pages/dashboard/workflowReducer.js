// Pure graph reducer for the workflow canvas. Importable from node for tests.
import { NODE_TYPES, normalizeWorkflow, removeNode } from "../../../api/_workflowGraph.js";

export const DEFAULT_SETTINGS = {
  trigger: { event: "manual" },
  condition: { field: "status", op: "equals", value: "" },
  run_agent: {},
  create_task: { title: "" },
  update_task: {},
  create_report: { title: "" },
  notify: {},
};

const nextId = (prefix, taken) => {
  let i = 1;
  while (taken.has(`${prefix}_${i}`)) i += 1;
  return `${prefix}_${i}`;
};

/** Initial state from a stored workflow. */
export const initGraph = (workflow) => normalizeWorkflow(workflow);

export function workflowReducer(state, action) {
  switch (action.type) {
    case "load":
      return normalizeWorkflow(action.workflow);
    case "addNode": {
      const { nodeType } = action;
      if (!NODE_TYPES[nodeType]) return state;
      if (nodeType === "trigger" && state.nodes.some((n) => n.type === "trigger")) return state;
      const id = nextId(nodeType, new Set(state.nodes.map((n) => n.id)));
      const node = { id, type: nodeType, x: Math.round(action.x || 0), y: Math.round(action.y || 0), settings: { ...DEFAULT_SETTINGS[nodeType] } };
      return { ...state, nodes: [...state.nodes, node] };
    }
    case "moveNode":
      return { ...state, nodes: state.nodes.map((n) => (n.id === action.id ? { ...n, x: Math.round(action.x), y: Math.round(action.y) } : n)) };
    case "connect": {
      const { source, target } = action;
      const sourceHandle = action.sourceHandle || "out";
      const src = state.nodes.find((n) => n.id === source);
      const dst = state.nodes.find((n) => n.id === target);
      if (!src || !dst || source === target || dst.type === "trigger") return state;
      if (!NODE_TYPES[src.type]?.outputs.includes(sourceHandle)) return state;
      if (state.edges.some((e) => e.source === source && e.target === target && e.sourceHandle === sourceHandle)) return state;
      const id = nextId("e", new Set(state.edges.map((e) => e.id)));
      return { ...state, edges: [...state.edges, { id, source, sourceHandle, target }] };
    }
    case "removeEdge":
      return { ...state, edges: state.edges.filter((e) => e.id !== action.id) };
    case "removeNode":
      return removeNode(state, action.id);
    case "updateSettings":
      return { ...state, nodes: state.nodes.map((n) => (n.id === action.id ? { ...n, settings: { ...n.settings, ...action.settings } } : n)) };
    case "set":
      return { ...state, ...action.patch };
    default:
      return state;
  }
}
