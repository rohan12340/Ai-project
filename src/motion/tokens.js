// Numeric mirrors of the :root tokens in src/depth.css (pure, importable by plain Node).
export const TOKENS = Object.freeze({
  perspectivePx: 1100,     // --perspective
  tiltMaxDeg: 8,           // --tilt-max
  tiltLiftPx: 12,          // --tilt-lift
  tiltReturnMs: 280,       // --tilt-return
  dragTiltDeg: 3,          // --drag-tilt
  pageRotateDeg: 2.5,      // --page-rotate
  pageMs: 240,             // --page-ms
  flipHalfMs: 280,         // --flip-half-ms
  flipMs: 560,             // --flip-ms
  paletteMs: 180,          // --palette-ms
  reducedMs: 140,          // --reduced-ms
  elevSurfaceZPx: 0,       // --elev-surface-z
  elevRaisedZPx: 12,       // --elev-raised-z
  elevOverlayZPx: 60,      // --elev-overlay-z
  zModal: 60,              // --z-modal
  zPalette: 70,            // --z-palette
  zToast: 80,              // --z-toast
  zGhost: 90,              // --z-ghost
  // JS-only values (no CSS token)
  reducedFlipHalfMs: 70,
  scrollParallax: 0.2,
  scrollParallaxMaxPx: 120,
  pointerParallaxMaxPx: 24,
});
