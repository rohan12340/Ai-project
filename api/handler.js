// AWS Lambda entry point (API Gateway HTTP API, payload format 2.0).
import { matchRoute } from "./_routes.js";
import { loadConfig } from "./_config.js";
import { parseCookies } from "./_session.js";

const MAX_BODY = 24 * 1024;

function clientIp(headers, fallback) {
  // CloudFront-Viewer-Address is set by CloudFront itself ("ip:port"); clients cannot override it there.
  const viewer = headers["cloudfront-viewer-address"];
  if (viewer) return viewer.slice(0, viewer.lastIndexOf(":")).replace(/^\[|\]$/g, "");
  return fallback || "unknown";
}

/** Shared core used by both Lambda and the local Vite middleware. */
export async function dispatch({ method, path, query = "", headers, cookies, rawBody, sourceIp }) {
  const json = (status, body, setCookies) => ({ status, body, cookies: setCookies });
  try {
    await loadConfig();
    const match = matchRoute(method, path.replace(/\/+$/, "") || "/");
    if (!match) return json(404, { error: "Not found." });
    if (match.methodNotAllowed) return json(405, { error: "Method not allowed." });
    if (rawBody && rawBody.length > MAX_BODY) return json(413, { error: "Request too large." });
    let body = {};
    if (rawBody) {
      try { body = JSON.parse(rawBody); } catch { return json(400, { error: "Invalid JSON body." }); }
      if (typeof body !== "object" || body === null || Array.isArray(body)) return json(400, { error: "Invalid JSON body." });
    }
    const req = {
      method, path, headers, body, params: match.params,
      query: Object.fromEntries(new URLSearchParams(query)),
      cookies: parseCookies(cookies), ip: clientIp(headers, sourceIp),
    };
    return await match.fn(req);
  } catch (e) {
    console.error("[api] unhandled error:", e);
    return json(500, { error: "Something went wrong. Try again." });
  }
}

export async function handler(event) {
  const headers = Object.fromEntries(Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const rawBody = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body) : "";
  const res = await dispatch({
    method: event.requestContext?.http?.method || "GET",
    path: event.rawPath || "/",
    query: event.rawQueryString || "",
    headers,
    cookies: event.cookies || (headers.cookie ? [headers.cookie] : []),
    rawBody,
    sourceIp: event.requestContext?.http?.sourceIp,
  });
  if (res.binary) {
    return {
      statusCode: res.status,
      headers: { "Cache-Control": "no-store", ...(res.headers || {}) },
      cookies: res.cookies || [],
      isBase64Encoded: true,
      body: Buffer.from(res.binary).toString("base64"),
    };
  }
  return {
    statusCode: res.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...(res.headers || {}) },
    cookies: res.cookies || [],
    body: JSON.stringify(res.body),
  };
}
