# Implementation Plan: Project Workflows

## Overview

Build the shared graph module first, then the API and engine, then the 2D editor, then the 3D view. Each stage ends with tests passing.

## Tasks

- [x] 1. Shared graph module
  - [x] 1.1 Move the JSON-schema validator from `api/_tools.js` to `api/_schema.js` and re-import it in `_tools.js`
    - Keep `validateInput` behavior identical; existing tests must pass
    - _Requirements: 2.5_
  - [x] 1.2 Create `api/_workflowGraph.js` with `NODE_TYPES`, `WF_LIMITS`, `normalizeWorkflow`, `removeNode`, `validateGraph`, `topoOrder`
    - Errors carry `nodeId` or `edgeId` and a message
    - _Requirements: 1.6, 1.7, 1.8, 2.1, 2.2, 2.3, 2.4, 2.5, 2.7_
  - [x] 1.3 Add `planExecution` and `renderTemplate` to `api/_workflowGraph.js`
    - Placeholder values are inserted literally, never re-expanded
    - _Requirements: 4.1, 4.2, 4.3, 4.5, 7.4_
  - [ ]* 1.4 Write property test for Property 1: Removing a node removes its edges
    - **Property 1: Removing a node removes its edges**
    - **Validates: Requirements 1.6**
  - [ ]* 1.5 Write property test for Property 2: Save and load round trip
    - **Property 2: Save and load round trip**
    - **Validates: Requirements 1.8**
  - [ ]* 1.6 Write property test for Property 3: Validator matches a reference checker
    - **Property 3: Validator matches a reference checker**
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.7**
  - [ ]* 1.7 Write property test for Property 7: Placeholders insert data without re-expanding it
    - **Property 7: Placeholders insert data without re-expanding it**
    - **Validates: Requirements 4.5, 7.4**

- [x] 2. Workflow API
  - [x] 2.1 Create `api/_workflow_routes.js` with list, create, get, update (PUT), delete routes and register them in `api/_routes.js`
    - Server checks: agent exists in project and is not autonomous, integration exists in project, 20 per project
    - _Requirements: 1.7, 2.6, 2.8, 7.1, 7.2, 7.3_
  - [x] 2.2 Write integration tests for CRUD, validation, isolation and roles in `scripts/unit/workflows.test.mjs`
    - _Requirements: 2.6, 2.8, 7.1, 7.2, 7.3_

- [x] 3. Workflow engine
  - [x] 3.1 Create `api/_workflowEngine.js` with `enqueueExecution` and `executeWorkflow`, and add the `workflow-run` event kind to `api/worker.js`
    - Persist each Node result as it finishes; 100 s limit; role re-check at start; activity log entry at the end
    - _Requirements: 3.6, 4.1, 4.2, 4.3, 4.4, 4.6, 4.7, 4.8, 4.11_
  - [x] 3.2 Implement node handlers: condition, run_agent, create_task, update_task, create_report, notify
    - run_agent uses `enqueueRun`; notify uses `deliver`; engine writes use `createdBy`/`updatedBy: "workflow"`
    - _Requirements: 4.9, 4.10_
  - [x] 3.3 Add `fireWorkflows` and call it from the task create and task done routes; add the "workflow" loop guard to `fireRules`
    - _Requirements: 3.1, 3.2, 3.3, 3.5_
  - [x] 3.4 Add `POST /api/workflows/:id/run` and the executions list and detail routes
    - _Requirements: 3.4, 5.1_
  - [ ]* 3.5 Write property test for Property 4: Nodes run after their dependencies
    - **Property 4: Nodes run after their dependencies**
    - **Validates: Requirements 4.1**
  - [ ]* 3.6 Write property test for Property 5: Branching matches a reachability model
    - **Property 5: Branching matches a reachability model**
    - **Validates: Requirements 4.2, 4.3**
  - [ ]* 3.7 Write property test for Property 6: Failure stops the run
    - **Property 6: Failure stops the run**
    - **Validates: Requirements 4.6**
  - [x] 3.8 Write integration tests for triggers, loop guard, run now, disabled workflows, role re-check, time limit, run_agent, notify and activity
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 4.7, 4.8, 4.9, 4.10, 4.11_

- [x] 4. Checkpoint: backend
  - Run `npm run test:unit` and `npm run lint`; all tests pass. Ask the user if questions arise.

- [x] 5. 2D workflow editor
  - [x] 5.1 Create `src/pages/dashboard/WorkflowsTab.jsx` and add it as a lazy-loaded tab on `ProjectDetailPage`
    - Workflow list, "New workflow" (starts with one trigger), enable toggle, Run now, delete; read-only for viewers
    - _Requirements: 1.1, 1.2, 1.9_
  - [x] 5.2 Create `src/pages/dashboard/WorkflowCanvas.jsx` with node palette, drag to add, drag to connect, pan and zoom, delete
    - Reducer built on `removeNode` and `normalizeWorkflow` from `_workflowGraph.js`
    - _Requirements: 1.3, 1.4, 1.6_
  - [x] 5.3 Add the node settings panel, live validation highlighting and save
    - _Requirements: 1.5, 1.7, 1.8, 2.9_
  - [x] 5.4 Add the executions panel with per-Node status colors, Node output view and 4 s polling while running
    - _Requirements: 5.1, 5.2, 5.3, 5.4_
  - [x] 5.5 Add `src/workflows.css` using the existing depth and 3D design tokens
    - _Requirements: 6.1_

- [x] 6. 3D workflow view
  - [x] 6.1 Create `src/three/workflowGraph3d.js`: Node cards, tube Edges with animated flow, status colors, click to select
    - _Requirements: 6.1, 6.3, 6.4_
  - [x] 6.2 Render it through `View3D` with the 2D canvas as fallback, and add the 2D/3D toggle to `WorkflowsTab.jsx`
    - _Requirements: 6.2, 6.6_
  - [x] 6.3 Add a "Workflows" step to `Workflow3DPanel.jsx`
    - _Requirements: 6.1_
  - [x] 6.4 Add the futuristic 2D canvas effects: glass Node cards with type-color glow, parallax dot grid, gradient Edges, glowing connection preview with handle highlight, add-Node spring animation
    - _Requirements: 8.1, 8.2, 8.3, 8.7, 8.8_
  - [x] 6.5 Add the live execution effects: single-canvas flow particles on active Edges, running pulse ring, success burst and failure shake
    - _Requirements: 8.4, 8.5, 8.6, 8.13_
  - [x] 6.6 Add the minimap panel with viewport rectangle and click to jump
    - _Requirements: 8.9_
  - [x] 6.7 Add 3D effects in `workflowGraph3d.js`: bloom glow, flowing light on Edge tubes, slow auto-orbit that pauses while the user orbits
    - _Requirements: 8.10, 8.11_
  - [x] 6.8 Turn every motion effect off under reduced motion, keeping static glows, and add example tests for the switch
    - _Requirements: 8.12_
  - [x] 6.11 Add the Neon, Aurora and Solar color themes as CSS variables with a toolbar picker saved in `localStorage`, and make the 3D scene read them
    - _Requirements: 9.1, 9.2_
  - [x] 6.12 Add the aurora background, Node tilt and sheen, running scan line, success confetti, failure flash and glitch, and delete dissolve
    - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_
  - [x] 6.13 Create `src/lib/workflowSound.js` with the place, connect, remove, saved, start, tick, success and failure sounds, the 80 ms priority queue and silent failure when audio is blocked
    - _Requirements: 10.9, 10.10, 10.12, 10.13_
  - [x] 6.14 Play the sounds from the editor and execution polling, and add the sound on/off button to the toolbar
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.11_
  - [x] 6.15 Add example tests for theme switching, reduced motion for Requirement 9 effects, and the sound module with a fake `AudioContext`
    - _Requirements: 9.2, 9.9, 10.6, 10.10, 10.12, 10.13_
  - [x] 6.9 Run `npm run build` and `npm run check:bundle`; confirm the editor and 3D scene are separate chunks
    - _Requirements: 6.5_
  - [ ]* 6.10 Add a smoke test in `scripts/smoke` that builds a two-node workflow and runs it
    - _Requirements: 1.2, 1.4, 1.7, 3.4_

- [x] 7. Final checkpoint
  - Run `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:bundle` and `cd infra && npx cdk synth -q`; all pass. Ask the user before deploying.

## Notes

- Tasks marked `*` are optional and can be skipped for a faster first version.
- No infrastructure changes are needed: workflows use the existing App table and worker Lambda.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "1.4", "1.5", "1.6", "2.1"] },
    { "id": 3, "tasks": ["1.7", "2.2", "3.1"] },
    { "id": 4, "tasks": ["3.2", "3.5", "3.6", "3.7"] },
    { "id": 5, "tasks": ["3.3", "3.4"] },
    { "id": 6, "tasks": ["3.8"] },
    { "id": 7, "tasks": ["4"] },
    { "id": 8, "tasks": ["5.1", "5.5", "6.1"] },
    { "id": 9, "tasks": ["5.2", "6.3"] },
    { "id": 10, "tasks": ["5.3"] },
    { "id": 11, "tasks": ["5.4", "6.2"] },
    { "id": 12, "tasks": ["6.4", "6.6", "6.7"] },
    { "id": 13, "tasks": ["6.5"] },
    { "id": 14, "tasks": ["6.8", "6.11", "6.13"] },
    { "id": 15, "tasks": ["6.12", "6.14"] },
    { "id": 16, "tasks": ["6.15"] },
    { "id": 17, "tasks": ["6.9", "6.10"] },
    { "id": 18, "tasks": ["7"] }
  ]
}
```
