# Design Document: Project Workflows

## Overview

Project Workflows add an n8n-style visual automation builder to the project page. A Workflow is a small directed acyclic graph (DAG) stored in DynamoDB next to the project's other data. The Workflow_Engine runs it in the existing worker Lambda, reusing the agent run path, task records, report records and integrations already in the codebase.

### Key decisions

| Decision | Choice | Reason |
|---|---|---|
| Graph editor | Custom SVG/HTML canvas in React, no new library | Avoids a large dependency (React Flow is ~150 KB) and keeps the entry bundle within its 2.2 KB headroom; the editor is lazy-loaded. |
| 3D view | New scene module in `src/three/`, rendered through `View3D` | Matches the existing 3D design, capability checks and 2D fallback. |
| Storage | `WF#<id>` and `WFX#<wfId>#<timeKey>` items in the App table | Same partitioning as projects and runs, so workspace isolation works unchanged. No new infrastructure. |
| Execution | Worker Lambda, new event kind `workflow-run` | Already async, 120 s timeout, IAM already in place. |
| Shared graph logic | One pure module `api/_workflowGraph.js`, imported by the API and the browser | The validator and the canvas use the same rules, so a graph the UI accepts is a graph the API accepts. |
| Scope | No cron triggers, no third-party nodes | A scheduler needs EventBridge and per-workflow cost controls; left for a later version. |
| Existing rules | Unchanged | Users keep simple rules; workflows sit beside them. |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    WB[Workflow_Builder<br/>WorkflowsTab.jsx] --> WC[Workflow_Canvas 2D]
    WB --> W3D[Workflow_3D_View<br/>three/workflowGraph3d.js]
    WC --> G[_workflowGraph.js<br/>validate + layout]
  end
  WB -- /api/workflows --> API[Workflow_API<br/>_workflow_routes.js]
  API --> G
  API --> DB[(App table<br/>WF# / WFX#)]
  Tasks[task create / done routes] -- fireWorkflows --> Q[enqueueExecution]
  API -- run now --> Q
  Q -- Lambda Event --> WK[worker.js<br/>kind: workflow-run]
  WK --> ENG[Workflow_Engine<br/>_workflowEngine.js]
  ENG --> N[node handlers]
  N --> AG[enqueueRun agents]
  N --> OPS[_ops.js tasks / reports]
  N --> INT[deliver integrations]
  ENG --> DB
```

### Execution flow

1. A trigger (task route, or "Run now") calls `fireWorkflows(u, event, task)` or `enqueueExecution`.
2. An Execution item is written with status `queued` and every Node `pending`, then the worker is invoked asynchronously.
3. The engine re-resolves the actor's Workspace_Role, computes a topological order, and walks it. A Node runs when all its incoming Edges are "active"; an Edge is active when its source succeeded and, for Condition_Nodes, its `sourceHandle` matches the result.
4. Each Node result is persisted as it finishes so the UI can poll.

## Components and Interfaces

### `api/_workflowGraph.js` (shared, pure, no imports from server code)

```js
export const NODE_TYPES = { trigger, condition, run_agent, create_task, update_task, create_report, notify }; // each: { label, outputs: ["out"] | ["true","false"], schema }
export const WF_LIMITS = { nodes: 25, edges: 50, perProject: 20 };
export function validateGraph({ nodes, edges }): { ok: boolean, errors: Array<{ nodeId?, edgeId?, message }> }
export function topoOrder(nodes, edges): string[]            // throws on cycle
export function normalizeWorkflow(input): Workflow           // trims, drops unknown keys, rounds positions
export function removeNode(graph, nodeId): Graph             // removes node and incident edges
export function planExecution(graph, results): { runnable: string[], skipped: string[] } // pure scheduler step
export function renderTemplate(text, scope): string          // {{task.title}}, {{nodes.<id>.output.x}}
```

Node settings schemas reuse the subset JSON-schema validator from `_tools.js` (moved to `_schema.js` so the browser can import it too).

| Node type | Settings | Output |
|---|---|---|
| trigger | `event`: manual / task_created / task_done | `{ task }` |
| condition | `field`: status / priority / title / dueDate, `op`: equals / not_equals / contains, `value` | `{ result: true/false }`, outputs `true`, `false` |
| run_agent | `agentId` (non-autonomous agent in project) | `{ runId, status, output }` (waits up to 60 s, else returns `queued`) |
| create_task | `title`, `description`, `priority`, `dueInDays` | `{ task }` |
| update_task | `status`, `priority` (applies to the triggering task) | `{ task }` |
| create_report | `title`, `markdown`, `format`: md / docx | `{ reportId }` |
| notify | `integrationId`, `message` | `{ delivered }` |

### `api/_workflow_routes.js` (Workflow_API, registered in `_routes.js`, all wrapped by `guarded`)

| Method | Path | Role |
|---|---|---|
| GET | `/api/workflows?projectId=` | viewer |
| POST | `/api/workflows` | member |
| GET | `/api/workflows/:id` | viewer |
| PUT | `/api/workflows/:id` | member |
| DELETE | `/api/workflows/:id` | member |
| POST | `/api/workflows/:id/run` | member |
| GET | `/api/workflows/:id/executions` | viewer (latest 20) |
| GET | `/api/workflows/:id/executions/:execId` | viewer |

Save validates with `validateGraph`, then checks server-only rules (agent exists in project and is not autonomous, integration exists in project, per-project limit). `PUT` must use `PUT` added to the CloudFront allowed methods (already `ALLOW_ALL`).

### `api/_workflowEngine.js` (Workflow_Engine)

```js
export async function fireWorkflows(u, event, task)       // skips task.createdBy in {"agent","workflow"} and tasks last changed by workflow
export async function enqueueExecution(u, wf, { event, task, actorId })
export async function executeWorkflow(u, execSk, deps = {}) // deps.now, deps.handlers for tests
```

Tasks created or updated by the engine are written with `createdBy: "workflow"` / `updatedBy: "workflow"`, so they never fire workflows or rules (Requirement 3.3). `fireRules` gets the same check.

### Worker

`api/worker.js` accepts `{ kind: "workflow-run", u, execSk }` with `execSk` starting `WFX#`.

### Frontend

- `src/pages/dashboard/WorkflowsTab.jsx`: tab on `ProjectDetailPage`; list, editor, executions panel, 2D/3D toggle. Lazy-loaded.
- `src/pages/dashboard/WorkflowCanvas.jsx`: pointer-driven drag, pan, zoom; SVG bezier Edges; node palette; settings panel. Uses a `useReducer` built on `removeNode`, `normalizeWorkflow` and `validateGraph`.
- `src/three/workflowGraph3d.js`: scene for `View3D` (`kind="workflow"`): rounded card meshes per Node, tube Edges with a moving flow texture, status colors, raycast click → `onSelect(nodeId)`.
- `src/workflows.css`: styles following `depth.css` and `nexora-3d.css` tokens.
- `Workflow3DPanel.jsx` step list gains a "Workflows" step linking to the tab.

### Visual design (Requirement 8)

The builder uses a dark "control room" look: deep navy background, neon accents per Node type, and glass cards. Everything follows the existing tokens in `depth.css`, `nexora-3d.css` and `src/motion/tokens.js`.

| Element | Treatment |
|---|---|
| Node type colors | trigger cyan, condition amber, run_agent violet, create_task teal, update_task blue, create_report indigo, notify pink |
| Node cards | `backdrop-filter: blur(14px)`, 1 px border in the type color, outer `box-shadow` glow, icon chip, title, one-line settings summary, input/output handle dots |
| Background | Dot grid on a `<canvas>` layer; dots move at 0.6× the pan speed for parallax; faint radial vignette |
| Edges | SVG cubic béziers with a `linearGradient` from source to target color, 2 px stroke and a blurred glow copy underneath |
| Flow particles | One `<canvas>` overlay draws particles along active Edges with `requestAnimationFrame`, sampled from the bézier paths (no DOM element per particle) |
| Running Node | CSS keyframe pulse ring (`transform: scale`, `opacity`) |
| Finish effects | Success: 400 ms radial burst. Failure: 300 ms horizontal shake plus red border |
| Add Node | framer-motion spring scale 0.6 → 1, opacity 0 → 1, under 300 ms |
| Connecting | Dashed glowing preview Edge to the pointer; compatible input handles grow and glow |
| Minimap | 160×110 px corner panel, Nodes as colored dots, viewport rectangle, click to jump |
| 3D view | Node cards as rounded glass meshes with emissive edges; `UnrealBloomPass` for glow; Edges as tubes with a scrolling emissive texture; slow auto-orbit that pauses while the user drags (OrbitControls) |
| Reduced motion | `prefers-reduced-motion` and the app's motion setting turn off particles, pulses, bursts, drift and parallax; glows and gradients stay |

Bloom post-processing loads from `three/examples/jsm` inside the lazy 3D chunk only.

### Color themes and extra effects (Requirement 9)

Themes are CSS custom properties on the builder root (`data-wf-theme="neon|aurora|solar"`), saved in `localStorage` as `nexora:wf-theme`. The 3D scene reads the same values through `getComputedStyle`.

| Theme | Background | Node type colors (trigger, condition, agent, task, update, report, notify) |
|---|---|---|
| Neon (default) | `#070b1f` navy | `#22d3ee` `#fbbf24` `#a78bfa` `#2dd4bf` `#60a5fa` `#818cf8` `#f472b6` |
| Aurora | `#05070a` near-black | `#34d399` `#a3e635` `#c084fc` `#2dd4bf` `#38bdf8` `#e879f9` `#f0abfc` |
| Solar | `#1a0f08` deep brown | `#fbbf24` `#fb923c` `#f87171` `#facc15` `#fdba74` `#fca5a5` `#fb7185` |

| Effect | Implementation |
|---|---|
| Aurora background | Two blurred radial gradients animated with a 20 s CSS keyframe (`transform` only) |
| Card tilt and sheen | Pointer position → CSS `rotateX/rotateY` capped at 8°, plus a moving `linear-gradient` highlight |
| Scan line | Absolutely positioned 2 px gradient bar, CSS `translateY` loop while running |
| Success confetti | Burst of 80 particles on the existing particle canvas, gravity and fade, 1.5 s |
| Failure flash and glitch | Red inset `box-shadow` on the canvas for 400 ms; failed Node gets a 600 ms `clip-path` and offset keyframe |
| Delete dissolve | Node fades while 30 particles in its color scatter from its box on the particle canvas, then the reducer removes it |

### Sound effects (Requirement 10)

New module `src/lib/workflowSound.js`, built like the existing `src/lib/waterSound.js` and sharing its on/off setting (`isSoundEnabled`, `setSoundEnabled`, key `nexora:sound`).

```js
export function playWf(name, { step } = {}) // name: place | connect | remove | saved | start | tick | success | failure
```

| Sound | Synthesis (oscillators + gain envelopes) | Length |
|---|---|---|
| place | sine 660 Hz, quick decay | 90 ms |
| connect | two sines 520 → 780 Hz slide | 120 ms |
| remove | triangle 400 → 180 Hz slide | 140 ms |
| saved | sine 880 Hz + 1320 Hz chord | 180 ms |
| start | sawtooth through low-pass, 220 → 660 Hz sweep | 350 ms |
| tick | sine at 600 Hz × 1.06^step (rising per succeeded Node), capped at step 12 | 60 ms |
| success | major arpeggio C6-E6-G6 with soft reverb tail | 600 ms |
| failure | square 180 → 110 Hz with low-pass, slight detune | 500 ms |

- A small queue collapses sounds requested within 80 ms and keeps the highest priority one: failure > success > start > others.
- `AudioContext` is created lazily on first user gesture; if it is suspended or throws, the call returns silently.
- The engine status changes come from polling (Requirement 5.4); the builder compares old and new Node statuses and plays tick, success or failure only for an Execution the user is watching.
- The 3D view and 2D canvas both call the same `playWf`.

The sound on/off button sits in the builder toolbar next to the theme picker and the 2D/3D toggle.

## Data Models

```js
// WF#<id>
{ id, projectId, name, enabled, nodes: [{ id, type, x, y, settings }], edges: [{ id, source, sourceHandle, target }],
  createdBy, createdAt, updatedAt, lastRunAt, runs, failures }

// WFX#<workflowId>#<timeKey>   (ttl: 30 days)
{ id, workflowId, projectId, event, taskId, actorId, status: "queued"|"running"|"succeeded"|"failed"|"stopped",
  stopReason, nodes: { [nodeId]: { status: "pending"|"running"|"succeeded"|"failed"|"skipped", output, error, ms } },
  startedAt, finishedAt }
```

Node outputs are clipped to 2 KB each; an Execution item stays well under the 400 KB DynamoDB limit at 25 Nodes.

## Error Handling

| Case | Behavior |
|---|---|
| Invalid graph on save | 400 with `errors: [{ nodeId, message }]`; UI highlights those Nodes. |
| Node handler throws `InputError` | Node `failed` with the message; Execution `failed`; rest `skipped`. |
| Unexpected error | Node `failed` with "The step failed unexpectedly."; logged with `console.error`. |
| Actor no longer a member / now viewer | Execution `failed` before any Node runs. |
| Agent or integration deleted after save | That Node fails with "not found". |
| Time limit (100 s) | Execution `stopped`, reason "Time limit reached", unfinished Nodes `skipped`. |
| AI limit reached in run_agent | Node `failed` with the limit message from `aiErrorMessage`. |
| Placeholder for a missing value | Renders as an empty string. |

## Correctness Properties

All properties run with fast-check (already in `node_modules`) under `node --test`, at least 100 iterations each, using a generator of random graphs (1–25 Nodes, random Edges, random Condition_Node results).

### Property 1: Removing a node removes its edges

For any graph and any Node id in it, `removeNode` returns a graph without that Node, without any Edge whose source or target is that Node, and with every other Node and Edge unchanged.

**Validates: Requirements 1.6**

### Property 2: Save and load round trip

For any valid workflow, `normalizeWorkflow(JSON.parse(JSON.stringify(normalizeWorkflow(w))))` deep-equals `normalizeWorkflow(w)`, and normalization is idempotent.

**Validates: Requirements 1.8**

### Property 3: Validator matches a reference checker

For any generated graph, `validateGraph(g).ok` is true exactly when a straightforward reference checker finds exactly one trigger, no cycle (by DFS), no dangling Edge, no Edge into the trigger, valid settings for every Node, and sizes within limits.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.7**

### Property 4: Nodes run after their dependencies

For any valid graph with all Nodes succeeding, the order in which the engine starts Nodes places every Node after all sources of its incoming active Edges.

**Validates: Requirements 4.1**

### Property 5: Branching matches a reachability model

For any valid graph and any assignment of Condition_Node results, the set of Nodes the engine runs equals the set reachable from the trigger through Edges whose `sourceHandle` matches their source's result, and every other Node ends as `skipped`. Every Node ends with exactly one final status.

**Validates: Requirements 4.2, 4.3**

### Property 6: Failure stops the run

For any valid graph and any Node chosen to fail, no Node starts after the failure, the Execution status is `failed`, and every Node that did not finish is `skipped`.

**Validates: Requirements 4.6**

### Property 7: Placeholders insert data without re-expanding it

For any template and scope, text outside `{{...}}` is unchanged, each known placeholder is replaced by its value as a string, unknown placeholders become empty, and values that themselves contain `{{...}}` are inserted literally and never expanded again.

**Validates: Requirements 4.5, 7.4**

## Testing Strategy

- **Property tests** (`scripts/unit/workflowGraph.test.mjs`): Properties 1–7 against the pure module, with a fake handler map for engine Properties 4–6 (`executeWorkflow` with `deps.handlers`).
- **Integration tests** (`scripts/unit/workflows.test.mjs`, same `dispatch` + in-memory store setup as `agentLoop.test.mjs`): CRUD and server-side validation (2.6, 2.8), triggers (3.1–3.6), loop guard (3.3), role re-check (4.7), time limit with an injected clock (4.8), run_agent through the demo path (4.9), notify through an email integration in demo mode (4.10), activity log (4.11), isolation, 404 and 403 (7.1–7.3).
- **UI**: manual checks plus a smoke test in `scripts/smoke` that opens the Workflows tab, builds a two-node workflow and runs it. Requirements 1.1–1.5, 1.9, 2.9, 5.x and 6.1–6.4, 6.6 are UI rendering and are covered by examples, not property tests.
- **Visual style (Requirement 8)**: UI rendering, so no property tests. Checked with example tests for the reduced-motion switch (effects off) and for the particle layer using a single canvas, plus manual review in Chrome and Firefox and a frame-rate check that the canvas stays near 60 fps with 25 Nodes running.
- **Themes and effects (Requirement 9)**: example tests that switching theme changes the CSS variables and persists, and that reduced motion stops the animations; manual visual review.
- **Sounds (Requirement 10)**: example tests with a fake `AudioContext`: each event plays the right sound, nothing plays when sound is off, a blocked context fails silently, the 80 ms queue keeps the highest priority sound, and the tick pitch rises per step.
- **Bundle**: `npm run check:bundle` must pass, proving the editor and 3D scene are separate chunks (6.5).
