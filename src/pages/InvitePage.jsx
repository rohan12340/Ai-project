// Public invite page: /invite/:token. Shows the org, asks the right account to sign in, then accepts.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Building2, LogIn, Mail, UserPlus } from "lucide-react";
import { get, post, enc } from "../api";
import { fetchMe, logout } from "../auth";
import { ROLE_LABEL, rememberReturnTo, setCurrentWorkspaceId } from "../orgs";

export default function InvitePage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ status: "loading" }); // loading | ready | error | done
  const [busy, setBusy] = useState(false);
  const [acceptError, setAcceptError] = useState("");
  const path = `/invite/${token}`;
  useEffect(() => {
    let active = true;
    Promise.all([get(`/api/invites/${enc(token)}`), fetchMe().catch(() => null)])
      .then(([d, me]) => { if (active) setState({ status: "ready", invite: d.invite, me }); })
      .catch((e) => { if (active) setState({ status: "error", error: e.message }); });
    return () => { active = false; };
  }, [token]);
  const accept = async () => {
    setBusy(true); setAcceptError("");
    try {
      const r = await post(`/api/invites/${enc(token)}/accept`);
      setCurrentWorkspaceId(r.org.id);
      setState((s) => ({ ...s, status: "done", org: r.org, message: r.alreadyMember ? r.message : `You joined ${r.org.name} as ${ROLE_LABEL[r.org.role]}.` }));
    } catch (e) { setAcceptError(e.message); }
    setBusy(false);
  };
  const switchAccount = async () => {
    try { await logout(); } catch { /* already signed out */ }
    rememberReturnTo(path);
    navigate("/login");
  };
  const { invite, me } = state;
  const rightAccount = me && invite && me.email === invite.email;
  return (
    <div className="page-wrap invite-page">
      <section className="invite-card glass-panel">
        <span className="invite-icon" aria-hidden="true"><Building2 size={22} /></span>
        {state.status === "loading" ? <p role="status">Checking your invite…</p> : null}
        {state.status === "error" ? (
          <>
            <span className="eyebrow">Invite</span>
            <h1>This invite can't be used</h1>
            <p className="muted" role="alert">{state.error}</p>
            <Link className="btn btn-secondary" to="/dashboard">Go to dashboard <ArrowRight size={14} /></Link>
          </>
        ) : null}
        {state.status === "ready" ? (
          <>
            <span className="eyebrow">You're invited</span>
            <h1>Join {invite.orgName}</h1>
            <p className="muted">{invite.invitedBy ? `${invite.invitedBy} invited ` : "Invite for "}<b>{invite.email}</b> as <span className={`role-pill role-${invite.role}`}>{ROLE_LABEL[invite.role]}</span></p>
            {rightAccount ? (
              <div className="invite-actions"><button type="button" className="btn btn-primary" onClick={accept} disabled={busy}>{busy ? "Joining…" : <>Accept invite <ArrowRight size={14} /></>}</button></div>
            ) : me ? (
              <>
                <p className="form-error" role="alert">You're signed in as {me.email || me.phone}. This invite is for {invite.email}.</p>
                <div className="invite-actions"><button type="button" className="btn btn-primary" onClick={switchAccount}><LogIn size={14} /> Sign in as {invite.email}</button></div>
              </>
            ) : (
              <>
                <p className="muted small"><Mail size={13} /> Sign in or create an account with {invite.email} to accept. You'll come back here afterwards.</p>
                <div className="invite-actions">
                  <Link className="btn btn-primary" to="/login" onClick={() => rememberReturnTo(path)}><LogIn size={14} /> Sign in</Link>
                  <Link className="btn btn-secondary" to="/register" onClick={() => rememberReturnTo(path)}><UserPlus size={14} /> Create account</Link>
                </div>
              </>
            )}
            {acceptError ? <p className="form-error" role="alert">{acceptError}</p> : null}
          </>
        ) : null}
        {state.status === "done" ? (
          <>
            <span className="eyebrow">Welcome</span>
            <h1>{state.org.name}</h1>
            <p className="form-success" role="status">{state.message}</p>
            <div className="invite-actions"><Link className="btn btn-primary" to="/dashboard">Open {state.org.name} <ArrowRight size={14} /></Link></div>
          </>
        ) : null}
      </section>
    </div>
  );
}
