// Shared project/task/report write logic used by the HTTP routes (_app_routes.js) and the agent tools (_tools.js),
// so validation, limits and activity logging are identical whichever way a change is made.
// Validation errors throw InputError (routes turn them into 400/404; tools return them to the model).
import { appGet, appPut, appQuery } from "./_store.js";
import { str, oneOf, dateOnly, defined, InputError } from "./_http.js";
import { newId, nowIso, timeKey, logActivity } from "./_workspace.js";
export const COLORS = ["cyan", "violet", "amber", "blue"];
export const TASK_STATUSES = ["todo", "in_progress", "review", "done"];
export const PRIORITIES = ["low", "medium", "high"];
export const LIMITS = { projects: 50, tasks: 2000, agents: 30, rules: 50, integrations: 30, reports: 200 };
export const strip = (item) => { if (!item) return item; const { u: _u, sk: _sk, ttl: _ttl, ...rest } = item; return rest; };
export const list = async (u, prefix) => appQuery(u, { prefix });
export async function mustGet(u, type, id, label) {
  const item = typeof id === "string" && id ? await appGet(u, `${type}#${id}`) : null;
  if (!item) throw Object.assign(new InputError(`${label} not found.`), { status: 404 });
  return item;
}
export async function createProjectRecord(u, b) {
  if ((await list(u, "PROJ#")).length >= LIMITS.projects) throw new InputError(`You can have up to ${LIMITS.projects} projects.`);
  const id = newId();
  const project = {
    id, name: str(b.name, { field: "Project name", max: 80, required: true }),
    description: str(b.description, { field: "Description", max: 500 }) || "",
    color: oneOf(b.color, COLORS, "Color") || COLORS[Math.floor(Math.random() * COLORS.length)],
    dueDate: dateOnly(b.dueDate, "Due date") || null,
    status: "active", createdAt: nowIso(), updatedAt: nowIso(),
  };
  await appPut(u, `PROJ#${id}`, project);
  await logActivity(u, { type: "project_created", message: `Created project "${project.name}"`, projectId: id, entityId: id });
  return project;
}
/** createdBy: "user" from the API, "agent" from agent tools (agent-created tasks never fire rules). */
export async function createTaskRecord(u, b, { createdBy = "user" } = {}) {
  const project = await mustGet(u, "PROJ", b.projectId, "Project");
  if ((await list(u, "TASK#")).length >= LIMITS.tasks) throw new InputError(`You can have up to ${LIMITS.tasks} tasks.`);
  const id = newId();
  const status = oneOf(b.status, TASK_STATUSES, "Status") || "todo";
  const task = {
    id, projectId: project.id, title: str(b.title, { field: "Task title", max: 160, required: true }),
    description: str(b.description, { field: "Description", max: 4000 }) || "",
    status, priority: oneOf(b.priority, PRIORITIES, "Priority") || "medium", dueDate: dateOnly(b.dueDate, "Due date") || null,
    createdBy, createdAt: nowIso(), updatedAt: nowIso(), completedAt: status === "done" ? nowIso() : null,
  };
  await appPut(u, `TASK#${id}`, task);
  await appPut(u, project.sk, { ...project, updatedAt: nowIso() });
  await logActivity(u, { type: "task_created", message: `Added task "${task.title}" to ${project.name}`, projectId: project.id, entityId: id });
  return task;
}
/** Applies a validated partial update. Returns { next, becameDone }; rule firing / integrations stay with the caller. */
export async function patchTaskRecord(u, task, b, { updatedBy = null } = {}) {
  const patch = defined({
    title: str(b.title, { field: "Task title", max: 160 }), description: str(b.description, { field: "Description", max: 4000 }),
    status: oneOf(b.status, TASK_STATUSES, "Status"), priority: oneOf(b.priority, PRIORITIES, "Priority"), dueDate: dateOnly(b.dueDate, "Due date"),
  });
  if (b.description === "") patch.description = "";
  const becameDone = patch.status === "done" && task.status !== "done";
  const next = { ...task, ...patch, updatedBy, updatedAt: nowIso(), completedAt: patch.status ? (patch.status === "done" ? task.completedAt || nowIso() : null) : task.completedAt };
  await appPut(u, task.sk, next);
  if (patch.status && patch.status !== task.status) {
    await logActivity(u, { type: "task_moved", message: `Moved "${task.title}" to ${patch.status.replace("_", " ")}`, projectId: task.projectId, entityId: task.id });
  }
  return { next, becameDone };
}
/** A Markdown report written by an agent, stored with the workspace reports (REPORT#). */
export async function createMarkdownReport(u, { title, markdown, projectId, runId, format }) {
  await checkReportLimit(u);
  const id = timeKey();
  const report = {
    id, title: str(title, { field: "Report title", max: 100, required: true }),
    summary: str(markdown, { field: "Report text", max: 12000, required: true }),
    kind: "agent", projectId: projectId || null, runId: runId || null, createdAt: nowIso(),
    ...(format ? { format } : {}),
  };
  await appPut(u, `REPORT#${id}`, report);
  await logActivity(u, { type: "report_created", message: `Generated report "${report.title}"`, entityId: id, projectId: projectId || undefined });
  return report;
}

async function checkReportLimit(u) {
  if ((await appQuery(u, { prefix: "REPORT#", limit: LIMITS.reports + 1 })).length >= LIMITS.reports) throw new InputError(`You can have up to ${LIMITS.reports} reports.`);
}

export const SHEET_LIMITS = { sheets: 5, columns: 20, rows: 500, cell: 500, bytes: 200 * 1024 };
/** Validates and normalizes spreadsheet data: [{ name, columns: [string], rows: [[cell]] }]. */
export function cleanSheets(sheets) {
  if (!Array.isArray(sheets) || !sheets.length) throw new InputError("Add at least one sheet.");
  if (sheets.length > SHEET_LIMITS.sheets) throw new InputError(`A spreadsheet can have at most ${SHEET_LIMITS.sheets} sheets.`);
  const names = new Set();
  const out = sheets.map((s, i) => {
    if (!s || typeof s !== "object") throw new InputError(`Sheet ${i + 1} must be an object.`);
    // Excel sheet names: max 31 characters, none of : \ / ? * [ ], unique (case-insensitive).
    let name = (str(s.name, { field: `Sheet ${i + 1} name`, max: 100 }) || `Sheet${i + 1}`).replace(/[:\\/?*[\]]/g, " ").trim().slice(0, 31) || `Sheet${i + 1}`;
    while (names.has(name.toLowerCase())) name = `${name.slice(0, 28)} ${i + 1}`;
    names.add(name.toLowerCase());
    if (!Array.isArray(s.columns) || !s.columns.length) throw new InputError(`Sheet "${name}" needs column names.`);
    if (s.columns.length > SHEET_LIMITS.columns) throw new InputError(`Sheet "${name}" can have at most ${SHEET_LIMITS.columns} columns.`);
    const columns = s.columns.map((c, j) => str(String(c ?? ""), { field: `Column ${j + 1}`, max: 100 }) || `Column ${j + 1}`);
    const rows = Array.isArray(s.rows) ? s.rows : [];
    if (rows.length > SHEET_LIMITS.rows) throw new InputError(`Sheet "${name}" can have at most ${SHEET_LIMITS.rows} rows.`);
    return {
      name, columns,
      rows: rows.map((row, r) => {
        if (!Array.isArray(row)) throw new InputError(`Sheet "${name}" row ${r + 1} must be a list of cells.`);
        return columns.map((_, c) => {
          const v = row[c];
          if (v === undefined || v === null) return null;
          if (typeof v === "number") return Number.isFinite(v) ? v : null;
          if (typeof v === "boolean") return v;
          return String(v).slice(0, SHEET_LIMITS.cell);
        });
      }),
    };
  });
  if (Buffer.byteLength(JSON.stringify(out)) > SHEET_LIMITS.bytes) throw new InputError("The spreadsheet is too large. Use fewer rows or shorter text.");
  return out;
}

/** A spreadsheet report written by an agent (downloadable as Excel, or as Word with tables). */
export async function createSheetReport(u, { title, description, sheets, projectId, runId }) {
  await checkReportLimit(u);
  const id = timeKey();
  const report = {
    id, title: str(title, { field: "Report title", max: 100, required: true }),
    summary: str(description, { field: "Description", max: 4000 }) || null,
    sheets: cleanSheets(sheets),
    kind: "agent", format: "xlsx", projectId: projectId || null, runId: runId || null, createdAt: nowIso(),
  };
  await appPut(u, `REPORT#${id}`, report);
  await logActivity(u, { type: "report_created", message: `Generated spreadsheet "${report.title}"`, entityId: id, projectId: projectId || undefined });
  return report;
}

/** Markdown table of the first rows of each sheet (for email bodies and previews). */
export function sheetsToMarkdown(sheets, maxRows = 20) {
  const cell = (v) => String(v ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  return sheets.map((s) => [
    `### ${s.name}`,
    `| ${s.columns.map(cell).join(" | ")} |`,
    `| ${s.columns.map(() => "---").join(" | ")} |`,
    ...s.rows.slice(0, maxRows).map((r) => `| ${r.map(cell).join(" | ")} |`),
    s.rows.length > maxRows ? `\n…and ${s.rows.length - maxRows} more rows.` : "",
  ].filter(Boolean).join("\n")).join("\n\n");
}
