import { useEffect, useState } from "react";
import { usePrefs } from "./usePrefs";
import { TOKENS } from "./tokens";

/**
 * 3D flip between values: rotate the card away, swap the content while it is edge-on,
 * rotate it back. While the outgoing content is visible it is inert (hidden from
 * keyboard and assistive technology). Returns { shown, phase, shellProps }.
 */
export function useFlip(value) {
  const { reduced } = usePrefs();
  const half = reduced ? TOKENS.reducedFlipHalfMs : TOKENS.flipHalfMs;
  const [st, setSt] = useState({ shown: value, want: value, phase: "idle" });

  // Derive the next request during render (React's "state from props" pattern).
  if (st.want !== value) setSt({ ...st, want: value, phase: "out" });

  useEffect(() => {
    if (st.phase === "idle") return undefined;
    const t = setTimeout(() => {
      setSt((s) => {
        if (s.phase === "out") return { ...s, shown: s.want, phase: "in" };
        return { ...s, phase: s.want === s.shown ? "idle" : "out" };
      });
    }, half);
    return () => clearTimeout(t);
  }, [st.phase, half]);

  return {
    shown: st.shown,
    phase: st.phase,
    shellProps: { "data-flip": st.phase, inert: st.phase === "out" ? true : undefined },
  };
}
