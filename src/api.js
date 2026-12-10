// Browser API client. Session lives in an httpOnly cookie, so requests are same-origin with credentials.
import { currentWorkspaceId } from "./orgs";
export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}
/**
 * Every request names the current workspace: X-Workspace header, and ?ws= for organizations
 * (the CDN in front of the API forwards query strings but not custom headers).
 */
function withWorkspace(path, ws) {
  if (ws === "personal" || !path.startsWith("/api/")) return path;
  return `${path}${path.includes("?") ? "&" : "?"}ws=${encodeURIComponent(ws)}`;
}
export async function api(path, { method = "GET", body, signal } = {}) {
  const ws = currentWorkspaceId();
  const headers = { "X-Workspace": ws };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(withWorkspace(path, ws), {
    method,
    credentials: "same-origin",
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    window.dispatchEvent(new CustomEvent("nexora:signed-out"));
  }
  if (res.status === 403) window.dispatchEvent(new CustomEvent("nexora:forbidden", { detail: data.error || "Your role can't do this." }));
  if (res.status === 404 && data.error === "Workspace not found.") window.dispatchEvent(new CustomEvent("nexora:workspace-gone"));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status}).`, res.status, data);
  return data;
}
export const get = (path, opts) => api(path, opts);
export const post = (path, body) => api(path, { method: "POST", body: body ?? {} });
export const patch = (path, body) => api(path, { method: "PATCH", body });
export const del = (path, body) => api(path, { method: "DELETE", body });
export const enc = encodeURIComponent;
/** Downloads a report as an Excel (xlsx) or Word (docx) file built by the server. */
export async function downloadReportFile(id, format) {
  const ws = currentWorkspaceId();
  const res = await fetch(withWorkspace(`/api/reports/${enc(id)}/download?format=${format}`, ws), { credentials: "same-origin", headers: { "X-Workspace": ws } });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error || `Download failed (${res.status}).`, res.status);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || `report.${format}`;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Polls a run until it finishes. Resolves with the final run. */
export async function waitForRun(runId, { onUpdate, timeoutMs = 120000 } = {}) {
  const started = Date.now();
  let delay = 1200;
  for (;;) {
    const { run } = await get(`/api/runs/${enc(runId)}`);
    onUpdate?.(run);
    if (run.status === "succeeded" || run.status === "failed" || run.status === "stopped") return run;
    if (Date.now() - started > timeoutMs) return run;
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.3, 4000);
  }
}
export const put = (path, body) => api(path, { method: "PUT", body });
