// Example tests for the rendered Rollback_Procedure (`ROLLBACK.md`, scripts/release/lib/rollback.mjs)
// and the files of a Release_Record (scripts/release/lib/record.mjs). The ROLLBACK.md commands are
// only parsed, never run. Temporary folders only; the real Release_Record is read, never written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listFiles, parseManifest } from "../release/lib/manifest.mjs";
import { BASELINE_ENTRY, parseEntryAssets } from "../release/lib/entry.mjs";
import { shellQuote } from "../release/lib/shell.mjs";
import { SOURCE_ITEMS, releaseRecordDir, renderRollback } from "../release/lib/rollback.mjs";
import {
  BACKUP_DIR, RECORD_FILES, entrySummary, isInside, makeWritable, verifyRecord, writeRecord,
} from "../release/lib/record.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const TS = "20261119-110226";
const REAL_RECORD = path.join(ROOT, "backups", `release-3d-${TS}`);
const LIVE = { js: "assets/index-DmxHjaOc.js", css: "assets/index-BM-B-gH6.css" };
const EIGHT = ["src", "api", "public", "index.html", "package.json", "package-lock.json", "vite.config.js", ".oxlintrc.json"];
// Every file of a Release_Record, as `listFiles` returns them (byte order).
const RECORD_LISTING = ["./BACKUP-INFO.json", "./ROLLBACK.md", "./SHA256SUMS", "./live-index.html.txt"];

/** Splits ROLLBACK.md at its `## ` headings: `[{ key, heading, lines }]`, key "A" | "B" | "C" | "delete". */
function splitSections(md) {
  const out = [];
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) {
      const heading = line.slice(3);
      const key = /^([ABC])\. /.exec(heading)?.[1] ?? (heading.startsWith("Deleting the Release_Record") ? "delete" : heading);
      out.push({ key, heading, lines: [] });
    } else if (out.length) out.at(-1).lines.push(line);
  }
  return out;
}

/** Separates a section into its prose lines and the lines of each fenced bash block. */
function splitCode(section) {
  const prose = [];
  const blocks = [];
  let block = null;
  for (const line of section.lines) {
    if (block === null && line === "```bash") block = [];
    else if (block !== null && line === "```") {
      blocks.push(block);
      block = null;
    } else if (block !== null) block.push(line);
    else prose.push(line);
  }
  assert.equal(block, null, `unclosed code block in section ${section.key}`);
  return { ...section, prose, blocks, code: blocks.flat() };
}

function rollbackDoc({ ts = TS, root = ROOT, backup = BACKUP_DIR } = {}) {
  const md = renderRollback({ ts, root, backup });
  const sections = splitSections(md).map(splitCode);
  return { md, sections, byKey: Object.fromEntries(sections.map((s) => [s.key, s])) };
}

/** Index of the first line of `lines` that contains `needle`; fails the test when there is none. */
function lineWith(lines, needle, where) {
  const i = lines.findIndex((l) => l.includes(needle));
  assert.notEqual(i, -1, `${where} has no line with ${needle}`);
  return i;
}

function tempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "nexora-rollback-test-"));
  t.after(() => {
    makeWritable(dir);
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

const html = (js, css) =>
  `<!doctype html><html><head><script type="module" crossorigin src="/${js}"></script>` +
  `<link rel="stylesheet" crossorigin href="/${css}"></head><body></body></html>`;

test("ROLLBACK.md has paths A, B and C and the Release_Record deletion, in that order, one bash block each", () => {
  const { sections } = rollbackDoc();
  assert.deepEqual(sections.map((s) => s.key), ["A", "B", "C", "delete"]);
  for (const s of sections) {
    assert.equal(s.blocks.length, 1, `section ${s.key} has ${s.blocks.length} code blocks`);
    assert.ok(s.prose.every((l) => !l.startsWith("```")), `section ${s.key} has a stray fence`);
  }
});

test("path A checks the Backup manifest without its self entry, deploys a writable temporary copy and checks for the old entry", () => {
  const { byKey } = rollbackDoc();
  const code = byKey.A.code;
  assert.equal(code[0], `ROOT=${shellQuote(ROOT)}; BK=${shellQuote(BACKUP_DIR)}`);

  const grep = lineWith(code, String.raw`grep -v '  \./SHA256SUMS$' SHA256SUMS | sha256sum -c --quiet -`, "path A");
  assert.ok(code[grep].startsWith(`cd "$BK" && `), code[grep]);
  // The pattern means the same in a grep BRE and a JS RegExp: it drops only the self entry.
  const drop = new RegExp(/grep -v '([^']*)'/.exec(code[grep])[1]);
  const h = "0".repeat(64);
  const kept = [`${h}  ./site/SHA256SUMS`, `${h}  ./SHA256SUMS.old`, `${h}  ./cdk.out/manifest.json`];
  assert.deepEqual([`${h}  ./SHA256SUMS`, ...kept].filter((l) => !drop.test(l)), kept);

  const copy = lineWith(code, `cp -a "$BK/cdk.out" "$TMP/cdk.out"`, "path A");
  assert.equal(code[copy], `TMP="$(mktemp -d)" && cp -a "$BK/cdk.out" "$TMP/cdk.out" && chmod -R u+w "$TMP/cdk.out"`);
  const deploy = lineWith(code, "cdk deploy --app", "path A");
  assert.equal(code[deploy], `cd "$ROOT/infra" && npx cdk deploy --app "$TMP/cdk.out" NexoraStack`);
  const live = lineWith(code, "live-check.mjs --expect-rollback", "path A");
  assert.equal(code[live], `cd "$ROOT" && node scripts/release/live-check.mjs --expect-rollback`);
  assert.ok(grep < copy && copy < deploy && deploy < live, `order: grep ${grep}, copy ${copy}, deploy ${deploy}, live ${live}`);

  assert.deepEqual({ ...BASELINE_ENTRY }, LIVE);
  assert.equal(code[live + 1], `# The live index.html then references ${LIVE.js} and ${LIVE.css}.`);

  const text = code.join("\n");
  assert.doesNotMatch(text, /vite build/);
  assert.doesNotMatch(text, /npm run deploy/);
  assert.doesNotMatch(text, /\bnpm\b|\bvite\b/, "path A runs neither npm nor vite");
  assert.doesNotMatch(text, /--app "\$BK/, "path A never deploys the read-only Backup folder itself");
});

test("path B runs no command before the note that the S3 restore needs the user's explicit approval", () => {
  const { byKey } = rollbackDoc();
  const b = byKey.B;
  const stop = b.lines.findIndex((l) => l.startsWith("Stop, report the error output and wait."));
  const approval = b.lines.findIndex((l) => l.includes("Only with the user's explicit approval"));
  const fence = b.lines.findIndex((l) => l.startsWith("```"));
  assert.notEqual(stop, -1, "no stop-and-report sentence");
  assert.notEqual(approval, -1, "no approval sentence");
  assert.ok(stop <= approval && approval < fence, `stop ${stop}, approval ${approval}, first fence ${fence}`);
  for (const l of b.lines.slice(0, approval + 1)) {
    assert.doesNotMatch(l, /^\s*(?:```|\$ |aws |npx |node |npm |cd |[A-Z_]+=)/, `command-like line before the approval note: ${l}`);
  }
  const code = b.code.join("\n");
  assert.match(code, /^aws s3 sync "\$BK\/site\/" "s3:\/\/\$BUCKET\/" --delete$/m);
  assert.match(code, /^aws cloudfront create-invalidation --distribution-id "\$DIST_ID" --paths "\/\*"$/m);
  for (const k of ["A", "C", "delete"]) assert.doesNotMatch(byKey[k].code.join("\n"), /\baws\b/, `section ${k} runs aws`);
});

test("path C moves the eight source items aside, then restores each from the Backup's source/, and never deploys", () => {
  const code = rollbackDoc().byKey.C.code;
  assert.equal(code[0], `ROOT=${shellQuote(ROOT)}; BK=${shellQuote(BACKUP_DIR)}`);
  const loop = code.findIndex((l) => /^for p in .+; do$/.test(l));
  assert.notEqual(loop, -1, "path C has no for loop");
  assert.deepEqual(/^for p in (.+); do$/.exec(code[loop])[1].split(" "), EIGHT);
  assert.deepEqual([...SOURCE_ITEMS], EIGHT);

  const mkdir = lineWith(code, `mkdir -p "$ROOT/rollback-aside/$STAMP"`, "path C");
  assert.ok(mkdir < loop, "the aside folder is created before the loop");
  // `&&` chains each step: the copy from the Backup runs only after the current item was moved aside.
  assert.deepEqual(code[loop + 1].trim().split(" && "), [
    `mv "$ROOT/$p" "$ROOT/rollback-aside/$STAMP/"`,
    `cp -a "$BK/source/$p" "$ROOT/$p"`,
    `chmod -R u+w "$ROOT/$p"`,
  ]);
  assert.equal(code[loop + 2], "done");
  assert.equal(code.at(-1), `cd "$ROOT" && npm ci`);

  const text = code.join("\n");
  assert.doesNotMatch(text, /npm run deploy/);
  assert.doesNotMatch(text, /vite build/);
  assert.doesNotMatch(text, /\bcdk\b/);
  assert.doesNotMatch(text, /\brm\b/, "path C moves the current files aside instead of deleting them");
});

test("no command builds or deploys from src/, ROLLBACK.md names no dist/ path, and only the deletion block removes files", () => {
  const { md, sections, byKey } = rollbackDoc();
  const code = sections.flatMap((s) => s.code);
  for (const l of code) assert.doesNotMatch(l, /vite build|npm run (?:deploy|build)/, l);
  // The prose names the two commands only to rule them out (the heading of path A).
  for (const m of md.matchAll(/vite build|npm run deploy/g)) assert.equal(md.slice(m.index - 3, m.index), "no ", `"${m[0]}" at ${m.index}`);
  assert.equal(md.includes("dist/"), false);

  assert.deepEqual(code.filter((l) => /\brm\b/.test(l)), [`chmod -R u+w "$REC" && rm -rf "$REC"`]);
  assert.match(byKey.delete.heading, /only when the user decides to/);
  assert.equal(releaseRecordDir(ROOT, TS), path.join(ROOT, "backups", `release-3d-${TS}`));
  assert.equal(byKey.delete.code[0], `REC=${shellQuote(releaseRecordDir(ROOT, TS))}`);
});

test("every block assigns each variable it uses, so each block can be pasted on its own", () => {
  for (const s of rollbackDoc().sections) {
    const text = s.code.join("\n");
    const used = new Set([...text.matchAll(/\$([A-Z_][A-Z0-9_]*)/g)].map((m) => m[1]));
    const set = new Set([...text.matchAll(/(?:^|;\s*|&&\s*)([A-Z_][A-Z0-9_]*)=/gm)].map((m) => m[1]));
    assert.ok(used.size > 0, `section ${s.key} uses no variable`);
    for (const v of used) assert.ok(set.has(v), `section ${s.key} uses $${v} without setting it`);
  }
});

test("renderRollback rejects a malformed timestamp and relative or multi-line paths", () => {
  const ok = { ts: TS, root: ROOT, backup: BACKUP_DIR };
  assert.throws(() => renderRollback({ ...ok, ts: "2026-11-19T11:02:26Z" }), /ts must be a UTC timestamp/);
  assert.throws(() => renderRollback({ ...ok, root: "ai project" }), /root must be an absolute POSIX path/);
  assert.throws(() => renderRollback({ ...ok, backup: "/tmp/a\nb" }), /backup must not contain a newline/);
});

test("writeRecord on fake Backup and live inputs leaves only BACKUP-INFO.json, ROLLBACK.md, live-index.html.txt and SHA256SUMS", (t) => {
  const tmp = tempDir(t);
  const root = path.join(tmp, "ai project");
  const backup = path.join(tmp, "nexora-backups", "pre3d-test");
  const liveHtml = html(LIVE.js, LIVE.css);
  const distHtml = html("assets/index-DBF8Qd9H.js", "assets/index-Dje7M96N.css");
  mkdirSync(path.join(root, "dist", "assets"), { recursive: true });
  writeFileSync(path.join(root, "dist", "index.html"), distHtml);
  writeFileSync(path.join(root, "dist", "assets", "index-DBF8Qd9H.js"), "console.log('3d build');\n");
  mkdirSync(path.join(backup, "site"), { recursive: true });
  writeFileSync(path.join(backup, "site", "index.html"), liveHtml);
  const distBefore = listFiles(path.join(root, "dist"));

  const recordDir = releaseRecordDir(root, TS);
  assert.equal(isInside(recordDir, path.join(root, "dist")), false);
  const info = {
    createdAt: "2026-11-19T11:02:26.000Z",
    backup,
    liveEntry: entrySummary(liveHtml),
    backupSiteEntry: entrySummary(readFileSync(path.join(backup, "site", "index.html"), "utf8")),
    localDistEntry: { ...entrySummary(distHtml), live: false },
  };
  const manifest = writeRecord(recordDir, {
    "BACKUP-INFO.json": `${JSON.stringify(info, null, 2)}\n`,
    "ROLLBACK.md": renderRollback({ ts: TS, root, backup }),
    "live-index.html.txt": Buffer.from(liveHtml),
    // Extra keys never become files: the writer writes the names of RECORD_FILES only.
    "dist/index.html": distHtml,
    "index.html": distHtml,
  });

  assert.deepEqual([...RECORD_FILES], ["BACKUP-INFO.json", "ROLLBACK.md", "live-index.html.txt"]);
  assert.deepEqual(listFiles(recordDir), RECORD_LISTING);
  assert.ok(readdirSync(recordDir, { withFileTypes: true }).every((d) => d.isFile()), "the Release_Record has a subfolder");
  assert.deepEqual(parseManifest(manifest).map((e) => e.path), ["./BACKUP-INFO.json", "./ROLLBACK.md", "./live-index.html.txt"]);
  const distBytes = distBefore.map((p) => readFileSync(path.join(root, "dist", p)));
  for (const p of listFiles(recordDir)) {
    assert.doesNotMatch(p, /(?:^|\/)dist(?:\/|$)/);
    const bytes = readFileSync(path.join(recordDir, p));
    assert.ok(distBytes.every((d) => !bytes.equals(d)), `${p} is a copy of a dist/ file`);
  }
  assert.deepEqual(listFiles(path.join(root, "dist")), distBefore);
  assert.deepEqual(verifyRecord(recordDir).problems, []);
});

test("the real Release_Record holds exactly the four files, no dist/ path, and the rendered ROLLBACK.md", (t) => {
  if (!existsSync(REAL_RECORD)) {
    t.skip(`no Release_Record at ${REAL_RECORD}`);
    return;
  }
  assert.deepEqual(listFiles(REAL_RECORD), RECORD_LISTING);
  assert.ok(readdirSync(REAL_RECORD, { withFileTypes: true }).every((d) => d.isFile()), "the Release_Record has a subfolder");
  assert.deepEqual(verifyRecord(REAL_RECORD).problems, []);
  const read = (name) => readFileSync(path.join(REAL_RECORD, name), "utf8");
  assert.equal(read("ROLLBACK.md"), renderRollback({ ts: TS, root: ROOT, backup: BACKUP_DIR }));

  const info = JSON.parse(read("BACKUP-INFO.json"));
  assert.equal(info.backup, BACKUP_DIR);
  for (const k of ["liveEntry", "backupSiteEntry", "assemblySiteEntry"]) assert.deepEqual(info[k], LIVE, k);
  assert.equal(info.localDistEntry.live, false);
  assert.equal(JSON.stringify(info).includes("dist/"), false);
  const live = parseEntryAssets(read("live-index.html.txt"));
  assert.deepEqual({ js: live.js, css: live.css }, { js: [LIVE.js], css: [LIVE.css] });
});
