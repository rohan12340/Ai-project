// Particle state for the workflow canvas overlay. Pure stepping logic plus a tiny
// emitter registry so other effects (confetti, dissolve) can add bursts imperatively.
export function createParticleLayer() {
  const layer = {
    bursts: [],
    addBurst(x, y, color, count = 30, opts = {}) {
      const speed = opts.speed ?? 160, life = opts.life ?? 900, gravity = opts.gravity ?? 0;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.6);
        layer.bursts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color, age: 0, life, gravity, r: 1.5 + Math.random() * 1.5 });
      }
      layer.onActivity?.();
    },
    step(dtMs) {
      const dt = dtMs / 1000;
      for (const p of layer.bursts) {
        p.age += dtMs;
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      layer.bursts = layer.bursts.filter((p) => p.age < p.life);
    },
    onActivity: null,
  };
  return layer;
}

let current = null;
export const setActiveLayer = (l) => { current = l; };
export const getActiveLayer = () => current;
// Imperative API: no-op when no canvas is mounted.
export function addBurst(x, y, color, count, opts) { current?.addBurst(x, y, color, count, opts); }
