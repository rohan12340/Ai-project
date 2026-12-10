import { useEffect, useState } from "react";
import { RefreshCw, Sparkles, X } from "lucide-react";

const CHECK_MS = 60_000;

function currentEntryScript() {
  const el = document.querySelector('script[type="module"][src*="/assets/"]');
  return el ? el.getAttribute("src") : "";
}

function extractEntryScript(html) {
  const m = html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+)"/i);
  return m ? m[1] : "";
}

/** Polls /index.html (no-store) and shows a Reload banner whenever a new AWS build is live. */
export default function UpdatePrompt() {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const initial = currentEntryScript();
    if (!initial) return undefined;

    let active = true;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`/index.html?t=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const html = await res.text();
        const latest = extractEntryScript(html);
        if (active && latest && latest !== initial) {
          setUpdateReady(true);
        }
      } catch {
        /* ignore offline / transient network errors */
      }
    };

    const timer = setInterval(check, CHECK_MS);
    const onVis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  if (!updateReady || dismissed) return null;

  return (
    <div className="nx-update-banner" role="status" aria-live="polite">
      <span className="nx-update-icon"><Sparkles size={15} /></span>
      <div className="nx-update-copy">
        <b>New update available</b>
        <small>A newer version of NEXORA is live.</small>
      </div>
      <button type="button" className="btn btn-primary small" onClick={() => window.location.reload()}>
        <RefreshCw size={13} /> Reload
      </button>
      <button type="button" className="nx-update-close" onClick={() => setDismissed(true)} aria-label="Dismiss update notice">
        <X size={14} />
      </button>
    </div>
  );
}
