// Copilot "Draft email" + Gmail connect/send, run through dispatch() against the in-memory store.
// The environment is sanitized first (no GOOGLE_*, no AWS, AI disabled), and globalThis.fetch is replaced
// so that any network call fails the test unless a test installs its own Google stub.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { sanitizeEnv } from "../test-server.mjs";

let dispatch, store;
const realFetch = globalThis.fetch;
const noNetwork = async (url) => { throw new Error(`unexpected network call: ${url}`); };
before(async () => {
  const clean = sanitizeEnv({ ...process.env, GOOGLE_CLIENT_ID: "leak", GOOGLE_CLIENT_SECRET: "leak", GMAIL_TOKEN_KEY: "leak" }, { port: 4199 });
  assert.equal(clean.GOOGLE_CLIENT_ID, undefined, "sanitizeEnv must strip GOOGLE_*");
  assert.equal(clean.GMAIL_TOKEN_KEY, undefined, "sanitizeEnv must strip GMAIL_*");
  for (const k of Object.keys(process.env)) if (!(k in clean)) delete process.env[k];
  Object.assign(process.env, clean);
  globalThis.fetch = noNetwork;
  ({ dispatch } = await import("../../api/handler.js"));
  store = await import("../../api/_store.js");
});
after(() => { globalThis.fetch = realFetch; });
afterEach(() => {
  globalThis.fetch = noNetwork;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
});

let ipSeq = 0;
async function call(session, method, path, body, ws) {
  const [p, query = ""] = path.split("?");
  const headers = {};
  if (ws) headers["x-workspace"] = ws;
  return dispatch({
    method, path: p, query, headers, cookies: session ? [session] : [],
    rawBody: body === undefined ? "" : JSON.stringify(body), sourceIp: `10.9.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250}`,
  });
}
async function signIn(email) {
  const send = await call(null, "POST", "/api/otp", { action: "send", channel: "email", email, purpose: "login" });
  assert.equal(send.status, 200, JSON.stringify(send.body));
  const verify = await call(null, "POST", "/api/otp", { action: "verify", channel: "email", email, code: send.body.code, purpose: "login" });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  return verify.cookies[0].split(";")[0];
}
let n = 0;
const uniq = (name) => `${name}${++n}-${Date.now()}@example.com`;
const userId = async (s) => (await call(s, "GET", "/api/auth/me")).body.user.id;
const msg = (over = {}) => ({ to: ["a@example.com"], cc: [], subject: "Hello", body: "Hi there\nLine two", ...over });

test("draft (AI disabled): extracts only valid recipients from the prompt, caps at 5, marked demo", async () => {
  const s = await signIn(uniq("draft"));
  const prompt = "Email a@x.io, b@x.io, c@x.io, d@x.io, e@x.io, f@x.io and bad@ about the launch on Friday.";
  const res = await call(s, "POST", "/api/email/draft", { prompt });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.draft;
  assert.equal(d.demo, true);
  assert.deepEqual(d.to, ["a@x.io", "b@x.io", "c@x.io", "d@x.io", "e@x.io"]);
  assert.equal(d.to.length + d.cc.length, 5);
  assert.match(d.subject, /launch/i);
  assert.ok(d.subject.length <= 150 && d.body.length <= 5000);
});

test("draft with no recipient returns empty to and a note; empty prompt rejected", async () => {
  const s = await signIn(uniq("draft"));
  const res = await call(s, "POST", "/api/email/draft", { prompt: "Write a thank-you note to the team" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.draft.to, []);
  assert.ok(res.body.draft.note);
  assert.equal((await call(s, "POST", "/api/email/draft", { prompt: "  " })).status, 400);
  assert.equal((await call(null, "POST", "/api/email/draft", { prompt: "x" })).status, 401);
});

test("status starts disconnected (not configured); send without Gmail is refused", async () => {
  const s = await signIn(uniq("nogmail"));
  const st = await call(s, "GET", "/api/gmail/status");
  assert.deepEqual(st.body, { connected: false, email: null, demo: false, configured: false });
  const res = await call(s, "POST", "/api/email/send", msg());
  assert.equal(res.status, 409);
  assert.match(res.body.error, /Connect Gmail/);
});

test("demo connect then send works without network and logs activity", async () => {
  const email = uniq("demo");
  const s = await signIn(email);
  const c = await call(s, "GET", "/api/gmail/connect");
  assert.equal(c.status, 302);
  assert.equal(c.headers.Location, "/dashboard/copilot?gmail=connected");
  const st = await call(s, "GET", "/api/gmail/status");
  assert.equal(st.body.connected, true);
  assert.equal(st.body.email, email);
  assert.equal(st.body.demo, true);
  const res = await call(s, "POST", "/api/email/send", msg({ to: "a@example.com, b@example.com", subject: "Launch ✓" }));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.demo, true);
  const act = await call(s, "GET", "/api/activity");
  assert.ok(act.body.activity.some((a) => a.message === "Sent email to a@example.com, b@example.com: Launch ✓"), JSON.stringify(act.body));
  const dis = await call(s, "POST", "/api/gmail/disconnect");
  assert.equal(dis.status, 200);
  assert.equal((await call(s, "GET", "/api/gmail/status")).body.connected, false);
});

test("header injection and invalid emails are rejected", async () => {
  const s = await signIn(uniq("inject"));
  await call(s, "GET", "/api/gmail/connect");
  const bad = [
    msg({ subject: "Hi\r\nBcc: victim@example.com" }),
    msg({ subject: "Hi\nX: y" }),
    msg({ to: ["a@example.com\r\nBcc: v@example.com"] }),
    msg({ cc: ["ok@example.com\n"] }),
    msg({ to: ["not-an-email"] }),
    msg({ to: ["a@b"] }),
    msg({ to: ["<a@example.com>"] }),
    msg({ to: [] }),
    msg({ to: ["1@e.com", "2@e.com", "3@e.com"], cc: ["4@e.com", "5@e.com", "6@e.com"] }),
    msg({ subject: "x".repeat(151) }),
    msg({ body: "x".repeat(5001) }),
    msg({ to: [{ email: "a@example.com" }] }),
  ];
  for (const b of bad) {
    const res = await call(s, "POST", "/api/email/send", b);
    assert.equal(res.status, 400, `${JSON.stringify(b).slice(0, 120)} -> ${JSON.stringify(res.body)}`);
  }
});

test("MIME: subject RFC 2047 encoded, body base64, no raw CR/LF in headers", async () => {
  const { buildMime } = await import("../../api/_gmail.js");
  const mime = buildMime({ to: ["a@example.com"], cc: ["b@example.com"], subject: "Grüße", body: "Line 1\nLine 2" });
  const [head, body] = mime.split("\r\n\r\n");
  assert.match(head, /^To: a@example\.com\r\nCc: b@example\.com\r\nSubject: =\?UTF-8\?B\?/);
  assert.equal(Buffer.from(head.match(/B\?(.+)\?=/)[1], "base64").toString("utf8"), "Grüße");
  assert.equal(Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8"), "Line 1\r\nLine 2");
});

test("send limits: 5 per minute, 20 per day", async () => {
  const s = await signIn(uniq("limit"));
  await call(s, "GET", "/api/gmail/connect");
  const id = await userId(s);
  for (let i = 0; i < 5; i++) assert.equal((await call(s, "POST", "/api/email/send", msg())).status, 200);
  assert.equal((await call(s, "POST", "/api/email/send", msg())).status, 429);
  // Simulate 20 sends already today with a fresh minute window.
  await store.kvDelete(`rl:gmail-send-min:${id}`);
  await store.kvIncr(`rl:gmail-send-day:${id}:${new Date().toISOString().slice(0, 10)}`, 86400, 15);
  const res = await call(s, "POST", "/api/email/send", msg());
  assert.equal(res.status, 429);
  assert.match(res.body.error, /20 emails per day/);
});

test("viewer in an org gets 403 for draft and send; member can draft", async () => {
  const owner = await signIn(uniq("owner"));
  const org = (await call(owner, "POST", "/api/orgs", { name: "Mail Co" })).body.org;
  const invite = async (email, role) => {
    const inv = await call(owner, "POST", `/api/orgs/${org.id}/invites`, { email, role });
    const s = await signIn(email);
    assert.equal((await call(s, "POST", `/api/invites/${inv.body.link.split("/invite/")[1]}/accept`)).status, 200);
    return s;
  };
  const viewer = await invite(uniq("viewer"), "viewer");
  await call(viewer, "GET", "/api/gmail/connect");
  assert.equal((await call(viewer, "POST", "/api/email/draft", { prompt: "Email a@x.io hi" }, org.id)).status, 403);
  assert.equal((await call(viewer, "POST", "/api/email/send", msg(), org.id)).status, 403);
  const member = await invite(uniq("member"), "member");
  assert.equal((await call(member, "POST", "/api/email/draft", { prompt: "Email a@x.io hi" }, org.id)).status, 200);
});

/* ── real OAuth path with fake GOOGLE_* and a stubbed fetch (no network) ── */
const fakeIdToken = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
function googleStub(log, { claims, gmailStatus = 200, refreshError } = {}) {
  return async (url, init = {}) => {
    const u = String(url);
    const form = typeof init.body === "string" && !init.body.startsWith("{") ? Object.fromEntries(new URLSearchParams(init.body)) : null;
    log.push({ url: u, form, init });
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (u === "https://oauth2.googleapis.com/token" && form.grant_type === "authorization_code") {
      return json(200, {
        access_token: "AT-1", expires_in: 3600, refresh_token: "RT-SECRET-PLAINTEXT", scope: "https://www.googleapis.com/auth/gmail.send openid https://www.googleapis.com/auth/userinfo.email",
        id_token: fakeIdToken(claims || { aud: "cid.apps.googleusercontent.com", iss: "https://accounts.google.com", email: "Me@Gmail.com", email_verified: true, exp: Math.floor(Date.now() / 1000) + 3600 }),
      });
    }
    if (u === "https://oauth2.googleapis.com/token" && form.grant_type === "refresh_token") {
      return refreshError ? json(400, { error: "invalid_grant" }) : json(200, { access_token: "AT-2", expires_in: 3600 });
    }
    if (u.startsWith("https://gmail.googleapis.com/")) return json(gmailStatus, gmailStatus === 200 ? { id: "m1" } : { error: {} });
    if (u === "https://oauth2.googleapis.com/revoke") return json(200, {});
    throw new Error(`unexpected network call: ${u}`);
  };
}
function configure() {
  process.env.GOOGLE_CLIENT_ID = "cid.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "fake-secret";
}
async function startConnect(s) {
  const c = await call(s, "GET", "/api/gmail/connect");
  assert.equal(c.status, 302);
  const loc = new URL(c.headers.Location);
  assert.equal(loc.origin + loc.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  return loc.searchParams;
}

test("connect URL: scopes, offline, consent, redirect_uri, random state, PKCE S256", async () => {
  configure();
  const s = await signIn(uniq("oauth"));
  const p = await startConnect(s);
  assert.equal(p.get("scope"), "https://www.googleapis.com/auth/gmail.send openid email");
  assert.equal(p.get("access_type"), "offline");
  assert.equal(p.get("prompt"), "consent");
  assert.equal(p.get("redirect_uri"), "http://127.0.0.1:4199/api/gmail/callback");
  assert.equal(p.get("code_challenge_method"), "S256");
  assert.match(p.get("state"), /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(p.get("state"), (await startConnect(s)).get("state"));
});

test("callback: exchanges code with PKCE, stores refresh token encrypted, state is single use", async () => {
  configure();
  const log = [];
  globalThis.fetch = googleStub(log);
  const s = await signIn(uniq("oauth"));
  const id = await userId(s);
  const p = await startConnect(s);
  const cb = await call(s, "GET", `/api/gmail/callback?code=abc&state=${p.get("state")}`);
  assert.equal(cb.headers.Location, "/dashboard/copilot?gmail=connected");
  const ex = log.find((l) => l.form?.grant_type === "authorization_code");
  assert.equal(ex.form.code_verifier.length >= 43, true);
  assert.equal(ex.form.redirect_uri, "http://127.0.0.1:4199/api/gmail/callback");
  const rec = await store.appGet(id, "GMAIL");
  assert.equal(rec.email, "me@gmail.com");
  assert.ok(!JSON.stringify(rec).includes("RT-SECRET-PLAINTEXT"), "refresh token must not be stored in plaintext");
  assert.match(rec.refreshToken, /^v1\./);
  const { decryptToken } = await import("../../api/_gmail.js");
  assert.equal(decryptToken(rec.refreshToken, id), "RT-SECRET-PLAINTEXT");
  assert.equal(decryptToken(rec.refreshToken, "someone-else"), null, "ciphertext is bound to its owner");
  // Reusing the same state fails.
  const again = await call(s, "GET", `/api/gmail/callback?code=abc&state=${p.get("state")}`);
  assert.equal(again.headers.Location, "/dashboard/copilot?gmail=error");
  // Send uses the cached access token and posts base64url raw MIME.
  const sent = await call(s, "POST", "/api/email/send", msg({ subject: "Real path" }));
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const g = log.find((l) => l.url.startsWith("https://gmail.googleapis.com/"));
  assert.equal(g.init.headers.Authorization, "Bearer AT-1");
  assert.match(Buffer.from(JSON.parse(g.init.body).raw, "base64url").toString("utf8"), /^To: a@example\.com\r\n/);
});

test("callback: forged state, another user's state, and bad id_token claims are rejected", async () => {
  configure();
  const log = [];
  globalThis.fetch = googleStub(log, { claims: { aud: "other-client", iss: "https://accounts.google.com", email: "x@gmail.com", email_verified: true, exp: Math.floor(Date.now() / 1000) + 3600 } });
  const a = await signIn(uniq("oauthA"));
  const b = await signIn(uniq("oauthB"));
  const forged = await call(a, "GET", `/api/gmail/callback?code=abc&state=${"A".repeat(43)}`);
  assert.equal(forged.headers.Location, "/dashboard/copilot?gmail=error");
  const pa = await startConnect(a);
  const stolen = await call(b, "GET", `/api/gmail/callback?code=abc&state=${pa.get("state")}`);
  assert.equal(stolen.headers.Location, "/dashboard/copilot?gmail=error");
  assert.equal(log.length, 0, "no token exchange for an invalid state");
  const pb = await startConnect(b);
  const badAud = await call(b, "GET", `/api/gmail/callback?code=abc&state=${pb.get("state")}`);
  assert.equal(badAud.headers.Location, "/dashboard/copilot?gmail=error");
  assert.equal(await store.appGet(await userId(b), "GMAIL"), null);
});

test("invalid_grant on refresh marks Gmail disconnected and asks to reconnect", async () => {
  configure();
  const s = await signIn(uniq("revoked"));
  const id = await userId(s);
  const { encryptToken } = await import("../../api/_gmail.js");
  await store.appPut(id, "GMAIL", { email: "me@gmail.com", refreshToken: encryptToken("RT", id), connectedAt: new Date().toISOString() });
  globalThis.fetch = googleStub([], { refreshError: true });
  const res = await call(s, "POST", "/api/email/send", msg());
  assert.equal(res.status, 409);
  assert.equal(res.body.reconnect, true);
  assert.equal((await call(s, "GET", "/api/gmail/status")).body.connected, false);
});

test("production without Google config: connect returns 503", async () => {
  const s = await signIn(uniq("prod"));
  process.env.NODE_ENV = "production";
  try {
    const res = await call(s, "GET", "/api/gmail/connect");
    assert.equal(res.status, 503);
    assert.equal(res.body.error, "Gmail isn't set up yet.");
  } finally { process.env.NODE_ENV = "test"; }
});
