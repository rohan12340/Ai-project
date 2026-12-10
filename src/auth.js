// Browser-side helpers for the session API. The session itself lives in an httpOnly cookie.
async function call(path, { method = "POST", body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "Request failed.");
    err.status = res.status;
    throw err;
  }
  return data;
}

export const register = (email, password, { emailToken, phone, phoneToken } = {}) =>
  call("/api/auth/register", { body: { email, password, emailToken, phone: phone || undefined, phoneToken: phone ? phoneToken : undefined } });
export const login = (email, password) => call("/api/auth/login", { body: { email, password } });
export const logout = () => call("/api/auth/logout");

/** Returns the signed-in user, or null when not signed in. */
export async function fetchMe() {
  try { return (await call("/api/auth/me", { method: "GET" })).user; }
  catch (e) { if (e.status === 401) return null; throw e; }
}
/** Forgot password: token comes from verifying a purpose="reset" email code. Signs the user in on success. */
export const resetPassword = (email, token, newPassword) =>
  call("/api/auth/reset-password", { body: { email, token, newPassword } });
