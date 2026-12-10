import os from "node:os";
import net from "node:net";
import path from "node:path";
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIST = path.join(ROOT, "dist");

async function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

if (!existsSync(path.join(DIST, "index.html"))) {
  console.error("smoke: dist/ is missing; run npm run build first");
  process.exit(1);
}

const { startTestServer } = await import("../test-server.mjs");
const port = await freePort();
const server = await startTestServer({ port, adminEmails: "smoke@example.com" });
let browser;
try {
  browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${server.url}/`, { waitUntil: "domcontentloaded" });
  await page.goto(`${server.url}/register`, { waitUntil: "domcontentloaded" });
  await page.getByText("Work email", { exact: true }).waitFor();
  await page.getByText("Password", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Continue" }).waitFor();
  await page.goto(`${server.url}/login`, { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Password" }).waitFor();
  if (errors.length) throw new Error(errors.join("; "));
  console.log("smoke: PASS");
} catch (error) {
  console.error(`smoke: FAIL: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await server.close();
}
