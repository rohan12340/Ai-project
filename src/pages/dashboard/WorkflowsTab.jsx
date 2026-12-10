// Workflows tab on the project page: list, create, enable, run, delete. The editor opens in the slot below.
import { lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Play, Plus, Trash2, Volume2, VolumeX } from "lucide-react";
import { get, post, put, del, enc } from "../../api";
import { useRole } from "../../orgs";
import { Button, DataTable, Pill, Loading, ErrorNote, useApi, timeAgo } from "./ui";
import { validateGraph } from "../../../api/_workflowGraph.js";
import { initGraph, workflowReducer } from "./workflowReducer.js";
import WorkflowSettings from "./WorkflowSettings.jsx";
import { ExecutionList, NodeResult } from "./WorkflowExecutions.jsx";
import { useExecutionPoll, nodeStatuses } from "./useExecutionPoll.js";
import View3D from "../../components/View3D";
import { use3DCapability } from "../../lib/capability3d";
import { useReducedMotion } from "../../lib/reducedMotion.js";
import { THEMES, readTheme, writeTheme } from "./wfTheme.js";
import { playWf, isSoundEnabled, setSoundEnabled } from "../../lib/workflowSound.js";
import { soundsForTransition } from "./wfSounds.js";
import "../../workflows.css";
const VIEW_KEY = "nexora:wf-view";
const NODE_TYPES = ["trigger", "condition", "run_agent", "create_task", "update_task", "create_report", "notify"];
const NEON = ["#22d3ee", "#fbbf24", "#a78bfa", "#2dd4bf", "#60a5fa", "#818cf8", "#f472b6"];
const readView = () => { try { return localStorage.getItem(VIEW_KEY) === "3d" ? "3d" : "2d"; } catch { return "2d"; } };
// Node colors for the 3D scene come from the theme's CSS variables on .wf-tab.
const readColors = (el) => {
  const css = el ? getComputedStyle(el) : null;
  return Object.fromEntries(NODE_TYPES.map((t, i) => [t, css?.getPropertyValue(`--wf-c-${t}`).trim() || NEON[i]]));
};
const readBackground = (el) => (el && getComputedStyle(el).getPropertyValue("--wf-bg").trim()) || "#070b1f";
const WorkflowCanvas = lazy(() => import("./WorkflowCanvas.jsx"));

const newDraft = (projectId) => ({
  projectId,
  name: "Untitled workflow",
  enabled: false,
  nodes: [{ id: "trigger", type: "trigger", x: 80, y: 120, settings: { event: "manual" } }],
  edges: [],
});

export default function WorkflowsTab({ project }) {
  const { canWrite } = useRole();
  const { data, error, loading, reload } = useApi(() => get(`/api/workflows?projectId=${enc(project.id)}`), [project.id]);
  const [selected, setSelected] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [theme, setTheme] = useState(readTheme);
  const reducedMotion = useReducedMotion();
  const pickTheme = (t) => setTheme(writeTheme(t));
  const workflows = data?.workflows || [];

  const act = async (key, fn) => {
    setBusy(key); setActionError(null);
    try { await fn(); await reload(true); } catch (e) { setActionError(e.message); } finally { setBusy(null); }
  };
  const openWorkflow = (wf) => { setSelected(wf); setSelectedNode(null); };
  const create = () => act("new", async () => { const { workflow } = await post("/api/workflows", newDraft(project.id)); openWorkflow(workflow); });
  const toggle = (wf) => act(wf.id, () => put(`/api/workflows/${enc(wf.id)}`, { name: wf.name, enabled: !wf.enabled, nodes: wf.nodes, edges: wf.edges }));
  const run = (wf) => act(wf.id, () => post(`/api/workflows/${enc(wf.id)}/run`));
  const remove = (wf) => {
    if (!window.confirm(`Delete "${wf.name}"? This can't be undone.`)) return;
    act(wf.id, async () => { await del(`/api/workflows/${enc(wf.id)}`); if (selected?.id === wf.id) setSelected(null); });
  };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} retry={reload} />;
  return (
    <div className="wf-tab" data-wf-theme={theme} data-reduced-motion={reducedMotion ? "true" : "false"}>
      {canWrite ? <div className="wf-tab-actions"><Button onClick={create} disabled={busy === "new"}><Plus size={15} /> New workflow</Button></div> : null}
      {actionError ? <ErrorNote error={actionError} /> : null}
      <DataTable headers={canWrite ? ["Name", "Status", "Nodes", "Runs", "Last run", ""] : ["Name", "Status", "Nodes", "Runs", "Last run"]}
        empty={canWrite ? "No workflows yet. Press New workflow to build one." : "No workflows yet."}
        rows={workflows.map((wf) => {
          const cells = [
            <button key="n" type="button" className="table-action" onClick={() => openWorkflow(wf)}>{wf.name}</button>,
            <Pill key="s" tone={wf.enabled ? "ok" : "neutral"}>{wf.enabled ? "On" : "Off"}</Pill>,
            (wf.nodes || []).length,
            wf.runs || 0,
            wf.lastRunAt ? timeAgo(wf.lastRunAt) : "Never",
          ];
          if (canWrite) cells.push(
            <span key="a" className="wf-row-actions">
              <label className="wf-toggle"><input type="checkbox" checked={!!wf.enabled} disabled={busy === wf.id} onChange={() => toggle(wf)} aria-label={`Turn ${wf.name} ${wf.enabled ? "off" : "on"}`} /> Enabled</label>
              <button type="button" className="table-action" disabled={busy === wf.id || !wf.enabled} title={wf.enabled ? "Run now" : "Turn the workflow on to run it"} onClick={() => run(wf)}><Play size={13} /> Run now</button>
              <button type="button" className="table-action" disabled={busy === wf.id} onClick={() => remove(wf)} aria-label={`Delete ${wf.name}`}><Trash2 size={13} /></button>
            </span>,
          );
          return { key: wf.id, cells };
        })} />
      {selected ? (
        <WorkflowEditor key={selected.id} theme={theme} onTheme={pickTheme} workflow={selected} project={project} readOnly={!canWrite}
          selectedNode={selectedNode} onSelect={setSelectedNode}
          onSaved={async (wf) => { if (wf) setSelected(wf); await reload(true); }} />
      ) : null}
    </div>
  );
}

// Drop empty optional values so drafts validate and save the same way the server sees them.
const cleanGraph = (g) => ({
  ...g,
  nodes: g.nodes.map((n) => ({ ...n, settings: Object.fromEntries(Object.entries(n.settings || {}).filter(([, v]) => v !== undefined && v !== "" && !Number.isNaN(v))) })),
});
function WorkflowEditor({ theme, onTheme, workflow, project, readOnly, selectedNode, onSelect, onSaved, onExecutionUpdate }) {
  const { data: execData, error: execListError, reload: reloadExecs } = useApi(() => get(`/api/workflows/${enc(workflow.id)}/executions`), [workflow.id]);
  const executions = execData?.executions || [];
  const [execId, setExecId] = useState(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState(null);
  // Finish effect for the canvas (Req 9.6, 9.7): confetti on success, flash + glitch on failure.
  const [finishFx, setFinishFx] = useState(null);
  // Executions whose start sound already played (Run now or queued→running).
  const startPlayed = useRef(new Set());
  const { execution, error: execError } = useExecutionPoll(workflow.id, execId, {
    onUpdate: (prev, next) => {
      onExecutionUpdate?.(prev, next);
      if (!next || next.id !== execId) return;
      const sounds = soundsForTransition(prev?.nodes || null, next,
        { watched: true, firstLoad: !prev, prevStatus: prev?.status, startPlayed: startPlayed.current.has(next.id) });
      for (const x of sounds) {
        if (x.name === "start") startPlayed.current.add(next.id);
        playWf(x.name, x.step != null ? { step: x.step } : undefined);
      }
    },
    onDone: (x) => {
      reloadExecs(true);
      if (x?.status === "succeeded" || x?.status === "failed") {
        const failedIds = Object.entries(x.nodes || {}).filter(([, v]) => v?.status === "failed").map(([k]) => k);
        setFinishFx({ kind: x.status, failedIds, key: `${x.id}:${Date.now()}` });
      }
    },
  });
  const viewing = !!execId;
  const statuses = useMemo(() => (execution && execution.id === execId ? nodeStatuses(execution) : {}), [execution, execId]);
  const runNow = async () => {
    setRunning(true); setRunError(null);
    try {
      const { execution: x } = await post(`/api/workflows/${enc(workflow.id)}/run`);
      await reloadExecs(true);
      if (x?.id) { startPlayed.current.add(x.id); setExecId(x.id); }
      playWf("start");
    } catch (e) { setRunError(e.message); } finally { setRunning(false); }
  };
  const [graph, dispatch] = useReducer(workflowReducer, workflow, initGraph);
  const [name, setName] = useState(workflow.name || "");
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const { data: agentData } = useApi(() => get(`/api/agents?projectId=${enc(project.id)}`), [project.id]);
  const { data: integData } = useApi(() => get(`/api/integrations?projectId=${enc(project.id)}`), [project.id]);
  const agents = (agentData?.agents || []).filter((a) => a.projectId === project.id && a.action !== "autonomous");
  const integrations = (integData?.integrations || []).filter((i) => !i.projectId || i.projectId === project.id);
  const clean = useMemo(() => cleanGraph(graph), [graph]);
  const { errors: liveErrors } = useMemo(() => validateGraph(clean), [clean]);
  const nameError = name.trim() ? null : "Give the workflow a name.";
  const errors = serverErrors || liveErrors;
  const invalidIds = useMemo(() => new Set(errors.filter((e) => e.nodeId).map((e) => e.nodeId)), [errors]);
  const node = graph.nodes.find((n) => n.id === selectedNode) || null;
  const invalid = liveErrors.length > 0 || !!nameError;
  const save = async () => {
    setSaving(true); setSaveError(null); setServerErrors(null);
    try {
      const res = await put(`/api/workflows/${enc(workflow.id)}`, { name: name.trim(), enabled: !!workflow.enabled, nodes: clean.nodes, edges: clean.edges });
      playWf("saved");
      await onSaved(res?.workflow);
    } catch (e) {
      setSaveError(e.message);
      if (Array.isArray(e.data?.errors)) setServerErrors(e.data.errors);
    } finally { setSaving(false); }
  };
  const change = (a) => { setServerErrors(null); dispatch(a); };
  const capable3d = use3DCapability();
  const reducedMotion = useReducedMotion();
  const [view, setView] = useState(readView);
  const pickView = (v) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage off */ } };
  const show3d = view === "3d" && capable3d;
  const slotRef = useRef(null);
  const [colors, setColors] = useState(null);
  const [background, setBackground] = useState(null);
  useEffect(() => {
    if (!show3d) return;
    const root = slotRef.current?.closest(".wf-tab");
    setColors(readColors(root)); setBackground(readBackground(root));
  }, [show3d, theme]);
  const sceneProps = useMemo(() => ({ nodes: graph.nodes, edges: graph.edges, statuses, selectedId: selectedNode, colors: colors || readColors(null), background: background || readBackground(null), onSelect, reducedMotion }),
    [graph.nodes, graph.edges, statuses, selectedNode, colors, background, onSelect, reducedMotion]);
  const canvas = (ro) => (
    <Suspense fallback={<Loading />}>
      <WorkflowCanvas workflow={workflow} graph={graph} dispatch={change} readOnly={ro} statuses={statuses}
        invalidIds={viewing ? undefined : invalidIds} selectedId={selectedNode} onSelect={onSelect} reducedMotion={reducedMotion} finishFx={finishFx} />
    </Suspense>
  );
  const [soundOn, setSoundOn] = useState(isSoundEnabled);
  const toggleSound = () => { const v = !soundOn; setSoundEnabled(v); setSoundOn(v); };
  const noTip = "3D needs WebGL and is off when reduced motion is on";
  return (
    <div className="wf-editor-slot" ref={slotRef} data-workflow-id={workflow.id} data-readonly={readOnly || undefined} data-wf-view={show3d ? "3d" : "2d"}>
      <div className="wf-toolbar wf-view-toolbar" role="group" aria-label="Canvas view">
        <button type="button" className="table-action" aria-pressed={!show3d} onClick={() => pickView("2d")}>2D</button>
        <button type="button" className="table-action" aria-pressed={show3d} disabled={!capable3d}
          title={capable3d ? "Show the workflow in 3D" : noTip} onClick={() => pickView("3d")}>3D</button>
        <span className="wf-theme-picker" role="group" aria-label="Color theme">
          {THEMES.map((t) => (
            <button key={t} type="button" className="table-action wf-theme-swatch" data-swatch={t} aria-pressed={theme === t}
              onClick={() => onTheme?.(t)}><span className="wf-swatch-dot" aria-hidden="true" />{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </span>
        <button type="button" className="table-action wf-sound-toggle" aria-pressed={soundOn} onClick={toggleSound}
          aria-label={soundOn ? "Turn sound off" : "Turn sound on"} title={soundOn ? "Sound on" : "Sound off"}>
          {soundOn ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />} Sound
        </button>
      </div>
      {show3d ? (
        <div className="wf-view3d">
          <View3D kind="workflow" sceneProps={sceneProps} fallback={canvas(true)} />
        </div>
      ) : canvas(readOnly || viewing)}
      <aside className="wf-settings" aria-label="Workflow settings">
        <label>Workflow name
          <input type="text" maxLength={100} value={name} disabled={readOnly} onChange={(e) => setName(e.target.value)} />
        </label>
        {nameError ? <span className="wf-error">{nameError}</span> : null}
        <div className="wf-exec-actions">
          {!readOnly ? <Button small onClick={runNow} disabled={running || !workflow.enabled} title={workflow.enabled ? "Run now" : "Turn the workflow on to run it"}>{running ? "Starting…" : "Run now"}</Button> : null}
          {viewing ? <Button small variant="ghost" onClick={() => setExecId(null)}>Back to editing</Button> : null}
        </div>
        {runError ? <ErrorNote error={runError} /> : null}
        <ExecutionList executions={executions} selectedId={execId} onSelect={setExecId} error={execListError} />
        {viewing ? (
          <>
            {execError ? <ErrorNote error={execError} /> : null}
            <NodeResult node={node} result={execution?.nodes?.[node?.id]} />
          </>
        ) : (
          <>
            <WorkflowSettings node={node} readOnly={readOnly} agents={agents} integrations={integrations}
              errors={node ? errors.filter((e) => e.nodeId === node.id) : []}
              onChange={(settings) => node && change({ type: "updateSettings", id: node.id, settings })} />
            {errors.length ? (
              <div className="wf-error-list" role="alert">
                <strong>Fix before saving</strong>
                <ul>{errors.map((e, i) => (
                  <li key={i} className="wf-error">
                    {e.nodeId ? <button type="button" className="table-action" onClick={() => onSelect(e.nodeId)}>{e.nodeId}</button> : null} {e.message}
                  </li>
                ))}</ul>
              </div>
            ) : null}
            {saveError && !serverErrors ? <ErrorNote error={saveError} /> : null}
            {!readOnly ? <Button onClick={save} disabled={invalid || saving}>{saving ? "Saving…" : "Save"}</Button> : null}
          </>
        )}
      </aside>
    </div>
  );
}
