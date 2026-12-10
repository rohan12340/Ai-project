import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { THEME_KEY, THEMES, readTheme, writeTheme, normalizeTheme } from "../../src/pages/dashboard/wfTheme.js";

const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test("defaults to neon and ignores invalid stored values", () => {
  assert.equal(readTheme(mem()), "neon");
  assert.equal(readTheme(mem({ [THEME_KEY]: "pink" })), "neon");
  assert.equal(readTheme({ getItem() { throw new Error("off"); } }), "neon");
});

test("write then read round-trips valid themes; invalid input saves neon", () => {
  fc.assert(fc.property(fc.oneof(fc.constantFrom(...THEMES), fc.string()), (t) => {
    const s = mem();
    const saved = writeTheme(t, s);
    assert.equal(saved, normalizeTheme(t));
    assert.equal(readTheme(s), saved);
  }));
});

test("CSS defines background and all 7 node colors per design for each theme", () => {
  const css = readFileSync(new URL("../../src/workflows.css", import.meta.url), "utf8");
  const expect = {
    neon: ["#070b1f", "#22d3ee", "#fbbf24", "#a78bfa", "#2dd4bf", "#60a5fa", "#818cf8", "#f472b6"],
    aurora: ["#05070a", "#34d399", "#a3e635", "#c084fc", "#2dd4bf", "#38bdf8", "#e879f9", "#f0abfc"],
    solar: ["#1a0f08", "#fbbf24", "#fb923c", "#f87171", "#facc15", "#fdba74", "#fca5a5", "#fb7185"],
  };
  const vars = ["bg", "c-trigger", "c-condition", "c-run_agent", "c-create_task", "c-update_task", "c-create_report", "c-notify"];
  for (const [name, vals] of Object.entries(expect)) {
    const block = css.match(new RegExp(`\\[data-wf-theme="${name}"\\] \\{([^}]*)\\}`))[1];
    vars.forEach((v, i) => assert.match(block, new RegExp(`--wf-${v}: ${vals[i]};`), `${name} --wf-${v}`));
    assert.match(block, /--wf-grid-dot:/);
    assert.match(block, /--wf-panel:/, `${name} --wf-panel`);
    assert.match(block, /--wf-border:/, `${name} --wf-border`);
  }
});
