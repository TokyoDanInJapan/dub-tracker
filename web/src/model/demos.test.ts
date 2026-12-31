import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { LIMITS } from "../contract.gen.ts";
import { openSongFile } from "../samples/set.ts";
import { DEMOS, demoByKey, demoFile } from "./demos.ts";
import { blobLength, encodeSong } from "./encode.ts";
import { instrumentCount, parseSong, samplerSlotsInUse, sanitiseSong, serialiseSong, type Song } from "./song.ts";
import { starterSong } from "./starter.ts";
import { testSong } from "./testSong.ts";

const folder = new URL("../../public/", import.meta.url);

function valid(s: Song) {
  const json = serialiseSong(s);
  assert.equal(serialiseSong(sanitiseSong(structuredClone(s))), json, "sanitising changes nothing");
  assert.equal(serialiseSong(parseSong(json)), json);
  assert.ok(s.order.length <= LIMITS.maxOrders && s.patterns.length <= LIMITS.maxPatterns);
  // The encoder drops song lanes past the limit without a word, so a demo must stay within it.
  assert.ok(s.songLanes.length <= LIMITS.maxSongLanes, `${s.songLanes.length} song lanes`);
  for (const p of s.patterns) {
    assert.ok(p.lanes.length <= LIMITS.maxAutomationLanes, `${p.name} has ${p.lanes.length} lanes`);
    assert.equal(new Set(p.lanes.map((l) => l.target)).size, p.lanes.length, `${p.name} repeats a lane target`);
  }
  assert.equal(encodeSong(s).byteLength, blobLength(s.patterns, s.order.length, s.songLanes, s, instrumentCount(s)));
}

for (const demo of DEMOS) {
  test(`demo ${demo.name}: its set has a valid song and every sample, and a save and load keeps it`, async () => {
    const { song, samples } = await openSongFile(new Uint8Array(readFileSync(new URL(demoFile(demo.key), folder))));
    assert.equal(song.name, demo.name);
    // Some demos use only synths. A sampler must have its sample.
    const slots = song.samples.map((r) => r.slot);
    assert.deepEqual([...samplerSlotsInUse(song)].filter((slot) => !slots.includes(slot)), []);
    assert.deepEqual(song.samples.filter((r) => !samples.some((x) => x.hash === r.hash)), []);
    valid(song);
  });
}

test("the starter and the test song are valid, and each call builds a fresh song", () => {
  for (const make of [starterSong, testSong]) { valid(make()); assert.notEqual(make(), make()); }
  const s = starterSong();
  assert.deepEqual([s.name, s.patterns.length, s.order], ["untitled", 1, [0]]);
  assert.ok(s.patterns[0].cells.every((c) => !c.note), "no notes");
});

test("demos are found by key, the keys are unique, and the folder holds their sets and no others", () => {
  assert.equal(new Set(DEMOS.map((d) => d.key)).size, DEMOS.length);
  assert.equal(demoByKey("slack-water")?.name, "Slack Water");
  assert.equal(demoByKey("nope"), undefined);
  assert.deepEqual(readdirSync(new URL("demos/", folder)).sort(), DEMOS.map((d) => demoFile(d.key).slice("demos/".length)).sort());
});
