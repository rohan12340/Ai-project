// Renders the Rollback_Procedure (`ROLLBACK.md`) of a Release_Record from the template in
// design.md, Release Process step 8. Node built-ins only.
import path from "node:path";
import { shellQuote } from "./shell.mjs";
import { BASELINE_ENTRY } from "./entry.mjs";

/** The eight items of a source rollback, restored from the Backup's `source/` folder (R28.4). */
export const SOURCE_ITEMS = Object.freeze([
  "src", "api", "public", "index.html", "package.json", "package-lock.json", "vite.config.js", ".oxlintrc.json",
]);

const STAMP = /^\d{8}-\d{6}$/;

function absolutePath(name, value) {
  if (typeof value !== "string" || !path.posix.isAbsolute(value)) throw new Error(`${name} must be an absolute POSIX path`);
  if (/[\n\r\0]/.test(value)) throw new Error(`${name} must not contain a newline or NUL byte`);
  return path.posix.resolve(value);
}

/** The Release_Record folder for a UTC timestamp `YYYYMMDD-HHMMSS`: `<root>/backups/release-3d-<ts>`. */
export function releaseRecordDir(root, ts) {
  return path.posix.join(absolutePath("root", root), "backups", `release-3d-${ts}`);
}

/**
 * Returns the `ROLLBACK.md` text for release `ts` (UTC `YYYYMMDD-HHMMSS`), project root `root` and
 * Backup folder `backup` (both absolute). Every path is written once, in a variable assignment,
 * through `shellQuote`; the commands use the variables inside double quotes.
 *
 * Sections: A redeploys the Backup's cloud assembly from a writable temporary copy (`cdk deploy
 * --app`, after the manifest check that skips the self entry, then `live-check.mjs
 * --expect-rollback`); B is the stop-and-report fallback whose S3 restore needs the user's approval;
 * C is the source rollback of `SOURCE_ITEMS`; the last block deletes the Release_Record. The heading
 * of section A names "vite build" and "npm run deploy" only to say they are not used; no command
 * in the document runs either.
 */
export function renderRollback({ ts, root, backup }) {
  if (typeof ts !== "string" || !STAMP.test(ts)) throw new Error(`ts must be a UTC timestamp YYYYMMDD-HHMMSS, got ${JSON.stringify(ts)}`);
  const rootPath = absolutePath("root", root);
  const backupPath = absolutePath("backup", backup);
  const ROOT = shellQuote(rootPath);
  const BK = shellQuote(backupPath);
  const REC = shellQuote(releaseRecordDir(rootPath, ts));
  const fence = "```";
  return [
    `# Rollback for release ${ts}`,
    "",
    `Backup: ${backupPath} (read-only). Each block sets its own paths.`,
    "",
    "## A. Redeploy the Backup's cloud assembly (no vite build, no npm run deploy)",
    `${fence}bash`,
    `ROOT=${ROOT}; BK=${BK}`,
    String.raw`cd "$BK" && grep -v '  \./SHA256SUMS$' SHA256SUMS | sha256sum -c --quiet -`,
    `TMP="$(mktemp -d)" && cp -a "$BK/cdk.out" "$TMP/cdk.out" && chmod -R u+w "$TMP/cdk.out"`,
    `cd "$ROOT/infra" && npx cdk deploy --app "$TMP/cdk.out" NexoraStack`,
    `cd "$ROOT" && node scripts/release/live-check.mjs --expect-rollback`,
    `# The live index.html then references ${BASELINE_ENTRY.js} and ${BASELINE_ENTRY.css}.`,
    fence,
    "",
    "## B. If path A fails",
    "Stop, report the error output and wait. Only with the user's explicit approval, restore the live files directly",
    "(possible because this release changes only the frontend):",
    `${fence}bash`,
    `BK=${BK}; BUCKET="$(cat "$BK/site-bucket.txt")"`,
    `DIST_ID="$(aws cloudformation describe-stack-resources --region ap-south-1 --stack-name NexoraStack \\`,
    `  --query "StackResources[?ResourceType=='AWS::CloudFront::Distribution'].PhysicalResourceId" --output text)"`,
    `aws s3 sync "$BK/site/" "s3://$BUCKET/" --delete`,
    `aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/*"`,
    fence,
    "",
    "## C. Source rollback (only when asked)",
    `${fence}bash`,
    `ROOT=${ROOT}; BK=${BK}`,
    `STAMP="$(date -u +%Y%m%d-%H%M%S)"; mkdir -p "$ROOT/rollback-aside/$STAMP"`,
    `for p in ${SOURCE_ITEMS.join(" ")}; do`,
    `  mv "$ROOT/$p" "$ROOT/rollback-aside/$STAMP/" && cp -a "$BK/source/$p" "$ROOT/$p" && chmod -R u+w "$ROOT/$p"`,
    "done",
    `cd "$ROOT" && npm ci`,
    fence,
    "",
    "## Deleting the Release_Record (only when the user decides to)",
    `${fence}bash`,
    `REC=${REC}`,
    `chmod -R u+w "$REC" && rm -rf "$REC"`,
    fence,
    "",
  ].join("\n");
}
