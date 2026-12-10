import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LIVE = "https://d2vi9rrz7c2cd8.cloudfront.net";
const expectRollback = process.argv.includes("--expect-rollback");

async function fetchIndex(timeoutMs = 600_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const res = await fetch(`${LIVE}/?cache=${Date.now()}`, { cache: "no-store", headers: { "cache-control": "no-cache" } });
    if (!res.ok) throw new Error(`live index: HTTP ${res.status}`);
    const html = await res.text();
    return html;
  }
  throw new Error("live index poll timed out");
}

const failures = [];
try {
  const html = await fetchIndex();
  const js = html.match(/assets\/index-[^"' ]+\.js/)?.[0];
  const css = html.match(/assets\/index-[^"' ]+\.css/)?.[0];
  const distHtml = readFileSync(path.join(ROOT, "dist", "index.html"), "utf8");
  const distJs = distHtml.match(/assets\/index-[^"' ]+\.js/)?.[0];
  const distCss = distHtml.match(/assets\/index-[^"' ]+\.css/)?.[0];
  if (expectRollback) {
    if (js !== "assets/index-DmxHjaOc.js" || css !== "assets/index-BM-B-gH6.css") failures.push("rollback entry names");
  } else if (js !== distJs || css !== distCss) {
    failures.push(`live entry differs: js ${js}, css ${css}; local js ${distJs}, css ${distCss}`);
  }

  const health = await fetch(`${LIVE}/api/health`);
  if (health.status !== 200) failures.push(`health HTTP ${health.status}`);
  else {
    const data = await health.json();
    if (data.status !== "operational") failures.push(`health status ${data.status}`);
  }

  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await context.route("**/api/**", (route) => route.abort());
    for (const route of ["", "/features", "/pricing", "/about", "/contact", "/login", "/register"]) {
      await page.goto(`${LIVE}${route}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    }
    await page.goto(`${LIVE}/dashboard`, { waitUntil: "domcontentloaded" });
    if (!page.url().endsWith("/login")) failures.push("dashboard did not redirect to login");
    if (pageErrors.length) failures.push(`page errors: ${pageErrors.join("; ")}`);
  } finally {
    await browser.close();
  }

  if (!expectRollback) {
    const jsFiles = await Promise.all([
      fetch(`${LIVE}/${distJs}`).then((r) => r.text()).catch(() => ""),
    ]);
  }

  const register = await fetch(`${LIVE}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: `release-check-${Date.now()}@example.com`, password: "ReleaseCheck123!" }),
  });
  if (register.status !== 400) failures.push(`register probe HTTP ${register.status}`);
  else {
    const data = await register.json();
    if (!data.error?.includes("Verify your email")) failures.push(`register probe response: ${JSON.stringify(data)}`);
  }
} catch (error) {
  failures.push(error.message);
}

if (failures.length) {
  console.error("LIVE CHECK FAILED:");
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log("LIVE CHECK PASSED");
