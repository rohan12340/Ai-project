// Quoting for POSIX shells (sh, bash, dash). Node built-ins only.

/**
 * Quotes `value` as one POSIX shell word that expands to exactly `value`: the whole string goes
 * inside single quotes, and each `'` becomes `'\''`. Spaces, `$`, backquotes, backslashes, `"`,
 * `*`, newlines and every other character stay literal. Always quotes, so the empty string gives `''`.
 * Throws for non-strings and for strings with a NUL byte, which no shell argument can hold.
 */
export function shellQuote(value) {
  if (typeof value !== "string") throw new TypeError(`shellQuote expects a string, got ${typeof value}`);
  if (value.includes("\0")) throw new Error("a shell word cannot contain a NUL byte");
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
