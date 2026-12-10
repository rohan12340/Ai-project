// Tests for scripts/release/lib/entry.mjs: the property test for parseEntryAssets and compareEntries
// (Property 30) on generated index.html files, plus examples with the live entry names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { BASELINE_ENTRY, compareEntries, parseEntryAssets } from "../release/lib/entry.mjs";

const LIVE_JS = "assets/index-DmxHjaOc.js";
const LIVE_CSS = "assets/index-BM-B-gH6.css";

// Inline copy of the live index.html (backups/release-3d-20261119-110226/live-index.html.txt).
const LIVE_INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ai-project</title>
    <script type="module" crossorigin src="/assets/index-DmxHjaOc.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-BM-B-gH6.css">
  </head>
  <body>
    <div id="root"><div style="color:#67e8d2;font-family:monospace;padding:40px;font-size:18px">Loading NEXORA...</div></div>
  </body>
</html>
`;

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
// Read-only fixtures. Their tests are skipped when the files are not on this machine.
const FIXTURES = [
  ["the live index.html saved by the release", path.join(ROOT, "backups/release-3d-20261119-110226/live-index.html.txt")],
  ["the Backup's site/index.html", path.join(os.homedir(), "nexora-backups/pre3d-20261118-130424/site/index.html")],
];

// Tags a real index.html may contain that are not entry assets. Some hold entry-like markup inside
// comments, inline scripts or styles, or use empty references; none of them may be parsed as entries.
const NOISE = [
  '<meta charset="UTF-8" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
  "<title>ai-project</title>",
  '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
  "<link rel='apple-touch-icon' href='/icons/touch.png'>",
  '<link rel="preload" as="font" href="/fonts/inter.woff2" crossorigin>',
  "<link rel=manifest href=/site.webmanifest>",
  '<script src="/legacy-classic.js"></script>',
  '<script type="text/javascript" src="/analytics.js"></script>',
  '<script nomodule src="/legacy-nomodule.js"></script>',
  '<script type="importmap">{"imports":{"x":"/assets/importmap-x.js"}}</script>',
  '<script type="module">import "/assets/inline-import.js";</script>',
  "<script>document.write('<link rel=\"stylesheet\" href=\"/inline-written.css\">')</script>",
  '<style>/* <link rel="stylesheet" href="/in-style.css"> */ body { margin: 0 }</style>',
  '<!-- <script type="module" src="/commented-out.js"></script> -->',
  '<link rel="stylesheet" href="">',
  '<script type="module" src=""></script>',
  '<div data-src="/assets/data-attr.js" data-href="/assets/data-attr.css"></div>',
  '<a rel="stylesheet" href="/assets/anchor.css">styles</a>',
];

const uniq = (list) => [...new Set(list)];
const sorted = (list) => [...list].sort();
const sameSet = (a, b) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((v) => y.has(v));
};

// Vite-style 8-character content hashes. Each kind of asset has its own name stem, so a module
// script, a modulepreload chunk and a stylesheet never share a path.
const hashArb = fc.stringMatching(/^[A-Za-z0-9_-]{8}$/);
const names = (stem, ext, min, max) =>
  fc.uniqueArray(hashArb, { minLength: min, maxLength: max }).map((hs) => hs.map((h) => `assets/${stem}-${h}.${ext}`));

// The model of an entry: normalized, unique asset paths per kind.
const entryArb = fc.record({
  js: names("index", "js", 1, 3),
  css: names("index", "css", 0, 2),
  preload: names("chunk", "js", 0, 3),
});

const GAPS = [" ", "  ", "\n      ", "\t"];

// One entry tag for `path` with a random attribute layout: attribute order, quotes, spacing around
// `=`, name and value case, path prefix (`/`, `./` or none), extra attributes and tag ending.
function entryTagArb(kind, assetPath) {
  return fc
    .record({
      prefix: fc.constantFrom("", "/", "./"),
      quotes: fc.array(fc.constantFrom('"', "'", ""), { minLength: 4, maxLength: 4 }),
      gaps: fc.array(fc.constantFrom(...GAPS), { minLength: 4, maxLength: 4 }),
      ranks: fc.shuffledSubarray([0, 1, 2, 3], { minLength: 4, maxLength: 4 }),
      eq: fc.constantFrom("=", " = ", "= "),
      upperNames: fc.boolean(),
      upperValue: fc.boolean(),
      upperTag: fc.boolean(),
      crossorigin: fc.constantFrom(null, "", "anonymous"),
      media: fc.boolean(),
      end: fc.constantFrom(">", " />", "\n    >"),
    })
    .map((o) => {
      const ref = o.prefix + assetPath;
      const attrs =
        kind === "js"
          ? [["type", o.upperValue ? "MODULE" : "module"], ["src", ref]]
          : [["rel", kind === "css" ? (o.upperValue ? "StyleSheet" : "stylesheet") : "modulepreload"], ["href", ref]];
      if (o.crossorigin !== null) attrs.push(["crossorigin", o.crossorigin]);
      if (kind === "css" && o.media) attrs.push(["media", "all"]);
      const ordered = attrs.map((a, i) => [o.ranks[i], a]).sort((x, y) => x[0] - y[0]).map(([, a]) => a);
      const text = ordered
        .map(([name, value], i) => {
          const n = o.upperNames ? name.toUpperCase() : name;
          // A bare attribute (`crossorigin`) has the value "".
          return o.gaps[i] + (value === "" ? n : `${n}${o.eq}${o.quotes[i]}${value}${o.quotes[i]}`);
        })
        .join("");
      const tag = kind === "js" ? "script" : "link";
      const t = o.upperTag ? tag.toUpperCase() : tag;
      if (kind === "js") return `<${t}${text}${o.end === " />" ? ">" : o.end}</${t}>`;
      return `<${t}${text}${o.end}`;
    });
}

// A whole index.html for an entry model: every entry tag (some repeated with another layout),
// unrelated tags, all in a random order and split between <head> and <body>. Also returns what
// parseEntryAssets must return, worked out from the document order.
function documentArb(entry) {
  const items = [
    ...entry.js.map((p) => ({ kind: "js", path: p })),
    ...entry.css.map((p) => ({ kind: "css", path: p })),
    ...entry.preload.map((p) => ({ kind: "preload", path: p })),
  ];
  return fc
    .tuple(fc.subarray(items, { maxLength: Math.min(2, items.length) }), fc.array(fc.constantFrom(...NOISE), { maxLength: 6 }))
    .chain(([repeats, noise]) => {
      const all = [...items, ...repeats];
      const n = all.length + noise.length;
      const indexes = [...Array(n).keys()];
      return fc
        .record({
          tags: fc.tuple(...all.map((it) => entryTagArb(it.kind, it.path))),
          order: fc.shuffledSubarray(indexes, { minLength: n, maxLength: n }),
          split: fc.nat({ max: n }),
          sep: fc.constantFrom("\n    ", "", " ", "\n"),
        })
        .map(({ tags, order, split, sep }) => {
          const pieces = [
            ...all.map((it, i) => ({ ...it, html: tags[i] })),
            ...noise.map((html) => ({ kind: "noise", html })),
          ];
          const placed = order.map((i) => pieces[i]);
          const head = placed.slice(0, split).map((p) => p.html).join(sep);
          const body = placed.slice(split).map((p) => p.html).join(sep);
          const html = `<!doctype html>\n<html lang="en">\n  <head>\n    ${head}\n  </head>\n  <body>\n    <div id="root"></div>\n    ${body}\n  </body>\n</html>\n`;
          const pathsOf = (kinds) => uniq(placed.filter((p) => kinds.includes(p.kind)).map((p) => p.path));
          const expected = {
            js: pathsOf(["js"]),
            css: pathsOf(["css"]),
            preload: pathsOf(["preload"]),
            files: pathsOf(["js", "css", "preload"]),
          };
          return { html, expected };
        });
    });
}

// Feature: 3d-ui-refresh, Property 30: Entry assets parse exactly and compare correctly
// **Validates: Requirements 1.4, 1.5, 27.3, 28.3**
test("Property 30: parseEntryAssets returns exactly the referenced entry assets", () => {
  fc.assert(
    fc.property(
      entryArb.chain((entry) => documentArb(entry).map((doc) => ({ entry, doc }))),
      ({ entry, doc }) => {
        const parsed = parseEntryAssets(doc.html);
        assert.deepEqual(parsed, doc.expected, doc.html);
        // The same assets as the model, whatever the layout.
        assert.ok(sameSet(parsed.js, entry.js) && sameSet(parsed.css, entry.css) && sameSet(parsed.preload, entry.preload));
      },
    ),
    { numRuns: 200 },
  );
});

// Feature: 3d-ui-refresh, Property 30: Entry assets parse exactly and compare correctly
// **Validates: Requirements 1.4, 1.5, 27.3, 28.3**
test("Property 30: compareEntries reports a difference exactly when the entry JS or CSS names differ", () => {
  // Both sides pick from small shared pools, so equal and different entries are both common.
  // Modulepreload chunks are independent per side and must never count as a difference.
  const pairArb = fc
    .record({ jsPool: names("index", "js", 1, 3), cssPool: names("index", "css", 1, 2) })
    .chain(({ jsPool, cssPool }) => {
      const side = fc.record({
        js: fc.subarray(jsPool, { minLength: 1 }),
        css: fc.subarray(cssPool),
        preload: names("chunk", "js", 0, 2),
      });
      return fc.tuple(side, side);
    })
    .chain(([a, b]) => fc.tuple(documentArb(a), documentArb(b)).map(([da, db]) => ({ a, b, da, db })));

  fc.assert(
    fc.property(pairArb, ({ a, b, da, db }) => {
      const jsSame = sameSet(a.js, b.js);
      const cssSame = sameSet(a.css, b.css);
      const result = compareEntries(da.html, db.html);
      assert.equal(result.js.equal, jsSame);
      assert.equal(result.css.equal, cssSame);
      assert.equal(result.equal, jsSame && cssSame);
      // The report names both sides, so a difference can be shown to the user.
      assert.deepEqual(result.js, { a: sorted(a.js), b: sorted(b.js), equal: jsSame });
      assert.deepEqual(result.css, { a: sorted(a.css), b: sorted(b.css), equal: cssSame });
      // Other accepted inputs give the same answer: a parse result and a { js, css } summary.
      assert.equal(compareEntries(parseEntryAssets(da.html), { js: b.js, css: b.css }).equal, jsSame && cssSame);
      // An entry always equals itself, in any layout.
      assert.equal(compareEntries(da.html, { js: a.js, css: a.css }).equal, true);
    }),
    { numRuns: 150 },
  );
});

test("the live index.html parses to the live entry names", () => {
  assert.deepEqual(BASELINE_ENTRY, { js: LIVE_JS, css: LIVE_CSS });
  assert.deepEqual(parseEntryAssets(LIVE_INDEX_HTML), {
    js: [LIVE_JS],
    css: [LIVE_CSS],
    preload: [],
    files: [LIVE_JS, LIVE_CSS],
  });
  assert.deepEqual(compareEntries(LIVE_INDEX_HTML, BASELINE_ENTRY), {
    equal: true,
    js: { a: [LIVE_JS], b: [LIVE_JS], equal: true },
    css: { a: [LIVE_CSS], b: [LIVE_CSS], equal: true },
  });
});

test("a new build differs from the live entry only where its names change", () => {
  const newBuild = LIVE_INDEX_HTML.replace(LIVE_JS, "assets/index-Q3d9xYz1.js").replace(
    "</head>",
    '  <link rel="modulepreload" crossorigin href="/assets/vendor-AbCd1234.js">\n  </head>',
  );
  const jsChanged = compareEntries(LIVE_INDEX_HTML, newBuild);
  assert.equal(jsChanged.equal, false);
  assert.deepEqual(jsChanged.js, { a: [LIVE_JS], b: ["assets/index-Q3d9xYz1.js"], equal: false });
  assert.equal(jsChanged.css.equal, true);

  const cssChanged = compareEntries(BASELINE_ENTRY, LIVE_INDEX_HTML.replace(LIVE_CSS, "assets/index-Zz9_Yy8-.css"));
  assert.equal(cssChanged.equal, false);
  assert.equal(cssChanged.js.equal, true);
  assert.deepEqual(cssChanged.css, { a: [LIVE_CSS], b: ["assets/index-Zz9_Yy8-.css"], equal: false });

  // Only a modulepreload link added: the entry JS and CSS names are unchanged.
  const preloadOnly = LIVE_INDEX_HTML.replace("</head>", '<link rel="modulepreload" href="/assets/three-XyZ12345.js"></head>');
  assert.equal(compareEntries(preloadOnly, BASELINE_ENTRY).equal, true);
});

for (const [label, file] of FIXTURES) {
  test(`${label} references the live entry names`, { skip: existsSync(file) ? false : `not present: ${file}` }, () => {
    const html = readFileSync(file, "utf8");
    const parsed = parseEntryAssets(html);
    assert.deepEqual(parsed.js, [LIVE_JS]);
    assert.deepEqual(parsed.css, [LIVE_CSS]);
    assert.equal(compareEntries(html, BASELINE_ENTRY).equal, true);
    assert.equal(compareEntries(html, LIVE_INDEX_HTML).equal, true);
  });
}
