import { mkdtempSync, readFileSync, rmSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { compareTrees } from "./lib/manifest.mjs";
import { readAssemblyAssets, readAssemblySiteIndex } from "./lib/record.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BACKUP = "/home/rohan/nexora-backups/pre3d-20261118-130424";

export function checkSignupContract(records) {
  const send = records.find((r) => r.url.endsWith("/api/otp") && r.body?.action === "send");
  const verify = records.find((r) => r.url.endsWith("/api/otp") && r.body?.action === "verify");
  const register = records.find((r) => r.url.endsWith("/api/auth/register"));
  const problems = [];
  if (!send || send.body.channel !== "email" || !send.body.email || send.body.purpose !== "register") problems.push("send contract");
  if (!verify || verify.body.channel !== "email" || !verify.body.email || !/^\d{6}$/.test(String(verify.body.code)) || verify.body.purpose !== "register") problems.push("verify contract");
  if (!register || !register.body.email || !register.body.password || !verify?.response?.verificationToken || register.body.emailToken !== verify.response.verificationToken) problems.push("register contract");
  return { ok: problems.length === 0, problems };
}

async function runContract() {
  const { startTestServer } = await import("../test-server.mjs");
  const server = await startTestServer({ port: 4199, adminEmails: "" });
  const records = [];
  let browser;
  try {
    browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("response", async (response) => {
      const req = response.request();
      if (!req.url().includes("/api/")) return;
      let body;
      try { body = req.postDataJSON(); } catch {}
      let data;
      try { data = await response.json(); } catch {}
      records.push({ url: req.url(), body, response: data });
    });
    await page.goto(`${server.url}/register`);
    await page.getByText("Work email", { exact: true }).waitFor();
    await page.getByRole("textbox", { name: "Work email" }).fill("release-check@example.com");
    await page.getByText("Password", { exact: true }).locator("..").getByRole("textbox").fill("ReleaseCheck123!");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByText("Demo code:", { exact: false }).waitFor();
    await page.waitForTimeout(200);
    await page.getByRole("button", { name: "Verify and create account" }).click();
    await page.waitForTimeout(500);
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
  return records;
}

function sourceMarkers() {
  const text = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const file = path.join(dir, name);
      if (statSync(file).isDirectory()) walk(file);
      else if (file.endsWith(".js")) text.push(readFileSync(file, "utf8"));
    }
  };
  walk(path.join(ROOT, "api"));
  const joined = text.join("\n");
  return [
    ["registration", joined.includes("checkVerification(req.body.emailToken")],
    ["verification", joined.includes("vtoken:${token}")],
    ["admin", joined.includes("emailVerifiedAt")],
  ];
}

let failed = false;
const report = (label, ok, detail = "") => {
  console.log(`${ok ? "OK" : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) failed = true;
};

try {
  const records = await runContract();
  const contract = checkSignupContract(records);
  report("signup-contract", contract.ok, contract.problems.join(", "));

  const drift = compareTrees(path.join(ROOT, "api"), path.join(BACKUP, "source", "api"));
  report("api-drift", drift.equal, `${drift.changed.length} changed, ${drift.missing.length} missing, ${drift.added.length} added`);

  const markers = sourceMarkers();
  report("api-markers", markers.every(([, ok]) => ok), markers.filter(([, ok]) => !ok).map(([name]) => name).join(", "));

  const tmp = mkdtempSync(path.join(os.tmpdir(), "nexora-synth-"));
  try {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("AWS_")) delete env[key];
    env.CDK_OUTDIR = tmp;
    env.CDK_DEFAULT_REGION = "ap-south-1";
    env.AWS_SHARED_CREDENTIALS_FILE = "/dev/null";
    env.AWS_CONFIG_FILE = "/dev/null";
    env.AWS_EC2_METADATA_DISABLED = "true";
    const synth = spawnSync(process.execPath, ["bin/app.js"], { cwd: path.join(ROOT, "infra"), env, encoding: "utf8", timeout: 600_000 });
    report("offline-synthesis", synth.status === 0, synth.stderr.trim());
    if (synth.status === 0) {
      const localAssets = JSON.parse(readFileSync(path.join(tmp, "NexoraStack.assets.json"), "utf8"));
      const backupAssets = JSON.parse(readFileSync(path.join(BACKUP, "cdk.out", "NexoraStack.assets.json"), "utf8"));
      const localApi = Object.values(localAssets.files).find((v) => v.displayName === "ApiFunction/Code");
      const backupApi = Object.values(backupAssets.files).find((v) => v.displayName === "ApiFunction/Code");
      const localWorker = Object.values(localAssets.files).find((v) => v.displayName === "WorkerFunction/Code");
      const backupWorker = Object.values(backupAssets.files).find((v) => v.displayName === "WorkerFunction/Code");
      report("lambda-api-hash", localApi?.source?.assetHash === backupApi?.source?.assetHash, "unchanged");
      report("lambda-worker-hash", localWorker?.source?.assetHash === backupWorker?.source?.assetHash, "unchanged");
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
} catch (error) {
  console.error(`FAIL frontend-only: ${error.message}`);
  failed = true;
}

if (failed) process.exit(1);
