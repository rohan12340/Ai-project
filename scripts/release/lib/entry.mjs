// Entry assets of a built `index.html`: module scripts, stylesheets and modulepreload links.
// Node built-ins only (no HTML parser dependency).

/** The live entry before this release (Live_Site, the Backup's `site/` and its assembly site asset). */
export const BASELINE_ENTRY = Object.freeze({ js: "assets/index-DmxHjaOc.js", css: "assets/index-BM-B-gH6.css" });

// Comments, including an unclosed one, which per HTML runs to the end of the document.
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
// Opening tags of the elements that matter. Quoted attribute values may contain `>`.
const TAG = /<(script|link|style)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ABSOLUTE_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function parseAttrs(source) {
  const attrs = new Map();
  for (const m of source.matchAll(ATTR)) {
    const name = m[1].toLowerCase();
    // As in HTML, the first occurrence of an attribute wins; a bare attribute has the value "".
    if (!attrs.has(name)) attrs.set(name, m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

/**
 * Normalizes an asset reference: trims it and removes one leading `/` or `./`, so `/assets/x.js`,
 * `./assets/x.js` and `assets/x.js` all become `assets/x.js`. Absolute URLs (`https:`, `//host`)
 * stay as they are. Query strings and fragments are kept.
 */
export function normalizeAssetPath(ref) {
  const v = String(ref).trim();
  if (ABSOLUTE_URL.test(v)) return v;
  if (v.startsWith("./")) return v.slice(2);
  if (v.startsWith("/")) return v.slice(1);
  return v;
}

function pushUnique(list, ref) {
  const v = normalizeAssetPath(ref);
  if (v && !list.includes(v)) list.push(v);
}

/**
 * Returns the entry assets an `index.html` references, each list unique and in document order:
 * - `js`: `src` of every `<script type="module" src>` (other script types are ignored)
 * - `css`: `href` of every `<link rel="stylesheet" href>`
 * - `preload`: `href` of every `<link rel="modulepreload" href>`
 * - `files`: the union of the three lists, unique, in document order (the Entry_Bundle files)
 *
 * Attributes may come in any order, with double, single or no quotes, any case and any whitespace;
 * `rel` is a token list. Comments and the contents of `<script>` and `<style>` elements are skipped,
 * and references with an empty value are ignored. Paths go through `normalizeAssetPath`.
 */
export function parseEntryAssets(html) {
  const text = String(html).replace(COMMENT, "");
  const js = [];
  const css = [];
  const preload = [];
  const files = [];
  const tag = new RegExp(TAG.source, TAG.flags);
  let m;
  while ((m = tag.exec(text))) {
    const name = m[1].toLowerCase();
    const attrs = parseAttrs(m[2]);
    if (name === "script" || name === "style") {
      if (name === "script" && attrs.get("type")?.trim().toLowerCase() === "module" && attrs.get("src")?.trim()) {
        pushUnique(js, attrs.get("src"));
        pushUnique(files, attrs.get("src"));
      }
      // Skip the raw-text content, so markup inside inline code is never read as tags.
      const close = new RegExp(`</${name}`, "gi");
      close.lastIndex = tag.lastIndex;
      tag.lastIndex = close.exec(text)?.index ?? text.length;
      continue;
    }
    const href = attrs.get("href");
    if (!href?.trim()) continue;
    const rel = (attrs.get("rel") ?? "").toLowerCase().split(/\s+/);
    if (rel.includes("stylesheet")) pushUnique(css, href);
    else if (rel.includes("modulepreload")) pushUnique(preload, href);
    else continue;
    pushUnique(files, href);
  }
  return { js, css, preload, files };
}

// Accepts html text, a `parseEntryAssets` result, or a `{ js, css }` summary with strings or arrays.
function entryLists(x) {
  const p = typeof x === "string" ? parseEntryAssets(x) : x ?? {};
  const list = (v) => [...new Set([].concat(v ?? []).map(normalizeAssetPath).filter(Boolean))].sort();
  return { js: list(p.js), css: list(p.css) };
}

const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Compares the entry JavaScript (module scripts) and CSS (stylesheets) of two entries. Each side may
 * be html text, a `parseEntryAssets` result or a `{ js, css }` object such as `BASELINE_ENTRY`.
 * Names are compared as sorted sets of normalized paths; modulepreload links are not compared.
 * Returns `{ equal, js: { a, b, equal }, css: { a, b, equal } }`.
 */
export function compareEntries(a, b) {
  const la = entryLists(a);
  const lb = entryLists(b);
  const js = { a: la.js, b: lb.js, equal: sameList(la.js, lb.js) };
  const css = { a: la.css, b: lb.css, equal: sameList(la.css, lb.css) };
  return { equal: js.equal && css.equal, js, css };
}
