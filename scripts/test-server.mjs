// Local_Test_Server: serves the production build (dist/) plus the real API code on 127.0.0.1,
// with an environment that can never send email or SMS, reach AWS data, or call Amazon Bedrock.
// Usage: node scripts/test-server.mjs --port 4199 [--admin a@b.c]
import http from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const DROP = /^(SMTP_|TWILIO_|RESEND_|AZURE_|AWS_|GOOGLE_|GMAIL_|USERS_TABLE$|OTP_TABLE$|APP_TABLE$|APP_SECRET_ID$|WORKER_FUNCTION_NAME$|HTTP_API_ID$|BEDROCK_REGION$)/;

export function sanitizeEnv(env, { adminEmails = "", port = 4199 } = {}) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (!DROP.test(k)) out[k] = v;
  return Object.assign(out, {
    NODE_ENV: "test",
    AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
    AWS_CONFIG_FILE: "/dev/null",
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_ACCESS_KEY_ID: "test-no-access",
    AWS_SECRET_ACCESS_KEY: "test-no-access",
    AWS_REGION: "us-east-1",
    AI_USER_DAILY_LIMIT_USD: "0",
    AI_GLOBAL_MONTHLY_LIMIT_USD: "0",
    SESSION_SECRET: randomBytes(32).toString("hex"),
    ADMIN_EMAILS: adminEmails,
    APP_URL: `http://127.0.0.1:${port}`,
  });
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon" };

export async function startTestServer({ port = 4199, adminEmails = "" } = {}) {
  const clean = sanitizeEnv(process.env, { adminEmails, port });
  for (const k of Object.keys(process.env)) if (!(k in clean)) delete process.env[k];
  Object.assign(process.env, clean);
  // API code is imported only after the environment is clean.
  const { smtpConfigured } = await import("../api/_mailer.js");
  if (smtpConfigured() || Object.keys(process.env).some((k) => k.startsWith("TWILIO_"))) throw new Error("Refusing to start: email or SMS settings are present.");
  const { default: devApi } = await import("../api/dev-middleware.js");
  if (!existsSync(path.join(DIST, "index.html"))) throw new Error("dist/ is missing: run npx vite build first.");

  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/api/")) return devApi(req, res, () => { res.statusCode = 404; res.end(); });
    const urlPath = decodeURIComponent(req.url.split("?")[0]);
    const file = path.normalize(path.join(DIST, urlPath));
    if (!file.startsWith(DIST)) { res.statusCode = 403; return res.end(); }
    let target = file;
    if (!path.extname(urlPath)) target = path.join(DIST, "index.html"); // SPA fallback
    else if (!existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; return res.end("Not found"); }
    res.setHeader("Content-Type", TYPES[path.extname(target)] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    createReadStream(target).pipe(res);
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const arg = (name, def) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : def; };
  const s = await startTestServer({ port: Number(arg("--port", 4199)), adminEmails: arg("--admin", "") });
  console.log(`Local test server on ${s.url} (demo OTP, no email/SMS, no AWS, AI disabled)`);
}
