// Shared workspace helpers: ids, settings, activity log, notifications, project integrations.
import { randomBytes } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { appGet, appPut, appQuery, getUser } from "./_store.js";
import { sendMail, smtpConfigured, escapeHtml } from "./_mailer.js";

export const newId = () => randomBytes(9).toString("base64url");
export const nowIso = () => new Date().toISOString();
/** Time-ordered key segment: ISO timestamp + random suffix (unique, sortable). */
export const timeKey = () => `${nowIso()}#${randomBytes(4).toString("hex")}`;
const ttlIn = (days) => Math.floor(Date.now() / 1000) + days * 86400;

/* ── settings ── */
export const SETTINGS_DEFAULTS = {
  workspaceName: "My workspace",
  timezone: "Asia/Kolkata",
  inAppNotifications: true,
  emailOnAutomationFailure: true,
  activityRetentionDays: 180,
};
export const RETENTION_CHOICES = [30, 90, 180, 365];

export async function getSettings(u) {
  const s = await appGet(u, "SETTINGS");
  const out = { ...SETTINGS_DEFAULTS };
  if (s) for (const key of Object.keys(SETTINGS_DEFAULTS)) if (s[key] !== undefined) out[key] = s[key];
  return out;
}

/** The signed-in user acting in the current request ({ actorId, actorName, orgId }), set by the route wrapper. */
export const actorStore = new AsyncLocalStorage();
/* ── activity log ── */
export async function logActivity(u, { type, message, projectId, entityId, actorId, actorName }) {
  const s = await getSettings(u);
  const key = timeKey();
  const actor = actorStore.getStore();
  await appPut(u, `ACT#${key}`, {
    id: key, type, message: String(message).slice(0, 300), projectId, entityId,
    actorId: actorId ?? actor?.actorId, actorName: actorName ?? actor?.actorName,
    createdAt: nowIso(), ttl: ttlIn(s.activityRetentionDays),
  });
}

/* ── notifications ── */
export async function notify(u, { title, body, link, level = "info" }) {
  const s = await getSettings(u);
  if (!s.inAppNotifications) return;
  const key = timeKey();
  await appPut(u, `NOTIF#${key}`, {
    id: key, title: String(title).slice(0, 140), body: String(body || "").slice(0, 400), link, level,
    read: false, createdAt: nowIso(), ttl: ttlIn(90),
  });
}

/* ── project integrations (Slack / Discord incoming webhooks, email) ── */
export const INTEGRATION_TYPES = {
  slack: { label: "Slack", needsUrl: true, pattern: /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]{10,}$/ },
  discord: { label: "Discord", needsUrl: true, pattern: /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}$/ },
  email: { label: "Email", needsUrl: false },
};
export const INTEGRATION_EVENTS = ["run_succeeded", "run_failed", "task_done"];

export function maskUrl(url) {
  if (!url) return null;
  try { const p = new URL(url); return `${p.host}/…${url.slice(-4)}`; } catch { return "…"; }
}

export const publicIntegration = (it) => ({
  id: it.id, projectId: it.projectId, type: it.type, label: INTEGRATION_TYPES[it.type]?.label || it.type,
  target: it.type === "email" ? it.email : maskUrl(it.url), events: it.events, enabled: it.enabled,
  createdAt: it.createdAt, lastDeliveryAt: it.lastDeliveryAt || null, lastStatus: it.lastStatus || null,
});

async function postJson(url, payload) {
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload), redirect: "error", signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Sends one message through one integration. Throws on failure. */
export async function deliver(u, integration, { title, text, link }) {
  const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");
  const full = link && appUrl ? `${appUrl}${link}` : "";
  if (integration.type === "slack") {
    await postJson(integration.url, { text: `*${title}*\n${text.slice(0, 2800)}${full ? `\n<${full}|Open in NEXORA>` : ""}` });
  } else if (integration.type === "discord") {
    await postJson(integration.url, { content: `**${title}**\n${text.slice(0, 1700)}${full ? `\n${full}` : ""}`.slice(0, 2000), allowed_mentions: { parse: [] } });
  } else if (integration.type === "email") {
    if (!smtpConfigured()) throw new Error("Email is not configured on the server.");
    await sendMail({
      to: integration.email, subject: `[NEXORA] ${title}`.slice(0, 160),
      text: `${text}${full ? `\n\nOpen: ${full}` : ""}`,
      html: `<h3>${escapeHtml(title)}</h3><pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(text)}</pre>${full ? `<p><a href="${escapeHtml(full)}">Open in NEXORA</a></p>` : ""}`,
    });
  }
}

/** Fan-out to every enabled integration of a project subscribed to `event`. Never throws. */
export async function dispatchProjectEvent(u, projectId, event, message) {
  if (!projectId) return;
  const items = await appQuery(u, { prefix: "INTEG#" });
  const targets = items.filter((it) => it.projectId === projectId && it.enabled && it.events?.includes(event));
  await Promise.all(targets.map(async (it) => {
    let status = "ok";
    try { await deliver(u, it, message); } catch (e) { status = `failed: ${e.message}`.slice(0, 120); console.error("[integration]", it.type, e.message); }
    await appPut(u, it.sk, { ...it, lastDeliveryAt: nowIso(), lastStatus: status });
  }));
}

/** Emails the account owner (used for automation failures). Never throws. */
export async function emailOwner(u, subject, text) {
  try {
    // Organizations: the org owner gets the email (the org partition is not a user id).
    const ownerId = u.startsWith("org:") ? (await appGet(u, "ORG"))?.ownerId : u;
    const user = ownerId ? await getUser(ownerId) : null;
    if (!user?.email || !smtpConfigured()) return;
    await sendMail({ to: user.email, subject: `[NEXORA] ${subject}`, text });
  } catch (e) { console.error("[email-owner]", e.message); }
}
