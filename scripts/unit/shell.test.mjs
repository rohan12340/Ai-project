// Property 35 (design.md, Correctness Properties): quoted paths survive the shell unchanged (R28.1).
// The only command this file runs is `printf %s <word>` through sh and bash. It never executes a
// command from a rendered ROLLBACK.md; it only tokenizes them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fc from "fast-check";
import { shellQuote } from "../release/lib/shell.mjs";
import { renderRollback } from "../release/lib/rollback.mjs";

const PROJECT_ROOT = "/home/rohan/Downloads/newubnatu/newubnatu/ai project";
const REAL_BACKUP = "/home/rohan/nexora-backups/pre3d-20261118-130424";
const SHELLS = ["sh", "bash"].filter((shell) => spawnSync(shell, ["-c", "true"]).status === 0);
const STAND_IN = "\u2423"; // "␣": not blank to the shell, and never part of a generated path

// Generators

const SPECIAL = [" ", "'", '"', "$", "`", "\\", "!", "*", "?", ";", "&", "|", "<", ">", "(", ")", "{", "}", "[", "]",
  "#", "~", "=", "%", "-", "\t", "\n", "é", "日", "😀"];
const oneChar = (unit) => fc.string({ unit, minLength: 1, maxLength: 1 }).filter((c) => c !== "\0");
const shellChar = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...SPECIAL) },
  { weight: 2, arbitrary: oneChar("binary-ascii") },
  { weight: 1, arbitrary: oneChar("binary") },
);
/** Any string without a NUL byte, which no argv entry can hold. */
const shellString = fc.string({ unit: shellChar, maxLength: 40 });

/** Absolute, normalized POSIX paths with at least one space (no newline or CR, which ROLLBACK.md rejects). */
const pathChar = shellChar.filter((c) => !["/", "\n", "\r", STAND_IN].includes(c));
const segment = fc.string({ unit: pathChar, minLength: 1, maxLength: 10 }).filter((s) => s !== "." && s !== "..");
const spacedSegment = fc.tuple(fc.string({ unit: pathChar, maxLength: 6 }), fc.string({ unit: pathChar, maxLength: 6 }))
  .map(([a, b]) => `${a} ${b}`);
const spacedPath = fc.tuple(fc.array(segment, { maxLength: 3 }), spacedSegment, fc.array(segment, { maxLength: 3 }))
  .map(([before, spaced, after]) => `/${[...before, spaced, ...after].join("/")}`);
const stamp = fc.date({ min: new Date("2000-01-01T00:00:00Z"), max: new Date("2099-12-31T23:59:59Z"), noInvalidDate: true })
  .map((d) => d.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15));

/** The bytes `<shell> -c 'printf %s <word>'` writes to stdout. */
function printThrough(shell, word) {
  const run = spawnSync(shell, ["-c", `printf %s ${word}`], { env: { PATH: process.env.PATH, LC_ALL: "C" } });
  assert.equal(run.status, 0, `${shell} exited with ${run.status}: ${run.stderr}`);
  assert.equal(run.stderr.length, 0, `${shell} wrote to stderr: ${run.stderr}`);
  return run.stdout;
}

// A small shell tokenizer, enough for the syntax ROLLBACK.md uses

/**
 * Tokenizes `src` the way a POSIX shell does before expansion: '…', "…", backslash escapes, line
 * continuations, comments, $NAME, ${NAME}, $(…), `…` and control operators. Returns every command
 * list (each substitution's list, then the top level), where a token is `{ op }` or `{ word }` and a
 * word is a list of parts `{ text, quoted }`, `{ exp, quoted }` or `{ sub, quoted }`; and every
 * parameter expansion with whether it sits inside double quotes.
 */
function tokenize(src) {
  const lists = [];
  const expansions = [];
  let i = 0;

  const readList = (closer) => {
    const tokens = [];
    let word = null;
    const add = (part) => {
      word ??= [];
      const last = word.at(-1);
      if ("text" in part && last && "text" in last && last.quoted === part.quoted) last.text += part.text;
      else word.push(part);
    };
    const endWord = () => {
      if (word) tokens.push({ word });
      word = null;
    };
    const readSubstitution = (quoted, skip, end) => {
      i += skip;
      readList(end);
      add({ sub: true, quoted });
    };
    const readDollar = (quoted) => {
      if (src[i + 1] === "(") return readSubstitution(quoted, 2, ")");
      const name = /\{(\w*)[^}]*\}|([A-Za-z_]\w*|[0-9@*#?$!-])/y;
      name.lastIndex = i + 1;
      const m = name.exec(src);
      if (!m) {
        add({ text: "$", quoted });
        i += 1;
        return;
      }
      expansions.push({ name: m[1] ?? m[2], quoted });
      add({ exp: m[1] ?? m[2], quoted });
      i += 1 + m[0].length;
    };
    const readDouble = () => {
      i += 1;
      add({ text: "", quoted: true });
      while (src[i] !== '"') {
        if (i >= src.length) throw new Error("unterminated double quote");
        const c = src[i];
        if (c === "\\" && "$`\"\\\n".includes(src[i + 1])) {
          if (src[i + 1] !== "\n") add({ text: src[i + 1], quoted: true });
          i += 2;
        } else if (c === "$") readDollar(true);
        else if (c === "`") readSubstitution(true, 1, "`");
        else {
          add({ text: c, quoted: true });
          i += 1;
        }
      }
      i += 1;
    };

    while (i < src.length) {
      const c = src[i];
      if (c === closer) {
        i += 1;
        endWord();
        lists.push(tokens);
        return;
      }
      if (c === " " || c === "\t") {
        endWord();
        i += 1;
      } else if (c === "\n") {
        endWord();
        tokens.push({ op: "\n" });
        i += 1;
      } else if (c === "#" && !word) {
        while (i < src.length && src[i] !== "\n") i += 1;
      } else if (c === "\\") {
        if (src[i + 1] !== "\n") add({ text: src[i + 1] ?? "", quoted: true });
        i += 2;
      } else if (c === "'") {
        const end = src.indexOf("'", i + 1);
        if (end < 0) throw new Error("unterminated single quote");
        add({ text: src.slice(i + 1, end), quoted: true });
        i = end + 1;
      } else if (c === '"') readDouble();
      else if (c === "$") readDollar(false);
      else if (c === "`") readSubstitution(false, 1, "`");
      else if (";&|()<>".includes(c)) {
        endWord();
        let j = i;
        while (j < src.length && ";&|()<>".includes(src[j]) && src[j] !== closer) j += 1;
        tokens.push({ op: src.slice(i, j) });
        i = j;
      } else {
        add({ text: c, quoted: false });
        i += 1;
      }
    }
    if (closer) throw new Error(`unterminated substitution, expected ${closer}`);
    endWord();
    lists.push(tokens);
  };

  readList(null);
  return { lists, expansions };
}

/** A word's text with the quotes removed; expansions and substitutions become placeholders. */
const show = (word) => word.map((p) => ("text" in p ? p.text : "exp" in p ? `\u0001$${p.exp}` : "\u0001$()")).join("");

const RESERVED = new Set(["do", "then", "else", "elif", "{", "!"]);

/** The `NAME=value` assignments at command position in one command list. */
function assignments(tokens) {
  const found = [];
  let commandStart = true;
  for (const t of tokens) {
    if ("op" in t) {
      commandStart = !/[<>]/.test(t.op);
      continue;
    }
    const first = t.word[0];
    const m = commandStart && "text" in first && !first.quoted ? /^([A-Za-z_]\w*)=/.exec(first.text) : null;
    if (m) found.push({ name: m[1], value: show(t.word).slice(m[0].length) });
    else commandStart = t.word.length === 1 && !first.quoted && RESERVED.has(first.text);
  }
  return found;
}

const wordsOf = ({ lists }) =>
  lists.flatMap((tokens) => [...tokens.map((t) => ("op" in t ? `op ${t.op}` : `word ${show(t.word)}`)), "end of list"]);

/**
 * Lists the places where a shell would split or unquote a path with a space in the ```bash blocks of
 * `render(paths)`. Three checks per block:
 * 1. A quoted space never splits a word, so the block must tokenize into the same words when every
 *    space of `paths` is replaced by a non-blank stand-in.
 * 2. A variable assigned a value with a space is expanded only inside double quotes.
 * 3. Each path of `whole` reaches the commands whole, in some word or assigned value.
 */
function quotingProblems(render, paths, whole) {
  const bashBlocks = (doc) => [...doc.matchAll(/^```bash\n([\s\S]*?)^```$/gm)].map((m) => tokenize(m[1]));
  const blocks = bashBlocks(render(paths));
  const standIn = bashBlocks(render(paths.map((p) => p.replaceAll(" ", STAND_IN))));
  const problems = [];
  if (blocks.length === 0) problems.push("the document has no ```bash block");
  if (standIn.length !== blocks.length) problems.push("the stand-in rendering has a different number of blocks");
  const texts = [];
  blocks.forEach((block, n) => {
    const words = wordsOf(block);
    const plain = standIn[n] ? wordsOf(standIn[n]).map((w) => w.replaceAll(STAND_IN, " ")) : [];
    const k = Array.from({ length: Math.max(words.length, plain.length) }, (_, j) => j).find((j) => words[j] !== plain[j]);
    if (k !== undefined) {
      problems.push(`block ${n + 1}: an unquoted space splits the words: ${JSON.stringify(words[k])} vs ${JSON.stringify(plain[k])}`);
    }
    const assigned = block.lists.flatMap(assignments);
    const spaced = new Set(assigned.filter((a) => a.value.includes(" ")).map((a) => a.name));
    for (const e of block.expansions) {
      if (spaced.has(e.name) && !e.quoted) problems.push(`block ${n + 1}: $${e.name} is expanded outside double quotes`);
    }
    texts.push(...block.lists.flatMap((tokens) => tokens.filter((t) => "word" in t).map((t) => show(t.word))));
    texts.push(...assigned.map((a) => a.value));
  });
  for (const p of whole) if (!texts.some((t) => t.includes(p))) problems.push(`${JSON.stringify(p)} never reaches a command whole`);
  return problems;
}

const rollbackProblems = (ts, root, backup) =>
  quotingProblems(([r, b]) => renderRollback({ ts, root: r, backup: b }), [root, backup], [
    root, backup, `${root}/backups/release-3d-${ts}`,
  ]);

// Tests

test("shellQuote always quotes, escapes single quotes and rejects what no shell word can hold", () => {
  assert.equal(shellQuote(""), "''");
  assert.equal(shellQuote(PROJECT_ROOT), `'${PROJECT_ROOT}'`);
  assert.equal(shellQuote("it's"), String.raw`'it'\''s'`);
  assert.throws(() => shellQuote(42), TypeError);
  assert.throws(() => shellQuote("a\0b"), /NUL/);
});

// Feature: 3d-ui-refresh, Property 35: Quoted paths survive the shell unchanged
// **Validates: Requirements 28.1**
test("Property 35: sh -c 'printf %s <shellQuote(s)>' prints s unchanged", () => {
  assert.ok(SHELLS.includes("sh"), "no sh on PATH");
  fc.assert(
    fc.property(fc.oneof(shellString, spacedPath), (s) => {
      for (const shell of SHELLS) {
        const out = printThrough(shell, shellQuote(s));
        assert.equal(out.toString("hex"), Buffer.from(s, "utf8").toString("hex"),
          `${shell} printed ${JSON.stringify(out.toString("utf8"))} for ${JSON.stringify(s)}`);
      }
    }),
    { numRuns: 100 },
  );
});

test("the quoting check flags an unquoted path and an unquoted path variable", () => {
  const doc = (line) => ([p]) => `\`\`\`bash\n${line(p)}\n\`\`\`\n`;
  const p = "/tmp/a b";
  assert.deepEqual(quotingProblems(doc((q) => `ROOT=${shellQuote(q)}; cd "$ROOT/infra"`), [p], [p]), []);
  assert.notDeepEqual(quotingProblems(doc((q) => `cd ${q}/infra`), [p], [p]), []);
  assert.notDeepEqual(quotingProblems(doc((q) => `ROOT=${shellQuote(q)}; cd $ROOT/infra`), [p], [p]), []);
});

test("the real project root and Backup are quoted in every ROLLBACK.md command", () => {
  assert.deepEqual(rollbackProblems("20261119-110226", PROJECT_ROOT, REAL_BACKUP), []);
});

// Feature: 3d-ui-refresh, Property 35: Quoted paths survive the shell unchanged
// **Validates: Requirements 28.1**
test("Property 35: every path with a space in the rendered ROLLBACK.md commands is quoted", () => {
  fc.assert(
    fc.property(stamp, fc.oneof(fc.constant(PROJECT_ROOT), spacedPath), spacedPath, (ts, root, backup) => {
      assert.deepEqual(rollbackProblems(ts, root, backup), []);
    }),
    { numRuns: 100 },
  );
});
