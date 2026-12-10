import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './dynamic.css'
import './depth.css'
import './polish.css'
import './orgs.css'
import './email.css'
import './agents.css'
import './nexora-3d.css'
import App from './App.jsx'

function showError(msg, stack) {
  document.getElementById('root').innerHTML = `
    <div style="background:#030a10;color:#f87171;font-family:monospace;padding:32px;min-height:100vh;white-space:pre-wrap;overflow:auto">
      <div style="color:#67e8d2;font-size:20px;margin-bottom:16px">&#x26A0; Runtime crash — copy this and share it</div>
      <div style="font-size:15px;margin-bottom:12px">${String(msg).replace(/</g,'&lt;')}</div>
      <pre style="color:#94a3b8;font-size:11px;line-height:1.6">${String(stack||'').replace(/</g,'&lt;')}</pre>
    </div>`;
}

window.onerror = (msg, src, line, col, err) => {
  showError(msg, err?.stack || `${src}:${line}:${col}`);
  return true;
};
window.onunhandledrejection = (e) => {
  showError(String(e.reason), e.reason?.stack);
};

try {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
} catch (e) {
  showError(e.message, e.stack);
}
