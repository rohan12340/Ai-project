// Bundle budgets: entry (index.html JS + CSS + modulepreloads) ≤ 170,503 B gzip -9,
// 3D chunks ≤ 256,000 B gzip -9, and no three.js code outside the 3D chunks.
// The rules live in release/lib/budgets.mjs. Exit code 0 when every budget holds, 1 otherwise.
// Importing this file runs nothing; `node scripts/check-bundle.mjs` checks `dist/`.
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectBundleFiles, evaluateBudgets } from "./release/lib/budgets.mjs";

const SELF = fileURLToPath(import.meta.url);
export const DEFAULT_DIST = path.join(path.resolve(path.dirname(SELF), ".."), "dist");

/** The report lines for measured files and their `evaluateBudgets` result. */
export function formatReport({ files }, result) {
  const lines = [["file".padEnd(40), "raw".padStart(10), "gzip".padStart(10), " method"].join(" ")];
  for (const f of files) lines.push([f.file.padEnd(40), String(f.rawBytes).padStart(10), String(f.gzipBytes).padStart(10), ` ${f.method}`].join(" "));
  const { entry, threeD } = result;
  lines.push(`\nEntry_Bundle: ${entry.bytes} B of ${entry.budget} B (headroom ${entry.headroom} B)`);
  lines.push(`3D_Chunks:    ${threeD.bytes} B of ${threeD.budget} B (headroom ${threeD.headroom} B), files: ${threeD.files.join(", ") || "none"}`);
  for (const failure of result.failures) lines.push(`FAIL  ${failure.message}`);
  lines.push(result.ok ? "\nBUDGET CHECK PASSED" : "\nBUDGET CHECK FAILED");
  return lines;
}

/** Measures `distDir`, prints the report with `log` and returns the exit code (0 pass, 1 fail). */
export function main({ distDir = DEFAULT_DIST, log = console.log } = {}) {
  const collected = collectBundleFiles(distDir);
  const result = evaluateBudgets(collected);
  for (const line of formatReport(collected, result)) log(line);
  return result.ok ? 0 : 1;
}

function runAsScript() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === SELF;
  } catch {
    return false;
  }
}

if (runAsScript()) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(`BUDGET CHECK FAILED: ${err.message}`);
    process.exitCode = 1;
  }
}
