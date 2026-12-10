import { useCallback, useEffect, useRef, useState } from "react";
import { get, post, enc } from "../../api";

export const RUN_ACTIVE = (s) => s === "queued" || s === "running";
const POLL_MS = 1500;

/** Loads a run and polls it every 1.5 s while it is queued or running. */
export function useRunPoll(runId) {
  const [state, setState] = useState({ run: null, error: "" });
  const [cancelling, setCancelling] = useState(false);
  const timer = useRef(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const { run } = await get(`/api/runs/${enc(runId)}`);
        if (!alive) return;
        setState({ run, error: "" });
        if (RUN_ACTIVE(run.status)) timer.current = setTimeout(tick, POLL_MS);
      } catch (e) {
        if (!alive) return;
        setState((s) => ({ ...s, error: e.message }));
        timer.current = setTimeout(tick, POLL_MS * 2);
      }
    };
    tick();
    return () => { alive = false; clearTimeout(timer.current); };
  }, [runId]);
  const cancel = useCallback(async () => {
    setCancelling(true);
    try {
      const { run } = await post(`/api/runs/${enc(runId)}/cancel`);
      setState((s) => ({ ...s, run: { ...s.run, ...run, steps: s.run?.steps || run.steps } }));
    } catch (e) {
      setState((s) => ({ ...s, error: e.message }));
    } finally { setCancelling(false); }
  }, [runId]);
  return { ...state, cancel, cancelling };
}
