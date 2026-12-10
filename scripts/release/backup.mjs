// Release_Process step 1 (design.md): verify the Backup, compare the live entry names with the
// Backup, check that the CDK CLI can read the Backup's cloud assembly, and write the read-only
// Release_Record `backups/release-3d-<UTC YYYYMMDD-HHMMSS>/`.
//
// Reads the Backup, `infra/cdk.out`, `dist/index.html` and the Live_Site (GET only). Writes only the
// Release_Record and one temporary folder (removed at the end). Never copies `dist/`, never writes to
// the Backup, installs nothing, and never contacts AWS.
//
// Usage: node scripts/release/backup.mjs [--dry-run] [--out-dir <dir>] [--live-html <file>] [--backup <dir>]
//   --dry-run          run every check and show the Release_Record contents; write no Release_Record
//   --out-dir <dir>    testing: create the Release_Record in <dir> instead of <root>/backups
//                      (ROLLBACK.md still names the default <root>/backups location)
//   --live-html <file> testing: read the live index.html from <file> instead of fetching it
//   --backup <dir>     testing: check <dir> instead of the Backup
//   --live-html and --backup need --dry-run or --out-dir, so the real Release_Record always
//   describes the real Backup and the fetched Live_Site.
//
// Exit codes: 0 done; 1 a check failed or could not run (fetch, cdk ls, existing Release_Record,
// usage); 2 the Backup's SHA256SUMS check failed; 3 the live, Backup site and assembly entry names
// differ from the baseline.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { compareTrees } from "./lib/manifest.mjs";
import { BASELINE_ENTRY, compareEntries, parseEntryAssets } from "./lib/entry.mjs";
import { releaseRecordDir, renderRollback } from "./lib/rollback.mjs";
import {
  API_ASSET, BACKUP_DIR, LIVE_URL, RECORD_FILES, WORKER_ASSET, checkEntries, entrySummary, isInside,
  makeWritable, readAssemblyAssets, readAssemblySiteIndex, utcStamp, verifyBackup, verifyRecord, writeRecord,
} from "./lib/record.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const INFRA = path.join(ROOT, "infra");
const STACK = "NexoraStack";
const FETCH_TIMEOUT_MS = 30_000;
const CDK_TIMEOUT_MS = 300_000;

class Stop extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const log = (...a) => console.log(...a);
const section = (title) => log(`\n== ${title}`);
const list = (v) => (v.length ? v.join(", ") : "(none)");

function parseCli(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        "dry-run": { type: "boolean", default: false },
        "out-dir": { type: "string" },
        "live-html": { type: "string" },
        backup: { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
      strict: true,
      allowPositionals: false,
    });
  } catch (err) {
    throw new Stop(1, err.message);
  }
  const v = parsed.values;
  if ((v["live-html"] || v.backup) && !v["dry-run"] && !v["out-dir"]) {
    throw new Stop(1, "--live-html and --backup are for testing and need --dry-run or --out-dir");
  }
  return {
    help: v.help,
    dryRun: v["dry-run"],
    outDir: v["out-dir"] ? path.resolve(v["out-dir"]) : null,
    liveHtml: v["live-html"] ? path.resolve(v["live-html"]) : null,
    backup: v.backup ? path.resolve(v.backup) : BACKUP_DIR,
  };
}

// R1.2: the Release_Record never goes into a folder that `vite build` or `npm run deploy` touches,
// and never into the Backup.
function checkRecordsDir(dir, backup) {
  const forbidden = [backup, BACKUP_DIR, ...["dist", "src", "api", "public", "infra"].map((p) => path.join(ROOT, p))];
  const hit = forbidden.find((f) => isInside(dir, f));
  if (hit) throw new Stop(1, `refusing to write a Release_Record inside ${hit}`);
}

// Step 1 (R1.3).
function stepManifest(backup) {
  section(`1. Backup manifest: ${backup}/SHA256SUMS`);
  const v = verifyBackup(backup);
  if (v.result) {
    const r = v.result;
    log(`entries ${r.entries}, checked ${r.checked}, skipped ${list(r.skipped)}, unlisted ${r.unlisted.length} (strict mode)`);
  }
  if (!v.ok) {
    log("The Backup failed the check. Bad files:");
    for (const p of v.problems) log(`  ${p}`);
    throw new Stop(2, "Backup manifest check failed; nothing was written. Report this and wait for instructions.");
  }
  log("OK: every listed file matches; only the manifest's own entry was skipped.");
  const r = v.result;
  return { entries: r.entries, checked: r.checked, skipped: r.skipped, ok: true, strict: true };
}

async function readLive(liveHtml) {
  if (liveHtml) {
    log(`(testing) live index.html read from ${liveHtml}`);
    return { bytes: readFileSync(liveHtml), source: `file:${liveHtml}` };
  }
  let res;
  try {
    res = await fetch(LIVE_URL, {
      method: "GET",
      headers: { accept: "text/html", "cache-control": "no-cache" },
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    throw new Stop(1, `GET ${LIVE_URL} failed: ${err.cause?.code ?? err.name}: ${err.message}`);
  }
  if (!res.ok) throw new Stop(1, `GET ${LIVE_URL} answered HTTP ${res.status}`);
  log(`GET ${LIVE_URL} -> HTTP ${res.status}`);
  return { bytes: Buffer.from(await res.arrayBuffer()), source: LIVE_URL };
}

// Step 2 (R1.4, R1.5).
async function stepEntries(backup, liveHtml) {
  section("2. Entry names: Live_Site, Backup site/index.html, assembly site asset");
  const live = await readLive(liveHtml);
  const liveText = live.bytes.toString("utf8");
  const siteFile = path.join(backup, "site", "index.html");
  const siteText = readFileSync(siteFile, "utf8");
  const cdkOut = path.join(backup, "cdk.out");
  const asset = readAssemblySiteIndex(cdkOut);
  const check = checkEntries([
    { label: `Live_Site (${live.source})`, html: liveText },
    { label: `Backup ${path.relative(backup, siteFile)}`, html: siteText },
    { label: `assembly DeploySite/Asset1 (${path.relative(backup, asset.file)})`, html: asset.html },
  ]);
  log(`expected: js ${BASELINE_ENTRY.js}, css ${BASELINE_ENTRY.css}`);
  for (const r of check.rows) log(`  ${r.matches ? "ok  " : "DIFF"} ${r.label}\n         js:  ${list(r.js)}\n         css: ${list(r.css)}`);
  if (!check.ok) throw new Stop(3, "Entry names differ; nothing was written. Report the three lists above and wait for instructions.");
  log("OK: all three reference the baseline entry.");
  return {
    live,
    liveEntry: entrySummary(liveText),
    backupSiteEntry: entrySummary(siteText),
    assemblySiteEntry: entrySummary(asset.html),
  };
}

// Step 3: information only; the rollback uses the Backup's copy.
function stepInfraCdkOut(backup) {
  section("3. infra/cdk.out compared with the Backup's cdk.out/");
  const local = path.join(INFRA, "cdk.out");
  let equal = false;
  try {
    const cmp = compareTrees(local, path.join(backup, "cdk.out"));
    equal = cmp.equal;
    if (equal) log("infra/cdk.out is identical to the Backup's cdk.out/.");
    else {
      log(`infra/cdk.out differs: ${cmp.changed.length} changed, ${cmp.missing.length} missing, ${cmp.added.length} added (information only).`);
      for (const [kind, paths] of [["changed", cmp.changed], ["missing", cmp.missing], ["added", cmp.added]]) {
        for (const p of paths.slice(0, 10)) log(`  ${kind}: ${p}`);
        if (paths.length > 10) log(`  ... ${paths.length - 10} more ${kind}`);
      }
    }
  } catch (err) {
    log(`infra/cdk.out cannot be compared (${err.code ?? err.message}); recorded as not identical (information only).`);
  }
  return equal;
}

function npxPath() {
  const beside = path.join(path.dirname(process.execPath), "npx");
  return existsSync(beside) ? beside : "npx";
}

// The CLI only reads the assembly; this environment keeps it away from AWS and keeps its caches,
// version check, telemetry and npm logs inside the temporary folder.
function cdkEnv(tmp) {
  const drop = new Set(["npm_config_cache", "npm_config_update_notifier", "cdk_home"]);
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith("AWS_") || drop.has(k.toLowerCase())) continue;
    env[k] = v;
  }
  return Object.assign(env, {
    AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
    AWS_CONFIG_FILE: "/dev/null",
    AWS_EC2_METADATA_DISABLED: "true",
    CDK_HOME: path.join(tmp, "cdk-home"),
    CDK_DISABLE_VERSION_CHECK: "true",
    CDK_DISABLE_CLI_TELEMETRY: "true",
    npm_config_cache: path.join(tmp, "npm-cache"),
    npm_config_update_notifier: "false",
  });
}

// Step 4 (R28.5).
function stepCdkList(backup) {
  section("4. AWS CDK CLI reads a writable temporary copy of the Backup's cloud assembly");
  const tmp = mkdtempSync(path.join(os.tmpdir(), "nexora-release-"));
  try {
    const copy = path.join(tmp, "cdk.out");
    cpSync(path.join(backup, "cdk.out"), copy, { recursive: true, preserveTimestamps: true });
    makeWritable(copy);
    const args = ["--no", "cdk", "ls", "--app", copy, "--no-notices"];
    log(`cd ${INFRA} && npx ${args.join(" ")}`);
    const r = spawnSync(npxPath(), args, {
      cwd: INFRA, env: cdkEnv(tmp), encoding: "utf8", timeout: CDK_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024,
    });
    if (r.error) throw new Stop(1, `cdk ls could not run: ${r.error.message}`);
    const stacks = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[A-Za-z][A-Za-z0-9-]*$/.test(s));
    if (r.status !== 0 || !stacks.includes(STACK)) {
      log(r.stdout.trim());
      log(r.stderr.trim());
      throw new Stop(1, `cdk ls exited with ${r.status ?? r.signal} and listed ${list(stacks)}; expected ${STACK}`);
    }
    log(`OK: cdk ls listed ${list(stacks)}.`);
    const cdkCli = JSON.parse(readFileSync(path.join(INFRA, "node_modules", "aws-cdk", "package.json"), "utf8")).version;
    return { stacks, cdkCli };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function lambdaAssets(backup) {
  const assets = readAssemblyAssets(path.join(backup, "cdk.out"));
  const hash = (name) => {
    const a = assets.get(name);
    if (!a) throw new Stop(1, `no ${name} asset in the Backup's NexoraStack.assets.json`);
    return a.hash;
  };
  return { api: hash(API_ASSET), worker: hash(WORKER_ASSET) };
}

// Only the entry names of the local build are read; nothing from dist/ is copied (R1.7).
function localDistEntry(liveEntry) {
  const file = path.join(ROOT, "dist", "index.html");
  if (!existsSync(file)) return { js: null, css: null, live: false };
  const html = readFileSync(file, "utf8");
  const entry = entrySummary(html);
  return { ...entry, live: compareEntries(parseEntryAssets(html), liveEntry).equal };
}

// Step 5 (R1.6, R1.7).
function stepRecord({ opts, manifest, entries, infraCdkOutMatchesBackup, cdk }) {
  section(opts.dryRun ? "5. Release_Record (dry run: nothing is written)" : "5. Release_Record");
  const now = new Date();
  const ts = utcStamp(now);
  const recordDir = opts.outDir ? path.join(opts.outDir, `release-3d-${ts}`) : releaseRecordDir(ROOT, ts);
  if (existsSync(recordDir)) throw new Stop(1, `the Release_Record folder already exists: ${recordDir}`);
  const info = {
    createdAt: now.toISOString(),
    backup: opts.backup,
    backupManifest: manifest,
    liveEntry: entries.liveEntry,
    liveSource: entries.live.source,
    backupSiteEntry: entries.backupSiteEntry,
    assemblySiteEntry: entries.assemblySiteEntry,
    siteBucket: readFileSync(path.join(opts.backup, "site-bucket.txt"), "utf8").trim(),
    lambdaAssets: lambdaAssets(opts.backup),
    infraCdkOutMatchesBackup,
    localDistEntry: localDistEntry(entries.liveEntry),
    cdkStacks: cdk.stacks,
    cdkCli: cdk.cdkCli,
    node: process.version,
  };
  const contents = {
    "BACKUP-INFO.json": `${JSON.stringify(info, null, 2)}\n`,
    "ROLLBACK.md": renderRollback({ ts, root: ROOT, backup: opts.backup }),
    "live-index.html.txt": entries.live.bytes,
  };
  log(`Release_Record: ${recordDir}`);
  log(`BACKUP-INFO.json:\n${contents["BACKUP-INFO.json"].trimEnd()}`);
  if (opts.dryRun) {
    for (const name of RECORD_FILES) log(`would write ${name} (${Buffer.byteLength(contents[name])} bytes)`);
    log("would write SHA256SUMS of those three files, then chmod -R a-w");
    return null;
  }
  const manifestText = writeRecord(recordDir, contents);
  const check = verifyRecord(recordDir);
  if (!check.ok) {
    for (const p of check.problems) log(`  ${p}`);
    throw new Stop(1, `the new Release_Record failed its own check: ${recordDir}`);
  }
  log(`SHA256SUMS:\n${manifestText.trimEnd()}`);
  log("OK: Release_Record written and made read-only (chmod -R a-w).");
  return recordDir;
}

async function main(argv) {
  const opts = parseCli(argv);
  if (opts.help) {
    const lines = readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n");
    const header = lines.slice(0, lines.findIndex((l) => !l.startsWith("//")));
    log(header.map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
    return 0;
  }
  log(`Project root: ${ROOT}`);
  log(`Backup: ${opts.backup}${opts.backup === BACKUP_DIR ? "" : " (testing override)"}`);
  checkRecordsDir(opts.outDir ?? path.join(ROOT, "backups"), opts.backup);
  const manifest = stepManifest(opts.backup);
  const entries = await stepEntries(opts.backup, opts.liveHtml);
  const infraCdkOutMatchesBackup = stepInfraCdkOut(opts.backup);
  const cdk = stepCdkList(opts.backup);
  const recordDir = stepRecord({ opts, manifest, entries, infraCdkOutMatchesBackup, cdk });
  log(`\nDone${recordDir ? `: ${recordDir}` : " (dry run)"}.`);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    const code = err instanceof Stop ? err.code : 1;
    console.error(`\nSTOP (exit ${code}): ${err instanceof Stop ? err.message : err.stack ?? err}`);
    process.exitCode = code;
  },
);
