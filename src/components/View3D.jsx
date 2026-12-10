import { Component, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { use3DCapability, createFailureReporter } from "../lib/capability3d";

/** Keeps a 3D render error inside the view: the page keeps working and shows the static view. */
class SceneBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  // Deferred out of the commit phase so the reporter can flush the static view synchronously.
  componentDidCatch(error) { queueMicrotask(() => this.props.onError("render-error", error)); }
  render() { return this.state.failed ? null : this.props.children; }
}

function LiveScene({ kind, sceneProps, onFail, onRunning, handleRef }) {
  const host = useRef(null);
  const scene = useRef(null);
  const latest = useRef({ sceneProps, onFail, onRunning, handleRef });

  useEffect(() => {
    latest.current = { sceneProps, onFail, onRunning, handleRef };
    scene.current?.update(sceneProps);
  });

  useEffect(() => {
    let alive = true;
    let mounted = null;
    const atMount = latest.current;
    // three.js lives only in this lazily loaded chunk.
    import("../three/scene3d.js")
      .then((mod) => {
        if (!alive || !host.current) return;
        const cb = latest.current;
        mounted = mod.mountScene(kind, host.current, {
          ...cb.sceneProps,
          onFailure: (reason, error) => { if (alive) latest.current.onFail(reason, error); },
          onFirstFrame: () => { if (alive) latest.current.onRunning(); },
        });
        scene.current = mounted;
        if (cb.handleRef) cb.handleRef.current = mounted;
      })
      .catch((error) => { if (alive) latest.current.onFail("chunk-load-failed", error); });
    return () => {
      alive = false;
      mounted?.dispose(); // a disposed scene ignores later update() calls
      if (atMount.handleRef) atMount.handleRef.current = null;
    };
  }, [kind]);

  return <div className="view3d-live" ref={host} />;
}

/**
 * A 3D view with a static fallback. The static view stays mounted underneath, so the box
 * keeps its final size while three.js loads, and every failure ends in the static view.
 */
export default function View3D({ kind, fallback, sceneProps, className = "", handleRef }) {
  const capable = use3DCapability();
  const rootRef = useRef(null);
  const [inView, setInView] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState(false);
  const [report] = useState(() => createFailureReporter(kind, () => {
    // Commit synchronously so the static view shows in the same task as the failure (Req 9.x).
    const apply = () => { setFailed(true); setRunning(false); };
    try { flushSync(apply); } catch { apply(); }
  }));

  // Defer WebGL initialization until near the viewport and after route transition settles.
  useEffect(() => {
    if (!capable || failed) return undefined;
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") { setInView(true); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setInView(true); io.disconnect(); }
    }, { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, [capable, failed]);

  useEffect(() => {
    if (!inView || ready) return undefined;
    const id = setTimeout(() => setReady(true), 160);
    return () => clearTimeout(id);
  }, [inView, ready]);

  const live = capable && !failed && ready;
  if (!live && running) setRunning(false);
  const state = !capable || failed ? "static" : running ? "running" : "loading";

  return (
    <div ref={rootRef} className={`view3d ${className}`} data-render-state={state} data-kind={kind} aria-hidden="true">
      <div className="view3d-static">{fallback}</div>
      {live ? (
        <SceneBoundary onError={report}>
          <LiveScene kind={kind} sceneProps={sceneProps} onFail={report} onRunning={() => setRunning(true)} handleRef={handleRef} />
        </SceneBoundary>
      ) : null}
    </div>
  );
}
