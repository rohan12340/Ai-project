import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity, BarChart3, Bot, Cloud, Cpu, FolderKanban, ListTodo, Mail,
  Orbit, Plug, Sparkles, Volume2, VolumeX,
} from "lucide-react";
import { isSoundEnabled, playWaterDrop, setSoundEnabled } from "../../lib/waterSound";
import cloudCoreImg from "../../assets/cloud-core.jpg";
import "../../feature3d.css";

const MODULES = [
  { id: "overview", label: "3D Command", to: "/dashboard", icon: Orbit, tone: "teal" },
  { id: "projects", label: "Projects", to: "/dashboard/projects", icon: FolderKanban, tone: "teal" },
  { id: "tasks", label: "Tasks", to: "/dashboard/tasks", icon: ListTodo, tone: "blue" },
  { id: "agents", label: "AI Agents", to: "/dashboard/agents", icon: Bot, tone: "amber" },
  { id: "copilot", label: "Copilot", to: "/dashboard/copilot", icon: Sparkles, tone: "violet" },
  { id: "email", label: "Draft Email", to: "/dashboard/copilot?mode=email", icon: Mail, tone: "pink" },
  { id: "analytics", label: "Analytics", to: "/dashboard/analytics", icon: BarChart3, tone: "blue" },
  { id: "activity", label: "Activity", to: "/dashboard/activity", icon: Activity, tone: "teal" },
  { id: "integrations", label: "Integrations", to: "/dashboard/integrations", icon: Plug, tone: "amber" },
  { id: "usage", label: "AI Usage", to: "/dashboard/usage", icon: Cpu, tone: "violet" },
];

/** Futuristic 3D Dimensional Hub & Connected Feature Dock with Water SFX. */
export default function Feature3DHub({ current = "tasks", title = "3D Connected Workspace", awsTag = "Bedrock · DynamoDB · Lambda" }) {
  const [soundOn, setSoundOn] = useState(isSoundEnabled);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playWaterDrop(1.15);
  };

  return (
    <section className="f3d-hub" aria-label="Connected 3D feature dock">
      <div className="f3d-top">
        <div className="f3d-id">
          <img className="f3d-thumb" src={cloudCoreImg} alt="" loading="lazy" />
          <div>
            <span className="eyebrow">NEXORA 3D Dimension · Connected Mesh</span>
            <h3>{title}</h3>
          </div>
        </div>
        <div className="f3d-aws">
          <span className="f3d-chip amber"><Cloud size={12} /> AWS {awsTag}</span>
          <span className="f3d-chip"><i /> ap-south-1 Live</span>
          <button type="button" className="btn btn-secondary small wf3d-sound-btn" onClick={toggleSound}
            aria-pressed={soundOn} title={soundOn ? "Mute water sound effects" : "Enable water sound effects"}>
            {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span>{soundOn ? "Water SFX" : "Muted"}</span>
          </button>
        </div>
      </div>

      <nav className="f3d-dock" aria-label="Switch connected feature">
        {MODULES.map((m, i) => {
          const Icon = m.icon;
          const active = m.id === current;
          return (
            <Link key={m.id} to={m.to}
              className={`f3d-node tone-${m.tone}${active ? " is-current" : ""}`}
              onClick={() => playWaterDrop(0.92 + (i % 5) * 0.08)}>
              <span className="f3d-node-icon"><Icon size={14} /></span>
              <span>{m.label}</span>
            </Link>
          );
        })}
      </nav>
    </section>
  );
}
