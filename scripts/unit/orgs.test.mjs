// Organizations (Phase 2): workspaces, roles, invites and isolation, run through dispatch() against the
// in-memory store. The environment is sanitized first (same rules as the local test server), so no email,
// SMS, AWS or Bedrock call can happen; invite links come back on the demo path.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { sanitizeEnv } from "../test-server.mjs";

let dispatch, store, smtpConfigured;
before(async () => {
  const clean = sanitizeEnv(process.env, { port: 4199 });
  for (const k of Object.keys(process.env)) if (!(k in clean)) delete process.env[k];
  Object.assign(process.env, clean);
  ({ dispatch } = await import("../../api/handler.js"));
  store = await import("../../api/_store.js");
  ({ smtpConfigured } = await import("../../api/_mailer.js"));
});

let ipSeq = 0;
/** Calls the API like the browser would. ws: "personal" | orgId | undefined (no header). */
async function call(session, method, path, body, ws) {
  const [p, query = ""] = path.split("?");
  const headers = {};
  if (ws) headers["x-workspace"] = ws;
  const res = await dispatch({
    method, path: p, query, headers, cookies: session ? [session] : [],
    rawBody: body === undefined ? "" : JSON.stringify(body), sourceIp: `10.0.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250}`,
  });
  return res;
}
/** Demo OTP sign-in (creates the account with a verified email). Returns the session cookie pair. */
async function signIn(email) {
  const send = await call(null, "POST", "/api/otp", { action: "send", channel: "email", email, purpose: "login" });
  assert.equal(send.status, 200, JSON.stringify(send.body));
  assert.equal(send.body.demo, true);
  const verify = await call(null, "POST", "/api/otp", { action: "verify", channel: "email", email, code: send.body.code, purpose: "login" });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  return verify.cookies[0].split(";")[0];
}
const tokenOf = (link) => link.split("/invite/")[1];
let n = 0;
const uniq = (name) => `${name}${++n}-${Date.now()}@example.com`;

async function orgWith(ownerEmail) {
  const owner = await signIn(ownerEmail);
  const res = await call(owner, "POST", "/api/orgs", { name: "Acme Labs" });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { owner, org: res.body.org };
}
async function inviteAndAccept(owner, orgId, email, role) {
  const inv = await call(owner, "POST", `/api/orgs/${orgId}/invites`, { email, role });
  assert.equal(inv.status, 201, JSON.stringify(inv.body));
  const s = await signIn(email);
  const acc = await call(s, "POST", `/api/invites/${tokenOf(inv.body.link)}/accept`);
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  return s;
}

test("sanitized env: mailer is unconfigured, so invites use the demo path", () => {
  assert.equal(smtpConfigured(), false);
  assert.equal(process.env.APP_TABLE, undefined);
});

test("create org: creator is owner, it is listed with the role, org settings readable", async () => {
  const { owner, org } = await orgWith(uniq("owner"));
  assert.equal(org.role, "owner");
  assert.match(org.slug, /^acme-labs-/);
  const mine = await call(owner, "GET", "/api/orgs");
  assert.deepEqual(mine.body.orgs.map((o) => [o.id, o.role]), [[org.id, "owner"]]);
  const settings = await call(owner, "GET", "/api/settings", undefined, org.id);
  assert.equal(settings.body.settings.workspaceName, "Acme Labs");
  const bad = await call(owner, "POST", "/api/orgs", { name: "" });
  assert.equal(bad.status, 400);
});

test("invite → accept with the right email; token stored only as a hash; single use", async () => {
  const { owner, org } = await orgWith(uniq("owner"));
  const email = uniq("bob");
  const inv = await call(owner, "POST", `/api/orgs/${org.id}/invites`, { email, role: "member" });
  assert.equal(inv.status, 201);
  assert.equal(inv.body.demo, true);
  assert.match(inv.body.link, /^http:\/\/127\.0\.0\.1:4199\/invite\/[A-Za-z0-9_-]{43}$/);
  const token = tokenOf(inv.body.link);
  const rec = await store.appGet(`org:${org.id}`, `INVITE#${inv.body.invite.id}`);
  assert.ok(rec.tokenHash && rec.tokenHash !== token && !JSON.stringify(rec).includes(token));
  assert.ok(Date.parse(rec.expiresAt) - Date.now() > 6.9 * 86400e3);
  const preview = await call(null, "GET", `/api/invites/${token}`);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.invite.orgName, "Acme Labs");
  const anon = await call(null, "POST", `/api/invites/${token}/accept`);
  assert.equal(anon.status, 401);
  const bob = await signIn(email);
  const acc = await call(bob, "POST", `/api/invites/${token}/accept`);
  assert.equal(acc.status, 200);
  assert.equal(acc.body.org.role, "member");
  const again = await call(bob, "POST", `/api/invites/${token}/accept`);
  assert.equal(again.status, 404, "reused token is rejected");
  const list = await call(bob, "GET", "/api/orgs");
  assert.equal(list.body.orgs[0].role, "member");
});

test("invite rejects the wrong email and expired tokens; already-member gets a friendly message", async () => {
  const { owner, org } = await orgWith(uniq("owner"));
  const email = uniq("carol");
  const inv = await call(owner, "POST", `/api/orgs/${org.id}/invites`, { email, role: "viewer" });
  const token = tokenOf(inv.body.link);
  const mallory = await signIn(uniq("mallory"));
  const wrong = await call(mallory, "POST", `/api/invites/${token}/accept`);
  assert.equal(wrong.status, 403);
  assert.match(wrong.body.error, /This invite is for/);
  // expire it
  const sk = `INVITE#${inv.body.invite.id}`;
  const rec = await store.appGet(`org:${org.id}`, sk);
  await store.appPut(`org:${org.id}`, sk, { ...rec, expiresAt: new Date(Date.now() - 1000).toISOString() });
  const carol = await signIn(email);
  const expired = await call(carol, "POST", `/api/invites/${token}/accept`);
  assert.equal(expired.status, 410);
  // resend issues a fresh token; the old one stops working
  const resent = await call(owner, "POST", `/api/orgs/${org.id}/invites/${inv.body.invite.id}/resend`);
  assert.equal(resent.status, 200);
  const old = await call(carol, "POST", `/api/invites/${token}/accept`);
  assert.equal(old.status, 404);
  assert.equal((await call(carol, "POST", `/api/invites/${tokenOf(resent.body.link)}/accept`)).status, 200);
  // already a member
  const dupe = await call(owner, "POST", `/api/orgs/${org.id}/invites`, { email, role: "member" });
  assert.equal(dupe.status, 409);
  const garbage = await call(carol, "POST", "/api/invites/not-a-token/accept");
  assert.equal(garbage.status, 404);
});

test("accepting while already a member returns a friendly message", async () => {
  const { owner, org } = await orgWith(uniq("owner"));
  const email = uniq("dave");
  const inv1 = await call(owner, "POST", `/api/orgs/${org.id}/invites`, { email, role: "member" });
  const dave = await signIn(email);
  // a second invite issued before the first is accepted replaces it (one pending invite per email)
  const inv2 = await call(owner, "POST", `/api/orgs/${org.id}/invites`, { email, role: "viewer" });
  assert.equal((await call(dave, "POST", `/api/invites/${tokenOf(inv1.body.link)}/accept`)).status, 404);
  assert.equal((await call(dave, "POST", `/api/invites/${tokenOf(inv2.body.link)}/accept`)).body.org.role, "viewer");
  // manual: put a pending invite for an existing member, accept → alreadyMember
  const inv3 = await call(owner, "POST", `/api/orgs/${org.id}/invites`, { email: uniq("x"), role: "member" });
  const rec = await store.appGet(`org:${org.id}`, `INVITE#${inv3.body.invite.id}`);
  const xEmail = rec.email;
  const x = await signIn(xEmail);
  assert.equal((await call(x, "POST", `/api/invites/${tokenOf(inv3.body.link)}/accept`)).status, 200);
  const inv4 = await call(owner, "POST", `/api/orgs/${org.id}/invites`, { email: uniq("y"), role: "member" });
  const rec4 = await store.appGet(`org:${org.id}`, `INVITE#${inv4.body.invite.id}`);
  await store.appPut(`org:${org.id}`, rec4.sk, { ...rec4, email: xEmail });
  const again = await call(x, "POST", `/api/invites/${tokenOf(inv4.body.link)}/accept`);
  assert.equal(again.status, 200);
  assert.equal(again.body.alreadyMember, true);
  assert.match(again.body.message, /already a member/);
});

test("roles: viewer reads only, member builds, admin manages members/rules/integrations, owner deletes", async () => {
  const { owner, org } = await orgWith(uniq("owner"));
  const viewer = await inviteAndAccept(owner, org.id, uniq("viewer"), "viewer");
  const member = await inviteAndAccept(owner, org.id, uniq("member"), "member");
  const adminEmail = uniq("admin");
  const admin = await inviteAndAccept(owner, org.id, adminEmail, "admin");
  const W = org.id;
  // viewer
  assert.equal((await call(viewer, "GET", "/api/projects", undefined, W)).status, 200);
  const vp = await call(viewer, "POST", "/api/projects", { name: "Nope" }, W);
  assert.equal(vp.status, 403);
  assert.equal(vp.body.error, "Your role can't do this.");
  assert.equal((await call(viewer, "POST", "/api/copilot", { message: "hi" }, W)).status, 403);
  assert.equal((await call(viewer, "POST", "/api/orgs/" + W + "/invites", { email: uniq("z"), role: "viewer" })).status, 403);
  // member
  const proj = await call(member, "POST", "/api/projects", { name: "Launch" }, W);
  assert.equal(proj.status, 201);
  const pid = proj.body.project.id;
  assert.equal((await call(member, "POST", "/api/tasks", { projectId: pid, title: "Do it" }, W)).status, 201);
  const agent = await call(member, "POST", "/api/agents", { projectId: pid, name: "Sum", action: "summarize" }, W);
  assert.equal(agent.status, 201);
  assert.equal((await call(member, "PATCH", "/api/settings", { workspaceName: "X" }, W)).status, 403);
  assert.equal((await call(member, "POST", "/api/rules", { projectId: pid, agentId: agent.body.agent.id, trigger: "task_created" }, W)).status, 403);
  assert.equal((await call(member, "POST", "/api/integrations", { projectId: pid, type: "email" }, W)).status, 403);
  assert.equal((await call(member, "GET", `/api/orgs/${W}/invites`)).status, 403);
  assert.equal((await call(member, "PATCH", `/api/orgs/${W}`, { name: "Hacked" })).status, 403);
  // admin
  assert.equal((await call(admin, "POST", "/api/rules", { projectId: pid, agentId: agent.body.agent.id, trigger: "task_created" }, W)).status, 201);
  assert.equal((await call(admin, "PATCH", "/api/settings", { timezone: "UTC" }, W)).status, 200);
  assert.equal((await call(admin, "PATCH", `/api/orgs/${W}`, { name: "Acme Two" })).status, 200);
  assert.equal((await call(admin, "POST", `/api/orgs/${W}/invites`, { email: uniq("n"), role: "admin" })).status, 403, "admins can't create admins");
  assert.equal((await call(admin, "POST", `/api/orgs/${W}/invites`, { email: uniq("n"), role: "member" })).status, 201);
  const ms = (await call(admin, "GET", `/api/orgs/${W}/members`)).body.members;
  const ownerRow = ms.find((m) => m.role === "owner");
  const viewerRow = ms.find((m) => m.role === "viewer");
  assert.equal((await call(admin, "PATCH", `/api/orgs/${W}/members/${encodeURIComponent(ownerRow.userId)}`, { role: "member" })).status, 403, "admin can't demote an owner");
  assert.equal((await call(admin, "PATCH", `/api/orgs/${W}/members/${encodeURIComponent(viewerRow.userId)}`, { role: "member" })).status, 200);
  assert.equal((await call(viewer, "POST", "/api/projects", { name: "Now ok" }, W)).status, 201, "promoted viewer can write");
  assert.equal((await call(admin, "DELETE", `/api/orgs/${W}`, { confirm: "Acme Two" })).status, 403);
  // owner changes admins
  assert.equal((await call(owner, "PATCH", `/api/orgs/${W}/members/${encodeURIComponent(adminEmail)}`, { role: "viewer" })).status, 200);
  assert.equal((await call(admin, "POST", "/api/projects", { name: "x" }, W)).status, 403, "demoted admin is a viewer now");
  // team activity records who did what
  const act = await call(member, "GET", `/api/orgs/${W}/activity`);
  assert.equal(act.status, 200);
  assert.ok(act.body.activity.some((a) => a.type === "project_created" && a.actorId));
  // owner deletes the org
  assert.equal((await call(owner, "DELETE", `/api/orgs/${W}`, { confirm: "wrong" })).status, 400);
  assert.equal((await call(owner, "DELETE", `/api/orgs/${W}`, { confirm: "Acme Two" })).status, 200);
  assert.equal((await call(member, "GET", "/api/projects", undefined, W)).status, 404);
  assert.deepEqual((await call(member, "GET", "/api/orgs")).body.orgs, []);
});

test("cross-workspace isolation: no access to other orgs or other users' personal data", async () => {
  const a = await orgWith(uniq("alice"));
  const b = await orgWith(uniq("bobby"));
  await call(b.owner, "POST", "/api/projects", { name: "Secret B" }, b.org.id);
  // A can't read or write org B
  assert.equal((await call(a.owner, "GET", "/api/projects", undefined, b.org.id)).status, 404);
  assert.equal((await call(a.owner, "POST", "/api/projects", { name: "x" }, b.org.id)).status, 404);
  assert.equal((await call(a.owner, "GET", `/api/orgs/${b.org.id}/members`)).status, 404);
  assert.equal((await call(a.owner, "GET", `/api/orgs/${b.org.id}`)).status, 404);
  // header can't address someone's personal partition or an arbitrary partition key
  const bEmail = (await call(b.owner, "GET", "/api/auth/me")).body.user.email;
  await call(b.owner, "POST", "/api/projects", { name: "B personal" });
  for (const ws of [bEmail, `org:${b.org.id}`, "../x", "phone:+15550000000"]) {
    const r = await call(a.owner, "GET", "/api/projects", undefined, ws);
    assert.equal(r.status, 404, `ws=${ws}`);
  }
  // header and ?ws= must agree
  assert.equal((await call(a.owner, "GET", `/api/projects?ws=${b.org.id}`, undefined, a.org.id)).status, 404);
  assert.equal((await call(a.owner, "GET", `/api/projects?ws=${a.org.id}`)).status, 200);
  // org data doesn't leak into personal and vice versa
  const personal = (await call(b.owner, "GET", "/api/projects")).body.projects.map((p) => p.name);
  assert.deepEqual(personal, ["B personal"]);
  const inOrg = (await call(b.owner, "GET", "/api/projects", undefined, b.org.id)).body.projects.map((p) => p.name);
  assert.deepEqual(inOrg, ["Secret B"]);
});

test("last owner can't leave or be demoted; transfer ownership works", async () => {
  const { owner, org } = await orgWith(uniq("owner"));
  const me = (await call(owner, "GET", "/api/auth/me")).body.user;
  assert.equal((await call(owner, "POST", `/api/orgs/${org.id}/leave`)).status, 400);
  assert.equal((await call(owner, "PATCH", `/api/orgs/${org.id}/members/${encodeURIComponent(me.id)}`, { role: "admin" })).status, 400);
  const email = uniq("heir");
  const heir = await inviteAndAccept(owner, org.id, email, "member");
  assert.equal((await call(heir, "POST", `/api/orgs/${org.id}/transfer`, { userId: me.id })).status, 403);
  assert.equal((await call(owner, "POST", `/api/orgs/${org.id}/transfer`, { userId: email })).status, 200);
  const roles = Object.fromEntries((await call(heir, "GET", `/api/orgs/${org.id}/members`)).body.members.map((m) => [m.userId, m.role]));
  assert.deepEqual(roles, { [email]: "owner", [me.id]: "admin" });
  assert.equal((await call(heir, "POST", `/api/orgs/${org.id}/leave`)).status, 400, "new sole owner can't leave");
  assert.equal((await call(owner, "POST", `/api/orgs/${org.id}/leave`)).status, 200, "former owner (now admin) can leave");
  assert.equal((await call(owner, "GET", "/api/projects", undefined, org.id)).status, 404);
});

test("personal workspace behaves as before (no header, or X-Workspace: personal)", async () => {
  const s = await signIn(uniq("solo"));
  const me = (await call(s, "GET", "/api/auth/me")).body.user;
  const p = await call(s, "POST", "/api/projects", { name: "Mine" });
  assert.equal(p.status, 201);
  // stored under the user id exactly as before (no migration)
  assert.ok(await store.appGet(me.id, `PROJ#${p.body.project.id}`));
  const viaHeader = await call(s, "GET", "/api/projects", undefined, "personal");
  assert.deepEqual(viaHeader.body.projects.map((x) => x.name), ["Mine"]);
  assert.equal((await call(s, "PATCH", "/api/settings", { workspaceName: "Solo" })).status, 200);
  assert.equal((await call(s, "POST", "/api/rules", { projectId: p.body.project.id, agentId: "nope", trigger: "task_created" })).status, 404);
  assert.equal((await call(s, "GET", "/api/usage")).status, 200);
  assert.equal((await call(s, "GET", "/api/admin/health")).status, 403, "system health stays platform-admin only");
  assert.equal((await call(null, "GET", "/api/projects")).status, 401);
});

test("AI in an org is charged to the acting user: runs record actorId, usage is per user", async () => {
  const { owner, org } = await orgWith(uniq("owner"));
  const email = uniq("runner");
  const member = await inviteAndAccept(owner, org.id, email, "member");
  const W = org.id;
  const pid = (await call(member, "POST", "/api/projects", { name: "AI" }, W)).body.project.id;
  const tid = (await call(member, "POST", "/api/tasks", { projectId: pid, title: "Sum me" }, W)).body.task.id;
  const aid = (await call(member, "POST", "/api/agents", { projectId: pid, name: "S", action: "summarize" }, W)).body.agent.id;
  const run = await call(member, "POST", `/api/agents/${aid}/run`, { taskId: tid }, W);
  assert.equal(run.status, 201);
  assert.equal(run.body.run.actorId, email);
  await new Promise((r) => setTimeout(r, 50)); // local worker runs in the background; AI limits are 0 in tests
  const done = (await call(member, "GET", `/api/runs/${encodeURIComponent(run.body.run.id)}`, undefined, W)).body.run;
  assert.equal(done.status, "failed");
  assert.match(done.error, /limit/i, "the per-user limit was checked (no Bedrock call)");
  const usage = await call(member, "GET", "/api/usage", undefined, W);
  assert.equal(usage.status, 200);
  assert.equal(usage.body.dailyLimitUsd, 0);
});
