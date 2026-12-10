import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { usePrefs } from "../motion/usePrefs";
import { createTransitionController, shouldTransition } from "../motion/routeTransition";

/** Wraps page content and plays the 3D page entrance when the URL path changes. */
export default function RouteStage({ children }) {
  const { pathname } = useLocation();
  const { reduced } = usePrefs();
  const ref = useRef(null);
  const prev = useRef(pathname);
  const [controller] = useState(createTransitionController);

  useEffect(() => {
    if (!shouldTransition(prev.current, pathname)) return;
    prev.current = pathname;
    controller.run(ref.current, reduced);
  }, [pathname, reduced, controller]);

  useEffect(() => () => controller.cancel(), [controller]);

  return (
    <div id="page-content" className="route-stage" tabIndex={-1} ref={ref}>
      {children}
    </div>
  );
}
