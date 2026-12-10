import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, BarChart3, Bot, Check, Globe2 } from "lucide-react";
import { Marquee } from "../components/DynamicEnhancer";
import { useFlip } from "../motion/useFlip";
const FEATURES = [
  { icon: Bot, tag: "Automate", title: "AI automation", text: "Delegate repetitive work to agents that understand context and approvals.", points: ["Atlas, Mira, Orion prebuilt", "Approval-gated actions", "Live runtime controls"] },
  { icon: BarChart3, tag: "Analyze", title: "Signal-rich analytics", text: "See the story behind every metric with live NEXORA insight.", points: ["Revenue intelligence", "CSV export anywhere", "Trend + insight cards"] },
  { icon: Globe2, tag: "Connect", title: "Connected by default", text: "Bring tools, data, and team into one living system.", points: ["GitHub, Slack ready", "Salesforce, Notion open", "15-minute sync"] },
];
function LeadForm({ source }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const submit = (e) => {
    e.preventDefault();
    if (!email.includes("@")) return;
    // Best effort: notify the team, but never block the visitor from signing up.
    fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, source }) }).catch(() => {});
    setDone(true);
    setTimeout(() => navigate("/register"), 700);
  };
  if (done) return <p className="lead-done"><Check size={15} /> You are in — redirecting…</p>;
  return (
    <form className="lead-form" onSubmit={submit}>
      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" aria-label="Work email" />
      <button className="btn btn-primary" type="submit">Get started <ArrowUpRight size={15} /></button>
    </form>
  );
}
function PageHero({ eyebrow, title, accent, lede, children }) {
  return (
    <section className="public-hero">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title} {accent ? <span>{accent}</span> : null}</h1>
      <p className="page-lede">{lede}</p>
      {children}
    </section>
  );
}
export function FeaturesPage() {
  return (
    <div className="public-page">
      <PageHero eyebrow="Capabilities" title="Intelligence," accent="everywhere." lede="Three pillars turn scattered signals into confident action. Every card is live in your dashboard today.">
        <div className="hero-actions">
          <Link className="btn btn-primary" to="/register">Start building <ArrowUpRight size={16} /></Link>
          <Link className="btn btn-secondary" to="/dashboard">Explore platform <ArrowRight size={16} /></Link>
        </div>
      </PageHero>
      <Marquee items={["AI automation", "Signal-rich analytics", "Connected by default", "Live Copilot"]} />
      <section className="landing-section">
        <div className="feature-grid detailed">
          {FEATURES.map((f) => (
            <article className="feature-card tall" key={f.title}>
              <span className="feature-tag">{f.tag}</span>
              <f.icon size={22} />
              <h3>{f.title}</h3>
              <p>{f.text}</p>
              <ul className="feature-points">{f.points.map((p) => <li key={p}><Check size={13} /> {p}</li>)}</ul>
              <Link className="text-link" to="/dashboard">Try it live <ArrowUpRight size={14} /></Link>
            </article>
          ))}
        </div>
      </section>
      <section className="landing-cta">
        <span className="eyebrow">The next move is yours</span>
        <h2>Make intelligence operational.</h2>
        <LeadForm source="features" />
      </section>
    </div>
  );
}

export function PricingPage() {
  const [billing, setBilling] = useState("monthly");
  const flip = useFlip(billing);
  const plans = [
    { name: "Starter", price: "$49", text: "For small teams finding their signal.", cta: "Start with Starter", features: ["3 AI agents", "5 projects", "Weekly reports"] },
    { name: "Professional", price: "$249", text: "For teams building with momentum.", cta: "Start with Professional", featured: true, features: ["Unlimited agents", "Copilot + forecasts", "Priority support"] },
    { name: "Enterprise", price: "Custom", text: "For complex organizations at scale.", cta: "Talk to sales", features: ["SSO / SAML", "Dedicated success", "SLA 99.99%"] },
  ];
  return (
    <div className="public-page">
      <PageHero eyebrow="Pricing" title="A plan for" accent="your next chapter." lede="Start small, scale to enterprise. Switch billing anytime.">
        <div className="billing-toggle" role="tablist" aria-label="Billing period">
          {(["monthly", "yearly"]).map((m) => (
            <button key={m} role="tab" aria-selected={billing === m} className={billing === m ? "active" : ""} onClick={() => setBilling(m)} type="button">
              {m === "monthly" ? "Monthly" : "Yearly - save 20%"}
            </button>
          ))}
        </div>
      </PageHero>
      <section className="landing-section">
        <div className="pricing-grid public-pricing">
          {plans.map((p) => (
            <div className="flip-shell" {...flip.shellProps} key={p.name}>
            <article className={"price-card glass-panel" + (p.featured ? " featured" : "")}>
              <span className="plan-name">{p.name}</span>
              <strong className="plan-price">{flip.shown === "yearly" && p.price.startsWith("$") ? "$" + Math.round(parseInt(p.price.slice(1), 10) * 0.8) : p.price}</strong>
              <p>{p.text}</p>
              <ul className="feature-points">{p.features.map((f) => <li key={f}><Check size={13} /> {f}</li>)}</ul>
              <Link className={"btn " + (p.featured ? "btn-primary" : "btn-secondary")} to="/register">{p.cta}</Link>
            </article>
            </div>
          ))}
        </div>
      </section>
      <section className="landing-cta">
        <span className="eyebrow">Still deciding?</span>
        <h2>Talk to a human first.</h2>
        <Link className="btn btn-primary" to="/contact">Contact sales <ArrowRight size={16} /></Link>
      </section>
    </div>
  );
}
export function AboutPage() {
  return (
    <div className="public-page">
      <PageHero eyebrow="About NEXORA" title="We make" accent="complexity useful." lede="NEXORA is the operating system for teams who turn complex signals into confident action.">
        <div className="hero-actions">
          <Link className="btn btn-primary" to="/register">Join the movement <ArrowUpRight size={16} /></Link>
          <Link className="btn btn-secondary" to="/contact">Meet the team <ArrowRight size={16} /></Link>
        </div>
      </PageHero>
      <section className="landing-section">
        <div className="stat-band">
          {([["24k+", "teams moving faster"], ["98.2%", "agent accuracy"], ["48k", "AI tasks daily"], ["99.95%", "platform uptime"]]).map(([v, l]) => (
            <div key={l} className="stat-band-item"><strong>{v}</strong><span>{l}</span></div>
          ))}
        </div>
      </section>
      <section className="landing-cta">
        <span className="eyebrow">Our promise</span>
        <h2>Clarity at the speed of change.</h2>
        <Link className="btn btn-primary" to="/register">Start building <ArrowUpRight size={16} /></Link>
      </section>
    </div>
  );
}
export function ContactPage() {
  const [form, setForm] = useState({ name: "", email: "", message: "" });
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.includes("@") || !form.message.trim()) {
      setError("Add your name, a valid email, and a message so we can reply.");
      return;
    }
    setError(""); setSending(true);
    try {
      const res = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, source: "contact" }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't send your message. Try again.");
      setSent(true);
    } catch (err) { setError(err.message); }
    finally { setSending(false); }
  };
  return (
    <div className="public-page">
      <PageHero eyebrow="Contact" title="Let's build" accent="momentum." lede="Tell us where you want to go. A human replies within one business day." />
      <section className="landing-section contact-grid">
        <form className="contact-card glass-panel" onSubmit={submit}>
          <label>Your name<input className="form-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ada Lovelace" /></label>
          <label>Work email<input className="form-input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" /></label>
          <label>Message<textarea className="form-input" rows={4} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="We want to forecast revenue..." /></label>
          {error ? <small className="form-error">{error}</small> : null}
          {sent ? <p className="lead-done"><Check size={15} /> Message received. Meanwhile, <Link to="/register">create your workspace</Link>.</p>
            : <button className="btn btn-primary" type="submit" disabled={sending}>{sending ? "Sending…" : "Send message"}</button>}
        </form>
      </section>
    </div>
  );
}