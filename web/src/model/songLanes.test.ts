import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOB, CH, G } from "../contract.gen.ts";
import { blobLength, encodeSong } from "./encode.ts";
import { automatableIds, channelId, globalId } from "./params.ts";
import { emptySong, newPattern, parseSong, serialiseSong } from "./song.ts";
import {
  MAX_SONG_LANES, MAX_SONG_POINTS, MAX_SONG_POINTS_TOTAL, remapSongLanes, sanitiseSongLanes, setSongPoint, songLaneValueAt, totalSongPoints, type SongLane,
} from "./songLanes.ts";

const GAIN = globalId(G.masterGain);
const DIV = globalId(G.delayDivision);
const lane = (target: number, points: [number, number][], interp: 0 | 1 = 1): SongLane =>
  ({ target, interp, points: points.map(([pos, value]) => ({ pos, value })) });

test("sanitising: unique automatable targets, sorted positions with the last duplicate winning, clamps and caps", () => {
  const raw = [
    { target: GAIN, interp: 1, points: [{ pos: 70, value: 0.5 }, { pos: 3, value: 2 }, { pos: 70, value: 0.25 }, { pos: 128, value: 1 }, { pos: -1, value: 0 }, { pos: 1.5, value: 0 }, { pos: 5, value: NaN }] },
    { target: GAIN, interp: 1, points: [] }, // duplicate target
    { target: DIV, interp: 1, points: [{ pos: 0, value: 0.5 }] }, // enum: forced to step
    { target: globalId(G.limiterEnabled), points: [] }, // not automatable
    { target: "x", points: [] },
  ];
  const out = sanitiseSongLanes(raw, 2); // two entries: positions 0 to 127
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].points, [{ pos: 3, value: 1 }, { pos: 70, value: 0.25 }]);
  assert.equal(out[1].interp, 0);
  const many = automatableIds(16).slice(0, MAX_SONG_LANES + 3).map((target) => ({ target, points: [] }));
  assert.equal(sanitiseSongLanes(many, 1).length, MAX_SONG_LANES);
  const full = { target: GAIN, points: Array.from({ length: MAX_SONG_POINTS + 10 }, (_, pos) => ({ pos, value: 0.5 })) };
  assert.equal(sanitiseSongLanes([full], 128)[0].points.length, MAX_SONG_POINTS);
  // The total applies in lane order: the ninth full lane gets no room.
  const nine = automatableIds(16).slice(0, 9).map((target) => ({ target, points: full.points.slice(0, MAX_SONG_POINTS) }));
  const capped = sanitiseSongLanes(nine, 128);
  assert.deepEqual(capped.map((l) => l.points.length), [...Array(8).fill(MAX_SONG_POINTS), 0]);
  assert.equal(totalSongPoints(capped), MAX_SONG_POINTS_TOTAL);
});

test("order edits and new points respect the total point limit", () => {
  const ids = automatableIds(16);
  const run = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ pos: from + i, value: 0 }));
  // Lane 0 has 64 points in entry 1. The others avoid entries 0 to 2, and the total is full.
  const lanes: SongLane[] = [{ target: ids[0], interp: 1, points: run(64, 100) }];
  for (let k = 1; k <= 7; k++) lanes.push({ target: ids[k], interp: 1, points: run(192, MAX_SONG_POINTS) });
  lanes.push({ target: ids[8], interp: 1, points: run(192, MAX_SONG_POINTS - 100) });
  assert.equal(totalSongPoints(lanes), MAX_SONG_POINTS_TOTAL);
  // Repeating entry 1 keeps every lane under its own cap, but passes the total.
  assert.equal(remapSongLanes(lanes, { kind: "insert", at: 2, copyFrom: 1 }), null);
  assert.ok(remapSongLanes(lanes, { kind: "insert", at: 2 }), "a plain insert adds no points");
  const extra: SongLane = { target: ids[9], interp: 1, points: [] };
  assert.equal(setSongPoint(extra, 5, 1, [...lanes, extra]), false, "a new point past the total is refused");
  assert.equal(setSongPoint(lanes[0], 64, 1, lanes), true, "replacing a point always fits");
});

test("order edits move points with their entries, copy on repeat, and refuse past the cap", () => {
  const lanes = [lane(GAIN, [[5, 0.1], [64 + 5, 0.2], [128 + 5, 0.3]])];
  const ins = remapSongLanes(lanes, { kind: "insert", at: 1 })!;
  assert.deepEqual(ins[0].points.map((p) => p.pos), [5, 128 + 5, 192 + 5]);
  const rep = remapSongLanes(lanes, { kind: "insert", at: 2, copyFrom: 1 })!;
  assert.deepEqual(rep[0].points.map((p) => [p.pos, p.value]), [[5, 0.1], [69, 0.2], [128 + 5, 0.2], [192 + 5, 0.3]]);
  const rem = remapSongLanes(lanes, { kind: "remove", at: 1 })!;
  assert.deepEqual(rem[0].points.map((p) => [p.pos, p.value]), [[5, 0.1], [64 + 5, 0.3]]);
  // A copy that would pass the cap refuses the whole edit.
  const dense = [lane(GAIN, Array.from({ length: MAX_SONG_POINTS }, (_, i) => [i, 0.5] as [number, number]))];
  assert.equal(remapSongLanes(dense, { kind: "insert", at: 1, copyFrom: 0 }), null);
  assert.ok(remapSongLanes(dense, { kind: "insert", at: 1 }), "a plain insert adds no points");
  assert.equal(lanes[0].points[1].pos, 69, "the input is not changed");
});

test("import drops invalid order entries and their points, and moves the rest with them", () => {
  const raw = JSON.parse(serialiseSong(emptySong()));
  raw.patterns.push({ name: "b", cells: [], lanes: [] });
  raw.order = [0, 9, 1]; // entry 1 refers to a pattern that does not exist
  raw.songLanes = [{ target: GAIN, interp: 1, points: [{ pos: 1, value: 0.1 }, { pos: 64 + 2, value: 0.2 }, { pos: 128 + 3, value: 0.3 }] }];
  const s = parseSong(JSON.stringify(raw));
  assert.deepEqual(s.order, [0, 1]);
  assert.deepEqual(s.songLanes[0].points, [{ pos: 1, value: 0.1 }, { pos: 64 + 3, value: 0.3 }]);
});

test("song lanes survive a save and load, older songs have none, and the blob carries them", () => {
  const s = emptySong();
  s.patterns.push(newPattern("b", 16));
  s.order = [0, 1];
  s.songLanes = [lane(GAIN, [[0, 0], [100, 1]]), lane(DIV, [[64, 3 / 7]], 0)];
  const back = parseSong(serialiseSong(s));
  assert.deepEqual(back.songLanes, s.songLanes);
  const old = JSON.parse(serialiseSong(s));
  old.version = 7;
  assert.deepEqual(parseSong(JSON.stringify(old)).songLanes, []);
  const buf = encodeSong(s);
  assert.equal(buf.byteLength, blobLength(2, 2, s.songLanes, 16));
  const v = new DataView(buf);
  const suffix = buf.byteLength - BLOB.songLanes.suffixSize - 2 * BLOB.songLanes.recordHeaderSize - 3 * BLOB.songLanes.pointSize;
  assert.equal(v.getUint16(suffix, true), 2);
  const rec = suffix + BLOB.songLanes.suffixSize;
  assert.deepEqual([v.getUint16(rec, true), v.getUint8(rec + 2), v.getUint16(rec + 4, true)], [GAIN, BLOB.laneInterpolation.linear, 2]);
  assert.deepEqual([v.getUint16(rec + 8, true), v.getUint16(rec + 10, true), v.getUint16(rec + 12, true), v.getUint16(rec + 14, true)], [0, 0, 100, BLOB.pointMax]);
  // An empty song still has the four-byte suffix.
  assert.equal(encodeSong(emptySong()).byteLength, blobLength(1, 1, [], 16));
});

test("display values: step holds, linear ramps across entries, nothing before the first point", () => {
  const l = lane(GAIN, [[10, 0], [74, 1]]);
  assert.equal(songLaneValueAt(l, 9), null);
  assert.equal(songLaneValueAt(l, 10), 0);
  assert.equal(songLaneValueAt(l, 42), 0.5);
  assert.equal(songLaneValueAt(l, 200), 1);
  assert.equal(songLaneValueAt({ ...l, interp: 0 }, 42), 0);
  const capped = lane(GAIN, Array.from({ length: MAX_SONG_POINTS }, (_, i) => [i, 0] as [number, number]));
  assert.equal(setSongPoint(capped, MAX_SONG_POINTS + 5, 1), false, "a new point past the cap is refused");
  assert.equal(setSongPoint(capped, 3, 1), true, "replacing a point always fits");
  assert.equal(capped.points[3].value, 1);
});

test("import applies the point cap after dropping invalid entries, so their points cost nothing", () => {
  const raw = JSON.parse(serialiseSong(emptySong()));
  raw.order = Array.from({ length: 128 }, (_, i) => (i === 0 ? 9 : 0)); // entry 0 is invalid and dropped
  const points = [
    ...Array.from({ length: 64 }, (_, r) => ({ pos: r, value: 0.1 })), // in the dropped entry
    ...Array.from({ length: MAX_SONG_POINTS }, (_, i) => ({ pos: 64 + i, value: 0.2 })),
  ];
  raw.songLanes = [{ target: GAIN, interp: 1, points }];
  const s = parseSong(JSON.stringify(raw));
  assert.equal(s.order.length, 127);
  assert.equal(s.songLanes[0].points.length, MAX_SONG_POINTS, "the dropped entry's 64 points did not use up the cap");
  assert.equal(s.songLanes[0].points[0].pos, 0);
  assert.equal(s.songLanes[0].points[0].value, 0.2);
});
