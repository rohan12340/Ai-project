# Requirements Document

## Introduction

Project Workflows add an n8n-style visual automation builder to each NEXORA project. A user places nodes (one trigger, then actions and conditions) on a canvas, connects them, and saves the result as a workflow. When the trigger fires, the Workflow Engine runs the connected nodes in order inside the project's workspace, using the existing agents, tasks, reports and integrations. The project page shows workflows in a 3D node-graph view that matches the existing NEXORA 3D design, with a 2D fallback when 3D is unavailable.

The existing single-step automation rules stay unchanged. Scheduled (cron) triggers and third-party app nodes are out of scope for this version.

## Glossary

- **Workflow_Builder**: The browser UI on the project page for creating and editing workflows.
- **Workflow_Canvas**: The editing surface inside the Workflow_Builder where nodes are placed and connected.
- **Workflow_3D_View**: The 3D rendering of a workflow graph, built on the existing View3D component.
- **Workflow_API**: The server routes under `/api/workflows` that store and validate workflows.
- **Workflow_Engine**: The server code that runs a workflow execution, in the worker Lambda in production and in-process locally.
- **Workflow**: A saved graph of nodes and edges that belongs to one project.
- **Node**: One step in a Workflow. Its type is one of: trigger, condition, run_agent, create_task, update_task, create_report, notify.
- **Trigger_Node**: The single Node that starts a Workflow. Its event is one of: manual, task_created, task_done.
- **Condition_Node**: A Node that compares a field of the triggering task with a value and continues on its "true" or "false" output.
- **Edge**: A directed connection from one Node's output to another Node.
- **Execution**: One run of a Workflow, stored with the status and output of each Node.
- **Workspace_Role**: The user's role in the workspace: viewer, member, admin or owner.

## Requirements

### Requirement 1: Create and edit workflows

**User Story:** As a project member, I want to build a workflow visually on the project page, so that I can automate several steps without writing code.

#### Acceptance Criteria

1. WHEN a user with the member role or higher opens the Workflows tab of a project, THE Workflow_Builder SHALL show the project's Workflows and a "New workflow" button.
2. WHEN the user creates a new Workflow, THE Workflow_Canvas SHALL start with exactly one Trigger_Node.
3. WHEN the user drags a Node type from the node palette onto the Workflow_Canvas, THE Workflow_Canvas SHALL add a Node of that type at the drop position.
4. WHEN the user drags from a Node's output handle to another Node, THE Workflow_Canvas SHALL add an Edge between them.
5. WHEN the user selects a Node, THE Workflow_Builder SHALL show a settings panel with that Node type's fields.
6. WHEN the user deletes a Node, THE Workflow_Canvas SHALL remove the Node and every Edge connected to it.
7. WHEN the user saves a Workflow, THE Workflow_API SHALL store the Workflow's name, enabled flag, Nodes, Edges and layout positions.
8. WHEN a saved Workflow is opened again, THE Workflow_Canvas SHALL show the same Nodes, Edges and positions that were saved.
9. WHILE the user's Workspace_Role is viewer, THE Workflow_Builder SHALL show Workflows read-only, without edit, save, run or delete controls.

### Requirement 2: Validate workflow graphs

**User Story:** As a workspace owner, I want invalid workflows rejected before they are saved, so that executions never loop or reference missing data.

#### Acceptance Criteria

1. IF a saved Workflow does not have exactly one Trigger_Node, THEN THE Workflow_API SHALL reject it with an error naming the problem.
2. IF a saved Workflow's Edges form a cycle, THEN THE Workflow_API SHALL reject it with an error naming the problem.
3. IF an Edge references a Node id that is not in the Workflow, THEN THE Workflow_API SHALL reject the Workflow.
4. IF an Edge ends at the Trigger_Node, THEN THE Workflow_API SHALL reject the Workflow.
5. IF a Node's settings fail that Node type's input schema, THEN THE Workflow_API SHALL reject the Workflow with the Node id and the failing field.
6. IF a run_agent Node references an agent that does not exist in the project, or an autonomous agent, THEN THE Workflow_API SHALL reject the Workflow.
7. IF a Workflow has more than 25 Nodes or more than 50 Edges, THEN THE Workflow_API SHALL reject it.
8. IF a project already has 20 Workflows, THEN THE Workflow_API SHALL reject a new Workflow for that project.
9. WHEN the Workflow_Canvas holds an invalid graph, THE Workflow_Builder SHALL highlight the invalid Nodes and disable the save button.

### Requirement 3: Trigger workflows

**User Story:** As a project member, I want workflows to start on task events or by hand, so that work moves forward automatically.

#### Acceptance Criteria

1. WHEN a user creates a task in a project, THE Workflow_Engine SHALL start one Execution for each enabled Workflow in that project whose Trigger_Node event is task_created.
2. WHEN a task in a project moves to done, THE Workflow_Engine SHALL start one Execution for each enabled Workflow in that project whose Trigger_Node event is task_done.
3. IF the task that caused a trigger event was created or changed by an agent or a Workflow, THEN THE Workflow_Engine SHALL NOT start an Execution for that event.
4. WHEN a user with the member role or higher clicks "Run now" on a Workflow, THE Workflow_Engine SHALL start one Execution with the manual event.
5. WHILE a Workflow is disabled, THE Workflow_Engine SHALL NOT start Executions for it.
6. THE Workflow_Engine SHALL start each Execution asynchronously, so the API request that caused it returns without waiting for the Execution to finish.

### Requirement 4: Execute workflow nodes

**User Story:** As a project member, I want each step to run in order and use the output of earlier steps, so that the workflow does what I designed.

#### Acceptance Criteria

1. WHEN an Execution starts, THE Workflow_Engine SHALL run each Node only after every Node with an Edge into it has finished.
2. WHEN a Condition_Node finishes, THE Workflow_Engine SHALL continue only along the Edges from its matching "true" or "false" output.
3. THE Workflow_Engine SHALL mark every Node not reached by the Execution as skipped.
4. WHEN a Node finishes, THE Workflow_Engine SHALL store that Node's status, output and duration on the Execution.
5. THE Workflow_Engine SHALL allow Node settings to insert values from the triggering task and from earlier Node outputs through `{{task.title}}` style placeholders.
6. IF a Node fails, THEN THE Workflow_Engine SHALL stop the Execution, mark it failed, and mark the remaining Nodes as skipped.
7. THE Workflow_Engine SHALL run each Node with the Workspace_Role of the user who caused the trigger, re-checked when the Execution starts.
8. IF an Execution runs longer than 100 seconds, THEN THE Workflow_Engine SHALL stop it with the status "stopped" and the reason "Time limit reached".
9. WHEN a run_agent Node runs, THE Workflow_Engine SHALL run the selected agent on the triggering task through the existing agent run path, so AI spend limits apply.
10. WHEN a notify Node runs, THE Workflow_Engine SHALL deliver the message through a selected existing project integration (Slack, Discord or email).
11. WHEN an Execution finishes, THE Workflow_Engine SHALL record its final status in the project activity log.

### Requirement 5: View executions

**User Story:** As a project member, I want to see what each workflow run did, so that I can fix failing steps.

#### Acceptance Criteria

1. WHEN a user opens a Workflow, THE Workflow_Builder SHALL list its 20 most recent Executions with status, trigger and start time.
2. WHEN the user selects an Execution, THE Workflow_Canvas SHALL color each Node by its status in that Execution: succeeded, failed, skipped or running.
3. WHEN the user selects a Node while viewing an Execution, THE Workflow_Builder SHALL show that Node's stored output or error.
4. WHILE an Execution is running, THE Workflow_Builder SHALL refresh its Node statuses at least every 4 seconds.

### Requirement 6: 3D workflow view

**User Story:** As a user, I want workflows shown in the same 3D style as the rest of NEXORA, so that the project section looks consistent.

#### Acceptance Criteria

1. WHERE the browser supports WebGL and the user has not turned on reduced motion, THE Workflow_3D_View SHALL render the Workflow's Nodes as 3D cards and its Edges as connecting lines with animated flow along them.
2. WHERE the browser does not support WebGL, or the user has turned on reduced motion, THE Workflow_3D_View SHALL show the 2D Workflow_Canvas layout instead.
3. WHEN the user clicks a Node in the Workflow_3D_View, THE Workflow_Builder SHALL select that Node and show its settings panel.
4. WHILE an Execution is selected, THE Workflow_3D_View SHALL color each Node by its Execution status.
5. THE Workflow_3D_View SHALL load as a separate code chunk, so the main entry bundle stays within the existing bundle budget.
6. THE Workflow_Builder SHALL let the user switch between the 2D editor and the Workflow_3D_View.

### Requirement 7: Access and isolation

**User Story:** As an organization owner, I want workflows to stay inside their workspace, so that data never crosses between workspaces.

#### Acceptance Criteria

1. THE Workflow_API SHALL return only the Workflows and Executions of the workspace named by the request.
2. IF a user who is not a member of a workspace requests one of its Workflows, THEN THE Workflow_API SHALL respond with 404.
3. IF a user with the viewer role tries to create, change, delete or run a Workflow, THEN THE Workflow_API SHALL respond with 403.
4. THE Workflow_Engine SHALL treat task text and Node outputs as data, and SHALL NOT use them to choose which Node runs next except through Condition_Node comparisons.

### Requirement 8: Futuristic, dynamic visual style

**User Story:** As a user, I want the workflow builder to look modern, futuristic and alive, so that building automations feels engaging and fits the NEXORA 3D design.

#### Acceptance Criteria

1. THE Workflow_Canvas SHALL draw Nodes as translucent glass cards with a glowing border in a color assigned to each Node type.
2. THE Workflow_Canvas SHALL draw a background grid of points that shifts with a parallax effect when the user pans or zooms.
3. THE Workflow_Canvas SHALL draw Edges as gradient curves running from the source Node's color to the target Node's color.
4. WHILE an Execution is running, THE Workflow_Canvas SHALL show light particles moving along the active Edges in the direction of flow.
5. WHILE a Node is running, THE Workflow_Canvas SHALL show a pulsing glow ring around that Node.
6. WHEN a Node finishes with the status succeeded, THE Workflow_Canvas SHALL play a short burst animation on that Node, and WHEN a Node finishes with the status failed, THE Workflow_Canvas SHALL play a short shake animation on that Node.
7. WHEN the user adds a Node, THE Workflow_Canvas SHALL animate the Node scaling in from its drop position within 300 milliseconds.
8. WHILE the user is dragging a new connection, THE Workflow_Canvas SHALL draw a glowing preview Edge that follows the pointer and SHALL highlight the input handles of Nodes that can accept it.
9. THE Workflow_Builder SHALL show a minimap of the whole graph with the visible area marked.
10. WHILE the Workflow_3D_View is shown, THE Workflow_3D_View SHALL slowly drift the camera around the graph, and WHEN the user drags in the view, THE Workflow_3D_View SHALL let the user orbit the camera.
11. WHILE the Workflow_3D_View is shown, THE Workflow_3D_View SHALL render Nodes with a bloom glow and Edges with flowing light along them.
12. WHERE the user has turned on reduced motion, THE Workflow_Builder SHALL show all Requirement 8 effects as static styles without movement.
13. WHILE any Requirement 8 animation is running, THE Workflow_Builder SHALL keep the canvas responsive by rendering particles and glows with CSS transforms or a single canvas layer, not one DOM element per particle.

### Requirement 9: More effects and color themes

**User Story:** As a user, I want richer colors and effects in the workflow builder, so that it feels vivid and futuristic.

#### Acceptance Criteria

1. THE Workflow_Builder SHALL offer three color themes: Neon (cyan, violet, pink on navy), Aurora (green, teal, purple on near-black) and Solar (amber, orange, red on deep brown).
2. WHEN the user picks a color theme, THE Workflow_Builder SHALL apply it to Nodes, Edges, glows and the background, and SHALL remember the choice in the browser.
3. THE Workflow_Canvas SHALL show a slowly moving aurora gradient behind the dot grid in the current theme's colors.
4. WHEN the pointer moves over a Node, THE Workflow_Canvas SHALL tilt the Node card up to 8 degrees toward the pointer and move a light sheen across it.
5. WHILE an Execution is running, THE Workflow_Canvas SHALL draw a neon scan line that sweeps across the canvas.
6. WHEN an Execution finishes with the status succeeded, THE Workflow_Canvas SHALL play a confetti-style particle burst over the canvas lasting at most 1.5 seconds.
7. WHEN an Execution finishes with the status failed, THE Workflow_Canvas SHALL flash the canvas border red and show a short glitch effect on the failed Node lasting at most 600 milliseconds.
8. WHEN the user deletes a Node, THE Workflow_Canvas SHALL dissolve the Node into particles before removing it.
9. WHERE the user has turned on reduced motion, THE Workflow_Builder SHALL keep the theme colors and SHALL show the Requirement 9 effects without movement.

### Requirement 10: Sound effects

**User Story:** As a user, I want sounds when I build and run workflows, so that I hear when a step works or fails without watching the screen.

#### Acceptance Criteria

1. WHEN the user adds a Node, THE Workflow_Builder SHALL play a short "place" sound.
2. WHEN the user connects two Nodes, THE Workflow_Builder SHALL play a short "connect" sound.
3. WHEN the user deletes a Node, THE Workflow_Builder SHALL play a short "remove" sound.
4. WHEN the user saves a Workflow, THE Workflow_Builder SHALL play a short "saved" sound.
5. WHEN an Execution starts, THE Workflow_Builder SHALL play a rising "start" sound.
6. WHEN a Node finishes with the status succeeded during a watched Execution, THE Workflow_Builder SHALL play a soft tick whose pitch rises with each succeeded Node in that Execution.
7. WHEN an Execution finishes with the status succeeded, THE Workflow_Builder SHALL play a bright "success" chime.
8. WHEN an Execution finishes with the status failed or stopped, THE Workflow_Builder SHALL play a low "failure" tone.
9. THE Workflow_Builder SHALL generate every sound with the Web Audio API, without audio files.
10. WHILE the NEXORA sound setting is off, THE Workflow_Builder SHALL NOT play any sound.
11. THE Workflow_Builder SHALL show a sound on/off button that changes the shared NEXORA sound setting.
12. IF the browser blocks audio before the user has interacted with the page, THEN THE Workflow_Builder SHALL skip the sound without showing an error.
13. WHILE several sounds are due within 80 milliseconds, THE Workflow_Builder SHALL play only the most important one, in the order failure, success, start, then the rest.
