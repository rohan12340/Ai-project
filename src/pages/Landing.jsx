import { Link } from "react-router-dom";
import { Aperture, ArrowRight, ArrowUpRight, BarChart3, Bot, Check, Globe2, Rocket, ShieldCheck, Sparkles, TrendingUp } from "lucide-react";
import View3D from "../components/View3D";
import StaticHeroVisual from "../components/StaticHeroVisual";

function SectionHead({ eyebrow, title, action }) {
  return (
    <div className="section-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      {action}
    </div>
  );
}
/* ═══════════════════════════════════════════
   LANDING PAGE
   ═══════════════════════════════════════════ */
export function LandingPage() {
  const features = [
    {
      Icon: Bot, title: "AI automation", color: "cyan",
      text: "Deploy intelligent agents that learn your context, handle approvals, and keep operations moving 24/7.",
      stat: "48k+ tasks / day", statColor: "",
    },
    {
      Icon: BarChart3, title: "Signal-rich analytics", color: "violet",
      text: "See the story behind every metric — live revenue forecasts, agent efficiency, and trend breakdowns.",
      stat: "+18.6% revenue", statColor: "violet",
    },
    {
      Icon: Globe2, title: "Connected by default", color: "amber",
      text: "GitHub, Slack, Salesforce, Notion — bring every tool into one living system in under 15 minutes.",
      stat: "15 min setup", statColor: "amber",
    },
    {
      Icon: ShieldCheck, title: "Enterprise control", color: "red",
      text: "Move quickly with SSO, audit logs, role-based access, and SLA-backed uptime built into every layer.",
      stat: "99.95% uptime", statColor: "",
    },
  ];

  return (
    <>
      {/* ── Hero ───────────────────────────── */}
      <section className="landing-hero">
        <div className="hero-copy">
          <span className="eyebrow"><Sparkles size={12} /> Intelligence, in motion</span>
          <h1>Build what's next with <span>autonomous intelligence.</span></h1>
          <p>
            NEXORA is the operating system for teams who turn complex
            signals into confident, real-time action.
          </p>
          <div className="hero-actions">
            <Link className="btn btn-primary" to="/register">
              Start building <ArrowUpRight size={15} />
            </Link>
            <Link className="btn btn-secondary" to="/dashboard">
              Explore platform <ArrowRight size={15} />
            </Link>
          </div>
          <div className="hero-proof">
            <span><b>98.2%</b> agent accuracy</span>
            <span><b>24k+</b> teams moving faster</span>
            <span><b>48k</b> AI tasks daily</span>
          </div>
        </div>

        {/* 3D hero stage: WebGL core (or its still version), photo card, console, proof card */}
        <div className="hero-visual hero-stage">
          <div className="hero-scene">
            <View3D kind="hero" fallback={<StaticHeroVisual />} />
          </div>

          <div className="hero-photo-frame">
            <img
              className="hero-photo"
              src="/team-workspace.jpg"
              alt="A team collaborating around laptops in a bright workspace"
            />
            <div className="hero-photo-shade" />
            <div className="hero-photo-topline">
              <span className="photo-brand"><Aperture size={15} /> NEXORA STUDIO</span>
              <span className="photo-live"><span className="live-dot" /> TEAM IN SYNC</span>
            </div>
            <div className="hero-photo-caption">
              <span className="eyebrow"><Sparkles size={12} /> Better work, together</span>
              <strong>Give big ideas<br />room to grow.</strong>
            </div>
          </div>

          <div className="hero-console glass-panel">
            <div className="console-top">
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span className="live-dot" /> AI team online
              </span>
              <span className="console-score">98.2%</span>
            </div>

            <div className="console-core">
              <div className="core-ring"><Bot size={20} /></div>
              <span>Human ideas, AI momentum</span>
            </div>

            <div className="console-stats">
              <div>
                <small>Tasks this week</small>
                <strong>+28.6%</strong>
              </div>
              <div>
                <small>Time saved</small>
                <strong>12.4 hrs</strong>
              </div>
            </div>
          </div>

          <div className="photo-proof glass-panel">
            <span className="photo-proof-icon"><TrendingUp size={16} /></span>
            <div><small>Momentum, unlocked</small><strong>Less busywork. More breakthroughs.</strong></div>
          </div>
        </div>
      </section>

      {/* ── Logo band ──────────────────────── */}
      <section className="logo-band">
        <span>Trusted by teams building the future</span>
        <b>VERTEX</b><b>orbital</b><b>LOOPLINE</b><b>north/</b><b>ARC</b>
      </section>

      {/* ── Feature cards ──────────────────── */}
      <section className="landing-section">
        <SectionHead
          eyebrow="One intelligent layer"
          title="Clarity at the speed of change."
          action={<Link className="text-link" to="/features">Explore capabilities <ArrowRight size={13} /></Link>}
        />
        <div className="feature-grid">
          {features.map(({ Icon, title, text, stat, statColor, color }) => (
            <article className="feature-card" key={title}>
              <div className={`feature-icon-wrap ${color === "violet" ? "violet" : color === "amber" ? "amber" : color === "red" ? "red" : ""}`}>
                <Icon size={20} color={
                  color === "violet" ? "var(--secondary)" :
                  color === "amber"  ? "var(--amber)"     :
                  color === "red"    ? "var(--red)"       :
                  "var(--primary)"
                } />
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
              <span className={`feature-stat${statColor ? ` ${statColor}` : ""}`}>
                <Check size={10} /> {stat}
              </span>
              <ArrowUpRight className="feature-arrow" size={16} />
            </article>
          ))}
        </div>
      </section>

      {/* ── CTA ────────────────────────────── */}
      <section className="landing-cta">
        <span className="eyebrow"><Rocket size={12} /> The next move is yours</span>
        <h2>Make intelligence operational.</h2>
        <Link className="btn btn-primary" to="/register">
          Get started <ArrowUpRight size={15} />
        </Link>
      </section>
    </>
  );
}

