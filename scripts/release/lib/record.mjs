// Shared pieces of `backup.mjs` and `verify-backup.mjs`: fixed locations, the Backup check, the
// Release_Record writer and checker, and the entry-name checks. Node built-ins only.
import {
  chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { MANIFEST_NAME, MANIFEST_SELF, parseManifest, verifyManifest, writeManifest } from "./manifest.mjs";
import { BASELINE_ENTRY, compareEntries, parseEntryAssets } from "./entry.mjs";

/** The read-only Backup of the live version, taken before the 3D work. Never written. */
export const BACKUP_DIR = "/home/rohan/nexora-backups/pre3d-20261118-130424";
/** The Live_Site root; only GET requests go there. */
export const LIVE_URL = "https://d2vi9rrz7c2cd8.cloudfront.net/";
/** `displayName` of the site asset in the cloud assembly's `NexoraStack.assets.json`. */
export const SITE_ASSET = "DeploySite/Asset1";
export const API_ASSET = "ApiFunction/Code";
export const WORKER_ASSET = "WorkerFunction/Code";
export const ASSETS_FILE = "NexoraStack.assets.json";
/** The files of a Release_Record besides its `SHA256SUMS`. */
export const RECORD_FILES = Object.freeze(["BACKUP-INFO.json", "ROLLBACK.md", "live-index.html.txt"]);

const RECORD_NAME = /^release-3d-\d{8}-\d{6}$/;

/** UTC `YYYYMMDD-HHMMSS` of `date`. */
export function utcStamp(date = new Date()) {
  const iso = date.toISOString();
  return `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
}

/** True when `child` is `parent` or lies inside it (both resolved, no symlink resolution). */
export function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Lists the problems of a `verifyManifest` result as `<kind>: <path>` lines, one per bad file:
 * changed, missing, unreadable and (strict mode) unlisted.
 */
export function manifestProblems(result) {
  return [
    ...result.changed.map((p) => `changed: ${p}`),
    ...result.missing.map((p) => `missing: ${p}`),
    ...result.unreadable.map((p) => `unreadable: ${p}`),
    ...result.unlisted.map((p) => `unlisted: ${p}`),
  ];
}

/**
 * Verifies the Backup: every `SHA256SUMS` entry except the manifest's own entry (which can never
 * match) must hash correctly, and in strict mode no file besides the manifest may be unlisted, so a
 * truncated manifest cannot pass. Returns `{ ok, problems, result }`; `result` is the
 * `verifyManifest` result, or null when the manifest is missing or malformed.
 */
export function verifyBackup(dir = BACKUP_DIR) {
  let text;
  try {
    text = readFileSync(path.join(dir, MANIFEST_NAME), "utf8");
  } catch (err) {
    return { ok: false, problems: [`cannot read ${MANIFEST_SELF}: ${err.code ?? err.message}`], result: null };
  }
  let result;
  try {
    result = verifyManifest(dir, text, { skip: [MANIFEST_SELF], strict: true });
  } catch (err) {
    return { ok: false, problems: [`malformed ${MANIFEST_SELF}: ${err.message}`], result: null };
  }
  const problems = manifestProblems(result);
  return { ok: problems.length === 0, problems, result };
}

function walk(dir, visit) {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, d.name);
    if (d.isDirectory()) walk(abs, visit);
    visit(abs, d);
  }
}

/** Removes every write bit under `dir` and on `dir` itself (`chmod -R a-w`); children first. */
export function makeReadOnly(dir) {
  walk(dir, (abs, d) => {
    if (!d.isSymbolicLink()) chmodSync(abs, lstatSync(abs).mode & 0o7555);
  });
  chmodSync(dir, statSync(dir).mode & 0o7555);
}

/** Adds the owner write bit under `dir` and on `dir` itself (`chmod -R u+w`); `dir` first. */
export function makeWritable(dir) {
  chmodSync(dir, statSync(dir).mode | 0o200);
  const visit = (current) => {
    for (const d of readdirSync(current, { withFileTypes: true })) {
      const abs = path.join(current, d.name);
      if (d.isSymbolicLink()) continue;
      chmodSync(abs, lstatSync(abs).mode | 0o200);
      if (d.isDirectory()) visit(abs);
    }
  };
  visit(dir);
}

/**
 * Creates the Release_Record folder `recordDir` with the files of `RECORD_FILES` (`contents` maps
 * each name to a string or Buffer), writes its `SHA256SUMS` (sorted, without its own entry) and
 * makes the folder read-only. The parent folder is created when missing. Refuses, without writing
 * anything, when `recordDir` already exists or a file's content is missing. Returns the manifest text.
 */
export function writeRecord(recordDir, contents) {
  for (const name of RECORD_FILES) {
    const v = contents?.[name];
    if (typeof v !== "string" && !Buffer.isBuffer(v)) throw new Error(`no content for ${name}`);
  }
  if (existsSync(recordDir)) throw new Error(`the Release_Record folder already exists: ${recordDir}`);
  mkdirSync(path.dirname(recordDir), { recursive: true });
  mkdirSync(recordDir); // throws EEXIST if another run created it in the meantime
  for (const name of RECORD_FILES) writeFileSync(path.join(recordDir, name), contents[name], { flag: "wx" });
  const manifest = writeManifest(recordDir, { files: [...RECORD_FILES] });
  makeReadOnly(recordDir);
  return manifest;
}

/**
 * Re-checks a Release_Record: its `SHA256SUMS` in strict mode (every listed file unchanged, no
 * unlisted file besides the manifest), every file of `RECORD_FILES` listed, and no write bit on the
 * folder or anything in it. Returns `{ ok, problems, result }` with one `<kind>: <path>` line per
 * problem.
 */
export function verifyRecord(recordDir) {
  const problems = [];
  let st;
  try {
    st = statSync(recordDir);
  } catch (err) {
    return { ok: false, problems: [`cannot read the Release_Record folder: ${err.code ?? err.message}`], result: null };
  }
  if (!st.isDirectory()) return { ok: false, problems: ["the Release_Record path is not a folder"], result: null };
  let text = null;
  try {
    text = readFileSync(path.join(recordDir, MANIFEST_NAME), "utf8");
  } catch (err) {
    problems.push(`missing: ${MANIFEST_SELF} (${err.code ?? err.message})`);
  }
  let result = null;
  if (text !== null) {
    try {
      result = verifyManifest(recordDir, text, { strict: true });
      problems.push(...manifestProblems(result));
      const listed = new Set(parseManifest(text).map((e) => e.path));
      for (const name of RECORD_FILES) if (!listed.has(`./${name}`)) problems.push(`not listed in ${MANIFEST_SELF}: ./${name}`);
    } catch (err) {
      problems.push(`malformed ${MANIFEST_SELF}: ${err.message}`);
    }
  }
  if (st.mode & 0o222) problems.push("writable: . (the folder itself)");
  walk(recordDir, (abs, d) => {
    if (!d.isSymbolicLink() && lstatSync(abs).mode & 0o222) problems.push(`writable: ./${path.relative(recordDir, abs)}`);
  });
  return { ok: problems.length === 0, problems, result };
}

/** The newest `release-3d-<YYYYMMDD-HHMMSS>` folder in `backupsDir`, or null when there is none. */
export function findNewestRecord(backupsDir) {
  let names;
  try {
    names = readdirSync(backupsDir, { withFileTypes: true });
  } catch {
    return null;
  }
  const records = names.filter((d) => d.isDirectory() && RECORD_NAME.test(d.name)).map((d) => d.name).sort();
  return records.length ? path.join(backupsDir, records.at(-1)) : null;
}

function one(list) {
  if (list.length === 0) return null;
  return list.length === 1 ? list[0] : [...list];
}

/** `{ js, css }` of an `index.html`: a single name as a string, several as an array, none as null. */
export function entrySummary(html) {
  const p = parseEntryAssets(html);
  return { js: one(p.js), css: one(p.css) };
}

/**
 * Checks that each named `index.html` references exactly the baseline entry (`BASELINE_ENTRY`).
 * `sources` is `[{ label, html }]`. Returns `{ ok, rows: [{ label, js, css, matches }] }`, with the
 * full js and css lists of each source, so a difference can be printed with all lists.
 */
export function checkEntries(sources, expected = BASELINE_ENTRY) {
  const rows = sources.map(({ label, html }) => {
    const p = parseEntryAssets(html);
    return { label, js: p.js, css: p.css, matches: compareEntries(p, expected).equal };
  });
  return { ok: rows.every((r) => r.matches), rows };
}

/**
 * Reads the file assets of a cloud assembly's `NexoraStack.assets.json`.
 * Returns a Map of `displayName` to `{ hash, sourcePath, packaging }`, where `sourcePath` is
 * absolute and checked to stay inside `cdkOut`.
 */
export function readAssemblyAssets(cdkOut) {
  const json = JSON.parse(readFileSync(path.join(cdkOut, ASSETS_FILE), "utf8"));
  const out = new Map();
  for (const [hash, asset] of Object.entries(json.files ?? {})) {
    const name = asset?.displayName;
    const rel = asset?.source?.path;
    if (typeof name !== "string" || typeof rel !== "string") continue;
    const sourcePath = path.resolve(cdkOut, rel);
    if (!isInside(sourcePath, cdkOut)) throw new Error(`asset ${name} points outside the assembly: ${rel}`);
    out.set(name, { hash, sourcePath, packaging: asset.source.packaging });
  }
  return out;
}

/**
 * The `index.html` inside the site asset (`SITE_ASSET`) of a cloud assembly. The asset source must
 * be a folder (zip packaging of a directory, as `BucketDeployment` emits it).
 * Returns `{ hash, file, html }`.
 */
export function readAssemblySiteIndex(cdkOut) {
  const asset = readAssemblyAssets(cdkOut).get(SITE_ASSET);
  if (!asset) throw new Error(`no ${SITE_ASSET} asset in ${ASSETS_FILE}`);
  if (!statSync(asset.sourcePath).isDirectory()) throw new Error(`the ${SITE_ASSET} asset source is not a folder: ${asset.sourcePath}`);
  const file = path.join(asset.sourcePath, "index.html");
  return { hash: asset.hash, file, html: readFileSync(file, "utf8") };
}
