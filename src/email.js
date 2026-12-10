// Hooks and helpers for the Copilot "Draft email" mode (Gmail connection + draft/send). No components.
import { useCallback, useEffect, useState } from "react";
import { get, post } from "./api";

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
export const MAX_RECIPIENTS = 5;
export const MAX_SUBJECT = 150;
export const MAX_BODY = 5000;
export const validEmail = (v) => typeof v === "string" && v.length <= 254 && EMAIL_RE.test(v);
export const splitList = (text) => [...new Set(String(text || "").split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];

/** Client-side check mirroring the server; returns an error string or "". */
export function draftProblem({ to, cc, subject, body }) {
  const t = splitList(to);
  const c = splitList(cc).filter((e) => !t.includes(e));
  if (!t.length) return "Add at least one recipient.";
  const bad = [...t, ...c].find((e) => !validEmail(e));
  if (bad) return `"${bad}" isn't a valid email address.`;
  if (t.length + c.length > MAX_RECIPIENTS) return `At most ${MAX_RECIPIENTS} recipients in total.`;
  if (!subject.trim()) return "Add a subject.";
  if (/[\r\n]/.test(subject) || subject.length > MAX_SUBJECT) return `Subject must be one line, at most ${MAX_SUBJECT} characters.`;
  if (!body.trim()) return "Write a message.";
  if (body.length > MAX_BODY) return `Message must be at most ${MAX_BODY} characters.`;
  return "";
}

/** Gmail connection status for the signed-in user. */
export function useGmail() {
  const [status, setStatus] = useState(null);
  const reload = useCallback(() => get("/api/gmail/status").then(setStatus).catch(() => setStatus({ connected: false, configured: false })), []);
  useEffect(() => { reload(); }, [reload]);
  const disconnect = useCallback(async () => { await post("/api/gmail/disconnect"); await reload(); }, [reload]);
  return { status, reload, disconnect };
}

/** Reads ?gmail=connected|error once, removes it from the URL, returns the toast text. */
export function useGmailReturnNotice() {
  const [notice, setNotice] = useState(() => {
    const v = new URLSearchParams(window.location.search).get("gmail");
    return !v ? "" : v === "connected" ? "Gmail connected." : "Couldn't connect Gmail. Try again.";
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("gmail")) return;
    url.searchParams.delete("gmail");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
  return [notice, setNotice];
}

export const draftEmail = (prompt) => post("/api/email/draft", { prompt });
export const sendEmail = ({ to, cc, subject, body }) => post("/api/email/send", { to: splitList(to), cc: splitList(cc), subject: subject.trim(), body });
