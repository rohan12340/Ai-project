// Shared cubic bézier math for workflow edges (SVG paths and the particle canvas).
export function edgeCurve(x1, y1, x2, y2) {
  const dx = Math.max(40, Math.abs(x2 - x1) / 2);
  return [x1, y1, x1 + dx, y1, x2 - dx, y2, x2, y2];
}

export function edgeD(x1, y1, x2, y2) {
  const [ax, ay, bx, by, cx, cy, dx, dy] = edgeCurve(x1, y1, x2, y2);
  return `M${ax},${ay} C${bx},${by} ${cx},${cy} ${dx},${dy}`;
}

// Point on the curve at t in [0, 1].
export function pointOnCurve(c, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t;
  return { x: a * c[0] + b * c[2] + d * c[4] + e * c[6], y: a * c[1] + b * c[3] + d * c[5] + e * c[7] };
}

// Edges that carry flow right now: source succeeded, target running or pending.
// For multi-output sources, only the handle named by outputs[source].handle (when known).
export function activeEdges(edges, statuses = {}, outputs = {}) {
  return edges.filter((e) => {
    if (statuses[e.source] !== "succeeded") return false;
    const ts = statuses[e.target];
    if (ts !== "running" && ts !== "pending") return false;
    const h = outputs?.[e.source]?.handle;
    return !h || !e.sourceHandle || e.sourceHandle === h;
  });
}

export const isExecutionActive = (statuses = {}) => Object.values(statuses).some((s) => s === "running");
