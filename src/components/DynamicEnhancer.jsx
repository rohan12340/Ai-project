import { useEffect, useRef } from "react";
import { usePrefs } from "../motion/usePrefs";
import { createMotionEngine } from "../motion/engine";
import { createRevealController } from "../motion/reveal";

/* ─── GlowOrbs: decorative background with scroll + pointer parallax layers ─── */
export function GlowOrbs() {
  return (
    <div className="dynamic-orbs" aria-hidden="true">
      <div className="bg-scroll">
        <div className="bg-pointer">
          <span className="orb orb-a" />
          <span className="orb orb-b" />
          <span className="orb orb-c" />
          <span className="orb orb-d" />
          <span className="grid-overlay" />
          <span className="scan-line" />
        </div>
      </div>
    </div>
  );
}

/* ─── Marquee ─────────────────────────────────────────────── */
export function Marquee({ items }) {
  const row = [...items, ...items];
  return (
    <div className="marquee" aria-hidden="true">
      <div className="marquee-track">
        {row.map((item, i) => (
          <span className="marquee-item" key={`${item}-${i}`}>
            <i className="marquee-dot" />
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ─── Motion system host: tilt, glow, parallax, scroll reveal, count-up ─── */
export default function DynamicEnhancer() {
  const prefs = usePrefs();
  const systems = useRef(null);

  useEffect(() => {
    const engine = createMotionEngine();
    const reveal = createRevealController({ root: document.getElementById("root") });
    engine.start();
    reveal.start();
    systems.current = { engine, reveal };
    return () => { engine.stop(); reveal.stop(); systems.current = null; };
  }, []);

  useEffect(() => {
    systems.current?.engine.setPrefs(prefs);
    systems.current?.reveal.setPrefs(prefs);
  }, [prefs]);

  return null;
}
