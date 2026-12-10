// Command palette index and search (pure functions).
import { STATUS_LABEL } from "../pages/dashboard/taskStatus.js";

export const GROUP_CAP = 5;
export const GROUP_ORDER = ["pages", "projects", "tasks", "agents", "create"];
export const GROUP_LABEL = { pages: "Pages", projects: "Projects", tasks: "Tasks", agents: "Agents", create: "Create" };

export function buildPaletteIndex({ pages = [], projects = [], tasks = [], agents = [] }) {
  const pName = new Map(projects.map((p) => [p.id, p.name]));
  return {
    pages: pages.map(([label, path, icon]) => ({ kind: "page", id: path, label, icon, route: path, key: label.toLowerCase() })),
    projects: projects.map((p) => ({
      kind: "project", id: p.id, label: p.name, key: p.name.toLowerCase(), updatedAt: p.updatedAt || p.createdAt || "",
      meta: `${p.progress ?? 0}%${p.status === "archived" ? " · Archived" : ""}`, route: `/dashboard/projects/${p.id}`,
    })),
    tasks: tasks.map((t) => ({
      kind: "task", id: t.id, label: t.title, key: t.title.toLowerCase(),
      meta: `${pName.get(t.projectId) || "Project"} · ${STATUS_LABEL[t.status] || t.status}`, route: `/dashboard/tasks?task=${t.id}`,
    })),
    agents: agents.map((a) => ({
      kind: "agent", id: a.id, label: a.name, key: a.name.toLowerCase(),
      meta: `${pName.get(a.projectId) || "Project"} · ${a.enabled === false ? "Paused" : "Active"}`, route: `/dashboard/agents/${a.id}`,
    })),
    hasProjects: projects.length > 0,
    hasAgents: agents.length > 0,
  };
}

/** Items whose key starts with q come first, then items containing q; at most `cap`. */
export function rankMatches(items, q, cap = Infinity) {
  const starts = [], contains = [];
  for (const it of items) {
    const i = it.key.indexOf(q);
    if (i === 0) { if (starts.length < cap) starts.push(it); }
    else if (i > 0 && contains.length < cap) contains.push(it);
    if (starts.length >= cap) break;
  }
  return [...starts, ...contains].slice(0, cap);
}

/** "New project" is always first, so it leads the Create group for users with zero projects. */
export function createItems({ hasAgents }) {
  return [
    { kind: "create", id: "new-project", label: "New project", flow: "project" },
    { kind: "create", id: "new-task", label: "New task", flow: "task" },
    { kind: "create", id: "new-agent", label: "New agent", flow: "agent", meta: hasAgents ? undefined : "No agents yet" },
  ];
}

/**
 * Returns { groups, messages }. Pages and Create are always available; data groups only once loaded.
 * Empty query: all pages and up to 5 recent projects.
 */
export function searchPalette(index, rawQuery, { loaded = true, canCreate = true } = {}) {
  const typed = String(rawQuery || "").trim();
  const q = typed.toLowerCase();
  const groups = [];
  const messages = [];
  const push = (id, items) => { if (items.length) groups.push({ id, label: GROUP_LABEL[id], items }); };
  if (!q) {
    push("pages", index.pages);
    if (loaded) push("projects", [...index.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, GROUP_CAP));
  } else {
    push("pages", rankMatches(index.pages, q));
    if (loaded) {
      push("projects", rankMatches(index.projects, q, GROUP_CAP));
      push("tasks", rankMatches(index.tasks, q, GROUP_CAP));
      push("agents", rankMatches(index.agents, q, GROUP_CAP));
    }
    if (loaded && !groups.length) messages.push(`No results for "${typed}"`);
  }
  if (loaded && !index.hasProjects) messages.push("No projects yet. Create your first project to get started.");
  if (canCreate) push("create", createItems({ hasProjects: index.hasProjects, hasAgents: loaded ? index.hasAgents : true }));
  return { groups, messages };
}

export const flatten = (groups) => groups.flatMap((g) => g.items.map((it) => ({ ...it, group: g.id, optionId: `palette-opt-${g.id}-${String(it.id).replace(/[^a-zA-Z0-9_-]/g, "_")}` })));

export const createdTaskNotice = (n) => (n ? `Task added. ${n} automation run(s) started.` : "Task added.");
