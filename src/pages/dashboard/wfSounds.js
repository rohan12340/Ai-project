// Pure decision: which workflow sounds an execution poll transition should play (Req 10.5–10.8).
const ACTIVE = (s) => s === "queued" || s === "running";
const succeeded = (nodes) => Object.entries(nodes || {}).filter(([, v]) => v?.status === "succeeded").map(([k]) => k);

/**
 * @param {object|null} prevNodes node map from the previous poll ({ id: { status } })
 * @param {object|null} nextExec  the execution just loaded
 * @param {{ watched?: boolean, firstLoad?: boolean, prevStatus?: string, startPlayed?: boolean }} opts
 * @returns {{ name: string, step?: number }[]}
 */
export function soundsForTransition(prevNodes, nextExec, { watched = false, firstLoad = false, prevStatus, startPlayed = false } = {}) {
  if (!watched || !nextExec) return [];
  // No diff on the first load: an already finished (or mid-run) execution stays silent.
  if (firstLoad) return [];
  const out = [];
  if (prevStatus === "queued" && nextExec.status === "running" && !startPlayed) out.push({ name: "start" });
  const before = new Set(succeeded(prevNodes));
  const fresh = succeeded(nextExec.nodes).filter((id) => !before.has(id));
  fresh.forEach((_, i) => out.push({ name: "tick", step: before.size + i + 1 }));
  if (ACTIVE(prevStatus)) {
    if (nextExec.status === "succeeded") out.push({ name: "success" });
    else if (nextExec.status === "failed" || nextExec.status === "stopped") out.push({ name: "failure" });
  }
  return out;
}
