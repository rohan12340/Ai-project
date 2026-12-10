import { HERO_RINGS, heroNodeAngle } from "../lib/heroModel";

/** Still SVG version of the hero scene, used while 3D loads and whenever 3D can't run. */
export default function StaticHeroVisual() {
  const cx = 300, cy = 290, scale = 72;
  return (
    <svg viewBox="0 0 600 580" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="hero-core" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#e9fffb" />
          <stop offset=".35" stopColor="#67e8d2" />
          <stop offset="1" stopColor="#67e8d2" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="hero-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#67e8d2" stopOpacity=".35" />
          <stop offset="1" stopColor="#a78bfa" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx={cx} cy={cy} r="210" fill="url(#hero-halo)" />
      {HERO_RINGS.map((ring, ri) => {
        const rx = ring.radius * scale, ry = rx * Math.cos(ring.tiltX);
        const rot = (ring.tiltZ * 180) / Math.PI;
        const color = ring.color === "secondary" ? "#a78bfa" : "#67e8d2";
        return (
          <g key={ri} transform={`rotate(${rot.toFixed(1)} ${cx} ${cy})`}>
            <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={color} strokeOpacity=".35" />
            {Array.from({ length: ring.nodes }, (_, i) => {
              const a = heroNodeAngle(ring, i, ri * 0.9);
              const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
              return (
                <g key={i}>
                  <circle cx={x} cy={y} r="13" fill={color} opacity=".18" />
                  <circle cx={x} cy={y} r="5.5" fill={color} />
                </g>
              );
            })}
          </g>
        );
      })}
      <circle cx={cx} cy={cy} r="62" fill="url(#hero-core)" />
      <circle cx={cx} cy={cy} r="24" fill="#c9fff6" opacity=".9" />
    </svg>
  );
}
