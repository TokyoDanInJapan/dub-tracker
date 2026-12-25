import { test } from "node:test";
import assert from "node:assert/strict";
import { CH, G } from "../contract.gen.ts";
import { testSong } from "./testSong.ts";
import { MACRO_SLOTS, MACRO_TARGETS, macroValues, morphValue, sanitiseMacros, type Macro } from "./macros.ts";
import { channelId, globalId } from "./params.ts";
import { parseSong, serialiseSong } from "./song.ts";

const FB = globalId(G.delayFeedback);
const CUT = channelId(4, CH.cutoff);
const DIV = globalId(G.delayDivision);

test("sanitising turns any macros field into 8 valid slots", () => {
  for (const bad of [undefined, null, 5, "x", {}]) {
    assert.deepEqual(sanitiseMacros(bad, 16), Array(MACRO_SLOTS).fill(null));
  }
  const many = Array.from({ length: 12 }, () => ({ name: "m", targets: [{ id: FB, a: 0.1, b: 0.2 }] }));
  const slots = sanitiseMacros(many, 16);
  assert.equal(slots.length, MACRO_SLOTS);
  assert.ok(slots.every((m) => m !== null));
  const padded = sanitiseMacros([null, 7, { name: "x", targets: [{ id: FB, a: 0, b: 1 }] }], 16);
  assert.deepEqual(padded.map((m) => m?.name ?? null), [null, null, "x", null, null, null, null, null]);
});

test("sanitising drops bad targets, keeps the first duplicate, clamps and cuts after filtering", () => {
  const targets: unknown[] = [
    null, "x", { id: "256", a: 0, b: 1 }, { id: FB + 0.5, a: 0, b: 1 }, // not integer ids
    { id: globalId(G.limiterEnabled), a: 0, b: 1 }, // not automatable
    { id: 9999, a: 0, b: 1 }, // no such param
    { id: CUT, a: NaN, b: 1000 }, { id: CUT, a: 500, b: Infinity }, { id: CUT, a: -Infinity, b: 1000 }, // non-finite
    { id: FB, a: 1e308, b: -5 }, // clamped
    { id: FB, a: 0.3, b: 0.4 }, // duplicate: the first valid one won
    { id: DIV, a: 2.6, b: 9 }, // enum: rounded and clamped
  ];
  for (let ch = 0; ch < 8; ch++) targets.push({ id: channelId(ch, CH.delaySend), a: 0, b: 1 });
  const [m] = sanitiseMacros([{ name: `  ${"long name ".repeat(5)}  `, targets }], 16);
  assert.ok(m);
  assert.equal(m.name.length, 24);
  assert.equal(m.name, "long name long name long");
  assert.equal(m.targets.length, MACRO_TARGETS);
  assert.deepEqual(m.targets[0], { id: FB, a: 1.1, b: 0 });
  assert.deepEqual(m.targets[1], { id: DIV, a: 3, b: 7 });
  assert.deepEqual(m.targets.slice(2).map((t) => t.id), [0, 1, 2, 3, 4, 5].map((ch) => channelId(ch, CH.delaySend)));
  // A macro with nothing valid left empties its slot, and a missing name takes the slot number.
  assert.equal(sanitiseMacros([{ name: "gone", targets: [{ id: 9999, a: 0, b: 0 }] }], 16)[0], null);
  assert.equal(sanitiseMacros([null, { targets: [{ id: FB, a: 0, b: 1 }] }], 16)[1]?.name, "macro 2");
});

test("macros survive a save and load, and the demo's are valid as written", () => {
  const s = testSong();
  const before = structuredClone(s.macros);
  assert.ok(before[0] && before[1]);
  assert.deepEqual(sanitiseMacros(before, 16), before);
  assert.deepEqual(parseSong(serialiseSong(s)).macros, before);
  // At A, the demo's macros reproduce the mix as written.
  for (const t of before[0]!.targets) {
    const v = t.id === FB ? s.globals[G.delayFeedback] : t.a;
    assert.equal(t.a, v);
  }
});

test("morphing: exact ends, an even pitch midpoint for exp params, steps at 0.5, and bad positions ignored", () => {
  const cut = { id: CUT, a: 400, b: 1600 };
  assert.equal(morphValue(cut, 0), 400);
  assert.equal(morphValue(cut, 1), 1600);
  assert.ok(Math.abs(morphValue(cut, 0.5) - 800) < 1e-9, "geometric midpoint");
  const fb = { id: FB, a: 0.2, b: 0.8 };
  assert.ok(Math.abs(morphValue(fb, 0.25) - 0.35) < 1e-12);
  for (const [a, b] of [[1, 6], [6, 1]]) {
    const div = { id: DIV, a, b };
    assert.equal(morphValue(div, 0.4999), a);
    assert.equal(morphValue(div, 0.5), b);
  }
  const macro: Macro = { name: "m", targets: [cut, fb] };
  assert.deepEqual(macroValues(macro, -3), [[CUT, 400], [FB, 0.2]]);
  assert.deepEqual(macroValues(macro, 7), [[CUT, 1600], [FB, 0.8]]);
  assert.equal(macroValues(macro, NaN), null);
  assert.equal(macroValues(macro, Infinity), null);
});
