// Bundle budgets (design Performance Budgets, D14). Node built-ins only.
// `evaluateBudgets` is pure; `collectBundleFiles` and `measureGzip` read `dist/` and spawn `gzip`.
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { constants, gzipSync } from "node:zlib";
import path from "node:path";
import { parseEntryAssets } from "./entry.mjs";

/** Entry_Bundle budget in bytes after gzip -9: the earlier live entry (129,543) plus 40,960 (R23.1). */
export const ENTRY_BUDGET = 170503;
/** Combined 3D_Chunks budget in bytes after gzip -9 (R23.3). */
export const THREE_D_BUDGET = 256000;
/** Every 3D_Chunk contains this string, and no entry file may (D14, R23.2). */
export const THREE_MARKER = "WebGLRenderer";

export const GZIP_METHOD = "gzip -9";
export const FALLBACK_METHOD = "zlib level 9 (fallback)";

const JS_FILE = /\.m?js$/i;

/** True when the path names a JavaScript file (`.js` or `.mjs`). */
export const isJavaScriptFile = (file) => JS_FILE.test(String(file));

function checkedFiles(files) {
  if (!Array.isArray(files)) throw new TypeError("evaluateBudgets expects { files: [...] }");
  return files.map((f, i) => {
    if (!f || typeof f !== "object") throw new TypeError(`files[${i}] is not an object`);
    if (typeof f.file !== "string" || !f.file) throw new TypeError(`files[${i}].file must be a non-empty string`);
    // A NaN or negative size would make a budget comparison pass silently.
    if (!Number.isSafeInteger(f.gzipBytes) || f.gzipBytes < 0) {
      throw new TypeError(`files[${i}].gzipBytes must be a non-negative integer, got ${f.gzipBytes}`);
    }
    return { file: f.file, gzipBytes: f.gzipBytes, isEntry: Boolean(f.isEntry), hasThreeMarker: Boolean(f.hasThreeMarker) };
  });
}

const total = (list) => list.reduce((sum, f) => sum + f.gzipBytes, 0);

/**
 * Applies the bundle budgets to measured files. Pure: no file system, no processes.
 * Input: `{ files: [{ file, gzipBytes, isEntry, hasThreeMarker }] }`.
 * - Entry_Bundle: every file with `isEntry`; its total must be at most `ENTRY_BUDGET`.
 * - 3D_Chunks: every JavaScript file without `isEntry` that has `hasThreeMarker`; their total must be
 *   at most `THREE_D_BUDGET`, and at least one must exist.
 * - No entry file may have `hasThreeMarker`.
 * Other files (non-entry files without the marker, non-entry non-JavaScript files) count toward nothing.
 * Returns `{ ok, entry, threeD, leaks, failures }`, where `entry` and `threeD` are
 * `{ files, bytes, budget, headroom }` and `failures` is a list of `{ rule, message }`.
 * Throws a TypeError for malformed input.
 */
export function evaluateBudgets({ files } = {}) {
  const list = checkedFiles(files);
  const entryFiles = list.filter((f) => f.isEntry);
  const threeDFiles = list.filter((f) => !f.isEntry && f.hasThreeMarker && isJavaScriptFile(f.file));
  const leaks = entryFiles.filter((f) => f.hasThreeMarker).map((f) => f.file);
  const entryBytes = total(entryFiles);
  const threeDBytes = total(threeDFiles);
  const failures = [];
  if (entryBytes > ENTRY_BUDGET) failures.push({ rule: "entry-budget", message: "Entry_Bundle over budget" });
  if (threeDBytes > THREE_D_BUDGET) failures.push({ rule: "three-d-budget", message: "3D_Chunks over budget" });
  if (!threeDFiles.length) failures.push({ rule: "no-three-d-chunk", message: "no 3D chunk found" });
  if (leaks.length) failures.push({ rule: "three-in-entry", message: `three.js code in the entry: ${leaks.join(", ")}` });
  return {
    ok: failures.length === 0,
    entry: { files: entryFiles.map((f) => f.file), bytes: entryBytes, budget: ENTRY_BUDGET, headroom: ENTRY_BUDGET - entryBytes },
    threeD: { files: threeDFiles.map((f) => f.file), bytes: threeDBytes, budget: THREE_D_BUDGET, headroom: THREE_D_BUDGET - threeDBytes },
    leaks,
    failures,
  };
}

/**
 * Gzip size of a file: the length of `gzip -9 -c -- <file>`, spawned with an argument array (no shell).
 * Only when the `gzip` command is missing does it fall back to zlib level 9, labelled `FALLBACK_METHOD`.
 * Any other gzip failure throws. `command` exists for tests. Returns `{ bytes, method }`.
 */
export function measureGzip(file, { command = "gzip" } = {}) {
  const abs = path.resolve(file);
  const r = spawnSync(command, ["-9", "-c", "--", abs], { maxBuffer: 64 * 1024 * 1024 });
  if (r.error?.code === "ENOENT") {
    return { bytes: gzipSync(readFileSync(abs), { level: constants.Z_BEST_COMPRESSION }).length, method: FALLBACK_METHOD };
  }
  if (r.error) throw new Error(`${command} -9 -c failed for ${abs}: ${r.error.message}`);
  if (r.status !== 0) {
    const why = r.signal ? `signal ${r.signal}` : `exit code ${r.status}`;
    throw new Error(`${command} -9 -c failed for ${abs} (${why}): ${String(r.stderr).trim()}`);
  }
  return { bytes: r.stdout.length, method: GZIP_METHOD };
}

// Resolves a `dist/`-relative path and refuses one that leaves `dist/`.
function insideDist(distDir, rel) {
  const abs = path.resolve(distDir, rel);
  const back = path.relative(distDir, abs);
  if (!back || back === ".." || back.startsWith(`..${path.sep}`) || path.isAbsolute(back)) {
    throw new Error(`${rel} is outside ${distDir}`);
  }
  return abs;
}

// Every regular JavaScript file under `dir`, as sorted `/`-separated paths relative to `root`.
function javaScriptFiles(root, dir = root) {
  const out = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...javaScriptFiles(root, abs));
    else if (d.isFile() && isJavaScriptFile(d.name)) out.push(path.relative(root, abs).split(path.sep).join("/"));
  }
  return out.sort();
}

function readEntryFile(distDir, file) {
  try {
    return readFileSync(insideDist(distDir, file));
  } catch (err) {
    if (err.code === "ENOENT") throw new Error(`entry file ${file} referenced by index.html is missing from ${distDir}`);
    throw err;
  }
}

function measured(distDir, file, content, isEntry) {
  const gz = measureGzip(path.join(distDir, file));
  return { file, rawBytes: content.length, gzipBytes: gz.bytes, method: gz.method, isEntry, hasThreeMarker: content.includes(THREE_MARKER) };
}

/**
 * Finds and measures the files the budgets cover in a built `dist/`:
 * - the Entry_Bundle files that `dist/index.html` references (`parseEntryAssets(...).files`, in
 *   document order), with query strings and fragments removed;
 * - the 3D_Chunks: every JavaScript file under `dist/` outside the entry that contains `THREE_MARKER`,
 *   in sorted order (D14). Other non-entry files are not listed.
 * Each file is `{ file, rawBytes, gzipBytes, method, isEntry, hasThreeMarker }`, measured with
 * `measureGzip`. Returns `{ distDir, entry, files }`, where `entry` is the `parseEntryAssets` result;
 * the value can be passed to `evaluateBudgets` as it is.
 * Throws when `index.html` is missing, when an entry file is an absolute URL, lies outside `dist/` or
 * does not exist, or when gzip fails.
 */
export function collectBundleFiles(distDir) {
  const dist = path.resolve(distDir);
  const entry = parseEntryAssets(readFileSync(path.join(dist, "index.html"), "utf8"));
  const entryFiles = [];
  for (const ref of entry.files) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref)) throw new Error(`entry file ${ref} is not a local file, so it cannot be measured`);
    const file = ref.replace(/[?#].*$/s, "");
    if (!entryFiles.includes(file)) entryFiles.push(file);
  }
  const files = entryFiles.map((file) => measured(dist, file, readEntryFile(dist, file), true));
  const entrySet = new Set(entryFiles);
  for (const file of javaScriptFiles(dist)) {
    if (entrySet.has(file)) continue;
    const content = readFileSync(path.join(dist, file));
    if (content.includes(THREE_MARKER)) files.push(measured(dist, file, content, false));
  }
  return { distDir: dist, entry, files };
}
