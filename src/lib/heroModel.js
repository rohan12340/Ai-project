// Shared geometry for the Home hero (3D scene and the static SVG use the same rings).
export const HERO_RINGS = [
  { radius: 1.9, tiltX: 1.12, tiltZ: 0.18, period: 24, nodes: 3, color: "primary" },
  { radius: 2.65, tiltX: 1.32, tiltZ: -0.5, period: 32, nodes: 3, color: "secondary" },
  { radius: 3.35, tiltX: 1.02, tiltZ: 0.62, period: 40, nodes: 4, color: "primary" },
];
export const HERO_MAX_TURN_DEG = 15;
/** Node speed factor while the pointer is inside the scene (outside it is 1: one turn per 24 s or slower). */
export const POINTER_INSIDE_SPEED = 0.35;

/** Angle of node i on a ring at accumulated ring phase (radians). */
export const heroNodeAngle = (ring, i, phase) => phase + (i / ring.nodes) * Math.PI * 2;

/** Scene turn toward a pointer at (px, py) in [-1, 1]; the total turn never exceeds 15 degrees. */
export function heroTurn(px, py) {
  let x = Math.max(-1, Math.min(1, px || 0));
  let y = Math.max(-1, Math.min(1, py || 0));
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  const max = (HERO_MAX_TURN_DEG * Math.PI) / 180;
  return { yaw: x * max, pitch: y * max };
}

export const nodeGlow = (hovered) => (hovered ? 1.9 : 1);
/** Ambient particle field around the hero. */
export const HERO_PARTICLES = { count: 420, innerRadius: 4.2, outerRadius: 9, drift: 0.035 };
/** Floating translucent wireframe shapes; positions sit outside the outer ring. */
export const HERO_FLOATERS = [
  { shape: "icosahedron", size: 0.42, x: -4.6, y: 1.9, z: -1.5, color: "secondary", bob: 0.22, period: 7.5, spin: 0.18 },
  { shape: "torusKnot", size: 0.34, x: 4.4, y: -1.6, z: -1.2, color: "primary", bob: 0.18, period: 9, spin: 0.14 },
  { shape: "octahedron", size: 0.4, x: 3.9, y: 2.3, z: -2.4, color: "primary", bob: 0.2, period: 8.2, spin: 0.2 },
  { shape: "icosahedron", size: 0.3, x: -3.8, y: -2.2, z: -2, color: "primary", bob: 0.16, period: 10.5, spin: 0.16 },
];
/** Vertical bob offset of a floater at time t (seconds). */
export const floaterBob = (f, t, phase = 0) => Math.sin((t / f.period) * Math.PI * 2 + phase) * f.bob;
