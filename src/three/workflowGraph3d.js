// 3D view of a user Workflow (project-workflows Req 6): Node cards, flowing tube Edges, status colors.
import {
  Scene, PerspectiveCamera, Group, Mesh, Shape, ExtrudeGeometry, EdgesGeometry, LineSegments,
  LineBasicMaterial, MeshBasicMaterial, PlaneGeometry, CanvasTexture, TubeGeometry,
  CubicBezierCurve3, ShaderMaterial, AdditiveBlending, Raycaster, Vector2, Vector3, Color, DoubleSide,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { prefersReducedMotion as mediaReducedMotion } from "../lib/reducedMotion.js";
import { createStage } from "./stage.js";

export const STATUS_COLORS = { running: "#fbbf24", succeeded: "#34d399", failed: "#f87171", skipped: "#64748b" };
const DEFAULT_COLOR = "#67e8d2";
const SCALE = 1 / 110; // 2D canvas px → world units
const CARD_W = 1.5, CARD_H = 0.62, CARD_D = 0.12;

/** Centers 2D canvas positions around the origin in world units (y flipped). Pure, for tests. */
export function layoutNodes(nodes = []) {
  if (!nodes.length) return new Map();
  const xs = nodes.map((n) => Number(n.x) || 0), ys = nodes.map((n) => Number(n.y) || 0);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return new Map(nodes.map((n, i) => [n.id, [(xs[i] - cx) * SCALE, -(ys[i] - cy) * SCALE, 0]]));
}

/** Card visual state from the Node's type color, Execution status and selection. Pure, for tests. */
export function nodeLook(typeColor, status, selected) {
  const base = STATUS_COLORS[status] || typeColor || DEFAULT_COLOR;
  return {
    edge: base,
    pulse: status === "running",
    opacity: status === "skipped" ? 0.35 : 1,
    scale: selected ? 1.12 : 1,
    outline: selected ? 1 : 0.75,
  };
}

/** Stable key: rebuild geometry only when graph structure or positions change. */
export const graphKey = (nodes = [], edges = [], colors = {}) =>
  JSON.stringify([colors || {}, nodes.map((n) => [n.id, n.type, n.x, n.y, n.settings?.label ?? n.label ?? ""]),
    edges.map((e) => [e.id, e.source, e.target])]);

function roundedRect(w, h, r) {
  const s = new Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function labelTexture(title, sub, color) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 104;
  const g = c.getContext("2d");
  g.fillStyle = color; g.fillRect(14, 18, 6, 68);
  g.fillStyle = "#e6f1ff"; g.font = "600 26px system-ui, sans-serif";
  g.fillText(String(title).slice(0, 16), 32, 48);
  g.fillStyle = "rgba(200,215,240,.7)"; g.font = "18px system-ui, sans-serif";
  g.fillText(String(sub).slice(0, 22), 32, 78);
  const t = new CanvasTexture(c);
  return t;
}

const FLOW_VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }";
// Flowing light (Req 8.11): scrolling bands plus a bright travelling pulse head; uTime frozen under reduced motion.
const FLOW_FRAG = `uniform float uTime; uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;
void main(){ float s = fract(vUv.x * 5.0 - uTime * 0.9); float band = smoothstep(0.0, 0.2, s) * (1.0 - smoothstep(0.3, 0.55, s));
float p = fract(vUv.x - uTime * 0.35); float head = pow(smoothstep(0.82, 1.0, p), 3.0) + smoothstep(0.0, 0.05, p) * (1.0 - smoothstep(0.0, 0.05, p));
float glow = 0.45 + band * 1.6 + head * 2.6;
gl_FragColor = vec4(uColor * glow, min(1.0, (0.3 + band * 0.7 + head) * uOpacity)); }`;
/** Auto-orbit drift tuning (Req 8.10). */
export const ORBIT = { speed: 0.35, maxAzimuth: 0.45, resumeMs: 3000 };
/** True when motion should be off: explicit flag, else prefers-reduced-motion. */
export const prefersReducedMotion = (flag) =>
  typeof flag === "boolean" ? flag : mediaReducedMotion();

export function mountWorkflowGraph(host, opts) {
  let props = opts || {};
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.1, 200);
  const world = new Group();
  scene.add(world);
  // Theme background (Req 9.2); invalid colors leave the stage's default clear color.
  const applyBackground = (bg) => {
    if (!bg) { scene.background = null; return; }
    try { scene.background = new Color(bg); } catch { scene.background = null; }
  };
  applyBackground(props.background);
  const cardGeo = new ExtrudeGeometry(roundedRect(CARD_W, CARD_H, 0.12), { depth: CARD_D, bevelEnabled: false, curveSegments: 6 });
  cardGeo.translate(0, 0, -CARD_D / 2);
  const edgeGeo = new EdgesGeometry(cardGeo, 30);
  const labelGeo = new PlaneGeometry(CARD_W * 0.94, CARD_H * 0.9);
  const shared = [cardGeo, edgeGeo, labelGeo];
  let graph = { key: null, cards: new Map(), tubes: [], disposables: [] };
  let hitTargets = [];
  let fitDist = 6;
  let controls = null, composer = null, bloom = null;
  const reduced = () => prefersReducedMotion(props.reducedMotion);

  function clearGraph() {
    for (const c of graph.cards.values()) world.remove(c.group);
    for (const t of graph.tubes) world.remove(t.mesh);
    graph.disposables.forEach((d) => d.dispose?.());
    graph = { key: null, cards: new Map(), tubes: [], disposables: [] };
    hitTargets = [];
  }

  function build() {
    clearGraph();
    const nodes = props.nodes || [], edges = props.edges || [];
    const track = (x) => { graph.disposables.push(x); return x; };
    const pos = layoutNodes(nodes);
    for (const n of nodes) {
      const color = (props.colors || {})[n.type] || DEFAULT_COLOR;
      const group = new Group();
      group.position.set(...pos.get(n.id));
      const body = new Mesh(cardGeo, track(new MeshBasicMaterial({ color: "#0b1530", transparent: true, opacity: 0.82 })));
      const outline = new LineSegments(edgeGeo, track(new LineBasicMaterial({ color, transparent: true })));
      const label = new Mesh(labelGeo, track(new MeshBasicMaterial({
        map: track(labelTexture(n.settings?.label || n.label || n.type, n.type, color)), transparent: true, side: DoubleSide,
      })));
      label.position.z = CARD_D / 2 + 0.004;
      body.userData.nodeId = n.id;
      label.userData.nodeId = n.id;
      group.add(body, outline, label);
      world.add(group);
      hitTargets.push(body, label);
      graph.cards.set(n.id, { group, body, outline, label, color, scale: 1 });
    }
    for (const e of edges) {
      const a = pos.get(e.source), b = pos.get(e.target);
      if (!a || !b) continue;
      const from = new Vector3(a[0] + CARD_W / 2, a[1], 0), to = new Vector3(b[0] - CARD_W / 2, b[1], 0);
      const dx = Math.max(0.6, Math.abs(to.x - from.x) * 0.5);
      const curve = new CubicBezierCurve3(from, new Vector3(from.x + dx, from.y, 0.25), new Vector3(to.x - dx, to.y, 0.25), to);
      const src = nodes.find((n) => n.id === e.source);
      const mat = track(new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uColor: { value: new Color((props.colors || {})[src?.type] || DEFAULT_COLOR) }, uOpacity: { value: 1 } },
        vertexShader: FLOW_VERT, fragmentShader: FLOW_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending,
      }));
      const mesh = new Mesh(track(new TubeGeometry(curve, 48, 0.03, 8, false)), mat);
      world.add(mesh);
      graph.tubes.push({ mesh, mat, source: e.source, target: e.target });
    }
    // Fit camera to graph bounds.
    let r = 1;
    for (const p of pos.values()) r = Math.max(r, Math.abs(p[0]) + CARD_W / 2, Math.abs(p[1]) * camera.aspect + CARD_H);
    fitDist = r / Math.tan((camera.fov * Math.PI) / 360) / Math.max(camera.aspect, 0.5) + 1.5;
    camera.position.set(0, -fitDist * 0.25, fitDist);
    camera.lookAt(0, 0, 0);
    if (controls) { controls.target.set(0, 0, 0); controls.maxDistance = fitDist * 3; controls.update(); }
    graph.key = graphKey(nodes, edges, props.colors);
  }

  const tmp = new Color();
  function paint(t, dt) {
    const statuses = props.statuses || {};
    for (const [id, c] of graph.cards) {
      const look = nodeLook(c.color, statuses[id], id === props.selectedId);
      c.scale += (look.scale - c.scale) * Math.min(1, dt * 10);
      c.group.scale.setScalar(c.scale);
      const pulse = look.pulse ? 0.55 + 0.45 * Math.sin(t * 6) : 1;
      c.outline.material.color.copy(tmp.set(look.edge)).multiplyScalar(pulse);
      c.outline.material.opacity = look.outline * look.opacity;
      c.body.material.opacity = 0.82 * look.opacity;
      c.label.material.opacity = look.opacity;
    }
    for (const tube of graph.tubes) {
      tube.mat.uniforms.uTime.value = reduced() ? 0 : t;
      const dim = statuses[tube.source] === "skipped" || statuses[tube.target] === "skipped";
      tube.mat.uniforms.uOpacity.value = dim ? 0.25 : 1;
    }
  }

  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const stage = createStage(host, {
    onFailure: props.onFailure,
    onFirstFrame: props.onFirstFrame,
    onResize: (w, h) => {
      camera.aspect = w / h; camera.updateProjectionMatrix();
      if (composer) { composer.setPixelRatio(stage.renderer.getPixelRatio()); composer.setSize(w, h); }
      build();
    },
    onFrame: (t, dt) => {
      if (graph.key !== graphKey(props.nodes, props.edges, props.colors)) build();
      paint(t, dt);
      if (controls) {
        const drift = !reduced() && !dragging && performance.now() >= resumeAt;
        if (drift) { // sway between ±maxAzimuth instead of spinning to the card backs
          const az = controls.getAzimuthalAngle();
          if (az > ORBIT.maxAzimuth) swayDir = 1; else if (az < -ORBIT.maxAzimuth) swayDir = -1;
        }
        controls.autoRotate = drift;
        controls.autoRotateSpeed = ORBIT.speed * swayDir;
        controls.update(dt);
      }
      if (composer) {
        try { composer.render(dt); } catch { composer.dispose?.(); composer = null; stage.render(scene, camera); }
      } else stage.render(scene, camera);
    },
  });
  if (!stage) { clearGraph(); shared.forEach((d) => d.dispose()); return { update() {}, highlight() {}, dispose() {} }; }
  const canvas = stage.canvas;
  let dragging = false, resumeAt = 0, swayDir = 1;
  try {
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
    controls.minPolarAngle = Math.PI * 0.2; controls.maxPolarAngle = Math.PI * 0.8;
    controls.addEventListener("start", () => { dragging = true; });
    controls.addEventListener("end", () => { dragging = false; resumeAt = performance.now() + ORBIT.resumeMs; });
  } catch { controls = null; }
  try { // Bloom (Req 8.10): moderate strength / high threshold keeps labels readable; falls back to plain render.
    const { width, height } = stage.size();
    composer = new EffectComposer(stage.renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new Vector2(width, height), 0.7, 0.45, 0.55);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  } catch { composer?.dispose?.(); composer = null; bloom = null; }
  build();
  let down = null, disposed = false;
  const pick = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    raycaster.setFromCamera(ndc, camera);
    return raycaster.intersectObjects(hitTargets, false)[0]?.object.userData.nodeId ?? null;
  };
  const onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = stage.guard((e) => {
    const d = down; down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 5) return;
    const id = pick(e);
    if (id) props.onSelect?.(id);
  });
  const onMove = stage.guard((e) => { host.style.cursor = pick(e) ? "pointer" : "default"; });
  canvas.addEventListener("pointerdown", onDown, { passive: true });
  canvas.addEventListener("pointerup", onUp, { passive: true });
  canvas.addEventListener("pointermove", onMove, { passive: true });
  return {
    update(next) {
      if (disposed) return;
      const prevBg = props.background;
      props = { ...props, ...next };
      if (props.background !== prevBg) applyBackground(props.background);
      // Structure/color changes rebuild; statuses and selection are patched every frame in paint().
      if (graph.key !== graphKey(props.nodes, props.edges, props.colors)) stage.guard(build)();
    },
    highlight() {},
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointermove", onMove);
      clearGraph();
      shared.forEach((d) => d.dispose());
      controls?.dispose();
      bloom?.dispose();
      composer?.dispose();
      stage.dispose();
    },
  };
}
