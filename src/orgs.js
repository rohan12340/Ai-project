// Current workspace (Personal or an organization) and role helpers. Plain module + hooks, no components.
import { useWorkspace } from "./workspace";

const KEY = "nexora:workspace";
const ORG_ID = /^[A-Za-z0-9_-]{6,32}$/;
export const ROLES = ["viewer", "member", "admin", "owner"];
export const ROLE_LABEL = { owner: "Owner", admin: "Admin", member: "Member", viewer: "Viewer" };
export const rank = (role) => ROLES.indexOf(role);

function readStored() {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v && ORG_ID.test(v) ? v : "personal";
  } catch { return "personal"; }
}
let current = readStored();
/** "personal" or an org id; read by the API client on every request. */
export const currentWorkspaceId = () => current;
export function setCurrentWorkspaceId(id) {
  current = id && ORG_ID.test(id) ? id : "personal";
  try { globalThis.localStorage?.setItem(KEY, current); } catch { /* storage unavailable */ }
  return current;
}

/** Role-based permissions for the current workspace (Personal = owner). */
export function permissions(role) {
  const r = rank(role || "owner");
  return { role: role || "owner", canWrite: r >= rank("member"), canAdmin: r >= rank("admin"), isOwner: r >= rank("owner") };
}
/** { role, canWrite, canAdmin, isOwner, org, isOrg } for the workspace being viewed. */
export function useRole() {
  const ws = useWorkspace();
  return ws?.workspace || { ...permissions("owner"), org: null, isOrg: false };
}

/* ── return-to after sign-in (invite links) ── */
const RETURN_KEY = "nexora:return-to";
const RETURNABLE = /^\/invite\/[A-Za-z0-9_-]{43}$/;
export function rememberReturnTo(path) {
  try { if (RETURNABLE.test(path)) globalThis.sessionStorage?.setItem(RETURN_KEY, path); } catch { /* storage unavailable */ }
}
/** The saved invite path (once), else the dashboard. */
export function takeReturnTo(fallback = "/dashboard") {
  try {
    const v = globalThis.sessionStorage?.getItem(RETURN_KEY);
    globalThis.sessionStorage?.removeItem(RETURN_KEY);
    return v && RETURNABLE.test(v) ? v : fallback;
  } catch { return fallback; }
}
