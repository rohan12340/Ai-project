# Implementation Plan: 3D UI Refresh

## Overview

Most of the 3D frontend already exists locally (design section "Implementation status"), and the live backend already has every sign-up and admin change, so this plan starts from that state and ships a frontend-only release. It first verifies the existing Backup of the live version (`/home/rohan/nexora-backups/pre3d-20261118-130424`) and writes a read-only Release_Record with the rollback steps. Next it installs the test tooling and prepares the pure modules for Node tests. Then it works area by area: verify the implemented code against the requirements, fix the listed gaps, and add the property and unit tests from the design. It then builds the smoke suite (reliable under software WebGL, design D11), the gate runner, the frontend-only check and the live check, runs every gate, and stops at a confirmation gate until the user replies "deploy". The deploy and the live checks follow. The rollback runs only when the user asks.

Every command runs from the project root, and the path contains a space, so always quote it: `cd "/home/rohan/Downloads/newubnatu/newubnatu/ai project"`. "The Backup" is `/home/rohan/nexora-backups/pre3d-20261118-130424` (read-only, outside the project). "The Release_Record" is the `backups/release-3d-<ts>/` folder created in task 1.3. References such as "design §4.3" point to sections of design.md. "Verify" means: check the existing code against the listed requirements and design section, fix every gap found, and keep behaviour that already meets them.

## Tasks

- [x] 1. Verify the Backup and write the Release_Record
  - [x] 1.1 Write the release helper libraries in `scripts/release/lib/` (Node built-ins only)
    - `manifest.mjs`: SHA-256 file hashing; read and write GNU `sha256sum` manifests (sorted, `./`-relative paths, paths with a backslash or newline rejected); `verifyManifest(root, text, { skip, strict })` names every changed and missing file, ignores the entries in `skip` (the Backup's own `./SHA256SUMS` entry, which can never match), and in strict mode also names every unlisted file except the manifest itself; `compareTrees(a, b)` returns the changed, missing and added paths
    - `entry.mjs`: `parseEntryAssets(html)` returns the module script, stylesheet and modulepreload paths in any order and attribute layout; `compareEntries(a, b)` reports a difference when the entry JS or CSS names differ
    - `shell.mjs`: `shellQuote(path)` for POSIX shells
    - `rollback.mjs`: `renderRollback({ ts, root, backup })` renders `ROLLBACK.md` from the template in design Release Process step 8: path A (`cdk deploy --app` on a writable temporary copy of the Backup's `cdk.out/`, the manifest check that skips the self entry, then `live-check.mjs --expect-rollback`; no `vite build`, no `npm run deploy`), path B (stop and report; the S3 restore only with the user's approval), path C (source rollback of the eight items from the Backup's `source/`), and the Release_Record deletion block; every path goes through `shellQuote`
    - Import no npm packages: nothing new is installed before task 1.3 passes
    - _Requirements: 1.3, 1.4, 1.6, 26.3, 28.1, 28.2, 28.4_

  - [x] 1.2 Write `scripts/release/backup.mjs` and `scripts/release/verify-backup.mjs`
    - `backup.mjs` follows design Release Process step 1, items 1 to 5: verify the Backup's `SHA256SUMS` with the self entry skipped; fetch the Live_Site `index.html` and compare its entry names with the Backup's `site/index.html` and with the `index.html` inside the `DeploySite/Asset1` asset of the Backup's `cdk.out/NexoraStack.assets.json`, exiting with code 3 and printing all three lists on any difference; record whether `infra/cdk.out` still equals the Backup's `cdk.out/`
    - Copy the Backup's `cdk.out/` to a `mktemp -d` folder, make the copy writable, and run `npx cdk ls --app "<tmp>/cdk.out"` with `infra/` as the working directory (CLI from `infra/node_modules`, nothing installed); the output must list `NexoraStack`
    - Create `backups/release-3d-<UTC YYYYMMDD-HHMMSS>/` (refuse if it exists) with `BACKUP-INFO.json` (fields in design Data Models, including `localDistEntry` marked `live: false`), `ROLLBACK.md`, `live-index.html.txt` (the fetched live `index.html`; the `.txt` suffix keeps it away from Vite's HTML scanner) and a `SHA256SUMS` of those three files; then `chmod -R a-w`. Never copy the local `dist/`, never write to the Backup, and write nothing outside the Release_Record and the temporary folder
    - `verify-backup.mjs [<record dir>]` re-checks the Backup (self entry skipped) and the newest or the given Release_Record (strict mode) and exits non-zero, naming each bad file
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 28.5, 28.6_

  - [x] 1.3 Run the Backup verification and write the Release_Record; stop on any difference
    - Run `node scripts/release/backup.mjs` from the quoted project root before installing any package and before any command that writes `infra/cdk.out`
    - Run `node scripts/release/verify-backup.mjs`; inside the Release_Record also run `sha256sum -c --quiet SHA256SUMS`
    - Confirm the report: Backup manifest OK with only the self entry skipped; live, Backup `site/` and assembly site asset all reference `assets/index-DmxHjaOc.js` and `assets/index-BM-B-gH6.css`; `cdk ls` listed `NexoraStack`
    - Record the current lint result of `node_modules/.bin/oxlint src api scripts` (expected 0 errors and 14 warnings; the gate allows at most 15)
    - STOP if `backup.mjs` exits with code 3 or any check fails: report the difference or the failure to the user and wait for instructions before installing any package or changing any project file
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.7, 28.5_

- [x] 2. Install the test tooling and prepare the code for Node tests
  - [x] 2.1 Install `playwright-core` and `fast-check` and add the npm scripts
    - Only after task 1.3 passed: `npm install -D playwright-core fast-check`; `three` is already a dependency
    - Add `"test:unit": "node --test \"scripts/unit/**/*.test.mjs\""`, `"test:smoke": "node scripts/smoke/run.mjs"`, `"check:bundle": "node scripts/check-bundle.mjs"`, `"release:backup": "node scripts/release/backup.mjs"`, `"release:gates": "node scripts/release/gates.mjs"` and `"release:live-check": "node scripts/release/live-check.mjs"`; leave `dev`, `build`, `lint`, `preview` and `deploy` unchanged
    - No test tooling in `dependencies`; framer-motion stays installed and unimported
    - _Requirements: 1.1, 24.6, 25.1, 25.2_

  - [x] 2.2 Extract the pure budget logic from `scripts/check-bundle.mjs`
    - `scripts/release/lib/budgets.mjs`: `evaluateBudgets({ files })` with the rules of design Performance Budgets (entry at most 170,503 bytes, 3D_Chunks at most 256,000 bytes, at least one 3D_Chunk, no `WebGLRenderer` marker in an entry file), and `collectBundleFiles(distDir)` that finds the entry files with `parseEntryAssets`, flags non-entry JavaScript files containing `WebGLRenderer` as 3D_Chunks, and measures each file with `gzip -9 -c` spawned with an argument array (zlib level 9 only as a labelled fallback)
    - `check-bundle.mjs` imports these helpers, keeps its table output and exit codes, and runs nothing at import time except its own main block
    - `vite.config.js` stays unchanged (design D14)
    - _Requirements: 23.1, 23.2, 23.3, 24.3_

  - [x] 2.3 Add `.js` extensions to the relative imports of the pure modules
    - In every module that a unit test imports, write relative imports with the `.js` extension (design D15): `src/motion/{prefs,usePrefs,tokens,engine,countUp,reveal,routeTransition}.js`, `src/lib/{capability3d,heroModel,orbitModel}.js`, `src/palette/{search,shortcut}.js`, `src/pages/dashboard/{boardDrag,taskStatus}.js`, `src/layouts/navItems.js`; change nothing else
    - Confirm that `node --input-type=module -e 'await import("./src/lib/capability3d.js")'` and the same for each listed module succeed, and that `npx vite build` still passes
    - _Requirements: 24.6_

  - [x] 2.4 Write property test for file-tree checks
    - **Property 29: File-tree checks catch every change**
    - **Validates: Requirements 1.3, 26.3**
    - `scripts/unit/manifest.test.mjs`, on temporary directories; include a manifest that lists its own file

  - [x] 2.5 Write property test for entry asset parsing
    - **Property 30: Entry assets parse exactly and compare correctly**
    - **Validates: Requirements 1.4, 1.5, 27.3, 28.3**
    - `scripts/unit/entry.test.mjs`

  - [x] 2.6 Write property test for shell quoting
    - **Property 35: Quoted paths survive the shell unchanged**
    - **Validates: Requirements 28.1**
    - `scripts/unit/shell.test.mjs`: run `shellQuote(path)` through `sh -c 'printf %s …'`; check that every path containing a space in the rendered `ROLLBACK.md` commands is quoted

  - [x] 2.7 Write unit tests for the rendered `ROLLBACK.md` and the Release_Record contents
    - `scripts/unit/rollback.test.mjs`: path A contains `grep -v '  \./SHA256SUMS$'`, `chmod -R u+w` on the temporary copy, `cdk deploy --app`, `live-check.mjs --expect-rollback` and the expected names `assets/index-DmxHjaOc.js` / `assets/index-BM-B-gH6.css`, and contains neither `vite build` nor `npm run deploy`; path B runs no command before the approval note; path C restores exactly `src api public index.html package.json package-lock.json vite.config.js .oxlintrc.json` from `source/` after moving them aside and never calls `npm run deploy`
    - The Release_Record file list holds `BACKUP-INFO.json`, `ROLLBACK.md`, `live-index.html.txt` and `SHA256SUMS` only, and no `dist/` path
    - _Requirements: 1.6, 1.7, 28.1, 28.2, 28.4_

  - [x] 2.8 Write property test for the budget check
    - **Property 31: The budget check passes exactly when every budget holds**
    - **Validates: Requirements 23.1, 23.2, 23.3, 24.3**
    - `scripts/unit/budgets.test.mjs`

- [x] 3. Verify and fix the Design_System
  - [x] 3.1 Verify the tokens, Elevation_Levels, focus ring and contrast in `src/depth.css` and `src/index.css`
    - Add the missing `:root` tokens from design §1.1 (`--elev-surface-z`, `--elev-raised-z`, `--page-rotate`, `--flip-ms`); keep `--primary: #67e8d2` and `--secondary: #a78bfa` in `index.css`
    - Make `src/motion/tokens.js` mirror every numeric token, and make `PAGE_ENTER` in `routeTransition.js` use the `--perspective` value (1100px) and `--page-rotate` (5deg)
    - Check the Elevation_Level selectors against the design §1.2 table, with no resting `translateZ`; check the 2 px focus ring, `.form-input:focus-visible` and `.route-stage:focus`; check `--text-muted: #95a0b8` and the glass stops at alpha .9
    - `src/main.jsx` keeps the `./depth.css` import after `./dynamic.css`, and its crash-screen handlers stay unchanged
    - _Requirements: 2.1, 2.3, 2.4, 2.5, 22.2_

  - [x] 3.2 Apply D12: remove `backdrop-filter` from raised-level panels inside page content
    - Remove `backdrop-filter` from `.glass-panel` and the other raised-level card and panel rules in `src/index.css`, `src/dynamic.css` and `src/depth.css`; keep it on `.top-nav`, `.app-topbar`, the mobile `.sidebar`, `.modal-backdrop` and `.palette-backdrop` (design §1.3)
    - Keep the panel gradient stops at alpha ≥ 0.9 so the contrast analysis still holds, and keep the visible look of cards otherwise unchanged
    - _Requirements: 2.4, 2.5, 8.1, 10.4_

  - [ ]* 3.3 Write property test for the tokens
    - **Property 4: Every Design_System token exists, matches its mirror and meets its bound**
    - **Validates: Requirements 2.1, 2.3, 3.2, 4.3, 5.1, 6.2, 11.10, 15.6**
    - `scripts/unit/tokens.test.mjs` parses `src/index.css` and `src/depth.css`

  - [ ]* 3.4 Write property test for contrast
    - **Property 5: Text and focus colours keep their contrast over the worst-case glass**
    - **Validates: Requirements 2.5, 22.2**
    - `scripts/unit/contrast.test.mjs`, with WCAG relative luminance and alpha compositing in `scripts/unit/lib/contrast.mjs`

- [x] 4. Verify and fix the Motion_System core
  - [x] 4.1 Verify `prefs.js`, `usePrefs.js`, `engine.js`, `countUp.js`, `reveal.js` and `DynamicEnhancer.jsx`
    - Engine (design §2.2): one frame per batch, reads before writes, `--tilt-z: 12px`, tilt and pointer Parallax only for fine pointers with `pointerType` "mouse" or "pen", scroll Parallax whenever motion is not reduced, everything cleared on the next frame after a switch to reduced motion or a non-fine pointer
    - CSS: the tilt rule block inside `@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)` with the `--tilt-return` transition, the keyboard-focus lift without rotation, `console-float` on `translate`, the scan line on `transform`, `GlowOrbs` layers `aria-hidden`
    - Make `animateCount` accept an injected `MutationObserver` and `createRevealController` accept injected `IntersectionObserver` and `MutationObserver` (defaults: the globals), so Node tests can run them; reveal marks only elements whose top starts below the viewport, and in Reduced_Motion_Mode marks nothing pending and cancels counters
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 6.1, 6.3, 6.4, 20.4, 22.4, 23.5, 23.6, 23.7_

  - [ ]* 4.2 Write property test for tilt geometry
    - **Property 1: Tilt stays within bounds and faces the pointer**
    - **Validates: Requirements 3.1**
    - `scripts/unit/tilt.test.mjs`

  - [ ]* 4.3 Write property test for parallax
    - **Property 2: Background parallax follows the scroll and pointer rules**
    - **Validates: Requirements 3.5, 3.6**
    - `scripts/unit/parallax.test.mjs`

  - [ ]* 4.4 Write property test for the engine's frame batching
    - **Property 3: The motion engine batches frames, reads before writing, and rests when it must**
    - **Validates: Requirements 3.1, 3.3, 6.1, 23.6, 23.7**
    - `scripts/unit/engine.test.mjs`, with a fake window (manual `requestAnimationFrame` queue) and elements that record `getBoundingClientRect` and style calls in order

  - [ ]* 4.5 Write property test for count-up
    - **Property 7: Count-up always ends on the value the app renders**
    - **Validates: Requirements 20.4**
    - `scripts/unit/countUp.test.mjs`; also add the unit example for the reduced-motion reveal path: nothing is marked pending and numbers keep their final text (Requirement 6.4)

- [ ] 5. Verify and fix Flips, page transitions and overlays
  - [x] 5.1 Extract `flipReducer` into `src/motion/flip.js` and verify the Pricing and sign-up flips
    - `flipReducer` from design §2.4; `useFlip(value)` dispatches "request" during render when the value changes and runs one "half" or "end" timer of 280 ms (70 ms in Reduced_Motion_Mode) per phase, returning `{ shown, phase, shellProps }` with `inert` exactly while the phase is "out"; a request during "in" only retargets
    - Pricing (`PublicPages.jsx`): tabs on `billing`, prices from `flip.shown`, focus stays on the selected tab. Sign-up (`AuthPage.jsx`): focus moves to "Verification code" when the code step shows and to "Work email" when it returns; the step labels, buttons and the `emailToken` request stay unchanged
    - `depth.css`: `[data-flip]` rotations inside `perspective(var(--perspective))`, transform only, and the 70 ms opacity fades under the reduced-motion kill switch
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 6.2, 21.1, 21.3, 23.5_

  - [ ]* 5.2 Write property test for flips
    - **Property 6: Flips swap content only while hidden and finish on the requested value**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 6.2**
    - `scripts/unit/flip.test.mjs`

  - [ ] 5.3 Verify the page transition and the portaled overlays
    - `RouteStage` (design §2.5): `#page-content` with `tabIndex={-1}`, pathname-only trigger, first render skipped, `PAGE_ENTER` 420 ms or `FADE_IN` 140 ms, previous animation cancelled first, default `fill: "none"`; `PublicLayout` and `DashboardLayout` wrap only the `<Outlet />`, `App.jsx` wraps `NotFoundPage`
    - `overlays.js` and `Modal` (design §3): `registerModal()` on mount, `createPortal(…, document.body)`, unchanged props, markup and Escape listener, overlay entrance with the reduced-motion fade, and the print rule
    - _Requirements: 2.4, 5.1, 5.2, 5.3, 5.4, 5.5, 6.2, 11.4, 21.4_

  - [ ]* 5.4 Write property test for page transitions
    - **Property 8: Page transitions follow path changes only, and the newest one wins**
    - **Validates: Requirements 5.3, 5.4**
    - `scripts/unit/routeTransition.test.mjs`, with stubbed `element.animate`

- [ ] 6. Verify and fix the page-by-page refresh
  - [ ] 6.1 Verify the public pages, the Auth_Pages and the 404 page
    - `Brand` in `PublicLayout`, `AuthPage` and the 404 page; raised top nav; perspective floor; Home feature cards as Tilt_Cards with the glow; marquee kept; About stat band raised with count-up; Contact card raised and form unchanged; Pricing featured card; `.auth-art` depth rings `aria-hidden` and text-free; 404 rings, brand and `overflow: hidden` (design §8)
    - Copy, labels and Marketing_Figures stay exactly as they were; check the sign-in tabs and the sign-up labels and buttons of Requirements 21.1 and 21.2
    - No page-level horizontal overflow from 360 px to 1920 px on these pages
    - _Requirements: 2.2, 2.4, 7.1, 20.3, 20.5, 21.1, 21.2, 22.4_

  - [ ] 6.2 Verify the Dashboard_Shell and the dashboard pages
    - The sidebar renders from `navItems.js` with the same links, labels and order; raised sidebar and top bar, overlay level for the open mobile sidebar, Palette_Trigger before the notifications link; "Open navigation" / "Close navigation" at least 44 × 44 px on coarse pointers; "Sign out", the health chip, the notifications link and the AI usage meter kept; the `/api/health` poll reads the response body
    - Every dashboard page: raised panels and tables, stat, project and agent cards tilt; numbers, names and statuses come from Workspace_API responses; the "Delete rule" and "Disconnect integration" names in `projects.jsx` and names on every other icon-only button and link
    - No page-level horizontal overflow from 360 px to 1920 px on any dashboard page (`.app-shell { overflow-x: clip }`, `min-width: 0`, wrapping)
    - _Requirements: 2.2, 2.4, 7.1, 7.2, 13.2, 20.1, 21.4, 21.5, 21.6, 21.7, 22.3_

- [ ] 7. Checkpoint: foundations and pages
  - Run `node_modules/.bin/oxlint src api scripts` (0 errors, at most 15 warnings), `npm run test:unit`, `npx vite build` (exit code 0) and `node scripts/check-bundle.mjs` (Entry_Bundle within 170,503 bytes, 3D_Chunks within 256,000 bytes)
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 8. Verify and fix the 3D runtime and the Home hero
  - [ ] 8.1 Fix `src/lib/capability3d.js` and verify the rest of the module
    - `hasLowPowerSignal` also returns true for `navigator.connection.effectiveType` "slow-2g" or "2g" (an unreported value never counts)
    - Verify `probeWebGL2` (once per page load, context released, no `failIfMajorPerformanceCaveat`), the session flag `nexora-3d-disabled` with storage errors caught, `is3DCapable`, `use3DCapability` (re-renders on reduced-motion changes and after `writeSessionFailure`), and `createFailureReporter` (one warning, the flag on "low-frame-rate", one `onFail`)
    - _Requirements: 6.5, 8.1, 9.3, 10.4, 10.6, 19.6_

  - [ ]* 8.2 Write property test for the capability check
    - **Property 9: A session is 3D-capable exactly when all four conditions hold**
    - **Validates: Requirements 6.5, 8.1, 9.3, 19.6**
    - `scripts/unit/capability.test.mjs`, with a `Map`-backed storage

  - [ ]* 8.3 Write property test for failure handling
    - **Property 12: A failing 3D_View falls back once and warns once**
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.6**
    - `scripts/unit/failureReporter.test.mjs`, with a fake `warn`

  - [ ] 8.4 Extract `src/three/loop.js`, verify `stage.js`, and make the context-loss fallback immediate
    - Move `MAX_DPR`, `pixelRatioFor` and `createFpsCheck` from `stage.js` into `src/three/loop.js` (no three import), add the pure `createLoop({ raf, caf, onTick })` scheduler from design §4.3, and make `createStage` use it for the visibility and intersection logic; behaviour and `data-loop` / `data-fps` values stay the same
    - Verify the lifecycle table of design §4.3: renderer creation inside `try`, pixel ratio ≤ 2, resize scheduling, `webglcontextlost` with `preventDefault()` and `fail("webgl-context-lost")` in the same task, `guard()` around every callback, full `dispose()` with `forceContextLoss()`
    - `depth.css`: `.view3d[data-render-state="static"] .view3d-static { opacity: 1; transition: none; }`, so the Static_View shows in the same frame as a failure; the delayed fade stays only for the loading → running direction
    - _Requirements: 9.5, 9.6, 9.7, 9.8, 10.2, 10.3, 10.4, 10.5, 19.7, 19.8_

  - [ ]* 8.5 Write property test for the frame-rate check
    - **Property 10: The frame-rate verdict uses only the first 3 s of visible rendering**
    - **Validates: Requirements 10.4**
    - `scripts/unit/fps.test.mjs`

  - [ ]* 8.6 Write property test for the render loop and pixel ratio
    - **Property 11: Rendering runs exactly while visible, resumes at once, and caps the pixel ratio**
    - **Validates: Requirements 9.5, 9.6, 9.7, 19.7**
    - `scripts/unit/loop.test.mjs`, with a fake `raf` / `caf`

  - [ ] 8.7 Verify `View3D`, the hero model, the hero scene and the hero stage
    - `View3D` (design §4.2): `data-render-state` static / loading / running, import in an effect after the first paint with a `.catch` reporting `chunk-load-failed`, the `alive` guard, `dispose()` on unmount, one reporter per instance, `SceneBoundary`, host and canvas `aria-hidden` and not focusable, `touch-action: pan-y`
    - Reduced → normal (Requirement 6.8): when reduced motion turns off and the session flag is absent, `View3D` leaves `static` for `loading` in the same render and keeps the Static_View until the first frame; confirm the failure latch applies only to the instance that failed
    - `heroModel.js`, `StaticHeroVisual.jsx`, `heroScene.js`, `scene3d.js` (design §4.4): 10 nodes on 3 tilted rings in `--primary` / `--secondary`, fastest ring 24 s per turn, turn ≤ 15° and hover glow for fine pointers only, no text or numbers, no external textures; only `View3D` imports `scene3d.js`, through `import()`
    - `Landing.jsx` hero stage: fixed heights (580 px; 420 px scene box at ≤ 700 px), photo card with the same image, alt text, chips and caption, headline, text, CTAs and `.hero-proof` figures before the stage in the DOM
    - _Requirements: 6.5, 6.8, 7.3, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 9.1, 9.2, 9.3, 9.4, 9.8, 10.1, 10.5, 10.6, 20.3, 20.5, 22.4, 23.2, 23.4, 23.8_

  - [ ]* 8.8 Write property test for the hero layout and motion limits
    - **Property 13: The hero scene stays within its layout and motion limits**
    - **Validates: Requirements 8.2, 8.3, 8.5**
    - `scripts/unit/hero.test.mjs`; also add the unit example for `nodeGlow` (Requirement 8.4)

- [ ] 9. Verify and fix the Command_Palette
  - [ ] 9.1 Extract `src/palette/state.js` and fix `isPaletteShortcut`
    - `paletteReducer`, `moveActive`, `keyAction`, `listSignature` and `nextFocusIndex` from design §5.2 as pure functions; `CommandPalette.jsx` uses them for the shortcut, trigger, Escape, backdrop, route and run transitions, the Arrow keys, Enter and the Tab trap, with unchanged behaviour
    - `isPaletteShortcut` also accepts `code === "KeyK"` and returns false while `isComposing` is true or `keyCode` is 229
    - Keep the active-index reset during render when the signature changes (no `setState` in an effect)
    - _Requirements: 11.1, 11.3, 11.4, 11.6, 11.7, 12.4, 12.5, 12.6, 12.7_

  - [ ]* 9.2 Write property test for opening and closing
    - **Property 14: The palette opens and closes only on the right events**
    - **Validates: Requirements 11.1, 11.3, 11.4, 11.7**
    - `scripts/unit/paletteOpen.test.mjs`; also add the `shortcutHint` unit example ("⌘K" and "Ctrl K")

  - [ ]* 9.3 Write property test for the keyboard model
    - **Property 15: Palette keys move, wrap, run and stay inside the dialog**
    - **Validates: Requirements 11.6, 12.4, 12.5, 12.6, 12.7**
    - `scripts/unit/paletteKeys.test.mjs`

  - [ ] 9.4 Fix and verify `src/palette/search.js`
    - Task routes use `encodeURIComponent(t.id)`; add `announcementFor(groups, messages)` that counts page, project, task and agent results (not the Create items, singular for 1) or states the "No results" message; task 9.10 wires it into the live region, so this task changes only `search.js`
    - Verify against design §5.4: lower-cased keys built once, trimmed and lower-cased queries, starts-with first, caps of 5, group order, messages, the Archived tag, "Project" for unknown ids, the typed letter case in the "No results" message, Create always last with "No agents yet" when there are zero agents
    - _Requirements: 12.9, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14, 14.1, 14.2, 14.3, 14.4, 14.8_

  - [ ]* 9.5 Write property test for matching and ranking
    - **Property 16: Palette search returns only matches, capped and ranked**
    - **Validates: Requirements 13.5, 13.6, 13.7**
    - `scripts/unit/paletteSearch.test.mjs`

  - [ ]* 9.6 Write property test for the empty query and the Create group
    - **Property 17: The empty query lists pages, Profile and recent projects; Create is always there**
    - **Validates: Requirements 13.2, 13.3, 13.4, 13.12**
    - `scripts/unit/paletteEmpty.test.mjs`

  - [ ]* 9.7 Write property test for result fields and state messages
    - **Property 18: Palette results carry the required fields, and each state shows the right messages**
    - **Validates: Requirements 12.9, 13.8, 13.9, 13.10, 13.11, 13.13**
    - `scripts/unit/paletteMessages.test.mjs`

  - [ ]* 9.8 Write property test for search speed
    - **Property 19: Search stays fast with 2,000 tasks**
    - **Validates: Requirements 13.14**
    - `scripts/unit/palettePerf.test.mjs`

  - [ ]* 9.9 Write property test for palette actions
    - **Property 20: Every palette action goes to the right place**
    - **Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9**
    - `scripts/unit/paletteActions.test.mjs`; also add the unit example `createdTaskNotice(0)` returning "Task added."

  - [ ] 9.10 Verify the provider, dialog, trigger, Create_Flows and shell wiring
    - Provider (design §5.2): capture-phase `keydown` on `window` with `preventDefault()` on a match, `isModalOpen()` passed in, opener stored, `inert` on `#root` while open and removed before focus returns to the opener or the trigger, close on a pathname change
    - Dialog (design §5.3): portal, roles and names, `aria-activedescendant`, hover and click on options, `scrollIntoView({ block: "nearest" })`, the live region filled from `announcementFor` (task 9.4) 250 ms after the list settles, backdrop `pointerdown`, loading status and error with "Retry" while Pages and Create stay listed, the 180 ms entrance and the 140 ms reduced fade, the full-width sheet with 44 px options at ≤ 700 px
    - Create_Flows (design §5.5): `ProjectForm`, `CreateTaskModal` (active projects) and `AgentForm` (all projects), the zero-project variants, focus back to the opener on cancel, navigation, `notifyDataChanged()` and the `.shell-toast` notice on save, focus to `#page-content` after a navigation; `TaskBoard` reloads when `dataVersion` changes
    - `PaletteTrigger`: "Search", the shortcut hint, the name "Search, open command palette", 44 × 44 px on coarse pointers
    - _Requirements: 2.4, 5.5, 6.2, 7.2, 11.1, 11.2, 11.3, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 12.1, 12.2, 12.3, 12.8, 12.9, 13.1, 13.10, 13.11, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 21.5, 22.1_

- [ ] 10. Verify and fix Task_Board drag-and-drop
  - [ ] 10.1 Verify the pure drag helpers in `boardDrag.js` and `taskStatus.js`
    - Check every helper against design §6: thresholds and constants, `planDrop` results ("cancel", "none", "update"), `touchDecision`, `resolveDropColumn`, `edgeScrollDelta` and `ghostTransform` without rotation in Reduced_Motion_Mode; `ui.jsx` still re-exports `STATUS_LABEL`
    - _Requirements: 6.6, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.10, 16.2, 16.3, 16.4, 16.5_

  - [ ]* 10.2 Write property test for drag start rules
    - **Property 21: Drags start only after the threshold or the long press**
    - **Validates: Requirements 15.7, 16.3, 16.4**
    - `scripts/unit/dragStart.test.mjs`

  - [ ] 10.3 Write property test for drop decisions
    - **Property 22: A drop updates the status only for a different column**
    - **Validates: Requirements 15.1, 15.2, 15.3, 15.4, 15.5**
    - `scripts/unit/drop.test.mjs`

  - [ ] 10.4 Write property test for status updates
    - **Property 23: Status updates change one task, revert cleanly and announce the move**
    - **Validates: Requirements 15.1, 15.8, 15.9, 16.2, 16.5**
    - `scripts/unit/status.test.mjs`

  - [ ]* 10.5 Write property test for auto-scroll
    - **Property 24: Auto-scroll only near an edge, toward it, and never too fast**
    - **Validates: Requirements 15.10**
    - `scripts/unit/autoScroll.test.mjs`

  - [ ] 10.6 Verify the status path, the drag controller and the board styles
    - `useApi` latest-wins; `useAnnouncer` clears for a frame before each message; `TaskBoard.setStatus` and `move` (design §6), with the existing notice texts and the `role="alert"` error
    - `useBoardDrag` (design §6): Pointer Events with the 6 px threshold and pointer capture, the 300 ms / 10 px touch long press with `preventDefault()` only after activation, cancel on Escape, blur, hidden tab, `pointercancel` and `touchcancel` with no request, the swallowed click after a drag, reads before writes in each frame, `data-drop-target`, window and `.kanban` auto-scroll, the portaled `aria-hidden` ghost and `data-drag-source`
    - Board markup and CSS: `<section aria-label="Todo">` and the other columns, "Open <title>", "Move left" / "Move right" on every card at every width and 44 × 44 px on coarse pointers, `touch-action: manipulation`, horizontal board scroll from 701 px to 1100 px, one column per row at ≤ 700 px
    - _Requirements: 6.6, 7.1, 7.2, 7.3, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 21.6, 22.1, 23.5, 23.7_

- [ ] 11. Verify and fix the Orbit_Map
  - [ ] 11.1 Fix `src/lib/orbitModel.js` and verify the model
    - Add `shouldLoad3D(state, capable)`; clamp `dt` in `orbitRotationDelta` to [0, 0.1] s; keep `ORBIT_SPEED` at one turn per 90 s and the singular summary nouns (design open point)
    - Verify against design §7: active projects only (first 50), agents of active projects only (first 30), colour fallback to cyan, progress clamp, `AGENT_BRIGHTNESS`, labels, `layoutOrbit`, `legendLinks`, `dragYaw`; every node, label and count comes from the two API responses
    - _Requirements: 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 18.3, 18.4, 18.5, 18.6, 19.3, 19.4, 19.6, 20.1_

  - [ ]* 11.2 Write property test for the orbit model contents
    - **Property 25: The orbit model holds exactly the active projects and their agents**
    - **Validates: Requirements 17.2, 17.3, 17.4, 17.8, 18.1, 18.2, 18.6**
    - `scripts/unit/orbitModel.test.mjs`

  - [ ]* 11.3 Write property test for node encoding and labels
    - **Property 26: Orbit nodes encode colour, progress, state and labels correctly**
    - **Validates: Requirements 17.5, 17.6, 17.7, 18.3, 18.4**
    - `scripts/unit/orbitEncoding.test.mjs`

  - [ ]* 11.4 Write property test for layout and rotation
    - **Property 27: Orbit layout is well formed and rotation respects its limits**
    - **Validates: Requirements 17.9, 17.10**
    - `scripts/unit/orbitLayout.test.mjs`; also add the unit example for `dragYaw` (Requirement 18.5)

  - [ ]* 11.5 Write property test for the section state
    - **Property 28: The orbit section state decides what is shown and whether 3D loads**
    - **Validates: Requirements 17.1, 17.11, 19.2, 19.3, 19.4, 19.5, 19.6**
    - `scripts/unit/orbitState.test.mjs`

  - [ ] 11.6 Verify `orbitScene.js`, `OrbitMapSection` and the Overview layout
    - `orbit.jsx` uses `shouldLoad3D`; the section, heading, fixed-height box and the four states of design §7; `StaticOrbitView` `aria-hidden`, clickable, not focusable, not animated; the Orbit_Map_List with nested agent links, highlight on focus and hover, and the "Skip orbit map list" link
    - `orbitScene.js`: colours, progress arcs, satellites at their brightness, rotation paused under the pointer, hover label, `highlight(id)`, click under 5 px movement navigates, fine-pointer drag yaw, touch drags left to the browser
    - Overview (`pages.jsx`): order hero strip, stats, Orbit_Map, Copilot, chart and activity, project cards; reserved heights above the fold; the onboarding steps only in the orbit empty state
    - _Requirements: 7.3, 17.1, 17.2, 17.3, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 20.1, 20.2, 22.1, 22.4, 23.8_

- [ ] 12. Enforce the bundle budgets
  - [ ] 12.1 Measure the full build and apply the D8 contingency only if it is needed
    - Run `npx vite build` and `node scripts/check-bundle.mjs`; when both budgets hold and no entry file contains `WebGLRenderer`, change nothing
    - If the Entry_Bundle is over 170,503 bytes, apply the contingency steps of design Performance Budgets in order and re-measure after each; if it is still over, or the 3D_Chunks exceed 256,000 bytes, stop and report the measured sizes to the user
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 24.3_

- [ ] 13. Checkpoint: features and budgets
  - Run `node_modules/.bin/oxlint src api scripts` (0 errors, at most 15 warnings), `npm run test:unit`, `npx vite build` and `node scripts/check-bundle.mjs`
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 14. Local_Test_Server
  - [ ] 14.1 Fix and verify `scripts/test-server.mjs`
    - Export `applyEnv(clean)` (delete every `process.env` key not in `clean`, then assign `clean`) and use it in `startTestServer` before any `api/` import, which stays a dynamic `import()`
    - Support `port: 0` (read the real port from `server.address()`), make 0 the default for programmatic use while the CLI keeps `--port 4199`, and return `{ url, port, close, store }` with `store` from `api/_store.js` for seeding
    - Verify `sanitizeEnv` against design Testing Strategy, the refusal when `smtpConfigured()` is true or any `TWILIO_*` is set, `.env.local` never read, 127.0.0.1 only, no-store caching, the SPA fallback, 404 for missing files and the traversal check
    - _Requirements: 25.3, 25.4_

  - [ ] 14.2 Write property test for the sanitized environment
    - **Property 33: The test server environment can never reach email, SMS, AWS data or Bedrock**
    - **Validates: Requirements 25.3, 25.4**
    - `scripts/unit/testServerEnv.test.mjs`

  - [ ]* 14.3 Write the regression property test for the live D7 block
    - **Property 36: An Email OTP login marks an unverified email as verified, and nothing else does (regression)**
    - **Validates: Requirements 21.6, 26.4**
    - `scripts/unit/otpLogin.test.mjs` applies the sanitized environment with `applyEnv` first, then loads `api/_store.js` and `api/handler.js` with dynamic `import()` and calls `dispatch()` against the in-memory store, with its own `sourceIp` and email in every iteration; `api/` itself is not changed

- [ ] 15. Browser smoke suite, reliable under software WebGL
  - [ ] 15.1 Write the harness `scripts/smoke/run.mjs` and `scripts/smoke/lib/`
    - `run.mjs` builds nothing: it requires `dist/`, finds the 3D_Chunk names with `collectBundleFiles`, generates the suite user, starts the Local_Test_Server in-process on port 0 with `ADMIN_EMAILS` set to that user, runs a WebGL 2 preflight, runs the modules in the order public, hero3d, hero3dRuntime, reducedMotion, motion, signup, dashboardEmpty, palette, orbit, kanban, dashboardPages, mobile, perf, signout, prints a pass/fail/skip table with durations, and exits non-zero on any required failure
    - `lib/runner.mjs`: pure `runChecks(modules, exec)` that gives every module a new context and a 4-minute limit, records a failure, throw or timeout and continues with the next module, shows a missing optional module (hero3dRuntime, motion, perf) as skipped and fails on a missing required one (design D11)
    - `lib/browser.mjs`: `chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })`, the context kinds `reduced`, `quiet` and `full` from design Testing Strategy, desktop 1280 × 800 and mobile 390 × 844 (`isMobile`, `hasTouch`, with an assertion that `(pointer: coarse)` matches), and `open(page, url, readySelector)` with `waitUntil: "load"` (never "networkidle"), a 45 s navigation timeout and a 20 s ready-selector wait
    - `lib/quiet.mjs`: the test-only Quiet_Mode (an init script that pauses every animation from `document.getAnimations()` whose `iterations` is `Infinity`, every 250 ms, and a `* { backdrop-filter: none !important; }` style); it never pauses finite animations
    - `lib/guards.mjs`: fail on `pageerror` and on the "Runtime crash" text; abort and fail on `POST /api/copilot`, `POST /api/agents/*/run`, `POST /api/contact` and `POST /api/reports`; pure `consoleVerdict(messages, allow)` that fails on any console error not matched by the check's allowlist; collect warnings; run the accessible-name sweep of `lib/a11y.mjs` after each page load
    - `lib/metrics.mjs` (CLS through a buffered `layout-shift` observer added with `addInitScript`, running infinite animations, `measureInPage()` helpers that return `performance.now()` deltas from a `MutationObserver`), `lib/touch.mjs` (CDP long press and swipe), `lib/api.mjs` (requests that share the session cookie), `lib/chunks.mjs` (network log against the 3D_Chunk names)
    - The suite creates no automation rules and connects no integrations, so task changes start no agent runs
    - _Requirements: 22.3, 25.1, 25.2, 25.3, 25.4, 25.20, 25.21_

  - [ ]* 15.2 Write property test for the smoke runner
    - **Property 37: The smoke runner keeps going and fails exactly on required failures**
    - **Validates: Requirements 25.20**
    - `scripts/unit/smokeRunner.test.mjs`

  - [ ]* 15.3 Write property test for the console guard
    - **Property 38: Console errors fail a check unless the check declared them**
    - **Validates: Requirements 25.21**
    - `scripts/unit/consoleGuard.test.mjs`

  - [ ] 15.4 Write `scripts/smoke/checks/public.mjs` (reduced context)
    - Home, Features, Pricing, About, Contact, `/login`, `/register`, `/forgot-password` and a 404 URL without page errors; brand; computed `--primary` and `--secondary`; Elevation_Level shadows on sampled sections and cards; Marketing_Figures exact; sign-in tabs and details-step labels; no 3D_Chunk except on Home; pricing Flip result with focus kept on the tab; a 2 px focus outline; decorative layers `aria-hidden` and text-free; no page-level horizontal overflow at 360, 1280 and 1920 px
    - _Requirements: 2.1, 2.2, 2.4, 4.1, 4.6, 7.1, 20.3, 20.5, 21.2, 22.2, 22.4, 25.5, 25.8_

  - [ ] 15.5 Write `scripts/smoke/checks/hero3d.mjs` (quiet context, a new context per sub-check)
    - A fresh Home load requests the 3D_Chunk and shows the canvas or the Static_View; canvas `aria-hidden` and not focusable; headline and CTAs visible while the chunk is held back; a delayed chunk keeps the Static_View in the final box; the reading order matches a reduced-motion load; CLS below 0.1
    - Failure injections, each before the 3 s frame-rate verdict: an aborted chunk (allowlist "Failed to load resource"), a failed context (allowlist "THREE.WebGLRenderer: Error creating WebGL context."), a forced context loss and a throwing draw call; each ends in the Static_View with exactly one `[nexora-3d]` warning naming the reason and no Global_Error_Screen
    - Context loss timing is measured in the page from the `loseContext()` call to `data-render-state="static"` and must be at most 1,000 ms, with the Static_View fully opaque one frame later. If it is longer, find the delay (event delivery, React commit or CSS) and fix it in `stage.js`, `View3D.jsx` or `depth.css` before this task is done
    - _Requirements: 8.1, 8.6, 8.7, 9.1, 9.2, 9.4, 10.1, 10.2, 10.3, 10.5, 10.6, 23.8, 25.6, 25.18, 25.21_

  - [ ]* 15.6 Write `scripts/smoke/checks/hero3dRuntime.mjs` (quiet context)
    - Rendering pauses when the hero is scrolled away and resumes within 200 ms (measured in the page); the canvas pixel ratio stays at or below 2 at device scale factor 3; the WebGL context is released after leaving Home
    - _Requirements: 9.5, 9.6, 9.7, 9.8_

  - [ ] 15.7 Write `scripts/smoke/checks/reducedMotion.mjs` (reduced, then quiet)
    - Reduced context: Home shows the Static_View and requests no 3D_Chunk; no infinite animations run; numbers show their final value at once; Tilt_Cards and background layers stay at rest; toggling the media emulation mid-page applies within 1 s
    - New quiet context: load Home with reduced motion emulated, assert that `sessionStorage["nexora-3d-disabled"]` is absent, switch to no-preference, and measure in the page that `data-render-state` leaves `static` within 1,000 ms while the Static_View stays visible until `running`. If the check fails, fix the cause in `View3D.jsx` or `capability3d.js` before this task is done
    - _Requirements: 6.1, 6.3, 6.4, 6.5, 6.7, 6.8, 25.7_

  - [ ]* 15.8 Write `scripts/smoke/checks/motion.mjs` (full context)
    - Desktop Tilt within 8° and 12 px and back at rest within 300 ms, including `.hero-console`; keyboard focus lifts a card without rotation; parallax offsets at set scroll and pointer positions; animated properties limited to `transform`, `opacity` and `translate`; print the frames per second of Home and the Overview for the record without failing on them
    - _Requirements: 3.1, 3.2, 3.4, 3.5, 3.6, 23.5_

  - [ ] 15.9 Write `scripts/smoke/checks/signup.mjs` (reduced context)
    - `/register` with the suite user: details step, "Continue", the code from the `/api/otp` response appears in the field, focus in "Verification code" after the Flip, the code-step labels and buttons, "Verify and create account" lands on `/dashboard`; store the signed-in storage state in `ctx` for later modules
    - _Requirements: 4.2, 4.5, 21.1, 21.3, 25.9_

  - [ ] 15.10 Write `scripts/smoke/checks/dashboardEmpty.mjs` (reduced context)
    - The new user's Overview shows "No projects to map yet" with "Create a project" and requests no 3D_Chunk; palette "New task" and "New agent" open the create-a-project-first dialogs; CLS below 0.1
    - _Requirements: 14.10, 19.2, 19.3, 23.8, 25.10, 25.18_

  - [ ] 15.11 Write `scripts/smoke/checks/palette.mjs` (reduced context)
    - Ctrl+K from a text field opens the palette with focus in the search field and the default action prevented; typing filters; ArrowDown and Enter navigate; Tab stays inside; Escape closes and restores focus to the opener; the trigger opens it; the shortcut is ignored while a Modal is open; ARIA roles and attributes; a delayed `/api/tasks` shows the loading status with Pages and Create listed
    - Creates a project, a task and an agent through the palette and checks each landing route and the board refresh; a `page.route` rewrite of the `POST /api/tasks` response to `triggeredRuns: 2` checks the notice text; store the created ids in `ctx`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 13.1, 13.10, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 25.11, 25.12_

  - [ ] 15.12 Write `scripts/smoke/checks/orbit.mjs` (quiet for the 3D load, reduced for the rest)
    - In a new quiet context the Overview with data requests the 3D_Chunk; in reduced contexts: the summary line, Orbit_Map_List links for the created project and agent with the right hrefs, focus on a link shows its label, the region "Workspace orbit map", a delayed API keeps the placeholder height, a failed `/api/agents` shows "Retry" (allowlist "Failed to load resource" for that request); CLS of the Overview with data below 0.1
    - _Requirements: 17.1, 17.8, 17.11, 18.6, 18.7, 18.8, 19.1, 19.4, 19.5, 23.8, 25.13, 25.18_

  - [ ] 15.13 Write `scripts/smoke/checks/kanban.mjs` (reduced context)
    - A mouse drag from Todo to Done, then `GET /api/tasks` reads `done`; "Move left" gives `review`; a same-column drop, an outside drop and Escape send no PATCH; ghost style and drop-target attribute present; a forced 500 on PATCH shows the API error and the reloaded column (allowlist for that request); a drag works with search text active; the live region reads `<title> moved to <column name>`; a press without movement opens the task
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 16.2, 16.5, 16.6, 25.14_

  - [ ] 15.14 Write `scripts/smoke/checks/dashboardPages.mjs` (reduced context)
    - Every sidebar page (System health included) and the `/dashboard/team` and `/dashboard/billing` redirects without page errors; no 3D_Chunk outside the Overview; the shell elements; Elevation_Level shadows on panels, the open Modal and the palette; the Modal backdrop equals the viewport during and after a Page_Transition; only `#page-content` animates
    - _Requirements: 2.4, 5.1, 5.2, 5.5, 21.4, 21.5, 25.8, 25.15, 25.17_

  - [ ] 15.15 Write `scripts/smoke/checks/mobile.mjs` (quiet context, 390 × 844, touch)
    - No page-level horizontal scroll on public, auth and dashboard pages; Tilt_Cards at rest; the navigation toggle opens and closes the sidebar; Move buttons visible and at least 44 px; a swipe starting on the hero, the Orbit_Map and a Task_Card scrolls the page; a long-press drag moves a task
    - _Requirements: 3.3, 7.1, 7.2, 7.3, 16.1, 16.3, 16.4, 25.16_

  - [ ]* 15.16 Write `scripts/smoke/checks/perf.mjs` (reduced context)
    - Seeds a second user through `store` with 2,000 tasks; the time from each keystroke to the updated listbox stays under 100 ms (measured in the page)
    - _Requirements: 13.14_

  - [ ] 15.17 Write `scripts/smoke/checks/signout.mjs` (reduced context)
    - "Sign out" ends the session and lands on `/login`
    - _Requirements: 21.7, 25.19_

- [ ] 16. Gate runner, frontend-only check and live check
  - [ ] 16.1 Write the gate runner
    - `scripts/release/lib/gates.mjs`: pure `runGates(steps, exec)` that runs the steps in order, stops at the first failure, names the failing step, and marks the release ready for the deploy step only when every step passed
    - `scripts/release/gates.mjs` runs the eight steps of design Release Process step 3 (lint with 0 errors and at most 15 warnings, unit tests, build, budgets, `verify-backup.mjs`, the package check, the smoke suite, `backend-check.mjs`) with argument arrays and the project root as `cwd`, prints step, result and duration, and never runs `npm run deploy`
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 25.2, 26.7_

  - [ ] 16.2 Write property test for the gate runner
    - **Property 32: Gates stop at the first failure and never reach deploy early**
    - **Validates: Requirements 24.5, 26.7, 27.1**
    - `scripts/unit/gates.test.mjs`

  - [ ] 16.3 Write the frontend-only check `scripts/release/backend-check.mjs`
    - `scripts/release/lib/contract.mjs`: pure `checkSignupContract(records)` that names every missing or renamed field; `scripts/release/lib/markers.mjs`: the four source and bundle patterns of design §9
    - The script follows design Release Process step 4: the contract run on the Local_Test_Server with the real `/register` page; `compareTrees("api", "<Backup>/source/api")`; the live markers in the Backup's `ApiFunction/Code` asset plus the `lambda/` zip against its `.sha256`, and the same markers in the local `api/`; the offline synthesis with `CDK_OUTDIR=<mktemp -d>`, `CDK_DEFAULT_REGION=ap-south-1`, no `AWS_*` variables and `/dev/null` credential files, comparing the `ApiFunction/Code` and `WorkerFunction/Code` asset hashes with the Backup's and reporting the `DeploySite/Asset1` change
    - It prints a summary that task 18.1 reuses and exits non-zero, naming the step, on any failure or on a step that cannot run
    - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.6, 26.7_

  - [ ] 16.4 Write property test for the contract check and the marker examples
    - **Property 34: The sign-up contract check catches any missing or renamed field**
    - **Validates: Requirements 26.1, 26.2**
    - `scripts/unit/contract.test.mjs`; also add unit examples: each marker pattern matches the Backup's API bundle and the local `api/` source, and fails on a copy with one character of the marker changed (Requirement 26.4)

  - [ ] 16.5 Write `scripts/release/live-check.mjs`
    - Follows design Release Process step 7: no email or SMS, no form submits, nothing created, moved or deleted; browser contexts (quiet kind) abort every `/api/` request other than `GET` and `POST /api/auth/login`, and any such attempt fails the check
    - Entry poll every 15 s for up to 10 minutes against the local `dist/index.html`, then no 3D_Chunk in `index.html`; `/api/health` 200 with "operational"; the public pages, `/login` and `/register` without page errors and with the tabs, labels and "Continue"; `/dashboard` lands on `/login`; Home requests the 3D_Chunk and Features none; `POST /api/auth/register` without `emailToken` answers 400 "Verify your email with the code we sent first."; the optional signed-in checks with `NEXORA_LIVE_EMAIL` and `NEXORA_LIVE_PASSWORD`
    - `--expect-rollback` expects `assets/index-DmxHjaOc.js` and `assets/index-BM-B-gH6.css` and skips the 3D_Chunk checks; everything else stays the same
    - On failure, prints the failed checks and the path A commands from the Release_Record's `ROLLBACK.md`, and exits non-zero
    - _Requirements: 23.4, 27.3, 27.4, 27.5, 27.6, 27.7, 27.8, 27.9, 27.10, 28.3_

- [ ] 17. Checkpoint: all local quality gates
  - Run `node scripts/release/gates.mjs` from the quoted project root with a command timeout of at least 30 minutes; if the command is cut off, report that instead of treating it as a pass or a failure. All eight gates must pass, including the smoke suite and the frontend-only check
  - If any gate fails, stop before deployment and report the failing checks to the user
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 18. Pre-deploy confirmation gate
  - [ ] 18.1 Report what ships with this deploy, then STOP until the user replies "deploy"
    - Precondition: task 17 passed for the current code. Task 17 is a checkpoint outside the dependency graph, so if no passing run of all eight gates is on record, run task 17 first
    - Send the user, in plain words (design Release Process step 5): the release ships the frontend only, with the new entry names from `dist/index.html` and the 3D_Chunk name; `api/` is identical to the Backup's `source/api/`, the Lambda asset hashes are unchanged, and the backend markers are already live, so no backend change and no D7 decision is needed; the gate results with the budget numbers; the Backup path and the Release_Record path; the path A rollback commands from `ROLLBACK.md`; and the live facts this release does not change (the admin account mugalerohan45@gmail.com still needs one Email OTP sign-in before System health shows; live Mobile OTP fails because the Twilio trial expired)
    - Ask the user to reply "deploy" or "stop", then wait. Run no deploy and no AWS command until the user explicitly replies "deploy"; on "stop" or anything unclear, do not deploy
    - _Requirements: 26.5, 27.1_

- [ ] 19. Deploy and verify the live site
  - [ ] 19.1 Run `npm run deploy`
    - Only after the user replied "deploy" in task 18.1
    - Run `cd "/home/rohan/Downloads/newubnatu/newubnatu/ai project" && npm run deploy` with a command timeout of 30 minutes; if the command is cut off, report that to the user instead of running it again
    - If `cdk deploy` asks for security approval, stop and ask the user; never add `--require-approval never`
    - On a non-zero exit, report the error output, leave the Backup and the Release_Record unchanged, and stop
    - _Requirements: 27.1, 27.2_

  - [ ] 19.2 Run the live checks
    - Run `node scripts/release/live-check.mjs` from the quoted project root with a command timeout of at least 15 minutes
    - Then run `node scripts/release/verify-backup.mjs` to confirm the Backup and the Release_Record are unchanged
    - On any failure, report the failed checks and the path A rollback commands and wait for the user's decision; do not roll back without that decision
    - On success, report the result and leave the Backup and the Release_Record in place until the user deletes them
    - _Requirements: 23.4, 27.3, 27.4, 27.5, 27.6, 27.7, 27.8, 27.9, 27.10, 28.6_

- [ ] 20. Roll back the Live_Site (only when the user asks)
  - Not part of the normal run and not in the dependency graph; `ROLLBACK.md` in the Release_Record holds the exact commands with every path quoted
  - Path A: verify the Backup with the self entry skipped, copy its `cdk.out/` to a `mktemp -d` folder, `chmod -R u+w` the copy, run `npx cdk deploy --app "$TMP/cdk.out" NexoraStack` from `infra/`, then `node scripts/release/live-check.mjs --expect-rollback`, which expects `assets/index-DmxHjaOc.js` and `assets/index-BM-B-gH6.css`; never `vite build` or `npm run deploy`
  - If path A fails: stop, report the error output and wait; path B (S3 restore from the Backup's `site/` and a CloudFront invalidation) runs only with the user's explicit approval
  - Path C, only when the user asks for a source rollback: move the current `src/`, `api/`, `public/`, `index.html`, `package.json`, `package-lock.json`, `vite.config.js` and `.oxlintrc.json` aside, restore them from the Backup's `source/`, `chmod -R u+w` the restored copies, then run `npm ci`
  - Keep the Backup and the Release_Record afterwards
  - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.6, 28.7_

## Notes

- Tasks marked with `*` are optional and can be skipped. The unmarked test tasks stay required: the release-library tests (Properties 29, 30, 31 and 35, and the `ROLLBACK.md` examples), the drag-and-drop status tests (Properties 22 and 23), the test-server environment test (Property 33), the gate runner and contract tests (Properties 32 and 34, with the marker examples), and the core smoke modules. The optional tests are the remaining UI properties, the D7 regression test (Property 36), the smoke-harness properties (37 and 38), and the smoke modules that measure geometry and timing (`hero3dRuntime.mjs`, `motion.mjs`, `perf.mjs`).
- Each test task writes its own file in `scripts/unit/`, so tasks in the same wave never edit the same test file. Unit tests run with `node --test "scripts/unit/**/*.test.mjs"`; the bare-directory form fails on this machine, because Node v24.21.0 treats a directory argument as a test file.
- Each property test runs at least 100 iterations (`fc.assert(property, { numRuns: 100 })`) and starts with the tag comment `// Feature: 3d-ui-refresh, Property <n>: <property text>`. No jsdom or component-test framework is added; component behaviour is checked in real Chrome.
- Lint: 0 errors and at most 15 warnings for `oxlint src api scripts` (14 today). Keep hooks and helpers out of `.jsx` component files (`react/only-export-components`), avoid synchronous `setState` in effects, and avoid impure calls such as `Date.now()` during render.
- `api/`, `infra/`, `vite.config.js` and `.oxlintrc.json` stay unchanged; the frontend-only check (task 16.3) fails if `api/` drifts from the Backup.
- Automated checks never use `npm run dev` or `vite preview` (design D5), because `vite.config.js` copies the SMTP and Twilio settings from `.env.local`. An ad-hoc Local_Test_Server may still be running on port 4199; the smoke suite and the frontend-only check start their own on a free port. The Playwright copy that the ad-hoc run used outside the project is not relied on.
- No automated step sends a Copilot question, runs an agent, sends email or SMS, or writes to the AWS tables, except the deploy and two live-check requests that create nothing: the register request without a code (it only bumps the per-IP sign-up rate-limit counter, which expires after an hour) and, only when the user sets a live test account, the password sign-in. Agent runs, Copilot answers and report AI summaries call Amazon Bedrock and stay outside automated runs (Requirement 21.6).
- The deploy runs only after the user's explicit "deploy" in task 18.1. The rollback (task 20) runs only when the user asks for it.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1", "2.2", "2.3"] },
    { "id": 4, "tasks": ["2.4", "2.5", "2.6", "2.7", "2.8", "3.1"] },
    { "id": 5, "tasks": ["3.2", "3.3"] },
    { "id": 6, "tasks": ["3.4", "4.1"] },
    { "id": 7, "tasks": ["4.2", "4.3", "4.4", "4.5", "5.1"] },
    { "id": 8, "tasks": ["5.2", "5.3"] },
    { "id": 9, "tasks": ["5.4", "6.1"] },
    { "id": 10, "tasks": ["6.2", "8.1"] },
    { "id": 11, "tasks": ["8.2", "8.3", "8.4"] },
    { "id": 12, "tasks": ["8.5", "8.6", "8.7"] },
    { "id": 13, "tasks": ["8.8", "9.1", "9.4", "10.1", "11.1"] },
    { "id": 14, "tasks": ["9.2", "9.3", "9.5", "9.6", "9.7", "9.8", "9.9", "9.10", "10.2", "10.3", "10.4", "10.5", "11.2", "11.3", "11.4", "11.5"] },
    { "id": 15, "tasks": ["10.6"] },
    { "id": 16, "tasks": ["11.6"] },
    { "id": 17, "tasks": ["12.1"] },
    { "id": 18, "tasks": ["14.1", "16.1"] },
    { "id": 19, "tasks": ["14.2", "14.3", "15.1", "16.2"] },
    { "id": 20, "tasks": ["15.2", "15.3", "15.4", "15.5", "15.6", "15.8", "15.9", "15.10", "15.11", "15.12", "15.13", "15.14", "15.15", "15.16", "15.17", "16.3", "16.5"] },
    { "id": 21, "tasks": ["15.7", "16.4"] },
    { "id": 22, "tasks": ["18.1"] },
    { "id": 23, "tasks": ["19.1"] },
    { "id": 24, "tasks": ["19.2"] }
  ]
}
```
