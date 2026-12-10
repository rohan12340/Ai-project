// Organizations: list + create, members & invites, team activity, organization settings.
import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Building2, Check, Copy, Crown, LogOut, Mail, Plus, RefreshCw, Send, Trash2, UserMinus, Users } from "lucide-react";
import { get, post, patch, del, enc } from "../api";
import { useWorkspace } from "../workspace";
import { useRole, ROLE_LABEL, rank } from "../orgs";
import { Button, SectionHead, Modal, Loading, ErrorNote, EmptyState, DataTable, useApi, timeAgo } from "./dashboard/ui";

const RolePill = ({ role }) => <span className={`role-pill role-${role}`}>{ROLE_LABEL[role] || role}</span>;
// Mirrors the server rules (api/_org_routes.js) so the UI only offers what will succeed.
function manageableRoles(myRole, targetRole) {
  if (myRole === "owner") return ["owner", "admin", "member", "viewer"];
  if (myRole === "admin" && rank(targetRole) < rank("admin")) return ["member", "viewer"];
  return [];
}
const invitableRoles = (myRole) => (myRole === "owner" ? ["admin", "member", "viewer"] : myRole === "admin" ? ["member", "viewer"] : []);
const personName = (m) => m.name || m.email || m.phone || m.userId;

/* ═══ Organizations (list + create) ═══ */
function CreateOrgModal({ close }) {
  const { reloadOrgs, switchWorkspace } = useWorkspace();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) { setError("Use at least 2 characters."); return; }
    setBusy(true); setError("");
    try {
      const { org } = await post("/api/orgs", { name: name.trim() });
      await reloadOrgs();
      switchWorkspace(org.id);
      navigate("/dashboard/org/members");
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal eyebrow="Organization" title="Create an organization" close={close}>
      <form className="modal-form" onSubmit={submit}>
        <label>Name<input autoFocus className="form-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Acme Labs" /></label>
        <p className="muted small">You'll be the owner. Your personal workspace stays as it is; switch between them from the sidebar.</p>
        {error ? <small className="form-error">{error}</small> : null}
        <Button type="submit" disabled={busy}><Plus size={14} /> {busy ? "Creating…" : "Create organization"}</Button>
      </form>
    </Modal>
  );
}
export function OrganizationsPage() {
  const { orgs, switchWorkspace, workspace } = useWorkspace();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(() => params.get("create") === "1");
  const closeCreate = () => { setCreating(false); if (params.has("create")) setParams({}, { replace: true }); };
  const open = (id) => { switchWorkspace(id); navigate("/dashboard"); };
  return (
    <div className="page-wrap org-page">
      <SectionHead eyebrow="Workspaces" title="Organizations" action={<Button onClick={() => setCreating(true)}><Plus size={16} /> Create organization</Button>} />
      <p className="page-lede">Organizations are shared workspaces with their own projects, tasks and agents. Your personal workspace is always private to you.</p>
      {orgs === null ? <Loading /> : (
        <div className="org-grid">
          <article className={`org-card glass-panel${workspace.id === "personal" ? " is-current" : ""}`}>
            <div className="org-card-head"><span className="ws-avatar" aria-hidden="true">P</span><div><h3>Personal workspace</h3><small className="muted">Only you</small></div></div>
            <div className="org-card-foot">{workspace.id === "personal" ? <span className="org-current"><Check size={13} /> Current</span> : <Button variant="secondary" small onClick={() => open("personal")}>Switch <ArrowRight size={13} /></Button>}</div>
          </article>
          {orgs.map((o) => (
            <article key={o.id} className={`org-card glass-panel${workspace.id === o.id ? " is-current" : ""}`}>
              <div className="org-card-head"><span className="ws-avatar ws-avatar-org" aria-hidden="true">{o.name.charAt(0).toUpperCase()}</span><div><h3>{o.name}</h3><small className="muted">{o.slug}</small></div><RolePill role={o.role} /></div>
              {o.settings?.description ? <p className="muted small">{o.settings.description}</p> : null}
              <div className="org-card-foot">{workspace.id === o.id ? <span className="org-current"><Check size={13} /> Current</span> : <Button variant="secondary" small onClick={() => open(o.id)}>Switch <ArrowRight size={13} /></Button>}</div>
            </article>
          ))}
        </div>
      )}
      {orgs && !orgs.length ? <EmptyState icon={Building2} title="No organizations yet" text="Create one and invite your team by email." action={<Button onClick={() => setCreating(true)}><Plus size={15} /> Create organization</Button>} /> : null}
      {creating ? <CreateOrgModal close={closeCreate} /> : null}
    </div>
  );
}

/** Org-only pages redirect to the organizations list in the personal workspace. */
function useOrgOrRedirect() {
  const role = useRole();
  return role.isOrg ? role : null;
}

/* ═══ Members + invites ═══ */
function InviteModal({ org, myRole, close, onSent }) {
  const roles = invitableRoles(myRole);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(roles.includes("member") ? "member" : roles[0]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await post(`/api/orgs/${enc(org.id)}/invites`, { email: email.trim(), role });
      setSent(res); onSent();
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <Modal eyebrow={org.name} title="Invite by email" close={close}>
      {sent ? (
        <div className="modal-form">
          <p className="form-success"><Check size={14} /> Invite sent to {sent.invite.email} as {ROLE_LABEL[sent.invite.role]}. The link works once and expires in 7 days.</p>
          {sent.demo ? <DemoLink link={sent.link} /> : null}
          <div className="row-actions"><Button variant="secondary" onClick={() => { setSent(null); setEmail(""); }}>Invite another</Button><Button onClick={close}>Done</Button></div>
        </div>
      ) : (
        <form className="modal-form" onSubmit={submit}>
          <label>Email<input autoFocus type="email" className="form-input" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} placeholder="teammate@company.com" required /></label>
          <label>Role<select className="form-input" value={role} onChange={(e) => setRole(e.target.value)}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
          <p className="muted small">Viewers can read everything. Members create and run work. Admins also manage members, settings, automations and integrations.</p>
          {error ? <small className="form-error">{error}</small> : null}
          <Button type="submit" disabled={busy || !email.trim()}><Send size={14} /> {busy ? "Sending…" : "Send invite"}</Button>
        </form>
      )}
    </Modal>
  );
}
function DemoLink({ link }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); } };
  return (
    <div className="demo-link glass-panel">
      <small className="muted">Demo mode: email isn't configured on this server, so here's the invite link.</small>
      <code data-testid="invite-link">{link}</code>
      <button type="button" className="table-action" onClick={copy}><Copy size={12} /> {copied ? "Copied" : "Copy link"}</button>
    </div>
  );
}
export function OrgMembersPage() {
  const role = useOrgOrRedirect();
  if (!role) return <Navigate to="/dashboard/organizations" replace />;
  return <OrgMembers org={role.org} myRole={role.role} />;
}
function OrgMembers({ org, myRole }) {
  const { user } = useWorkspace();
  const isAdmin = rank(myRole) >= rank("admin");
  const members = useApi(() => get(`/api/orgs/${enc(org.id)}/members`), [org.id]);
  const invites = useApi(() => (isAdmin ? get(`/api/orgs/${enc(org.id)}/invites`) : Promise.resolve({ invites: [] })), [org.id, isAdmin]);
  const [inviting, setInviting] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [demo, setDemo] = useState(null);
  const act = async (fn, done) => {
    setErr(""); setNote("");
    try { const r = await fn(); if (done) done(r); members.reload(true); invites.reload(true); }
    catch (e) { setErr(e.message); }
  };
  const list = members.data?.members || [];
  return (
    <div className="page-wrap org-page">
      <SectionHead eyebrow={org.name} title="Members" action={isAdmin ? <Button onClick={() => setInviting(true)}><Mail size={16} /> Invite</Button> : null} />
      {err ? <ErrorNote error={err} /> : null}
      {note ? <p className="form-success notice-line">{note}</p> : null}
      {demo ? <DemoLink link={demo} /> : null}
      <ErrorNote error={members.error} retry={members.reload} />
      {members.loading && !members.data ? <Loading /> : (
        <DataTable headers={["Member", "Role", "Joined", ""]} empty="No members."
          rows={list.map((m) => {
            const options = m.userId === user.id ? [] : manageableRoles(myRole, m.role);
            return {
              key: m.userId,
              cells: [
                <span key="n" className="member-cell"><span className="ws-avatar" aria-hidden="true">{personName(m).charAt(0).toUpperCase()}</span><span><b>{personName(m)}{m.userId === user.id ? " (you)" : ""}</b>{m.name && m.email ? <small className="muted">{m.email}</small> : null}</span></span>,
                options.length ? (
                  <select key="r" className="select-btn small" value={m.role} aria-label={`Role for ${personName(m)}`}
                    onChange={(e) => act(() => patch(`/api/orgs/${enc(org.id)}/members/${enc(m.userId)}`, { role: e.target.value }), () => setNote(`${personName(m)} is now ${ROLE_LABEL[e.target.value]}.`))}>
                    {options.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                ) : <RolePill key="r" role={m.role} />,
                <span key="j">{timeAgo(m.joinedAt)}</span>,
                options.length ? (
                  <button key="x" type="button" className="table-action danger" aria-label={`Remove ${personName(m)}`}
                    onClick={() => { if (window.confirm(`Remove ${personName(m)} from ${org.name}?`)) act(() => del(`/api/orgs/${enc(org.id)}/members/${enc(m.userId)}`), () => setNote(`Removed ${personName(m)}.`)); }}>
                    <UserMinus size={12} /> Remove
                  </button>
                ) : null,
              ],
            };
          })} />
      )}
      {isAdmin ? (
        <>
          <h3 className="org-subhead">Pending invites</h3>
          <ErrorNote error={invites.error} retry={invites.reload} />
          {invites.loading && !invites.data ? <Loading /> : (
            <DataTable headers={["Email", "Role", "Sent", "Status", ""]} empty="No pending invites."
              rows={(invites.data?.invites || []).map((i) => ({
                key: i.id,
                cells: [
                  i.email, <RolePill key="r" role={i.role} />, <span key="s">{timeAgo(i.lastSentAt || i.createdAt)}{i.invitedBy ? ` · ${i.invitedBy}` : ""}</span>,
                  <span key="st" className={i.expired ? "form-error" : "muted"}>{i.expired ? "Expired" : "Pending"}</span>,
                  invitableRoles(myRole).includes(i.role) ? (
                    <span key="a" className="row-inline-actions">
                      <button type="button" className="table-action" onClick={() => act(() => post(`/api/orgs/${enc(org.id)}/invites/${enc(i.id)}/resend`), (r) => { setNote(`Invite re-sent to ${i.email}.`); setDemo(r.demo ? r.link : null); })}><RefreshCw size={12} /> Resend</button>
                      <button type="button" className="table-action danger" onClick={() => act(() => del(`/api/orgs/${enc(org.id)}/invites/${enc(i.id)}`), () => setNote(`Revoked the invite for ${i.email}.`))}><Trash2 size={12} /> Revoke</button>
                    </span>
                  ) : null,
                ],
              }))} />
          )}
        </>
      ) : <p className="muted small">Only admins and owners can invite people or change roles.</p>}
      {inviting ? <InviteModal org={org} myRole={myRole} close={() => setInviting(false)} onSent={() => invites.reload(true)} /> : null}
    </div>
  );
}

/* ═══ Team activity ═══ */
export function OrgActivityPage() {
  const role = useOrgOrRedirect();
  if (!role) return <Navigate to="/dashboard/organizations" replace />;
  return <OrgActivity org={role.org} />;
}
function OrgActivity({ org }) {
  const [limit, setLimit] = useState(50);
  const { data, error, loading, reload } = useApi(() => get(`/api/orgs/${enc(org.id)}/activity?limit=${limit}`), [org.id, limit]);
  return (
    <div className="page-wrap org-page">
      <SectionHead eyebrow={org.name} title="Team activity" action={<Button variant="secondary" onClick={() => reload()}><RefreshCw size={15} /> Refresh</Button>} />
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : (
        <DataTable headers={["Who", "Event", "When"]} empty="No team activity yet."
          rows={(data?.activity || []).map((a) => ({ key: a.id, cells: [<b key="w">{a.actorName || "NEXORA"}</b>, a.message, <span key="t" title={new Date(a.createdAt).toLocaleString()}>{timeAgo(a.createdAt)}</span>] }))} />
      )}
      {data && data.activity.length >= limit && limit < 200 ? <div className="row-actions"><Button variant="secondary" onClick={() => setLimit(200)}>Load more</Button></div> : null}
    </div>
  );
}

/* ═══ Organization settings ═══ */
export function OrgSettingsPage() {
  const role = useOrgOrRedirect();
  if (!role) return <Navigate to="/dashboard/organizations" replace />;
  return <OrgSettings key={role.org.id} org={role.org} myRole={role.role} />;
}
function OrgSettings({ org, myRole }) {
  const { reloadOrgs, user, setSettings } = useWorkspace();
  const navigate = useNavigate();
  const isAdmin = rank(myRole) >= rank("admin");
  const isOwner = myRole === "owner";
  const [name, setName] = useState(org.name);
  const [description, setDescription] = useState(org.settings?.description || "");
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [heir, setHeir] = useState("");
  const [confirmName, setConfirmName] = useState("");
  const members = useApi(() => (isOwner ? get(`/api/orgs/${enc(org.id)}/members`) : Promise.resolve({ members: [] })), [org.id, isOwner]);
  const run = async (fn, msg) => {
    setError(""); setFlash("");
    try { await fn(); if (msg) setFlash(msg); return true; } catch (e) { setError(e.message); return false; }
  };
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      await patch(`/api/orgs/${enc(org.id)}`, { name: name.trim(), settings: { description } });
      await reloadOrgs();
      const s = await get("/api/settings"); setSettings(s.settings);
    }, "Saved");
  };
  const leave = async () => {
    if (!window.confirm(`Leave ${org.name}? You'll lose access to its projects and tasks.`)) return;
    if (await run(() => post(`/api/orgs/${enc(org.id)}/leave`))) { await reloadOrgs(); navigate("/dashboard"); }
  };
  const transfer = async () => {
    const m = members.data?.members.find((x) => x.userId === heir);
    if (!m || !window.confirm(`Make ${personName(m)} the owner? You'll become an admin.`)) return;
    if (await run(() => post(`/api/orgs/${enc(org.id)}/transfer`, { userId: heir }), `${personName(m)} is now the owner.`)) { setHeir(""); await reloadOrgs(); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${org.name} and all of its data for every member? This can't be undone.`)) return;
    if (await run(() => del(`/api/orgs/${enc(org.id)}`, { confirm: confirmName }))) { await reloadOrgs(); navigate("/dashboard"); }
  };
  const others = (members.data?.members || []).filter((m) => m.userId !== user.id);
  return (
    <div className="page-wrap org-page settings-page">
      <SectionHead eyebrow={org.name} title="Organization settings" action={flash ? <span className="saved-flash"><Check size={14} /> {flash}</span> : null} />
      <ErrorNote error={error} />
      <form className="org-form glass-panel" onSubmit={save}>
        <label>Name<input className="form-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} disabled={!isAdmin} /></label>
        <label>Description<textarea className="form-input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} disabled={!isAdmin} placeholder="What does this team work on?" /></label>
        <div className="org-form-foot">
          <span className="muted small">Your role: <RolePill role={myRole} /> · Slug <code>{org.slug}</code></span>
          {isAdmin ? <Button type="submit" disabled={name.trim().length < 2 || (name.trim() === org.name && description === (org.settings?.description || ""))}><Check size={14} /> Save</Button> : null}
        </div>
      </form>
      <p className="muted small">Workspace options (timezone, notifications, retention) for this organization are under <Link className="table-action" to="/dashboard/settings">Settings</Link>.</p>
      {isOwner ? (
        <section className="org-zone glass-panel">
          <h3><Crown size={15} /> Transfer ownership</h3>
          <p className="muted small">The new owner gets full control. You become an admin.</p>
          <div className="org-zone-row">
            <select className="select-btn" value={heir} onChange={(e) => setHeir(e.target.value)} aria-label="New owner">
              <option value="">Choose a member…</option>
              {others.map((m) => <option key={m.userId} value={m.userId}>{personName(m)} ({ROLE_LABEL[m.role]})</option>)}
            </select>
            <Button variant="secondary" onClick={transfer} disabled={!heir}><Users size={14} /> Transfer</Button>
          </div>
        </section>
      ) : null}
      <section className="org-zone glass-panel">
        <h3><LogOut size={15} /> Leave organization</h3>
        <p className="muted small">{isOwner ? "If you're the only owner, transfer ownership or delete the organization first." : "You can be invited back later."}</p>
        <div className="org-zone-row"><Button variant="secondary" onClick={leave}><LogOut size={14} /> Leave {org.name}</Button></div>
      </section>
      {isOwner ? (
        <section className="org-zone org-danger glass-panel">
          <h3><Trash2 size={15} /> Delete organization</h3>
          <p className="muted small">Removes every member, invite, project, task and agent in {org.name}. Type the name to confirm.</p>
          <div className="org-zone-row">
            <input className="form-input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={org.name} aria-label="Type the organization name to confirm" />
            <button type="button" className="btn btn-danger" onClick={remove} disabled={confirmName !== org.name}><Trash2 size={14} /> Delete</button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
