// Example tests for scripts/release/lib/record.mjs (the Backup check, the Release_Record writer and
// checker, the entry checks). Temporary folders only; no network, no CDK.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildManifest } from "../release/lib/manifest.mjs";
import { BASELINE_ENTRY } from "../release/lib/entry.mjs";
import {
  RECORD_FILES, checkEntries, findNewestRecord, makeWritable, readAssemblySiteIndex, utcStamp, verifyBackup,
  verifyRecord, writeRecord,
} from "../release/lib/record.mjs";

function tempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "nexora-record-test-"));
  t.after(() => {
    makeWritable(dir);
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

const html = (js, css) =>
  `<!doctype html><html><head><script type="module" crossorigin src="/${js}"></script>` +
  `<link rel="stylesheet" crossorigin href="/${css}"></head><body></body></html>`;
const BASE_HTML = html(BASELINE_ENTRY.js, BASELINE_ENTRY.css);
const contents = () => ({ "BACKUP-INFO.json": "{}\n", "ROLLBACK.md": "# Rollback\n", "live-index.html.txt": BASE_HTML });

test("utcStamp formats UTC as YYYYMMDD-HHMMSS", () => {
  assert.equal(utcStamp(new Date("2026-11-19T07:05:09.123Z")), "20261119-070509");
});

test("writeRecord writes the three files and a sorted manifest, then makes everything read-only", (t) => {
  const rec = path.join(tempDir(t), "backups", "release-3d-20261119-070509");
  const manifest = writeRecord(rec, contents());
  assert.deepEqual(manifest.trimEnd().split("\n").map((l) => l.slice(66)), RECORD_FILES.map((f) => `./${f}`).sort());
  assert.equal(readFileSync(path.join(rec, "live-index.html.txt"), "utf8"), BASE_HTML);
  for (const p of [rec, ...RECORD_FILES.map((f) => path.join(rec, f)), path.join(rec, "SHA256SUMS")]) {
    assert.equal(statSync(p).mode & 0o222, 0, `${p} has a write bit`);
  }
  const check = verifyRecord(rec);
  assert.deepEqual(check.problems, []);
  assert.equal(check.ok, true);
  assert.equal(check.result.checked, 3);
});

test("writeRecord refuses an existing folder and writes nothing into it", (t) => {
  const rec = path.join(tempDir(t), "release-3d-20261119-070509");
  mkdirSync(rec);
  assert.throws(() => writeRecord(rec, contents()), /already exists/);
  assert.equal(verifyRecord(rec).ok, false);
  assert.throws(() => writeRecord(path.join(rec, "x"), { "ROLLBACK.md": "" }), /no content for BACKUP-INFO\.json/);
});

test("verifyRecord names a changed file, an unlisted file, a dropped entry and write bits", (t) => {
  const rec = path.join(tempDir(t), "release-3d-20261119-070509");
  writeRecord(rec, contents());
  makeWritable(rec);
  appendFileSync(path.join(rec, "ROLLBACK.md"), "tampered\n");
  writeFileSync(path.join(rec, "extra.txt"), "x");
  const manifest = readFileSync(path.join(rec, "SHA256SUMS"), "utf8");
  writeFileSync(path.join(rec, "SHA256SUMS"), manifest.split("\n").filter((l) => !l.endsWith("./BACKUP-INFO.json")).join("\n"));
  const { ok, problems } = verifyRecord(rec);
  assert.equal(ok, false);
  for (const p of [
    "changed: ./ROLLBACK.md",
    "unlisted: ./BACKUP-INFO.json",
    "unlisted: ./extra.txt",
    "not listed in ./SHA256SUMS: ./BACKUP-INFO.json",
    "writable: . (the folder itself)",
    "writable: ./ROLLBACK.md",
  ]) assert.ok(problems.includes(p), `missing problem "${p}" in ${JSON.stringify(problems)}`);
});

test("findNewestRecord picks the newest release-3d folder and ignores other names", (t) => {
  const dir = tempDir(t);
  assert.equal(findNewestRecord(path.join(dir, "absent")), null);
  for (const n of ["release-3d-20261119-070509", "release-3d-20261120-000000", "release-3d-2026", "other"]) mkdirSync(path.join(dir, n));
  writeFileSync(path.join(dir, "release-3d-20991231-235959"), "a file, not a folder");
  assert.equal(findNewestRecord(dir), path.join(dir, "release-3d-20261120-000000"));
});

test("verifyBackup skips the manifest's own entry and names changed and unlisted files", (t) => {
  const bk = tempDir(t);
  mkdirSync(path.join(bk, "site"));
  writeFileSync(path.join(bk, "site", "index.html"), BASE_HTML);
  writeFileSync(path.join(bk, "site-bucket.txt"), "bucket\n");
  // Like the real Backup: the manifest lists itself (with a hash that can never match).
  const listing = buildManifest(bk) + `${"0".repeat(64)}  ./SHA256SUMS\n`;
  writeFileSync(path.join(bk, "SHA256SUMS"), listing);
  const good = verifyBackup(bk);
  assert.equal(good.ok, true, JSON.stringify(good.problems));
  assert.deepEqual(good.result.skipped, ["./SHA256SUMS"]);
  assert.equal(good.result.checked, 2);

  writeFileSync(path.join(bk, "site-bucket.txt"), "other\n");
  writeFileSync(path.join(bk, "site", "new.js"), "x");
  const bad = verifyBackup(bk);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.problems, ["changed: ./site-bucket.txt", "unlisted: ./site/new.js"]);

  rmSync(path.join(bk, "SHA256SUMS"), { force: true });
  assert.match(verifyBackup(bk).problems[0], /^cannot read \.\/SHA256SUMS/);
});

test("checkEntries passes only when every source references the baseline entry", () => {
  const sources = [
    { label: "live", html: BASE_HTML },
    { label: "site", html: BASE_HTML.replace("<head>", "<head>\n<!-- comment -->") },
  ];
  assert.equal(checkEntries(sources).ok, true);
  const res = checkEntries([...sources, { label: "asset", html: html("assets/index-DBF8Qd9H.js", BASELINE_ENTRY.css) }]);
  assert.equal(res.ok, false);
  assert.deepEqual(res.rows.map((r) => r.matches), [true, true, false]);
  assert.deepEqual(res.rows[2].js, ["assets/index-DBF8Qd9H.js"]);
});

test("readAssemblySiteIndex reads index.html from the DeploySite/Asset1 folder and rejects escapes", (t) => {
  const out = tempDir(t);
  mkdirSync(path.join(out, "asset.abc"));
  writeFileSync(path.join(out, "asset.abc", "index.html"), BASE_HTML);
  const assets = (p) => JSON.stringify({ files: { abc: { displayName: "DeploySite/Asset1", source: { path: p, packaging: "zip" } } } });
  writeFileSync(path.join(out, "NexoraStack.assets.json"), assets("asset.abc"));
  const site = readAssemblySiteIndex(out);
  assert.equal(site.hash, "abc");
  assert.equal(site.html, BASE_HTML);
  writeFileSync(path.join(out, "NexoraStack.assets.json"), assets("../outside"));
  assert.throws(() => readAssemblySiteIndex(out), /outside the assembly/);
});
