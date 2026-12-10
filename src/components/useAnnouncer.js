import { useCallback, useEffect, useRef, useState } from "react";

/** Polite live-region text. The region is cleared for a frame first, so repeats are read again. */
export function useAnnouncer() {
  const [message, setMessage] = useState("");
  const raf = useRef(0);
  const announce = useCallback((text) => {
    setMessage("");
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => setMessage(text));
  }, []);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return [message, announce];
}
