// Forgot password + change password, run through dispatch() against the in-memory store with a sanitized
// environment (same rules as the local test server), so no email, SMS or AWS call can happen.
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
const call = (session, method, path, body) => dispatch({
  method, path, query: "", headers: {}, cookies: session ? [session] : [],
  rawBody: body === undefined ? "" : JSON.stringify(body), sourceIp: `10.9.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250}`,
});
const cookieOf = (res) => res.cookies[0].split(";")[0];
let n = 0;
const uniq = (name) => `${name}${++n}-${Date.now()}@example.com`;
const otp = (body) => call(null, "POST", "/api/otp", { channel: "email", ...body });

/** Creates a password account the normal way: register code → register. Returns the session cookie. */
async function account(email, password) {
  const send = await otp({ action: "send", email, purpose: "register" });
  const v = await otp({ action: "verify", email, code: send.body.code, purpose: "register" });
  const reg = await call(null, "POST", "/api/auth/register", { email, password, emailToken: v.body.verificationToken });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  return cookieOf(reg);
}
async function resetToken(email) {
  const send = await otp({ action: "send", email, purpose: "reset" });
  assert.equal(send.status, 200, JSON.stringify(send.body));
  const v = await otp({ action: "verify", email, code: send.body.code, purpose: "reset" });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  return v.body.resetToken;
}
const login = (email, password) => call(null, "POST", "/api/auth/login", { email, password });

test("sanitized env: no mail provider, demo path", () => assert.equal(smtpConfigured(), false));

test("reset with the right code: new password works, old one stops, signed in, other sessions revoked", async () => {
  const email = uniq("reset");
  const oldSession = await account(email, "old-password-1");
  const token = await resetToken(email);
  assert.match(token, /^[A-Za-z0-9_-]{32}$/);
  const res = await call(null, "POST", "/api/auth/reset-password", { email, token, newPassword: "new-password-1" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const fresh = cookieOf(res);
  assert.equal((await call(fresh, "GET", "/api/auth/me")).status, 200);
  assert.equal((await call(oldSession, "GET", "/api/auth/me")).status, 401);
  assert.equal((await login(email, "old-password-1")).status, 401);
  assert.equal((await login(email, "new-password-1")).status, 200);
});

test("reset token is single use, bound to the email, and needs 8+ chars", async () => {
  const email = uniq("once");
  await account(email, "first-password");
  const token = await resetToken(email);
  const short = await call(null, "POST", "/api/auth/reset-password", { email, token, newPassword: "short" });
  assert.equal(short.status, 400);
  const other = await call(null, "POST", "/api/auth/reset-password", { email: uniq("x"), token, newPassword: "another-pass" });
  assert.equal(other.status, 400);
  assert.equal((await call(null, "POST", "/api/auth/reset-password", { email, token, newPassword: "second-pass" })).status, 200);
  const reused = await call(null, "POST", "/api/auth/reset-password", { email, token, newPassword: "third-pass1" });
  assert.equal(reused.status, 400);
  assert.match(reused.body.error, /expired|used/);
  const bogus = await call(null, "POST", "/api/auth/reset-password", { email, token: "A".repeat(32), newPassword: "third-pass1" });
  assert.equal(bogus.status, 400);
});

test("wrong code is rejected; reset codes never sign in", async () => {
  const email = uniq("wrong");
  await account(email, "pw-is-long-1");
  const send = await otp({ action: "send", email, purpose: "reset" });
  const wrong = String((Number(send.body.code) % 900000) + 100001).slice(0, 6);
  const bad = await otp({ action: "verify", email, code: wrong === send.body.code ? "000000" : wrong, purpose: "reset" });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.resetToken, undefined);
  const asLogin = await otp({ action: "verify", email, code: send.body.code, purpose: "login" });
  assert.equal(asLogin.status, 400);
  assert.equal(asLogin.cookies, undefined);
});

test("expired reset token is rejected", async () => {
  const email = uniq("expired");
  await account(email, "pw-is-long-2");
  const token = await resetToken(email);
  const { createHash } = await import("node:crypto");
  const key = `rtoken:${createHash("sha256").update(token).digest("hex")}`;
  const rec = await store.kvGet(key);
  assert.deepEqual(rec, { email });
  await store.kvPut(key, rec, -1); // TTL already passed
  const res = await call(null, "POST", "/api/auth/reset-password", { email, token, newPassword: "new-password-2" });
  assert.equal(res.status, 400);
});

test("unknown email: same send response, no code, nothing to verify", async () => {
  const known = uniq("known");
  await account(known, "pw-is-long-3");
  const a = await otp({ action: "send", email: known, purpose: "reset" });
  const b = await otp({ action: "send", email: uniq("nobody"), purpose: "reset" });
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(b.body.message, a.body.message);
  assert.equal(b.body.ok, true);
  assert.equal(b.body.code, undefined);
  const { code: _c, ...shapeA } = a.body;
  assert.deepEqual(Object.keys(b.body).sort(), Object.keys(shapeA).sort());
  const v = await otp({ action: "verify", email: "nobody@example.com", code: "123456", purpose: "reset" });
  assert.equal(v.status, 400);
});

test("change password: wrong current fails; success keeps this session and signs out others", async () => {
  const email = uniq("change");
  const s1 = await account(email, "current-pass-1");
  const l2 = await login(email, "current-pass-1");
  const s2 = cookieOf(l2);
  const wrong = await call(s1, "POST", "/api/me/password", { currentPassword: "nope-nope-1", newPassword: "next-pass-123" });
  assert.equal(wrong.status, 400); // 401 would sign the browser out
  assert.match(wrong.body.error, /Current password is incorrect/);
  const short = await call(s1, "POST", "/api/me/password", { currentPassword: "current-pass-1", newPassword: "short" });
  assert.equal(short.status, 400);
  const okRes = await call(s1, "POST", "/api/me/password", { currentPassword: "current-pass-1", newPassword: "next-pass-123" });
  assert.equal(okRes.status, 200);
  assert.equal((await call(cookieOf(okRes), "GET", "/api/auth/me")).status, 200);
  assert.equal((await call(s2, "GET", "/api/auth/me")).status, 401);
  assert.equal((await login(email, "current-pass-1")).status, 401);
  assert.equal((await login(email, "next-pass-123")).status, 200);
});
