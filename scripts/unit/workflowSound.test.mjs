// Example tests for workflow sounds with a fake AudioContext (Req 10.6, 10.10, 10.12, 10.13).
import test from "node:test";
import assert from "node:assert/strict";
import { createWorkflowSound, tickFrequency, WF_SOUNDS } from "../../src/lib/workflowSound.js";

function fakeCtx(state = "running") {
  const oscs = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ connect() {} });
  return {
    oscs, state, currentTime: 0, destination: {},
    resume: async () => {},
    createOscillator() {
      const o = { ...node(), type: "", freqs: [], detune: param(), start() {}, stop() {} };
      o.frequency = { ...param(), setValueAtTime: (f) => o.freqs.push(f) };
      oscs.push(o);
      return o;
    },
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), type: "", frequency: param() }),
  };
}
const make = (ctx, enabled = true) => {
  const timers = [];
  const s = createWorkflowSound({ audioFactory: () => ctx, enabled: () => enabled, setTimer: (fn) => timers.push(fn) });
  return { s, run: () => timers.splice(0).forEach((fn) => fn()), timers };
};

test("each of the 8 sounds creates oscillators", () => {
  assert.equal(WF_SOUNDS.length, 8);
  for (const name of WF_SOUNDS) {
    const ctx = fakeCtx(); const { s, run } = make(ctx);
    s.playWf(name, { step: 2 }); run();
    assert.ok(ctx.oscs.length > 0, name);
  }
});

test("nothing is created when sound is off", () => {
  const ctx = fakeCtx(); const { s, run, timers } = make(ctx, false);
  for (const name of WF_SOUNDS) s.playWf(name);
  run();
  assert.equal(timers.length, 0);
  assert.equal(ctx.oscs.length, 0);
});

test("throwing factory or suspended context stays silent without throwing", () => {
  const sus = fakeCtx("suspended"); const a = make(sus);
  a.s.playWf("success"); assert.doesNotThrow(a.run);
  assert.equal(sus.oscs.length, 0);
  const timers = [];
  const b = createWorkflowSound({ audioFactory: () => { throw new Error("no audio"); }, enabled: () => true, setTimer: (fn) => timers.push(fn) });
  assert.doesNotThrow(() => { b.playWf("failure"); timers.forEach((fn) => fn()); });
});

test("calls within 80 ms collapse to the highest priority", () => {
  const cases = [
    [["place", "start", "success", "failure", "tick"], 2, "square"],      // failure: 2 square oscillators
    [["tick", "success", "start", "place"], 3, "sine"],                   // success: 3-note arpeggio
    [["place", "connect", "start"], 1, "sawtooth"],                       // start
  ];
  for (const [names, count, type] of cases) {
    const ctx = fakeCtx(); const { s, run, timers } = make(ctx);
    names.forEach((n) => s.playWf(n));
    assert.equal(timers.length, 1);
    run();
    assert.equal(ctx.oscs.length, count, names.join(","));
    assert.ok(ctx.oscs.every((o) => o.type === type));
  }
});

test("tick frequency rises with step and caps at 12", () => {
  for (let i = 0; i < 12; i++) assert.ok(tickFrequency(i + 1) > tickFrequency(i));
  assert.equal(tickFrequency(13), tickFrequency(12));
  assert.equal(tickFrequency(99), tickFrequency(12));
  const ctx = fakeCtx(); const { s, run } = make(ctx);
  s.playWf("tick", { step: 5 }); run();
  assert.equal(ctx.oscs[0].freqs[0], tickFrequency(5));
});
