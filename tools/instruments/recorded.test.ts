import assert from "node:assert/strict";
import { test } from "node:test";
import { audio, SR } from "./dsp.ts";
import { BANKS, LIBRARIES, loudness, nearest, recordingUrl, tighten } from "./recorded.ts";

// These need no recordings: a build fetches those, and the tests must run without them.
test("the banks name their notes as the song does, with middle C at 60", () => {
  assert.match(BANKS.violas.notes[60 + 12], /_C4_/);
  assert.match(BANKS.uprightSoft.notes[69], /_A3\.wav$/);
  assert.equal(Object.keys(BANKS.uprightFirm.notes).length, 24);
});
test("a note takes the nearest recording", () => {
  assert.equal(nearest(BANKS.uprightSoft, 58), 57);
  assert.equal(nearest(BANKS.flute, 55), 60);
});
test("every library is fetched at a fixed commit, and its paths are escaped", () => {
  for (const [, commit] of Object.values(LIBRARIES)) assert.match(commit, /^[0-9a-f]{40}$/);
  assert.match(recordingUrl("VCSL", "Upright Piano, Knight/A_C#2.wav"), /\/Upright%20Piano%2C%20Knight\/A_C%232\.wav$/);
});
test("tighten puts the accent at the asked time, and loudness reads its level", () => {
  const a = audio(0.4), from = Math.round(0.1 * SR);
  for (let i = from; i < from + 0.02 * SR; i++) a.l[i] = a.r[i] = i % 2 ? 0.5 : -0.5;
  assert.ok(Math.abs(loudness(a, 0.02) - 0.5) < 0.01);
  const b = tighten(a, 0.018), at = b.l.findIndex((x) => Math.abs(x) > 0.4) / SR;
  assert.ok(Math.abs(at - 0.018) < 0.006, `the accent is at ${at}`);
});
