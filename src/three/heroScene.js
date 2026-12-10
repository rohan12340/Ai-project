// Home hero: glowing core with nodes orbiting on tilted rings.
import {
  Scene, PerspectiveCamera, Group, Mesh, IcosahedronGeometry, SphereGeometry, TorusGeometry, MeshBasicMaterial,
  Sprite, SpriteMaterial, CanvasTexture, AdditiveBlending, BufferGeometry, Float32BufferAttribute,
  Points, PointsMaterial, LineLoop, LineBasicMaterial, Raycaster, TorusKnotGeometry, OctahedronGeometry, Vector2, Color,
} from "three";
import { HERO_RINGS, heroNodeAngle, heroTurn, POINTER_INSIDE_SPEED, nodeGlow, HERO_PARTICLES, HERO_FLOATERS, floaterBob } from "../lib/heroModel";
import { createStage, glowCanvas, cssColor, isFinePointer } from "./stage";

export function mountHero(host, { onFailure, onFirstFrame }) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0, 11);
  const primary = new Color(cssColor("--primary", "#67e8d2"));
  const secondary = new Color(cssColor("--secondary", "#a78bfa"));
  const glowTex = new CanvasTexture(glowCanvas(96));
  const disposables = [glowTex];
  const track = (x) => { disposables.push(x); return x; };

  const root = new Group();
  scene.add(root);

  // core
  const core = new Mesh(track(new IcosahedronGeometry(0.85, 1)), track(new MeshBasicMaterial({ color: primary, wireframe: true, transparent: true, opacity: 0.85 })));
  const coreFill = new Mesh(track(new IcosahedronGeometry(0.62, 1)), track(new MeshBasicMaterial({ color: new Color("#c9fff6"), transparent: true, opacity: 0.9 })));
  const coreGyro = new Mesh(track(new TorusGeometry(1.18, 0.012, 8, 84)), track(new MeshBasicMaterial({ color: secondary, transparent: true, opacity: 0.42 })));
  coreGyro.rotation.set(Math.PI / 3, 0.3, 0);
  const coreGlow = new Sprite(track(new SpriteMaterial({ map: glowTex, color: primary, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85 })));
  coreGlow.scale.setScalar(4.8);
  root.add(coreGlow, core, coreFill, coreGyro);

  // rings + nodes
  const nodeGeo = track(new SphereGeometry(0.13, 16, 12));
  const rings = HERO_RINGS.map((ring) => {
    const color = ring.color === "secondary" ? secondary : primary;
    const g = new Group();
    g.rotation.set(ring.tiltX, 0, ring.tiltZ);
    const pts = [];
    for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(Math.cos(a) * ring.radius, Math.sin(a) * ring.radius, 0); }
    const lineGeo = track(new BufferGeometry());
    lineGeo.setAttribute("position", new Float32BufferAttribute(pts, 3));
    g.add(new LineLoop(lineGeo, track(new LineBasicMaterial({ color, transparent: true, opacity: 0.32 }))));
    const nodes = Array.from({ length: ring.nodes }, () => {
      const mesh = new Mesh(nodeGeo, track(new MeshBasicMaterial({ color })));
      const glow = new Sprite(track(new SpriteMaterial({ map: glowTex, color, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8 })));
      glow.scale.setScalar(0.85);
      mesh.add(glow);
      g.add(mesh);
      return { mesh, glow, hover: 1 };
    });
    root.add(g);
    return { ring, group: g, nodes, phase: Math.random() * Math.PI * 2 };
  });

  // background points
  const starPos = [];
  for (let i = 0; i < 150; i++) {
    const r = 6 + Math.random() * 6, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    starPos.push(r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th) * 0.6, r * Math.cos(ph) - 4);
  }
  const starGeo = track(new BufferGeometry());
  starGeo.setAttribute("position", new Float32BufferAttribute(starPos, 3));
  scene.add(new Points(starGeo, track(new PointsMaterial({ color: new Color("#9bd8e8"), size: 0.045, transparent: true, opacity: 0.55, depthWrite: false }))));

  // particle field: two additive point clouds (primary, secondary) drifting slowly
  const particleGroups = [primary, secondary].map((color, k) => {
    const n = Math.round(HERO_PARTICLES.count / 2);
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = HERO_PARTICLES.innerRadius + Math.random() * (HERO_PARTICLES.outerRadius - HERO_PARTICLES.innerRadius);
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th) * 0.55;
      pos[i * 3 + 2] = r * Math.cos(ph) * 0.6 - 2;
    }
    const geo = track(new BufferGeometry());
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    const mat = track(new PointsMaterial({ color, map: glowTex, size: k ? 0.09 : 0.07, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false }));
    const pts = new Points(geo, mat);
    scene.add(pts);
    return pts;
  });
  // floating translucent wireframe shapes
  const makeShape = (f) => f.shape === "torusKnot" ? new TorusKnotGeometry(f.size, f.size * 0.28, 48, 6)
    : f.shape === "octahedron" ? new OctahedronGeometry(f.size, 0) : new IcosahedronGeometry(f.size, 0);
  const floaterRoot = new Group();
  scene.add(floaterRoot);
  const floaters = HERO_FLOATERS.map((f, i) => {
    const mesh = new Mesh(track(makeShape(f)), track(new MeshBasicMaterial({
      color: f.color === "secondary" ? secondary : primary, wireframe: true, transparent: true, opacity: 0.28, depthWrite: false,
    })));
    mesh.position.set(f.x, f.y, f.z);
    floaterRoot.add(mesh);
    return { f, mesh, phase: i * 1.7 };
  });
  // pointer (fine pointers only)
  const fine = isFinePointer();
  const ndc = new Vector2();
  const raycaster = new Raycaster();
  let inside = false, pointerMoved = false, hovered = null;
  let turnYaw = 0, turnPitch = 0, targetYaw = 0, targetPitch = 0;
  const hitTargets = rings.flatMap((r) => r.nodes.map((n) => n.mesh));

  const stage = createStage(host, {
    onFailure, onFirstFrame,
    onResize: (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); },
    onFrame: (t, dt) => {
      const speed = inside ? POINTER_INSIDE_SPEED : 1;
      for (const r of rings) {
        r.phase += dt * speed * ((Math.PI * 2) / r.ring.period);
        r.nodes.forEach((n, i) => {
          const a = heroNodeAngle(r.ring, i, r.phase);
          n.mesh.position.set(Math.cos(a) * r.ring.radius, Math.sin(a) * r.ring.radius, 0);
        });
      }
      core.rotation.y += dt * 0.25;
      core.rotation.x += dt * 0.08;
      coreFill.rotation.y -= dt * 0.16;
      coreGyro.rotation.z += dt * 0.32;
      coreGlow.material.opacity = 0.75 + Math.sin(t * 1.6) * 0.1;
      const ease = Math.min(1, dt * 4);
      turnYaw += (targetYaw - turnYaw) * ease;
      turnPitch += (targetPitch - turnPitch) * ease;
      root.rotation.set(turnPitch, turnYaw, 0);
      // floaters follow the pointer at 40% of the core turn (always under the 15 degree cap)
      floaterRoot.rotation.set(turnPitch * 0.4, turnYaw * 0.4, 0);
      for (const fl of floaters) {
        fl.mesh.position.y = fl.f.y + floaterBob(fl.f, t, fl.phase);
        fl.mesh.rotation.x += dt * fl.f.spin;
        fl.mesh.rotation.y += dt * fl.f.spin * 0.7;
      }
      particleGroups[0].rotation.y += dt * HERO_PARTICLES.drift;
      particleGroups[1].rotation.y -= dt * HERO_PARTICLES.drift * 0.7;
      particleGroups[1].rotation.x = Math.sin(t * 0.05) * 0.05;
      if (pointerMoved && fine) {
        pointerMoved = false;
        raycaster.setFromCamera(ndc, camera);
        const hit = inside ? raycaster.intersectObjects(hitTargets, false)[0] : null;
        hovered = hit ? hit.object : null;
      }
      for (const r of rings) for (const n of r.nodes) {
        const want = nodeGlow(n.mesh === hovered);
        n.hover += (want - n.hover) * Math.min(1, dt * 10);
        n.glow.scale.setScalar(0.85 * n.hover);
        n.mesh.scale.setScalar(n.hover > 1.05 ? 1.25 : 1);
      }
      stage.render(scene, camera);
    },
  });
  if (!stage) return { update() {}, highlight() {}, dispose() { disposables.forEach((d) => d.dispose?.()); } };

  const canvas = stage.canvas;
  const onMove = stage.guard((e) => {
    if (!fine || (e.pointerType !== "mouse" && e.pointerType !== "pen")) return;
    const r = canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * 2 - 1;
    const py = ((e.clientY - r.top) / r.height) * 2 - 1;
    ndc.set(px, -py);
    const turn = heroTurn(px, py);
    targetYaw = turn.yaw;
    targetPitch = turn.pitch;
    inside = true;
    pointerMoved = true;
  });
  const onLeave = () => { inside = false; targetYaw = 0; targetPitch = 0; hovered = null; pointerMoved = false; };
  canvas.addEventListener("pointermove", onMove, { passive: true });
  canvas.addEventListener("pointerleave", onLeave, { passive: true });

  return {
    update() {},
    highlight() {},
    dispose() {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      stage.dispose();
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
