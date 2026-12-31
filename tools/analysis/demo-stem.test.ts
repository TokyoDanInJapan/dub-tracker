// demo-stem.ts cuts: song lanes move with their entries and start at the value they had at the
// cut, and --chase renders from the start and keeps the audio from the cut.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CH, GLOBAL_PARAMS } from "../../web/src/contract.gen.ts";
import { channelId } from "../../web/src/model/params.ts";
import { cellIndex, emptySong, newPattern, type Song } from "../../web/src/model/song.ts";
import { applyPatch, cutSong, entryFrame, prefixSong } from "./demo-stem.ts";

/** Four entries: a held note on channel 2 in entry 0, a hit on channel 3 in entry 1, a note-off on
 * channel 4 after its note. One linear song lane on channel 2's volume from 0 to 1 over entries 0 to 3. */
function song(): Song {
  const s = emptySong();
  s.patterns = [newPattern("a", 16), newPattern("b", 16), newPattern("c", 16)];
  Object.assign(s.patterns[0].cells[cellIndex(0, 2, 16)], { note: 48, inst: 1, vol: 40 });
  Object.assign(s.patterns[0].cells[cellIndex(0, 4, 16)], { note: 50, inst: 1 });
  Object.assign(s.patterns[0].cells[cellIndex(8, 4, 16)], { note: 254 });
  Object.assign(s.patterns[1].cells[cellIndex(4, 3, 16)], { note: 60, inst: 1 });
  s.order = [0, 1, 2, 2];
  s.songLanes = [{ target: channelId(2, CH.volume), interp: 1, points: [{ pos: 0, value: 0 }, { pos: 4 * 64 - 1, value: 1 }] }];
  return s;
}

test("a cut moves song lane points with their entries and sets the value at the cut", () => {
  const s = song();
  cutSong(s, 2, 4);
  assert.equal(s.order.length, 2);
  const pts = s.songLanes[0].points;
  assert.equal(pts[0].pos, 0);
  assert.ok(Math.abs(pts[0].value - 128 / 255) < 1e-9, `value at the cut ${pts[0].value}`);
  assert.deepEqual(pts[1], { pos: 2 * 64 - 1, value: 1 });
});

test("--chase keeps entries from the start up to TO, with their song lanes, and skips to FROM's first frame", () => {
  const s = song();
  const lanes = s.songLanes.length;
  const order = s.order.slice();
  prefixSong(s, 3);
  assert.deepEqual(s.order, order.slice(0, 3));
  assert.equal(s.songLanes.length, lanes);
  for (const l of s.songLanes) assert.ok(l.points.every((p) => p.pos < 3 * 64));
  // Entry 2 starts after two entries of 64 rows at the song's tempo.
  assert.equal(entryFrame(s, 2, 48000), Math.round(((2 * 64 * 60) / (s.bpm * 4)) * 48000));
  assert.equal(entryFrame(s, 0, 48000), 0);
});

test("a patch sets params by key and rejects unknown keys", () => {
  const s = song();
  applyPatch(s, { ch: { "1": { volume: 0.5 } }, g: { [GLOBAL_PARAMS[0].key]: 0.3 } });
  assert.equal(s.channels[1].params[CH.volume], 0.5);
  assert.equal(s.globals[GLOBAL_PARAMS[0].index], 0.3);
  assert.throws(() => applyPatch(s, { ch: { "1": { nope: 1 } } }), /no channel param "nope"/);
});
