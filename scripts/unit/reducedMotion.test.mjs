// Reduced motion switch for the workflow builder (Req 8.12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prefersReducedMotion } from "../../src/lib/reducedMotion.js";
import { prefersReducedMotion as scene3dReduced } from "../../src/three/workflowGraph3d.js";

const fakeWin = (reduce) => ({
  matchMedia: (q) => ({ matches: q === "(prefers-reduced-motion: reduce)" ? reduce : false, addEventListener() {}, removeEventListener() {} }),
});

test("prefersReducedMotion reads the media query", () => {
  assert.equal(prefersReducedMotion(fakeWin(true)), true);
  assert.equal(prefersReducedMotion(fakeWin(false)), false);
});
test("prefersReducedMotion is false without matchMedia or when it throws", () => {
  assert.equal(prefersReducedMotion(undefined), false);
  assert.equal(prefersReducedMotion({}), false);
  assert.equal(prefersReducedMotion({ matchMedia() { throw new Error("no"); } }), false);
});
test("3D scene flag: explicit boolean wins over the media query", () => {
  assert.equal(scene3dReduced(true), true);
  assert.equal(scene3dReduced(false), false);
});

const css = readFileSync(new URL("../../src/workflows.css", import.meta.url), "utf8");
const blocksUnder = (re) => { const out = []; let m; while ((m = re.exec(css))) out.push(css.slice(m.index, css.indexOf("\n}", m.index))); return out.join("\n"); };
const mediaRules = blocksUnder(/@media \(prefers-reduced-motion: reduce\)\s*\{/g);
const attrRules = css.split("\n").filter((l, i, a) => a.slice(Math.max(0, i - 3), i + 1).some((x) => x.includes('[data-reduced-motion="true"]'))).join("\n");

test("every named workflow animation exists in the CSS", () => {
  for (const k of ["wf-node-in", "wf-dash", "wf-pulse-ring", "wf-burst", "wf-shake", "wf-aurora", "wf-scan", "wf-glitch"]) assert.match(css, new RegExp(`@keyframes ${k}\\b`));
});
for (const [label, rules] of [["@media reduce", mediaRules], ["data-reduced-motion", attrRules]]) {
  test(`${label} disables node-in, preview dash, pulse ring, burst, shake and transitions`, () => {
    assert.match(rules, /\*::before[^{]*\{[^}]*animation: none !important;[^}]*transition: none !important;/);
    assert.match(rules, /\.wf-node[,\s][^{]*\{[^}]*animation: none/);
    assert.match(rules, /\.wf-edge-preview[^{]*\{[^}]*animation: none/);
    assert.match(rules, /\.wf-node\.is-running::after[^{]*\{[^}]*display: none/);
    assert.match(rules, /\.wf-node\.is-burst::before[^{]*\{[^}]*display: none/);
    assert.match(rules, /\.wf-node\.is-shake[^{]*\{[^}]*animation: none/);
    assert.match(rules, /\.wf-particles\s*\{\s*display: none/);
    assert.match(rules, /\.wf-aurora::before[^{]*\{[^}]*animation: none/);
    assert.match(rules, /\.wf-node\.is-glitch[^{]*\{[^}]*animation: none/);
    assert.match(rules, /\.wf-scan\s*\{\s*display: none/);
    assert.match(rules, /\.wf-node\s*\{\s*transform: none/);
    assert.doesNotMatch(rules, /(box-shadow|background|filter|color)\s*:\s*none/, "static glows and colors stay");
  });
}
