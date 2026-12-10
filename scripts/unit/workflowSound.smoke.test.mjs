import test from "node:test";
import assert from "node:assert/strict";
import { createWorkflowSound, tickFrequency } from "../../src/lib/workflowSound.js";

function fakeCtx(state = "running") {
  const log = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ connect() {} });
  return {
    log, state, currentTime: 0, destination: {},
    resume: async () => {},
    createOscillator: () => ({ ...node(), type: "", frequency: param(), detune: param(), start() { log.push(this.type); }, stop() {} }),
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), type: "", frequency: param() }),
  };
}

test("collapses within 80 ms keeping highest priority", () => {
  const ctx = fakeCtx(); const timers = [];
  const s = createWorkflowSound({ audioFactory: () => ctx, enabled: () => true, setTimer: (fn) => timers.push(fn) });
  s.playWf("tick", { step: 1 }); s.playWf("failure"); s.playWf("success");
  assert.equal(timers.length, 1);
  timers[0]();
  assert.deepEqual(ctx.log, ["square", "square"]);
});

test("silent when disabled, suspended, or factory throws", () => {
  for (const opts of [
    { audioFactory: () => fakeCtx(), enabled: () => false },
    { audioFactory: () => fakeCtx("suspended"), enabled: () => true },
    { audioFactory: () => { throw new Error("x"); }, enabled: () => true },
  ]) {
    const s = createWorkflowSound({ ...opts, setTimer: (fn) => fn() });
    assert.doesNotThrow(() => s.playWf("place"));
  }
});

test("tick pitch capped at step 12", () => {
  assert.equal(tickFrequency(0), 600);
  assert.equal(tickFrequency(20), tickFrequency(12));
});
