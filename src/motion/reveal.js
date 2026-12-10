// Scroll reveal: only cards that start below the fold fade in, so visible content never flashes.
import { readPrefs } from "./prefs.js";
import { animateCount } from "./countUp.js";

export const REVEAL_SELECTOR = ".stat-card, .agent-card, .project-card, .feature-card, .chart-card, .activity-card, .price-card, .service-card, .empty-panel, .stat-band, .orbit-section";
export const COUNT_SELECTOR = ".stat-copy strong, .stat-band-item strong, .hero-proof b, .chart-total strong";
const OVERLAY_SELECTOR = ".modal-backdrop, .palette-backdrop, .drag-ghost";

/**
 * Watches `root` for added content. An element is marked data-reveal="pending" only when its
 * top edge starts below the viewport; it turns "shown" on intersection and its numbers count
 * up. In Reduced_Motion_Mode nothing is marked pending and running counters are cancelled,
 * so numbers keep their final text. The observer constructors default to the globals and
 * can be injected (tests).
 */
export function createRevealController({
  root,
  win = globalThis.window,
  prefs: initial,
  IntersectionObserver: IO = globalThis.IntersectionObserver,
  MutationObserver: MO = globalThis.MutationObserver,
} = {}) {
  let prefs = initial || readPrefs(win);
  const counters = new Set();
  let io = null, mo = null;
  const raf = (cb) => win.requestAnimationFrame(cb);

  function reveal(el) {
    el.setAttribute("data-reveal", "shown");
    if (prefs.reduced) return;
    const nums = el.matches(COUNT_SELECTOR) ? [el] : el.querySelectorAll(COUNT_SELECTOR);
    nums.forEach((n) => { const c = animateCount(n, { raf, MutationObserver: MO }); if (c) counters.add(c); });
  }

  function scan(node) {
    if (!io || node?.nodeType !== 1) return;
    const list = node.matches(REVEAL_SELECTOR) ? [node] : [];
    node.querySelectorAll(REVEAL_SELECTOR).forEach((el) => list.push(el));
    const fresh = list.filter((el) => !el.hasAttribute("data-reveal") && !el.closest(OVERLAY_SELECTOR));
    // reads first, then writes
    const vh = win.innerHeight;
    const below = fresh.map((el) => !prefs.reduced && el.getBoundingClientRect().top > vh);
    fresh.forEach((el, i) => {
      if (below[i]) { el.setAttribute("data-reveal", "pending"); io.observe(el); }
      else el.setAttribute("data-reveal", "none");
    });
  }

  return {
    start() {
      if (!root || io || !IO || !MO) return;
      io = new IO((entries) => {
        for (const e of entries) if (e.isIntersecting) { io?.unobserve(e.target); reveal(e.target); }
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.01 });
      mo = new MO((records) => {
        for (const r of records) r.addedNodes.forEach(scan);
      });
      mo.observe(root, { childList: true, subtree: true });
      // elements left pending by an earlier controller (StrictMode remount): watch them again
      root.querySelectorAll('[data-reveal="pending"]').forEach((el) => {
        if (prefs.reduced) el.setAttribute("data-reveal", "none");
        else io.observe(el);
      });
      scan(root);
    },
    stop() {
      io?.disconnect(); mo?.disconnect(); io = null; mo = null;
      counters.forEach((c) => c.cancel()); counters.clear();
    },
    setPrefs(next) {
      prefs = next;
      if (next.reduced) {
        counters.forEach((c) => c.cancel()); counters.clear();
        root?.querySelectorAll('[data-reveal="pending"]').forEach((el) => { io?.unobserve(el); el.setAttribute("data-reveal", "none"); });
      }
    },
  };
}
