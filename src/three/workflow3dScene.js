// 3D Connected Feature Workflow: Projects <-> Project Planner <-> Reports <-> Copilot <-> Email
import {
  Scene, PerspectiveCamera, Group, Mesh, OctahedronGeometry, IcosahedronGeometry, DodecahedronGeometry,
  TorusGeometry, SphereGeometry, MeshBasicMaterial, Sprite, SpriteMaterial, CanvasTexture,
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, Line, LineBasicMaterial,
  Raycaster, Vector2, Vector3, Color,
} from "three";
import { createStage, glowCanvas, cssColor, isFinePointer } from "./stage";

const WF_NODES = [
  { id: "projects", label: "Projects & Tasks", sub: "Workspace hub", pos: [-2.5, 0.45, 0.35], color: "#67e8d2", shape: "ico" },
  { id: "workflows", label: "Workflows", sub: "Automations", pos: [-1.6, 1.25, -0.6], color: "#34d399", shape: "dodeca" },
  { id: "planner", label: "Project Planner", sub: "Autonomous AI", pos: [-1.25, -0.35, 1.05], color: "#ff9900", shape: "octa" },
  { id: "reports", label: "Project Report", sub: "Markdown & PDF", pos: [0, 0.55, -0.45], color: "#7c9cff", shape: "dodeca" },
  { id: "copilot", label: "AI Copilot", sub: "Bedrock chat", pos: [1.25, -0.3, 0.95], color: "#a78bfa", shape: "octa" },
  { id: "email", label: "Draft & Send Email", sub: "Gmail delivery", pos: [2.5, 0.45, -0.15], color: "#f47ab6", shape: "ico" },
];

// Every feature attached to every related feature
const WF_LINKS = [
  ["projects", "planner", "#67e8d2"],
  ["projects", "workflows", "#34d399"],
  ["workflows", "reports", "#34d399"],
  ["planner", "reports", "#ff9900"],
  ["reports", "copilot", "#7c9cff"],
  ["copilot", "email", "#a78bfa"],
  ["projects", "reports", "#67e8d2"],
  ["planner", "email", "#f47ab6"],
  ["reports", "email", "#f47ab6"],
  ["projects", "copilot", "#7c9cff"],
];

export function mountWorkflow3D(host, opts) {
  let props = opts || {};
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 1.4, 7.6);
  camera.lookAt(0, 0, 0);

  const glowTex = new CanvasTexture(glowCanvas(96));
  const disposables = [glowTex];
  const track = (x) => { disposables.push(x); return x; };

  const world = new Group();
  scene.add(world);

  // Perspective floor grid
  const gridColor = new Color(cssColor("--primary", "#67e8d2"));
  const gridMat = track(new LineBasicMaterial({ color: gridColor, transparent: true, opacity: 0.1 }));
  for (let i = -5; i <= 5; i++) {
    const g1 = track(new BufferGeometry());
    g1.setAttribute("position", new Float32BufferAttribute([i * 0.7, -1.45, -2.5, i * 0.7, -1.45, 2.5], 3));
    const g2 = track(new BufferGeometry());
    g2.setAttribute("position", new Float32BufferAttribute([-3.5, -1.45, i * 0.5, 3.5, -1.45, i * 0.5], 3));
    world.add(new Line(g1, gridMat), new Line(g2, gridMat));
  }

  const geos = {
    ico: track(new IcosahedronGeometry(0.32, 0)),
    icoWire: track(new IcosahedronGeometry(0.45, 0)),
    octa: track(new OctahedronGeometry(0.34, 0)),
    octaWire: track(new OctahedronGeometry(0.47, 0)),
    dodeca: track(new DodecahedronGeometry(0.32, 0)),
    dodecaWire: track(new DodecahedronGeometry(0.45, 0)),
    ring: track(new TorusGeometry(0.56, 0.012, 8, 56)),
    packet: track(new SphereGeometry(0.055, 10, 8)),
  };

  const nodeMap = new Map();
  const entries = [];
  const hitTargets = [];

  for (let i = 0; i < WF_NODES.length; i++) {
    const n = WF_NODES[i];
    const col = new Color(n.color);
    const g = new Group();
    g.position.set(n.pos[0], n.pos[1], n.pos[2]);

    const coreGeo = n.shape === "octa" ? geos.octa : n.shape === "dodeca" ? geos.dodeca : geos.ico;
    const wireGeo = n.shape === "octa" ? geos.octaWire : n.shape === "dodeca" ? geos.dodecaWire : geos.icoWire;

    const core = new Mesh(coreGeo, track(new MeshBasicMaterial({ color: col, transparent: true, opacity: 0.88 })));
    const wire = new Mesh(wireGeo, track(new MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.55 })));
    const ring = new Mesh(geos.ring, track(new MeshBasicMaterial({ color: col, transparent: true, opacity: 0.38 })));
    ring.rotation.x = Math.PI / 2.4;
    const glow = new Sprite(track(new SpriteMaterial({
      map: glowTex, color: col, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85,
    })));
    glow.scale.setScalar(1.7);

    core.userData.nodeId = n.id;
    wire.userData.nodeId = n.id;
    g.add(glow, core, wire, ring);
    world.add(g);
    nodeMap.set(n.id, n);
    hitTargets.push(core, wire);
    entries.push({ node: n, group: g, core, wire, ring, glow, baseY: n.pos[1], scale: 1, phase: i * 1.15 });
  }

  // Interconnected conduits + flowing data packets
  const packets = [];
  for (let i = 0; i < WF_LINKS.length; i++) {
    const [fromId, toId, hex] = WF_LINKS[i];
    const a = nodeMap.get(fromId);
    const b = nodeMap.get(toId);
    if (!a || !b) continue;
    const col = new Color(hex);
    const lGeo = track(new BufferGeometry());
    lGeo.setAttribute("position", new Float32BufferAttribute([...a.pos, ...b.pos], 3));
    const lMat = track(new LineBasicMaterial({ color: col, transparent: true, opacity: i < 4 ? 0.45 : 0.2 }));
    world.add(new Line(lGeo, lMat));

    const pMesh = new Mesh(geos.packet, track(new MeshBasicMaterial({ color: col })));
    const pGlow = new Sprite(track(new SpriteMaterial({
      map: glowTex, color: col, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9,
    })));
    pGlow.scale.setScalar(0.36);
    pMesh.add(pGlow);
    world.add(pMesh);
    packets.push({
      mesh: pMesh,
      from: new Vector3(...a.pos),
      to: new Vector3(...b.pos),
      progress: (i * 0.19) % 1,
      speed: 0.34 + (i % 3) * 0.08,
    });
  }

  const fine = isFinePointer();
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const tmpV = new Vector3();
  let over = false, hoverId = null, pointerDirty = false;
  let yaw = 0, pitch = 0.08, targetPitch = 0.08, dragging = null;
  const label = () => props.labelRef?.current;

  function showLabel(id) {
    const el = label();
    if (!el) return;
    if (!id) { el.classList.remove("visible"); return; }
    const entry = entries.find((e) => e.node.id === id);
    if (!entry) return;
    entry.group.getWorldPosition(tmpV).project(camera);
    const { width, height } = stage.size();
    const x = (tmpV.x * 0.5 + 0.5) * width;
    const y = (-tmpV.y * 0.5 + 0.5) * height;
    el.textContent = `${entry.node.label} · ${entry.node.sub}`;
    el.style.transform = `translate(${Math.round(Math.min(x + 14, width - 210))}px, ${Math.round(Math.max(y - 40, 4))}px)`;
    el.classList.add("visible");
  }

  const stage = createStage(host, {
    onFailure: props.onFailure,
    onFirstFrame: props.onFirstFrame,
    onResize: (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); },
    onFrame: (t, dt) => {
      if (!dragging) yaw += dt * (over ? 0.03 : 0.12);
      pitch += (targetPitch - pitch) * Math.min(1, dt * 4);
      world.rotation.y = Math.sin(yaw) * 0.35;
      world.rotation.x = pitch;

      if (pointerDirty) {
        pointerDirty = false;
        raycaster.setFromCamera(ndc, camera);
        const hit = over ? raycaster.intersectObjects(hitTargets, false)[0] : null;
        hoverId = hit ? hit.object.userData.nodeId : null;
      }

      const activeId = hoverId || props.selectedId;
      for (const e of entries) {
        const isSel = e.node.id === activeId;
        const want = isSel ? 1.32 : 1;
        e.scale += (want - e.scale) * Math.min(1, dt * 10);
        e.group.scale.setScalar(e.scale);
        e.group.position.y = e.baseY + Math.sin(t * 1.3 + e.phase) * 0.06;
        e.core.rotation.y += dt * (isSel ? 0.9 : 0.38);
        e.wire.rotation.y -= dt * 0.25;
        e.wire.rotation.x += dt * 0.15;
        e.ring.rotation.z += dt * 0.52;
        e.glow.material.opacity = isSel ? 1 : 0.72 + Math.sin(t * 1.8 + e.phase) * 0.12;
      }

      for (const p of packets) {
        p.progress = (p.progress + dt * p.speed) % 1;
        p.mesh.position.lerpVectors(p.from, p.to, p.progress);
      }

      stage.render(scene, camera);
      showLabel(hoverId);
      host.style.cursor = hoverId ? "pointer" : dragging ? "grabbing" : "grab";
    },
  });

  if (!stage) return { update() {}, highlight() {}, dispose() { disposables.forEach((d) => d.dispose?.()); } };

  const canvas = stage.canvas;
  const setNdc = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
  };
  const onEnter = () => { over = true; };
  const onLeave = () => { over = false; hoverId = null; dragging = null; targetPitch = 0.08; };
  const onMove = stage.guard((e) => {
    over = true;
    setNdc(e);
    pointerDirty = true;
    if (fine && (e.pointerType === "mouse" || e.pointerType === "pen")) {
      targetPitch = 0.08 + ndc.y * 0.16;
      if (dragging) {
        const dx = e.clientX - dragging.lastX;
        dragging.lastX = e.clientX;
        yaw += dx * 0.01;
      }
    }
  });
  const onDown = stage.guard((e) => { dragging = { x0: e.clientX, y0: e.clientY, lastX: e.clientX }; });
  const onUp = stage.guard((e) => {
    const d = dragging;
    dragging = null;
    if (!d) return;
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) >= 5) return;
    setNdc(e);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(hitTargets, false)[0];
    if (hit) props.onSelect?.(hit.object.userData.nodeId);
  });

  canvas.addEventListener("pointerenter", onEnter, { passive: true });
  canvas.addEventListener("pointerleave", onLeave, { passive: true });
  canvas.addEventListener("pointermove", onMove, { passive: true });
  canvas.addEventListener("pointerdown", onDown, { passive: true });
  canvas.addEventListener("pointerup", onUp, { passive: true });

  return {
    update(next) { props = { ...props, ...next }; },
    highlight() {},
    dispose() {
      canvas.removeEventListener("pointerenter", onEnter);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      label()?.classList.remove("visible");
      stage.dispose();
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
