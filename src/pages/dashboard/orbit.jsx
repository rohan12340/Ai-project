import { useCallback, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Orbit, Plus } from "lucide-react";
import View3D from "../../components/View3D";
import { Button, ErrorNote } from "./ui";
import {
  buildOrbitModel, layoutOrbit, summaryText, nodeLabel, legendLinks, colorToken, COLOR_FALLBACK,
  AGENT_BRIGHTNESS, orbitSectionState,
} from "../../lib/orbitModel";

const fill = (color) => COLOR_FALLBACK[colorToken(color)];

/** Still SVG version of the orbit map; nodes are clickable (the list below gives keyboard access). */
function StaticOrbitView({ model, highlightId, onSelect, onHover }) {
  const layout = useMemo(() => layoutOrbit(model), [model]);
  return (
    <svg viewBox="-500 -230 1000 460" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false" style={{ touchAction: "pan-y" }}>
      <defs>
        <radialGradient id="orbit-core" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#c9fff6" /><stop offset=".45" stopColor="#67e8d2" /><stop offset="1" stopColor="#67e8d2" stopOpacity="0" />
        </radialGradient>
      </defs>
      {layout.rings.map((r) => <ellipse key={r} cx="0" cy="0" rx={r * 95} ry={r * 34} fill="none" stroke="#67e8d2" strokeOpacity=".18" />)}
      <circle cx="0" cy="0" r="46" fill="url(#orbit-core)" />
      {layout.projects.map(({ node, pos2 }) => {
        const c = fill(node.color);
        const circ = 2 * Math.PI * 24;
        const hl = highlightId === `project:${node.id}`;
        return (
          <g key={node.id} className="orbit-node" transform={`translate(${pos2.x.toFixed(1)} ${pos2.y.toFixed(1)})`}
            onClick={() => onSelect(node)} onMouseEnter={() => onHover(node)} onMouseLeave={() => onHover(null)}>
            <circle r="24" fill="none" stroke={c} strokeOpacity=".2" strokeWidth="3" />
            <circle r="24" fill="none" stroke={c} strokeWidth="3.5" strokeLinecap="round" transform="rotate(-90)"
              strokeDasharray={`${((circ * node.progress) / 100).toFixed(1)} ${circ.toFixed(1)}`} />
            <circle r={hl ? 15 : 12} fill={c} />
          </g>
        );
      })}
      {layout.agents.map(({ node, pos2 }) => (
        <circle key={node.id} className="orbit-node" cx={pos2.x.toFixed(1)} cy={pos2.y.toFixed(1)} r={highlightId === `agent:${node.id}` ? 8 : 6}
          fill="#a78bfa" opacity={node.enabled ? AGENT_BRIGHTNESS.enabled : AGENT_BRIGHTNESS.disabled}
          onClick={() => onSelect(node)} onMouseEnter={() => onHover(node)} onMouseLeave={() => onHover(null)} />
      ))}
    </svg>
  );
}

function OnboardingSteps() {
  return (
    <ol>
      <li><b>Create a project</b> for something you're working on.</li>
      <li><b>Add tasks</b> with a few lines of detail.</li>
      <li><b>Add an agent</b> to the project, open a task and press <b>Run</b>. It can summarize, draft, or break the task into subtasks.</li>
    </ol>
  );
}

/** Overview orbit map: active projects orbit the workspace; agents orbit their project. */
export function OrbitMapSection({ projectsQ, agentsQ, onCreateProject, showOnboarding }) {
  const navigate = useNavigate();
  const handle = useRef(null);
  const labelRef = useRef(null);
  const [focused, setFocused] = useState(null);
  const [hovered, setHovered] = useState(null);
  const state = orbitSectionState({
    projectsLoading: projectsQ.loading && !projectsQ.data, agentsLoading: agentsQ.loading && !agentsQ.data,
    error: projectsQ.error || agentsQ.error, projects: projectsQ.data?.projects,
  });
  const model = useMemo(
    () => buildOrbitModel(projectsQ.data?.projects || [], agentsQ.data?.agents || []),
    [projectsQ.data, agentsQ.data],
  );
  const layout = useMemo(() => layoutOrbit(model), [model]);
  const select = useCallback((node) => navigate(node.href), [navigate]);
  const sceneProps = useMemo(() => ({ model, onSelect: select, labelRef }), [model, select]);

  const focus = (node) => { setFocused(node); handle.current?.highlight(node); };
  const blur = () => { setFocused(null); handle.current?.highlight(null); };

  // Label for the static view; CSS hides it while the 3D scene runs (the scene draws its own label).
  const staticLabelNode = focused || hovered;
  let staticLabelStyle = null;
  if (staticLabelNode) {
    const entry = staticLabelNode.kind === "project"
      ? layout.projects.find((p) => p.node.id === staticLabelNode.id)
      : layout.agents.find((a) => a.node.id === staticLabelNode.id);
    if (entry) {
      const px = ((entry.pos2.x + 500) / 1000) * 100, py = ((entry.pos2.y + 230) / 460) * 100;
      staticLabelStyle = { left: `min(${px.toFixed(1)}%, calc(100% - 220px))`, top: `max(calc(${py.toFixed(1)}% - 52px), 4px)` };
    }
  }

  return (
    <section className="orbit-section glass-panel" aria-labelledby="orbit-title">
      <div className="card-head">
        <div>
          <span className="eyebrow">Workspace map · 3D Interactive</span>
          <h3 id="orbit-title">Workspace orbit map</h3>
          {state === "map" ? <p className="orbit-summary">{summaryText(model)} · Drag to orbit, click any node</p> : null}
        </div>
        {state === "map" ? <Link className="text-link" to="/dashboard/projects">All projects</Link> : null}
      </div>

      {state === "loading" ? <div className="orbit-box single"><div className="state-box" role="status">Loading your workspace map…</div></div> : null}
      {state === "error" ? (
        <div className="orbit-box single">
          <ErrorNote error={projectsQ.error || agentsQ.error} retry={() => { projectsQ.reload(); agentsQ.reload(); }} />
        </div>
      ) : null}
      {state === "empty" ? (
        <div className="orbit-box single">
          <div className="orbit-stage">
            <div className="orbit-empty">
              <Orbit size={26} className="muted" aria-hidden="true" />
              <h3>No projects to map yet</h3>
              {showOnboarding ? <OnboardingSteps /> : <p className="muted">Active projects and their agents appear here.</p>}
              <Button onClick={onCreateProject}><Plus size={15} /> Create a project</Button>
            </div>
          </div>
        </div>
      ) : null}
      {state === "map" ? (
        <>
          <div className="orbit-box">
            <div className="orbit-stage">
              <View3D kind="orbit" handleRef={handle} sceneProps={sceneProps}
                fallback={<StaticOrbitView model={model} highlightId={staticLabelNode ? `${staticLabelNode.kind}:${staticLabelNode.id}` : null} onSelect={select} onHover={setHovered} />} />
              <div className="orbit-label" ref={labelRef} aria-hidden="true" />
              {staticLabelStyle ? (
                <div className="orbit-label orbit-label-static visible" aria-hidden="true" style={{ ...staticLabelStyle, transform: "none" }}>{nodeLabel(staticLabelNode)}</div>
              ) : null}
            </div>
            <nav className="orbit-legend" aria-label="Orbit map list">
              <a className="skip-link" href="#orbit-after">Skip orbit map list</a>
              <h4>Projects and agents</h4>
              <ul>
                {legendLinks(model).map(({ project, agents }) => (
                  <li key={project.id}>
                    <Link to={project.href} onFocus={() => focus(project)} onBlur={blur} onMouseEnter={() => focus(project)} onMouseLeave={blur}>
                      <span className="dot" style={{ background: fill(project.color) }} />{nodeLabel(project)}
                    </Link>
                    {agents.length ? (
                      <ul>
                        {agents.map((a) => (
                          <li key={a.id}>
                            <Link to={a.href} onFocus={() => focus(a)} onBlur={blur} onMouseEnter={() => focus(a)} onMouseLeave={blur}>
                              <span className={`dot${a.enabled ? "" : " paused"}`} style={{ background: "#a78bfa" }} />{nodeLabel(a)}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            </nav>
          </div>
          {!model.agents.length ? (
            <p className="orbit-hint">Add an agent to a project to see it orbit here. <Link to="/dashboard/agents">Go to AI agents</Link></p>
          ) : null}
        </>
      ) : null}
      <span id="orbit-after" tabIndex={-1} />
    </section>
  );
}
