// Organizations: shared workspaces with roles (owner, admin, member, viewer) and email invites.
// Storage reuses the App table (pk u, sk), no new tables or indexes:
//   u = "org:<orgId>"     sk = "ORG"                  org record { id, name, slug, createdAt, ownerId, settings }
//   u = "org:<orgId>"     sk = "MEMBER#<userId>"      membership (source of truth for roles)
//   u = "org:<orgId>"     sk = "INVITE#<inviteId>"    pending invite { email, role, tokenHash, expiresAt, … }
//   u = "<userId>"        sk = "ORGM#<orgId>"         pointer so a user can list their orgs
//   u = "invite:<sha256>" sk = "INVITE"               token lookup { orgId, inviteId } (only the hash is stored)
// Org workspace data (projects, tasks, …) lives under u = "org:<orgId>" with the same sort keys as personal data.
import { createHash, randomBytes } from "node:crypto";
import { appGet, appPut, appDelete, appQuery } from "./_store.js";
import { sendMail, smtpConfigured, escapeHtml } from "./_mailer.js";
import { isProd } from "./_config.js";
import {
  ok, created, fail, authed, limit, str, oneOf, defined, InputError,
  ROLES, roleRank, orgPartition, resolveWorkspaceId, ROLE_DENIED,
} from "./_http.js";
import { newId, nowIso, getSettings, logActivity, actorStore } from "./_workspace.js";

const INVITE_TTL_MS = 7 * 86400 * 1000;
const MAX_ORGS_PER_USER = 20;
const MAX_MEMBERS = 100;
const MAX_PENDING_INVITES = 50;
const normEmail = (v) => String(v || "").trim().toLowerCase();
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254;
const hashToken = (token) => createHash("sha256").update(token).digest("hex");
const validToken = (t) => typeof t === "string" && /^[A-Za-z0-9_-]{43}$/.test(t);
const slugify = (name) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "org";
const displayName = (user) => user.name || user.email || user.phone || user.id;
const strip = (item) => { if (!item) return item; const { u: _u, sk: _sk, ttl: _ttl, ...rest } = item; return rest; };
const publicOrg = (org, role) => ({ id: org.id, name: org.name, slug: org.slug, createdAt: org.createdAt, ownerId: org.ownerId, settings: org.settings || {}, ...(role ? { role } : {}) });
const publicInvite = (i) => ({ id: i.id, email: i.email, role: i.role, invitedBy: i.invitedByName, createdAt: i.createdAt, lastSentAt: i.lastSentAt, expiresAt: i.expiresAt, expired: Date.parse(i.expiresAt) <= Date.now() });
const members = (u) => appQuery(u, { prefix: "MEMBER#" });
const ownerCount = (list) => list.filter((m) => m.role === "owner").length;

/** Can `actor` change a member from `from` to `to` (or remove them when `to` is null)? */
function canManage(actorRole, from, to) {
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return roleRank(from) < roleRank("admin") && (to === null || roleRank(to) < roleRank("admin"));
  return false;
}
/** Roles an inviter may hand out: owners up to admin, admins up to member. Owners are made by transfer/promotion. */
const invitableRoles = (actorRole) => (actorRole === "owner" ? ["admin", "member", "viewer"] : actorRole === "admin" ? ["member", "viewer"] : []);

/**
 * Org routes take the org from the path (:id). Same central membership check as the X-Workspace resolver;
 * non-members get 404. fn(req, ws, user) runs with the acting user in async context (for activity).
 */
const orgRoute = (fn, { role = "viewer", rate } = {}) => authed(async (req, user) => {
  const ws = await resolveWorkspaceId(req.params.id, user);
  if (!ws?.orgId) return fail(404, "Organization not found.");
  if (roleRank(ws.role) < roleRank(role)) return fail(403, ROLE_DENIED);
  if (rate) { const limited = await limit(`org-write:${user.id}`, 120, 3600); if (limited) return limited; }
  try {
    return await actorStore.run({ actorId: user.id, actorName: displayName(user), orgId: ws.orgId }, () => fn(req, ws, user));
  } catch (e) { if (e instanceof InputError) return fail(e.status || 400, e.message); throw e; }
});
const userRoute = (fn) => authed(async (req, user) => {
  try { return await fn(req, user); }
  catch (e) { if (e instanceof InputError) return fail(e.status || 400, e.message); throw e; }
});
async function setRole(ws, member, role) {
  const next = { ...member, role, updatedAt: nowIso() };
  await appPut(ws.u, member.sk, next);
  const ptr = await appGet(member.userId, `ORGM#${ws.orgId}`);
  await appPut(member.userId, `ORGM#${ws.orgId}`, { ...(ptr || { orgId: ws.orgId, joinedAt: member.joinedAt }), role });
  return next;
}
async function removeMembership(ws, member) {
  await appDelete(ws.u, member.sk);
  await appDelete(member.userId, `ORGM#${ws.orgId}`);
}
const publicMember = (m) => ({ userId: m.userId, email: m.email || null, phone: m.phone || null, name: m.name || null, role: m.role, joinedAt: m.joinedAt });

/* ═══ my organizations ═══ */
const listMyOrgs = userRoute(async (req, user) => {
  const ptrs = await appQuery(user.id, { prefix: "ORGM#" });
  const rows = await Promise.all(ptrs.map(async (p) => {
    const u = orgPartition(p.orgId);
    const [org, m] = await Promise.all([appGet(u, "ORG"), appGet(u, `MEMBER#${user.id}`)]);
    return org && !org.deletedAt && m ? publicOrg(org, m.role) : null; // the membership record is authoritative
  }));
  return ok({ orgs: rows.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)) });
});
const createOrg = userRoute(async (req, user) => {
  const limited = await limit(`org-create:${user.id}`, 10, 3600, "You created a lot of organizations. Try again later.");
  if (limited) return limited;
  const name = str(req.body.name, { field: "Organization name", min: 2, max: 60, required: true });
  if ((await appQuery(user.id, { prefix: "ORGM#" })).length >= MAX_ORGS_PER_USER) return fail(400, `You can be in up to ${MAX_ORGS_PER_USER} organizations.`);
  const id = newId();
  const u = orgPartition(id);
  const now = nowIso();
  const org = { id, name, slug: `${slugify(name)}-${id.slice(0, 4).toLowerCase()}`, createdAt: now, ownerId: user.id, settings: {} };
  await appPut(u, "ORG", org);
  await appPut(u, `MEMBER#${user.id}`, { userId: user.id, email: user.email, phone: user.phone, name: user.name, role: "owner", joinedAt: now });
  await appPut(user.id, `ORGM#${id}`, { orgId: id, role: "owner", joinedAt: now });
  await appPut(u, "SETTINGS", { ...(await getSettings(u)), workspaceName: name });
  await actorStore.run({ actorId: user.id, actorName: displayName(user), orgId: id }, () =>
    logActivity(u, { type: "org_created", message: `Created organization "${name}"`, entityId: id }));
  return created({ org: publicOrg(org, "owner") });
});

/* ═══ one organization ═══ */
const getOrg = orgRoute(async (req, ws) => ok({ org: publicOrg(ws.org, ws.role) }));
const patchOrg = orgRoute(async (req, ws) => {
  const b = req.body;
  const name = str(b.name, { field: "Organization name", min: 2, max: 60 });
  const settings = b.settings === undefined ? undefined : (() => {
    if (typeof b.settings !== "object" || b.settings === null || Array.isArray(b.settings)) throw new InputError("Settings must be an object.");
    return defined({ description: str(b.settings.description, { field: "Description", max: 300 }) ?? (b.settings.description === "" ? "" : undefined) });
  })();
  if (name === undefined && settings === undefined) return fail(400, "Nothing to update.");
  const next = { ...ws.org, ...(name ? { name } : {}), settings: { ...(ws.org.settings || {}), ...(settings || {}) }, updatedAt: nowIso() };
  await appPut(ws.u, "ORG", next);
  if (name && name !== ws.org.name) {
    await appPut(ws.u, "SETTINGS", { ...(await getSettings(ws.u)), workspaceName: name });
    await logActivity(ws.u, { type: "org_renamed", message: `Renamed the organization to "${name}"`, entityId: ws.orgId });
  }
  return ok({ org: publicOrg(next, ws.role) });
}, { role: "admin", rate: true });
const deleteOrg = orgRoute(async (req, ws) => {
  if (req.body.confirm !== ws.org.name) return fail(400, "Type the organization name to confirm.");
  const list = await members(ws.u);
  await Promise.all(list.map((m) => appDelete(m.userId, `ORGM#${ws.orgId}`)));
  const invites = await appQuery(ws.u, { prefix: "INVITE#" });
  await Promise.all(invites.map((i) => appDelete(`invite:${i.tokenHash}`, "INVITE")));
  // Best-effort data deletion; the tombstone below makes the workspace unreachable even if some items remain.
  for (let pass = 0; pass < 20; pass++) {
    const items = (await appQuery(ws.u, { from: "", to: "\uffff", limit: 500 })).filter((it) => it.sk !== "ORG");
    if (!items.length) break;
    await Promise.all(items.map((it) => appDelete(ws.u, it.sk)));
  }
  await appPut(ws.u, "ORG", { id: ws.orgId, name: ws.org.name, ownerId: ws.org.ownerId, createdAt: ws.org.createdAt, deletedAt: nowIso() });
  return ok({ ok: true });
}, { role: "owner", rate: true });

/* ═══ members ═══ */
const listMembers = orgRoute(async (req, ws) => {
  const list = (await members(ws.u)).map(publicMember).sort((a, b) => roleRank(b.role) - roleRank(a.role) || (a.email || "").localeCompare(b.email || ""));
  return ok({ members: list, myRole: ws.role });
});
async function mustMember(ws, userId) {
  const m = userId ? await appGet(ws.u, `MEMBER#${userId}`) : null;
  if (!m) throw Object.assign(new InputError("Member not found."), { status: 404 });
  return m;
}
const patchMember = orgRoute(async (req, ws) => {
  const role = oneOf(req.body.role, ROLES, "Role", { required: true });
  const target = await mustMember(ws, req.params.userId);
  if (target.role === role) return ok({ member: publicMember(target) });
  if (!canManage(ws.role, target.role, role)) return fail(403, ROLE_DENIED);
  if (target.role === "owner" && role !== "owner" && ownerCount(await members(ws.u)) <= 1) return fail(400, "An organization needs at least one owner. Make someone else owner first.");
  const next = await setRole(ws, target, role);
  await logActivity(ws.u, { type: "member_role_changed", message: `Changed ${target.email || target.name || target.userId} from ${target.role} to ${role}`, entityId: target.userId });
  return ok({ member: publicMember(next) });
}, { role: "admin", rate: true });
const removeMember = orgRoute(async (req, ws, user) => {
  const target = await mustMember(ws, req.params.userId);
  if (target.userId === user.id) return fail(400, "Use Leave organization to remove yourself.");
  if (!canManage(ws.role, target.role, null)) return fail(403, ROLE_DENIED);
  if (target.role === "owner" && ownerCount(await members(ws.u)) <= 1) return fail(400, "An organization needs at least one owner.");
  await removeMembership(ws, target);
  await logActivity(ws.u, { type: "member_removed", message: `Removed ${target.email || target.name || target.userId} from the organization`, entityId: target.userId });
  return ok({ ok: true });
}, { role: "admin", rate: true });
const leaveOrg = orgRoute(async (req, ws) => {
  if (ws.role === "owner" && ownerCount(await members(ws.u)) <= 1) return fail(400, "You're the only owner. Transfer ownership or delete the organization instead.");
  await removeMembership(ws, ws.member);
  await logActivity(ws.u, { type: "member_left", message: "Left the organization", entityId: ws.member.userId });
  return ok({ ok: true });
}, { rate: true });
const transferOwnership = orgRoute(async (req, ws, user) => {
  const target = await mustMember(ws, typeof req.body.userId === "string" ? req.body.userId : "");
  if (target.userId === user.id) return fail(400, "Pick another member.");
  await setRole(ws, target, "owner");
  await setRole(ws, ws.member, "admin");
  await appPut(ws.u, "ORG", { ...ws.org, ownerId: target.userId, updatedAt: nowIso() });
  await logActivity(ws.u, { type: "ownership_transferred", message: `Transferred ownership to ${target.email || target.name || target.userId}`, entityId: target.userId });
  return ok({ ok: true });
}, { role: "owner", rate: true });

/* ═══ invites ═══ */
function inviteOrigin(req) {
  const fromEnv = (process.env.APP_URL || "").replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  const host = String(req.headers?.host || "").replace(/[^A-Za-z0-9.:[\]-]/g, "");
  return host ? `${isProd() ? "https" : "http"}://${host}` : "";
}
/** Issues a fresh token for an invite record, saves it with the lookup pointer, and emails the link. */
async function issueAndSend(req, ws, user, invite) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();
  if (invite.tokenHash) await appDelete(`invite:${invite.tokenHash}`, "INVITE");
  const next = { ...invite, tokenHash, expiresAt, lastSentAt: nowIso() };
  await appPut(ws.u, `INVITE#${invite.id}`, next);
  await appPut(`invite:${tokenHash}`, "INVITE", { orgId: ws.orgId, inviteId: invite.id, ttl: Math.floor(Date.parse(expiresAt) / 1000) + 30 * 86400 });
  const link = `${inviteOrigin(req)}/invite/${token}`;
  const orgName = ws.org.name;
  const by = displayName(user);
  if (smtpConfigured()) {
    try {
      await sendMail({
        to: invite.email,
        subject: `${by} invited you to ${orgName} on NEXORA`,
        text: `${by} invited you to join "${orgName}" on NEXORA as ${invite.role}.\n\nAccept the invite: ${link}\n\nSign in or create an account with ${invite.email} to accept. The link expires in 7 days and works once.`,
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;background:#050d12;color:#e8f8f2;border-radius:14px">
          <h2 style="margin:0 0 8px;color:#67e8d2">NEXORA/AI</h2>
          <p>${escapeHtml(by)} invited you to join <b>${escapeHtml(orgName)}</b> as <b>${escapeHtml(invite.role)}</b>.</p>
          <p style="margin:22px 0"><a href="${escapeHtml(link)}" style="background:#67e8d2;color:#04110e;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:700">Accept invite</a></p>
          <p style="color:#7fa89e;font-size:13px">Sign in or create an account with ${escapeHtml(invite.email)} to accept. The link expires in 7 days and works once.</p>
        </div>`,
      });
    } catch (e) {
      console.error("[invite] send failed:", e.message);
      return { error: fail(502, "We couldn't send the invite email. Try Resend shortly.") , invite: next };
    }
    return { invite: next, delivery: { demo: false } };
  }
  if (isProd()) return { error: fail(503, "Email delivery is not configured."), invite: next };
  console.log(`[invite-demo] ${invite.email} -> ${link}`);
  return { invite: next, delivery: { demo: true, link, message: "Demo mode: no email provider configured. Invite link returned for testing." } };
}
const listInvites = orgRoute(async (req, ws) => {
  const items = await appQuery(ws.u, { prefix: "INVITE#" });
  return ok({ invites: items.map(publicInvite).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")) });
}, { role: "admin" });
const createInvite = orgRoute(async (req, ws, user) => {
  const limited = await limit(`invite:${user.id}`, 30, 3600, "You sent a lot of invites. Try again later.");
  if (limited) return limited;
  const email = normEmail(req.body.email);
  if (!validEmail(email)) return fail(400, "Enter a valid email address.");
  const role = oneOf(req.body.role || "member", ROLES, "Role");
  if (!invitableRoles(ws.role).includes(role)) return fail(403, ROLE_DENIED);
  const [list, pending] = await Promise.all([members(ws.u), appQuery(ws.u, { prefix: "INVITE#" })]);
  if (list.some((m) => m.email === email)) return fail(409, "That person is already a member.");
  if (list.length >= MAX_MEMBERS) return fail(400, `An organization can have up to ${MAX_MEMBERS} members.`);
  const existing = pending.find((i) => i.email === email);
  if (!existing && pending.length >= MAX_PENDING_INVITES) return fail(400, `Up to ${MAX_PENDING_INVITES} pending invites. Revoke some first.`);
  const base = existing
    ? { ...strip(existing), role }
    : { id: newId(), email, role, invitedBy: user.id, invitedByName: displayName(user), createdAt: nowIso() };
  const out = await issueAndSend(req, ws, user, base);
  if (out.error) {
    if (!existing) { await appDelete(ws.u, `INVITE#${base.id}`); await appDelete(`invite:${out.invite.tokenHash}`, "INVITE"); }
    return out.error;
  }
  await logActivity(ws.u, { type: "invite_sent", message: `Invited ${email} as ${role}`, entityId: base.id });
  return created({ invite: publicInvite(out.invite), ...out.delivery });
}, { role: "admin", rate: true });
async function mustInvite(ws, id) {
  const it = id ? await appGet(ws.u, `INVITE#${id}`) : null;
  if (!it) throw Object.assign(new InputError("Invite not found."), { status: 404 });
  return it;
}
const revokeInvite = orgRoute(async (req, ws) => {
  const it = await mustInvite(ws, req.params.inviteId);
  if (!invitableRoles(ws.role).includes(it.role)) return fail(403, ROLE_DENIED);
  await appDelete(`invite:${it.tokenHash}`, "INVITE");
  await appDelete(ws.u, it.sk);
  await logActivity(ws.u, { type: "invite_revoked", message: `Revoked the invite for ${it.email}`, entityId: it.id });
  return ok({ ok: true });
}, { role: "admin", rate: true });
const resendInvite = orgRoute(async (req, ws, user) => {
  const limited = await limit(`invite:${user.id}`, 30, 3600, "You sent a lot of invites. Try again later.");
  if (limited) return limited;
  const it = await mustInvite(ws, req.params.inviteId);
  if (!invitableRoles(ws.role).includes(it.role)) return fail(403, ROLE_DENIED);
  const out = await issueAndSend(req, ws, user, strip(it));
  if (out.error) return out.error;
  return ok({ invite: publicInvite(out.invite), ...out.delivery });
}, { role: "admin", rate: true });

/* ═══ accepting (token from the email link) ═══ */
/** Looks up a token. Returns { invite, org, u } or { error } with a user-facing message. */
async function lookupToken(token) {
  if (!validToken(token)) return { error: fail(404, "This invite link is invalid or was already used.") };
  const ptr = await appGet(`invite:${hashToken(token)}`, "INVITE");
  if (!ptr) return { error: fail(404, "This invite link is invalid or was already used.") };
  const u = orgPartition(ptr.orgId);
  const [invite, org] = await Promise.all([appGet(u, `INVITE#${ptr.inviteId}`), appGet(u, "ORG")]);
  if (!invite || invite.tokenHash !== hashToken(token) || !org || org.deletedAt) return { error: fail(404, "This invite link is invalid or was already used.") };
  if (Date.parse(invite.expiresAt) <= Date.now()) return { error: fail(410, "This invite has expired. Ask for a new one.") };
  return { invite, org, u, ptrKey: `invite:${invite.tokenHash}` };
}
const previewInvite = async (req) => {
  const limited = await limit(`invite-view:${req.ip}`, 60, 600);
  if (limited) return limited;
  const r = await lookupToken(req.params.token);
  if (r.error) return r.error;
  return ok({ invite: { orgName: r.org.name, email: r.invite.email, role: r.invite.role, invitedBy: r.invite.invitedByName, expiresAt: r.invite.expiresAt } });
};
const acceptInvite = userRoute(async (req, user) => {
  const limited = await limit(`invite-accept:${req.ip}`, 30, 600);
  if (limited) return limited;
  const r = await lookupToken(req.params.token);
  if (r.error) return r.error;
  const { invite, org, u } = r;
  if (!user.email || !user.emailVerifiedAt || user.email !== invite.email) {
    return fail(403, `This invite is for ${invite.email}. Sign in with that email to accept it.`);
  }
  const consume = async () => { await appDelete(r.ptrKey, "INVITE"); await appDelete(u, invite.sk); };
  const existing = await appGet(u, `MEMBER#${user.id}`);
  if (existing) {
    await consume();
    return ok({ org: publicOrg(org, existing.role), alreadyMember: true, message: `You're already a member of ${org.name}.` });
  }
  if ((await appQuery(user.id, { prefix: "ORGM#" })).length >= MAX_ORGS_PER_USER) return fail(400, `You can be in up to ${MAX_ORGS_PER_USER} organizations.`);
  await consume(); // single use: spend the token before granting access
  const now = nowIso();
  await appPut(u, `MEMBER#${user.id}`, { userId: user.id, email: user.email, phone: user.phone, name: user.name, role: invite.role, joinedAt: now, invitedBy: invite.invitedBy });
  await appPut(user.id, `ORGM#${org.id}`, { orgId: org.id, role: invite.role, joinedAt: now });
  await actorStore.run({ actorId: user.id, actorName: displayName(user), orgId: org.id }, () =>
    logActivity(u, { type: "member_joined", message: `Joined as ${invite.role}`, entityId: user.id }));
  return ok({ org: publicOrg(org, invite.role), alreadyMember: false });
});

/* ═══ team activity ═══ */
const orgActivity = orgRoute(async (req, ws) => {
  const max = Math.min(Number(req.query.limit) || 50, 200);
  const items = await appQuery(ws.u, { prefix: "ACT#", desc: true, limit: max });
  return ok({ activity: items.map(strip) });
});

export const orgRoutes = [
  ["GET", "/api/orgs", listMyOrgs],
  ["POST", "/api/orgs", createOrg],
  ["GET", "/api/orgs/:id", getOrg],
  ["PATCH", "/api/orgs/:id", patchOrg],
  ["DELETE", "/api/orgs/:id", deleteOrg],
  ["GET", "/api/orgs/:id/members", listMembers],
  ["PATCH", "/api/orgs/:id/members/:userId", patchMember],
  ["DELETE", "/api/orgs/:id/members/:userId", removeMember],
  ["POST", "/api/orgs/:id/leave", leaveOrg],
  ["POST", "/api/orgs/:id/transfer", transferOwnership],
  ["GET", "/api/orgs/:id/invites", listInvites],
  ["POST", "/api/orgs/:id/invites", createInvite],
  ["DELETE", "/api/orgs/:id/invites/:inviteId", revokeInvite],
  ["POST", "/api/orgs/:id/invites/:inviteId/resend", resendInvite],
  ["GET", "/api/orgs/:id/activity", orgActivity],
  ["GET", "/api/invites/:token", previewInvite],
  ["POST", "/api/invites/:token/accept", acceptInvite],
];
