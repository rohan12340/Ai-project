import { useEffect, useRef, useState } from "react";
import { get, enc } from "../../api";
export const EXEC_ACTIVE = (s) => s === "queued" || s === "running";
export const EXEC_POLL_MS = 2000;
/** { nodeId: { status } } → { nodeId: status } for WorkflowCanvas. */
export const nodeStatuses = (exec) => Object.fromEntries(Object.entries(exec?.nodes || {}).map(([k, v]) => [k, v?.status || "pending"]));
/**
 * Loads an Execution and polls it every 2 s while it is queued or running.
 * Returns { execution, prevNodes, error }; prevNodes is the node map from the previous poll, so
 * effects can diff transitions. onUpdate(prev, next) fires after each load; onDone(exec) once it finishes.
 */
export function useExecutionPoll(workflowId, execId, { onUpdate, onDone } = {}) {
  const [state, setState] = useState({ execution: null, prevNodes: null, error: "" });
  const cbs = useRef({ onUpdate, onDone });
  useEffect(() => { cbs.current = { onUpdate, onDone }; });
  useEffect(() => {
    if (!workflowId || !execId) return undefined;
    let alive = true;
    let timer = null;
    let last = null;
    const tick = async () => {
      try {
        const { execution } = await get(`/api/workflows/${enc(workflowId)}/executions/${enc(execId)}`);
        if (!alive) return;
        const prev = last;
        last = execution;
        setState({ execution, prevNodes: prev?.nodes || null, error: "" });
        cbs.current.onUpdate?.(prev, execution);
        if (EXEC_ACTIVE(execution.status)) timer = setTimeout(tick, EXEC_POLL_MS);
        else if (prev && EXEC_ACTIVE(prev.status)) cbs.current.onDone?.(execution);
      } catch (e) {
        if (!alive) return;
        setState((s) => ({ ...s, error: e.message }));
        timer = setTimeout(tick, EXEC_POLL_MS * 2);
      }
    };
    tick();
    return () => { alive = false; clearTimeout(timer); setState({ execution: null, prevNodes: null, error: "" }); };
  }, [workflowId, execId]);
  return state;
}
