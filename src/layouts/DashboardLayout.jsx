import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Bell, Building2, Check, ChevronDown, Hexagon, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Plus, Settings, User, X } from "lucide-react";
import { fetchMe, logout } from "../auth";
import { get } from "../api";
import { WorkspaceContext } from "../workspace";
import { fmtUsd } from "../pages/dashboard/ui";
import Brand from "../components/Brand";
import RouteStage from "../components/RouteStage";
import { CommandPaletteProvider, PaletteTrigger } from "../palette/CommandPalette";
import { NAV, MANAGE, ADMIN, TEAM } from "./navItems";
import { currentWorkspaceId, setCurrentWorkspaceId, permissions, ROLE_LABEL } from "../orgs";
import { useMenu, readCollapsed, saveCollapsed } from "./useMenu";
import { startMagnetic } from "../motion/magnetic";

function NavItems({ items, badges, onNav }) {
  return (
    <nav className="nav-group">
      {items.map(([label, path, Icon]) => (
        <NavLink key={path} to={path} end={path === "/dashboard"} title={label} className={({ isActive }) => `side-link${isActive ? " active" : ""}`} onClick={onNav}>
          <span className="side-link-icon"><Icon size={16} /></span>
          <span className="side-link-label">{label}</span>
          {badges[path] ? <span className="nav-badge">{badges[path] > 99 ? "99+" : badges[path]}</span> : null}
        </NavLink>
      ))}
    </nav>
  );
}

function WorkspaceMenu({ user, initial, onNav, orgs, wsId, onSwitch }) {
  const { open, toggle, close, triggerRef, menuRef } = useMenu();
  const navigate = useNavigate();
  const go = () => { close(false); onNav(); };
  const pick = (id) => { close(false); onNav(); if (id !== wsId) onSwitch(id); };
  const org = wsId !== "personal" ? (orgs || []).find((o) => o.id === wsId) : null;
  const orgInitial = (name) => name.trim().charAt(0).toUpperCase() || "O";
  return (
    <div className="ws-menu">
      <button type="button" ref={triggerRef} className="workspace-switch" aria-haspopup="menu" aria-expanded={open} aria-controls="ws-menu-list" onClick={toggle} title={org ? org.name : "Personal workspace"}>
        <span className={`ws-avatar${org ? " ws-avatar-org" : ""}`} aria-hidden="true">{org ? orgInitial(org.name) : initial}</span>
        <span className="ws-text"><span className="ws-name">{org ? org.name : user.name || "Personal"}</span><small>{org ? `Organization · ${ROLE_LABEL[org.role]}` : "Personal workspace"}</small></span>
        <ChevronDown size={13} className="ws-chevron" />
      </button>
      {open ? (
        <div className="nx-menu ws-dropdown" id="ws-menu-list" role="menu" ref={menuRef} aria-label="Workspace">
          <p className="ws-menu-label">Switch workspace</p>
          <button type="button" role="menuitemradio" aria-checked={wsId === "personal"} className={`nx-menu-item ws-option${wsId === "personal" ? " is-current" : ""}`} onClick={() => pick("personal")}>
            <span className="ws-avatar" aria-hidden="true">{initial}</span>
            <span className="ws-option-text"><b>Personal workspace</b><small>{user.email || user.phone}</small></span>
            {wsId === "personal" ? <Check size={14} className="ws-check" /> : null}
          </button>
          {(orgs || []).map((o) => (
            <button key={o.id} type="button" role="menuitemradio" aria-checked={wsId === o.id} className={`nx-menu-item ws-option${wsId === o.id ? " is-current" : ""}`} onClick={() => pick(o.id)}>
              <span className="ws-avatar ws-avatar-org" aria-hidden="true">{orgInitial(o.name)}</span>
              <span className="ws-option-text"><b>{o.name}</b><small>Organization</small></span>
              <span className={`role-pill role-${o.role}`}>{ROLE_LABEL[o.role]}</span>
              {wsId === o.id ? <Check size={14} className="ws-check" /> : null}
            </button>
          ))}
          <button type="button" role="menuitem" className="nx-menu-item" onClick={() => { go(); navigate("/dashboard/organizations?create=1"); }}><Plus size={15} /> Create organization</button>
          <Link role="menuitem" className="nx-menu-item" to="/dashboard/organizations" onClick={go}><Building2 size={15} /> All organizations</Link>
          <div className="nx-menu-sep" role="separator" />
          <Link role="menuitem" className="nx-menu-item" to="/dashboard/profile" onClick={go}><User size={15} /> Profile</Link>
          <Link role="menuitem" className="nx-menu-item" to="/dashboard/settings" onClick={go}><Settings size={15} /> Settings</Link>
        </div>
      ) : null}
    </div>
  );
}
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

export default function DashboardLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(null); // null = loading, false = signed out
  const [settings, setSettings] = useState(null);
  const [meta, setMeta] = useState(null);
  const [unread, setUnread] = useState(0);
  const [usage, setUsage] = useState(null);
  const [health, setHealth] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [orgs, setOrgs] = useState(null); // null = loading
  const [wsId, setWsId] = useState(currentWorkspaceId);
  const [toast, setToast] = useState("");
  const toastTimer = useRef(0);
  const toggleCollapsed = () => setCollapsed((c) => { saveCollapsed(!c); return !c; });
  useEffect(() => startMagnetic(), []);
  const [seenPath, setSeenPath] = useState(location.pathname);

  // Close the mobile sidebar on navigation (state-from-render pattern).
  if (seenPath !== location.pathname) { setSeenPath(location.pathname); if (menuOpen) setMenuOpen(false); }

  /* session guard: the server is the source of truth (httpOnly cookie) */
  useEffect(() => {
    let active = true;
    fetchMe().then((u) => { if (active) setUser(u || false); }).catch(() => { if (active) setUser(false); });
    const onSignedOut = () => setUser(false);
    window.addEventListener("nexora:signed-out", onSignedOut);
    return () => { active = false; window.removeEventListener("nexora:signed-out", onSignedOut); };
  }, []);

  /* workspaces: list my orgs; a stored org that no longer exists (or I left) falls back to Personal */
  const switchWorkspace = useCallback((id) => {
    setSettings(null); setUnread(0);
    setWsId(setCurrentWorkspaceId(id));
  }, []);
  const applyOrgs = useCallback((list) => {
    setOrgs(list);
    const cur = currentWorkspaceId();
    if (cur !== "personal" && !list.some((o) => o.id === cur)) switchWorkspace("personal");
  }, [switchWorkspace]);
  const reloadOrgs = useCallback(() => get("/api/orgs")
    .then((d) => { applyOrgs(d.orgs); return d.orgs; })
    .catch(() => { setOrgs((o) => o || []); return null; }), [applyOrgs]);
  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    get("/api/orgs").then((d) => { if (active) applyOrgs(d.orgs); })
      .catch(() => { if (active) applyOrgs([]); });
    return () => { active = false; };
  }, [user, applyOrgs]);
  useEffect(() => {
    const show = (text) => {
      setToast(text);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(""), 4200);
    };
    const onForbidden = (e) => show(e.detail || "Your role can't do this.");
    const onGone = () => { show("That organization is no longer available."); reloadOrgs(); };
    window.addEventListener("nexora:forbidden", onForbidden);
    window.addEventListener("nexora:workspace-gone", onGone);
    return () => { window.removeEventListener("nexora:forbidden", onForbidden); window.removeEventListener("nexora:workspace-gone", onGone); clearTimeout(toastTimer.current); };
  }, [reloadOrgs]);
  const refreshCounts = useCallback(() => {
    get("/api/notifications").then((d) => setUnread(d.unread)).catch(() => {});
    get("/api/usage").then(setUsage).catch(() => {});
  }, []);
  const notifyDataChanged = useCallback(() => setDataVersion((v) => v + 1), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (!user) return undefined;
    get("/api/settings").then((d) => setSettings(d.settings)).catch(() => {});
    get("/api/meta").then(setMeta).catch(() => {});
    const checkHealth = () => fetch("/api/health")
      .then(async (r) => { await r.text().catch(() => ""); setHealth(r.ok ? "operational" : "degraded"); }) // read the body so the request completes
      .catch(() => setHealth("degraded"));
    checkHealth();
    const t = setInterval(() => { refreshCounts(); checkHealth(); }, 60000);
    return () => clearInterval(t);
  }, [user, refreshCounts, wsId]);

  /* refresh badges on navigation */
  useEffect(() => { if (user) refreshCounts(); }, [location.pathname, user, refreshCounts, wsId]);
  const currentOrg = wsId !== "personal" ? (orgs || []).find((o) => o.id === wsId) || null : null;
  const workspace = useMemo(
    () => ({ id: wsId, ...permissions(currentOrg ? currentOrg.role : "owner"), org: currentOrg, isOrg: Boolean(currentOrg) }),
    [wsId, currentOrg],
  );
  const ctx = useMemo(
    () => ({ user, setUser, settings, setSettings, meta, refreshCounts, dataVersion, notifyDataChanged, workspace, orgs, reloadOrgs, switchWorkspace }),
    [user, settings, meta, refreshCounts, dataVersion, notifyDataChanged, workspace, orgs, reloadOrgs, switchWorkspace],
  );

  if (user === null) return <div className="auth-loading" role="status">Checking your session…</div>;
  if (user === false) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // An org workspace is only used once membership is confirmed (prevents requests to an org I left).
  if (wsId !== "personal" && !currentOrg) return <div className="auth-loading" role="status">Opening workspace…</div>;

  const signOut = async () => {
    try { await logout(); } catch { /* cookie may already be gone */ }
    navigate("/login", { replace: true });
  };
  const label = user.name || user.email || user.phone;
  const initials = (user.name || user.email || user.phone || "U").replace(/^\+/, "").slice(0, 2).toUpperCase();
  const firstName = (user.name || user.email?.split("@")[0] || "there").split(" ")[0];
  const pct = usage ? Math.min(100, Math.round((usage.todayUsd / usage.dailyLimitUsd) * 100)) : 0;
  const badges = { "/dashboard/notifications": unread };

  return (
    <WorkspaceContext.Provider value={ctx}>
      <CommandPaletteProvider user={user} onBeforeOpen={closeMenu} notifyDataChanged={notifyDataChanged} workspace={workspace}>
        <div className={`app-shell${workspace.isOrg ? " ws-is-org" : ""}${workspace.canWrite ? "" : " ws-readonly"}${workspace.canAdmin ? "" : " ws-no-admin"}`}>
          <aside className={`sidebar${menuOpen ? " is-open" : ""}${collapsed ? " is-collapsed" : ""}`}>
            <div className="sidebar-head">
              <Brand icon={Hexagon} size={15} />
              <button type="button" className="sidebar-toggle" onClick={toggleCollapsed} aria-expanded={!collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
                {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              </button>
            </div>
            <WorkspaceMenu user={user} initial={(user.name || user.email || user.phone || "U").replace(/^\+/, "").charAt(0).toUpperCase()} onNav={closeMenu} orgs={orgs} wsId={wsId} onSwitch={switchWorkspace} />
            <p className="nav-label">Workspace</p>
            <NavItems items={NAV} badges={badges} onNav={closeMenu} />
            {workspace.isOrg ? (<><p className="nav-label">Team</p><NavItems items={TEAM} badges={badges} onNav={closeMenu} /></>) : null}
            <p className="nav-label">Manage</p>
            <NavItems items={user.isAdmin ? [...MANAGE, ...ADMIN] : MANAGE} badges={badges} onNav={closeMenu} />

            <div className="sidebar-foot">
              <Link className="usage glass-panel" to="/dashboard/usage" title="AI usage today">
                <div className="usage-row"><span>AI today</span><strong>{usage ? `${pct}%` : "…"}</strong></div>
                <div className="progress"><i style={{ width: `${pct}%` }} /></div>
                <small>{usage ? `${fmtUsd(usage.todayUsd)} of ${fmtUsd(usage.dailyLimitUsd)} daily limit` : "Loading usage…"}</small>
              </Link>
              <Link className="user-chip" to="/dashboard/profile" title="Profile">
                <span className="avatar">{initials}</span>
                <span><b>{user.name || (user.email ? user.email.split("@")[0] : "Account")}</b><small>{user.email || user.phone}</small></span>
                <ChevronDown size={13} />
              </Link>
              <button type="button" className="btn btn-ghost small sign-out-btn" onClick={signOut} title="Sign out"><LogOut size={14} /> <span className="side-link-label">Sign out</span></button>
            </div>
          </aside>

          <div className="mobile-top">
            <button className="icon-btn" aria-label={menuOpen ? "Close navigation" : "Open navigation"} onClick={() => setMenuOpen((o) => !o)}>
              {menuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
            <Link className="brand" to="/dashboard"><span className="brand-mark"><Hexagon size={14} /></span>NEXORA</Link>
            <Link className="icon-btn" to="/dashboard/notifications" aria-label="Notifications"><Bell size={17} />{unread ? <i className="notification-dot" /> : null}</Link>
          </div>
          {menuOpen ? <div className="sidebar-overlay" onClick={closeMenu} /> : null}

          <section className="app-content">
            <header className="app-topbar">
              <div>
                <span className="breadcrumb">{settings?.workspaceName || "Workspace"} / {label}{workspace.isOrg ? <span className={`role-pill role-${workspace.role}`}>{ROLE_LABEL[workspace.role]}</span> : null}</span>
                <h1>{greeting()}, {firstName} <span className="wave">✦</span></h1>
              </div>
              <div className="top-actions">
                <PaletteTrigger />
                {health ? (
                  <span className={`topbar-status${health === "operational" ? "" : " degraded"}`} title="Live check of the API and database">
                    <i /> {health === "operational" ? "All systems operational" : "Service degraded"}
                  </span>
                ) : null}
                <Link className="icon-btn" to="/dashboard/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                  <Bell size={17} />{unread ? <i className="notification-dot" /> : null}
                </Link>
                <Link className="user-chip top-user" to="/dashboard/profile" aria-label="Profile"><span className="top-avatar">{initials}</span></Link>
              </div>
            </header>
            {workspace.isOrg && !workspace.canWrite ? <p className="ws-readonly-note" role="note">View-only access: you're a viewer in {currentOrg.name}. Ask an admin for the member role to make changes.</p> : null}
            <RouteStage key={wsId}><Outlet /></RouteStage>
          </section>
        </div>
        {toast ? <div className="nx-toast" role="status" aria-live="polite">{toast}</div> : null}
      </CommandPaletteProvider>
    </WorkspaceContext.Provider>
  );
}
