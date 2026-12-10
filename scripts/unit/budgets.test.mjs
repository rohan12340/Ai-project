// Feature: 3d-ui-refresh, Property 31: The budget check passes exactly when every budget holds.
// For any list of built files with gzip sizes, entry flags and marker flags, `evaluateBudgets` passes
// exactly when the entry total is at most 170,503 bytes, the total of non-entry JavaScript files with
// the `WebGLRenderer` marker is at most 256,000 bytes, at least one such file exists, and no entry file
// carries the marker.
// **Validates: Requirements 23.1, 23.2, 23.3, 24.3**
// Pure: no file system, no processes. Example tests live in bundleCheck.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { ENTRY_BUDGET, THREE_D_BUDGET, THREE_MARKER, evaluateBudgets } from "../release/lib/budgets.mjs";

// The oracle uses the numbers from R23.1 and R23.3, not the module's exports.
const ENTRY_LIMIT = 170503;
const THREE_D_LIMIT = 256000;

// Total sizes at the budget, one byte either side, or anywhere from 0 to a little over.
const near = (budget) => fc.constantFrom(-1, 0, 1).map((d) => budget + d);
const targetFor = (budget) => fc.oneof(near(budget), fc.integer({ min: 0, max: budget + 4096 }));
const anySize = fc.oneof(
  fc.integer({ min: 0, max: 4096 }),
  fc.integer({ min: 0, max: THREE_D_LIMIT + 2 }),
  near(ENTRY_LIMIT),
  near(THREE_D_LIMIT),
);

// Splits `total` into one to four non-negative parts that add up to it exactly.
const partsOf = (total) =>
  fc.array(fc.integer({ min: 0, max: total }), { maxLength: 3 }).map((cuts) => {
    const points = [0, ...[...cuts].sort((a, b) => a - b), total];
    return points.slice(1).map((p, i) => p - points[i]);
  });

const name = (ext) =>
  fc.tuple(fc.constantFrom("index", "vendor", "scene3d", "lazy", "other"), fc.nat(999), ext).map(([base, n, e]) => `assets/${base}-${n}${e}`);
const rarely = fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) });

// Entry files (JS or CSS) whose sizes add up to a total near the entry budget; a few carry the marker.
const entryGroup = targetFor(ENTRY_LIMIT).chain(partsOf).chain((sizes) =>
  fc.tuple(...sizes.map((gzipBytes) =>
    fc.record({ file: name(fc.constantFrom(".js", ".mjs", ".css")), gzipBytes: fc.constant(gzipBytes), isEntry: fc.constant(true), hasThreeMarker: rarely }))));

// 3D chunks whose sizes add up to a total near the 3D budget.
const threeDGroup = targetFor(THREE_D_LIMIT).chain(partsOf).chain((sizes) =>
  fc.tuple(...sizes.map((gzipBytes) =>
    fc.record({ file: name(fc.constantFrom(".js", ".mjs")), gzipBytes: fc.constant(gzipBytes), isEntry: fc.constant(false), hasThreeMarker: fc.constant(true) }))));

// Files that count toward nothing: non-entry files without the marker, and non-JavaScript files with it.
const neutralFile = fc.oneof(
  fc.record({ file: name(fc.constantFrom(".js", ".mjs", ".css", ".svg")), gzipBytes: anySize, isEntry: fc.constant(false), hasThreeMarker: fc.constant(false) }),
  fc.record({ file: name(fc.constantFrom(".css", ".svg", ".txt", ".json", ".js.map", ".mjs.map", "")), gzipBytes: anySize, isEntry: fc.constant(false), hasThreeMarker: fc.constant(true) }),
);

// Files with any combination of flags and extensions.
const randomFile = fc.record({
  file: name(fc.constantFrom(".js", ".mjs", ".css", ".svg", ".js.map", "")),
  gzipBytes: anySize,
  isEntry: fc.boolean(),
  hasThreeMarker: fc.boolean(),
});

const fileList = fc
  .tuple(
    fc.oneof(entryGroup, fc.constant([])),
    fc.oneof(threeDGroup, fc.constant([])),
    fc.array(neutralFile, { maxLength: 3 }),
    fc.array(randomFile, { maxLength: 3 }),
  )
  .chain((groups) => {
    const all = groups.flat();
    return fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length });
  });

const isJavaScript = (file) => file.endsWith(".js") || file.endsWith(".mjs");

// Independent statement of the budget rules (design Performance Budgets, D14).
function expected(files) {
  const entry = { files: [], bytes: 0 };
  const threeD = { files: [], bytes: 0 };
  const leaks = [];
  for (const f of files) {
    if (f.isEntry) {
      entry.files.push(f.file);
      entry.bytes += f.gzipBytes;
      if (f.hasThreeMarker) leaks.push(f.file);
    } else if (f.hasThreeMarker && isJavaScript(f.file)) {
      threeD.files.push(f.file);
      threeD.bytes += f.gzipBytes;
    }
  }
  const entryOk = entry.bytes <= ENTRY_LIMIT;
  const threeDOk = threeD.bytes <= THREE_D_LIMIT;
  const hasChunk = threeD.files.length >= 1;
  const noLeak = leaks.length === 0;
  const violated = [
    ...(entryOk ? [] : ["entry-budget"]),
    ...(threeDOk ? [] : ["three-d-budget"]),
    ...(hasChunk ? [] : ["no-three-d-chunk"]),
    ...(noLeak ? [] : ["three-in-entry"]),
  ];
  return { ok: entryOk && threeDOk && hasChunk && noLeak, entry, threeD, leaks, violated };
}

test("the exported budgets and marker match R23.1, R23.3 and D14", () => {
  assert.equal(ENTRY_BUDGET, ENTRY_LIMIT);
  assert.equal(THREE_D_BUDGET, THREE_D_LIMIT);
  assert.equal(THREE_MARKER, "WebGLRenderer");
});

test("Property 31: evaluateBudgets passes exactly when every budget holds", () => {
  const seen = new Set();
  fc.assert(
    fc.property(fileList, (files) => {
      const want = expected(files);
      const got = evaluateBudgets({ files });
      assert.equal(got.ok, want.ok);
      const rules = got.failures.map((f) => f.rule);
      assert.deepEqual([...rules].sort(), [...want.violated].sort());
      for (const f of got.failures) assert.ok(typeof f.message === "string" && f.message.length > 0, f.rule);
      assert.deepEqual(got.entry, { ...want.entry, budget: ENTRY_LIMIT, headroom: ENTRY_LIMIT - want.entry.bytes });
      assert.deepEqual(got.threeD, { ...want.threeD, budget: THREE_D_LIMIT, headroom: THREE_D_LIMIT - want.threeD.bytes });
      assert.deepEqual(got.leaks, want.leaks);
      seen.add(want.ok ? "pass" : "fail");
      for (const rule of want.violated) seen.add(rule);
    }),
    { numRuns: 200 },
  );
  // Guards against a generator that never reaches one of the outcomes.
  assert.deepEqual([...seen].sort(), ["entry-budget", "fail", "no-three-d-chunk", "pass", "three-d-budget", "three-in-entry"]);
});
