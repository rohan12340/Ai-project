import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { getUser, findUserByPhone, createUser, updateUser, kvGet, kvPut, kvDelete, appGet } from "./_store.js";
import { sendMail, smtpConfigured, escapeHtml } from "./_mailer.js";
import { sessionCookie, clearCookie } from "./_session.js";
import { isProd } from "./_config.js";
import { ok, fail, currentUser, isAdmin, authed, limit } from "./_http.js";
import { appRoutes } from "./_app_routes.js";
import { orgRoutes } from "./_org_routes.js";
import { gmailRoutes } from "./_gmail.js";
import { workflowRoutes } from "./_workflow_routes.js";

/* ── helpers ── */
const normEmail = (v) => String(v || "").trim().toLowerCase();
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254;
const normPhone = (v) => String(v || "").replace(/[^+\d]/g, "");
const validPhone = (v) => /^\+?[1-9]\d{7,14}$/.test(v);
const publicUser = (u) => ({
  id: u.id, email: u.email || null, phone: u.phone || null, name: u.name || null,
  createdAt: u.createdAt, hasPassword: Boolean(u.passwordHash), isAdmin: isAdmin(u),
});
const hashCode = (code) => createHash("sha256").update(`${process.env.SESSION_SECRET}:${code}`).digest("hex");
const makeCode = () => String(Math.floor(100000 + Math.random() * 900000));
// Constant-time-ish login: compare against a dummy hash when the user does not exist.
const DUMMY_HASH = bcrypt.hashSync("nexora-dummy-password", 10);

const OTP_TTL = 5 * 60;
const OTP_COOLDOWN = 30;
const OTP_MAX_ATTEMPTS = 5;
const VERIFIED_TTL = 10 * 60;

/* ── verification tokens ──
   A successful code check returns a random one-time token to the browser that entered the code.
   Sign-up and phone linking must present it, so proof of owning an address can't be reused by anyone else. */
async function issueVerification(channel, id) {
  const token = randomBytes(24).toString("base64url");
  await kvPut(`vtoken:${token}`, { channel, id }, VERIFIED_TTL);
  return token;
}
async function checkVerification(token, channel, id) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(token)) return false;
  const rec = await kvGet(`vtoken:${token}`);
  return Boolean(rec && rec.channel === channel && rec.id === id);
}
const spendVerification = (token) => kvDelete(`vtoken:${token}`);

/* ── auth ── */
async function register(req) {
  const email = normEmail(req.body.email);
  const password = String(req.body.password || "");
  const phone = req.body.phone ? normPhone(req.body.phone) : "";
  if (!validEmail(email)) return fail(400, "Enter a valid email address.");
  if (password.length < 8 || password.length > 128) return fail(400, "Password must be 8 to 128 characters.");
  const limited = await limit(`reg:${req.ip}`, 10, 3600);
  if (limited) return limited;
  if (!(await checkVerification(req.body.emailToken, "email", email))) return fail(400, "Verify your email with the code we sent first.");
  if (phone) {
    if (!validPhone(phone)) return fail(400, "Enter a valid mobile number.");
    if (!(await checkVerification(req.body.phoneToken, "sms", phone))) return fail(400, "Verify your mobile number first.");
    if (await findUserByPhone(phone)) return fail(409, "This mobile number is linked to another account.");
  }
  const now = new Date().toISOString();
  const user = {
    id: email, email, emailVerifiedAt: now, passwordHash: await bcrypt.hash(password, 10),
    phone: phone || undefined, createdAt: now,
  };
  if (!(await createUser(user))) return fail(409, "An account with this email already exists. Sign in with your password or an email code.");
  await spendVerification(req.body.emailToken);
  if (phone) await spendVerification(req.body.phoneToken);
  return ok({ user: publicUser(user) }, [sessionCookie(user.id, user.sessionVersion)]);
}

async function login(req) {
  const email = normEmail(req.body.email);
  const password = String(req.body.password || "");
  if (!validEmail(email) || !password) return fail(400, "Enter your email and password.");
  const limited = (await limit(`login-ip:${req.ip}`, 30, 900)) || (await limit(`login:${email}`, 10, 900, "Too many sign-in attempts. Try again in 15 minutes."));
  if (limited) return limited;
  const user = await getUser(email);
  const match = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !user.passwordHash || !match) return fail(401, "Email or password is incorrect.");
  return ok({ user: publicUser(user) }, [sessionCookie(user.id, user.sessionVersion)]);
}

async function me(req) {
  const user = await currentUser(req);
  return user ? ok({ user: publicUser(user) }) : fail(401, "Not signed in.");
}

const logout = async () => ok({ ok: true }, [clearCookie()]);

/* ── OTP (email via SMTP, SMS via Twilio) ── */
async function sendSms(phone, code) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_PHONE_NUMBER: from } = process.env;
  if (!sid || !token || !from) return false;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: phone, From: from, Body: `Your NEXORA verification code is ${code}. It expires in 5 minutes.` }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || "SMS provider rejected the request.");
  }
  return true;
}

async function sendEmailCode(email, code, purpose) {
  if (!smtpConfigured()) return false;
  if (purpose === "reset") {
    await sendMail({
      to: email,
      subject: "Reset your NEXORA password",
      text: `Reset your NEXORA password with this code: ${code}. It expires in 5 minutes. If you did not ask to reset your password, ignore this email; your password stays the same.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:460px;margin:auto;padding:24px;background:#050d12;color:#e8f8f2;border-radius:14px">
      <h2 style="margin:0 0 8px;color:#67e8d2">NEXORA/AI</h2>
      <p style="color:#7fa89e">Reset your NEXORA password with this code. It expires in 5 minutes.</p>
      <p style="font-size:32px;letter-spacing:8px;font-weight:700;margin:20px 0;color:#ffffff">${code}</p>
      <p style="color:#4e706a;font-size:12px">If you did not ask to reset your password, ignore this email. Your password stays the same.</p>
    </div>`,
    });
    return true;
  }
  const signup = purpose === "register";
  await sendMail({
    to: email,
    subject: signup ? `Verify your email for NEXORA: ${code}` : `Your NEXORA sign-in code: ${code}`,
    text: `Your NEXORA verification code is ${code}. ${signup ? "Enter it to finish creating your account." : "Use it to sign in."} It expires in 5 minutes. If you did not request this, ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:460px;margin:auto;padding:24px;background:#050d12;color:#e8f8f2;border-radius:14px">
      <h2 style="margin:0 0 8px;color:#67e8d2">NEXORA/AI</h2>
      <p style="color:#7fa89e">${signup ? "Enter this code to finish creating your NEXORA account." : "Use this code to sign in."} It expires in 5 minutes.</p>
      <p style="font-size:32px;letter-spacing:8px;font-weight:700;margin:20px 0;color:#ffffff">${code}</p>
      <p style="color:#4e706a;font-size:12px">If you did not request this, you can ignore this email.</p>
    </div>`,
  });
  return true;
}

async function otp(req) {
  const action = String(req.body.action || "").toLowerCase();
  const channel = String(req.body.channel || "sms").toLowerCase() === "email" ? "email" : "sms";
  const id = channel === "email" ? normEmail(req.body.email) : normPhone(req.body.phone);
  if (channel === "email" ? !validEmail(id) : !validPhone(id)) {
    return fail(400, channel === "email" ? "Enter a valid email address." : "Enter a valid mobile number with country code, e.g. +919876543210.");
  }
  const now = Math.floor(Date.now() / 1000);
  if (req.body.purpose === "reset") {
    if (channel !== "email") return fail(400, "Password reset works by email.");
    return resetOtp(req, action, id, now);
  }
  const key = `otp:${channel}:${id}`;

  if (action === "send") {
    const limited = (await limit(`otp-ip:${req.ip}`, 10, 600)) || (await limit(`otp-id:${key}`, 5, 3600, "Too many codes requested for this address. Try again in an hour."));
    if (limited) return limited;
    const prev = await kvGet(key);
    if (prev && now - prev.sentAt < OTP_COOLDOWN) return fail(429, `Wait ${OTP_COOLDOWN - (now - prev.sentAt)}s before resending.`);
    const code = makeCode();
    await kvPut(key, { hash: hashCode(code), sentAt: now, expiresAt: now + OTP_TTL, attempts: 0 }, OTP_TTL);
    let delivered;
    try {
      delivered = channel === "email" ? await sendEmailCode(id, code, req.body.purpose) : await sendSms(id, code);
    } catch (e) {
      await kvDelete(key);
      console.error(`[otp] ${channel} send failed:`, e.message);
      return fail(502, channel === "email" ? "Unable to send email right now. Try again shortly." : (e.message || "Unable to send SMS."));
    }
    if (!delivered) {
      if (isProd()) { await kvDelete(key); return fail(503, `${channel === "email" ? "Email" : "SMS"} delivery is not configured.`); }
      console.log(`[otp-demo] ${key} -> ${code}`);
      return ok({ ok: true, demo: true, code, message: "Demo mode: no provider configured. Code returned for testing." });
    }
    return ok({ ok: true, demo: false, message: channel === "email" ? "Code sent to your email. It expires in 5 minutes." : "Code sent by SMS. It expires in 5 minutes." });
  }

  if (action === "verify") {
    const code = String(req.body.code || "").replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) return fail(400, "Enter the 6-digit code.");
    const rec = await kvGet(key);
    if (!rec || now > rec.expiresAt) { await kvDelete(key); return fail(400, "Code expired or not sent. Tap Resend."); }
    rec.attempts += 1;
    if (rec.attempts > OTP_MAX_ATTEMPTS) { await kvDelete(key); return fail(429, "Too many attempts. Request a new code."); }
    if (rec.hash !== hashCode(code)) {
      await kvPut(key, rec, Math.max(1, rec.expiresAt - now));
      return fail(400, `Wrong code. ${OTP_MAX_ATTEMPTS - rec.attempts} tries left.`);
    }
    await kvDelete(key);

    if (req.body.purpose !== "login") {
      // Proof of ownership for sign-up or phone linking, usable once by this browser only.
      const verificationToken = await issueVerification(channel, id);
      return ok(channel === "email" ? { ok: true, email: id, verificationToken } : { ok: true, phone: id, verificationToken });
    }
    // Passwordless sign-in: find or create the account for this email / phone.
    let user = channel === "email" ? await getUser(id) : await findUserByPhone(id);
    if (!user) {
      const now = new Date().toISOString();
      user = channel === "email"
        ? { id, email: id, emailVerifiedAt: now, createdAt: now }
        : { id: `phone:${id}`, phone: id, createdAt: now };
      if (!(await createUser(user))) user = await getUser(user.id);
    } else if (channel === "email" && !user.emailVerifiedAt) {
      // The code just proved ownership of this address. Accounts created before sign-up
      // verification existed get the flag here, which also restores admin access (decision D7).
      user = (await updateUser(user.id, { emailVerifiedAt: new Date().toISOString() })) || user;
    }
    return ok({ ok: true, user: publicUser(user) }, [sessionCookie(user.id, user.sessionVersion)]);
  }

  return fail(400, "Unknown action. Use send or verify.");
}

/* ── forgot password ──
   Reset codes live under their own key so they can never sign anyone in directly. "send" answers the same
   way whether or not the account exists (no enumeration); only real accounts get an email. A correct code
   yields a 10-minute single-use reset token, stored only as a hash. */
const RESET_SENT = "If an account exists for this email, we sent a reset code. It expires in 5 minutes.";
const hashToken = (t) => createHash("sha256").update(t).digest("hex");
async function resetOtp(req, action, email, now) {
  const key = `otp:reset:${email}`;
  if (action === "send") {
    const limited = (await limit(`otp-ip:${req.ip}`, 10, 600)) || (await limit(`otp-id:${key}`, 5, 3600, "Too many codes requested for this address. Try again in an hour."));
    if (limited) return limited;
    const prev = await kvGet(key);
    if (prev && now - prev.sentAt < OTP_COOLDOWN) return fail(429, `Wait ${OTP_COOLDOWN - (now - prev.sentAt)}s before resending.`);
    const user = await getUser(email);
    const demo = !smtpConfigured() && !isProd();
    if (!user) {
      // Same cooldown and response as a real account, but no code exists to guess.
      await kvPut(key, { hash: null, sentAt: now, expiresAt: now + OTP_TTL, attempts: 0 }, OTP_TTL);
      if (!smtpConfigured() && isProd()) return fail(503, "Email delivery is not configured.");
      return ok({ ok: true, demo, message: RESET_SENT });
    }
    const code = makeCode();
    await kvPut(key, { hash: hashCode(code), sentAt: now, expiresAt: now + OTP_TTL, attempts: 0 }, OTP_TTL);
    let delivered;
    try { delivered = await sendEmailCode(email, code, "reset"); }
    catch (e) {
      await kvDelete(key);
      console.error("[otp] reset email failed:", e.message);
      return fail(502, "Unable to send email right now. Try again shortly.");
    }
    if (!delivered) {
      if (isProd()) { await kvDelete(key); return fail(503, "Email delivery is not configured."); }
      console.log(`[otp-demo] ${key} -> ${code}`);
      return ok({ ok: true, demo: true, code, message: RESET_SENT });
    }
    return ok({ ok: true, demo: false, message: RESET_SENT });
  }
  if (action === "verify") {
    const code = String(req.body.code || "").replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) return fail(400, "Enter the 6-digit code.");
    const rec = await kvGet(key);
    if (!rec || now > rec.expiresAt) { await kvDelete(key); return fail(400, "Code expired or not sent. Tap Resend."); }
    rec.attempts += 1;
    if (rec.attempts > OTP_MAX_ATTEMPTS) { await kvDelete(key); return fail(429, "Too many attempts. Request a new code."); }
    if (!rec.hash || rec.hash !== hashCode(code)) {
      await kvPut(key, rec, Math.max(1, rec.expiresAt - now));
      return fail(400, `Wrong code. ${OTP_MAX_ATTEMPTS - rec.attempts} tries left.`);
    }
    await kvDelete(key);
    const resetToken = randomBytes(24).toString("base64url");
    await kvPut(`rtoken:${hashToken(resetToken)}`, { email }, VERIFIED_TTL);
    return ok({ ok: true, email, resetToken });
  }
  return fail(400, "Unknown action. Use send or verify.");
}
async function resetPassword(req) {
  const email = normEmail(req.body.email);
  const token = req.body.token;
  const password = String(req.body.newPassword || "");
  if (!validEmail(email)) return fail(400, "Enter a valid email address.");
  if (password.length < 8 || password.length > 128) return fail(400, "Password must be 8 to 128 characters.");
  const limited = (await limit(`reset-ip:${req.ip}`, 10, 900)) || (await limit(`reset:${email}`, 5, 900, "Too many reset attempts. Try again in 15 minutes."));
  if (limited) return limited;
  const invalid = fail(400, "This reset link has expired or was already used. Request a new code.");
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(token)) return invalid;
  const tkey = `rtoken:${hashToken(token)}`;
  const rec = await kvGet(tkey);
  if (!rec || rec.email !== email) return invalid;
  await kvDelete(tkey);
  const user = await getUser(email);
  if (!user) return invalid;
  const updated = await updateUser(user.id, {
    passwordHash: await bcrypt.hash(password, 10),
    emailVerifiedAt: user.emailVerifiedAt || new Date().toISOString(),
    sessionVersion: (user.sessionVersion || 0) + 1,
  });
  return ok({ ok: true, user: publicUser(updated) }, [sessionCookie(updated.id, updated.sessionVersion)]);
}
/* ── profile ── */
const updateProfile = authed(async (req, user) => {
  const name = req.body.name === undefined ? undefined : String(req.body.name).trim().slice(0, 80);
  if (name === undefined) return fail(400, "Nothing to update.");
  const next = await updateUser(user.id, { name: name || undefined });
  return ok({ user: publicUser(next) });
});

const changePassword = authed(async (req, user) => {
  const current = String(req.body.currentPassword || "");
  const next = String(req.body.newPassword || "");
  if (next.length < 8 || next.length > 128) return fail(400, "New password must be 8 to 128 characters.");
  const limited = await limit(`pw:${user.id}`, 10, 900, "Too many attempts. Try again in 15 minutes.");
  if (limited) return limited;
  if (user.passwordHash && !(await bcrypt.compare(current, user.passwordHash))) return fail(400, "Current password is incorrect."); // not 401: the client treats 401 as signed out
  // Bump the session version to sign out other devices; this browser gets a fresh cookie.
  const updated = await updateUser(user.id, { passwordHash: await bcrypt.hash(next, 10), sessionVersion: (user.sessionVersion || 0) + 1 });
  return ok({ user: publicUser(updated) }, [sessionCookie(updated.id, updated.sessionVersion)]);
});

const linkPhone = authed(async (req, user) => {
  const phone = normPhone(req.body.phone);
  if (!validPhone(phone)) return fail(400, "Enter a valid mobile number.");
  if (!(await checkVerification(req.body.token, "sms", phone))) return fail(400, "Verify this number with a code first.");
  const other = await findUserByPhone(phone);
  if (other && other.id !== user.id) return fail(409, "This number is linked to another account.");
  const updated = await updateUser(user.id, { phone });
  await spendVerification(req.body.token);
  return ok({ user: publicUser(updated) });
});

const unlinkPhone = authed(async (req, user) => {
  if (!user.email) return fail(400, "This number is your only sign-in method, so it can't be removed.");
  const updated = await updateUser(user.id, { phone: undefined });
  return ok({ user: publicUser(updated) });
});

/* ── public: contact form + leads, health ── */
async function contact(req) {
  const email = normEmail(req.body.email);
  const name = String(req.body.name || "").trim().slice(0, 100);
  const message = String(req.body.message || "").trim().slice(0, 4000);
  const source = String(req.body.source || "contact").replace(/[^a-z0-9_-]/gi, "").slice(0, 30) || "contact";
  const isLead = source !== "contact";
  if (!validEmail(email)) return fail(400, "Enter a valid email address.");
  if (!isLead && (!name || !message)) return fail(400, "Add your name and a message.");
  const limited = await limit(`contact:${req.ip}`, 5, 3600, "Too many messages. Try again later.");
  if (limited) return limited;
  const to = process.env.CONTACT_EMAIL;
  if (!to || !smtpConfigured()) return fail(503, "The contact form is not configured yet.");
  try {
    await sendMail({
      to, replyTo: email,
      subject: isLead ? `[NEXORA lead] ${email} (${source})` : `[NEXORA contact] ${name}`,
      text: isLead ? `New sign-up interest from ${email} on the ${source} page.` : `From: ${name} <${email}>\n\n${message}`,
      html: isLead
        ? `<p>New sign-up interest from <b>${escapeHtml(email)}</b> on the ${escapeHtml(source)} page.</p>`
        : `<p><b>From:</b> ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p><pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(message)}</pre>`,
    });
  } catch (e) {
    console.error("[contact] send failed:", e.message);
    return fail(502, "We couldn't send your message right now. Try again shortly.");
  }
  return ok({ ok: true });
}

async function health() {
  const started = Date.now();
  try {
    await appGet("health-check", "SETTINGS");
    return ok({ status: "operational", dbMs: Date.now() - started });
  } catch (e) {
    console.error("[health]", e.name, e.message);
    return { status: 503, body: { status: "degraded" } };
  }
}

const authRoutes = [
  ["POST", "/api/auth/register", register],
  ["POST", "/api/auth/login", login],
  ["POST", "/api/auth/logout", logout],
  ["GET", "/api/auth/me", me],
  ["POST", "/api/auth/reset-password", resetPassword],
  ["POST", "/api/otp", otp],
  ["PATCH", "/api/me", updateProfile],
  ["POST", "/api/me/password", changePassword],
  ["POST", "/api/me/phone", linkPhone],
  ["DELETE", "/api/me/phone", unlinkPhone],
  ["POST", "/api/contact", contact],
  ["GET", "/api/health", health],
];

/* ── matcher: "/api/tasks/:id" style patterns ── */
const compiled = [...authRoutes, ...appRoutes, ...orgRoutes, ...gmailRoutes, ...workflowRoutes].map(([method, pattern, fn]) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return "([^/]+)"; })}$`);
  return { method, re, keys, fn };
});

export function matchRoute(method, path) {
  let pathExists = false;
  for (const r of compiled) {
    const m = r.re.exec(path);
    if (!m) continue;
    pathExists = true;
    if (r.method !== method) continue;
    const params = {};
    r.keys.forEach((k, i) => {
      try { params[k] = decodeURIComponent(m[i + 1]); } catch { params[k] = m[i + 1]; }
    });
    return { fn: r.fn, params };
  }
  return pathExists ? { methodNotAllowed: true } : null;
}
