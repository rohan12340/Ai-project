import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Bot, CornerDownLeft, FolderKanban, ListTodo, Plus, Search, X } from "lucide-react";
import { get } from "../api";
import { isModalOpen } from "../components/overlays";
import { palettePages } from "../layouts/navItems";
import { ProjectForm } from "../pages/dashboard/projects";
import { CreateTaskModal } from "../pages/dashboard/tasks";
import { AgentForm } from "../pages/dashboard/agents";
import { PaletteContext, usePalette } from "./context";
import { isMacPlatform, isPaletteShortcut, shortcutHint } from "./shortcut";
import { buildPaletteIndex, searchPalette, flatten, createdTaskNotice } from "./search";

const KIND_ICON = { project: FolderKanban, task: ListTodo, agent: Bot, create: Plus };

function focusPageContent() {
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("page-content")?.focus({ preventScroll: true })));
}

function tabbables(root) {
  return [...root.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
}

function PaletteDialog({ isAdmin, isOrg, canWrite, close, run }) {
  const [query, setQuery] = useState("");
  const [data, setData] = useState({ status: "loading", projects: [], tasks: [], agents: [], error: "" });
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState(0);
  const [announce, setAnnounce] = useState("");
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([get("/api/projects", { signal: ctrl.signal }), get("/api/tasks", { signal: ctrl.signal }), get("/api/agents", { signal: ctrl.signal })])
      .then(([p, t, a]) => setData({ status: "ready", projects: p.projects, tasks: t.tasks, agents: a.agents, error: "" }))
      .catch((e) => { if (e.name !== "AbortError") setData((d) => ({ ...d, status: "error", error: e.message })); });
    return () => ctrl.abort();
  }, [attempt]);

  const pages = useMemo(() => palettePages(isAdmin, isOrg), [isAdmin, isOrg]);
  const index = useMemo(() => buildPaletteIndex({ pages, projects: data.projects, tasks: data.tasks, agents: data.agents }), [pages, data]);
  const result = useMemo(() => searchPalette(index, query, { loaded: data.status === "ready", canCreate: canWrite }), [index, query, data.status, canWrite]);
  const flat = useMemo(() => flatten(result.groups), [result]);
  const signature = flat.map((i) => i.optionId).join("|");

  // First result becomes active whenever the list changes (state-from-render pattern).
  const [seenSignature, setSeenSignature] = useState(signature);
  if (seenSignature !== signature) { setSeenSignature(signature); setActive(0); }
  const activeItem = flat[Math.min(active, flat.length - 1)];

  useEffect(() => {
    const t = setTimeout(() => setAnnounce(`${flat.length} result${flat.length === 1 ? "" : "s"}`), 250);
    return () => clearTimeout(t);
  }, [signature, flat.length]);

  useEffect(() => {
    if (!activeItem) return;
    document.getElementById(activeItem.optionId)?.scrollIntoView({ block: "nearest" });
  }, [activeItem]);

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!flat.length) return;
      setActive((i) => (e.key === "ArrowDown" ? (i + 1) % flat.length : (i - 1 + flat.length) % flat.length));
    } else if (e.key === "Enter") {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (activeItem) run(activeItem);
    }
  };
  const onDialogKeyDown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); close("escape"); return; }
    if (e.key !== "Tab") return;
    const items = tabbables(dialogRef.current);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!dialogRef.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  };

  const groupStart = {};
  let n = 0;
  for (const g of result.groups) { groupStart[g.id] = n; n += g.items.length; }

  return createPortal(
    <div className="palette-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) close("backdrop"); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" ref={dialogRef} onKeyDown={onDialogKeyDown}>
        <div className="palette-search">
          <Search size={17} />
          <input
            ref={inputRef}
            role="combobox"
            aria-label="Search pages, projects, tasks and agents"
            aria-expanded="true"
            aria-controls="palette-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeItem?.optionId}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search pages, projects, tasks and agents"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="icon-mini" onClick={() => close("button")} aria-label="Close command palette"><X size={14} /></button>
        </div>
        <div className="palette-body">
          {data.status === "loading" ? <div className="palette-status" role="status">Loading your workspace…</div> : null}
          {data.status === "error" ? (
            <div className="palette-status error" role="alert">
              {data.error}
              <button type="button" className="table-action" onClick={() => { setData((d) => ({ ...d, status: "loading" })); setAttempt((a) => a + 1); }}>Retry</button>
            </div>
          ) : null}
          {result.messages.map((m) => <div className="palette-status" key={m}>{m}</div>)}
          <div id="palette-listbox" role="listbox" aria-label="Results" ref={listRef}>
            {result.groups.map((g) => (
              <div className="palette-group" role="group" aria-labelledby={`palette-group-${g.id}`} key={g.id}>
                <span className="palette-group-label" id={`palette-group-${g.id}`}>{g.label}</span>
                {g.items.map((it, i) => {
                  const idx = groupStart[g.id] + i;
                  const item = flat[idx];
                  const Icon = it.icon || KIND_ICON[it.kind] || ArrowRight;
                  return (
                    <div
                      key={item.optionId}
                      id={item.optionId}
                      role="option"
                      aria-selected={idx === active}
                      className="palette-option"
                      onPointerMove={() => { if (idx !== active) setActive(idx); }}
                      onClick={() => run(item)}
                    >
                      <Icon size={15} />
                      <span className="palette-label">{it.label}</span>
                      {it.meta ? <span className="palette-meta">{it.meta}</span> : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="palette-foot" aria-hidden="true">
          <span>↑↓ to move</span><span><CornerDownLeft size={11} /> to open</span><span>Esc to close</span>
        </div>
        <div className="sr-only" aria-live="polite" aria-atomic="true">{announce}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Ctrl/⌘ K palette for the dashboard: search pages, projects, tasks, agents; create items. */
export function CommandPaletteProvider({ user, onBeforeOpen, notifyDataChanged, workspace, children }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [flow, setFlow] = useState(null); // { kind, projects }
  const [toast, setToast] = useState(null);
  const opener = useRef(null);
  const openRef = useRef(false);
  const mac = useMemo(() => isMacPlatform(), []);
  const cbs = useRef({ onBeforeOpen, notifyDataChanged });
  useEffect(() => { cbs.current = { onBeforeOpen, notifyDataChanged }; });

  // Route changes close the palette and any create flow (state-from-render pattern).
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    if (open) setOpen(false);
    if (flow) setFlow(null);
  }
  useEffect(() => { openRef.current = open; }, [open]);

  const restoreFocus = useCallback(() => {
    const root = document.getElementById("root");
    if (root) root.inert = false; // must be focusable again before focus moves back
    requestAnimationFrame(() => {
      const el = opener.current;
      if (el && el.isConnected && typeof el.focus === "function" && el !== document.body) el.focus();
      else document.querySelector(".palette-trigger")?.focus();
    });
  }, []);

  const openPalette = useCallback(() => {
    if (isModalOpen() || openRef.current) return;
    opener.current = document.activeElement;
    cbs.current.onBeforeOpen?.();
    openRef.current = true;
    setOpen(true);
  }, []);

  const closePalette = useCallback((reason) => {
    openRef.current = false;
    setOpen(false);
    if (reason !== "action") restoreFocus();
  }, [restoreFocus]);

  useEffect(() => {
    const onKey = (e) => {
      if (!isPaletteShortcut(e, mac)) return;
      e.preventDefault();
      if (openRef.current) closePalette("shortcut");
      else openPalette();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [mac, openPalette, closePalette]);

  // Everything behind the palette is inert while it is open.
  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return undefined;
    root.inert = open;
    return () => { root.inert = false; };
  }, [open]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const startFlow = useCallback(async (kind) => {
    if (kind === "project") { setFlow({ kind, projects: [] }); return; }
    try {
      const { projects } = await get("/api/projects");
      setFlow({ kind, projects: kind === "task" ? projects.filter((p) => p.status !== "archived") : projects });
    } catch {
      openPalette(); // the palette shows the request error with Retry
    }
  }, [openPalette]);

  const run = useCallback((item) => {
    closePalette("action");
    if (item.kind === "create") { startFlow(item.flow); return; }
    navigate(item.route);
    focusPageContent();
  }, [closePalette, navigate, startFlow]);

  const cancelFlow = useCallback(() => { setFlow(null); restoreFocus(); }, [restoreFocus]);
  const finishFlow = useCallback((route, notice) => {
    setFlow(null);
    navigate(route);
    cbs.current.notifyDataChanged?.();
    if (notice) setToast({ text: notice, id: Date.now() });
    focusPageContent();
  }, [navigate]);

  const ctx = useMemo(() => ({ open: openPalette, hint: shortcutHint(mac) }), [openPalette, mac]);

  return (
    <PaletteContext.Provider value={ctx}>
      {children}
      {open ? <PaletteDialog isAdmin={Boolean(user?.isAdmin)} isOrg={Boolean(workspace?.isOrg)} canWrite={workspace ? workspace.canWrite : true} close={closePalette} run={run} /> : null}
      {flow?.kind === "project" ? <ProjectForm close={cancelFlow} onSaved={(p) => finishFlow(`/dashboard/projects/${p.id}`)} /> : null}
      {flow?.kind === "task" ? (
        <CreateTaskModal projects={flow.projects} close={cancelFlow}
          onCreated={(task, runs) => finishFlow(`/dashboard/tasks?task=${task.id}`, createdTaskNotice(runs))} />
      ) : null}
      {flow?.kind === "agent" ? <AgentForm projects={flow.projects} close={cancelFlow} onSaved={(a) => finishFlow(`/dashboard/agents/${a.id}`)} /> : null}
      {toast ? createPortal(
        <div className="shell-toast" role="status" key={toast.id}>
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notice"><X size={14} /></button>
        </div>,
        document.body,
      ) : null}
    </PaletteContext.Provider>
  );
}

export function PaletteTrigger() {
  const palette = usePalette();
  if (!palette) return null;
  return (
    <button type="button" className="palette-trigger" onClick={palette.open} aria-label="Search, open command palette">
      <Search size={15} />
      <span>Search</span>
      <kbd>{palette.hint}</kbd>
    </button>
  );
}
