// SHA-256 manifests in the GNU `sha256sum` format and file-tree comparison. Node built-ins only.
//
// Manifest format: one line per file, `<64 lower-case hex>␠␠./<path>`, sorted in byte order
// (the order of `LC_ALL=C sort`), with a trailing newline. Paths that contain a backslash, a
// newline, a carriage return or a NUL byte are rejected, because GNU `sha256sum` escapes such
// names with a leading `\` and this module does not implement that escaping. Absolute paths and
// `.` / `..` / empty segments are rejected too, so an entry can never point outside its root.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MANIFEST_NAME = "SHA256SUMS";
/** The manifest's own entry. The Backup's manifest lists it, and that entry can never match. */
export const MANIFEST_SELF = `./${MANIFEST_NAME}`;

const HASH = /^[0-9a-f]{64}$/;
// GNU format: hash, one space, a mode marker (space = text, `*` = binary), the path.
const LINE = /^([0-9a-fA-F]{64}) ([ *])(.+)$/;

/** Hex SHA-256 of a file's bytes. */
export function sha256File(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * Normalizes a relative path to the `./a/b` form used in manifests.
 * Throws for paths a manifest cannot hold safely (see the header comment).
 */
export function toManifestPath(rel) {
  if (typeof rel !== "string" || rel === "" || rel === "./") throw new Error("empty path in manifest");
  if (/[\\\n\r\0]/.test(rel)) {
    throw new Error(`path with a backslash or newline is not supported: ${JSON.stringify(rel)}`);
  }
  const body = rel.startsWith("./") ? rel.slice(2) : rel;
  if (body.startsWith("/")) throw new Error(`absolute path in manifest: ${JSON.stringify(rel)}`);
  if (body.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`path must be a plain relative path: ${JSON.stringify(rel)}`);
  }
  return `./${body}`;
}

/** Sorts paths in byte order (the order of `LC_ALL=C sort`). Returns a new array. */
export function sortPaths(paths) {
  return [...paths].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

function resolveIn(root, manifestPath) {
  return path.join(root, manifestPath.slice(2));
}

/**
 * Every regular file under `root` (recursive) as sorted `./`-relative paths.
 * Symbolic links to files count as files; symbolic links to directories are not followed.
 * Throws when `root` cannot be read or a file name cannot go into a manifest.
 */
export function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${d.name}` : d.name;
      const abs = path.join(dir, d.name);
      if (d.isDirectory()) walk(abs, childRel);
      else if (d.isFile() || (d.isSymbolicLink() && statSync(abs, { throwIfNoEntry: false })?.isFile())) {
        out.push(toManifestPath(childRel));
      }
    }
  };
  walk(root, "");
  return sortPaths(out);
}

/** Formats `[{ path, hash }]` as manifest text: sorted, `./`-relative, two spaces, trailing newline. */
export function formatManifest(entries) {
  const seen = new Set();
  const rows = entries.map(({ path: p, hash }) => {
    const mp = toManifestPath(p);
    const h = String(hash).toLowerCase();
    if (!HASH.test(h)) throw new Error(`not a SHA-256 hex digest for ${mp}: ${JSON.stringify(hash)}`);
    if (seen.has(mp)) throw new Error(`duplicate manifest path: ${mp}`);
    seen.add(mp);
    return { path: mp, hash: h };
  });
  const hashOf = new Map(rows.map((r) => [r.path, r.hash]));
  return sortPaths(hashOf.keys()).map((p) => `${hashOf.get(p)}  ${p}\n`).join("");
}

/**
 * Parses manifest text into `[{ path, hash }]` in file order. Accepts the text (`␠␠`) and binary
 * (`␠*`) markers and paths with or without the `./` prefix (returned with it). Throws, naming the
 * line, on a malformed line, an escaped (`\`-prefixed) line, a rejected path or a duplicate path.
 */
export function parseManifest(text) {
  const lines = String(text).split("\n");
  if (lines.at(-1) === "") lines.pop();
  const seen = new Set();
  return lines.map((line, i) => {
    if (line.startsWith("\\")) throw new Error(`manifest line ${i + 1}: escaped file names are not supported`);
    const m = LINE.exec(line);
    if (!m) throw new Error(`manifest line ${i + 1}: not a sha256sum line: ${JSON.stringify(line.slice(0, 120))}`);
    let p;
    try {
      p = toManifestPath(m[3]);
    } catch (err) {
      throw new Error(`manifest line ${i + 1}: ${err.message}`, { cause: err });
    }
    if (seen.has(p)) throw new Error(`manifest line ${i + 1}: duplicate path ${p}`);
    seen.add(p);
    return { path: p, hash: m[1].toLowerCase() };
  });
}

/**
 * Builds manifest text for the files under `root`. `files` limits it to the given relative paths
 * (default: every file under `root`); `exclude` drops paths. The manifest's own path (`./<name>`)
 * is always left out, so a manifest never lists itself.
 */
export function buildManifest(root, { files, exclude = [], name = MANIFEST_NAME } = {}) {
  const drop = new Set([toManifestPath(name), ...exclude.map(toManifestPath)]);
  const list = (files ? files.map(toManifestPath) : listFiles(root)).filter((p) => !drop.has(p));
  return formatManifest(list.map((p) => ({ path: p, hash: sha256File(resolveIn(root, p)) })));
}

/**
 * Writes `<root>/<name>` (default `SHA256SUMS`) from `buildManifest` and returns the text.
 * Refuses to overwrite an existing file.
 */
export function writeManifest(root, { files, exclude = [], name = MANIFEST_NAME } = {}) {
  const text = buildManifest(root, { files, exclude, name });
  writeFileSync(path.join(root, name), text, { flag: "wx" });
  return text;
}

/**
 * Verifies manifest `text` against the files under `root`.
 *
 * - `skip`: entries to ignore, e.g. `[MANIFEST_SELF]` for the Backup, whose manifest lists itself.
 * - `strict`: also report every file under `root` that the manifest does not list, except the
 *   manifest file itself (`manifest`, default `./SHA256SUMS`).
 *
 * Returns `{ ok, entries, checked, skipped, changed, missing, unreadable, unlisted }`:
 * `entries` is the number of manifest lines, `checked` the number of entries examined
 * (`entries - skipped.length`), and each list holds `./`-relative paths. `missing` holds listed
 * paths that do not exist or are not regular files; `unreadable` holds listed files that exist but
 * cannot be read. `ok` is true exactly when `changed`, `missing`, `unreadable` and (in strict mode)
 * `unlisted` are all empty. Throws when the manifest text itself is malformed.
 */
export function verifyManifest(root, text, { skip = [], strict = false, manifest = MANIFEST_SELF } = {}) {
  const entries = parseManifest(text);
  const skipSet = new Set(skip.map(toManifestPath));
  const result = { ok: false, entries: entries.length, checked: 0, skipped: [], changed: [], missing: [], unreadable: [], unlisted: [] };
  for (const e of entries) {
    if (skipSet.has(e.path)) {
      result.skipped.push(e.path);
      continue;
    }
    result.checked += 1;
    const abs = resolveIn(root, e.path);
    let st;
    try {
      st = statSync(abs);
    } catch (err) {
      if (err.code === "ENOENT" || err.code === "ENOTDIR") result.missing.push(e.path);
      else result.unreadable.push(e.path);
      continue;
    }
    if (!st.isFile()) {
      result.missing.push(e.path);
      continue;
    }
    let hash;
    try {
      hash = sha256File(abs);
    } catch {
      result.unreadable.push(e.path);
      continue;
    }
    if (hash !== e.hash) result.changed.push(e.path);
  }
  if (strict) {
    const listed = new Set(entries.map((e) => e.path));
    const self = toManifestPath(manifest);
    result.unlisted = listFiles(root).filter((p) => p !== self && !listed.has(p));
  }
  result.ok = !result.changed.length && !result.missing.length && !result.unreadable.length && !result.unlisted.length;
  return result;
}

function sameBytes(fileA, fileB) {
  if (statSync(fileA).size !== statSync(fileB).size) return false;
  return readFileSync(fileA).equals(readFileSync(fileB));
}

/**
 * Compares the file tree `a` (the tree being checked) with the reference tree `b`.
 * Returns `{ equal, changed, missing, added }` with sorted `./`-relative paths:
 * `changed` exists in both with different bytes, `missing` exists only in `b`, `added` exists only
 * in `a`. Only regular files count; empty directories are ignored. Throws when a tree cannot be read.
 */
export function compareTrees(a, b) {
  const filesA = listFiles(a);
  const filesB = listFiles(b);
  const inA = new Set(filesA);
  const inB = new Set(filesB);
  const changed = [];
  const added = [];
  for (const p of filesA) {
    if (!inB.has(p)) added.push(p);
    else if (!sameBytes(resolveIn(a, p), resolveIn(b, p))) changed.push(p);
  }
  const missing = filesB.filter((p) => !inA.has(p));
  return { equal: !changed.length && !missing.length && !added.length, changed, missing, added };
}
