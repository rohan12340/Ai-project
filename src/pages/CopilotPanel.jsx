import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight, RotateCcw, Sparkles } from "lucide-react";
import { get, post, del } from "../api";
import { useWorkspace } from "../workspace";
import { useRole } from "../orgs";
import { Markdown, fmtUsd } from "./dashboard/ui";

const PROMPTS = ["What needs my attention today?", "Which tasks are overdue?", "Summarize progress across my projects"];

export default function CopilotPanel({ full = false }) {
  const { meta } = useWorkspace();
  const { canWrite } = useRole();
  const [messages, setMessages] = useState([]);
  const [query, setQuery] = useState("");
  const [model, setModel] = useState("");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState("");
  const listRef = useRef(null);

  useEffect(() => {
    get("/api/copilot").then((d) => setMessages(d.messages)).catch(() => {});
  }, []);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, thinking]);

  const ask = async (text) => {
    const message = String(text || "").trim();
    if (!message || thinking) return;
    setQuery(""); setError(""); setThinking(true);
    setMessages((m) => [...m, { id: `pending-${Date.now()}`, role: "user", text: message }]);
    try {
      const res = await post("/api/copilot", { message, model: model || meta?.copilotModel });
      setMessages((m) => [...m.filter((x) => !String(x.id).startsWith("pending-")), res.message, res.reply]);
    } catch (e) {
      setError(e.message);
      setMessages((m) => m.filter((x) => !String(x.id).startsWith("pending-")));
      setQuery(message);
    } finally { setThinking(false); }
  };
  const clear = async () => { await del("/api/copilot"); setMessages([]); };
  const visible = full ? messages : messages.slice(-4);

  return (
    <article className={`copilot-panel glass-panel${full ? " copilot-full" : ""}`}>
      <div className="copilot-glow" />
      <div className="copilot-head">
        <div className="copilot-orb"><Sparkles size={19} /></div>
        <div><span className="eyebrow">NEXORA Copilot</span><h3>Ask about your workspace</h3></div>
        <select className="select-btn copilot-model" value={model || meta?.copilotModel || ""} onChange={(e) => setModel(e.target.value)} aria-label="Copilot model">
          {(meta?.models || []).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
      </div>

      <div className="copilot-thread" ref={listRef} aria-live="polite">
        {!visible.length && !thinking ? <p className="copilot-answer">I can see your projects, tasks and agent runs. Ask what to focus on, what's overdue, or how to set something up.</p> : null}
        {visible.map((m) => (
          <div key={m.id} className={`copilot-msg ${m.role}`}>
            {m.role === "assistant" ? <Markdown text={m.text} /> : <p>{m.text}</p>}
            {m.role === "assistant" && m.model ? <small>{meta?.models.find((x) => x.key === m.model)?.label || m.model} · {fmtUsd(m.costUsd || 0)}</small> : null}
          </div>
        ))}
        {thinking ? <div className="copilot-msg assistant"><p className="typing">Reading your workspace…</p></div> : null}
      </div>
      {error ? <small className="form-error">{error}</small> : null}

      {canWrite ? (<><form className="copilot-form" onSubmit={(e) => { e.preventDefault(); ask(query); }}>
        <Sparkles size={16} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={2000} placeholder="Ask anything about your workspace…" aria-label="Ask NEXORA Copilot" />
        <button type="submit" aria-label="Send question" disabled={thinking || !query.trim()}><ArrowUpRight size={17} /></button>
      </form>
      <div className="copilot-prompts">
        {PROMPTS.map((p) => <button type="button" key={p} onClick={() => ask(p)} disabled={thinking}>{p} <ArrowRight size={13} /></button>)}
        {messages.length ? <button type="button" onClick={clear} disabled={thinking}><RotateCcw size={12} /> Clear chat</button> : null}
      </div></>) : <p className="muted small">Viewers can read the team's Copilot history but can't ask questions.</p>}
      <div className="copilot-prompts">
        {!full ? <Link to="/dashboard/copilot">Open full chat <ArrowRight size={13} /></Link> : null}
      </div>
    </article>
  );
}
