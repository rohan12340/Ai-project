# Design Document: 3D UI Refresh

## Overview

NEXORA/AI gets a layered 3D interface on every page, three new dashboard features that run on real Workspace_API data, and a guarded, frontend-only release. Brand colours, marketing copy, routes, labels, `api/`, `infra/` and the API contracts stay as they are.

What the feature adds:

- A depth layer (`src/depth.css`) with Design_System tokens on `:root`, three Elevation_Levels, a visible focus ring, the contrast fix for `--text-muted`, and the reduced-motion kill switch.
- A Motion_System (`src/motion/`) for Tilt, Parallax, the pointer-follow glow, scroll reveal, count-up, Flips and Page_Transitions. One listener set and one `requestAnimationFrame` batch per frame drive all pointer effects.
- A 3D runtime: a capability check in the entry bundle and one lazily loaded three.js chunk (`assets/scene3d-<hash>.js`) that renders the Hero_Scene (Home) and the 3D Orbit_Map (Overview). Every failure path ends in the Static_View and never reaches the Global_Error_Screen in `src/main.jsx`.
- Three dashboard features: the Command_Palette, drag-and-drop on the Task_Board, and the Orbit_Map.
- Portals for `Modal`, the Command_Palette, the drag ghost and the shell notice.
- Release tooling in `scripts/`: Backup verification and the Release_Record, the Local_Test_Server, unit and property tests, a browser smoke suite that stays reliable under software WebGL, the bundle budget check, a frontend-only check, live checks, and a rollback that redeploys the Backup's cloud assembly without `vite build`.

Code examples are JavaScript (React JSX where a component is shown). No TypeScript.

### Where the work stands

Most of the frontend was written before this spec update (see "Implementation status"). The remaining work is: verify the Backup and write the Release_Record; install `playwright-core` and `fast-check`; verify each implemented area against the requirements, fix the gaps listed below, and add the tests; build the smoke suite, the gate runner, the frontend-only check and the live check; run all gates; stop for the user's "deploy"; deploy and check the Live_Site. A rollback runs only when the user asks.

### Key decisions

| # | Decision | Chosen | Rejected, and why |
|---|---|---|---|
| D1 | 3D library | three 0.187.0 used directly, in one lazy module `src/three/scene3d.js` shared by the Hero_Scene and the Orbit_Map | @react-three/fiber adds about 50 KB gzip and a second React root, and its frame loop, pixel ratio and disposal would still need overriding |
| D2 | CSS motion | CSS custom properties, one shared rAF engine, and the Web Animations API for page transitions | framer-motion is installed but unused; importing it adds about 30 KB gzip for effects CSS already covers. It stays unimported |
| D3 | Overlays | `Modal`, Command_Palette, drag ghost and shell notice render with `createPortal(…, document.body)` | Inline overlays break when an ancestor has `transform`, `perspective`, `filter` or `backdrop-filter`: the fixed backdrop is then sized to that ancestor |
| D4 | Drag-and-drop | Own controller: Pointer Events for mouse and pen (6 px threshold), touch with a 300 ms long press and 10 px slop, pure decision functions in `boardDrag.js` | HTML5 drag and drop does not work with touch on most mobile browsers. @dnd-kit/core would still need a custom ghost, announcements and auto-scroll tuning |
| D5 | Local_Test_Server | `scripts/test-server.mjs` (Node `http`) reusing `api/dev-middleware.js`, with a sanitized environment, serving `dist/` | `vite preview` defaults NODE_ENV to "production" (no OTP codes in responses), and `vite.config.js` copies SMTP and Twilio settings from `.env.local`, so a test run could send real email or SMS |
| D6 | Rollback | Path A: `cdk deploy --app <writable temporary copy of the Backup's cdk.out>` from `infra/`. Path B, only with the user's approval after path A failed: restore the Backup's `site/` files to the site bucket and invalidate CloudFront | Restoring sources and running `npm run deploy` rebuilds `dist/` from `src/` (R28.2). Path B is possible only because this release leaves the backend unchanged |
| D7 | Admin access for accounts without `emailVerifiedAt` | Already live since the 2026-11-18 deploy: a successful Email OTP sign-in sets `emailVerifiedAt` on an existing email account that lacks it. Nothing to decide. An optional regression test covers the block (Property 36) | Not applicable |
| D8 | Code splitting | No route splitting. The 3D_Chunk is the only lazy code. Ordered contingency steps apply only if the Entry_Bundle budget is exceeded | The measured entry (146,756 B) is 23,747 B under budget |
| D9 | Overview onboarding panel | Merged into the Orbit_Map empty state, which has a fixed height from the first render | A separate panel that appears after `/api/projects` resolves causes a layout shift of about 0.23 on a 390 × 844 viewport |
| D10 | Hero photo | Kept inside the hero stage as a smaller floating card with the same image, alt text, chips and caption; the WebGL core takes the centre | Removing the photo drops marketing content |
| D11 | Smoke reliability under software WebGL | Three browser context kinds (`reduced`, `quiet`, `full`), `waitUntil: "load"` plus a ready selector, timing measured inside the page, one fresh context per check module, per-check time limits, and per-check console-error allowlists (section "Smoke suite") | Running every check with all decorative animations and `backdrop-filter` active gave about 14 fps under swiftshader and cascading timeouts; `networkidle` never settles while the health poll runs |
| D12 | Production rendering cost | Remove `backdrop-filter` from raised-level glass panels inside page content (their background is ≥ 90 % opaque, so the blur is barely visible); keep it on the top nav, the dashboard top bar, the mobile sidebar and the overlay backdrops. Loops stay as they are: the reduced-motion kill switch stops them and browsers throttle hidden tabs | Pausing each decorative loop off-screen needs one IntersectionObserver per element for little gain; cutting loops changes the look |
| D13 | Backup | Reuse and verify the existing pre3d Backup (taken from the Live_Site before the 3D work); write a new read-only Release_Record under `backups/` that references it. The local `dist/` is never copied as "live" | A new copy of the local `dist/` would record the 3D build, not the live version |
| D14 | 3D chunk detection | `scripts/check-bundle.mjs` classifies a JavaScript file outside the entry as a 3D_Chunk when it contains `WebGLRenderer`; `vite.config.js` stays unchanged (no bundle-report plugin) | A Vite plugin would change `vite.config.js`, which is byte-identical to the Backup and part of the frontend-only proof |
| D15 | Node-testable pure logic | Pure modules use explicit `.js` extensions in relative imports; three pure modules are extracted from the implemented code: `src/motion/flip.js`, `src/palette/state.js`, `src/three/loop.js` | Node's ESM resolver does not add extensions, so `import "./prefs"` fails under `node --test`; jsdom or a component-test framework would add tooling for logic that is pure |

### Open points for review

- The Orbit_Map summary uses singular nouns for a count of 1 ("1 active project · 1 agent"). R17.8 shows the plural template.
- Path B of the rollback writes to the site bucket outside CloudFormation. The next CDK deploy replaces the bucket contents again, so the drift is temporary. It runs only with the user's approval.
- The live admin account (mugalerohan45@gmail.com) keeps needing one Email OTP sign-in before System health shows. This release does not change that.

## Implementation status

State at this spec update. "Verify" means: check against the listed requirements, fix the listed gaps, add the tests.

| Area | Files | Known gaps to fix |
|---|---|---|
| Design_System | `src/depth.css` (imported in `src/main.jsx` after `dynamic.css`), `src/index.css` (`--text-muted` #95a0b8, glass dark stop .9, `.form-input:focus` keeps the outline, hover `translateY` lifts removed), `src/dynamic.css` (scan line on `transform`, `console-float` on `translate`, old `.reveal` / `.route-fade` rules and body aurora removed, orbs without blur filter or screen blend) | `:root` lacks `--elev-surface-z`, `--elev-raised-z`, a page-enter rotation token and a flip duration token (R2.3); `--perspective` is 1100px while `PAGE_ENTER` uses `perspective(1200px)`; D12 not applied |
| Motion_System | `src/motion/{prefs,usePrefs,tokens,engine,countUp,reveal,useFlip,routeTransition}.js`, `src/components/DynamicEnhancer.jsx` | Relative imports without `.js`; `animateCount` and `createRevealController` use global `MutationObserver` / `IntersectionObserver` (inject them for tests); the flip logic sits inside `useFlip` (extract `flipReducer`) |
| Page transition and overlays | `src/components/RouteStage.jsx`, `src/components/overlays.js`, `Modal` in `src/pages/dashboard/ui.jsx` (portal + `registerModal`), layouts and `App.jsx` | none known |
| Pages | `Brand.jsx`, `layouts/navItems.js`, `DashboardLayout.jsx`, `PublicLayout.jsx`, `Landing.jsx`, `PublicPages.jsx` (pricing flip), `AuthPage.jsx` (sign-up flip, focus moves), `AppPages.jsx` (404 rings, brand, `overflow: hidden`), `projects.jsx` aria-labels | Verify only |
| 3D runtime | `src/lib/capability3d.js`, `src/lib/heroModel.js`, `src/components/View3D.jsx`, `src/components/StaticHeroVisual.jsx`, `src/three/{stage,heroScene,orbitScene,scene3d}.js` | `hasLowPowerSignal` ignores `effectiveType` "slow-2g" / "2g"; the loop scheduler and fps check live in `stage.js`, which imports three (extract to `loop.js`); the Static_View fades back in with a 250 ms delay on failure; context loss measured at about 4.7 s in the ad-hoc run; one reduced → normal switch did not restart 3D within 1.5 s |
| Command_Palette | `src/palette/{shortcut,search,context}.js`, `src/palette/CommandPalette.jsx` | `isPaletteShortcut` ignores `code === "KeyK"` and IME composition; the open/close and key logic sit in the component (extract `state.js`); the task route does not encode the id; the announcement counts the Create items |
| Task_Board | `taskStatus.js`, `boardDrag.js`, `useBoardDrag.js`, `tasks.jsx` (`setStatus`, revert, `role="alert"`, live region, `dataVersion` reload), `ui.jsx` (`useApi` latest-wins), `useAnnouncer.js` | Verify only |
| Orbit_Map | `src/lib/orbitModel.js`, `src/three/orbitScene.js`, `src/pages/dashboard/orbit.jsx`, Overview in `pages.jsx` | No `shouldLoad3D`; `orbitRotationDelta` does not clamp `dt` |
| Build check | `scripts/check-bundle.mjs` (last run: entry 146,756 B of 170,503; 3D chunk 136,207 B of 256,000; no three.js in the entry) | Runs at import time; extract pure `evaluateBudgets` |
| Local_Test_Server | `scripts/test-server.mjs` (sanitizeEnv, startTestServer, demo OTP, AWS credential files → `/dev/null`, AI limits 0) | `port: 0` reports port 0 in the URL; no `store` handle for seeding; an ad-hoc instance may still run on port 4199 |
| Not started | `scripts/release/`, `scripts/unit/`, `scripts/smoke/`; `playwright-core` and `fast-check` not installed | |

## Architecture

### Module map

```mermaid
flowchart TB
  subgraph Entry["Entry_Bundle: loaded on every page"]
    main["main.jsx: crash-screen handlers, unchanged; imports depth.css"]
    app["App.jsx: BrowserRouter, GlowOrbs, DynamicEnhancer"]
    motion["src/motion: engine, reveal, countUp, flip, useFlip, routeTransition, tokens, prefs"]
    stage["RouteStage: Page_Transition"]
    overlays["overlays.js registry + portal Modal"]
    view3d["View3D + SceneBoundary + lib/capability3d.js"]
    statics["StaticHeroVisual, StaticOrbitView"]
    palette["src/palette: CommandPalette, state, search, shortcut"]
    board["TaskBoard + boardDrag.js + useBoardDrag.js"]
    orbit["OrbitMapSection + lib/orbitModel.js"]
  end
  subgraph Lazy["3D_Chunk scene3d-hash.js: dynamic import on Home and Overview only"]
    scene["three/scene3d.js: mountScene(kind)"]
    stage3["three/stage.js: renderer, context loss, dispose"]
    loop["three/loop.js: loop scheduler, fps check, pixel ratio (pure)"]
    hero["three/heroScene.js"]
    orbit3["three/orbitScene.js"]
    three["three (tree-shaken)"]
  end
  view3d -->|"import(), rejection caught"| scene
  scene --> hero
  scene --> orbit3
  hero --> stage3
  orbit3 --> stage3
  stage3 --> loop
  stage3 --> three
  hero --> three
  orbit3 --> three
  orbit3 -.->|"pure layout"| orbit
```

### Rules that keep the entry small and 3D failures contained

1. Only `View3D` imports `src/three/scene3d.js`, and only through `import()`. Nothing in the entry imports `three` or any file under `src/three/`. `check-bundle.mjs` fails when an entry file contains `WebGLRenderer` (R23.2).
2. Pure logic lives in plain `.js` files with no JSX, no CSS imports and no DOM access at import time, and their relative imports carry the `.js` extension, so `node --test` can import them: `src/lib/*`, `src/motion/*` (except `usePrefs.js` and `useFlip.js`), `src/palette/{search,shortcut,state}.js`, `src/pages/dashboard/{boardDrag,taskStatus}.js`, `src/three/loop.js`, `src/layouts/navItems.js`. Vite accepts both forms.
3. Shared pure layout code that a Static_View (entry) and a scene (lazy) both need lives in `src/lib/` (`heroModel.js`, `orbitModel.js`). The lazy chunk imports it from the entry chunk.
4. Every callback the 3D module registers (rAF, DOM listeners, ResizeObserver, IntersectionObserver) runs inside `guard()`, which catches, stops the stage and reports one failure. The `import()` promise has a `.catch`. React render errors in the 3D subtree stop at `SceneBoundary`. None of these reach `window.onerror` or `window.onunhandledrejection`.
5. Nothing inside a page container uses `position: fixed`. Overlays are portaled to `document.body`, so the transform a Page_Transition puts on `#page-content` never affects them, and the transform is gone when the animation ends (WAAPI default `fill: "none"`).

### Layer order

```
<body>
  #root                      (inert while the Command_Palette is open)
    .dynamic-orbs            fixed, aria-hidden: .bg-scroll > .bg-pointer > orbs, grid overlay, scan line
    .site-shell | .app-shell z 1
      … RouteStage #page-content (the only element a Page_Transition animates)
  .modal-backdrop            portal, z var(--z-modal)    = 60
  .palette-backdrop          portal, z var(--z-palette)  = 70
  .shell-toast               portal, z var(--z-toast)    = 80
  .drag-ghost                portal, z var(--z-ghost)    = 90
```

The existing values stay: top nav 20, mobile sidebar 40, sidebar overlay 39.

### Folder layout

```
src/
  depth.css  index.css  dynamic.css  main.jsx  App.jsx
  motion/      prefs.js usePrefs.js tokens.js engine.js countUp.js reveal.js useFlip.js routeTransition.js  (+ flip.js, extracted)
  lib/         capability3d.js heroModel.js orbitModel.js
  three/       scene3d.js stage.js heroScene.js orbitScene.js  (+ loop.js, extracted)   lazy only
  palette/     shortcut.js search.js context.js CommandPalette.jsx  (+ state.js, extracted)
  components/  DynamicEnhancer.jsx RouteStage.jsx overlays.js Brand.jsx View3D.jsx StaticHeroVisual.jsx useAnnouncer.js
  layouts/     navItems.js DashboardLayout.jsx PublicLayout.jsx
  pages/       Landing.jsx PublicPages.jsx AuthPage.jsx AppPages.jsx
    dashboard/ taskStatus.js boardDrag.js useBoardDrag.js orbit.jsx ui.jsx tasks.jsx pages.jsx projects.jsx
api/  infra/  vite.config.js  .oxlintrc.json        unchanged (byte-identical to the Backup's source/)
package.json                                       + three (dependency), + playwright-core, fast-check (devDependencies), + npm scripts
scripts/
  check-bundle.mjs  test-server.mjs                existing, refactored
  release/  backup.mjs verify-backup.mjs gates.mjs backend-check.mjs live-check.mjs  lib/
  unit/     *.test.mjs  lib/
  smoke/    run.mjs  lib/  checks/
backups/release-3d-<UTC YYYYMMDD-HHMMSS>/          Release_Record, read-only
/home/rohan/nexora-backups/pre3d-20261118-130424/  Backup, read-only, outside the project
```

## Components and Interfaces

### 1. Design_System

#### 1.1 Tokens (R2.1, R2.3)

`src/depth.css` defines the depth tokens on `:root`; `--primary` (#67e8d2), `--secondary` (#a78bfa) and the other colour tokens stay in `src/index.css`. Target state after the fixes (values marked "add" are missing today):

```css
:root {
  --perspective: 1100px;
  --tilt-max: 8deg;            /* R3.1 */
  --tilt-lift: 12px;           /* R3.1, R3.4 */
  --tilt-return: 280ms;        /* R3.2, <= 300ms */
  --drag-tilt: 3deg;           /* R15.6, <= 6deg */
  --page-rotate: 5deg;         /* add; R5.1, <= 8deg */
  --page-ms: 420ms;            /* R5.1, <= 450ms */
  --flip-half-ms: 280ms;       /* R4.3: a flip is two halves */
  --flip-ms: 560ms;            /* add; R4.3, <= 600ms */
  --palette-ms: 180ms;         /* R11.10, <= 200ms */
  --reduced-ms: 140ms;         /* R6.2, <= 150ms */
  --ease-out: cubic-bezier(.22, 1, .36, 1);
  --elev-surface-shadow: …;  --elev-surface-z: 0px;    /* add the z token */
  --elev-raised-shadow: …;   --elev-raised-z: 12px;    /* add the z token; equals --tilt-lift */
  --elev-overlay-shadow: …;  --elev-overlay-z: 60px;
  --focus-ring-color: #9bfff0;
  --z-modal: 60; --z-palette: 70; --z-toast: 80; --z-ghost: 90;
}
```

`src/motion/tokens.js` mirrors the numbers (`TOKENS.tiltMaxDeg`, `tiltLiftPx`, `tiltReturnMs`, `dragTiltDeg`, `pageMs`, `pageRotateDeg`, `flipHalfMs`, `flipMs`, `reducedFlipHalfMs`, `paletteMs`, `reducedMs`, parallax constants). `PAGE_ENTER` in `routeTransition.js` uses `perspective(1100px)` and `rotateX(5deg)` from the same values. Property 4 parses both stylesheets and checks the mirror and the bounds.

#### 1.2 Elevation_Levels (R2.4)

| Level | Applied to | Shadow | z-offset use |
|---|---|---|---|
| surface | `.logo-band`, `.marquee`, landing sections, `.hero-strip`, `.not-found`, `.auth-art` | `--elev-surface-shadow` | none (base plane) |
| raised | `.glass-panel` (every card and panel), `.top-nav`, `.app-topbar`, `.stat-band`, `.feature-card`, `.kanban-column`, desktop `.sidebar` | `--elev-raised-shadow` | Tilt and keyboard-focus lift (`--tilt-lift`) |
| overlay | `.modal`, `.palette`, `.shell-toast`, `.drag-ghost`, `.sidebar.is-open` at ≤ 700 px | `--elev-overlay-shadow` | Entrances start at `translateZ(calc(-1 * var(--elev-overlay-z)))` |

No element gets a resting `translateZ`, because a resting transform creates a containing block for fixed descendants.

#### 1.3 Contrast (R2.5) and D12

Worst case behind text: a glass panel over the brightest part of the background layers. Inputs the property test fixes: panel gradient stops at alpha ≥ 0.9 (`.glass-panel` uses `rgba(12,30,40,.9)` → `rgba(5,18,26,.9)`), a backdrop that never exceeds rgb(60, 110, 120) per channel, and a white highlight of at most 6.5 % opacity.

| Token | Value | Ratio on `#080a14` | Ratio on worst-case glass |
|---|---|---|---|
| `--text` | #f0f3ff | 17.8:1 | 11.7:1 |
| `--text-soft` | #a3aec4 | 8.8:1 | 5.8:1 |
| `--text-muted` | #95a0b8 (was #66718a) | 7.5:1 | 4.9:1 |
| `--primary` | #67e8d2 | 13.2:1 | 8.7:1 |
| `--secondary` | #a78bfa | 7.3:1 | 4.8:1 |
| `--focus-ring-color` | #9bfff0 | ≥ 3:1 against both neighbours | |

D12 removes `backdrop-filter` from `.glass-panel` and from the other raised-level elements inside page content (`index.css` line 60 and similar card rules). It stays on `.top-nav`, `.app-topbar`, the mobile `.sidebar`, `.modal-backdrop` and `.palette-backdrop`. With panel stops at alpha ≥ 0.9 the composited colour behind text changes by at most 10 % of the backdrop difference, which Property 5 already covers, so the contrast results hold. The blur over animated orbs was the main per-frame cost in the swiftshader measurement.

#### 1.4 Focus indicator (R22.2)

`:focus-visible { outline: 2px solid var(--focus-ring-color); outline-offset: 2px; }`, inset offsets for full-bleed controls inside clipping panels (`.task-open`, `.orbit-legend a`), `.form-input:focus-visible` with offset 1px, and `.route-stage:focus { outline: none; }` because `#page-content` is a programmatic focus target.

#### 1.5 Brand (R2.2)

`<Brand to icon size />` (`src/components/Brand.jsx`) renders `.brand-mark` with a lucide icon plus "NEXORA/AI" and is used in `PublicLayout`, `AuthPage`, the `DashboardLayout` sidebar and the 404 page. The mobile top bar keeps its shorter "NEXORA" label.

### 2. Motion_System

`DynamicEnhancer.jsx` exports `GlowOrbs` (`.dynamic-orbs > .bg-scroll > .bg-pointer > orbs, .grid-overlay, .scan-line`, `aria-hidden`), `Marquee`, and a default component that creates the engine and the reveal controller on mount, stops them on unmount (StrictMode-safe) and forwards `usePrefs()` changes to both.

#### 2.1 Preferences (R6.7)

```js
// src/motion/prefs.js
export const QUERIES = { reduced: "(prefers-reduced-motion: reduce)", fine: "(hover: hover) and (pointer: fine)" };
export function readPrefs(win)               // cached frozen { reduced, fine }; identity changes only when a result changes
export function subscribePrefs(win, onChange) // "change" listeners on both queries; returns unsubscribe
// src/motion/usePrefs.js: usePrefs() = useSyncExternalStore(subscribe, snapshot, serverPrefs)
```

Touch devices are handled by "not fine": Tilt and pointer Parallax need `prefs.fine` and a "mouse" or "pen" `pointerType`, and the CSS tilt block sits inside `@media (hover: hover) and (pointer: fine)`.

#### 2.2 Engine: Tilt, glow, Parallax (R3, R23.5 to R23.7)

```js
// src/motion/engine.js (pure helpers exported next to the engine)
export const TILT_SELECTOR = ".feature-card, .price-card, .project-card, .agent-card, .stat-card, .hero-console";
export const GLOW_SELECTOR = ".feature-card, .agent-card, .project-card, .stat-card, .price-card, .task-card";
export function tiltFor(rect, x, y, max = 8)      // { rx, ry } in degrees; 0, 0 for a zero-size rect
export const scrollShift = (y) => -Math.min(Math.max(y, 0) * 0.2, 120);                    // R3.5
export function pointerShift(x, y, w, h, max = 24) // { dx, dy }, length <= 24 px, away from the pointer offset (R3.6)
export function createMotionEngine({ win, doc }) // { start(), stop(), setPrefs(next) }
```

- Inputs: passive `pointermove`, `scroll` and `resize` on `win`, `pointerout` on `doc`. Listeners store the latest input and request at most one frame.
- Each frame first reads (`closest()`, `getBoundingClientRect()`, `scrollY`, viewport size), then writes `--tilt-rx`, `--tilt-ry`, `--tilt-z` (12px) and `data-tilting` on the active Tilt_Card, `--mx` / `--my` on the glow card, and `transform` on `.bg-scroll` and `.bg-pointer`.
- After a switch to reduced motion or a non-fine pointer, the next frame clears every value the engine wrote (R3.3, R6.1).
- The engine takes `win` and `doc` as parameters, so tests pass fakes with a manual `requestAnimationFrame` queue and recording elements (Property 3).

CSS (`depth.css`): the tilt rule block applies `perspective(var(--perspective)) rotateX(var(--tilt-rx)) rotateY(var(--tilt-ry)) translateZ(var(--tilt-z))` inside `@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)`, with a `--tilt-return` transition back to rest and `--tilt-z: var(--tilt-lift)` on `:focus-visible` / `:has(:focus-visible)` (R3.4). `console-float` animates `translate`, so the `.hero-console` tilt composes with it.

#### 2.3 Scroll reveal and count-up (R6.4, R20.4)

`createRevealController({ root, win, prefs, IntersectionObserver, MutationObserver })` in `reveal.js` watches `#root` with a MutationObserver, marks an element `data-reveal="pending"` only if its top edge starts below the viewport, sets `shown` on intersection and starts count-up on `COUNT_SELECTOR` numbers inside it. In Reduced_Motion_Mode nothing is marked pending, counters are cancelled and numbers keep their final text. The two observer constructors become optional parameters (default: the globals) so Node tests can inject fakes.

```js
// src/motion/countUp.js
export function formatCount(value, decimals, grouped)   // en-US, fixed decimals, optional grouping
export function parseCount(text)    // { prefix, suffix, target, decimals, grouped } or null; null unless the text round-trips exactly and target != 0
export function animateCount(el, { raf, now, duration = 900, MutationObserver })   // returns { cancel() } or null
```

`animateCount` animates only an element whose only child is one text node, writes `nodeValue` only, stops for good on the first write it did not make (a React re-render), and on `cancel()` writes the final text only when no foreign write happened. Every count-up therefore ends on the value the app renders.

#### 2.4 Flip (R4)

The flip logic moves out of `useFlip` into a pure reducer:

```js
// src/motion/flip.js (pure)
// state { shown, target, phase: "idle" | "out" | "in" }
export function flipReducer(s, a) {
  switch (a.type) {
    case "request": return s.phase === "idle" ? (a.value === s.shown ? s : { ...s, target: a.value, phase: "out" }) : { ...s, target: a.value };
    case "half":    return s.phase === "out" ? { ...s, shown: s.target, phase: "in" } : s;
    case "end":     return s.phase === "in" ? { ...s, phase: s.target === s.shown ? "idle" : "out" } : s;
    default:        return s;
  }
}
// src/motion/useFlip.js: useFlip(value) dispatches "request" when value changes (during render, the
// state-from-props pattern, so no setState in an effect), then a "half" or "end" timer of h each:
// h = TOKENS.flipHalfMs (280) or TOKENS.reducedFlipHalfMs (70). Returns { shown, phase, shellProps }
// with shellProps = { "data-flip": phase, inert: phase === "out" ? true : undefined }.
```

- A request during "in" only retargets, and "end" starts one more flip if the target changed; a request during "out" retargets. Today's `useFlip` restarts "out" mid-"in"; the reducer fixes that.
- The outgoing content is inert during "out" (R4.4). Each flip takes 2h = 560 ms (R4.3); in Reduced_Motion_Mode the same attributes run 70 ms opacity fades (R6.2).
- Pricing (`PublicPages.jsx`): tabs use `billing`, price cards render from `flip.shown` inside `.flip-shell`, so focus stays on the selected tab (R4.1, R4.6). Sign-up (`AuthPage.jsx`): `useFlip(register ? step : "login")`; focus moves to "Verification code" when the code step shows and to "Work email" when it returns (R4.2, R4.5).

#### 2.5 Page_Transition (R5)

```js
// src/motion/routeTransition.js (pure)
export const PAGE_ENTER = [{ opacity: 0, transform: "perspective(1100px) rotateX(5deg) translate3d(0, 16px, -80px)" },
                           { opacity: 1, transform: "perspective(1100px) rotateX(0deg) translate3d(0, 0, 0)" }];
export const FADE_IN = [{ opacity: 0 }, { opacity: 1 }];
export function shouldTransition(prevPath, nextPath)  // true only for two different pathnames
export function createTransitionController()          // { run(el, reduced), cancel() }: cancels the running animation first
```

`RouteStage` renders `<div id="page-content" className="route-stage" tabIndex={-1}>`, feeds it `useLocation().pathname` only (so query and hash changes never reach it, R5.3), skips the first render, and runs `PAGE_ENTER` for 420 ms or `FADE_IN` for 140 ms in Reduced_Motion_Mode. `PublicLayout` and `DashboardLayout` wrap only their `<Outlet />`, so the sidebar and top bar stay in place (R5.2); `App.jsx` wraps `NotFoundPage`.

#### 2.6 Reduced_Motion_Mode summary (R6)

| Effect | Normal | Reduced_Motion_Mode |
|---|---|---|
| Tilt, Parallax, page container | Engine and CSS transforms | Engine writes nothing; tilt CSS does not apply; `.bg-scroll` and `.bg-pointer` forced to `none` (R6.1) |
| Flip, Page_Transition, palette and modal entrance | 3D transforms, 560 / 420 / 180 ms | Opacity fades of 70 + 70, 140 and 140 ms, re-enabled under the kill switch by more specific `!important` rules (R6.2) |
| Looping decorations (orbs, scan line, marquee, rings, live dots, shimmers, console float, copilot glow) | Running | `*, *::before, *::after { animation: none !important; transition-duration: 0s !important; }` (R6.3) |
| Count-up | 900 ms ease-out | Final value at once (R6.4) |
| Hero_Scene, Orbit_Map 3D view | WebGL | Static_View; no 3D_Chunk request (R6.5) |
| Dragged Task_Card | `rotate(3deg)` | No rotation (R6.6) |
| Toggle while a page is open | | `useSyncExternalStore` and CSS media queries apply it within a frame (R6.7). Turning reduced motion off makes `use3DCapability()` true again, `View3D` remounts its live scene and the state goes `static` → `loading` at once, with the Static_View visible until the first frame (R6.8) |

#### 2.7 Touch devices and small screens (R7)

- `@media (pointer: coarse)`: Move left / Move right, the navigation toggle and `.palette-trigger` are at least 44 × 44 px (R7.2).
- `touch-action: pan-y` on `.view3d` and the static orbit SVG; `touch-action: manipulation`, `-webkit-touch-callout: none` and `user-select: none` on `.task-card` (R7.3, R16.3, R16.4).
- `.app-shell { overflow-x: clip }`, `min-width: 0` on grid children, `overflow-wrap: anywhere` on table cells and message text, `.not-found { overflow: hidden }` (R7.1).
- From 701 px to 1100 px the kanban scrolls horizontally inside `.kanban`; at ≤ 700 px it shows one column per row.

### 3. Overlays (R5.5, R11.4)

```js
// src/components/overlays.js
export function registerModal()   // increments the open count; returns an idempotent unregister
export const isModalOpen = () => open > 0;
```

`Modal` (`ui.jsx`) calls `useEffect(() => registerModal(), [])` and renders through `createPortal(…, document.body)` with unchanged props, markup and Escape listener. The palette checks `isModalOpen()` before it opens. `@media print { body:has(> .modal-backdrop) #root { display: none; } }` keeps report printing intact.

### 4. 3D runtime

#### 4.1 Capability check (`src/lib/capability3d.js`, entry)

```js
export const SESSION_KEY = "nexora-3d-disabled";
export const FAILURE_REASONS = ["chunk-load-failed", "webgl-context-failed", "webgl-context-lost", "low-frame-rate", "render-error"];
export function probeWebGL2(doc)            // once per page load; creates a webgl2 context and releases it with WEBGL_lose_context
export function hasLowPowerSignal(nav)      // saveData, hardwareConcurrency 1-2, deviceMemory 0 < x <= 2, and (fix) effectiveType "slow-2g" or "2g"
export function readSessionFailure(storage) / writeSessionFailure(storage)   // sessionStorage "1" plus an in-memory flag; storage errors caught
export function is3DCapable({ reduced, webgl2, lowPower, sessionFailed })     // true exactly when all four allow it
export function use3DCapability()           // usePrefs + useSyncExternalStore on the failure flag
export function createFailureReporter(kind, onFail, warn)   // first call: one warning, flag on "low-frame-rate", onFail; later calls do nothing
```

- The probe runs on the first `View3D` render, not at app start. `failIfMajorPerformanceCaveat` is not used, because the smoke suite needs software WebGL.
- A low-frame-rate failure disables every 3D_View for the rest of the tab session, including reloads (R10.4). Other failures affect only the failing view instance.
- Under swiftshader with every decoration running, the Overview reaches about 14 fps, so the frame-rate check fails and writes the session flag. That is correct behaviour, and it is also why the smoke checks that need a running scene use a fresh context in the `quiet` kind (D11). The reduced → normal failure of the ad-hoc run is consistent with a flag left by an earlier verdict in the same tab; the R6.8 check asserts that the flag is absent before it toggles.

#### 4.2 `View3D` host (`src/components/View3D.jsx`, entry)

```jsx
<View3D kind="hero" | "orbit" fallback={<StaticHeroVisual />} sceneProps={…} className="hero-scene" handleRef={ref} />
```

| `data-render-state` | Meaning | Visible |
|---|---|---|
| `static` | Not capable, or this instance failed | Static_View only; no `import()` (R9.3, R19.6) |
| `loading` | Import running or first frame not drawn | Static_View in the final box (R9.4) |
| `running` | First frame drawn | Canvas fades in over 300 ms above the Static_View, which stays mounted underneath |

- The live scene mounts in an effect after the first paint, so the hero headline and CTAs never wait (R9.1, R9.2, R17.11). An `alive` flag guards the async mount; unmount calls `dispose()` (R9.8, R19.8).
- One failure reporter per instance; its `onFail` sets `failed`, which unmounts the live scene (R10.1 to R10.6). `SceneBoundary` reports `render-error` for React render errors; React 19 logs caught errors through `console.error` and never through `window.onerror`, so the Global_Error_Screen stays hidden (R10.5).
- Host and canvas are `aria-hidden`, the canvas is not focusable (R8.6, R18.8, R22.4).
- Fix (R10.3): `.view3d-static` keeps its 250 ms delayed fade only for the `loading` → `running` direction. `.view3d[data-render-state="static"] .view3d-static { opacity: 1; transition: none; }` shows the Static_View in the same frame as the state change.

#### 4.3 The 3D chunk (lazy)

```js
// src/three/scene3d.js: the only dynamic-import target
export function mountScene(kind, host, opts)   // "hero" -> mountHero, "orbit" -> mountOrbit; returns { update, highlight, dispose }; a throw reports "render-error"
// src/three/loop.js (pure, extracted from stage.js; no three import)
export const MAX_DPR = 2;
export const pixelRatioFor = (dpr, max = MAX_DPR) => Math.min(Math.max(dpr || 1, 0.5), max);
export function createFpsCheck({ windowMs = 3000, minFps = 30, onVerdict })   // { frame(now), pause(), verdict }
export function createLoop({ raf, caf, onTick })   // { setVisible(b), setInView(b), stop(), running }: a frame is scheduled
                                                   // exactly while visible && inView && !stopped, and requested in the same call that makes it runnable
// src/three/stage.js
export function createStage(host, { onFailure, onFirstFrame, onFrame, onResize, maxDpr })   // renderer, canvas, guard, fail, size, render, dispose
```

| Concern | Implementation |
|---|---|
| Context creation (R10.2) | `new WebGLRenderer(…)` inside `try`; a throw reports `webgl-context-failed`. three.js also writes "THREE.WebGLRenderer: Error creating WebGL context." with `console.error`; the smoke suite allows exactly that line in the injection check (R25.21) |
| Pixel ratio (R9.7) | `pixelRatioFor(devicePixelRatio)` on creation and on every resize |
| Size | ResizeObserver only marks the size dirty; the next frame calls `setSize(w, h, false)`. The canvas is absolutely positioned, so resizing never changes the host layout |
| Pause and resume (R9.5, R9.6, R19.7) | `createLoop` driven by `visibilitychange` and an IntersectionObserver; `data-loop` reads `running`, `paused`, `failed` or `disposed` |
| Frame-rate check (R10.4) | `createFpsCheck` counts frames only while running; `pause()` resets the last timestamp; one verdict after 3,000 ms of visible time, written to `data-fps`; `fail` reports `low-frame-rate` |
| Context loss (R10.3) | `webglcontextlost` → `preventDefault()` and `fail("webgl-context-lost")` in the same task, which stops the loop and reaches `View3D` through the reporter |
| Errors (R10.5) | `guard(fn)` wraps the frame callback and every listener |
| Dispose (R9.8, R19.8) | Cancel the frame, disconnect observers, remove listeners, dispose geometries, materials and textures, `renderer.dispose()`, `forceContextLoss()`, remove the canvas, `data-loop="disposed"` |

Context-loss timing. The ad-hoc run measured about 4.7 s from `loseContext()` to the Static_View. Three causes add up and are handled separately: the Static_View's delayed fade (fixed by the CSS rule in 4.2); Playwright polling on a main thread that rendered at 14 fps (the smoke check measures inside the page instead: a `MutationObserver` on `data-render-state` records `performance.now()` from the `loseContext()` call to `static`); and event delivery from a busy software GPU process (the `quiet` context removes most of that load). If the in-page time still exceeds 1,000 ms after these changes, task 8.4 profiles the path from the `webglcontextlost` dispatch to the React commit and fixes it in code.

#### 4.4 Home hero (R8, R9)

`Landing.jsx` renders `.hero-stage` (fixed height 580 px; the scene box is 420 px at ≤ 700 px) holding `View3D kind="hero"` with `StaticHeroVisual` on layer 0, the photo as a floating card with the same image, alt text, chips and caption, the `.hero-console` and the proof card. The headline, supporting text, CTAs and `.hero-proof` figures come before the stage in the DOM, so the reading order is the same with the scene or the Static_View (R8.7). The CSS `.orbit` rings left the hero.

```js
// src/lib/heroModel.js (pure, shared with StaticHeroVisual)
export const HERO_RINGS = [
  { radius: 1.9,  tiltX: 1.12, tiltZ: 0.18, period: 24, nodes: 3, color: "primary" },
  { radius: 2.65, tiltX: 1.32, tiltZ: -0.5, period: 32, nodes: 3, color: "secondary" },
  { radius: 3.35, tiltX: 1.02, tiltZ: 0.62, period: 40, nodes: 4, color: "primary" },
];                                         // 10 nodes on 3 tilted rings (R8.2); fastest 24 s per turn (R8.5)
export const HERO_MAX_TURN_DEG = 15;       // R8.3
export const POINTER_INSIDE_SPEED = 0.35;  // nodes slow down while the pointer is over the scene
export const heroNodeAngle = (ring, i, phase) => phase + (i / ring.nodes) * 2 * Math.PI;
export function heroTurn(px, py)           // { yaw, pitch } in radians, combined length <= 15 deg
export const nodeGlow = (hovered) => (hovered ? 1.9 : 1);   // R8.4
```

`heroScene.js`: wireframe icosahedron core with an inner fill and an additive glow sprite (gradient drawn once on a 2D canvas), node spheres with glow sprites on the rings, ring line loops, background points; colours from the computed `--primary` and `--secondary`; fine pointer only: easing toward `heroTurn` and one raycast per frame for the hovered node. `StaticHeroVisual` is an inline SVG drawn from `HERO_RINGS` without animation.

### 5. Command_Palette (R11 to R14)

#### 5.1 Placement

`DashboardLayout` renders `<CommandPaletteProvider user onBeforeOpen notifyDataChanged>` inside `WorkspaceContext.Provider`; `WorkspaceContext` carries `dataVersion` and `notifyDataChanged()`. `<PaletteTrigger />` sits in the top bar before the notifications link and renders "Search", the `shortcutHint` (`⌘K` or `Ctrl K`) in an `aria-hidden` `<kbd>`, and the accessible name "Search, open command palette" (R11.11). Pages come from `palettePages(isAdmin)` in `src/layouts/navItems.js`, which the sidebar also renders from (R13.2, R13.4).

#### 5.2 Opening, closing and keys (R11, R12.4 to R12.7)

```js
// src/palette/shortcut.js
export function isMacPlatform(nav)
export function isPaletteShortcut(e, mac)   // fix: also code "KeyK" (non-Latin layouts); false while e.isComposing or keyCode 229; no Alt or Shift;
                                            // Meta without Ctrl on macOS, Ctrl without Meta elsewhere
export const shortcutHint = (mac) => (mac ? "⌘K" : "Ctrl K");
// src/palette/state.js (pure, extracted from CommandPalette.jsx)
export function paletteReducer(state, action)
  // "shortcut": open -> closed; closed -> open unless action.modalOpen
  // "trigger": closed -> open unless action.modalOpen
  // "escape" | "backdrop" | "route": open -> closed with that reason; "run": closed with reason "action"
export const moveActive = (i, delta, n) => (n > 0 ? (((i + delta) % n) + n) % n : -1);
export function keyAction(e, { active, count })
  // composing -> none; ArrowDown/ArrowUp -> active index (wraps); Enter -> run when count > 0;
  // Escape -> close; Tab / Shift+Tab -> focus with direction 1 / -1
export const listSignature = (items) => items.map((it) => it.optionId).join("|");
export function nextFocusIndex(current, direction, count)   // wraps over the dialog's tabbable elements
```

- The provider's capture-phase `keydown` listener on `window` calls `preventDefault()` on a match (R11.2), then dispatches "shortcut" with `isModalOpen()` (R11.4). A pathname change dispatches "route".
- On open the provider stores the opener and sets `inert` on `#root`. On close it removes `inert` first, then returns focus to the opener (or the trigger) unless the reason is "action" (R11.8). Removing `inert` before focusing is the fix from the ad-hoc run.
- The dialog resets the active index when `listSignature` changes, during render (R12.4); Arrow keys, Enter and Tab go through `keyAction` and `nextFocusIndex` (R11.6, R12.5 to R12.7).

#### 5.3 Dialog markup (R12.1 to R12.3, R12.9)

`.palette-backdrop` (closes on `pointerdown` on itself) > `.palette` with `role="dialog"`, `aria-modal="true"`, `aria-label="Command palette"`; an input with `role="combobox"`, `aria-label="Search pages, projects, tasks and agents"`, `aria-expanded="true"`, `aria-controls` (the listbox id), `aria-activedescendant` and `aria-autocomplete="list"`; a listbox whose groups are `role="group"` labelled by their heading; options with `role="option"` and stable ids (`flatten()`); a loading `role="status"` line, an error `role="alert"` with "Retry", the messages, and a polite live region updated 250 ms after the list settles. Entrance `palette-in`: `translateZ(-var(--elev-overlay-z))` → none and opacity over 180 ms (R11.10); 140 ms opacity in Reduced_Motion_Mode. At ≤ 700 px: a full-width sheet with 44 px options.

#### 5.4 Data, search and messages (R13)

Each open requests `/api/projects`, `/api/tasks` and `/api/agents` with one `AbortController`; status `loading` → `ready` or `error`; "Retry" repeats the three requests (R13.1, R13.10, R13.11).

```js
// src/palette/search.js (pure)
export const GROUP_CAP = 5;  export const GROUP_ORDER = ["pages", "projects", "tasks", "agents", "create"];
export function buildPaletteIndex({ pages, projects, tasks, agents })   // keys lower-cased once; meta strings per kind
export function rankMatches(items, q, cap)      // starts-with first, then contains; source order kept; at most cap
export function createItems({ hasAgents })      // New project, New task, New agent ("No agents yet" when hasAgents is false)
export function searchPalette(index, rawQuery, { loaded })   // { groups, messages }
export function announcementFor(groups, messages)            // add: "<n> results" over page, project, task and agent items (singular for 1),
                                                             // or the "No results" message when it is present
export const flatten = (groups) => …;            // options with stable optionIds
export const createdTaskNotice = (n) => (n ? `Task added. ${n} automation run(s) started.` : "Task added.");
```

- `q = rawQuery.trim().toLowerCase()`; the "No results" message shows `rawQuery.trim()` as typed (R13.5, R13.9).
- Empty query, ready: all pages, then the 5 most recently updated projects (R13.2). Non-empty: matching pages, then projects, tasks and agents capped at 5 each (R13.6, R13.7). Loading or error (`loaded: false`): Pages and Create only (R13.10, R13.11). Create is always last (R13.3).
- Project meta "40%" plus "· Archived"; task meta "<project name> · <status label>"; agent meta "<project name> · Active" or "· Paused" (R13.8). Unknown project ids show "Project".
- "No projects yet. Create your first project to get started." when loaded with zero projects; "New project" is first in Create (R13.12).
- Fix (R14.3): the task route becomes `/dashboard/tasks?task=${encodeURIComponent(t.id)}`.
- Cost per keystroke: one `indexOf` per pre-lowered key with an early exit for full groups; Property 19 bounds a call at 20 ms in Node for 2,000 tasks (R13.14).

#### 5.5 Actions and Create_Flows (R11.9, R14)

Page, project, task and agent results close the palette and navigate to the entry's `route`; focus then moves to `#page-content` (R14.1 to R14.4). Create results close the palette and render `ProjectForm`, `CreateTaskModal` (active projects) or `AgentForm` (all projects) from the provider; with zero projects the forms show their "create a project first" variant (R14.5, R14.10). Cancel returns focus to the palette's opener (R11.9). Saving navigates to the new entity, calls `notifyDataChanged()` and shows the notice in the portaled `.shell-toast` (`role="status"`, hidden after 6 s, "Dismiss notice") (R14.6 to R14.9). `TaskBoard` reloads when `dataVersion` changes after mount (R14.7).

### 6. Task_Board drag-and-drop (R15, R16)

```js
// src/pages/dashboard/boardDrag.js (pure)
export const DRAG_THRESHOLD_PX = 6, LONG_PRESS_MS = 300, LONG_PRESS_SLOP_PX = 10, EDGE_PX = 40, MAX_SCROLL_STEP = 18, DRAG_TILT_DEG = 3;
export const nextStatus = (status, dir) => STATUSES[STATUSES.indexOf(status) + dir] || null;
export const applyStatus = (tasks, id, status) => tasks.map((t) => (t.id === id ? { ...t, status } : t));
export const moveAnnouncement = (title, status) => `${title} moved to ${STATUS_LABEL[status] || status}`;
export const movedTaskNotice = (title, runs) => (runs ? `${runs} automation run(s) started for "${title}".` : "");
export function planDrop(task, dropStatus)        // { type: "cancel" } for no column, { type: "none" } for the same column, else { type: "update", status }
export const exceedsThreshold = (dx, dy, px = 6) => Math.hypot(dx, dy) > px;          // R15.7
export function touchDecision({ elapsedMs, dx, dy }) // "scroll" when moved > 10 px before 300 ms, "drag" at >= 300 ms, else "wait"
export function resolveDropColumn(columns, x, y)  // status of the first { status, rect } containing the point, else null
export function edgeScrollDelta(pos, start, end, edge = 40, max = 18)   // per axis; 0 when the area is <= 2 * edge
export function ghostTransform(x, y, offX, offY, reduced)              // translate3d plus rotate(3deg) unless reduced
```

- `TaskBoard.setStatus(t, next)` (`tasks.jsx`): no request for the same status (R15.3); optimistic `applyStatus`; announcement through `useAnnouncer()` (R16.5); `PATCH /api/tasks/:id`; the existing notice texts; on failure a revert and the API message in `.form-error` with `role="alert"` (R15.8); then `reload(true)`. `move(t, dir)` calls it with `nextStatus` (R16.2), and drops call it with the column status (R15.1, R15.2).
- `useApi` is latest-wins: only the newest `load()` writes state.
- `useBoardDrag({ boardRef, onDrop })`: mouse and pen through Pointer Events with the 6 px threshold and pointer capture; touch with a 300 ms long press within 10 px, `preventDefault()` on `touchmove` only after activation; cancel on Escape, window blur, hidden tab, `pointercancel` and `touchcancel` (R15.5); one capture-phase click swallowed after a drag; each frame reads the column rects and viewport, then sets `data-drop-target`, auto-scrolls the window and `.kanban` (R15.10) and moves the portaled, `aria-hidden` ghost (R15.6).
- Columns stay `<section aria-label="Todo">` and so on, with the "Open <title>" and Move buttons on every card at every width (R16.1, R16.6).

### 7. Orbit_Map (R17 to R19)

```js
// src/lib/orbitModel.js (pure)
export const ORBIT_LIMITS = { projects: 50, agents: 30 };
export const COLOR_TOKENS = { cyan: "--primary", violet: "--secondary", amber: "--amber", blue: "--primary-2" };
export const colorToken = (c) => COLOR_TOKENS[c] || COLOR_TOKENS.cyan;
export const AGENT_BRIGHTNESS = { enabled: 1, disabled: 0.45 };          // R17.7
export const ORBIT_SPEED = (2 * Math.PI) / 90;                          // one turn per 90 s; limit is 60 s (R17.9)
export const RING_CAPACITY = [6, 10, 14, 20];  export const RING_RADIUS = [1.7, 2.6, 3.5, 4.4];
export const dragYaw = (dx) => dx * 0.005;                              // R18.5
export const orbitRotationDelta = (dt, paused) => …;                   // fix: clamp dt to [0, 0.1] s; 0 while paused (R17.10)
export function orbitSectionState({ projectsLoading, agentsLoading, error, projects })   // "error" | "loading" | "empty" | "map"
export const shouldLoad3D = (state, capable) => state === "map" && capable;           // add (R17.11, R19.3, R19.6)
export function buildOrbitModel(projects, agents)   // active projects (first 50) and agents of active projects (first 30), hrefs, clamped progress
export const summaryText, projectLabel, agentLabel, nodeLabel;   // R17.8, R18.3, R18.4
export function layoutOrbit(model)    // { projects: [{ node, ring, radius, angle, pos3, pos2 }], agents: [{ node, parent, offset3, pos2 }], rings }
export const legendLinks = (model) => model.projects.map((p) => ({ project: p, agents: model.agents.filter((a) => a.projectId === p.id) }));
export const modelSignature = (m) => …;
```

- `OrbitMapSection({ projectsQ, agentsQ, onCreateProject, showOnboarding })` (`orbit.jsx`): `<section aria-labelledby="orbit-title">` with the heading "Workspace orbit map" (R18.8); `.orbit-box` keeps one fixed height in every state (R19.1). States: loading ("Loading your workspace map…"), error (`ErrorNote` with Retry for both queries, R19.5), empty ("No projects to map yet", the onboarding steps for users without projects, "Create a project" opening `ProjectForm`, no 3D, R19.2, R19.3), map (summary, `View3D kind="orbit"` with `StaticOrbitView`, the shared label, the Orbit_Map_List and the "Add an agent to a project to see it orbit here." hint with a link to `/dashboard/agents` when no agent is shown, R17.1, R19.4).
- `orbitScene.js`: core, project spheres in the token colours on tilted rings, progress arcs, agent satellites at `AGENT_BRIGHTNESS`, faint orbit paths; rotation from `orbitRotationDelta`, paused under the pointer; hover raycast writes the shared label; `highlight(id)` for legend focus; a click that moved under 5 px navigates; a fine-pointer horizontal drag changes yaw by `dragYaw(dx)`; touch drags stay with the browser (R17.3 to R17.10, R18.1 to R18.5, R18.7).
- Orbit_Map_List (`.orbit-legend`): one link per project with a nested list of its agents' links, link text with the label content, highlight on focus and hover, and a "Skip orbit map list" link (R18.6, R18.7).
- Overview order (`pages.jsx`): hero strip, stats, Orbit_Map, Copilot in `.overview-copilot` (thread height 236 px), chart and activity in `.overview-grid` (fixed 400 px cards), project cards. The old onboarding panel lives in the orbit empty state (D9, R23.8).

### 8. Page-by-page refresh (R2)

| Page or area | Treatment (copy, labels and figures unchanged) |
|---|---|
| Background | Orbs, grid overlay and scan line in `.dynamic-orbs` with scroll and pointer Parallax; a faint perspective floor on public pages |
| Public top nav | Raised glass bar with `<Brand>` |
| Home | Hero stage (4.4); feature cards tilt with the glow; logo band on the surface level |
| Features, About, Contact | Feature cards tilt; marquee kept; raised stat band with count-up; contact card raised, form unchanged |
| Pricing | Billing switch flips the price cards; the featured card sits higher with a rim light |
| Auth_Pages | `.auth-art` with CSS-only depth rings over a floor (`aria-hidden`); raised form card; sign-up step Flip |
| 404 | CSS-only rings, `<Brand>`, `overflow: hidden`; link unchanged |
| Dashboard shell | Raised sidebar and top bar with the Palette_Trigger; overlay level for the open mobile sidebar |
| Dashboard pages | Raised panels and tables, stat, project and agent cards tilt; "Delete rule" and "Disconnect integration" names on the two icon-only buttons in `projects.jsx` (R22.3) |

Decorative layers are `aria-hidden` and hold no text, numbers or chart shapes (R20.3, R22.4).

### 9. Backend (unchanged)

`api/` is byte-identical to the Backup's `source/api/`. The live API bundle already contains, in minified form:

| Marker | Source (`api/`) | Pattern checked in the minified bundle |
|---|---|---|
| Registration needs the emailed code | `checkVerification(req.body.emailToken, "email", email)` | the string `Verify your email with the code we sent first.` and `emailToken` |
| One-time verification token | `kvPut(\`vtoken:${token}\`, …, VERIFIED_TTL)` with `VERIFIED_TTL = 10 * 60` | `vtoken:` and `verificationToken` |
| Admin needs `emailVerifiedAt` | `isAdmin = (user) => Boolean(user?.email && user.emailVerifiedAt && adminEmails().includes(user.email))` | `/\w+\.emailVerifiedAt&&\w+\(\)\.includes\(\w+\.email\)/` |
| D7 | `else if (channel === "email" && !user.emailVerifiedAt) { user = (await updateUser(user.id, { emailVerifiedAt: … })) || user; }` | `/==="email"&&!\w+\.emailVerifiedAt&&\(\w+=await \w+\(\w+\.id,\{emailVerifiedAt:/` |

### 10. Build and package

- `vite.config.js` is unchanged. The 3D_Chunk is emitted as `assets/scene3d-<hash>.js` because `scene3d.js` is reachable only through `import()`.
- `package.json`: `three` in `dependencies` (installed); `playwright-core` and `fast-check` go into `devDependencies` (R25.2); framer-motion stays and stays unimported. New scripts: `"test:unit": "node --test \"scripts/unit/**/*.test.mjs\""` (the glob form, because Node v24 treats a directory argument as a test file), `"test:smoke": "node scripts/smoke/run.mjs"`, `"check:bundle": "node scripts/check-bundle.mjs"`, `"release:backup": "node scripts/release/backup.mjs"`, `"release:gates": "node scripts/release/gates.mjs"`, `"release:live-check": "node scripts/release/live-check.mjs"`. `dev`, `build`, `lint`, `preview` and `deploy` stay unchanged.

## Data Models

No API or storage model changes. Client-side and release shapes:

```js
// Palette index entry (src/palette/search.js)
{ kind: "page" | "project" | "task" | "agent" | "create", id, label, key /* lower-cased label */, meta?, route?, flow?, updatedAt? }
// Palette search result
{ groups: [{ id: "pages", label: "Pages", items: [entry] }], messages: [string] }
// Palette state (src/palette/state.js)
{ open: boolean, reason?: "shortcut" | "escape" | "backdrop" | "route" | "action" }
// Flip state (src/motion/flip.js)
{ shown, target, phase: "idle" | "out" | "in" }
// Capability inputs (src/lib/capability3d.js)
{ reduced: boolean, webgl2: boolean, lowPower: boolean, sessionFailed: boolean }
// Orbit model (src/lib/orbitModel.js)
{ projects: [{ kind: "project", id, name, color, progress, taskCount, agentCount, href }],
  agents: [{ kind: "agent", id, projectId, projectName, name, enabled, runs, successRate, href }] }
// Drag session (useBoardDrag, held in a ref)
{ taskId, pointerKind: "mouse" | "pen" | "touch", start: { x, y }, startedAt, offset: { x, y }, width, active, overStatus }
// Budget input (scripts/release/lib/budgets.mjs)
{ files: [{ file: "assets/index-x.js", gzipBytes, isEntry, hasThreeMarker }] }
// BACKUP-INFO.json (Release_Record)
{ createdAt, backup: "/home/rohan/nexora-backups/pre3d-20261118-130424", backupManifest: { entries, checked, skipped: ["./SHA256SUMS"], ok },
  liveEntry: { js, css }, backupSiteEntry: { js, css }, assemblySiteEntry: { js, css }, siteBucket,
  lambdaAssets: { api: "<hash>", worker: "<hash>" }, infraCdkOutMatchesBackup: boolean,
  localDistEntry: { js, css, live: false }, cdkStacks: ["NexoraStack"], cdkCli, node }
```

The Release_Record's `SHA256SUMS` uses the GNU `sha256sum` format (`<64 hex>␠␠./<path>`, sorted) and lists `BACKUP-INFO.json`, `ROLLBACK.md` and `live-index.html.txt` but not itself. The live `index.html` is stored with a `.txt` suffix so Vite's dev dependency scanner, which scans every `.html` file in the project root, never picks it up.

## Error Handling

| Failure | Detection | What the user sees | Logging |
|---|---|---|---|
| 3D chunk fails to load | `import()` rejects | Static_View (R10.1) | one `[nexora-3d]` warning, `chunk-load-failed` |
| WebGL context cannot be created | `WebGLRenderer` throws | Static_View (R10.2) | three.js `console.error` line plus one warning, `webgl-context-failed` |
| Context lost while running | `webglcontextlost` | Static_View in the same frame as the state change (R10.3) | one warning, `webgl-context-lost` |
| Under 30 fps over the first 3 s visible | fps check | Static_View for every 3D_View for the rest of the tab session (R10.4) | one warning, `low-frame-rate` |
| Exception in the render loop or a listener | `guard()` | Static_View; the page keeps working (R10.5) | one warning, `render-error` |
| Exception while React renders the 3D subtree | `SceneBoundary` | Static_View | React's `console.error` plus one warning |
| Palette data request fails | `Promise.all` rejects | Error with "Retry"; Pages and Create listed (R13.11) | none |
| Task status update fails | `patch` rejects | `role="alert"` error with the API message, card reverted, then reloaded (R15.8) | none |
| Orbit data request fails | query error | Error with "Retry" in the fixed box (R19.5) | none |
| Session expired | existing 401 handling | Redirect to `/login` | none |
| Backup entry changed or missing | `verify-backup.mjs` | Release stops before any install (R1.5) | report naming the file |
| Live, Backup site or assembly entry names differ | `backup.mjs` exits with code 3 | Release waits for the user's instructions (R1.5) | report with all three lists |
| Lint, unit, build, budget, backup or smoke failure | `gates.mjs` | Release stops before deploy (R24.5) | report with the failing step |
| Contract mismatch, `api/` drift, missing live marker, Lambda hash change, or a check that cannot run | `backend-check.mjs` | Release stops before deploy (R26.2, R26.7) | report naming the check |
| `npm run deploy` exits non-zero | exit code | Output reported; Backup and Release_Record untouched (R27.2) | report |
| Live check fails | `live-check.mjs` | Failed checks and the path A rollback commands reported; release waits (R27.9) | report |

The Global_Error_Screen handlers in `src/main.jsx` are not modified.

## Performance Budgets (R23)

### Measurement (`scripts/check-bundle.mjs`)

1. Read `dist/index.html` with `parseEntryAssets` (shared with the release scripts). The Entry_Bundle is every module script, stylesheet and modulepreload it references (R23.1).
2. Measure each file with the system `gzip -9 -c <file>` spawned with an argument array; zlib level 9 is a labelled fallback when `gzip` is missing.
3. A JavaScript file outside the entry that contains `WebGLRenderer` is a 3D_Chunk (D14, R23.3).
4. `evaluateBudgets({ files })` (pure, `scripts/release/lib/budgets.mjs`) fails when the entry total exceeds 170,503 bytes, the 3D_Chunk total exceeds 256,000 bytes, no 3D_Chunk exists, or an entry file contains the marker (R23.2).
5. Print file, raw bytes, gzip bytes, method, budget and headroom; exit non-zero on failure.

Last measurement: entry 146,756 B (budget 170,503; current live entry 130,261), 3D_Chunk 136,207 B (budget 256,000).

### Contingency if the Entry_Bundle goes over budget

Only if a later fix pushes the entry over 170,503 bytes, in order with a re-measure after each step: (1) load the palette dialog, search and Create_Flow host with `import()` on first open and prefetch them when idle, keeping the provider, shortcut and trigger in the entry; (2) split the dashboard route tree with `React.lazy` behind a boundary that offers "A new version is available. Reload" when a chunk fails.

### Runtime rules

- Tilt, Parallax, Flips, Page_Transitions, the drag ghost and the palette entrance change only `transform`, `opacity` and `translate` (R23.5).
- Pointer-driven writes happen once per frame, after all reads of that frame (R23.6, R23.7).
- CLS stays under 0.1 on Home and the Overview through fixed-height 3D boxes, the D9 merge and the fixed Copilot and chart heights (R23.8).
- The Hero_Scene and the Orbit_Map never run at the same time; each releases its context on unmount, and the probe releases its own.
- D12: no `backdrop-filter` on raised-level panels inside page content.

## Testing Strategy

| Layer | Command | Tooling | Covers |
|---|---|---|---|
| Unit and property tests | `node --test "scripts/unit/**/*.test.mjs"` | `node:test`, `fast-check` (devDependency) | Pure modules, release libraries, the Correctness Properties |
| Smoke suite | `node scripts/smoke/run.mjs` | `playwright-core` (devDependency) driving `/usr/bin/google-chrome` | Real browser behaviour against the Local_Test_Server (R25) |
| Release scripts | `scripts/release/*.mjs` | Node, AWS CDK CLI from `infra/` | Backup, gates, frontend-only check, live checks (R1, R24, R26 to R28) |

No jsdom or component-test framework is added.

### Unit and property tests

- One test file per property or example group in `scripts/unit/`, so test tasks never share a file. Each property runs at least 100 iterations (`fc.assert(prop, { numRuns: 100 })`) and starts with `// Feature: 3d-ui-refresh, Property <n>: <property text>`.
- Fakes stay inside the test files: `requestAnimationFrame` queues with a manual clock, recording elements, `element.animate` stubs, fake `MutationObserver` and `IntersectionObserver`, a `Map`-backed storage, a fake `warn`, temporary directories.
- Example tests: `shortcutHint`, `nodeGlow`, `dragYaw`, the reduced-motion reveal path, `createdTaskNotice(0)`, the rendered `ROLLBACK.md`, the marker patterns of design §9 against the Backup's API bundle and against one-character mutations of it.
- `otpLogin.test.mjs` (optional, Property 36) applies the sanitized environment with the test-server helper first, then imports `api/_store.js` and `api/handler.js` with dynamic `import()` and calls `dispatch()` against the in-memory store.

### Local_Test_Server (`scripts/test-server.mjs`)

```js
export function sanitizeEnv(env, { adminEmails, port })
  // drops SMTP_*, TWILIO_*, RESEND_*, AZURE_*, AWS_*, USERS_TABLE, OTP_TABLE, APP_TABLE, APP_SECRET_ID, WORKER_FUNCTION_NAME, HTTP_API_ID, BEDROCK_REGION;
  // sets NODE_ENV=test, AWS_SHARED_CREDENTIALS_FILE=/dev/null, AWS_CONFIG_FILE=/dev/null, AWS_EC2_METADATA_DISABLED=true,
  // placeholder keys AWS_ACCESS_KEY_ID=AWS_SECRET_ACCESS_KEY="test-no-access", AWS_REGION=us-east-1,
  // AI_USER_DAILY_LIMIT_USD=0, AI_GLOBAL_MONTHLY_LIMIT_USD=0, a random SESSION_SECRET, ADMIN_EMAILS, APP_URL
export function applyEnv(clean)        // add: deletes every process.env key not in clean, then assigns clean (shared with otpLogin.test.mjs)
export async function startTestServer({ port = 0, adminEmails })
  // applyEnv before any api/ import; refuses to start when smtpConfigured() or any TWILIO_* is set;
  // /api/* -> api/dev-middleware.js; dist/ with no-store, SPA fallback, 404 for missing files, traversal check; 127.0.0.1
  // fix: report the real port from server.address(); return { url, port, close, store } (store = api/_store.js, for seeding)
```

The placeholder AWS keys and the `/dev/null` credential files mean the process holds no real AWS credentials; with both AI limits at 0, Bedrock is never called; the suite also never sends a Copilot question or runs an agent (R25.3, R25.4).

### Smoke suite (`scripts/smoke/`) and D11

`run.mjs` builds nothing: it requires a fresh `dist/`, finds the 3D_Chunk names by the `WebGLRenderer` marker (the helper shared with `check-bundle.mjs`), generates the suite user, starts the Local_Test_Server in-process on a free port with `ADMIN_EMAILS` set to that user, preflights WebGL 2, runs the check modules in a fixed order, prints a pass/fail/skip table with durations and exits non-zero on any failure. Optional modules whose file does not exist show as skipped.

Browser: `chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })`.

Context kinds (`lib/browser.mjs`):

| Kind | Setup | Used by |
|---|---|---|
| `reduced` | `reducedMotion: "reduce"`; the production kill switch stops every loop; no 3D | Functional checks: public pages, sign-up, empty dashboard, palette, kanban, dashboard pages, sign-out, orbit list and states |
| `quiet` | Motion on, plus test-only Quiet_Mode from `lib/quiet.mjs`: an init script that every 250 ms pauses each animation from `document.getAnimations()` whose `iterations` is `Infinity`, and a style tag with `* { backdrop-filter: none !important; }`. Finite animations (Flip, Page_Transition, palette and modal entrances) keep running | 3D checks (hero, orbit 3D load, failure injections, context-loss timing, reduced → normal), mobile touch checks |
| `full` | Production CSS as shipped, motion on | `motion.mjs` (optional) and an informational frames-per-second reading of Home and the Overview, printed but never failing |

Reliability rules:

- `page.goto(url, { waitUntil: "load", timeout: 45000 })`, then a page-specific ready selector (for example `#page-content h1`) with a 20 s timeout. "networkidle" is never used, because the dashboard health poll and long-lived requests keep it from settling.
- Every check module gets a new browser context and a time limit of 4 minutes; checks that depend on 3D session state open a new context per sub-check, so no earlier frame-rate verdict sits in `sessionStorage`. A failed or timed-out module is recorded and the run continues with the next module (R25.20).
- Timing limits are measured inside the page with `performance.now()` and a `MutationObserver` (R6.7, R6.8, R9.6, R10.3, R11.10): the check returns the measured milliseconds and Node compares them with the limit.
- Guards (`lib/guards.mjs`): `pageerror` fails the check; the Global_Error_Screen text "Runtime crash" must be absent; `POST /api/copilot`, `POST /api/agents/*/run`, `POST /api/contact` and `POST /api/reports` are aborted and fail the check; console errors fail the check unless they match the check's declared allowlist, for example "THREE.WebGLRenderer: Error creating WebGL context." in the context-failure injection and "Failed to load resource" for a request the check itself aborted or answered with an error (R25.21); console warnings are collected for the one-warning assertions; the accessible-name sweep runs after each page load (R22.3).
- Helpers: `lib/metrics.mjs` (CLS through a buffered `layout-shift` observer; running infinite animations), `lib/touch.mjs` (CDP `Input.dispatchTouchEvent` long press and swipe), `lib/api.mjs` (`context.request` with the session cookie), `lib/chunks.mjs` (network log against the 3D_Chunk names), `lib/a11y.mjs`.

| Check module | Context | What it checks | Requirements |
|---|---|---|---|
| `public.mjs` | reduced | Home, Features, Pricing, About, Contact, `/login`, `/register`, `/forgot-password`, a 404 URL: no page errors, brand, computed `--primary` / `--secondary`, Elevation_Level shadows, Marketing_Figures exact, sign-in tabs and details-step labels, no 3D_Chunk except on Home, pricing Flip result and tab focus, 2 px focus outline, decorative layers `aria-hidden` and text-free, no page-level horizontal overflow at 360, 1280 and 1920 px | R25.5, R25.8, R2.1, R2.2, R2.4, R4.1, R4.6, R7.1, R20.3, R20.5, R21.2, R22.2, R22.4 |
| `hero3d.mjs` | quiet | Fresh Home loads the 3D_Chunk and shows the canvas or the Static_View; canvas `aria-hidden`, not focusable; headline and CTAs visible while the chunk is held back; delayed chunk keeps the Static_View in the final box; aborted chunk, failed context, forced context loss (in-page time to `static` ≤ 1,000 ms) and a throwing draw call each end in the Static_View with exactly one `[nexora-3d]` warning and no crash screen; reading order matches the reduced load; CLS | R25.6, R25.18, R8.1, R8.6, R8.7, R9.1, R9.2, R9.4, R10, R23.8 |
| `hero3dRuntime.mjs` (optional) | quiet | Pause when scrolled away and resume within 200 ms; pixel ratio ≤ 2 at device scale 3; context released after leaving Home | R9.5 to R9.8 |
| `reducedMotion.mjs` | reduced, then quiet | Static_View without 3D_Chunk; no running infinite animations; final numbers; tilt and parallax at rest; toggling the emulation applies within 1 s; in a fresh quiet context with the session flag absent, reduced → normal leaves `static` within 1,000 ms and keeps the Static_View until `running` | R25.7, R6.1 to R6.8 |
| `motion.mjs` (optional) | full | Tilt within 8° and 12 px and back at rest within 300 ms, including `.hero-console`; focus lift without rotation; parallax offsets; animated properties limited to `transform`, `opacity` and `translate` | R3.1, R3.2, R3.4 to R3.6, R23.5 |
| `signup.mjs` | reduced | `/register` details step, "Continue", the code from the `/api/otp` response, focus in "Verification code", code-step labels and buttons, "Verify and create account" lands on `/dashboard`; stores the signed-in state | R25.9, R4.2, R4.5, R21.1, R21.3 |
| `dashboardEmpty.mjs` | reduced | Orbit_Map empty state, no 3D_Chunk; palette "New task" and "New agent" show the create-a-project-first dialogs; CLS | R25.10, R19.2, R19.3, R14.10, R23.8 |
| `palette.mjs` | reduced | Ctrl+K from a text field, default prevented, focus in the search field; typing filters; ArrowDown and Enter navigate; Tab stays inside; Escape closes and restores focus; trigger opens; shortcut ignored under a Modal; ARIA; delayed `/api/tasks` shows the loading status with Pages and Create; creates a project, a task and an agent through the palette and checks each landing route and the board refresh; a rewritten `POST /api/tasks` response with `triggeredRuns: 2` checks the notice | R25.11, R25.12, R11 to R14 |
| `orbit.mjs` | quiet (3D load), reduced (list and states) | Overview with data loads the 3D_Chunk; summary line; Orbit_Map_List links for the created project and agent; focus shows the label; region name; delayed API keeps the placeholder height; failed `/api/agents` shows Retry; CLS | R25.13, R25.18, R17, R18.6 to R18.8, R19.1, R19.4, R19.5, R23.8 |
| `kanban.mjs` | reduced | Mouse drag Todo → Done, `GET /api/tasks` reads `done`; "Move left" gives `review`; same-column drop, outside drop and Escape send no PATCH; ghost and drop-target attribute; forced 500 shows the API error and the reloaded column; drag with search text; live-region text; a press without movement opens the task | R25.14, R15, R16.2, R16.5, R16.6 |
| `dashboardPages.mjs` | reduced | Every sidebar page (System health included) and the `/dashboard/team` and `/dashboard/billing` redirects without page errors; no 3D_Chunk outside the Overview; shell elements; Elevation_Level shadows; Modal backdrop equals the viewport during and after a Page_Transition; only `#page-content` animates | R25.15, R25.8, R25.17, R2.4, R5, R21.4, R21.5 |
| `mobile.mjs` | quiet, 390 × 844, touch | No page-level horizontal scroll; Tilt_Cards at rest; navigation toggle; Move buttons visible and ≥ 44 px; swipes on the hero, the Orbit_Map and a task card scroll; long-press drag moves a task | R25.16, R3.3, R7, R16.1, R16.3, R16.4 |
| `perf.mjs` (optional) | reduced | A second user seeded through `store` with 2,000 tasks; keystroke to updated listbox under 100 ms | R13.14 |
| `signout.mjs` | reduced | "Sign out" lands on `/login` | R25.19, R21.7 |

Not automated: the visual quality of the scenes; agent runs, Copilot answers and report AI summaries (Amazon Bedrock, manual checklist only, R21.6).

## Release Process

```mermaid
flowchart LR
  A["1. Verify Backup, write Release_Record, cdk ls"] --> B["2. Install playwright-core, fast-check"]
  B --> C["Verify and fix the implemented code, add the tests and scripts"]
  C --> D{"3. Gates: lint, unit, build, budgets, backup, packages, smoke, 4. frontend-only check"}
  D -->|fail| X["Stop and report"]
  D -->|pass| F["5. Report: frontend only, Backup, rollback; wait for 'deploy'"]
  F -->|"deploy"| G{"6. npm run deploy"}
  G -->|non-zero| Y["Report output, Backup untouched"]
  G -->|ok| H{"7. Live checks"}
  H -->|fail| R["Report and rollback commands, wait"]
  H -->|pass| Z["Report success, keep Backup and Release_Record"]
```

All commands run from the quoted project root: `cd "/home/rohan/Downloads/newubnatu/newubnatu/ai project"`. Scripts start child processes with argument arrays and `cwd`, never with shell strings built from paths.

### 1. Verify the Backup and write the Release_Record (R1, R28.5, R28.6)

`node scripts/release/backup.mjs` reads the Backup and the project, writes only `backups/release-3d-<UTC YYYYMMDD-HHMMSS>/` and a temporary folder, and never copies the local `dist/`:

1. Verify the Backup's `SHA256SUMS`: every entry except `./SHA256SUMS` (the manifest lists its own file, so that entry can never match) must hash correctly; name every changed or missing file (R1.3).
2. Fetch `https://d2vi9rrz7c2cd8.cloudfront.net/`, parse the entry names, and compare them with the Backup's `site/index.html` and with the `index.html` inside the site asset of the Backup's assembly (the `DeploySite/Asset1` entry of `NexoraStack.assets.json`). All three must be `assets/index-DmxHjaOc.js` and `assets/index-BM-B-gH6.css`; otherwise print all three lists and exit with code 3 (R1.4, R1.5).
3. Record whether `infra/cdk.out` is still identical to the Backup's `cdk.out/` (information only; the rollback uses the Backup's copy).
4. Copy the Backup's `cdk.out/` to `mktemp -d`, make the copy writable, and run `npx cdk ls --app "<tmp>/cdk.out"` with `infra/` as the working directory; the output must list `NexoraStack` (R28.5).
5. Create the Release_Record (refuse if it exists): `BACKUP-INFO.json`, `ROLLBACK.md` (template in step 8), `live-index.html.txt` and `SHA256SUMS`; then `chmod -R a-w` (R1.6, R1.7).

`node scripts/release/verify-backup.mjs` re-checks the Backup and the newest Release_Record at any time (an explicit path can be passed); the gates run it after the build, and the release runs it again after the deploy.

### 2. Install

`npm install -D playwright-core fast-check` only after step 1 passed (R1.1). `three` is already installed.

### 3. Gates (R24)

`node scripts/release/gates.mjs` runs, in order, and stops at the first failure (R24.5):

1. `node_modules/.bin/oxlint src api scripts`: 0 errors and at most 15 warnings (R24.1).
2. `node --test "scripts/unit/**/*.test.mjs"` (R24.6).
3. `npx vite build` (R24.2).
4. `node scripts/check-bundle.mjs` (R24.3).
5. `node scripts/release/verify-backup.mjs`.
6. Package check: `playwright-core` and `fast-check` only in `devDependencies`, `three` in `dependencies` (R25.2).
7. `node scripts/smoke/run.mjs` (R24.4).
8. `node scripts/release/backend-check.mjs` (step 4).

The runner prints step, result and duration. It never runs `npm run deploy`.

### 4. Frontend-only check (R26.1 to R26.4, R26.6, R26.7)

`scripts/release/backend-check.mjs`:

1. Contract (R26.1, R26.2): start the Local_Test_Server, drive the real `/register` page in headless Chrome, record the send, verify and register requests and responses, and run `checkSignupContract(records)`: send has `action: "send"`, `channel: "email"`, `email`, `purpose: "register"`; verify has `action: "verify"`, `channel: "email"`, `email`, a 6-digit `code`, and its response has `verificationToken`; register has `email`, `password` and `emailToken` equal to that token, and succeeds. Every missing or renamed field is named.
2. `api/` unchanged (R26.3): `compareTrees("api", "<Backup>/source/api")` reports every changed, missing and added file.
3. Live markers (R26.4): read the API bundle from the Backup's assembly (`ApiFunction/Code` in `NexoraStack.assets.json`), confirm that `lambda/NexoraStack-ApiFunction…zip` matches its `.sha256` file (base64 SHA-256, verified against the live CodeSha256 when the Backup was taken), and check the four marker patterns of design §9. The same markers are checked in the local `api/` source.
4. Offline synthesis (R26.6): run `node bin/app.js` in `infra/` with `CDK_OUTDIR=<mktemp -d>`, `CDK_DEFAULT_REGION=ap-south-1`, every `AWS_*` variable removed and the credential and config files set to `/dev/null`, so the app cannot reach AWS. Compare the `ApiFunction/Code` and `WorkerFunction/Code` asset hashes in the new `NexoraStack.assets.json` with the Backup's (`628436fd…` and `1383604…`). The `DeploySite/Asset1` hash is expected to change (new frontend) and is reported. Template differences outside asset hashes are printed for information.
5. Any failure, or a step that cannot run, exits non-zero and names the step (R26.7).

### 5. Report and confirmation (R26.5)

The implementer sends the user, in plain words: the release ships the frontend only (new entry names from `dist/index.html` and the 3D_Chunk name; `api/` identical; Lambda asset hashes unchanged; the backend markers already live); the gate results with the budget numbers; the Backup path and the Release_Record path; the path A rollback commands from `ROLLBACK.md`; and the unchanged live facts (the admin account still needs one Email OTP sign-in for System health; live Mobile OTP fails because the Twilio trial expired). Then the implementer asks for "deploy" or "stop" and waits. No deploy and no AWS command run before an explicit "deploy".

### 6. Deploy (R27.1, R27.2)

`cd "/home/rohan/Downloads/newubnatu/newubnatu/ai project" && npm run deploy` with a 30-minute timeout. This release changes no infrastructure and no Lambda code, so `cdk deploy` should only update the site bucket deployment; if it asks for security approval, the implementer stops and asks the user instead of adding `--require-approval never`. On a non-zero exit the output is reported and the Backup and Release_Record stay as they are.

### 7. Live checks (R27.3 to R27.10)

`node scripts/release/live-check.mjs` sends no email or SMS, submits no forms, and creates, moves or deletes nothing; its browser contexts abort every `/api/` request other than `GET` and `POST /api/auth/login`, and an attempt of any other kind fails the check:

1. Poll the Live_Site `index.html` every 15 s for up to 10 minutes until its entry names equal the local `dist/index.html` (R27.3); then confirm it references no 3D_Chunk (R23.4).
2. `GET /api/health` returns 200 with `status: "operational"` (R27.4).
3. In headless Chrome (quiet context): Home, Features, Pricing, About, Contact, `/login` and `/register` load without page errors or the Global_Error_Screen; `/login` shows the tabs "Password", "Email OTP" and "Mobile OTP" and the labels "Work email" and "Password"; `/register` shows "Work email", "Password" and "Continue" (R27.5).
4. `/dashboard` in a fresh context lands on `/login` (R27.6).
5. Home requests the 3D_Chunk; Features requests none (R27.7).
6. `POST /api/auth/register` from Node with an `@example.com` address and a valid password but no `emailToken` must answer 400 "Verify your email with the code we sent first." (R27.10). It creates no account and sends no email; it only bumps the per-IP sign-up rate-limit counter (10 per hour).
7. With `NEXORA_LIVE_EMAIL` and `NEXORA_LIVE_PASSWORD` set: sign in with the password and open the Overview, the Task_Board and the Command_Palette without page errors (R27.8).
8. On any failure: print the failed checks and the path A commands from `ROLLBACK.md`, exit non-zero; the implementer waits for the user's decision (R27.9).

`--expect-rollback` expects `assets/index-DmxHjaOc.js` and `assets/index-BM-B-gH6.css` (R28.3) and skips the 3D_Chunk checks; the other checks stay the same, because the live frontend before this release already has the two-step sign-up and the backend does not change.

### 8. Rollback (R28), only when the user asks

`backup.mjs` writes `ROLLBACK.md` with the real timestamp; every path goes through `shellQuote()` (R28.1):

````markdown
# Rollback for release <ts>

Backup: /home/rohan/nexora-backups/pre3d-20261118-130424 (read-only). Each block sets its own paths.

## A. Redeploy the Backup's cloud assembly (no vite build, no npm run deploy)
```bash
ROOT="/home/rohan/Downloads/newubnatu/newubnatu/ai project"; BK="/home/rohan/nexora-backups/pre3d-20261118-130424"
cd "$BK" && grep -v '  \./SHA256SUMS$' SHA256SUMS | sha256sum -c --quiet -
TMP="$(mktemp -d)" && cp -a "$BK/cdk.out" "$TMP/cdk.out" && chmod -R u+w "$TMP/cdk.out"
cd "$ROOT/infra" && npx cdk deploy --app "$TMP/cdk.out" NexoraStack
cd "$ROOT" && node scripts/release/live-check.mjs --expect-rollback
# The live index.html then references assets/index-DmxHjaOc.js and assets/index-BM-B-gH6.css.
```

## B. If path A fails
Stop, report the error output and wait. Only with the user's explicit approval, restore the live files directly
(possible because this release changes only the frontend):
```bash
BK="/home/rohan/nexora-backups/pre3d-20261118-130424"; BUCKET="$(cat "$BK/site-bucket.txt")"
DIST_ID="$(aws cloudformation describe-stack-resources --region ap-south-1 --stack-name NexoraStack \
  --query "StackResources[?ResourceType=='AWS::CloudFront::Distribution'].PhysicalResourceId" --output text)"
aws s3 sync "$BK/site/" "s3://$BUCKET/" --delete
aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/*"
```

## C. Source rollback (only when asked)
```bash
ROOT="/home/rohan/Downloads/newubnatu/newubnatu/ai project"; BK="/home/rohan/nexora-backups/pre3d-20261118-130424"
STAMP="$(date -u +%Y%m%d-%H%M%S)"; mkdir -p "$ROOT/rollback-aside/$STAMP"
for p in src api public index.html package.json package-lock.json vite.config.js .oxlintrc.json; do
  mv "$ROOT/$p" "$ROOT/rollback-aside/$STAMP/" && cp -a "$BK/source/$p" "$ROOT/$p" && chmod -R u+w "$ROOT/$p"
done
cd "$ROOT" && npm ci
```

## Deleting the Release_Record (only when the user decides to)
```bash
REC="/home/rohan/Downloads/newubnatu/newubnatu/ai project/backups/release-3d-<ts>"
chmod -R u+w "$REC" && rm -rf "$REC"
```
````

Notes:

- Path A works because the Backup's `cdk.out/` is the assembly of the current live deploy; its site asset holds the live entry files and its Lambda assets equal the live code. `--app` on an assembly directory deploys it as it is: no synth, no esbuild, no `vite build` (R28.2). The `BucketDeployment` replaces the site files (prune) and invalidates CloudFront.
- Path A leaves the local `src/`, `dist/` and `infra/cdk.out` at the redesign; only the Live_Site changes. Path C is the source rollback (R28.4); it restores the eight items from the Backup's `source/` folder after moving the current ones aside.
- The Backup is never modified or deleted by the Release_Process; the Release_Record stays until the user deletes it (R28.6). No rollback runs without the user's request (R28.7).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Each property is one property-based test in `scripts/unit/` with fast-check (at least 100 runs). Criteria classified as examples, integration or smoke checks are covered by the smoke suite and the release scripts. Property reflection merged the tree comparison of R26.3 into Property 29 (both are "a file-tree check catches every change"), kept the session flag in Property 12 instead of Property 10, and added Properties 37 and 38 for the new smoke-suite criteria.

### Property 1: Tilt stays within bounds and faces the pointer

*For any* card rectangle with positive width and height and *any* pointer position, `tiltFor(rect, x, y)` returns `rx` and `ry` within [−8°, 8°]; `ry` is zero or has the sign of the pointer's horizontal offset from the card centre, and `rx` is zero or has the opposite sign of its vertical offset; a pointer at the centre gives `rx = ry = 0`; and *for any* rectangle with zero width or height the result is `{ rx: 0, ry: 0 }`.

**Validates: Requirements 3.1**

### Property 2: Background parallax follows the scroll and pointer rules

*For any* scroll position y, `scrollShift(y)` equals −min(0.2 · max(y, 0), 120); and *for any* positive viewport size and pointer position, `pointerShift` returns an offset whose length is at most 24 px (plus 0.1 px rounding), with `dx` and `dy` each zero or opposite in sign to the pointer's offset from the viewport centre.

**Validates: Requirements 3.5, 3.6**

### Property 3: The motion engine batches frames, reads before writing, and rests when it must

*For any* sequence of pointer, scroll and resize events delivered to an engine built on a fake window between two animation frames, the engine has at most one frame requested, performs every geometry read of a frame before that frame's first style write, and writes `--tilt-z` as 12px whenever it tilts a card; and *for any* such sequence while Reduced_Motion_Mode is active or the pointer is not fine (or the events are touch events), it leaves no tilt variable set and no non-empty background transform after the next frame.

**Validates: Requirements 3.1, 3.3, 6.1, 23.6, 23.7**

### Property 4: Every Design_System token exists, matches its mirror and meets its bound

*For every* entry in the token table, the `:root` value parsed from `src/index.css` and `src/depth.css` exists, equals the constant in `src/motion/tokens.js` where a mirror exists, and meets its bound: `--primary` is #67e8d2, `--secondary` is #a78bfa, `--tilt-max` ≤ 8deg, `--tilt-lift` ≤ 12px, `--tilt-return` ≤ 300ms, `--flip-ms` ≤ 600ms and equals twice `--flip-half-ms`, `--page-rotate` ≤ 8deg, `--page-ms` ≤ 450ms, `--palette-ms` ≤ 200ms, `--reduced-ms` ≤ 150ms, twice the reduced flip half ≤ 150ms, `--drag-tilt` ≤ 6deg, and each of the three Elevation_Levels has a shadow token and a z-offset token.

**Validates: Requirements 2.1, 2.3, 3.2, 4.3, 5.1, 6.2, 11.10, 15.6**

### Property 5: Text and focus colours keep their contrast over the worst-case glass

*For any* backdrop colour within rgb(60, 110, 120) per channel and *any* point of the glass gradient (panel stops at alpha ≥ 0.9 plus a white highlight of up to 6.5 %), every body-text token reaches at least 4.5:1, every large-text and icon colour at least 3:1, and the focus-ring colour at least 3:1 against the composite and against the page background `#080a14`.

**Validates: Requirements 2.5, 22.2**

### Property 6: Flips swap content only while hidden and finish on the requested value

*For any* sequence of value requests and "half" / "end" timer events applied to `flipReducer`, the shell is inert exactly while the phase is "out", the shown value changes only on a "half" event during "out", each flip passes out → in → idle (or into one more flip when the target changed) in two timer events of h each (h = 280 ms, or 70 ms in Reduced_Motion_Mode), and whenever the phase is idle the shown value equals the most recently requested value.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 6.2**

### Property 7: Count-up always ends on the value the app renders

*For any* string accepted by `parseCount`, prefix + `formatCount(target, decimals, grouped)` + suffix reproduces the string exactly; and *for any* interleaving of animation ticks with foreign writes to the element's text node (using an injected `MutationObserver`), the animation makes no write after the first foreign write, so the element ends with the last value written from outside, or with the original string when there was none.

**Validates: Requirements 20.4**

### Property 8: Page transitions follow path changes only, and the newest one wins

*For any* two URLs, `shouldTransition(pathname(a), pathname(b))` is true exactly when the pathnames differ, so query and hash changes never transition; and *for any* sequence of `run()` calls on the transition controller with elements whose `animate` is stubbed, every earlier animation is cancelled before the next one starts, so at most one animation is running afterwards and it belongs to the newest call.

**Validates: Requirements 5.3, 5.4**

### Property 9: A session is 3D-capable exactly when all four conditions hold

*For any* combination of WebGL 2 availability, reduced-motion state, navigator hints and session failure flag, `is3DCapable` is true exactly when WebGL 2 is available, reduced motion is off, no Low_Power_Signal is present and no failure is recorded; and `hasLowPowerSignal` is true exactly when a reported value crosses its threshold (hardwareConcurrency 1 or 2, deviceMemory above 0 and at most 2, saveData true, effectiveType "slow-2g" or "2g"), while an unreported value never counts.

**Validates: Requirements 6.5, 8.1, 9.3, 19.6**

### Property 10: The frame-rate verdict uses only the first 3 s of visible rendering

*For any* sequence of frame timestamps interleaved with pause events fed to `createFpsCheck`, the verdict is "fail" exactly when the frames counted during the first 3,000 ms of measured (unpaused) time average fewer than 30 per second, time across a pause never counts, the verdict is reached once and never changes, and `onVerdict` is called exactly once.

**Validates: Requirements 10.4**

### Property 11: Rendering runs exactly while visible, resumes at once, and caps the pixel ratio

*For any* sequence of visibility, intersection and stop events applied to `createLoop` with a fake `raf`, a frame is scheduled exactly when the document is visible, the canvas intersects the viewport and the loop is not stopped, and the frame is requested in the same call that makes the loop runnable; and *for any* devicePixelRatio d, `pixelRatioFor(d)` equals min(max(d, 0.5), 2), or 1 when d is missing or 0.

**Validates: Requirements 9.5, 9.6, 9.7, 19.7**

### Property 12: A failing 3D_View falls back once and warns once

*For any* non-empty sequence of failure reasons reported to one `createFailureReporter` instance, `onFail` is called exactly once, exactly one warning is written and it names the first reason, and the session failure flag is written exactly when the first reason is "low-frame-rate", after which `readSessionFailure` reports a failure for the rest of the session.

**Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.6**

### Property 13: The hero scene stays within its layout and motion limits

*For any* time t and *any* pointer position, the hero layout has at least 6 nodes on at least 2 rings with non-zero tilt, every ring colour is "primary" or "secondary", every node's angular speed is at most 2π/20 rad/s with the pointer outside the scene (and lower inside it, because `POINTER_INSIDE_SPEED` < 1), and `heroTurn` returns a combined turn of at most 15°.

**Validates: Requirements 8.2, 8.3, 8.5**

### Property 14: The palette opens and closes only on the right events

*For any* sequence of shortcut presses, trigger activations, Escape presses, backdrop clicks, route changes and runs, each with a modal-open flag, `paletteReducer` is open exactly when the last opening event happened while no Modal was open and no closing event followed it; and *for any* keyboard event, `isPaletteShortcut` is true exactly for key "k" / "K" or code "KeyK" with Meta and without Ctrl on macOS, or Ctrl and without Meta elsewhere, without Alt or Shift, and outside IME composition.

**Validates: Requirements 11.1, 11.3, 11.4, 11.7**

### Property 15: Palette keys move, wrap, run and stay inside the dialog

*For any* result count n ≥ 1, active index i and key event, ArrowDown and ArrowUp give (i + 1) mod n and (i − 1) mod n, Enter runs index i unless IME composition is in progress, a changed `listSignature` resets the active index to 0, and `nextFocusIndex` moves Tab and Shift+Tab to the next and previous tabbable element, wrapping at both ends.

**Validates: Requirements 11.6, 12.4, 12.5, 12.6, 12.7**

### Property 16: Palette search returns only matches, capped and ranked

*For any* data set and non-empty query, every listed page, project, task and agent contains the trimmed, lower-cased query in its lower-cased label; every matching item is listed unless its group already holds 5 results (projects, tasks and agents only); within each group, items whose label starts with the query come before the others and both parts keep source order; and groups appear in the order Pages, Projects, Tasks, Agents, Create.

**Validates: Requirements 13.5, 13.6, 13.7**

### Property 17: The empty query lists pages, Profile and recent projects; Create is always there

*For any* admin flag and loaded data set, the empty-query result lists `palettePages(isAdmin)` (sidebar order, System health exactly when `isAdmin` is true, then Profile), then the 5 most recently updated projects; *for any* query and load state, the Create group is "New project", "New task", "New agent" in that order and comes last; and *for any* query while the loaded data has zero projects, the message "No projects yet. Create your first project to get started." is present.

**Validates: Requirements 13.2, 13.3, 13.4, 13.12**

### Property 18: Palette results carry the required fields, and each state shows the right messages

*For any* project, task and agent, the entry shows the project name and progress percentage, the task title with its project name and status label, or the agent name with its project name and "Paused" exactly when `enabled` is false; *for any* query and load state, the `No results for "<typed text>"` message appears exactly when the data is loaded, the trimmed query is non-empty and no page, project, task or agent matches; while not loaded only the Pages and Create groups are listed; the "No agents yet" hint appears exactly when the loaded data has zero agents; and `announcementFor` states the number of listed page, project, task and agent results (singular for 1), or the "No results" message.

**Validates: Requirements 12.9, 13.8, 13.9, 13.10, 13.11, 13.13**

### Property 19: Search stays fast with 2,000 tasks

*For any* generated workspace with 2,000 tasks, 50 projects and 30 agents and *any* query typed one character at a time, each `searchPalette` call over the prebuilt index returns in under 20 ms in Node.

**Validates: Requirements 13.14**

### Property 20: Every palette action goes to the right place

*For any* page, project, task or agent (including ids with characters that need URL encoding), the entry's route is the page route, `/dashboard/projects/<id>`, `/dashboard/tasks?task=<encoded id>` (and the `task` search parameter decodes back to the id), or `/dashboard/agents/<id>`; every Create entry carries the flow "project", "task" or "agent"; and *for any* n ≥ 0, `createdTaskNotice(n)` is `Task added. <n> automation run(s) started.` when n > 0 and `Task added.` otherwise.

**Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9**

### Property 21: Drags start only after the threshold or the long press

*For any* mouse or pen movement (dx, dy), `exceedsThreshold` is true exactly when the distance exceeds 6 px; and *for any* touch sample sequence processed until the first decision other than "wait", the result is "drag" exactly when every sample before 300 ms stays within 10 px of the start and the press reaches 300 ms, and "scroll" when a sample before 300 ms moves beyond 10 px.

**Validates: Requirements 15.7, 16.3, 16.4**

### Property 22: A drop updates the status only for a different column

*For any* task, column layout and release point, `resolveDropColumn` returns the status of the first column whose rectangle contains the point, or null; `planDrop` returns an update to that status exactly when a column is found and its status differs from the task's status, "none" for the same column, and "cancel" when no column is found.

**Validates: Requirements 15.1, 15.2, 15.3, 15.4, 15.5**

### Property 23: Status updates change one task, revert cleanly and announce the move

*For any* task list, task id and target status, `applyStatus` changes only that task's status and keeps every other field, every other task and the order; applying the previous status afterwards restores the original list; `nextStatus` returns the adjacent status, or null past either end; and `moveAnnouncement` is `<title> moved to <column label>`.

**Validates: Requirements 15.1, 15.8, 15.9, 16.2, 16.5**

### Property 24: Auto-scroll only near an edge, toward it, and never too fast

*For any* pointer position and scroll-area extent, `edgeScrollDelta` is zero when the area is at most 80 px long or the pointer is more than 40 px from both edges, is negative within 40 px of (or beyond) the start edge and positive within 40 px of (or beyond) the end edge, and never exceeds 18 in magnitude.

**Validates: Requirements 15.10**

### Property 25: The orbit model holds exactly the active projects and their agents

*For any* projects and agents lists, `buildOrbitModel` contains exactly the first 50 projects with status "active" and exactly the first 30 agents whose project is among them, gives project nodes the href `/dashboard/projects/<id>` and agent nodes `/dashboard/agents/<id>`, `summaryText` states the node counts, and `legendLinks` yields one link per project node and one per agent node, each agent under its own project.

**Validates: Requirements 17.2, 17.3, 17.4, 17.8, 18.1, 18.2, 18.6**

### Property 26: Orbit nodes encode colour, progress, state and labels correctly

*For any* project, the node colour is its colour value when that value is cyan, violet, amber or blue and cyan otherwise, `colorToken` maps it to the Design_System token, and the progress is clamp(progress, 0, 100); the brightness for a paused agent is at most half the brightness for an active one; and the labels contain the name, progress percentage, task count and agent count for projects, and the name, project name, "Active" or "Paused", run count and the success rate or "No runs yet" for agents.

**Validates: Requirements 17.5, 17.6, 17.7, 18.3, 18.4**

### Property 27: Orbit layout is well formed and rotation respects its limits

*For any* orbit model, every layout position is finite, no two project nodes share a position, and every satellite's 3D offset from its project is at most the satellite radius; and *for any* frame interval dt, `orbitRotationDelta(dt, false)` is between 0 and (2π / 60) · max(dt, 0), and `orbitRotationDelta(dt, true)` is 0.

**Validates: Requirements 17.9, 17.10**

### Property 28: The orbit section state decides what is shown and whether 3D loads

*For any* combination of loading flags, error and projects list, `orbitSectionState` is "error" when there is an error, "loading" while either query loads or projects are missing, "empty" when there are zero active projects, and "map" otherwise; the no-agents hint appears exactly in the map state with zero displayed agents; and `shouldLoad3D(state, capable)` is true exactly in the map state of a 3D_Capable_Session.

**Validates: Requirements 17.1, 17.11, 19.2, 19.3, 19.4, 19.5, 19.6**

### Property 29: File-tree checks catch every change

*For any* file tree, writing a manifest and verifying an identical copy succeeds, also when the manifest lists its own file (the `./SHA256SUMS` entry is skipped) and when the Release_Record metadata files sit at the root; changing one byte of any listed file or deleting it makes verification fail and names that file; in strict mode an unlisted file also fails; and *for any* two trees, `compareTrees` reports exactly the changed, missing and added paths, and nothing for equal trees.

**Validates: Requirements 1.3, 26.3**

### Property 30: Entry assets parse exactly and compare correctly

*For any* generated `index.html` containing module scripts, stylesheet links and modulepreload links in any order and attribute layout, `parseEntryAssets` returns exactly the referenced asset paths; and `compareEntries` reports a difference exactly when the entry JavaScript or CSS file names differ.

**Validates: Requirements 1.4, 1.5, 27.3, 28.3**

### Property 31: The budget check passes exactly when every budget holds

*For any* list of built files with gzip sizes, entry flags and marker flags, `evaluateBudgets` passes exactly when the entry total is at most 170,503 bytes, the total of non-entry JavaScript files with the `WebGLRenderer` marker is at most 256,000 bytes, at least one such file exists, and no entry file carries the marker.

**Validates: Requirements 23.1, 23.2, 23.3, 24.3**

### Property 32: Gates stop at the first failure and never reach deploy early

*For any* sequence of gate outcomes, `runGates` runs the steps in order, runs no step after the first failure, reports the failing step, and marks the release ready for the deploy step only when every gate passed.

**Validates: Requirements 24.5, 26.7, 27.1**

### Property 33: The test server environment can never reach email, SMS, AWS data or Bedrock

*For any* inherited environment, `sanitizeEnv` returns an environment with no `SMTP_*`, `TWILIO_*`, `RESEND_*` or `AZURE_*` variables, no table names, secret id, worker function name, HTTP API id or `BEDROCK_REGION`, AWS keys equal to the placeholder "test-no-access", credential and config files set to `/dev/null`, `AWS_EC2_METADATA_DISABLED` set to "true", NODE_ENV other than "production", and both AI spend limits set to "0"; and `applyEnv(clean)` leaves `process.env` equal to `clean`.

**Validates: Requirements 25.3, 25.4**

### Property 34: The sign-up contract check catches any missing or renamed field

*For any* recorded sequence of sign-up requests and responses, `checkSignupContract` passes exactly when the send request carries `action: "send"`, `channel: "email"`, `email` and `purpose: "register"`, the verify request carries `action: "verify"`, `channel: "email"`, `email` and a 6-digit `code` and its response carries `verificationToken`, and the register request carries `email`, `password` and an `emailToken` equal to that token and succeeds; every missing or renamed field is reported by name.

**Validates: Requirements 26.1, 26.2**

### Property 35: Quoted paths survive the shell unchanged

*For any* path string, including spaces, quotes, dollar signs and backslashes, `shellQuote(path)` passed through `sh -c 'printf %s …'` prints the original path unchanged; and every path containing a space in the rendered `ROLLBACK.md` commands appears quoted.

**Validates: Requirements 28.1**

### Property 36: An Email OTP login marks an unverified email as verified, and nothing else does (regression)

*For any* existing email account without `emailVerifiedAt`, a successful Email OTP verification with purpose "login" against the local `api/` sets `emailVerifiedAt` and, for an address on ADMIN_EMAILS, makes `isAdmin` true; a wrong code, an SMS login or a password login leaves the field unset; and an existing `emailVerifiedAt` value, the password hash and `createdAt` never change.

**Validates: Requirements 21.6, 26.4**

### Property 37: The smoke runner keeps going and fails exactly on required failures

*For any* list of check modules with outcomes pass, fail, throw, timeout or missing file (each module required or optional), the runner runs every present module exactly once with a new context, continues after every failure, reports missing optional modules as skipped, and exits non-zero exactly when a required module failed, threw, timed out or is missing.

**Validates: Requirements 25.20**

### Property 38: Console errors fail a check unless the check declared them

*For any* list of console messages (type and text) and *any* declared allowlist of patterns, the console guard fails the check exactly when some message of type "error" matches no allowlist pattern; warnings and other types never fail it.

**Validates: Requirements 25.21**

## Requirements Traceability

| Requirement | Design sections | Verification |
|---|---|---|
| R1 Backup and Release_Record | D13, Release Process 1 | Properties 29, 30; `backup.mjs`, `verify-backup.mjs`, rollback example tests |
| R2 Brand and refresh | 1, 8 | Properties 4, 5; `public.mjs`, `dashboardPages.mjs` |
| R3 Depth, tilt, parallax | 2.2 | Properties 1 to 3; `motion.mjs` (optional), `mobile.mjs`, `reducedMotion.mjs` |
| R4 Flips | 2.4 | Property 6; `public.mjs`, `signup.mjs` |
| R5 Page transitions | 2.5, 3 | Property 8; `dashboardPages.mjs` |
| R6 Reduced motion | 2.6, 4.1 | Properties 3, 6, 9; `reducedMotion.mjs` (including R6.8) |
| R7 Touch and small screens | 2.7 | `mobile.mjs`, `public.mjs` |
| R8, R9 Hero scene | 4.1 to 4.4 | Properties 9, 11, 13; `hero3d.mjs`, `hero3dRuntime.mjs` (optional) |
| R10 3D failures | 4.2, 4.3, Error Handling | Properties 10, 12; `hero3d.mjs` |
| R11 to R14 Command_Palette | 5 | Properties 14 to 20; `palette.mjs`, `dashboardEmpty.mjs`, `perf.mjs` (optional) |
| R15, R16 Drag-and-drop | 6 | Properties 21 to 24; `kanban.mjs`, `mobile.mjs` |
| R17 to R19 Orbit_Map | 7 | Properties 25 to 28; `orbit.mjs`, `dashboardEmpty.mjs` |
| R20 Real data and marketing copy | 2.3, 7, 8 | Property 7; `public.mjs`, `orbit.mjs` |
| R21 Existing flows | 2.4, 5, 6, 8, 9 | Property 36 (optional); `signup.mjs`, `dashboardPages.mjs`, `palette.mjs`, `kanban.mjs`, `signout.mjs`; manual checklist for Bedrock flows |
| R22 Accessibility | 1.4, 5.3, 6, 7, 8 | Property 5; accessible-name sweep; keyboard flows in the smoke checks |
| R23 Performance | 1.3 (D12), 2.2, Performance Budgets | Properties 3, 31; `check-bundle.mjs`; CLS in `hero3d.mjs`, `dashboardEmpty.mjs`, `orbit.mjs` |
| R24 Local gates | Release Process 3 | Property 32; `gates.mjs` |
| R25 Smoke suite | Testing Strategy, D11 | Properties 33, 37, 38; `scripts/smoke/` |
| R26 Frontend-only check | 9, Release Process 4, 5 | Properties 29, 32, 34; `backend-check.mjs`; marker example tests |
| R27 Deploy and live checks | Release Process 6, 7 | Property 30; `live-check.mjs` |
| R28 Rollback | D6, Release Process 8 | Properties 30, 35; `ROLLBACK.md` example tests; `cdk ls` in `backup.mjs` |
