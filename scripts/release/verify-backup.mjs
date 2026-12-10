// Re-checks the Backup and a Release_Record at any time (the gates run it after the build, and the
// release runs it again after the deploy). Read-only: writes nothing.
//
// Usage: node scripts/release/verify-backup.mjs [<record dir>] [--backup <dir>]
//   <record dir>    the Release_Record to check (default: the newest backups/release-3d-* folder)
//   --backup <dir>  testing: check <dir> instead of the Backup
//
// Checks:
//   - the Backup's SHA256SUMS: every entry except the manifest's own entry hashes correctly, and no
//     file besides the manifest is unlisted (strict mode)
//   - the Release_Record's SHA256SUMS in strict mode, BACKUP-INFO.json, ROLLBACK.md and
//     live-index.html.txt all listed, and no write bit on the folder or its files
//
// Exit codes: 0 both are intact; 1 anything else, with each bad file named.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";
import { BACKUP_DIR, findNewestRecord, verifyBackup, verifyRecord } from "./lib/record.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function usage() {
  const lines = readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n");
  return lines.slice(0, lines.findIndex((l) => !l.startsWith("//"))).map((l) => l.replace(/^\/\/ ?/, "")).join("\n");
}

function report(label, dir, check, okText) {
  if (check.ok) {
    console.log(`OK    ${label} ${dir}: ${okText}`);
    return true;
  }
  console.log(`FAIL  ${label} ${dir}:`);
  for (const p of check.problems) console.log(`        ${p}`);
  return false;
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: { backup: { type: "string" }, help: { type: "boolean", short: "h", default: false } },
      strict: true,
      allowPositionals: true,
    });
  } catch (err) {
    console.error(err.message);
    return 1;
  }
  if (parsed.values.help) {
    console.log(usage());
    return 0;
  }
  if (parsed.positionals.length > 1) {
    console.error("expected at most one Release_Record folder");
    return 1;
  }
  const backup = parsed.values.backup ? path.resolve(parsed.values.backup) : BACKUP_DIR;
  let ok = true;

  const b = verifyBackup(backup);
  const r = b.result;
  ok = report("Backup", backup, b, r ? `${r.checked} of ${r.entries} entries match, skipped ${r.skipped.join(", ") || "(none)"}, 0 unlisted` : "") && ok;

  const recordDir = parsed.positionals[0] ? path.resolve(parsed.positionals[0]) : findNewestRecord(path.join(ROOT, "backups"));
  if (!recordDir) {
    console.log(`FAIL  Release_Record: no release-3d-<YYYYMMDD-HHMMSS> folder in ${path.join(ROOT, "backups")}`);
    ok = false;
  } else {
    const rec = verifyRecord(recordDir);
    ok = report("Release_Record", recordDir, rec, `${rec.result?.checked ?? 0} files match SHA256SUMS, nothing unlisted, read-only`) && ok;
  }
  console.log(ok ? "Backup and Release_Record verified." : "Verification FAILED; see the files named above.");
  return ok ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
