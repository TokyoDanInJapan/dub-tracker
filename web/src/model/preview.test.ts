import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOB, CH, CHORDS, INST_TYPE } from "../contract.gen.ts";
import { testSong } from "./testSong.ts";
import { blobLength, encodeSong } from "./encode.ts";
import { makeChord, voiceChord } from "./music.ts";
import { buildPreviewSong, gateRow, previewRoot, previewSeconds, rowStart } from "./preview.ts";
import { cellIndex, newInstrument, samplerSlotIndex, type Song } from "./song.ts";
import { previewKey } from "../app/previewKey.ts";

const req = (song: Song, extra: Partial<{ note: number; chord: number }> = {}) =>
  ({ channel: song.channels[4], instrument: song.instruments[4]!, note: 53, chord: makeChord(8, 0), ...extra });

test("a preview song plays one note through one channel, with nothing else", () => {
  const song = testSong();
  const p = buildPreviewSong(song, req(song));
  assert.equal(p.patterns.length, 1);
  assert.deepEqual(p.order, [0]);
  assert.deepEqual(p.globals, song.globals);
  assert.notEqual(p.globals, song.globals, "fresh arrays, not shared");
  assert.equal(p.bpm, song.bpm);
  assert.equal(p.swing, song.swing);
  assert.equal(p.seed, song.seed);
  assert.equal(p.channels[0].params[CH.mute], 0);
  assert.ok(p.channels.slice(1).every((c) => c.params[CH.mute] === 1));
  assert.deepEqual(p.channels[0].params.filter((_, i) => i !== CH.defaultInstrument && i !== CH.mute),
    song.channels[4].params.filter((_, i) => i !== CH.defaultInstrument && i !== CH.mute));
  assert.deepEqual(p.instruments[0]?.params, song.instruments[4]!.params);
  assert.ok(p.instruments.slice(1).every((i) => i === null));
  assert.equal(p.patterns[0].lanes.length, 0);
  assert.ok(p.patterns[0].ghosts.every((g) => g === null));
  const first = p.patterns[0].cells[cellIndex(0, 0, 16)];
  assert.deepEqual([first.note, first.inst, first.vol, first.chord, first.fx1c, first.fx2c, first.micro, first.cond], [53, 1, 48, makeChord(8, 0), 0, 0, 0, 0]);
  assert.equal(first.prob, BLOB.probAlways);
  const gate = gateRow(song.bpm, song.swing);
  assert.equal(p.patterns[0].cells[cellIndex(gate, 0, 16)].note, BLOB.noteOff);
  assert.equal(p.patterns[0].cells.filter((c) => c.note).length, 2, "the note and its note-off only");
  assert.equal(p.macros.every((m) => m === null), true);
  assert.equal(encodeSong(p).byteLength, blobLength(1, 1, [], 16));
  // Editing the source afterwards changes nothing in the preview.
  song.instruments[4]!.params[0] = 0;
  assert.notEqual(p.instruments[0]!.params[0], 0);
});

test("the gate row is the first row at or after 2 seconds, and the root falls back to C3", () => {
  assert.equal(gateRow(120), 16); // 0.125 s rows
  assert.equal(gateRow(112), 15); // 0.1339 s rows: 14.9 -> 15
  assert.equal(gateRow(40), 6); // 0.375 s rows: 5.33 -> 6
  // Swing moves row starts: at 120 BPM with swing 0.25, even rows last 0.15625 s and odd 0.09375 s.
  assert.ok(Math.abs(rowStart(2, 120, 0.25) - 0.25) < 1e-12);
  assert.ok(Math.abs(rowStart(3, 120, 0.25) - 0.40625) < 1e-12);
  assert.equal(gateRow(117, 0.3), 16, "row 15 starts at 1.962 s with swing, row 16 at 2.051 s");
  assert.equal(gateRow(117, 0), 16);
  // The length is the gate, then 0.5 s of release, then the 40 ms fade.
  assert.ok(Math.abs(previewSeconds(120, 0) - (2 + 0.5 + 0.04)) < 1e-9);
  for (const n of [0, 254, 128, -1, 1.5]) assert.equal(previewRoot(n), 48);
  assert.equal(previewRoot(1), 1);
  assert.equal(previewRoot(127), 127);
});

test("a sampler preview keeps only its own sample reference", () => {
  const song = testSong();
  const sampler = newInstrument(INST_TYPE.sampler);
  sampler.params[samplerSlotIndex()] = 3;
  song.samples = [{ slot: 0, name: "a", hash: "aa" }, { slot: 3, name: "b", hash: "bb" }] as Song["samples"];
  const p = buildPreviewSong(song, { channel: song.channels[0], instrument: sampler, note: 60, chord: 0 });
  assert.deepEqual(p.samples.map((r) => [r.slot, r.hash]), [[3, "bb"]]);
  assert.notEqual(p.samples[0], song.samples[1], "a copy, not the song's own reference");
  const plain = buildPreviewSong(song, req(song));
  assert.deepEqual(plain.samples, [], "a non-sampler preview carries no samples");
  assert.throws(() => buildPreviewSong(song, { channel: song.channels[0], instrument: null as never, note: 60, chord: 0 }), /no instrument/);
});

test("chord voicings follow the contract's rule, against fixed examples and an independent model", () => {
  // Literal examples, worked by hand from the contract text.
  const ex: [number, number, boolean, boolean, number[]][] = [
    [1, 0, false, false, [0, 3, 7]],
    [1, 1, false, false, [3, 7, 12]],
    [1, 2, false, false, [7, 12, 15]],
    [1, 3, false, false, [7, 12, 15]], // inversion clamps at count - 1
    [1, 0, true, false, [0, 7, 15]],
    [2, 0, false, true, [-2, 0, 3, 7]],
    [3, 2, false, false, [7, 10, 12, 14, 15]],
  ];
  for (const [type, inv, spread, drop, want] of ex) assert.deepEqual(voiceChord(makeChord(type, inv, spread, drop)), want, `${type} ${inv} ${spread} ${drop}`);
  // An independent model of the contract text, for every combination.
  const model = (intervals: readonly number[], inv: number, spread: boolean, drop: boolean) => {
    const n = [...intervals].sort((a, b) => a - b);
    const k = Math.min(inv, n.length - 1);
    const moved = n.map((x, i) => (i < k ? x + 12 : x)).sort((a, b) => a - b);
    const spreadOut = spread ? moved.map((x, i) => (i % 2 ? x + 12 : x)).sort((a, b) => a - b) : moved;
    const out = spreadOut.slice();
    if (drop) out[out.length - 1] -= 12;
    return out.sort((a, b) => a - b);
  };
  for (const c of CHORDS) for (let inv = 0; inv < 4; inv++) for (const spread of [false, true]) for (const drop of [false, true]) {
    assert.deepEqual(voiceChord(makeChord(c.id, inv, spread, drop)), model(c.intervals, inv, spread, drop), `${c.key} ${inv} ${spread} ${drop}`);
  }
});

test("the preview cache key follows rate, engine build and sample content", () => {
  const base = { blobHash: "b", sampleRate: 48000, buildId: "e1", sampleHashes: ["s1"] };
  const k = previewKey(base);
  assert.notEqual(previewKey({ ...base, sampleRate: 44100 }), k);
  assert.notEqual(previewKey({ ...base, buildId: "e2" }), k);
  assert.notEqual(previewKey({ ...base, sampleHashes: ["s2"] }), k);
  assert.notEqual(previewKey({ ...base, blobHash: "c" }), k);
  assert.equal(previewKey({ ...base }), k);
});
