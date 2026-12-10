// 2D workflow editor: palette, drag to add, drag to connect, pan/zoom, move, delete.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Bell, Bot, FileText, GitBranch, ListPlus, RefreshCw, Trash2, Zap } from "lucide-react";
import { NODE_TYPES } from "../../../api/_workflowGraph.js";
import { initGraph, workflowReducer } from "./workflowReducer.js";
import { MINI_H, MINI_W, centerViewAt, minimapLayout, toMini } from "./minimap.js";
import { activeEdges, edgeCurve, edgeD, isExecutionActive, pointOnCurve } from "./edgePath.js";
import { createParticleLayer, getActiveLayer, setActiveLayer } from "./particleLayer.js";

const ICONS = { trigger: Zap, condition: GitBranch, run_agent: Bot, create_task: ListPlus, update_task: RefreshCw, create_report: FileText, notify: Bell };
const NODE_W = 200;
const NODE_H = 58;
const DRAG_MIME = "application/x-wf-node";
const GRID_GAP = 24;
const PARALLAX = 0.6;
import { prefersReducedMotion } from "../../lib/reducedMotion.js";
import { playWf } from "../../lib/workflowSound.js";

// Dot grid on one <canvas>; redrawn only when the view or size changes.
function DotGrid({ view, reducedMotion = false }) {
  const ref = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Redraw the dots when the builder theme changes (Req 9.2).
  const [themeTick, setThemeTick] = useState(0);
  useEffect(() => {
    const root = ref.current?.closest?.("[data-wf-theme]");
    if (!root || typeof MutationObserver === "undefined") return undefined;
    const mo = new MutationObserver(() => setThemeTick((n) => n + 1));
    mo.observe(root, { attributes: true, attributeFilter: ["data-wf-theme"] });
    return () => mo.disconnect();
  }, []);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext?.("2d");
    if (!ctx || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(size.w * dpr);
    c.height = Math.round(size.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const still = reducedMotion;
    const k = still ? 1 : view.k;
    const gap = GRID_GAP * k;
    const ox = still ? 0 : (((view.x * PARALLAX) % gap) + gap) % gap;
    const oy = still ? 0 : (((view.y * PARALLAX) % gap) + gap) % gap;
    const r = Math.max(0.6, 1.1 * k);
    ctx.fillStyle = getComputedStyle(c).getPropertyValue("--wf-grid-dot").trim() || "rgba(148, 163, 184, 0.28)";
    ctx.beginPath();
    for (let x = ox; x < size.w; x += gap) {
      for (let y = oy; y < size.h; y += gap) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
    }
    ctx.fill();
  }, [view.x, view.y, view.k, size.w, size.h, themeTick, reducedMotion]);
  return <canvas ref={ref} className="wf-grid" aria-hidden="true" />;
}

const clampZoom = (k) => Math.min(2, Math.max(0.4, k));

// Vertical offset of an output handle inside a node card.
const handleY = (type, handle) => {
  const outs = NODE_TYPES[type]?.outputs || ["out"];
  if (outs.length === 1) return NODE_H / 2;
  return ((outs.indexOf(handle) + 1) * NODE_H) / (outs.length + 1);
};

const bezier = edgeD;

// Particle overlay: one <canvas> in world coords (inside the pan/zoom layer, above edges,
// below nodes). rAF runs only while an execution is running or bursts are alive.
const PAD = 60;
function ParticleCanvas({ nodes, edges, statuses, outputs, k, reducedMotion = false }) {
  const ref = useRef(null);
  const live = useRef({});
  useEffect(() => { live.current = { nodes, edges, statuses, outputs, k }; });
  const wake = useRef(() => {});
  useEffect(() => {
    if (reducedMotion) return undefined;
    const layer = createParticleLayer();
    setActiveLayer(layer);
    let raf = 0, last = 0, t0 = 0;
    const colorCache = {};
    const colorOf = (type) => {
      if (!colorCache[type]) colorCache[type] = (ref.current && getComputedStyle(ref.current).getPropertyValue(`--wf-c-${type}`).trim()) || "#67e8d2";
      return colorCache[type];
    };
    const frame = (now) => {
      raf = 0;
      const c = ref.current;
      const ctx = c?.getContext?.("2d");
      const { nodes: ns, edges: es, statuses: st, outputs: out, k: zoom } = live.current;
      const running = isExecutionActive(st);
      if (!ctx) return;
      const dtMs = last ? Math.min(64, now - last) : 16;
      last = now;
      if (!t0) t0 = now;
      layer.step(dtMs);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of ns) { minX = Math.min(minX, n.x); minY = Math.min(minY, n.y); maxX = Math.max(maxX, n.x + NODE_W); maxY = Math.max(maxY, n.y + NODE_H); }
      for (const p of layer.bursts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
      if (!Number.isFinite(minX)) { minX = minY = 0; maxX = maxY = 1; }
      minX -= PAD; minY -= PAD; maxX += PAD; maxY += PAD;
      const w = maxX - minX, h = maxY - minY;
      const s = (window.devicePixelRatio || 1) * zoom;
      const bw = Math.min(4096, Math.ceil(w * s)), bh = Math.min(4096, Math.ceil(h * s));
      if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
      c.style.left = `${minX}px`; c.style.top = `${minY}px`; c.style.width = `${w}px`; c.style.height = `${h}px`;
      ctx.setTransform(bw / w, 0, 0, bh / h, -minX * (bw / w), -minY * (bh / h));
      ctx.clearRect(minX, minY, w, h);
      ctx.globalCompositeOperation = "lighter";
      if (running) {
        const byId = new Map(ns.map((n) => [n.id, n]));
        for (const e of activeEdges(es, st, out)) {
          const a = byId.get(e.source), b = byId.get(e.target);
          if (!a || !b) continue;
          const curve = edgeCurve(a.x + NODE_W, a.y + handleY(a.type, e.sourceHandle), b.x, b.y + NODE_H / 2);
          ctx.fillStyle = colorOf(a.type);
          for (let i = 0; i < 6; i++) {
            const t = (((now - t0) / 1400) + i / 6) % 1;
            const p = pointOnCurve(curve, t);
            ctx.globalAlpha = 0.35 + 0.65 * Math.sin(Math.PI * t);
            ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
      for (const p of layer.bursts) {
        ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (running || layer.bursts.length) raf = requestAnimationFrame(frame);
      else { last = 0; ctx.clearRect(minX, minY, w, h); }
    };
    wake.current = () => { if (!raf) raf = requestAnimationFrame(frame); };
    layer.onActivity = () => wake.current();
    wake.current();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      wake.current = () => {};
      layer.onActivity = null;
      if (getActiveLayer() === layer) setActiveLayer(null);
    };
  }, [reducedMotion]);
  // Restart the loop when an execution becomes active.
  const active = isExecutionActive(statuses);
  useEffect(() => { if (active) wake.current(); }, [active]);
  return <canvas ref={ref} className="wf-particles" aria-hidden="true" />;
}

function summary(node) {
  const s = node.settings || {};
  switch (node.type) {
    case "trigger": return { manual: "Run by hand", task_created: "When a task is created", task_done: "When a task is done" }[s.event] || "Choose an event";
    case "condition": return s.field ? `${s.field} ${String(s.op || "equals").replace("_", " ")} ${s.value ?? ""}` : "Set a condition";
    case "run_agent": return s.agentId ? `Agent ${s.agentId}` : "Choose an agent";
    case "create_task": return s.title || "Set a title";
    case "update_task": return [s.status, s.priority].filter(Boolean).join(", ") || "Choose changes";
    case "create_report": return s.title || "Set a title";
    case "notify": return s.message || "Write a message";
    default: return "";
  }
}

// Minimap: node dots, faint edges, visible-area rect; click/drag recenters the view.
function Minimap({ nodes, edges, view, setView, rootRef }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [rootRef]);
  const L = minimapLayout(nodes, view, size, NODE_W, NODE_H);
  if (!L) return null;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const onDown = (e) => {
    if (e.button !== 0 || !size.w) return;
    e.stopPropagation();
    const svg = e.currentTarget;
    const lay = L;
    const go = (ev) => {
      const r = svg.getBoundingClientRect();
      const mx = ((ev.clientX - r.left) / r.width) * MINI_W, my = ((ev.clientY - r.top) / r.height) * MINI_H;
      setView((v) => centerViewAt(lay, mx, my, v, size));
    };
    go(e);
    const onUp = () => { window.removeEventListener("pointermove", go); window.removeEventListener("pointerup", onUp); };
    window.addEventListener("pointermove", go);
    window.addEventListener("pointerup", onUp);
  };
  const v0 = L.vis && toMini(L, L.vis.x, L.vis.y);
  return (
    <svg className="wf-minimap" viewBox={`0 0 ${MINI_W} ${MINI_H}`} onPointerDown={onDown} role="img" aria-label="Workflow minimap">
      {edges.map((e) => {
        const s = byId.get(e.source), t = byId.get(e.target);
        if (!s || !t) return null;
        const a = toMini(L, s.x + NODE_W, s.y + NODE_H / 2), b = toMini(L, t.x, t.y + NODE_H / 2);
        return <line key={e.id} className="wf-minimap-edge" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
      })}
      {nodes.map((n) => {
        const c = toMini(L, n.x + NODE_W / 2, n.y + NODE_H / 2);
        return <circle key={n.id} cx={c.x} cy={c.y} r={3} fill={`var(--wf-c-${n.type})`} />;
      })}
      {v0 ? <rect className="wf-minimap-view" x={v0.x} y={v0.y} width={L.vis.w * L.s} height={L.vis.h * L.s} /> : null}
    </svg>
  );
}
// Card tilt + sheen from the pointer (Req 9.4): CSS custom properties only, capped at 8°.
const TILT_MAX = 8;
function tiltFor(px, py) {
  const c = (v) => Math.min(1, Math.max(0, v));
  const x = c(px), y = c(py);
  return { rx: (0.5 - y) * 2 * TILT_MAX, ry: (x - 0.5) * 2 * TILT_MAX, sheen: x * 100 };
}
const clearTilt = (el) => {
  if (!el) return;
  el.classList.remove("is-tilt");
  for (const p of ["--wf-tilt-x", "--wf-tilt-y", "--wf-sheen-x"]) el.style.removeProperty(p);
};
const cssColor = (el, name, fallback) => (el && getComputedStyle(el).getPropertyValue(name).trim()) || fallback;
const CONFETTI_TYPES = ["trigger", "condition", "run_agent", "create_task", "update_task", "create_report", "notify"];

export default function WorkflowCanvas({ workflow, readOnly = false, selectedId = null, onSelect, onChange, statuses = {}, outputs, invalidIds, graph: outerGraph, dispatch: outerDispatch, reducedMotion: reducedProp, finishFx = null }) {
  const reducedMotion = typeof reducedProp === "boolean" ? reducedProp : prefersReducedMotion();
  // Controlled when the parent passes graph + dispatch; otherwise owns its reducer.
  const [ownGraph, ownDispatch] = useReducer(workflowReducer, workflow, initGraph);
  const graph = outerGraph || ownGraph;
  const dispatch = outerDispatch || ownDispatch;
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [link, setLink] = useState(null); // { source, handle, x, y } in world coords while connecting
  const rootRef = useRef(null);
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);
  const first = useRef(true);
  // Transient finish effects: compare previous statuses to detect transitions (Req 8.6).
  const prevStatuses = useRef(statuses);
  const [fx, setFx] = useState({});
  useEffect(() => {
    const prev = prevStatuses.current || {};
    prevStatuses.current = statuses;
    if (reducedMotion) return undefined;
    const next = {};
    for (const [id, st] of Object.entries(statuses || {})) {
      if (st === prev[id]) continue;
      if (st === "succeeded") next[id] = "is-burst";
      else if (st === "failed") next[id] = "is-shake";
    }
    const ids = Object.keys(next);
    if (!ids.length) return undefined;
    setTimeout(() => setFx((f) => ({ ...f, ...next })), 0);
    setTimeout(() => setFx((f) => { const g = { ...f }; for (const id of ids) if (g[id] === next[id]) delete g[id]; return g; }), 420);
    return undefined;
  }, [statuses, reducedMotion]);

  // Execution finish effects (Req 9.6, 9.7).
  const [flash, setFlash] = useState(false);
  const [glitch, setGlitch] = useState(() => new Set());
  useEffect(() => {
    if (!finishFx) return undefined;
    const timers = [];
    if (finishFx.kind === "succeeded" && !reducedMotion) {
      const layer = getActiveLayer();
      const r = rootRef.current?.getBoundingClientRect();
      if (layer && r) {
        const v = viewRef.current;
        const w = r.width / v.k;
        const x0 = -v.x / v.k, y0 = -v.y / v.k;
        const spots = 8;
        for (let i = 0; i < spots; i++) {
          const color = cssColor(rootRef.current, `--wf-c-${CONFETTI_TYPES[i % CONFETTI_TYPES.length]}`, "#67e8d2");
          layer.addBurst(x0 + (w * (i + 0.5)) / spots, y0 + r.height / v.k * 0.25, color, 10, { speed: 260, gravity: 520, life: 1500 });
        }
      }
    } else if (finishFx.kind === "failed") {
      timers.push(setTimeout(() => setFlash(true), 0));
      timers.push(setTimeout(() => setFlash(false), 400));
      if (!reducedMotion && finishFx.failedIds?.length) {
        const ids = finishFx.failedIds;
        timers.push(setTimeout(() => setGlitch(new Set(ids)), 0));
        timers.push(setTimeout(() => setGlitch(new Set()), 600));
      }
    }
    return () => { for (const t of timers) clearTimeout(t); };
  }, [finishFx?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Delete dissolve (Req 9.8).
  const [dissolving, setDissolving] = useState(() => new Set());
  const dissolveTimers = useRef([]);
  useEffect(() => () => { for (const t of dissolveTimers.current) clearTimeout(t); }, []);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    onChange?.(graph);
  }, [graph]); // eslint-disable-line react-hooks/exhaustive-deps

  const toWorld = useCallback((clientX, clientY) => {
    const r = rootRef.current.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k };
  }, []);

  // Pointer drag helper: calls move(ev) until release, then up(ev).
  const track = (move, up) => {
    const onMove = (ev) => move(ev);
    const onUp = (ev) => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); up?.(ev); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startPan = (e) => {
    if (e.button !== 0 || e.target.closest(".wf-node, .wf-canvas-tools, .wf-minimap")) return;
    onSelect?.(null);
    const start = { cx: e.clientX, cy: e.clientY, ...viewRef.current };
    track((ev) => setView((v) => ({ ...v, x: start.x + ev.clientX - start.cx, y: start.y + ev.clientY - start.cy })));
  };

  const startNodeDrag = (e, node) => {
    if (e.button !== 0 || e.target.closest(".wf-handle")) return;
    e.stopPropagation();
    onSelect?.(node.id);
    clearTilt(e.currentTarget);
    if (readOnly) return;
    const p0 = toWorld(e.clientX, e.clientY);
    const off = { x: p0.x - node.x, y: p0.y - node.y };
    track((ev) => { const p = toWorld(ev.clientX, ev.clientY); dispatch({ type: "moveNode", id: node.id, x: p.x - off.x, y: p.y - off.y }); });
  };

  const startLink = (e, node, handle) => {
    if (readOnly || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    setLink({ source: node.id, handle, ...p });
    track(
      (ev) => setLink((l) => (l ? { ...l, ...toWorld(ev.clientX, ev.clientY) } : l)),
      (ev) => {
        const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.(".wf-node");
        const target = el?.getAttribute("data-id");
        if (target) {
          const action = { type: "connect", source: node.id, sourceHandle: handle, target };
          // Only sound when the reducer accepts the edge (Req 10.2).
          const accepted = workflowReducer(graph, action).edges.length > graph.edges.length;
          dispatch(action);
          if (accepted) playWf("connect");
        }
        setLink(null);
      },
    );
  };

  // Wheel zoom around the pointer (non-passive so the page does not scroll).
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      setView((v) => {
        const k = clampZoom(v.k * Math.exp(-e.deltaY * 0.0015));
        return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const removeSelected = useCallback(() => {
    if (readOnly || !selectedId) return;
    const node = graph.nodes.find((n) => n.id === selectedId);
    if (!node || node.type === "trigger" || dissolving.has(node.id)) return;
    onSelect?.(null);
    const layer = reducedMotion ? null : getActiveLayer();
    playWf("remove");
    if (!layer) { dispatch({ type: "removeNode", id: node.id }); return; }
    const el = rootRef.current?.querySelector(`.wf-node[data-id="${CSS.escape(node.id)}"]`);
    const color = cssColor(el, "--wf-node-color", "#67e8d2");
    for (let i = 0; i < 30; i++) layer.addBurst(node.x + Math.random() * NODE_W, node.y + Math.random() * NODE_H, color, 1, { speed: 90, life: 700 });
    setDissolving((s) => new Set(s).add(node.id));
    dissolveTimers.current.push(setTimeout(() => {
      dispatch({ type: "removeNode", id: node.id });
      setDissolving((s) => { const t = new Set(s); t.delete(node.id); return t; });
    }, 250));
  }, [readOnly, selectedId, graph.nodes, onSelect, reducedMotion, dissolving]); // eslint-disable-line react-hooks/exhaustive-deps

  const onNodeMove = (e) => {
    const el = e.currentTarget;
    if (reducedMotion || e.buttons) { clearTilt(el); return; }
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const t = tiltFor((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    el.classList.add("is-tilt");
    el.style.setProperty("--wf-tilt-x", `${t.rx.toFixed(2)}deg`);
    el.style.setProperty("--wf-tilt-y", `${t.ry.toFixed(2)}deg`);
    el.style.setProperty("--wf-sheen-x", `${t.sheen.toFixed(1)}%`);
  };
  const running = isExecutionActive(statuses);

  const onKeyDown = (e) => {
    if ((e.key === "Delete" || e.key === "Backspace") && !e.target.closest("input, textarea, select")) {
      e.preventDefault();
      removeSelected();
    }
  };

  const onDrop = (e) => {
    const type = e.dataTransfer.getData(DRAG_MIME);
    if (readOnly || !type) return;
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    dispatch({ type: "addNode", nodeType: type, x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 });
    playWf("place");
  };

  const addAtCenter = (type) => {
    const r = rootRef.current.getBoundingClientRect();
    const p = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    dispatch({ type: "addNode", nodeType: type, x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 });
    playWf("place");
  };

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const hasTrigger = graph.nodes.some((n) => n.type === "trigger");
  const selected = byId.get(selectedId);

  return (
    <div className={`wf-canvas-wrap${readOnly ? " is-readonly" : ""}`}>
      {!readOnly ? (
        <div className="wf-palette" aria-label="Node palette">
          {Object.entries(NODE_TYPES).filter(([t]) => t !== "trigger" || !hasTrigger).map(([type, def]) => {
            const Icon = ICONS[type];
            return (
              <button key={type} type="button" className="wf-palette-item" data-type={type} draggable
                onDragStart={(e) => { e.dataTransfer.setData(DRAG_MIME, type); e.dataTransfer.effectAllowed = "copy"; }}
                onClick={() => addAtCenter(type)} title="Drag onto the canvas, or click to add">
                <Icon size={15} /> {def.label}
              </button>
            );
          })}
        </div>
      ) : null}
      <div ref={rootRef} className={`wf-canvas${flash ? " is-fail-flash" : ""}`} tabIndex={0} role="application" aria-label="Workflow canvas"
        onPointerDown={startPan} onKeyDown={onKeyDown}
        onDragOver={(e) => { if (!readOnly && e.dataTransfer.types.includes(DRAG_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
        onDrop={onDrop}>
        <div className="wf-aurora" aria-hidden="true" />
        <DotGrid view={view} reducedMotion={reducedMotion} />
        {running ? <div className="wf-scan" aria-hidden="true" /> : null}
        <div className="wf-canvas-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <svg className="wf-edges" width="1" height="1" aria-hidden="true">
            {graph.edges.map((e) => {
              const s = byId.get(e.source);
              const t = byId.get(e.target);
              if (!s || !t) return null;
              const x1 = s.x + NODE_W, y1 = s.y + handleY(s.type, e.sourceHandle), x2 = t.x, y2 = t.y + NODE_H / 2;
              const d = bezier(x1, y1, x2, y2);
              const gid = `wf-eg-${String(e.id).replace(/[^\w-]/g, "_")}`;
              const stroke = `url(#${gid})`;
              return (
                <g key={e.id} className="wf-edge" data-handle={e.sourceHandle}>
                  <defs>
                    <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2 === x1 && y2 === y1 ? x2 + 1 : x2} y2={y2}>
                      <stop offset="0" style={{ stopColor: `var(--wf-c-${s.type})` }} />
                      <stop offset="1" style={{ stopColor: `var(--wf-c-${t.type})` }} />
                    </linearGradient>
                  </defs>
                  <path className="wf-edge-glow" d={d} style={{ stroke }} />
                  <path className="wf-edge-line" d={d} style={{ stroke }}
                    onDoubleClick={() => !readOnly && dispatch({ type: "removeEdge", id: e.id })} />
                </g>
              );
            })}
            {link ? (() => {
              const s = byId.get(link.source);
              return s ? <path className="wf-edge-preview" style={{ "--wf-preview-color": `var(--wf-c-${s.type})` }} d={bezier(s.x + NODE_W, s.y + handleY(s.type, link.handle), link.x, link.y)} /> : null;
            })() : null}
          </svg>
          <ParticleCanvas nodes={graph.nodes} edges={graph.edges} statuses={statuses} outputs={outputs} k={view.k} reducedMotion={reducedMotion} />
          {graph.nodes.map((n) => {
            const Icon = ICONS[n.type] || Zap;
            const outs = NODE_TYPES[n.type]?.outputs || ["out"];
            const status = statuses[n.id];
            const cls = ["wf-node", n.id === selectedId && "is-selected", status && `is-${status}`, !reducedMotion && fx[n.id], glitch.has(n.id) && "is-glitch", dissolving.has(n.id) && "is-dissolving", invalidIds?.has(n.id) && "is-invalid"].filter(Boolean).join(" ");
            return (
              <div key={n.id} className={cls} data-type={n.type} data-id={n.id} tabIndex={0}
                style={{ left: n.x, top: n.y, height: NODE_H }} aria-label={`${NODE_TYPES[n.type]?.label || n.type} node`}
                onPointerDown={(e) => startNodeDrag(e, n)} onPointerMove={onNodeMove} onPointerLeave={(e) => clearTilt(e.currentTarget)} onFocus={() => onSelect?.(n.id)}>
                {n.type !== "trigger" ? <span className={`wf-handle is-input${link && link.source !== n.id ? " is-compatible" : ""}`} /> : null}
                <span className="wf-node-icon"><Icon size={16} /></span>
                <span className="wf-node-title">{NODE_TYPES[n.type]?.label || n.type}</span>
                <span className="wf-node-summary">{summary(n)}</span>
                {outs.map((h) => (
                  <span key={h} className="wf-handle is-output" data-handle={h} title={h === "out" ? "Drag to connect" : `If ${h}`}
                    style={outs.length > 1 ? { top: handleY(n.type, h) } : undefined}
                    onPointerDown={(e) => startLink(e, n, h)}>
                    {outs.length > 1 ? <span className="wf-handle-label">{h}</span> : null}
                  </span>
                ))}
              </div>
            );
          })}
        </div>
        <div className="wf-canvas-tools">
          <button type="button" onClick={() => setView((v) => ({ ...v, k: clampZoom(v.k * 1.2) }))} aria-label="Zoom in">+</button>
          <button type="button" onClick={() => setView((v) => ({ ...v, k: clampZoom(v.k / 1.2) }))} aria-label="Zoom out">−</button>
          <button type="button" onClick={() => setView({ x: 0, y: 0, k: 1 })} aria-label="Reset view">1:1</button>
          {!readOnly ? (
            <button type="button" onClick={removeSelected} disabled={!selected || selected.type === "trigger"} aria-label="Delete selected node" title="Delete selected node">
              <Trash2 size={14} />
            </button>
          ) : null}
        </div>
        <Minimap nodes={graph.nodes} edges={graph.edges} view={view} setView={setView} rootRef={rootRef} />
      </div>
    </div>
  );
}
