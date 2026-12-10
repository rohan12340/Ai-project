// Orbit map model: built only from the /api/projects and /api/agents responses.
export const ORBIT_LIMITS = { projects: 50, agents: 30 };
export const COLOR_TOKENS = { cyan: "--primary", violet: "--secondary", amber: "--amber", blue: "--primary-2" };
export const COLOR_FALLBACK = { "--primary": "#67e8d2", "--secondary": "#a78bfa", "--amber": "#f4bd6b", "--primary-2": "#7c9cff" };
export const colorToken = (c) => COLOR_TOKENS[c] || COLOR_TOKENS.cyan;
export const AGENT_BRIGHTNESS = { enabled: 1, disabled: 0.45 };
/** Orbit rotation: one revolution per 90 s (the limit is one per 60 s). */
export const ORBIT_SPEED = (Math.PI * 2) / 90;
export const RING_CAPACITY = [6, 10, 14, 20];
export const RING_RADIUS = [1.7, 2.6, 3.5, 4.4];
export const dragYaw = (dx) => dx * 0.005;
export const orbitRotationDelta = (dt, paused) => (paused ? 0 : dt * ORBIT_SPEED);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function orbitSectionState({ projectsLoading, agentsLoading, error, projects }) {
  if (error) return "error";
  if (projectsLoading || agentsLoading || !projects) return "loading";
  return projects.some((p) => p.status === "active") ? "map" : "empty";
}

export function buildOrbitModel(projects = [], agents = []) {
  const active = projects.filter((p) => p.status === "active").slice(0, ORBIT_LIMITS.projects);
  const byId = new Map(active.map((p) => [p.id, p]));
  const shownAgents = agents.filter((a) => byId.has(a.projectId)).slice(0, ORBIT_LIMITS.agents);
  return {
    projects: active.map((p) => ({
      kind: "project", id: p.id, name: p.name, color: COLOR_TOKENS[p.color] ? p.color : "cyan",
      progress: clamp(Number(p.progress) || 0, 0, 100), taskCount: p.taskCount ?? 0, agentCount: p.agentCount ?? 0,
      href: `/dashboard/projects/${p.id}`,
    })),
    agents: shownAgents.map((a) => ({
      kind: "agent", id: a.id, projectId: a.projectId, projectName: byId.get(a.projectId)?.name || "",
      name: a.name, enabled: a.enabled !== false, runs: a.runs ?? 0, successRate: a.successRate ?? null,
      href: `/dashboard/agents/${a.id}`,
    })),
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const summaryText = (m) => `${plural(m.projects.length, "active project", "active projects")} · ${plural(m.agents.length, "agent", "agents")}`;
export const projectLabel = (p) => `${p.name} — ${p.progress}% · ${plural(p.taskCount, "task", "tasks")} · ${plural(p.agentCount, "agent", "agents")}`;
export const agentLabel = (a) => `${a.name} — ${a.projectName} · ${a.enabled ? "Active" : "Paused"} · ${plural(a.runs, "run", "runs")} · ${a.successRate == null ? "No runs yet" : `${a.successRate}% success`}`;
export const nodeLabel = (n) => (n.kind === "project" ? projectLabel(n) : agentLabel(n));

/** Positions: pos3 for the WebGL scene, pos2 for the static SVG (viewBox -500 -260 1000 520). */
export function layoutOrbit(model) {
  const projects = [];
  let index = 0;
  for (let ring = 0; index < model.projects.length; ring++) {
    const cap = RING_CAPACITY[Math.min(ring, RING_CAPACITY.length - 1)];
    const radius = RING_RADIUS[Math.min(ring, RING_RADIUS.length - 1)] + Math.max(0, ring - 3) * 0.9;
    const onRing = model.projects.slice(index, index + cap);
    onRing.forEach((p, i) => {
      const a = (i / onRing.length) * Math.PI * 2 + ring * 0.6;
      projects.push({
        node: p, ring, radius, angle: a,
        pos3: { x: Math.cos(a) * radius, y: Math.sin(a) * radius * 0.08, z: Math.sin(a) * radius },
        pos2: { x: Math.cos(a) * radius * 95, y: Math.sin(a) * radius * 34 },
      });
    });
    index += onRing.length;
  }
  const rings = [...new Set(projects.map((p) => p.radius))];
  const byProject = new Map(projects.map((p) => [p.node.id, p]));
  const counts = new Map();
  const agents = model.agents.map((a) => {
    const parent = byProject.get(a.projectId);
    const k = counts.get(a.projectId) || 0;
    counts.set(a.projectId, k + 1);
    const total = model.agents.filter((x) => x.projectId === a.projectId).length;
    const ang = (k / Math.max(total, 1)) * Math.PI * 2;
    const r = 0.48;
    return {
      node: a, parent,
      offset3: { x: Math.cos(ang) * r, y: Math.sin(ang) * r * 0.6, z: Math.sin(ang) * r },
      pos2: { x: parent.pos2.x + Math.cos(ang) * 30, y: parent.pos2.y + Math.sin(ang) * 22 },
    };
  });
  return { projects, agents, rings };
}

export const legendLinks = (model) => model.projects.map((p) => ({
  project: p,
  agents: model.agents.filter((a) => a.projectId === p.id),
}));

export const modelSignature = (m) => JSON.stringify([m.projects.map((p) => [p.id, p.name, p.color, p.progress, p.taskCount, p.agentCount]), m.agents.map((a) => [a.id, a.projectId, a.name, a.enabled, a.runs, a.successRate])]);
