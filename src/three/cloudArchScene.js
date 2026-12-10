// 3D AWS Amplify & Backend Architecture Topology: interactive multi-tier 3D nodes + animated data packets.
import {
  Scene, PerspectiveCamera, Group, Mesh, BoxGeometry, OctahedronGeometry, IcosahedronGeometry,
  TorusGeometry, SphereGeometry, MeshBasicMaterial, Sprite, SpriteMaterial, CanvasTexture,
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, Line, LineBasicMaterial,
  Raycaster, Vector2, Vector3, Color,
} from "three";
import { createStage, glowCanvas, cssColor, isFinePointer } from "./stage";

const NODES = [
  { id: "cloudfront", label: "CloudFront & S3 Edge", tier: "Edge CDN", pos: [0, 1.45, 0.2], color: "#67e8d2", shape: "octa" },
  { id: "api", label: "API Lambda (Node 22)", tier: "Compute", pos: [-1.45, 0.15, 0.65], color: "#ff9900", shape: "box" },
  { id: "worker", label: "Agent Worker Lambda", tier: "Async AI", pos: [1.45, 0.15, 0.65], color: "#a78bfa", shape: "box" },
  { id: "auth", label: "Auth & Gmail OAuth", tier: "Security", pos: [0, 0.2, -1.35], color: "#f47ab6", shape: "ico" },
  { id: "dynamodb", label: "Amazon DynamoDB", tier: "Storage", pos: [-1.35, -1.25, -0.35], color: "#7c9cff", shape: "ico" },
  { id: "bedrock", label: "Amazon Bedrock AI", tier: "Foundation", pos: [1.35, -1.25, -0.35], color: "#67e8d2", shape: "octa" },
];

const LINKS = [
  ["cloudfront", "api", "#67e8d2"],
  ["cloudfront", "auth", "#f47ab6"],
  ["api", "worker", "#ff9900"],
  ["api", "dynamodb", "#7c9cff"],
  ["api", "auth", "#f47ab6"],
  ["worker", "bedrock", "#a78bfa"],
  ["worker", "dynamodb", "#7c9cff"],
];

export function mountCloudArch(host, opts) {
  let props = opts || {};
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 1.8, 7.6);
  camera.lookAt(0, 0, 0);

  const glowTex = new CanvasTexture(glowCanvas(96));
  const disposables = [glowTex];
  const track = (x) => { disposables.push(x); return x; };

  const world = new Group();
  scene.add(world);

  // Subtle 3D spatial grid floor beneath the architecture
  const gridPts = [];
  for (let i = -4; i <= 4; i++) {
    gridPts.push(i * 0.75, -2.05, -3, i * 0.75, -2.05, 3);
    gridPts.push(-3, -2.05, i * 0.75, 3, -2.05, i * 0.75);
  }
  const gridGeo = track(new BufferGeometry());
  gridGeo.setAttribute("position", new Float32BufferAttribute(gridPts, 3));
  const gridMat = track(new LineBasicMaterial({
    color: new Color(cssColor("--primary", "#67e8d2")),
    transparent: true,
    opacity: 0.12,
  }));
  // Use pairs of vertices as individual line segments via Line or a single grid group
  for (let i = 0; i < gridPts.length; i += 6) {
    const g = track(new BufferGeometry());
    g.setAttribute("position", new Float32BufferAttribute(gridPts.slice(i, i + 6), 3));
    world.add(new Line(g, gridMat));
  }

  const geos = {
    box: track(new BoxGeometry(0.46, 0.46, 0.46)),
    boxWire: track(new BoxGeometry(0.62, 0.62, 0.62)),
    octa: track(new OctahedronGeometry(0.32, 0)),
    octaWire: track(new OctahedronGeometry(0.45, 0)),
    ico: track(new IcosahedronGeometry(0.3, 0)),
    icoWire: track(new IcosahedronGeometry(0.42, 0)),
    ring: track(new TorusGeometry(0.52, 0.012, 8, 48)),
    packet: track(new SphereGeometry(0.055, 10, 8)),
  };

  const nodeMap = new Map();
  const entries = [];
  const hitTargets = [];

  for (let i = 0; i < NODES.length; i++) {
    const n = NODES[i];
    const col = new Color(n.color);
    const g = new Group();
    g.position.set(n.pos[0], n.pos[1], n.pos[2]);

    const coreGeo = n.shape === "box" ? geos.box : n.shape === "octa" ? geos.octa : geos.ico;
    const wireGeo = n.shape === "box" ? geos.boxWire : n.shape === "octa" ? geos.octaWire : geos.icoWire;

    const coreMat = track(new MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85 }));
    const wireMat = track(new MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.55 }));
    const ringMat = track(new MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35 }));
    const glowMat = track(new SpriteMaterial({
      map: glowTex, color: col, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.82,
    }));

    const core = new Mesh(coreGeo, coreMat);
    const wire = new Mesh(wireGeo, wireMat);
    const ring = new Mesh(geos.ring, ringMat);
    ring.rotation.x = Math.PI / 2.3;
    const glow = new Sprite(glowMat);
    glow.scale.setScalar(1.65);

    core.userData.nodeId = n.id;
    wire.userData.nodeId = n.id;

    g.add(glow, core, wire, ring);
    world.add(g);
    nodeMap.set(n.id, n);
    hitTargets.push(core, wire);
    entries.push({ node: n, group: g, core, wire, ring, glow, baseY: n.pos[1], scale: 1, phase: i * 1.1 });
  }

  // Energy conduits + animated data packets
  const packets = [];
  for (let i = 0; i < LINKS.length; i++) {
    const [fromId, toId, hex] = LINKS[i];
    const a = nodeMap.get(fromId);
    const b = nodeMap.get(toId);
    if (!a || !b) continue;
    const col = new Color(hex);
    const lGeo = track(new BufferGeometry());
    lGeo.setAttribute("position", new Float32BufferAttribute([...a.pos, ...b.pos], 3));
    const lMat = track(new LineBasicMaterial({ color: col, transparent: true, opacity: 0.32 }));
    world.add(new Line(lGeo, lMat));

    const pMat = track(new MeshBasicMaterial({ color: col }));
    const pMesh = new Mesh(geos.packet, pMat);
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
      progress: (i * 0.23) % 1,
      speed: 0.32 + (i % 3) * 0.08,
    });
  }

  const fine = isFinePointer();
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const tmpV = new Vector3();
  let over = false, hoverId = null, pointerDirty = false;
  let yaw = 0.25, pitch = 0.06, targetPitch = 0.06, dragging = null;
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
    el.textContent = `${entry.node.label} · ${entry.node.tier}`;
    el.style.transform = `translate(${Math.round(Math.min(x + 14, width - 210))}px, ${Math.round(Math.max(y - 40, 4))}px)`;
    el.classList.add("visible");
  }

  const stage = createStage(host, {
    onFailure: props.onFailure,
    onFirstFrame: props.onFirstFrame,
    onResize: (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); },
    onFrame: (t, dt) => {
      if (!dragging) yaw += dt * (over ? 0.05 : 0.22);
      pitch += (targetPitch - pitch) * Math.min(1, dt * 4);
      world.rotation.y = yaw;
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
        e.group.position.y = e.baseY + Math.sin(t * 1.2 + e.phase) * 0.05;
        e.core.rotation.y += dt * (isSel ? 0.9 : 0.35);
        e.wire.rotation.y -= dt * 0.25;
        e.wire.rotation.x += dt * 0.14;
        e.ring.rotation.z += dt * 0.5;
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
  const onLeave = () => { over = false; hoverId = null; dragging = null; targetPitch = 0.06; };
  const onMove = stage.guard((e) => {
    over = true;
    setNdc(e);
    pointerDirty = true;
    if (fine && (e.pointerType === "mouse" || e.pointerType === "pen")) {
      targetPitch = 0.06 + ndc.y * 0.16;
      if (dragging) {
        const dx = e.clientX - dragging.lastX;
        dragging.lastX = e.clientX;
        yaw += dx * 0.008;
      }
    }
  });
  const onDown = stage.guard((e) => {
    dragging = { x0: e.clientX, y0: e.clientY, lastX: e.clientX };
  });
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
