// Agent tool engine (Phase A): a registry of workspace tools that autonomous agents call through
// Bedrock Converse tool use. Every tool is scoped to one workspace partition (ctx.u) and runs with the
// run actor's current role there (re-resolved when the run starts, see resolveActorRole).
// Email is sent only through the user's connected Gmail and only after an explicit send request.
import { appGet } from "./_store.js";
import { validateInput } from "./_schema.js";
import { InputError, roleRank, ROLE_DENIED } from "./_http.js";
import { dispatchProjectEvent } from "./_workspace.js";
import { emailAddressesIn, sendAgentEmail, validEmail } from "./_gmail.js";
import {
  TASK_STATUSES, PRIORITIES, COLORS, strip, list, mustGet,
  createProjectRecord, createTaskRecord, patchTaskRecord, createMarkdownReport,
  createSheetReport, sheetsToMarkdown, SHEET_LIMITS,
} from "./_ops.js";

export const MAX_RESULT_BYTES = 8 * 1024;
const SEND_VERB = /\bsend(?:ing)?\b[\s\S]{0,60}(?:\b(?:email|e-mail|message|report|plan|summary|it)\b|\bto\s+[A-Za-z0-9._%+-]+@|[A-Za-z0-9._%+-]+@)/i;
const EMAIL_VERB = /(?:^|[,.;:\n]|\band\b|\bthen\b)\s*(?:e-?mail(?:ing)?|mail(?:ing)?)\s+(?:(?:the|this|a|my|project|plan|summary|report)\s+){0,3}(?:to\s+)?(?:[A-Za-z0-9._%+-]+@|\bto\b)/i;
const hasSendEmailIntent = (goal) => SEND_VERB.test(goal) || EMAIL_VERB.test(goal);
const NEGATED_SEND_INTENT = /\b(?:do not|don't|never|avoid|without)\s+(?:send(?:ing)?|e-?mail(?:ing)?|mail(?:ing)?)\b/i;

export { validateInput };

/** JSON-serializes a tool result and caps it at ~8 KB (keeps valid JSON for the model). */
export function capResult(value, max = MAX_RESULT_BYTES) {
  const json = JSON.stringify(value ?? null);
  if (Buffer.byteLength(json) <= max) return value ?? null;
  return { truncated: true, note: `Result was cut to ${max} bytes. Narrow the query to see more.`, preview: Buffer.from(json).subarray(0, max - 200).toString("utf8").replace(/\uFFFD+$/, "") };
}

/* ── tool definitions ── */
const S = {
  id: { type: "string", minLength: 1, maxLength: 64 },
  status: { type: "string", enum: TASK_STATUSES },
  priority: { type: "string", enum: PRIORITIES },
  date: { type: "string", format: "date" },
};
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const taskView = (t) => ({ id: t.id, projectId: t.projectId, parentId: t.parentId, title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate, createdBy: t.createdBy });

export const TOOLS = [
  {
    name: "list_projects", minRole: "viewer", write: false,
    description: "List the projects in this workspace with task counts and progress.",
    inputSchema: obj({}),
    async handler(ctx) {
      const [projects, tasks] = await Promise.all([list(ctx.u, "PROJ#"), list(ctx.u, "TASK#")]);
      return { projects: projects.map((p) => {
        const pt = tasks.filter((t) => t.projectId === p.id);
        return { id: p.id, name: p.name, status: p.status, dueDate: p.dueDate, taskCount: pt.length, doneCount: pt.filter((t) => t.status === "done").length };
      }) };
    },
  },
  {
    name: "get_project", minRole: "viewer", write: false,
    description: "Get one project (name, description, due date) and a short list of its tasks.",
    inputSchema: obj({ projectId: S.id }, ["projectId"]),
    async handler(ctx, input) {
      const p = await mustGet(ctx.u, "PROJ", input.projectId, "Project");
      const tasks = (await list(ctx.u, "TASK#")).filter((t) => t.projectId === p.id);
      const { id, name, description, status, dueDate, color } = strip(p);
      return { project: { id, name, description, status, dueDate, color }, tasks: tasks.slice(0, 50).map(taskView), taskCount: tasks.length };
    },
  },
  {
    name: "search_tasks", minRole: "viewer", write: false,
    description: "Search tasks by text (title/description), status and/or project. Returns at most 50.",
    inputSchema: obj({ query: { type: "string", maxLength: 200 }, status: S.status, projectId: S.id, limit: { type: "integer", minimum: 1, maximum: 50 } }),
    async handler(ctx, input) {
      const q = (input.query || "").toLowerCase().trim();
      const all = (await list(ctx.u, "TASK#"))
        .filter((t) => !input.status || t.status === input.status)
        .filter((t) => !input.projectId || t.projectId === input.projectId)
        .filter((t) => !q || `${t.title} ${t.description || ""}`.toLowerCase().includes(q));
      return { tasks: all.slice(0, input.limit || 50).map(taskView), total: all.length };
    },
  },
  {
    name: "get_task", minRole: "viewer", write: false,
    description: "Get one task with its full description.",
    inputSchema: obj({ taskId: S.id }, ["taskId"]),
    async handler(ctx, input) {
      const t = await mustGet(ctx.u, "TASK", input.taskId, "Task");
      return { task: { ...taskView(t), description: t.description || "" } };
    },
  },
  {
    name: "create_task", minRole: "member", write: true,
    description: "Create a task in a project.",
    inputSchema: obj({ projectId: S.id, title: { type: "string", minLength: 1, maxLength: 160 }, description: { type: "string", maxLength: 4000 }, status: S.status, priority: S.priority, dueDate: S.date }, ["projectId", "title"]),
    async handler(ctx, input) {
      const task = await createTaskRecord(ctx.u, input, { createdBy: "agent" });
      ctx.created.tasks.push(task.id);
      return { task: taskView(task) };
    },
  },
  {
    name: "update_task", minRole: "member", write: true,
    description: "Update a task's title, description, status, priority or due date. Only the given fields change.",
    inputSchema: obj({ taskId: S.id, title: { type: "string", minLength: 1, maxLength: 160 }, description: { type: "string", maxLength: 4000 }, status: S.status, priority: S.priority, dueDate: S.date }, ["taskId"]),
    async handler(ctx, input) {
      const { taskId, ...fields } = input;
      return updateTask(ctx, taskId, fields);
    },
  },
  {
    name: "move_task", minRole: "member", write: true,
    description: "Move a task to another status column.",
    inputSchema: obj({ taskId: S.id, status: S.status }, ["taskId", "status"]),
    async handler(ctx, input) { return updateTask(ctx, input.taskId, { status: input.status }); },
  },
  {
    name: "create_project", minRole: "member", write: true,
    description: "Create a new project.",
    inputSchema: obj({ name: { type: "string", minLength: 1, maxLength: 80 }, description: { type: "string", maxLength: 500 }, dueDate: S.date, color: { type: "string", enum: COLORS } }, ["name"]),
    async handler(ctx, input) {
      const p = await createProjectRecord(ctx.u, input);
      ctx.created.projects.push(p.id);
      return { project: { id: p.id, name: p.name, description: p.description, dueDate: p.dueDate } };
    },
  },
  {
    name: "summarize_text", minRole: "viewer", write: false,
    description: "Make a short extractive summary of a text (first key sentences plus word count). No AI cost.",
    inputSchema: obj({ text: { type: "string", minLength: 1, maxLength: 20000 }, maxSentences: { type: "integer", minimum: 1, maximum: 10 } }, ["text"]),
    async handler(_ctx, input) {
      const sentences = input.text.replace(/\s+/g, " ").match(/[^.!?]+[.!?]*/g) || [];
      return { summary: sentences.slice(0, input.maxSentences || 3).map((s) => s.trim()).join(" "), words: input.text.split(/\s+/).filter(Boolean).length, sentences: sentences.length };
    },
  },
  {
    name: "create_report", minRole: "member", write: true,
    description: "Save a Markdown report (for example a plan) to the workspace Reports page.",
    inputSchema: obj({ title: { type: "string", minLength: 1, maxLength: 100 }, markdown: { type: "string", minLength: 1, maxLength: 12000 }, projectId: S.id }, ["title", "markdown"]),
    async handler(ctx, input) {
      if (input.projectId) await mustGet(ctx.u, "PROJ", input.projectId, "Project");
      const r = await createMarkdownReport(ctx.u, { ...input, runId: ctx.runId });
      ctx.created.reports.push(r.id);
      ctx.lastReport = { title: r.title, markdown: input.markdown };
      return { report: { id: r.id, title: r.title } };
    },
  },
  {
    name: "create_spreadsheet", minRole: "member", write: true,
    description: "Save an Excel spreadsheet report (.xlsx) to the Reports page, where the user can download it. Use when the user asks for Excel, a spreadsheet or a table export. Each sheet has column names and rows (one array of cell values per row, in column order; numbers as numbers).",
    inputSchema: obj({
      title: { type: "string", minLength: 1, maxLength: 100 },
      description: { type: "string", maxLength: 4000 },
      projectId: S.id,
      sheets: {
        type: "array", maxItems: SHEET_LIMITS.sheets,
        items: obj({
          name: { type: "string", minLength: 1, maxLength: 31 },
          columns: { type: "array", maxItems: SHEET_LIMITS.columns, items: { type: "string", maxLength: 100 } },
          rows: { type: "array", maxItems: SHEET_LIMITS.rows, items: { type: "array", maxItems: SHEET_LIMITS.columns, items: { type: ["string", "number", "boolean", "null"] } } },
        }, ["name", "columns", "rows"]),
      },
    }, ["title", "sheets"]),
    async handler(ctx, input) {
      if (input.projectId) await mustGet(ctx.u, "PROJ", input.projectId, "Project");
      const r = await createSheetReport(ctx.u, { ...input, runId: ctx.runId });
      ctx.created.reports.push(r.id);
      ctx.lastReport = { title: r.title, markdown: [r.summary, sheetsToMarkdown(r.sheets)].filter(Boolean).join("\n\n") };
      return { report: { id: r.id, title: r.title, format: "xlsx", sheets: r.sheets.map((s) => ({ name: s.name, rows: s.rows.length })) } };
    },
  },
  {
    name: "create_document", minRole: "member", write: true,
    description: "Save a Word document report (.docx) to the Reports page, where the user can download it. Use when the user asks for Word, a document or a .docx. Write the content in Markdown: # headings, - bullets, 1. numbered lists, **bold** and | tables |.",
    inputSchema: obj({ title: { type: "string", minLength: 1, maxLength: 100 }, markdown: { type: "string", minLength: 1, maxLength: 12000 }, projectId: S.id }, ["title", "markdown"]),
    async handler(ctx, input) {
      if (input.projectId) await mustGet(ctx.u, "PROJ", input.projectId, "Project");
      const r = await createMarkdownReport(ctx.u, { ...input, runId: ctx.runId, format: "docx" });
      ctx.created.reports.push(r.id);
      ctx.lastReport = { title: r.title, markdown: input.markdown };
      return { report: { id: r.id, title: r.title, format: "docx" } };
    },
  },
  {
    name: "send_email", minRole: "member", write: true,
    description: "Send one email from the run actor's connected Gmail. Only use when the user's goal explicitly asks to send an email. Recipients must appear literally in the user's goal. The report must already be saved.",
    inputSchema: obj({
      to: { type: "array", items: { type: "string", maxLength: 254 }, maxItems: 5 },
      cc: { type: "array", items: { type: "string", maxLength: 254 }, maxItems: 5 },
      subject: { type: "string", minLength: 1, maxLength: 150 },
      body: { type: "string", minLength: 1, maxLength: 5000 },
    }, ["to", "subject", "body"]),
    async handler(ctx, input) {
      if (!hasSendEmailIntent(ctx.goal || "") || NEGATED_SEND_INTENT.test(ctx.goal || "")) {
        throw new InputError("The user's goal must explicitly ask to send an email.");
      }
      if (ctx.emailSendAttempted) throw new InputError("Only one email send attempt is allowed per agent run.");
      if (!ctx.created.reports.length) throw new InputError("Save the report before sending the email.");
      const mentioned = new Set(emailAddressesIn(ctx.goal || ""));
      const recipients = [...(input.to || []), ...(input.cc || [])].map((email) => String(email).trim().toLowerCase());
      if (!recipients.length || recipients.some((email) => !validEmail(email) || !mentioned.has(email))) {
        throw new InputError("Use only valid recipient addresses written in the user's goal.");
      }

      ctx.emailSendAttempted = true;
      // If the model wrote only a brief cover note, append the saved report so the recipient sees the full report.
      let body = String(input.body || "").trim();
      if (ctx.lastReport?.markdown && body.length < 450 && !body.includes(ctx.lastReport.markdown.slice(0, 80))) {
        const reportSection = `\n\n---\n${ctx.lastReport.title}\n\n${ctx.lastReport.markdown}`;
        body = `${body}${reportSection}`.slice(0, 5000);
      }
      const result = await sendAgentEmail({
        userId: ctx.actorId,
        workspace: { u: ctx.u, orgId: ctx.orgId },
        actorName: ctx.actorName,
        message: { ...input, body },
      });
      if (result.status !== 200) throw new InputError(result.body.error || "Unable to send the email.");
      const email = { to: result.body.to, cc: result.body.cc, subject: input.subject, demo: Boolean(result.body.demo) };
      ctx.created.emails.push(email);
      return { email: { ...email, sent: true } };
    },
  },
  {
    name: "finish", minRole: "viewer", write: false,
    description: "Finish the run with the final answer for the user (Markdown). Call this exactly once, when the goal is done.",
    inputSchema: obj({ answer: { type: "string", minLength: 1, maxLength: 6000 } }, ["answer"]),
    async handler(_ctx, input) { return { ok: true, answer: input.answer }; },
  },
];
export const TOOL_NAMES = TOOLS.map((t) => t.name);
const BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
export const toolCatalog = () => TOOLS.map((t) => ({ name: t.name, description: t.description, write: t.write, minRole: t.minRole }));

async function updateTask(ctx, taskId, fields) {
  const task = await mustGet(ctx.u, "TASK", taskId, "Task");
  const { next, becameDone } = await patchTaskRecord(ctx.u, task, fields, { updatedBy: "agent" });
  // Same integration event as the route; automation rules are not fired by agents (prevents loops).
  if (becameDone) await dispatchProjectEvent(ctx.u, task.projectId, "task_done", { title: `Task done: ${task.title}`, text: task.description || "Marked as done.", link: `/dashboard/tasks?task=${task.id}` });
  return { task: taskView(next) };
}

/** Converse toolConfig for the allowed tools. */
export function toolConfigFor(names) {
  return { tools: names.filter((n) => BY_NAME[n]).map((n) => ({ toolSpec: { name: n, description: BY_NAME[n].description, inputSchema: { json: BY_NAME[n].inputSchema } } })) };
}

/** The actor's role in workspace u now (null when no longer a member). Personal workspace: owner. */
export async function resolveActorRole(u, actorId) {
  if (!actorId) return null;
  if (!u.startsWith("org:")) return u === actorId ? "owner" : null;
  const [org, member] = await Promise.all([appGet(u, "ORG"), appGet(u, `MEMBER#${actorId}`)]);
  return org && !org.deletedAt && member && roleRank(member.role) >= 0 ? member.role : null;
}

/**
 * Runs one tool call. Never throws for bad input/permissions: returns { ok:false, error } so the error
 * goes back to the model as a tool error. ctx = { u, actorId, role, runId, allowed: Set, created }.
 */
export async function runTool(ctx, name, input) {
  const tool = BY_NAME[name];
  if (!tool || !ctx.allowed.has(name)) return { ok: false, error: `Unknown or disallowed tool: ${String(name).slice(0, 60)}.` };
  if (roleRank(ctx.role) < roleRank(tool.minRole)) return { ok: false, error: `${ROLE_DENIED} (${name} needs the ${tool.minRole} role; this run has ${ctx.role || "no"} access).` };
  const errors = validateInput(tool.inputSchema, input ?? {});
  if (errors.length) return { ok: false, error: `Invalid input: ${errors.slice(0, 5).join(" ")}` };
  try {
    return { ok: true, result: capResult(await tool.handler(ctx, input ?? {})) };
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    console.error("[tool]", name, e);
    return { ok: false, error: "The tool failed unexpectedly." };
  }
}
