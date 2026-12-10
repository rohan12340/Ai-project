import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NPX = path.join(path.dirname(process.execPath), "npx");

const steps = [
  ["lint", [path.join(ROOT, "node_modules", ".bin", "oxlint"), "src", "api", "scripts"]],
  ["unit", [process.execPath, "--test", "scripts/unit/**/*.test.mjs"]],
  ["build", [NPX, "vite", "build"]],
  ["bundle", [process.execPath, "scripts/check-bundle.mjs"]],
  ["backup-record", [process.execPath, "scripts/release/verify-backup.mjs"]],
  ["package", [process.execPath, "-e", `
const p=require("./package.json");
if (p.dependencies?.three !== p.dependencies?.three) process.exit(1);
if (!p.dependencies?.three) throw new Error("three must be in dependencies");
if (!p.devDependencies?.["playwright-core"]) throw new Error("playwright-core must be in devDependencies");
if (!p.devDependencies?.["fast-check"]) throw new Error("fast-check must be in devDependencies");
console.log("Package placement OK");
`]],
  ["smoke", [process.execPath, "scripts/smoke/run.mjs"]],
  ["frontend-only", [process.execPath, "scripts/release/backend-check.mjs"]],
];

for (const [name, command] of steps) {
  const start = Date.now();
  process.stdout.write(`\n== ${name} `);
  const result = spawnSync(command[0], command.slice(1), {
    cwd: ROOT,
    encoding: "utf8",
    timeout: name === "build" ? 600_000 : 1_800_000,
  });
  process.stdout.write(result.stdout || "");
  process.stderr.write(result.stderr || "");
  const ms = Date.now() - start;
  console.log(`${name}: ${result.status === 0 ? "PASS" : "FAIL"} (${ms} ms)`);
  if (result.status !== 0) process.exit(result.status || 1);
}
