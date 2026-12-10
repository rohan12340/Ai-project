import { useState } from "react";
import { Mail, Send, Sparkles, Trash2, Unplug } from "lucide-react";
import { draftEmail, draftProblem, sendEmail, splitList, useGmail, MAX_BODY, MAX_SUBJECT } from "../email";

export default function EmailDraftPanel({ onToast, initialPrompt = "", initialTo = "" }) {
  const { status, reload, disconnect } = useGmail();
  const [prompt, setPrompt] = useState(initialPrompt);
  const [draft, setDraft] = useState(() => (initialTo ? { to: initialTo, cc: "", subject: "", body: "" } : null));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const problem = draft ? draftProblem(draft) : "";
  const set = (k) => (e) => { setDraft((d) => ({ ...d, [k]: e.target.value })); setConfirming(false); };

  const makeDraft = async (e) => {
    e.preventDefault();
    if (!prompt.trim() || busy) return;
    setBusy("draft"); setError("");
    try {
      const { draft: d } = await draftEmail(prompt.trim());
      setDraft({ to: d.to.join(", "), cc: d.cc.join(", "), subject: d.subject, body: d.body });
      setNote([d.note, d.demo ? "Demo draft (AI is off here)." : ""].filter(Boolean).join(" "));
      setConfirming(false);
    } catch (err) { setError(err.message); } finally { setBusy(""); }
  };
  const send = async () => {
    if (problem || busy) return;
    if (!confirming) { setConfirming(true); return; }
    setBusy("send"); setError("");
    try {
      const res = await sendEmail(draft);
      onToast(`Email sent to ${[...res.to, ...res.cc].join(", ")}${res.demo ? " (demo, not delivered)" : ""}.`);
      setDraft(null); setPrompt(""); setNote(""); setConfirming(false);
    } catch (err) {
      setError(err.message);
      setConfirming(false);
      if (err.status === 409) reload();
    } finally { setBusy(""); }
  };
  const discard = () => { setDraft(null); setNote(""); setError(""); setConfirming(false); };
  const recipients = draft ? [...splitList(draft.to), ...splitList(draft.cc)] : [];

  return (
    <article className="email-panel glass-panel">
      <div className="email-head">
        <div className="copilot-orb"><Mail size={18} /></div>
        <div><span className="eyebrow">Draft email</span><h3>Describe it, review it, send it</h3></div>
        <div className="email-gmail">
          {!status ? <span className="muted small">Checking Gmail…</span> : status.connected ? (
            <>
              <span className="email-badge"><span className="email-dot" /> Sending as {status.email}{status.demo ? " (demo)" : ""}</span>
              <button type="button" className="email-link" onClick={() => disconnect().catch((e) => setError(e.message))}><Unplug size={13} /> Disconnect</button>
            </>
          ) : (
            <a className="btn btn-secondary email-connect" href="/api/gmail/connect"><Mail size={14} /> Connect Gmail</a>
          )}
        </div>
      </div>

      <form className="email-prompt" onSubmit={makeDraft}>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={2000} rows={3}
          placeholder="e.g. Email sam@acme.com and cc lee@acme.com: thanks for the demo, propose a follow-up next Tuesday"
          aria-label="Describe the email" />
        <button type="submit" className="btn btn-primary" disabled={!prompt.trim() || Boolean(busy)}>
          <Sparkles size={15} /> {busy === "draft" ? "Drafting…" : draft ? "Redraft" : "Draft"}
        </button>
      </form>

      {draft ? (
        <div className="email-form">
          {note ? <p className="email-note">{note}</p> : null}
          <label><span>To</span><input value={draft.to} onChange={set("to")} placeholder="name@example.com, …" /></label>
          <label><span>Cc</span><input value={draft.cc} onChange={set("cc")} placeholder="optional" /></label>
          <label><span>Subject</span><input value={draft.subject} onChange={set("subject")} maxLength={MAX_SUBJECT} /></label>
          <label className="email-body"><span>Message</span><textarea value={draft.body} onChange={set("body")} maxLength={MAX_BODY} rows={10} /></label>
          {problem ? <small className="muted">{problem}</small> : null}
          {confirming ? <p className="email-confirm" role="alert">Send to <strong>{recipients.join(", ")}</strong>? Click Send again to confirm.</p> : null}
          <div className="email-actions">
            <button type="button" className="btn btn-secondary" onClick={discard} disabled={busy === "send"}><Trash2 size={14} /> Discard</button>
            <button type="button" className="btn btn-primary" onClick={send}
              disabled={Boolean(problem) || Boolean(busy) || !status?.connected}
              title={!status?.connected ? "Connect Gmail first" : problem || ""}>
              <Send size={14} /> {busy === "send" ? "Sending…" : confirming ? "Confirm send" : "Send"}
            </button>
          </div>
          {!status?.connected ? <small className="muted">Connect Gmail to send this draft.</small> : null}
        </div>
      ) : null}
      {error ? <small className="form-error" role="alert">{error}</small> : null}
      <p className="muted small">Drafts are written by AI from your request. Nothing is sent until you press Send. Up to 5 recipients, 20 emails a day.</p>
    </article>
  );
}
