// Pure parts of the UI fidelity work (PLAN.md §36): typed values, knob families, the amp preview,
// the echo picture and pattern colours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANNEL_PARAMS, GLOBAL_PARAMS, INSTRUMENT_TYPES } from "../contract.gen.ts";
import { exactText, familyOf, parseTyped } from "./knob.ts";
import { ampLevel } from "./editors.ts";
import { echoes } from "./dubViews.ts";
import { CHANNEL_COLOURS, channelColour, patternColourIndex } from "./colours.ts";

const inst = (type: string, key: string) => INSTRUMENT_TYPES.find((t) => t.key === type)!.params.find((p) => p.key === key)!;
const chan = (key: string) => CHANNEL_PARAMS.find((p) => p.key === key)!;

test("typed values convert the param's own units and reject others", () => {
  const decay = inst("kick", "decay"); // seconds
  const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(parseTyped(decay, "350ms"), 0.35);
  assert.equal(parseTyped(decay, "2s"), 2);
  assert.equal(parseTyped(decay, "0.5"), 0.5);
  assert.equal(parseTyped(decay, "3dB"), null);
  const cutoff = inst("stab", "filterCutoff"); // Hz
  assert.equal(parseTyped(cutoff, "1.2k"), 1200);
  assert.equal(parseTyped(cutoff, "800 Hz"), 800);
  assert.equal(parseTyped(cutoff, "100000"), cutoff.max, "clamped to the range");
  assert.equal(parseTyped(cutoff, "loud"), null);
  const ms = [...GLOBAL_PARAMS, ...CHANNEL_PARAMS].find((p) => p.unit === "ms")!;
  near(parseTyped(ms, "0.02s"), Math.min(ms.max, Math.max(ms.min, 20)));
  assert.equal(parseTyped(chan("pan"), "-0,5"), -0.5, "a decimal comma works");
});

test("opening and leaving a typed value keeps the exact value", () => {
  const all = [...GLOBAL_PARAMS, ...CHANNEL_PARAMS, ...INSTRUMENT_TYPES.flatMap((t) => t.params)].filter((p) => p.curve !== "enum" && p.curve !== "toggle");
  for (const p of all) for (const v of [p.min, p.default, p.max, p.min + (p.max - p.min) * 0.3137]) {
    const back = parseTyped(p, exactText(p, v))!;
    assert.ok(Math.abs(back - v) <= Math.abs(v) * 1e-6 + 1e-12, `${p.key} ${v} came back as ${back}`);
  }
  assert.equal(exactText(inst("stab", "filterCutoff"), 1234), "1234", "not rounded to 1.2k");
});

test("knob families group params by what they shape", () => {
  assert.equal(familyOf("attack"), "amp");
  assert.equal(familyOf("pitchDecay"), "pitch");
  assert.equal(familyOf("filterCutoff"), "filter");
  assert.equal(familyOf("delaySend"), "space");
  assert.equal(familyOf("reverbDecay"), "space");
  assert.equal(familyOf("lfoRate"), "mod");
  assert.equal(familyOf("drive"), "tone");
});

test("the amp preview follows the engine's envelope shape", () => {
  const a = 0.01, d = 0.4, s = 0.3, r = 0.5, off = 1;
  assert.equal(ampLevel(0, a, d, s, r, off), 0);
  assert.equal(ampLevel(a / 2, a, d, s, r, off), 0.5, "the attack is linear");
  assert.ok(Math.abs(ampLevel(a + d, a, d, s, r, off) - (s + (1 - s) * Math.exp(-5))) < 1e-12, "decay is exp(-5t/decay) to sustain");
  const atOff = ampLevel(off, a, d, s, r, off);
  assert.ok(Math.abs(ampLevel(off + r, a, d, s, r, off) - atOff * Math.exp(-6.9)) < 1e-12, "release is exp(-6.9t/release) from the level at note off");
});

test("echo picture: the main head feeds back, taps repeat with it", () => {
  assert.deepEqual(echoes(1.5, 1.5, 1, 0.5, 8).map(([at]) => at), [1.5, 3, 4.5, 6, 7.5]);
  assert.deepEqual(echoes(1.5, 1.5, 1, 0.5, 8).map(([, g]) => g), [1, 0.5, 0.25, 0.125, 0.0625]);
  // A tap at 1/8 (0.5 beats) on a 3/8 head: every main echo carries it, scaled the same way.
  assert.deepEqual(echoes(0.5, 1.5, 0.3, 0.5, 4).map(([at]) => at), [0.5, 2, 3.5]);
  assert.equal(echoes(1, 1, 1, 0, 8).length, 1, "no feedback, one echo");
  assert.ok(echoes(0.25, 0.25, 1, 1.1, 8).length <= 64, "feedback above 1 is bounded");
});

test("colours: channels cycle the palette, and pattern names share one by their first word", () => {
  assert.equal(channelColour(0), "var(--ch-0)");
  assert.equal(channelColour(CHANNEL_COLOURS + 3), "var(--ch-3)");
  assert.equal(patternColourIndex("groove", 1), patternColourIndex("groove b", 7));
  assert.equal(patternColourIndex("", 5), 5 % CHANNEL_COLOURS);
  assert.ok(patternColourIndex("intro", 0) >= 0 && patternColourIndex("intro", 0) < CHANNEL_COLOURS);
});
