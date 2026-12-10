// Stateless signed session token stored in an httpOnly cookie.
import { createHmac, timingSafeEqual } from "node:crypto";
import { isProd } from "./_config.js";

export const COOKIE = "nexora_session";
const MAX_AGE = 7 * 24 * 60 * 60; // 7 days

const sign = (data) => createHmac("sha256", process.env.SESSION_SECRET).update(data).digest("base64url");

// `v` is the user's sessionVersion at sign-in; bumping it on the user (password reset/change) revokes older tokens.
export function createToken(userId, version = 0) {
  const payload = Buffer.from(JSON.stringify({ sub: userId, v: version, exp: Math.floor(Date.now() / 1000) + MAX_AGE })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function readToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = sign(payload);
  const a = Buffer.from(sig || "");
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.sub || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch { return null; }
}

const attrs = (maxAge) => `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isProd() ? "; Secure" : ""}`;
export const sessionCookie = (userId, version = 0) => `${COOKIE}=${createToken(userId, version)}; ${attrs(MAX_AGE)}`;
export const clearCookie = () => `${COOKIE}=; ${attrs(0)}`;

export function parseCookies(list) {
  const out = {};
  for (const part of (list || []).flatMap((c) => c.split(";"))) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
