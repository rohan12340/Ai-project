// Example tests for scripts/release/lib/budgets.mjs and scripts/check-bundle.mjs on temporary
// `dist/` folders. The property test for evaluateBudgets (Property 31) lives in budgets.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { constants, gzipSync } from "node:zlib";
import {
  ENTRY_BUDGET, FALLBACK_METHOD, GZIP_METHOD, THREE_D_BUDGET, THREE_MARKER, collectBundleFiles, evaluateBudgets,
  measureGzip,
} from "../release/lib/budgets.mjs";
import { main } from "../check-bundle.mjs";

function tempDist(t, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "nexora budgets test "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

const html = (...tags) => `<!doctype html><html><head>${tags.join("")}</head><body><div id="root"></div></body></html>`;
const script = (src) => `<script type="module" crossorigin src="${src}"></script>`;
const link = (rel, href) => `<link rel="${rel}" crossorigin href="${href}">`;
const gzipLength = (file) => spawnSync("gzip", ["-9", "-c", "--", file]).stdout.length;
const entryFile = (file, gzipBytes, hasThreeMarker = false) => ({ file, gzipBytes, isEntry: true, hasThreeMarker });
const chunk = (file, gzipBytes) => ({ file, gzipBytes, isEntry: false, hasThreeMarker: true });

test("evaluateBudgets passes at the budgets and fails one byte over", () => {
  const atLimit = evaluateBudgets({ files: [entryFile("assets/index.js", ENTRY_BUDGET - 100), entryFile("assets/index.css", 100), chunk("assets/scene3d.js", THREE_D_BUDGET)] });
  assert.equal(atLimit.ok, true);
  assert.deepEqual(atLimit.failures, []);
  assert.deepEqual(atLimit.entry, { files: ["assets/index.js", "assets/index.css"], bytes: ENTRY_BUDGET, budget: ENTRY_BUDGET, headroom: 0 });
  assert.deepEqual(atLimit.threeD.files, ["assets/scene3d.js"]);

  const over = evaluateBudgets({ files: [entryFile("assets/index.js", ENTRY_BUDGET + 1), chunk("assets/scene3d.js", THREE_D_BUDGET + 1)] });
  assert.equal(over.ok, false);
  assert.deepEqual(over.failures.map((f) => f.rule), ["entry-budget", "three-d-budget"]);
  assert.equal(over.entry.headroom, -1);
});

test("evaluateBudgets requires a 3D chunk, rejects the marker in the entry and ignores other files", () => {
  const result = evaluateBudgets({
    files: [
      entryFile("assets/index.js", 1000, true),
      { file: "assets/vendor.js", gzipBytes: 5000, isEntry: false, hasThreeMarker: false },
      { file: "assets/notes.txt", gzipBytes: 5000, isEntry: false, hasThreeMarker: true },
    ],
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.threeD, { files: [], bytes: 0, budget: THREE_D_BUDGET, headroom: THREE_D_BUDGET });
  assert.deepEqual(result.leaks, ["assets/index.js"]);
  assert.deepEqual(result.failures.map((f) => f.message), ["no 3D chunk found", "three.js code in the entry: assets/index.js"]);
});

test("evaluateBudgets throws for sizes that would make a comparison pass silently", () => {
  for (const gzipBytes of [Number.NaN, -1, 1.5, "10", undefined]) {
    assert.throws(() => evaluateBudgets({ files: [chunk("assets/scene3d.js", gzipBytes)] }), TypeError);
  }
  assert.throws(() => evaluateBudgets({}), TypeError);
});

test("collectBundleFiles measures the entry files in document order and only the marked chunks", (t) => {
  const dist = tempDist(t, {
    "index.html": html(script("/assets/index-a.js"), link("modulepreload", "./assets/vendor-b.js"), link("stylesheet", "/assets/index-c.css"), link("icon", "/favicon.svg")),
    "assets/index-a.js": "import('./scene3d-d.js');\n".repeat(50),
    "assets/vendor-b.js": "export const v = 1;\n".repeat(50),
    "assets/index-c.css": "body { color: red; }\n".repeat(50),
    "assets/scene3d-d.js": `class ${THREE_MARKER} {}\n`.repeat(50),
    "assets/lazy-e.js": "export const lazy = true;\n",
    "favicon.svg": "<svg></svg>",
  });
  const collected = collectBundleFiles(dist);
  assert.equal(collected.distDir, dist);
  assert.deepEqual(collected.entry.files, ["assets/index-a.js", "assets/vendor-b.js", "assets/index-c.css"]);
  assert.deepEqual(collected.files.map((f) => [f.file, f.isEntry, f.hasThreeMarker]), [
    ["assets/index-a.js", true, false],
    ["assets/vendor-b.js", true, false],
    ["assets/index-c.css", true, false],
    ["assets/scene3d-d.js", false, true],
  ]);
  for (const f of collected.files) {
    const abs = path.join(dist, f.file);
    assert.equal(f.method, GZIP_METHOD);
    assert.equal(f.rawBytes, readFileSync(abs).length);
    assert.equal(f.gzipBytes, gzipLength(abs), f.file);
  }
  const result = evaluateBudgets(collected);
  assert.equal(result.ok, true);
  assert.deepEqual(result.threeD.files, ["assets/scene3d-d.js"]);
});

test("collectBundleFiles refuses entry files it cannot measure", (t) => {
  const base = { "assets/scene3d.js": THREE_MARKER };
  const cases = [
    [script("/assets/missing.js"), /entry file assets\/missing\.js .* is missing/],
    [script("/../outside.js"), /outside/],
    [link("stylesheet", "https://cdn.example.com/x.css"), /not a local file/],
  ];
  for (const [tag, message] of cases) {
    assert.throws(() => collectBundleFiles(tempDist(t, { ...base, "index.html": html(tag) })), message);
  }
});

test("measureGzip falls back to zlib level 9 only when the gzip command is missing", (t) => {
  const dist = tempDist(t, { "a.js": "const a = 1;\n".repeat(100) });
  const file = path.join(dist, "a.js");
  const expected = gzipSync(readFileSync(file), { level: constants.Z_BEST_COMPRESSION }).length;
  assert.deepEqual(measureGzip(file, { command: "nexora-no-such-gzip" }), { bytes: expected, method: FALLBACK_METHOD });
  assert.throws(() => measureGzip(path.join(dist, "missing.js")), /failed for/);
});

test("check-bundle main prints the table and returns 1 when the entry holds three.js code", (t) => {
  const dist = tempDist(t, {
    "index.html": html(script("/assets/index.js")),
    "assets/index.js": `new ${THREE_MARKER}();`,
    "assets/scene3d.js": `class ${THREE_MARKER} {}`,
  });
  const lines = [];
  assert.equal(main({ distDir: dist, log: (line) => lines.push(line) }), 1);
  assert.match(lines[0], /^file\s+raw\s+gzip\s+method$/);
  assert.match(lines[1], /^assets\/index\.js\s+\d+\s+\d+\s+gzip -9$/);
  assert.ok(lines.includes("FAIL  three.js code in the entry: assets/index.js"));
  assert.equal(lines.at(-1), "\nBUDGET CHECK FAILED");
});

test("importing check-bundle.mjs prints nothing and sets no exit code", () => {
  const url = new URL("../check-bundle.mjs", import.meta.url).href;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(url)});`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, "");
});
