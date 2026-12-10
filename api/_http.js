// Small HTTP helpers shared by route modules.
import { getUser, kvIncr, appGet } from "./_store.js";
import { readToken, COOKIE } from "./_session.js";

export const ok = (body, cookies) => ({ status: 200, body, cookies });
export const created = (body) => ({ status: 201, body });
export const fail = (status, error) => ({ status, body: { error } });

export async function currentUser(req) {
  const data = readToken(req.cookies[COOKIE]);
  if (!data) return null;
  const user = await getUser(data.sub);
  // Tokens minted before a password reset/change carry an older version and stop working.
  return user && (data.v || 0) === (user.sessionVersion || 0) ? user : null;
}

const adminEmails = () => (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
// Admin needs a verified email on the admin list (defense in depth: every email account is verified at creation).
export const isAdmin = (user) => Boolean(user?.email && user.emailVerifiedAt && adminEmails().includes(user.email));

/** Wraps a handler so it only runs for a signed-in user: fn(req, user). */
export const authed = (fn) => async (req) => {
  const user = await currentUser(req);
  if (!user) return fail(401, "Not signed in.");
  return fn(req, user);
};
/* ── workspaces: personal (partition = user id) or an organization (partition = "org:<id>") ── */
export const ROLES = ["viewer", "member", "admin", "owner"];
export const roleRank = (role) => ROLES.indexOf(role);
export const orgPartition = (orgId) => `org:${orgId}`;
export const validOrgId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{6,32}$/.test(v);
export const ROLE_DENIED = "Your role can't do this.";
/**
 * Resolves the workspace named by the X-Workspace header for this user.
 * Returns { u, orgId, role, org } or null when the workspace doesn't exist or the user isn't a member.
 * Org ids never contain "@", so "org:<id>" can't collide with a user id (emails / "phone:+…").
 */
// The deployed CloudFront origin request policy forwards only an allow-list of headers (not X-Workspace),
// but forwards all query strings, so the client also sends ?ws=<id>. If both are present they must agree.
export function requestedWorkspace(req) {
  const h = req.headers?.["x-workspace"];
  const q = req.query?.ws;
  const header = typeof h === "string" ? h.trim() : "";
  const query = typeof q === "string" ? q.trim() : "";
  if (header && query && header !== query) return null;
  return header || query || "personal";
}
export const resolveWorkspace = (req, user) => {
  const raw = requestedWorkspace(req);
  return raw === null ? Promise.resolve(null) : resolveWorkspaceId(raw, user);
};
/** Same check for an explicit id ("personal" or an org id), used by the /api/orgs/:id routes. */
export async function resolveWorkspaceId(raw, user) {
  if (raw === "" || raw === "personal") return { u: user.id, orgId: null, role: "owner", org: null };
  if (!validOrgId(raw)) return null;
  const u = orgPartition(raw);
  const [org, member] = await Promise.all([appGet(u, "ORG"), appGet(u, `MEMBER#${user.id}`)]);
  if (!org || org.deletedAt || !member || roleRank(member.role) < 0) return null;
  return { u, orgId: raw, role: member.role, org, member };
}
/** Default minimum role per method: reads for viewers, writes for members. */
export const defaultRole = (method) => (method === "GET" || method === "HEAD" ? "viewer" : "member");
/**
 * Wraps a workspace handler: signed-in user, resolved workspace, role check. fn(req, ws, user).
 * Non-members get 404 so org ids aren't confirmed to outsiders.
 */
export const inWorkspace = (fn, { role } = {}) => authed(async (req, user) => {
  const ws = await resolveWorkspace(req, user);
  if (!ws) return fail(404, "Workspace not found.");
  if (roleRank(ws.role) < roleRank(role || defaultRole(req.method))) return fail(403, ROLE_DENIED);
  return fn(req, ws, user);
});
export const adminOnly = (fn) => authed(async (req, user) => (isAdmin(user) ? fn(req, user) : fail(403, "Admins only.")));

/** Fixed-window rate limit. Returns an error response when over the limit. */
export async function limit(key, max, windowSec, message = "Too many requests. Try again later.") {
  const n = await kvIncr(`rl:${key}`, windowSec);
  return n > max ? fail(429, message) : null;
}

/* ── input validation ── */
export class InputError extends Error {}
export function str(value, { field, max = 200, min = 0, required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new InputError(`${field} is required.`);
    return undefined;
  }
  if (typeof value !== "string") throw new InputError(`${field} must be text.`);
  const v = value.trim();
  if (required && !v) throw new InputError(`${field} is required.`);
  if (v.length < min) throw new InputError(`${field} must be at least ${min} characters.`);
  if (v.length > max) throw new InputError(`${field} must be at most ${max} characters.`);
  return v;
}
export function oneOf(value, allowed, field, { required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new InputError(`${field} is required.`);
    return undefined;
  }
  if (!allowed.includes(value)) throw new InputError(`${field} must be one of: ${allowed.join(", ")}.`);
  return value;
}
export function bool(value, field) {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new InputError(`${field} must be true or false.`);
  return value;
}
export function dateOnly(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw new InputError(`${field} must be a date like 2026-12-31.`);
  return value;
}
/** Removes undefined keys so partial updates only touch provided fields. */
export const defined = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
