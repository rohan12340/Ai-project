// Overview orbit map: projects orbit a workspace core; agents orbit their project.
import {
  Scene, PerspectiveCamera, Group, Mesh, SphereGeometry, TorusGeometry, IcosahedronGeometry, MeshBasicMaterial,
  Sprite, SpriteMaterial, CanvasTexture, AdditiveBlending, BufferGeometry, Float32BufferAttribute,
  Points, PointsMaterial, LineLoop, Line, LineBasicMaterial, Raycaster, Vector2, Vector3, Color, Quaternion,
} from "three";
import { layoutOrbit, colorToken, COLOR_FALLBACK, AGENT_BRIGHTNESS, orbitRotationDelta, dragYaw, nodeLabel, modelSignature } from "../lib/orbitModel";
import { createStage, glowCanvas, cssColor, isFinePointer } from "./stage";

export function mountOrbit(host, opts) {
  let props = opts;
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 3.6, 10.5);
  camera.lookAt(0, 0, 0);
  const glowTex = new CanvasTexture(glowCanvas(96));
  const colorCache = {};
  const colorOf = (token) => (colorCache[token] ||= new Color(cssColor(token, COLOR_FALLBACK[token])));

  const world = new Group();
  scene.add(world);
  const sharedGeo = {
    project: new SphereGeometry(0.22, 24, 16),
    agent: new SphereGeometry(0.085, 14, 12),
    track: new TorusGeometry(0.34, 0.013, 8, 72),
    gyro: new TorusGeometry(0.68, 0.008, 8, 72),
  };

  // Core: wireframe icosahedron + inner solid fill + gyroscope rings + two layered glow sprites
  const core = new Mesh(
    new IcosahedronGeometry(0.46, 2),
    new MeshBasicMaterial({ color: colorOf("--primary"), wireframe: true, transparent: true, opacity: 0.88 }),
  );
  const coreFill = new Mesh(
    new IcosahedronGeometry(0.30, 1),
    new MeshBasicMaterial({ color: colorOf("--primary"), transparent: true, opacity: 0.55 }),
  );
  const gyroMat1 = new MeshBasicMaterial({ color: colorOf("--primary"), transparent: true, opacity: 0.35 });
  const gyroMat2 = new MeshBasicMaterial({ color: colorOf("--secondary"), transparent: true, opacity: 0.28 });
  const gyro1 = new Mesh(sharedGeo.gyro, gyroMat1);
  gyro1.rotation.set(Math.PI / 3, 0.4, 0);
  const gyro2 = new Mesh(sharedGeo.gyro, gyroMat2);
  gyro2.rotation.set(-Math.PI / 3, -0.5, 0.6);
  gyro2.scale.setScalar(1.18);

  const coreGlow = new Sprite(new SpriteMaterial({
    map: glowTex, color: colorOf("--primary"),
    blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.95,
  }));
  coreGlow.scale.setScalar(3.4);
  const coreHalo = new Sprite(new SpriteMaterial({
    map: glowTex, color: colorOf("--secondary"),
    blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.36,
  }));
  coreHalo.scale.setScalar(5.6);

  // Ambient particle cloud around the workspace core
  const pPos = [];
  for (let i = 0; i < 110; i++) {
    const r = 1.3 + Math.random() * 2.4;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    pPos.push(r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th) * 0.52, r * Math.cos(ph));
  }
  const pGeo = new BufferGeometry();
  pGeo.setAttribute("position", new Float32BufferAttribute(pPos, 3));
  const pMat = new PointsMaterial({
    color: colorOf("--primary"), size: 0.055, map: glowTex,
    blending: AdditiveBlending, transparent: true, opacity: 0.55, depthWrite: false,
  });
  const partCloud = new Points(pGeo, pMat);

  scene.add(coreHalo, coreGlow, core, coreFill, gyro1, gyro2, partCloud);

  let nodesGroup = null;
  let hitTargets = [];
  let entries = []; // { node, mesh, holder, group, base, baseY, phase }
  let built = "";
  const perBuild = [];

  function addTether(parent, from, to, color, opacity) {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute([from.x, from.y, from.z, to.x, to.y, to.z], 3));
    const m = new LineBasicMaterial({ color, transparent: true, opacity });
    perBuild.push(g, m);
    parent.add(new Line(g, m));
  }

  function build(model) {
    const sig = modelSignature(model);
    if (sig === built) return;
    built = sig;
    if (nodesGroup) world.remove(nodesGroup);
    perBuild.splice(0).forEach((d) => d.dispose());
    nodesGroup = new Group();
    world.add(nodesGroup);
    const layout = layoutOrbit(model);
    for (const radius of layout.rings) {
      const pts = [];
      for (let i = 0; i < 128; i++) { const a = (i / 128) * Math.PI * 2; pts.push(Math.cos(a) * radius, Math.sin(a) * radius * 0.08, Math.sin(a) * radius); }
      const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(pts, 3));
      const m = new LineBasicMaterial({ color: colorOf("--primary"), transparent: true, opacity: 0.24 });
      perBuild.push(g, m);
      nodesGroup.add(new LineLoop(g, m));
    }
    entries = [];
    const groups = new Map();
    const origin = { x: 0, y: 0, z: 0 };
    for (let idx = 0; idx < layout.projects.length; idx++) {
      const p = layout.projects[idx];
      const color = colorOf(colorToken(p.node.color));
      const g = new Group();
      g.position.set(p.pos3.x, p.pos3.y, p.pos3.z);
      // Energy tether from workspace core to project node
      addTether(nodesGroup, origin, p.pos3, color, 0.14);

      const mat = new MeshBasicMaterial({ color });
      const mesh = new Mesh(sharedGeo.project, mat);
      mesh.userData.node = p.node;
      const nodeGlowSpr = new Sprite(new SpriteMaterial({ map: glowTex, color, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8 }));
      nodeGlowSpr.scale.setScalar(1.15);
      mesh.add(nodeGlowSpr);
      const trackMat = new MeshBasicMaterial({ color, transparent: true, opacity: 0.24 });
      const trackRing = new Mesh(sharedGeo.track, trackMat);
      perBuild.push(mat, trackMat, nodeGlowSpr.material);
      let arc = null;
      if (p.node.progress > 0) {
        const arcGeo = new TorusGeometry(0.34, 0.035, 8, 72, (Math.PI * 2 * p.node.progress) / 100);
        const arcMat = new MeshBasicMaterial({ color });
        perBuild.push(arcGeo, arcMat);
        arc = new Mesh(arcGeo, arcMat);
        arc.rotation.z = Math.PI / 2;
      }
      const ringHolder = new Group();
      ringHolder.add(trackRing);
      if (arc) ringHolder.add(arc);
      g.add(mesh, ringHolder);
      nodesGroup.add(g);
      groups.set(p.node.id, g);
      entries.push({ node: p.node, mesh, holder: ringHolder, group: g, base: 1, baseY: p.pos3.y, phase: idx * 1.1 });
    }
    for (let idx = 0; idx < layout.agents.length; idx++) {
      const a = layout.agents[idx];
      const parent = groups.get(a.node.projectId);
      if (!parent) continue;
      const agentColor = colorOf("--secondary");
      const opacity = a.node.enabled ? AGENT_BRIGHTNESS.enabled : AGENT_BRIGHTNESS.disabled;
      const mat = new MeshBasicMaterial({ color: agentColor, transparent: true, opacity });
      const mesh = new Mesh(sharedGeo.agent, mat);
      mesh.position.set(a.offset3.x, a.offset3.y, a.offset3.z);
      mesh.userData.node = a.node;
      if (a.node.enabled) {
        const aGlow = new Sprite(new SpriteMaterial({ map: glowTex, color: agentColor, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.65 }));
        aGlow.scale.setScalar(0.5);
        mesh.add(aGlow);
        perBuild.push(aGlow.material);
      }
      // Tether from project center to agent satellite
      addTether(parent, origin, a.offset3, agentColor, a.node.enabled ? 0.22 : 0.08);
      perBuild.push(mat);
      parent.add(mesh);
      entries.push({ node: a.node, mesh, holder: null, group: parent, base: 1, baseY: a.offset3.y, phase: idx * 0.9 });
    }
    hitTargets = entries.map((e) => e.mesh);
  }
  build(props.model);

  const fine = isFinePointer();
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const tmpQ = new Quaternion(), tmpV = new Vector3();
  let over = false, hoverNode = null, highlighted = null, pointerDirty = false;
  let yaw = 0, pitch = 0, targetPitch = 0, dragging = null;
  const label = () => props.labelRef?.current;

  function showLabel(node) {
    const el = label();
    if (!el) return;
    if (!node) { el.classList.remove("visible"); return; }
    const entry = entries.find((e) => e.node.id === node.id && e.node.kind === node.kind);
    if (!entry) return;
    entry.mesh.getWorldPosition(tmpV).project(camera);
    const { width, height } = stage.size();
    const x = (tmpV.x * 0.5 + 0.5) * width, y = (-tmpV.y * 0.5 + 0.5) * height;
    el.textContent = nodeLabel(node);
    el.style.transform = `translate(${Math.round(Math.min(x + 14, width - 200))}px, ${Math.round(Math.max(y - 40, 4))}px)`;
    el.classList.add("visible");
  }

  const stage = createStage(host, {
    onFailure: props.onFailure, onFirstFrame: props.onFirstFrame,
    onResize: (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); },
    onFrame: (t, dt) => {
      if (!dragging) yaw += orbitRotationDelta(dt, over);
      pitch += (targetPitch - pitch) * Math.min(1, dt * 4);
      world.rotation.y = yaw;
      world.rotation.x = pitch;
      core.rotation.y += dt * 0.34;
      core.rotation.x += dt * 0.08;
      coreFill.rotation.y -= dt * 0.2;
      gyro1.rotation.z += dt * 0.42;
      gyro2.rotation.z -= dt * 0.32;
      coreGlow.material.opacity = 0.88 + Math.sin(t * 1.4) * 0.1;
      coreHalo.material.opacity = 0.28 + Math.sin(t * 0.8 + 1.5) * 0.08;
      partCloud.rotation.y -= dt * 0.06;
      if (pointerDirty) {
        pointerDirty = false;
        raycaster.setFromCamera(ndc, camera);
        const hit = over ? raycaster.intersectObjects(hitTargets, false)[0] : null;
        hoverNode = hit ? hit.object.userData.node : null;
      }
      const active = hoverNode || highlighted;
      for (const e of entries) {
        const want = active && e.node.id === active.id && e.node.kind === active.kind ? 1.5 : 1;
        e.base += (want - e.base) * Math.min(1, dt * 10);
        e.mesh.scale.setScalar(e.base);
        if (e.holder) { // gentle vertical float + camera-facing progress ring
          e.group.position.y = e.baseY + Math.sin(t * 1.1 + e.phase) * 0.045;
          e.group.getWorldQuaternion(tmpQ).invert().multiply(camera.quaternion);
          e.holder.quaternion.copy(tmpQ);
        } else {
          e.mesh.position.y = e.baseY + Math.sin(t * 1.5 + e.phase) * 0.025;
        }
      }
      stage.render(scene, camera);
      showLabel(active);
      host.style.cursor = hoverNode ? "pointer" : dragging ? "grabbing" : "";
    },
  });
  const disposeAll = () => {
    perBuild.splice(0).forEach((d) => d.dispose());
    Object.values(sharedGeo).forEach((g) => g.dispose());
    core.geometry.dispose(); core.material.dispose();
    coreFill.geometry.dispose(); coreFill.material.dispose();
    gyroMat1.dispose(); gyroMat2.dispose();
    coreGlow.material.dispose(); coreHalo.material.dispose();
    pGeo.dispose(); pMat.dispose(); glowTex.dispose();
  };
  if (!stage) return { update() {}, highlight() {}, dispose: disposeAll };

  const canvas = stage.canvas;
  const setNdc = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
  };
  const onEnter = () => { over = true; };
  const onLeave = () => { over = false; hoverNode = null; dragging = null; targetPitch = 0; };
  const onMove = stage.guard((e) => {
    over = true;
    setNdc(e);
    pointerDirty = true;
    if (fine && (e.pointerType === "mouse" || e.pointerType === "pen")) {
      targetPitch = ndc.y * 0.14;
      if (dragging) {
        const dx = e.clientX - dragging.lastX;
        dragging.lastX = e.clientX;
        dragging.moved += Math.abs(e.clientX - dragging.x0) + Math.abs(e.clientY - dragging.y0) > 5 ? 1 : 0;
        yaw += dragYaw(dx);
      }
    }
  });
  const onDown = stage.guard((e) => {
    dragging = { x0: e.clientX, y0: e.clientY, lastX: e.clientX, moved: 0, type: e.pointerType };
  });
  const onUp = stage.guard((e) => {
    const d = dragging;
    dragging = null;
    if (!d) return;
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) >= 5) return; // a drag, not a click
    setNdc(e);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(hitTargets, false)[0];
    if (hit) props.onSelect?.(hit.object.userData.node);
  });
  canvas.addEventListener("pointerenter", onEnter, { passive: true });
  canvas.addEventListener("pointerleave", onLeave, { passive: true });
  canvas.addEventListener("pointermove", onMove, { passive: true });
  canvas.addEventListener("pointerdown", onDown, { passive: true });
  canvas.addEventListener("pointerup", onUp, { passive: true });

  return {
    update(next) { props = { ...props, ...next }; if (next?.model) stage.guard(() => build(next.model))(); },
    highlight(node) { highlighted = node || null; if (!node) showLabel(hoverNode); },
    dispose() {
      canvas.removeEventListener("pointerenter", onEnter);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      label()?.classList.remove("visible");
      stage.dispose();
      disposeAll();
    },
  };
}
