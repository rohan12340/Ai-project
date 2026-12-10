// Property and example tests for scripts/release/lib/manifest.mjs (SHA-256 manifests in the GNU
// `sha256sum` format and file-tree comparison). Temporary folders only, each with a space in its
// name; nothing is written outside os.tmpdir().
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import fc from "fast-check";
import {
  MANIFEST_SELF, buildManifest, compareTrees, formatManifest, listFiles, parseManifest, toManifestPath, verifyManifest,
  writeManifest,
} from "../release/lib/manifest.mjs";
import { RECORD_FILES } from "../release/lib/record.mjs";

const NUM_RUNS = 100;

function tempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "nexora manifest-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Runs `fn(dir)` in a fresh folder under `parent` and removes that folder afterwards. */
function inRunDir(parent, fn) {
  const dir = mkdtempSync(path.join(parent, "run "));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Reference helpers, written independently of the module under test.
const sorted = (paths) => [...paths].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const dot = (rel) => `./${rel}`;

function writeTree(root, files) {
  mkdirSync(root, { recursive: true });
  for (const { rel, bytes } of files) {
    const abs = path.join(root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }
}

/** Drops every path that another path uses as a folder, so the remaining paths can all be files. */
function asFileSet(rels) {
  const unique = [...new Set(rels)];
  return new Set(unique.filter((p) => !unique.some((q) => q.startsWith(`${p}/`))));
}

/** Flips one byte of `bytes`; an empty file gains one byte instead. Returns a new buffer. */
function changeOneByte(bytes, pos, xor) {
  if (!bytes.length) return Buffer.from([xor]);
  const out = Buffer.from(bytes);
  out[pos % out.length] ^= xor;
  return out;
}

// Name characters: letters, digits, a space, shell punctuation and multi-byte characters (2, 3 and
// 4 bytes in UTF-8). U+FB01 sorts after the emoji in UTF-16 order but before it in byte order, so
// a sort by JavaScript string order would show up. "✚" is left out on purpose: added files use it.
const NAME_CHARS = [..."abcxyzABZ019", " ", "-", "_", ".", "'", "$", "(", "#", "é", "日", "\uFB01", "😀"];
const segmentArb = fc
  .string({ unit: fc.constantFrom(...NAME_CHARS), minLength: 1, maxLength: 6 })
  .filter((s) => s !== "." && s !== "..");
const relPathArb = fc
  .array(segmentArb, { minLength: 1, maxLength: 3 })
  .map((parts) => parts.join("/"))
  .filter((p) => p !== "SHA256SUMS");

/** 1 to 13 files `{ rel, bytes }`, sometimes with the Release_Record metadata files at the root. */
const treeArb = fc
  .record({
    entries: fc.array(fc.record({ rel: relPathArb, bytes: fc.uint8Array({ maxLength: 48 }) }), { minLength: 1, maxLength: 10 }),
    withRecordFiles: fc.boolean(),
    recordBytes: fc.array(fc.uint8Array({ maxLength: 48 }), { minLength: RECORD_FILES.length, maxLength: RECORD_FILES.length }),
  })
  .map(({ entries, withRecordFiles, recordBytes }) => {
    const all = [...entries, ...(withRecordFiles ? RECORD_FILES.map((rel, i) => ({ rel, bytes: recordBytes[i] })) : [])];
    const keep = asFileSet(all.map((e) => e.rel));
    const byRel = new Map();
    for (const e of all) if (keep.has(e.rel) && !byRel.has(e.rel)) byRel.set(e.rel, Buffer.from(e.bytes));
    return [...byRel].map(([rel, bytes]) => ({ rel, bytes }));
  });

const hex64Arb = fc.string({ unit: fc.constantFrom(..."0123456789abcdef"), minLength: 64, maxLength: 64 });

const mutationArb = fc.record({
  kind: fc.constantFrom("change", "delete", "add"),
  pick: fc.nat(),
  pos: fc.nat(),
  xor: fc.integer({ min: 1, max: 255 }),
  bytes: fc.uint8Array({ maxLength: 16 }),
});

test("Property 29: a manifest verifies an identical copy and names every changed, deleted or unlisted file", (t) => {
  // **Validates: Requirements 1.3, 26.3**
  const base = tempDir(t);
  fc.assert(
    fc.property(treeArb, fc.boolean(), hex64Arb, mutationArb, (files, selfListed, selfHash, m) =>
      inRunDir(base, (dir) => {
        const src = path.join(dir, "src tree");
        const copy = path.join(dir, "copy tree");
        writeTree(src, files);
        const n = files.length;

        // Writing: one line per file, in byte order, with the file's SHA-256; the manifest leaves itself out.
        const written = writeManifest(src);
        const hashOf = new Map(files.map((f) => [dot(f.rel), sha256(f.bytes)]));
        const expectedEntries = sorted(hashOf.keys()).map((p) => ({ path: p, hash: hashOf.get(p) }));
        assert.deepEqual(parseManifest(written), expectedEntries);
        assert.equal(readFileSync(path.join(src, "SHA256SUMS"), "utf8"), written);

        // Like the Backup, the manifest may list its own file, with a hash the finished file cannot have.
        let text = written;
        if (selfListed) {
          text = formatManifest([...expectedEntries, { path: MANIFEST_SELF, hash: selfHash }]);
          writeFileSync(path.join(src, "SHA256SUMS"), text);
        }
        const opts = selfListed ? { skip: [MANIFEST_SELF] } : {};
        const entries = n + (selfListed ? 1 : 0);
        const skipped = selfListed ? [MANIFEST_SELF] : [];
        cpSync(src, copy, { recursive: true });

        // An identical copy passes, in strict mode too, and equals the original tree.
        const clean = { changed: [], missing: [], unreadable: [], unlisted: [] };
        for (const strict of [false, true]) {
          assert.deepEqual(verifyManifest(copy, text, { ...opts, strict }), { ok: true, entries, checked: n, skipped, ...clean });
        }
        if (selfListed && sha256(Buffer.from(text)) !== selfHash) {
          assert.deepEqual(verifyManifest(copy, text).changed, [MANIFEST_SELF], "the self entry fails when it is not skipped");
        }
        assert.deepEqual(compareTrees(copy, src), { equal: true, changed: [], missing: [], added: [] });

        // One change to the copy: a changed byte, a deleted file or an added file.
        const target = files[m.pick % n];
        const targetPath = dot(target.rel);
        const extraRel = path.posix.join(path.posix.dirname(target.rel), `added ✚${m.pos % 10}`);
        if (m.kind === "change") writeFileSync(path.join(copy, target.rel), changeOneByte(target.bytes, m.pos, m.xor));
        if (m.kind === "delete") rmSync(path.join(copy, target.rel));
        if (m.kind === "add") writeFileSync(path.join(copy, extraRel), m.bytes);

        for (const strict of [false, true]) {
          const lists = {
            changed: m.kind === "change" ? [targetPath] : [],
            missing: m.kind === "delete" ? [targetPath] : [],
            unreadable: [],
            unlisted: m.kind === "add" && strict ? [dot(extraRel)] : [],
          };
          const ok = m.kind === "add" && !strict;
          assert.deepEqual(verifyManifest(copy, text, { ...opts, strict }), { ok, entries, checked: n, skipped, ...lists });
        }
        assert.deepEqual(compareTrees(copy, src), {
          equal: false,
          changed: m.kind === "change" ? [targetPath] : [],
          missing: m.kind === "delete" ? [targetPath] : [],
          added: m.kind === "add" ? [dot(extraRel)] : [],
        });
      }),
    ),
    { numRuns: NUM_RUNS },
  );
});

// Contents for the two-tree property; "a" and "b" have the same size, so a size check alone fails.
const CONTENTS = ["", "a", "b", "ab\n"].map((s) => Buffer.from(s));
const contentIndexArb = fc.option(fc.nat(CONTENTS.length - 1), { nil: null });
const pairTreesArb = fc
  .array(fc.record({ rel: relPathArb, a: contentIndexArb, b: contentIndexArb }), { maxLength: 10 })
  .map((rows) => {
    const keep = asFileSet(rows.map((r) => r.rel));
    const seen = new Set();
    return rows.filter((r) => keep.has(r.rel) && !seen.has(r.rel) && seen.add(r.rel));
  });

test("Property 29: compareTrees reports exactly the changed, missing and added paths of any two trees", (t) => {
  // **Validates: Requirements 1.3, 26.3**
  const base = tempDir(t);
  fc.assert(
    fc.property(pairTreesArb, (rows) =>
      inRunDir(base, (dir) => {
        const a = path.join(dir, "tree a");
        const b = path.join(dir, "tree b");
        writeTree(a, rows.filter((r) => r.a !== null).map((r) => ({ rel: r.rel, bytes: CONTENTS[r.a] })));
        writeTree(b, rows.filter((r) => r.b !== null).map((r) => ({ rel: r.rel, bytes: CONTENTS[r.b] })));
        const paths = (keep) => sorted(rows.filter(keep).map((r) => dot(r.rel)));
        const changed = paths((r) => r.a !== null && r.b !== null && r.a !== r.b);
        const missing = paths((r) => r.a === null && r.b !== null);
        const added = paths((r) => r.a !== null && r.b === null);
        const equal = !changed.length && !missing.length && !added.length;
        assert.deepEqual(compareTrees(a, b), { equal, changed, missing, added });
        assert.deepEqual(compareTrees(b, a), { equal, changed, missing: added, added: missing });
        assert.deepEqual(compareTrees(a, a), { equal: true, changed: [], missing: [], added: [] });
      }),
    ),
    { numRuns: NUM_RUNS },
  );
});

test("a manifest that lists its own file, like the Backup's ./SHA256SUMS, passes with that entry skipped", (t) => {
  const bk = path.join(tempDir(t), "pre3d backup");
  writeTree(bk, [
    { rel: "site/index.html", bytes: Buffer.from("<!doctype html>\n") },
    { rel: "source/src/main.jsx", bytes: Buffer.from("export {};\n") },
    { rel: "cdk.out/manifest.json", bytes: Buffer.from("{}\n") },
  ]);
  // The self line holds a hash of the unfinished manifest (here: the empty file), which can never match.
  const text = formatManifest([...parseManifest(buildManifest(bk)), { path: "./SHA256SUMS", hash: sha256(Buffer.alloc(0)) }]);
  writeFileSync(path.join(bk, "SHA256SUMS"), text);
  const clean = { changed: [], missing: [], unreadable: [], unlisted: [] };
  assert.deepEqual(verifyManifest(bk, text, { skip: [MANIFEST_SELF], strict: true }), {
    ok: true, entries: 4, checked: 3, skipped: ["./SHA256SUMS"], ...clean,
  });
  assert.deepEqual(verifyManifest(bk, text).changed, ["./SHA256SUMS"]);

  rmSync(path.join(bk, "site", "index.html"));
  writeFileSync(path.join(bk, "cdk.out", "manifest.json"), "{ }\n");
  writeFileSync(path.join(bk, "source", "SHA256SUMS"), "only the root manifest is exempt\n");
  assert.deepEqual(verifyManifest(bk, text, { skip: [MANIFEST_SELF], strict: true }), {
    ok: false, entries: 4, checked: 3, skipped: ["./SHA256SUMS"], ...clean,
    changed: ["./cdk.out/manifest.json"], missing: ["./site/index.html"], unlisted: ["./source/SHA256SUMS"],
  });
});

const HAVE_SHA256SUM = (() => {
  try {
    execFileSync("sha256sum", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

test("manifests match GNU sha256sum in both directions", { skip: !HAVE_SHA256SUM && "sha256sum is not installed" }, (t) => {
  const dir = path.join(tempDir(t), "gnu tree");
  writeTree(dir, [
    { rel: "a file.txt", bytes: Buffer.from("one\n") },
    { rel: "sub dir/é 日.bin", bytes: Buffer.from([0, 255, 10]) },
  ]);
  const text = writeManifest(dir);
  execFileSync("sha256sum", ["-c", "--quiet", "--strict", "SHA256SUMS"], { cwd: dir, stdio: "pipe" });
  const gnu = execFileSync("sha256sum", ["./a file.txt", "./sub dir/é 日.bin"], { cwd: dir, encoding: "utf8" });
  assert.equal(gnu, text);
  // Binary-mode lines (` *`) without the `./` prefix parse to the same entries.
  const binary = execFileSync("sha256sum", ["-b", "a file.txt", "sub dir/é 日.bin"], { cwd: dir, encoding: "utf8" });
  assert.deepEqual(parseManifest(binary), parseManifest(text));
  assert.equal(verifyManifest(dir, binary, { strict: true }).ok, true);
});

test("paths a sha256sum manifest cannot hold safely are rejected", (t) => {
  for (const bad of ["a\\b", "a\nb", "a\rb", "a\0b", "/etc/passwd", "../x", "a/../b", "a//b", "a/./b", "./", ""]) {
    assert.throws(() => toManifestPath(bad), Error, JSON.stringify(bad));
  }
  assert.throws(() => parseManifest(`\\${"0".repeat(64)}  ./a\\\\b\n`), /escaped file names/);
  assert.throws(() => parseManifest(`${"0".repeat(64)}  ./x\n${"1".repeat(64)}  x\n`), /duplicate path \.\/x/);
  const dir = tempDir(t);
  writeFileSync(path.join(dir, "line\nbreak"), "x");
  assert.throws(() => listFiles(dir), /backslash or newline/);
});
