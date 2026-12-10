# Requirements Document

## Introduction

NEXORA/AI is a React 19 and Vite single-page app written in JavaScript (JSX). It has a public marketing site, sign-in and sign-up pages, and a signed-in dashboard that calls a same-origin API in `api/`. The API runs on AWS Lambda behind CloudFront. This feature gives the whole app a 3D look, adds three dashboard features, and ships the result.

The feature covers:

- A visual refresh of every page: Home, Features, Pricing, About, Contact, sign-in, sign-up, forgot password, the 404 page, the dashboard shell and every dashboard page. The teal `#67e8d2` and violet `#a78bfa` palette and the NEXORA brand stay.
- CSS 3D effects across the app: depth, tilting cards, parallax, 3D flips and 3D page transitions. Each effect has a reduced-motion fallback and a touch fallback.
- One interactive WebGL scene in the Home hero: a glowing AI core with orbiting nodes, built with three.js (react-three-fiber allowed). The scene loads on demand and has a static fallback.
- Three dashboard features that use real API data only: a Ctrl+K / Cmd+K command palette, drag-and-drop on the kanban task board, and a 3D orbit map of projects and agents on the Overview.
- A frontend-only release: verification of the existing backup of the live version and a written rollback, local quality gates and smoke tests, a stop for the user's explicit "deploy", `npm run deploy`, and checks on the live site.

### Baseline facts

The live version, measured on 2026-11-18 after the sign-up deploy at about 11:20 UTC and before any 3D work:

- The live site https://d2vi9rrz7c2cd8.cloudfront.net serves an `index.html` that references `assets/index-DmxHjaOc.js` (395,777 bytes; 116,662 bytes with gzip -9) and `assets/index-BM-B-gH6.css` (63,958 bytes; 13,599 bytes with gzip -9). The earlier names `assets/index-ESoPjBYO.js` and `assets/index-DaocLd1J.css` are no longer live. `GET /api/health` returns HTTP 200.
- The live backend (API Lambda last modified 2026-11-18T11:19:58Z) already has the sign-up and admin changes. `POST /api/auth/register` requires `emailToken` and answers HTTP 400 "Verify your email with the code we sent first." without it. A successful code check with a purpose other than "login" returns a one-time `verificationToken` that is valid for 10 minutes (stored as `vtoken:<token>`). Admin access requires `emailVerifiedAt`. Decision D7 is live: a successful Email OTP sign-in sets `emailVerifiedAt` on an existing email account that lacks it and leaves the password and `createdAt` unchanged. The live `/register` page already has the two-step "details" and "code" flow.
- The live data holds one account, mugalerohan45@gmail.com, which is on ADMIN_EMAILS. The account has no `emailVerifiedAt` until it signs in once with Email OTP. The Twilio trial has expired, so live Mobile OTP sign-in fails. This release changes neither.
- `node_modules/.bin/oxlint src api` reported 0 errors and 15 warnings before the 3D work.

The local state when this spec was updated:

- The project is not a git repository.
- Two read-only backups exist outside the project: `/home/rohan/nexora-backups/predeploy-20261118-104112` holds the state before the sign-up deploy and is not used by this release; the Backup `/home/rohan/nexora-backups/pre3d-20261118-130424` holds the current live state, taken right before the 3D work. The Backup's `SHA256SUMS` lists its own file, so `sha256sum -c SHA256SUMS` reports exactly one failure, for `./SHA256SUMS`; every other entry verifies.
- `api/`, `vite.config.js` and `.oxlintrc.json` are byte-identical to the copies in the Backup's `source/` folder. `package.json` differs only by the added `three` dependency. No file under `infra/` outside `node_modules/` and `cdk.out/` changed after the 2026-11-18 deploy. The release therefore ships the frontend only.
- `infra/cdk.out` is identical to the Backup's `cdk.out/`, the cloud assembly of the 2026-11-18 deploy, whose site asset holds the live entry files. The next `cdk synth` or `npm run deploy` overwrites `infra/cdk.out`.
- The local `dist/` was rebuilt from the 3D code (`assets/index-DBF8Qd9H.js`, `assets/index-Dje7M96N.css` and the 3D_Chunk `assets/scene3d-DnhH4xCB.js`) and no longer matches the Live_Site.
- Most of the 3D frontend is implemented locally (design section "Implementation status"). `npx vite build` passes. The last budget check measured an Entry_Bundle of 146,756 bytes and a 3D_Chunk of 136,207 bytes after gzip -9, with no three.js code in the Entry_Bundle. `node_modules/.bin/oxlint src api scripts` reports 0 errors and 14 warnings.
- three 0.187.0 is installed as a dependency. playwright-core and fast-check are not installed. framer-motion is installed but unused. No route is code-split.
- An ad-hoc browser run against the Local_Test_Server (21 checks passed, 23 failed) found these open problems: headless Chrome with `--use-angle=swiftshader` renders the Overview at about 14 frames per second while every infinite CSS animation and `backdrop-filter` is active, and at about 57 with both disabled, which caused cascading `page.goto` timeouts; a forced WebGL context loss took about 4.7 seconds to reach the Static_View; one switch from reduced motion to normal motion did not bring the 3D view back within 1.5 seconds; and three.js writes "THREE.WebGLRenderer: Error creating WebGL context." through `console.error` when context creation fails. The same run found three problems that are already fixed: an unread `/api/health` response body that kept "networkidle" from settling, the Command_Palette focus restore while `#root` was still inert, and the 404 page (brand missing, horizontal overflow at 360 px).
- `src/main.jsx` replaces the whole page with a crash screen on any uncaught error or unhandled promise rejection.
- The local API uses an in-memory store when no DynamoDB table names are set. OTP codes come back in API responses only when SMTP and Twilio are not configured and NODE_ENV is not "production". `.env.local` configures both SMTP and Twilio.

### Assumptions

- The Command_Palette exists on dashboard pages only, because the palette content needs a signed-in session.
- The Orbit_Map shows active projects only. Archived projects and the agents of archived projects are left out.
- 3D flips appear on the Pricing billing switch and on the sign-up step change.
- The Backup is the existing folder `/home/rohan/nexora-backups/pre3d-20261118-130424`. The Release_Record lives in a timestamped folder under `backups/` in the project root.
- The Command_Palette needs no backend change. The palette searches on the client over the existing list endpoints.
- The live checks sign in only when the user provides a live test account through `NEXORA_LIVE_EMAIL` and `NEXORA_LIVE_PASSWORD`.

### Out of scope

- Any change to `api/`, `infra/`, backend behavior, API endpoints or live DynamoDB data. The release is frontend only. Decision D7 is already live and needs no decision.
- Setting `emailVerifiedAt` on live accounts by hand, and repairing live Mobile OTP (expired Twilio trial).
- Changes to marketing copy and marketing figures.
- A focus trap for the existing Modal component.
- TypeScript, a light theme, or a new color palette.

## Glossary

- **NEXORA_App**: The React single-page application in `src/`, built by Vite. The NEXORA_App includes the Public_Site, the Auth_Pages, the 404 page and the Dashboard.
- **Public_Site**: The pages rendered inside `PublicLayout`: Home (`/`), Features (`/features`), Pricing (`/pricing`), About (`/about`) and Contact (`/contact`).
- **Home_Page**: The `LandingPage` component at `/`.
- **Auth_Pages**: The sign-in (`/login`), sign-up (`/register`) and forgot-password (`/forgot-password`) pages rendered by `src/pages/AuthPage.jsx`. Each of these pages is an Auth_Page.
- **Dashboard**: The pages under `/dashboard` rendered inside `DashboardLayout`: Overview, Copilot, Projects, project detail, Tasks, AI agents, agent detail, Analytics, Reports, Activity, Notifications, Integrations, AI usage, Settings, Profile and System health (admins only). Each of these pages is a Dashboard page.
- **Dashboard_Shell**: The sidebar, the mobile top bar and the page top bar of `DashboardLayout`.
- **Overview**: The `DashboardHomePage` component at `/dashboard`.
- **Workspace_API**: The existing same-origin HTTP API under `/api/`, implemented in `api/`.
- **Design_System**: The shared styles in `src/index.css`, `src/dynamic.css` and any stylesheet added by this feature: design tokens, the `--primary` (#67e8d2) and `--secondary` (#a78bfa) colors, glass panels, Elevation_Levels and 3D styling.
- **Elevation_Level**: One of three named depth levels (surface, raised, overlay). Each level is defined by a shadow token and a z-offset token.
- **Motion_System**: The client code and CSS that drive Tilt, Parallax, Flip, Page_Transition, scroll reveal, the pointer-follow card glow (`--mx` / `--my`) and count-up numbers. Today this code lives in `src/components/DynamicEnhancer.jsx` and `src/dynamic.css`.
- **Tilt**: A 3D rotation of a card toward the pointer position while the pointer is over the card.
- **Tilt_Card**: A card that receives Tilt: feature cards (`.feature-card`), price cards (`.price-card`), the Home hero console (`.hero-console`), project cards (`.project-card`), agent cards (`.agent-card`) and stat cards (`.stat-card`). Task cards and chart cards are not Tilt_Cards.
- **Parallax**: Movement of the background layers (aurora orbs and grid overlay) at a different rate from the page content in response to scrolling or pointer movement.
- **Flip**: A 3D rotation of a card around the card's vertical axis that changes the content shown on the card.
- **Page_Transition**: The 3D entrance animation of the page content when the URL path changes.
- **Reduced_Motion_Mode**: The state in which the browser matches the media query `(prefers-reduced-motion: reduce)`.
- **Fine_Pointer_Device**: A device whose primary input matches the media query `(hover: hover) and (pointer: fine)`.
- **Touch_Device**: A device whose primary input matches the media query `(pointer: coarse)`.
- **Low_Power_Signal**: Any of the following: `navigator.hardwareConcurrency` of 2 or less; `navigator.deviceMemory` of 2 or less; `navigator.connection.saveData` set to true; `navigator.connection.effectiveType` of "slow-2g" or "2g". A signal that the browser does not report counts as absent.
- **3D_Capable_Session**: A browser tab session in which a WebGL 2 context can be created, Reduced_Motion_Mode is inactive, no Low_Power_Signal is present, and no 3D_View has failed the frame-rate check of Requirement 10 earlier in the same session.
- **3D_View**: The Hero_Scene or the WebGL view of the Orbit_Map.
- **Static_Hero_Visual**: A non-WebGL, non-animated picture of the AI core and orbits in the Design_System colors that fills the same box as the Hero_Scene.
- **Static_Orbit_View**: A non-WebGL view of the Orbit_Map content with the same projects, agents, labels and links as the Orbit_Map.
- **Static_View**: The Static_Hero_Visual for the Hero_Scene, or the Static_Orbit_View for the Orbit_Map.
- **3D_Chunks**: The lazily loaded JavaScript files that contain three.js, react-three-fiber (if used) and the 3D_View code. Each file is a 3D_Chunk. The Build names the 3D_Chunk `assets/scene3d-<hash>.js`, and every 3D_Chunk contains the string `WebGLRenderer`.
- **Entry_Bundle**: The JavaScript and CSS files that the built `index.html` references directly, including module preload links. Every page loads the Entry_Bundle.
- **Build**: The production output of `npx vite build` in `dist/`.
- **Hero_Scene**: The interactive WebGL scene in the Home_Page hero: a glowing AI core with orbiting nodes.
- **Command_Palette**: The new Dashboard dialog, opened with the Platform_Shortcut, that lists pages, projects, tasks, agents and create actions.
- **Palette_Trigger**: The visible button in the Dashboard_Shell top bar that opens the Command_Palette.
- **Palette_Result**: One selectable option in the Command_Palette result list.
- **Platform_Shortcut**: Cmd+K on macOS, and Ctrl+K on every other platform.
- **Create_Flows**: The existing creation dialogs `ProjectForm` (`src/pages/dashboard/projects.jsx`), `CreateTaskModal` (`src/pages/dashboard/tasks.jsx`) and `AgentForm` (`src/pages/dashboard/agents.jsx`). Each dialog is a Create_Flow dialog.
- **Modal**: The existing dialog component in `src/pages/dashboard/ui.jsx`, used by the Create_Flows and by the task detail dialog.
- **Task_Board**: The `TaskBoard` kanban component in `src/pages/dashboard/tasks.jsx`, with the columns Todo, In progress, Review and Done (statuses `todo`, `in_progress`, `review`, `done`).
- **Task_Card**: One task on the Task_Board, with the "Open <title>" button and the "Move left" and "Move right" buttons.
- **Status_Update_Path**: The existing Task_Board status change: update the Task_Card in local state, send `PATCH /api/tasks/:id` with `{status}`, show the notice `<n> automation run(s) started for "<title>".` when the response has `triggeredRuns` above 0, show the error message when the request fails, then reload the tasks without a loading state.
- **Orbit_Map**: The new Overview section that shows the user's active projects as nodes orbiting a central workspace core, and the agents of each project as satellites of the project node.
- **Orbit_Map_List**: The HTML list of links that presents the projects and agents of the Orbit_Map to keyboard and screen-reader users.
- **Marketing_Figures**: The fixed marketing content on the Home_Page and the About page: the figures "98.2%" (agent accuracy), "24k+" (teams moving faster), "48k" (AI tasks daily), "48k+ tasks / day", "99.95% uptime" and "99.95%" (platform uptime), and the logo band "Trusted by teams building the future" with VERTEX, orbital, LOOPLINE, north/ and ARC.
- **Global_Error_Screen**: The full-page crash screen that `src/main.jsx` renders on an uncaught error or an unhandled promise rejection.
- **Local_Test_Server**: The local server in `scripts/test-server.mjs`, started from the project root, that serves the Build from `dist/` together with the Workspace_API on 127.0.0.1. The server uses the in-memory store, a NODE_ENV other than "production", and empty SMTP and Twilio settings, so that OTP codes come back in API responses.
- **Smoke_Test_Suite**: The automated browser tests in `scripts/smoke/` that drive `/usr/bin/google-chrome` through playwright-core.
- **Release_Process**: The steps that verify the Backup, record the rollback, check, deploy and verify this release, carried out by the implementer.
- **Backup**: The read-only folder `/home/rohan/nexora-backups/pre3d-20261118-130424`, taken from the Live_Site after the 2026-11-18 sign-up deploy and before any 3D work. The Backup holds `lambda/` (the API and worker Lambda zips, verified against the live CodeSha256), `site/` (every file of the live site bucket), `site-bucket.txt`, `cdk.out/` (the cloud assembly of the 2026-11-18 deploy), `source/` (`src/`, `api/`, `public/`, `index.html`, `package.json`, `package-lock.json`, `vite.config.js` and `.oxlintrc.json` as they were before the 3D work) and `SHA256SUMS`.
- **Release_Record**: A read-only folder `backups/release-3d-<UTC timestamp>/` in the project root, written by the Release_Process after the Backup is verified. The Release_Record holds `BACKUP-INFO.json`, the Rollback_Procedure in `ROLLBACK.md`, the Live_Site `index.html` as fetched at that time, and a `SHA256SUMS` manifest of these files. The Release_Record holds no copy of the local `dist/`.
- **Rollback_Procedure**: Written steps stored in the Release_Record that put the frontend and backend of the Backup back on the Live_Site.
- **Live_Site**: https://d2vi9rrz7c2cd8.cloudfront.net.

## Requirements

### Requirement 1: Verify the backup of the live version and record the rollback

**User Story:** As the site owner, I want the existing copy of the live version verified and a written way back saved before the release goes further, so that I can put the old version back if the redesign causes problems.

#### Acceptance Criteria

1. WHEN the Release_Process starts, THE Release_Process SHALL verify the Backup before installing any package, before any command that writes `infra/cdk.out`, and before the deploy.
2. THE Release_Process SHALL keep the Backup and the Release_Record outside `dist/`, `src/`, `api/`, `public/` and `infra/`, so that `npx vite build` and `npm run deploy` leave both unchanged.
3. WHEN the Backup is verified, THE Release_Process SHALL check every file listed in the Backup's `SHA256SUMS` manifest except the manifest's own entry, and report every changed or missing file by name.
4. WHEN the Backup is verified, THE Release_Process SHALL confirm that the Live_Site `index.html`, the Backup's `site/index.html` and the `index.html` inside the site asset of the Backup's cloud assembly all reference `assets/index-DmxHjaOc.js` and `assets/index-BM-B-gH6.css`.
5. IF a Backup file fails the check of criterion 3, or the entry file names of criterion 4 differ, THEN THE Release_Process SHALL report the difference to the user and wait for instructions before installing any package or changing any project file.
6. WHEN the Backup is verified, THE Release_Process SHALL write the Rollback_Procedure and the backup information into the Release_Record and make the Release_Record read-only.
7. THE Release_Record SHALL describe the live frontend with the entry file names read from the Live_Site and from the Backup's `site/` folder, and SHALL hold no copy of the local `dist/`, because the local `dist/` holds the 3D build.

### Requirement 2: Keep the brand and refresh every page

**User Story:** As a visitor or signed-in user, I want every page to share one attractive 3D look in the NEXORA colors, so that the product feels modern and consistent.

#### Acceptance Criteria

1. THE Design_System SHALL keep `--primary` set to #67e8d2 and `--secondary` set to #a78bfa as the accent colors on every page.
2. THE NEXORA_App SHALL show the NEXORA brand mark and the "NEXORA/AI" wordmark in the Public_Site top navigation, on the Auth_Pages and in the Dashboard_Shell sidebar.
3. THE Design_System SHALL define the perspective distance, the maximum Tilt angle, the three Elevation_Levels and the motion durations as CSS custom properties on `:root`.
4. THE NEXORA_App SHALL render page sections at the surface Elevation_Level, cards and panels at the raised Elevation_Level, and Modals, the open mobile sidebar and the Command_Palette at the overlay Elevation_Level on every Public_Site page, every Auth_Page, the 404 page, the Dashboard_Shell and every Dashboard page.
5. THE Design_System SHALL keep body text at a contrast ratio of at least 4.5:1, and large text and icons at a contrast ratio of at least 3:1, against the background directly behind the text or icon, including glass panels over animated layers.

### Requirement 3: Depth, tilt and parallax

**User Story:** As a visitor on a desktop computer, I want cards to tilt toward my pointer and backgrounds to move in layers, so that the interface feels three-dimensional.

#### Acceptance Criteria

1. WHERE the device is a Fine_Pointer_Device, WHEN the pointer moves over a Tilt_Card, THE Motion_System SHALL rotate the Tilt_Card toward the pointer position by at most 8 degrees on each axis and move the Tilt_Card at most 12 px toward the viewer.
2. WHEN the pointer leaves a Tilt_Card, THE Motion_System SHALL return the Tilt_Card to the resting position within 300 ms.
3. WHERE the device is a Touch_Device, THE Motion_System SHALL keep every Tilt_Card at the resting position.
4. WHEN a Tilt_Card or a control inside a Tilt_Card receives keyboard focus, THE Motion_System SHALL move the Tilt_Card toward the viewer by the same distance as on pointer hover, without rotation.
5. WHEN the user scrolls a page, THE Motion_System SHALL shift the background layers upward by 20% of the scroll distance, up to a maximum shift of 120 px.
6. WHERE the device is a Fine_Pointer_Device, WHEN the pointer moves within the viewport, THE Motion_System SHALL shift the background layers by at most 24 px in the direction opposite to the pointer offset from the viewport center.

### Requirement 4: 3D flips

**User Story:** As a visitor, I want cards to flip in 3D when the card content changes, so that the change feels tangible.

#### Acceptance Criteria

1. WHEN the user switches the Pricing billing period between "Monthly" and "Yearly - save 20%", THE Motion_System SHALL apply a Flip to each price card and show the price for the selected billing period when the Flip ends.
2. WHEN the sign-up form moves from the "details" step to the "code" step or back, THE Motion_System SHALL apply a Flip to the sign-up card and show the new step when the Flip ends.
3. THE Motion_System SHALL complete each Flip within 600 ms.
4. WHILE a Flip is running, THE NEXORA_App SHALL hide the outgoing card content from assistive technologies and from keyboard focus.
5. WHEN the sign-up form shows the "code" step, THE Auth_Pages SHALL move keyboard focus to the "Verification code" field.
6. WHEN the Pricing billing period changes, THE Public_Site SHALL keep keyboard focus on the selected billing period tab.

### Requirement 5: 3D page transitions

**User Story:** As a user moving between pages, I want each new page to enter with a short 3D motion, so that navigation feels connected.

#### Acceptance Criteria

1. WHEN the URL path changes, THE Motion_System SHALL move the incoming page content from a start position rotated by at most 8 degrees and set back along the z-axis to the resting position within 450 ms.
2. WHEN the URL path changes within the Dashboard, THE Motion_System SHALL animate only the page content and keep the Dashboard_Shell sidebar and top bar in place.
3. WHEN only the query string or the hash of the URL changes, THE Motion_System SHALL keep the page content in place without a Page_Transition.
4. IF the URL path changes again before a running Page_Transition ends, THEN THE Motion_System SHALL stop the running Page_Transition and start the Page_Transition for the newest page.
5. THE NEXORA_App SHALL display the backdrop of every open Modal and of the Command_Palette across the full viewport, during and after a Page_Transition.

### Requirement 6: Reduced motion

**User Story:** As a user who is sensitive to motion, I want 3D motion to stop when my system asks for reduced motion, so that I can use the app comfortably.

#### Acceptance Criteria

1. WHILE Reduced_Motion_Mode is active, THE Motion_System SHALL keep every Tilt_Card, background layer and page container at the resting position.
2. WHILE Reduced_Motion_Mode is active, THE Motion_System SHALL replace each Flip, Page_Transition and Command_Palette entrance with an opacity change of at most 150 ms.
3. WHILE Reduced_Motion_Mode is active, THE Motion_System SHALL stop every looping decorative animation, including the aurora orbs, the scan line, the marquee, the orbit rings and the pulsing rings.
4. WHILE Reduced_Motion_Mode is active, THE Motion_System SHALL show numbers at the final value without the count-up animation.
5. WHILE Reduced_Motion_Mode is active, THE NEXORA_App SHALL show the Static_View in place of every 3D_View.
6. WHILE Reduced_Motion_Mode is active, THE Task_Board SHALL show a dragged Task_Card without rotation.
7. WHEN Reduced_Motion_Mode turns on or off while a page is open, THE NEXORA_App SHALL apply the new setting within 1 second without a page reload.
8. WHEN Reduced_Motion_Mode turns off while the Home_Page or the Overview with at least one active project is open in a session that is otherwise a 3D_Capable_Session, THE NEXORA_App SHALL start loading the 3D_View within 1 second and keep the Static_View shown until the first 3D frame is drawn.

### Requirement 7: Touch devices and small screens

**User Story:** As a phone or tablet user, I want the redesigned pages to fit my screen and respond to touch, so that I can use every feature away from a desk.

#### Acceptance Criteria

1. WHILE the viewport width is between 360 px and 1920 px, THE NEXORA_App SHALL display every Public_Site page, every Auth_Page, every Dashboard page and the 404 page without page-level horizontal scrolling.
2. WHERE the device is a Touch_Device, THE NEXORA_App SHALL give the Palette_Trigger, the "Move left" and "Move right" buttons, and the "Open navigation" / "Close navigation" toggle a touch target of at least 44 by 44 CSS pixels.
3. WHERE the device is a Touch_Device, THE NEXORA_App SHALL keep vertical page scrolling working when a swipe starts on the Hero_Scene, the Orbit_Map or a Task_Card.

### Requirement 8: Home hero 3D scene

**User Story:** As a visitor on the Home page, I want an interactive 3D AI core in the hero, so that the product makes a strong first impression.

#### Acceptance Criteria

1. WHILE the session is a 3D_Capable_Session, THE Home_Page SHALL render the Hero_Scene in the hero visual area.
2. THE Hero_Scene SHALL show a glowing core at the center and at least 6 nodes orbiting the core on at least 2 tilted rings, in the `--primary` and `--secondary` colors.
3. WHERE the device is a Fine_Pointer_Device, WHILE the pointer moves over the Hero_Scene, THE Hero_Scene SHALL turn the scene toward the pointer by at most 15 degrees.
4. WHERE the device is a Fine_Pointer_Device, WHEN the pointer moves over an orbiting node, THE Hero_Scene SHALL increase the glow of that node.
5. WHILE the pointer is outside the Hero_Scene, THE Hero_Scene SHALL move the orbiting nodes around the core at a rate of at most one revolution per 20 seconds.
6. THE Home_Page SHALL hide the Hero_Scene from assistive technologies and leave the Hero_Scene out of the keyboard tab order.
7. THE Home_Page SHALL keep the hero headline, the supporting text, the call-to-action links and the Marketing_Figures in the same reading order whether the Hero_Scene or the Static_View is shown.

### Requirement 9: Hero scene loading and runtime limits

**User Story:** As a visitor on any device, I want the Home page to load fast and to show a still picture when 3D cannot run, so that the page always works.

#### Acceptance Criteria

1. THE Home_Page SHALL render the hero headline and the call-to-action links without waiting for the 3D_Chunks.
2. WHEN the Home_Page renders in a 3D_Capable_Session, THE Home_Page SHALL load the 3D_Chunks for the Hero_Scene through a dynamic import.
3. WHILE the session is not a 3D_Capable_Session, THE Home_Page SHALL show the Static_View without loading the 3D_Chunks.
4. WHILE the 3D_Chunks for the Hero_Scene are loading, THE Home_Page SHALL show the Static_View in a box with the final size of the Hero_Scene.
5. WHILE the Hero_Scene canvas is entirely outside the viewport or the document is hidden, THE Hero_Scene SHALL pause rendering.
6. WHEN the Hero_Scene canvas returns into the viewport while the document is visible, THE Hero_Scene SHALL resume rendering within 200 ms.
7. THE Hero_Scene SHALL render at a device pixel ratio of at most 2.
8. WHEN the user leaves the Home_Page, THE Hero_Scene SHALL stop rendering and release the WebGL context.

### Requirement 10: Contain 3D failures

**User Story:** As a visitor or signed-in user, I want a 3D problem to affect only the 3D area, so that the rest of the page keeps working.

#### Acceptance Criteria

1. IF a 3D_Chunk fails to load, THEN THE NEXORA_App SHALL show the Static_View in place of the 3D_View.
2. IF a WebGL context cannot be created for a 3D_View, THEN THE NEXORA_App SHALL show the Static_View in place of the 3D_View.
3. IF the WebGL context of a running 3D_View is lost, THEN THE NEXORA_App SHALL show the Static_View in place of the 3D_View within 1 second.
4. IF a 3D_View renders fewer than 30 frames per second on average over the first 3 seconds of visible rendering, THEN THE NEXORA_App SHALL show the Static_View in place of every 3D_View for the rest of the browser tab session.
5. IF a 3D_View throws an error, THEN THE NEXORA_App SHALL keep the rest of the current page displayed and working and keep the Global_Error_Screen hidden.
6. WHEN the NEXORA_App replaces a 3D_View with the Static_View because of a failure, THE NEXORA_App SHALL write one console warning that names the failure.

### Requirement 11: Open and close the command palette

**User Story:** As a signed-in user, I want to press Ctrl+K or Cmd+K on any dashboard page to open a command palette, so that I can move around and act without the mouse.

#### Acceptance Criteria

1. WHEN the user presses the Platform_Shortcut on a Dashboard page, THE Command_Palette SHALL open, including when keyboard focus is in a text field.
2. WHEN the user presses the Platform_Shortcut on a Dashboard page, THE NEXORA_App SHALL cancel the browser's default action for the key combination.
3. WHEN the user activates the Palette_Trigger, THE Command_Palette SHALL open.
4. WHILE a Modal is open, WHEN the user presses the Platform_Shortcut, THE Command_Palette SHALL remain closed.
5. WHEN the Command_Palette opens, THE Command_Palette SHALL move keyboard focus to the search field.
6. WHILE the Command_Palette is open, THE Command_Palette SHALL keep keyboard focus inside the Command_Palette when the user presses Tab or Shift+Tab.
7. WHILE the Command_Palette is open, WHEN the user presses Escape, presses the Platform_Shortcut, or clicks or taps the backdrop, THE Command_Palette SHALL close.
8. WHEN the Command_Palette closes without running an action, THE Command_Palette SHALL return keyboard focus to the element that had focus before the Command_Palette opened.
9. WHEN a Create_Flow dialog opened from the Command_Palette closes without saving, THE Dashboard SHALL return keyboard focus to the element that had focus before the Command_Palette opened.
10. WHEN the Command_Palette opens, THE Motion_System SHALL bring the Command_Palette forward along the z-axis into the resting position within 200 ms.
11. THE Palette_Trigger SHALL show the text "Search" and the shortcut hint ("⌘K" on macOS, "Ctrl K" on other platforms) and expose the accessible name "Search, open command palette".

### Requirement 12: Keyboard and screen-reader use of the palette

**User Story:** As a keyboard or screen-reader user, I want to move through palette results with the arrow keys and hear what is available, so that the palette works without a mouse or sight.

#### Acceptance Criteria

1. THE Command_Palette SHALL expose the role "dialog", the attribute `aria-modal="true"` and the accessible name "Command palette".
2. THE Command_Palette SHALL expose the search field with the role "combobox", the accessible name "Search pages, projects, tasks and agents", the attribute `aria-expanded="true"` and an `aria-controls` reference to the result list.
3. THE Command_Palette SHALL expose the result list with the role "listbox", each result group as a group labelled with the group heading, and each Palette_Result with the role "option".
4. WHEN the result list changes, THE Command_Palette SHALL make the first Palette_Result active.
5. WHEN the user presses ArrowDown or ArrowUp in the search field, THE Command_Palette SHALL make the next or previous Palette_Result active, wrap between the last and the first result, and point `aria-activedescendant` on the search field at the active Palette_Result.
6. WHEN the user presses Enter in the search field, THE Command_Palette SHALL run the action of the active Palette_Result.
7. WHILE IME text composition is in progress in the search field, THE Command_Palette SHALL ignore Enter as an action key.
8. WHEN the user clicks or taps a Palette_Result, THE Command_Palette SHALL run the action of that Palette_Result.
9. WHEN the result list changes, THE Command_Palette SHALL announce the number of results through a polite live region.

### Requirement 13: Palette contents and search

**User Story:** As a signed-in user, I want the palette to find my real projects, tasks and agents as I type, so that I can reach any item in a few keystrokes.

#### Acceptance Criteria

1. WHEN the Command_Palette opens, THE Command_Palette SHALL request the current projects, tasks and agents from `GET /api/projects`, `GET /api/tasks` and `GET /api/agents`.
2. WHILE the search field is empty, THE Command_Palette SHALL list the Dashboard pages in sidebar order (Overview, Copilot, Projects, Tasks, AI agents, Analytics, Reports, Activity, Notifications, Integrations, AI usage, Settings, and System health for admins), followed by Profile, then the 5 most recently updated projects.
3. THE Command_Palette SHALL list the create actions "New project", "New task" and "New agent" in the Create group for every search text.
4. THE Command_Palette SHALL list the "System health" page only for users whose session reports `isAdmin` as true.
5. WHEN the user types in the search field, THE Command_Palette SHALL list the pages, projects, tasks and agents whose page label, project name, task title or agent name contains the typed text, ignoring letter case and leading and trailing spaces.
6. THE Command_Palette SHALL group results under the headings "Pages", "Projects", "Tasks", "Agents" and "Create", in that order, with at most 5 results in each of the Projects, Tasks and Agents groups.
7. WHEN the user types in the search field, THE Command_Palette SHALL list, within each group, the results whose text starts with the typed text before the results that contain the typed text elsewhere.
8. THE Command_Palette SHALL show each project result with the project name and progress percentage, each task result with the task title, the project name and the status label (Todo, In progress, Review or Done), and each agent result with the agent name, the project name and the label "Paused" when `enabled` is false.
9. WHEN no page, project, task or agent matches the typed text, THE Command_Palette SHALL show the message `No results for "<typed text>"` above the Create group.
10. WHILE the projects, tasks and agents are loading, THE Command_Palette SHALL show a loading status and list the Pages and Create groups.
11. IF a request for projects, tasks or agents fails, THEN THE Command_Palette SHALL show the error message with a "Retry" button and list the Pages and Create groups.
12. WHILE the user has zero projects, THE Command_Palette SHALL show the message "No projects yet. Create your first project to get started." and list "New project" first in the Create group.
13. WHILE the user has zero agents, THE Command_Palette SHALL show the hint "No agents yet" next to the "New agent" action.
14. WHILE the Workspace_API returns 2,000 tasks, THE Command_Palette SHALL update the result list within 100 ms after each keystroke.

### Requirement 14: Palette actions

**User Story:** As a signed-in user, I want a selected palette result to take me to the item or start creating a new one, so that the palette saves me clicks.

#### Acceptance Criteria

1. WHEN the user selects a page result, THE Command_Palette SHALL close and navigate to the route of the selected page.
2. WHEN the user selects a project result, THE Command_Palette SHALL close and navigate to `/dashboard/projects/<project id>`.
3. WHEN the user selects a task result, THE Command_Palette SHALL close and navigate to `/dashboard/tasks?task=<task id>`, which opens the task detail dialog.
4. WHEN the user selects an agent result, THE Command_Palette SHALL close and navigate to `/dashboard/agents/<agent id>`.
5. WHEN the user selects "New project", "New task" or "New agent", THE Command_Palette SHALL close and open the matching Create_Flow dialog (`ProjectForm`, `CreateTaskModal` or `AgentForm`) with the user's projects.
6. WHEN a project is created from the Command_Palette, THE Dashboard SHALL navigate to `/dashboard/projects/<new project id>`.
7. WHEN a task is created from the Command_Palette, THE Dashboard SHALL navigate to `/dashboard/tasks?task=<new task id>` and show the new task on the Task_Board without a manual page reload.
8. WHEN a task created from the Command_Palette starts automation runs, THE Dashboard SHALL show the notice `Task added. <n> automation run(s) started.`
9. WHEN an agent is created from the Command_Palette, THE Dashboard SHALL navigate to `/dashboard/agents/<new agent id>`.
10. WHILE the user has zero projects, WHEN the user selects "New task" or "New agent", THE Command_Palette SHALL open the Create_Flow dialog that explains that a project is needed first and links to the Projects page.

### Requirement 15: Drag tasks between kanban columns

**User Story:** As a user managing tasks, I want to drag a task card to any column, so that I can change the task status in one move.

#### Acceptance Criteria

1. WHEN the user drops a dragged Task_Card on a different column, THE Task_Board SHALL set the task status to the status of that column through the Status_Update_Path.
2. THE Task_Board SHALL accept a drop on any of the four columns, including columns that are not next to the current column.
3. WHEN a Task_Card is dropped on the column that matches the current task status, THE Task_Board SHALL leave the task unchanged without a Workspace_API request.
4. WHEN a Task_Card is dropped outside every column, THE Task_Board SHALL return the Task_Card to the original column without a Workspace_API request.
5. WHILE a drag is in progress, WHEN the user presses Escape, THE Task_Board SHALL cancel the drag and return the Task_Card to the original column.
6. WHILE the user drags a Task_Card, THE Task_Board SHALL show the Task_Card lifted to the overlay Elevation_Level with a tilt of at most 6 degrees and highlight the column under the pointer as the drop target.
7. THE Task_Board SHALL start a mouse or pen drag only after the pointer moves more than 6 px from the press position, so that a click on the "Open <title>" button opens the task detail dialog.
8. IF the status update request fails, THEN THE Task_Board SHALL show the error message from the Workspace_API and show the task in the column that matches the status returned by the reload.
9. WHILE the project filter or the task search text is active, THE Task_Board SHALL support drag-and-drop for the Task_Cards shown.
10. WHILE the user drags a Task_Card within 40 px of the edge of the viewport or of a scrollable board area, THE Task_Board SHALL scroll the viewport or the board area toward that edge.

### Requirement 16: Kanban keyboard, touch and screen-reader support

**User Story:** As a keyboard, touch or screen-reader user, I want to move tasks without a mouse drag and hear what happened, so that the board works for me too.

#### Acceptance Criteria

1. THE Task_Board SHALL keep the "Move left" and "Move right" buttons on every Task_Card at every viewport width and on every device.
2. WHEN the user activates "Move left" or "Move right", THE Task_Board SHALL move the task to the adjacent column through the Status_Update_Path.
3. WHERE the device is a Touch_Device, WHEN the user presses and holds a Task_Card for at least 300 ms, THE Task_Board SHALL start a drag of the Task_Card.
4. WHERE the device is a Touch_Device, WHEN the user swipes across a Task_Card before 300 ms have passed, THE Task_Board SHALL scroll the page or the board instead of starting a drag.
5. WHEN a task moves to another column through drag-and-drop or a move button, THE Task_Board SHALL announce `<title> moved to <column name>` through a polite live region.
6. THE Task_Board SHALL keep each column as a region labelled with the column name (Todo, In progress, Review, Done) and keep the "Open <title>" button on each Task_Card.

### Requirement 17: Show projects and agents in a 3D orbit map

**User Story:** As a signed-in user, I want a 3D orbit map of my projects and agents on the Overview, so that I can see my whole workspace at a glance.

#### Acceptance Criteria

1. WHILE the user has at least one active project, THE Overview SHALL show the Orbit_Map.
2. THE Orbit_Map SHALL build every node, label and count from the `GET /api/projects` and `GET /api/agents` responses.
3. THE Orbit_Map SHALL show each project with status "active" as a node orbiting a central workspace core, and each agent of an active project as a satellite orbiting the node of the agent's project.
4. THE Orbit_Map SHALL show every active project and every agent of an active project, up to the workspace limits of 50 projects and 30 agents.
5. THE Orbit_Map SHALL color each project node with the Design_System color that matches the project color value (cyan, violet, amber or blue).
6. THE Orbit_Map SHALL draw a ring around each project node that fills in proportion to the project progress value from 0 to 100.
7. THE Orbit_Map SHALL show agents with `enabled` set to false at no more than half the brightness of agents with `enabled` set to true.
8. THE Orbit_Map SHALL show the summary line `<n> active projects · <m> agents` with the number of displayed project nodes and agent nodes.
9. WHILE the session is a 3D_Capable_Session and the pointer is outside the Orbit_Map, THE Orbit_Map SHALL rotate the orbits at a rate of at most one revolution per 60 seconds.
10. WHILE the pointer is over the Orbit_Map, THE Orbit_Map SHALL pause the orbit rotation.
11. WHEN the Overview renders in a 3D_Capable_Session for a user with at least one active project, THE Overview SHALL load the 3D_Chunks for the Orbit_Map through a dynamic import.

### Requirement 18: Use the orbit map

**User Story:** As a signed-in user, I want to point at, open and keyboard through the items in the orbit map, so that the map is a way to navigate as well as a picture.

#### Acceptance Criteria

1. WHEN the user clicks or taps a project node, THE Orbit_Map SHALL navigate to `/dashboard/projects/<project id>`.
2. WHEN the user clicks or taps an agent node, THE Orbit_Map SHALL navigate to `/dashboard/agents/<agent id>`.
3. WHEN the pointer moves over a project node, THE Orbit_Map SHALL show a label with the project name, the progress percentage, the task count and the agent count.
4. WHEN the pointer moves over an agent node, THE Orbit_Map SHALL show a label with the agent name, the project name, the state "Active" or "Paused", the run count, and the success rate or "No runs yet" when the success rate is null.
5. WHERE the device is a Fine_Pointer_Device, WHEN the user drags horizontally on the Orbit_Map, THE Orbit_Map SHALL rotate the view around the central core.
6. THE Orbit_Map SHALL provide the Orbit_Map_List with one link per displayed project and one link per displayed agent, in the keyboard tab order, with the same destinations as the nodes.
7. WHEN an Orbit_Map_List link receives keyboard focus, THE Orbit_Map SHALL highlight the matching node and show the label of that node.
8. THE Orbit_Map SHALL hide the WebGL canvas from assistive technologies and expose the summary line and the Orbit_Map_List inside a region labelled "Workspace orbit map".

### Requirement 19: Orbit map loading, empty, error and fallback states

**User Story:** As a new or returning user, I want the orbit map to explain what is happening when there is nothing to show or something goes wrong, so that I always know my next step.

#### Acceptance Criteria

1. WHILE the projects and agents are loading, THE Orbit_Map SHALL show a loading status in a placeholder with the same height as the loaded Orbit_Map.
2. WHEN the Workspace_API returns zero active projects, THE Overview SHALL show an Orbit_Map empty state titled "No projects to map yet" with a "Create a project" action that opens the `ProjectForm` dialog.
3. WHILE the user has zero active projects, THE Overview SHALL show the Orbit_Map empty state without loading the 3D_Chunks.
4. WHEN the Workspace_API returns at least one active project and zero agents, THE Orbit_Map SHALL show the project nodes and the hint "Add an agent to a project to see it orbit here." with a link to `/dashboard/agents`.
5. IF the request for projects or agents fails, THEN THE Orbit_Map SHALL show the error message with a "Retry" button.
6. WHILE the session is not a 3D_Capable_Session, THE Orbit_Map SHALL show the Static_View without loading the 3D_Chunks.
7. WHILE the Orbit_Map canvas is entirely outside the viewport or the document is hidden, THE Orbit_Map SHALL pause rendering.
8. WHEN the user leaves the Overview, THE Orbit_Map SHALL stop rendering and release the WebGL context.

### Requirement 20: Real data in the dashboard and unchanged marketing copy

**User Story:** As a user, I want every number in my dashboard to be true and the marketing pages to stay as written, so that I can trust what I see.

#### Acceptance Criteria

1. THE Dashboard SHALL derive every displayed workspace number, chart value, list item, name and status from Workspace_API responses.
2. WHILE Workspace_API data is loading, THE Dashboard SHALL show a loading indicator in place of the numbers and lists that depend on the data.
3. THE Dashboard SHALL render decorative 3D elements without numbers, chart shapes or names that could be read as workspace data.
4. THE Motion_System SHALL end every count-up animation on the value that the NEXORA_App currently renders.
5. THE Public_Site SHALL show the Marketing_Figures with the same values and wording as before the redesign.

### Requirement 21: Keep existing flows working

**User Story:** As an existing user, I want everything that worked before the redesign to keep working, so that the new look costs me nothing.

#### Acceptance Criteria

1. THE Auth_Pages SHALL keep the sign-up steps "details" and "code", the field labels "Work email", "Password" and "Verification code", and the buttons "Continue", "Verify and create account", "Resend code" and "Use a different email".
2. THE Auth_Pages SHALL keep the sign-in tabs "Password", "Email OTP" and "Mobile OTP".
3. WHEN a new user submits a valid emailed code on the sign-up "code" step, THE Auth_Pages SHALL send the verification token as `emailToken` in `POST /api/auth/register` and navigate to `/dashboard` when the request succeeds.
4. THE NEXORA_App SHALL keep every route defined in `src/App.jsx`, including the `/dashboard/team` and `/dashboard/billing` redirects.
5. THE Dashboard_Shell SHALL keep the sidebar links (Overview, Copilot, Projects, Tasks, AI agents, Analytics, Reports, Activity, Notifications, Integrations, AI usage, Settings, and System health for admins), the "Open navigation" / "Close navigation" toggle, the "Sign out" button, the health status chip, the notifications link and the AI usage meter.
6. THE NEXORA_App SHALL keep the current behavior of: password, Email OTP and Mobile OTP sign-in; emailed-code sign-up; forgot password; creating, editing and deleting projects; creating, editing, moving and deleting tasks; creating, configuring, running, pausing and deleting agents; viewing runs; Copilot questions and history; reports; notifications; integrations; settings; and profile.
7. WHEN the user activates "Sign out", THE Dashboard_Shell SHALL end the session and navigate to `/login`.

### Requirement 22: Accessibility baseline

**User Story:** As a keyboard or screen-reader user, I want every new and restyled control to be reachable, visibly focused and labelled, so that I can use the whole app.

#### Acceptance Criteria

1. THE NEXORA_App SHALL make every interactive element added or restyled by this feature reachable and operable with the keyboard alone.
2. WHEN an element receives keyboard focus, THE Design_System SHALL show a focus indicator at least 2 CSS pixels thick with a contrast ratio of at least 3:1 against the adjacent colors.
3. THE NEXORA_App SHALL give every icon-only button and every icon-only link an accessible name.
4. THE NEXORA_App SHALL hide the decorative layers (aurora orbs, grid overlay, scan line, particle canvas, Hero_Scene canvas and Orbit_Map canvas) from assistive technologies.

### Requirement 23: Performance budgets

**User Story:** As a visitor on any connection, I want the redesigned site to stay close to today's size, so that pages open fast.

#### Acceptance Criteria

1. THE Build SHALL produce an Entry_Bundle whose JavaScript and CSS files total at most 170,503 bytes after gzip -9 compression. The budget is the 129,543-byte entry of the earlier live version plus 40,960 bytes; against the current live entry of 130,261 bytes it leaves 40,242 bytes of growth.
2. THE Build SHALL place all three.js and react-three-fiber code in the 3D_Chunks.
3. THE Build SHALL produce 3D_Chunks whose combined size is at most 256,000 bytes after gzip -9 compression.
4. THE NEXORA_App SHALL load the 3D_Chunks only on the Home_Page and on the Overview.
5. THE Motion_System SHALL animate Tilt, Parallax, Flips, Page_Transitions, dragged Task_Cards and the Command_Palette entrance by changing only the CSS `transform` and `opacity` properties.
6. THE Motion_System SHALL apply pointer-driven style updates for Tilt, Parallax and the pointer-follow card glow at most once per animation frame.
7. THE Motion_System SHALL read element geometry before writing styles within each animation frame, so that pointer movement causes no forced synchronous layout.
8. WHEN the Home_Page or the Overview loads, THE NEXORA_App SHALL keep the Cumulative Layout Shift below 0.1.

### Requirement 24: Local quality gates

**User Story:** As the site owner, I want the release checked on my machine before the release goes live, so that problems are caught early.

#### Acceptance Criteria

1. WHEN the implementation is complete, THE Release_Process SHALL run `node_modules/.bin/oxlint src api scripts` and require 0 errors and at most 15 warnings.
2. WHEN the implementation is complete, THE Release_Process SHALL run `npx vite build` and require exit code 0.
3. WHEN the Build succeeds, THE Release_Process SHALL measure the Entry_Bundle and the 3D_Chunks against the budgets in Requirement 23.
4. WHEN the Build succeeds, THE Release_Process SHALL run the Smoke_Test_Suite against the Local_Test_Server and require every check to pass.
5. IF any quality gate fails, THEN THE Release_Process SHALL stop before deployment and report the failing checks to the user.
6. WHEN the implementation is complete, THE Release_Process SHALL run the unit and property tests with `node --test "scripts/unit/**/*.test.mjs"` and require every test to pass.

### Requirement 25: Smoke test suite

**User Story:** As the site owner, I want repeatable browser tests that cover the redesign and the new features, so that I can trust each release.

#### Acceptance Criteria

1. THE Smoke_Test_Suite SHALL live in `scripts/smoke/` and run with one Node.js command from the project root.
2. THE Smoke_Test_Suite SHALL use playwright-core installed as a devDependency or outside the project, so that the `dependencies` list in `package.json` gains no test tooling.
3. THE Smoke_Test_Suite SHALL run against the Local_Test_Server, so that a test run sends no email or SMS and writes no data to the AWS tables.
4. THE Smoke_Test_Suite SHALL send no Copilot questions and run no agents, so that a test run makes no Amazon Bedrock calls.
5. THE Smoke_Test_Suite SHALL load every Public_Site page, every Auth_Page and the 404 page, and fail on any uncaught page error.
6. THE Smoke_Test_Suite SHALL check that a fresh load of the Home_Page in a 3D_Capable_Session loads the 3D_Chunks and shows the Hero_Scene canvas or the Static_View.
7. THE Smoke_Test_Suite SHALL check that a fresh load of the Home_Page with Reduced_Motion_Mode emulated shows the Static_View without loading the 3D_Chunks.
8. THE Smoke_Test_Suite SHALL check that fresh loads of the Features, Pricing, About and Contact pages, the Auth_Pages, and every Dashboard page except the Overview load no 3D_Chunks.
9. THE Smoke_Test_Suite SHALL sign up a new user through the emailed-code flow with the code returned by the Local_Test_Server and reach `/dashboard`.
10. THE Smoke_Test_Suite SHALL check that the Overview of the new user shows the Orbit_Map empty state without loading the 3D_Chunks.
11. THE Smoke_Test_Suite SHALL check that the Platform_Shortcut opens the Command_Palette with focus in the search field, that typing filters the results, that ArrowDown and Enter navigate, that Tab keeps focus inside the Command_Palette, and that Escape closes the Command_Palette and restores focus.
12. THE Smoke_Test_Suite SHALL create a project, a task and an agent through the Command_Palette and check that each creation lands on the page defined in Requirement 14.
13. THE Smoke_Test_Suite SHALL check that the Orbit_Map_List shows the created project and the created agent with links to the project and agent detail pages.
14. THE Smoke_Test_Suite SHALL drag a task from Todo to Done, confirm through `GET /api/tasks` that the task status is `done`, then activate "Move left" and confirm that the task status is `review`.
15. THE Smoke_Test_Suite SHALL open every Dashboard page linked in the sidebar and fail on any uncaught page error.
16. THE Smoke_Test_Suite SHALL check at a 390 × 844 viewport with touch emulation that no Public_Site page, Auth_Page or Dashboard page scrolls horizontally at page level, that Tilt_Cards stay at rest, that the navigation toggle opens and closes the sidebar, and that the "Move left" and "Move right" buttons are visible.
17. THE Smoke_Test_Suite SHALL check that the backdrop of an open Modal covers the full viewport after a Page_Transition.
18. THE Smoke_Test_Suite SHALL measure the Cumulative Layout Shift of the Home_Page and the Overview and fail when a value reaches 0.1.
19. THE Smoke_Test_Suite SHALL sign out and check that the browser lands on `/login`.
20. IF a check fails or exceeds its time limit, THEN THE Smoke_Test_Suite SHALL record the failure and run the next check in a new browser context.
21. IF a page writes a console error during a check, THEN THE Smoke_Test_Suite SHALL fail that check, except for the messages that the check declares for a failure that the check injects itself, such as "THREE.WebGLRenderer: Error creating WebGL context." for an injected WebGL context failure.

### Requirement 26: Confirm that the release changes only the frontend

**User Story:** As the site owner, I want proof that this release leaves the backend and the sign-up contract unchanged, and a clear stop before the deploy, so that the deploy holds no surprises.

#### Acceptance Criteria

1. WHEN the quality gates pass, THE Release_Process SHALL confirm on the Local_Test_Server that the sign-up requests sent by the Auth_Pages succeed: `POST /api/otp` with action "send", `POST /api/otp` with action "verify" returning a `verificationToken`, and `POST /api/auth/register` with that token as `emailToken`.
2. IF the sign-up requests of the Auth_Pages and the routes in `api/` disagree on a field name or a required field, THEN THE Release_Process SHALL stop before deployment and report the mismatch to the user.
3. WHEN the quality gates pass, THE Release_Process SHALL confirm that every file in `api/` is byte-identical to the matching file in the Backup's `source/api/` folder and that no file is missing or added.
4. WHEN the quality gates pass, THE Release_Process SHALL confirm that the API bundle in the Backup contains the live backend markers: the `emailToken` check with the message "Verify your email with the code we sent first.", the `vtoken:` one-time verification token, the `emailVerifiedAt` condition of the admin check, and the D7 block that sets `emailVerifiedAt` on an Email OTP sign-in.
5. WHEN the quality gates and the checks of this requirement pass, THE Release_Process SHALL report to the user that the release ships the frontend only, the Backup and Release_Record locations and the rollback commands, and SHALL wait for the user's explicit reply "deploy" before running `npm run deploy`.
6. WHEN the quality gates pass, THE Release_Process SHALL synthesize the stack into a temporary folder without AWS access and confirm that the API and worker Lambda asset hashes equal the hashes in the Backup's cloud assembly.
7. IF a check of criterion 3, 4 or 6 fails or cannot run, THEN THE Release_Process SHALL stop before deployment and report the failing check to the user.

### Requirement 27: Deploy and verify the live site

**User Story:** As the site owner, I want the release deployed and checked on the live site, so that I know the live site works.

#### Acceptance Criteria

1. WHEN the quality gates and the checks of Requirement 26 pass and the user has replied "deploy", THE Release_Process SHALL run `npm run deploy` from the project root with the project path quoted.
2. IF `npm run deploy` exits with a non-zero code, THEN THE Release_Process SHALL report the error output to the user and leave the Backup unchanged.
3. WHEN `npm run deploy` succeeds, THE Release_Process SHALL confirm within 10 minutes that the Live_Site `index.html` references the entry file names of the new local `dist/index.html`.
4. WHEN `npm run deploy` succeeds, THE Release_Process SHALL confirm that `GET /api/health` on the Live_Site returns HTTP 200 with status "operational".
5. WHEN `npm run deploy` succeeds, THE Release_Process SHALL load the Home_Page, the Features, Pricing, About and Contact pages, `/login` and `/register` on the Live_Site in a headless browser and confirm zero uncaught page errors, the sign-in tabs listed in Requirement 21.2, and the "Work email" and "Password" labels and the "Continue" button of the sign-up "details" step listed in Requirement 21.1. The "code" step labels and buttons are checked by the Smoke_Test_Suite only, because showing them on the Live_Site sends an email.
6. WHEN `npm run deploy` succeeds, THE Release_Process SHALL confirm that opening `/dashboard` on the Live_Site without a session lands on `/login`.
7. WHEN `npm run deploy` succeeds, THE Release_Process SHALL confirm that the Live_Site Home_Page loads the 3D_Chunks in a 3D_Capable_Session and that the Live_Site Features page loads no 3D_Chunks.
8. WHERE the user provides a live test account through environment variables, THE Release_Process SHALL sign in on the Live_Site and confirm that the Overview, the Task_Board and the Command_Palette open without uncaught page errors.
9. IF any live check fails, THEN THE Release_Process SHALL report the failed checks and the Rollback_Procedure commands to the user and wait for the user's decision.
10. WHEN `npm run deploy` succeeds, THE Release_Process SHALL confirm that the Live_Site answers a `POST /api/auth/register` request without `emailToken` with HTTP 400 and the message "Verify your email with the code we sent first.", which shows that the backend behavior is unchanged.

### Requirement 28: Roll back

**User Story:** As the site owner, I want a written way back to the previous version, so that a bad release can be undone.

#### Acceptance Criteria

1. THE Rollback_Procedure SHALL list the exact commands that redeploy the frontend files and backend bundles of the Backup, with every path that contains a space quoted.
2. THE Rollback_Procedure SHALL redeploy the Backup's cloud assembly without running `vite build` and without running `npm run deploy`, because both build `dist/` from the current `src/`.
3. WHEN the Rollback_Procedure completes, THE Live_Site SHALL serve an `index.html` that references `assets/index-DmxHjaOc.js` and `assets/index-BM-B-gH6.css`.
4. WHERE the user asks for a source rollback, THE Rollback_Procedure SHALL move the current `src/`, `api/`, `public/`, `index.html`, `package.json`, `package-lock.json`, `vite.config.js` and `.oxlintrc.json` aside and restore them from the Backup's `source/` folder.
5. WHEN the Backup is verified, THE Release_Process SHALL confirm that the AWS CDK CLI can read a writable temporary copy of the Backup's cloud assembly by listing the stacks in the assembly.
6. THE Release_Process SHALL keep the Backup and the Release_Record in place after the deploy until the user deletes them.
7. THE Release_Process SHALL run the Rollback_Procedure only after the user asks for a rollback.
