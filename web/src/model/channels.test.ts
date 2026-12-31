// Songs of 1 to 64 channels: the version 15 blob and JSON, the two channel id
// banks, adding and removing channels, the duckSource migration and the status trigger words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  BLOB, BLOB_VERSION, CH, CHANNEL_PARAMS, G, GLOBAL_PARAMS, LIMITS, LOAD_MODE, STATUS, decodeChannelParamId,
} from "../contract.gen.ts";
import { blobLayout, blobLength, encodeSong } from "./encode.ts";
import { addChannel, idAfterRemove, removeChannel } from "./channels.ts";
import { DUCK_NONE, duckPointCode, duckSelector, migrateDuckPoint, pointCode } from "./duck.ts";
import { automatableIds, channelId, globalId, paramForId } from "./params.ts";
import { macroSlotOf } from "./macros.ts";
import { cellAt, cellIndex, emptyCell, emptySong, newLane, newPattern, padChannels, parseSong, serialiseSong, type Song } from "./song.ts";
import { decodeStatus, loadModeFor, triggered } from "../audio/status.ts";
import { clearStabV19 } from "../../../tools/legacy.ts";
import { v14SongJson } from "../../../tools/fixtures/v14Song.ts";

const align4 = (n: number) => Math.ceil(n / 4) * 4;
const COUNTS = [1, 15, 16, 17, 31, 32, 33, 63, 64];

/** A test-side reader of the version 15 blob: just enough to check what the encoder wrote. */
function readBlob(buf: ArrayBuffer) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  const n = u8[12], patterns = v.getUint16(16, true), orders = v.getUint16(18, true);
  const at = blobLayout(n, orders, u8[15], patterns);
  const channel = (ch: number, index: number) => v.getFloat32(BLOB.channelParamsOffset + ch * BLOB.channelRecordSize + index * 4, true);
  const instrumentType = (slot: number) => v.getUint32(at.instruments + slot * BLOB.instrumentRecordSize, true);
  const order = Array.from({ length: orders }, (_, i) => v.getUint16(at.orders + i * 2, true));
  const note = (p: number, row: number, ch: number) => u8[at.cells + p * at.patternBytes + (row * n + ch) * BLOB.cellSize];
  const lanesAt = at.cells + patterns * at.patternBytes;
  const counts = Array.from({ length: patterns }, (_, p) => v.getUint16(lanesAt + p * 2, true));
  let off = lanesAt + align4(patterns * 2);
  const laneTargets: number[][] = counts.map((c) => Array.from({ length: c }, () => { const t = v.getUint16(off, true); off += BLOB.laneRecordSize; return t; }));
  const songLanes: { target: number; values: number[] }[] = [];
  const count = v.getUint16(off, true);
  off += BLOB.songLanes.suffixSize;
  for (let i = 0; i < count; i++) {
    const target = v.getUint16(off, true), points = v.getUint16(off + 4, true);
    off += BLOB.songLanes.recordHeaderSize;
    const values = Array.from({ length: points }, (_, k) => v.getUint16(off + k * 4 + 2, true));
    off += points * BLOB.songLanes.pointSize;
    songLanes.push({ target, values });
  }
  return { version: v.getUint16(4, true), n, total: v.getUint32(8, true), end: off, channel, instrumentType, order, note, laneTargets, songLanes, duck: v.getFloat32(BLOB.globalParamsOffset + G.duckSource * 4, true) };
}

/** The review's length formula for version 18 (engine/M19_SPEC_REVIEW.md, re-check part 3), and version 20's pattern lengths, with M = 16 unless given. */
const formula = (n: number, p: number, o: number, a: number, s: number, q: number, m = 16) =>
  align4(448 + 384 * n + 256 * m + 2 * o) + align4(p) + 768 * n * p + align4(2 * p) + 132 * a + 4 + 8 * s + 4 * q;

/** A song of n channels with something on every channel, and lanes, a macro and the duck source on the last. */
function songOf(n: number): Song {
  const s = emptySong(n);
  s.patterns.push(newPattern("p01", n));
  s.order = [0, 1, 0];
  s.channels.forEach((c, ch) => { c.name = `k${ch}`; c.params[CH.volume] = (ch + 1) / 100; });
  for (const [pi, p] of s.patterns.entries()) {
    for (let ch = 0; ch < n; ch++) Object.assign(p.cells[cellIndex(ch % 64, ch, n)], { note: 30 + ((ch + pi) % 90), inst: 1, vol: ch % 65 });
    p.ghosts[cellIndex(63, n - 1, n)] = { ...emptyCell(), note: 99 };
  }
  const last = n - 1;
  const cut = newLane(channelId(last, CH.cutoff));
  cut.points[0] = 0.25;
  const fb = newLane(globalId(G.delayFeedback));
  fb.points[5] = 0.5;
  s.patterns[1].lanes = [fb, cut];
  s.songLanes = [{ target: channelId(last, CH.volume), interp: 1, points: [{ pos: 0, value: 0.1 }, { pos: 100, value: 0.9 }] }];
  s.macros[0] = { name: "last", targets: [{ id: channelId(last, CH.delaySend), a: 0, b: 1 }] };
  s.globals[G.duckSource] = last;
  return s;
}

test("songs of 1 to 64 channels round-trip through JSON with rows of N", () => {
  for (const n of COUNTS) {
    const s = songOf(n);
    const text = serialiseSong(s);
    const raw = JSON.parse(text);
    assert.equal(raw.version, BLOB_VERSION);
    assert.equal(raw.channels.length, n, `N=${n} saves N channels`);
    assert.equal(raw.patterns[0].cells.length, 64 * n, `N=${n} saves rows of N`);
    const back = parseSong(text);
    assert.deepEqual(back, s, `N=${n}`);
    assert.equal(cellAt(back.patterns[1], (n - 1) % 64, n - 1).note, 30 + (n % 90));
  }
});

test("songs of 1 to 64 channels encode blobs with N in the header and offsets that follow N", () => {
  for (const n of COUNTS) {
    const s = songOf(n);
    const buf = encodeSong(s);
    const b = readBlob(buf);
    assert.equal(b.version, BLOB_VERSION);
    assert.equal(b.n, n);
    assert.equal(b.total, buf.byteLength);
    assert.equal(b.end, buf.byteLength, `N=${n}: every section accounted for`);
    const points = s.songLanes.reduce((k, l) => k + l.points.length, 0);
    assert.equal(buf.byteLength, formula(n, 2, 3, 2, 1, points), `N=${n} length`);
    assert.equal(buf.byteLength, blobLength(s.patterns, s.order.length, s.songLanes, n));
    for (let ch = 0; ch < n; ch++) assert.equal(b.channel(ch, CH.volume), Math.fround((ch + 1) / 100));
    assert.equal(b.instrumentType(0), 0);
    assert.deepEqual(b.order, [0, 1, 0]);
    for (let ch = 0; ch < n; ch++) assert.equal(b.note(1, ch % 64, ch), 30 + ((ch + 1) % 90), `N=${n} channel ${ch}`);
    assert.deepEqual(b.laneTargets, [[], [globalId(G.delayFeedback), channelId(n - 1, CH.cutoff)]]);
    assert.deepEqual(b.songLanes.map((l) => l.target), [channelId(n - 1, CH.volume)]);
    assert.equal(b.duck, n - 1);
    // The ghost on the last channel is written only when auditioning.
    assert.equal(readBlob(encodeSong(s, { mergeGhosts: true })).note(0, 63, n - 1), 99);
    assert.equal(b.note(0, 63, n - 1), n - 1 === 63 ? 30 + 63 : 0);
  }
});

test("the largest blob of 16 instruments is 3,847,556 bytes", () => {
  const n = 64;
  const s = emptySong(n);
  s.patterns = Array.from({ length: LIMITS.maxPatterns }, (_, i) => newPattern(`p${i}`, n));
  s.order = Array.from({ length: LIMITS.maxOrders }, (_, i) => i % LIMITS.maxPatterns);
  const ids = automatableIds(n);
  for (const p of s.patterns) p.lanes = ids.slice(0, LIMITS.maxAutomationLanes).map(newLane);
  const per = LIMITS.maxSongLanePointsTotal / LIMITS.maxSongLanes;
  s.songLanes = ids.slice(-LIMITS.maxSongLanes).map((target) => ({ target, interp: 0 as const, points: Array.from({ length: per }, (_, k) => ({ pos: k * 16, value: 0.5 })) }));
  const buf = encodeSong(s);
  assert.equal(buf.byteLength, 3_847_556);
  assert.ok(buf.byteLength <= LIMITS.uploadCapacity);
});

test("at 16 channels the blob is the version 14 blob byte for byte, apart from the version, the instrument count, later params, the empty v17 sections and the pattern lengths", () => {
  // The hashes are those of the M15 (version 14) encoder for the same file, with the version field set to 14.
  // From version 16 every channel also stores eqQ (index 25, legacy 0.707), and from version 17
  // widthTopHz (index 26, legacy 20000), in slots that were 0. From version 19 every stab stores M20's
  // unison 2 and filterSweepTime 0.3. Version 17 also adds the insert
  // records after the channels and the song chords after the instruments: empty, they are zero.
  const s = parseSong(v14SongJson());
  assert.equal(s.channels.length, 16);
  const at = blobLayout(16, s.order.length, 16, s.patterns.length);
  assert.equal(at.inserts, BLOB.instrumentsOffset, "the inserts start where the version 7 to 14 instruments did");
  assert.equal(at.songChords, BLOB.ordersOffset + 16 * LIMITS.insertSlots * BLOB.insertRecordSize);
  const sha = (merge: boolean) => {
    const full = new Uint8Array(encodeSong(s, { mergeGhosts: merge }));
    assert.equal(full[4] | (full[5] << 8), BLOB_VERSION);
    const inserts = full.subarray(at.inserts, at.instruments), chords = full.subarray(at.songChords, at.orders);
    assert.ok(inserts.every((x) => x === 0) && chords.every((x) => x === 0), "empty v17 sections are zero");
    const lengths = full.subarray(at.lengths, at.cells);
    assert.ok(lengths.every((x, i) => x === (i < s.patterns.length ? 64 : 0)), "every pattern is whole");
    const b = new Uint8Array(full.length - inserts.length - chords.length - lengths.length);
    b.set(full.subarray(0, at.inserts), 0);
    b.set(full.subarray(at.instruments, at.songChords), at.inserts);
    const orders = at.inserts + at.songChords - at.instruments;
    b.set(full.subarray(at.orders, at.lengths), orders);
    b.set(full.subarray(at.cells), orders + at.lengths - at.orders);
    b[4] = 14;
    b[5] = 0;
    assert.equal(b[15], 16, "version 18 writes the instrument count");
    b[15] = 0;
    const view = new DataView(b.buffer);
    view.setUint32(8, b.length, true);
    for (let ch = 0; ch < 16; ch++) {
      for (const [index, legacy] of [[CH.eqQ, 0.707], [CH.widthTopHz, 20000]] as const) {
        const off = BLOB.channelParamsOffset + ch * BLOB.channelRecordSize + index * 4;
        assert.equal(view.getFloat32(off, true), Math.fround(legacy));
        view.setFloat32(off, 0, true);
      }
    }
    clearStabV19(view, BLOB.instrumentsOffset, 16);
    return createHash("sha256").update(b).digest("hex");
  };
  assert.equal(sha(false), "f5c577cb13199cf1728e8a57cca6c28d4245e6418801ac1de9586256b5fb2526");
  assert.equal(sha(true), "72d887f24771fd08385c93c05cef91c0b26f4096efca8cc5e0bf5be910a28b1c");
});

test("channel ids: the first 16 channels keep 256 to 767, the rest use 2048 to 3583", () => {
  assert.equal(channelId(0, 0), 256);
  assert.equal(channelId(15, 31), 767);
  assert.equal(channelId(16, 0), 2048);
  assert.equal(channelId(31, 31), 2559);
  assert.equal(channelId(32, 0), 2560);
  assert.equal(channelId(63, 31), 3583);
  assert.throws(() => channelId(64, 0));
  assert.throws(() => channelId(0, 32));
  for (let ch = 0; ch < 64; ch++) for (const i of [0, 31]) assert.deepEqual(decodeChannelParamId(channelId(ch, i))?.ch, ch);
  for (const id of [255, 768, 1023, 1024, 2047, 3584, 4095, 4096]) assert.equal(decodeChannelParamId(id), undefined, `${id} is not a channel id`);
  // Instrument ids and macro binding ids are not channel params.
  assert.equal(paramForId(1024 + CH.cutoff), null);
  assert.equal(paramForId(2047), null);
  assert.equal(macroSlotOf(4096 + 3), 3);
  // A channel id is valid only on a song that has the channel.
  const high = channelId(16, CH.cutoff);
  assert.equal(paramForId(high)?.ch, 16);
  assert.equal(paramForId(high, 16), null);
  assert.equal(paramForId(high, 17)?.spec.key, "cutoff");
  assert.ok(!automatableIds(16).includes(high));
  assert.ok(automatableIds(17).includes(high));
  assert.ok(automatableIds(64).includes(channelId(63, CH.cutoff)));
});

test("lanes and macro targets on channels the song lacks are dropped", () => {
  const s = emptySong(16);
  const high = channelId(16, CH.cutoff);
  s.patterns[0].lanes = [newLane(high), newLane(channelId(15, CH.cutoff))];
  s.songLanes = [{ target: high, interp: 1, points: [{ pos: 0, value: 0.5 }] }];
  s.macros[0] = { name: "m", targets: [{ id: high, a: 100, b: 200 }] };
  // The encoder leaves the lanes out, so the engine never rejects the song for them.
  const b = readBlob(encodeSong(s));
  assert.deepEqual(b.laneTargets, [[channelId(15, CH.cutoff)]]);
  assert.deepEqual(b.songLanes, []);
  const back = parseSong(serialiseSong(s));
  assert.deepEqual(back.patterns[0].lanes.map((l) => l.target), [channelId(15, CH.cutoff)]);
  assert.deepEqual(back.songLanes, []);
  assert.equal(back.macros[0], null);
  // A version 14 file could not have had the extension bank, even on a 17th channel.
  const raw = JSON.parse(serialiseSong(s));
  raw.version = 14;
  assert.deepEqual(parseSong(JSON.stringify(raw)).patterns[0].lanes.map((l) => l.target), [channelId(15, CH.cutoff)]);
  // A duck source must be one of the song's channels.
  s.globals[G.duckSource] = 20;
  assert.equal(readBlob(encodeSong(s)).duck, DUCK_NONE);
  assert.equal(parseSong(serialiseSong(s)).globals[G.duckSource], DUCK_NONE);
});

test("a version 15 song needs 1 to 64 channels", () => {
  const raw = JSON.parse(serialiseSong(emptySong(4)));
  assert.equal(parseSong(JSON.stringify(raw)).channels.length, 4);
  raw.channels = [];
  assert.throws(() => parseSong(JSON.stringify(raw)), /1 to 64 channels/);
  raw.channels = Array.from({ length: 65 }, (_, i) => ({ name: `c${i}`, params: [] }));
  assert.throws(() => parseSong(JSON.stringify(raw)), /1 to 64 channels/);
  assert.throws(() => emptySong(0));
  assert.throws(() => emptySong(65));
  assert.equal(padChannels([], 5).length, 5);
});

/** A song of 20 channels with references on both sides of the bank boundary. */
function boundarySong(): Song {
  const n = 20;
  const s = emptySong(n);
  s.channels.forEach((c, ch) => { c.name = `c${ch}`; c.params[CH.pan] = ch / 100; });
  const p = s.patterns[0];
  for (let ch = 0; ch < n; ch++) p.cells[cellIndex(0, ch, n)].note = 30 + ch;
  p.ghosts[cellIndex(1, 16, n)] = { ...emptyCell(), note: 77 };
  const duck = newLane(globalId(G.duckSource));
  [15, 16, 17, DUCK_NONE, 3].forEach((sel, r) => { duck.points[r] = duckPointCode(sel) / BLOB.pointMax; });
  p.lanes = [14, 15, 16, 17].map((ch) => newLane(channelId(ch, CH.cutoff)));
  p.lanes.push(duck);
  s.songLanes = [15, 16, 19].map((ch) => ({ target: channelId(ch, CH.volume), interp: 1 as const, points: [{ pos: 0, value: ch / 100 }] }));
  s.songLanes.push({ target: globalId(G.duckSource), interp: 0, points: [{ pos: 0, value: duckPointCode(16) / BLOB.pointMax }, { pos: 1, value: duckPointCode(15) / BLOB.pointMax }] });
  s.macros[0] = { name: "a", targets: [{ id: channelId(15, CH.cutoff), a: 100, b: 200 }, { id: channelId(16, CH.cutoff), a: 300, b: 400 }, { id: globalId(G.duckSource), a: 16, b: 15 }] };
  s.macros[1] = { name: "b", targets: [{ id: channelId(15, CH.volume), a: 0, b: 1 }] };
  s.globals[G.duckSource] = 16;
  return s;
}

const selectors = (points: (number | null)[]) => points.filter((x): x is number => x !== null).map((x) => duckSelector(pointCode(x)));

test("removing channel 15 closes the gap across the bank boundary", () => {
  const s = boundarySong();
  removeChannel(s, 15);
  const n = 19;
  assert.equal(s.channels.length, n);
  assert.deepEqual(s.channels.slice(14, 17).map((c) => c.name), ["c14", "c16", "c17"]);
  const p = s.patterns[0];
  assert.equal(p.cells.length, 64 * n);
  assert.deepEqual(Array.from({ length: n }, (_, ch) => p.cells[cellIndex(0, ch, n)].note), [...Array.from({ length: 15 }, (_, ch) => 30 + ch), 46, 47, 48, 49]);
  assert.equal(p.ghosts[cellIndex(1, 15, n)]?.note, 77, "the ghost moved with its channel");
  // Channel 15's lanes go; channel 16 moves into the first bank, 17 into the second bank's start.
  assert.deepEqual(p.lanes.slice(0, 3).map((l) => l.target), [channelId(14, CH.cutoff), 256 + 15 * 32 + CH.cutoff, 2048 + CH.cutoff]);
  assert.deepEqual(selectors(p.lanes[3].points), [DUCK_NONE, 15, 16, DUCK_NONE, 3]);
  assert.deepEqual(s.songLanes.map((l) => l.target), [channelId(15, CH.volume), channelId(18, CH.volume), globalId(G.duckSource)]);
  assert.deepEqual(s.songLanes[2].points.map((pt) => duckSelector(pointCode(pt.value))), [15, DUCK_NONE]);
  assert.deepEqual(s.macros[0]?.targets, [{ id: channelId(15, CH.cutoff), a: 300, b: 400 }, { id: globalId(G.duckSource), a: 15, b: DUCK_NONE }]);
  assert.equal(s.macros[1], null, "a macro whose only target was on channel 15 goes");
  assert.equal(s.globals[G.duckSource], 15);
  // The result is a valid song, unchanged by a save and load, and the engine can take it.
  assert.deepEqual(parseSong(serialiseSong(s)), s);
  const b = readBlob(encodeSong(s));
  assert.equal(b.n, n);
  assert.equal(b.end, b.total);
});

test("removing the duck source makes it none, and lower channels keep their numbers", () => {
  const s = boundarySong();
  removeChannel(s, 16);
  assert.equal(s.globals[G.duckSource], DUCK_NONE);
  assert.deepEqual(selectors(s.patterns[0].lanes.at(-1)!.points), [15, DUCK_NONE, 16, DUCK_NONE, 3]);
  assert.deepEqual(s.macros[0]?.targets.map((t) => t.id), [channelId(15, CH.cutoff), globalId(G.duckSource)]);
  assert.deepEqual(s.macros[0]?.targets[1], { id: globalId(G.duckSource), a: DUCK_NONE, b: 15 });
  // Channel 3 is below the removed one: its duck point is untouched.
  removeChannel(s, 0);
  assert.equal(selectors(s.patterns[0].lanes.at(-1)!.points).at(-1), 2);
});

test("adding a channel appends an empty strip and keeps every id", () => {
  const s = songOf(16);
  const before = serialiseSong(s);
  assert.equal(addChannel(s), 16);
  assert.equal(s.channels.length, 17);
  assert.equal(s.channels[16].name, "ch17");
  for (const p of s.patterns) {
    assert.equal(p.cells.length, 64 * 17);
    for (let row = 0; row < 64; row++) assert.deepEqual(p.cells[cellIndex(row, 16, 17)], emptyCell());
  }
  const old = parseSong(before);
  for (let row = 0; row < 64; row++) for (let ch = 0; ch < 16; ch++) assert.deepEqual(cellAt(s.patterns[1], row, ch), cellAt(old.patterns[1], row, ch));
  assert.deepEqual(s.patterns[1].lanes, old.patterns[1].lanes);
  assert.deepEqual(s.songLanes, old.songLanes);
  assert.deepEqual(s.macros, old.macros);
  // The new channel uses the second bank, and removing a lower channel moves it into the first.
  s.patterns[0].lanes = [newLane(channelId(16, CH.cutoff))];
  assert.equal(s.patterns[0].lanes[0].target, 2048 + CH.cutoff);
  removeChannel(s, 3);
  assert.equal(s.patterns[0].lanes[0].target, 256 + 15 * 32 + CH.cutoff);
  assert.equal(readBlob(encodeSong(s)).n, 16);
  // A song stops at 64 channels, and keeps at least one.
  const full = emptySong(64);
  assert.throws(() => addChannel(full));
  const one = emptySong(1);
  assert.throws(() => removeChannel(one, 0));
});

test("bindings follow their channels when one is removed", () => {
  assert.equal(idAfterRemove(channelId(15, CH.cutoff), 15), null);
  assert.equal(idAfterRemove(channelId(16, CH.cutoff), 15), channelId(15, CH.cutoff));
  assert.equal(idAfterRemove(channelId(40, CH.volume), 3), channelId(39, CH.volume));
  assert.equal(idAfterRemove(channelId(2, CH.volume), 3), channelId(2, CH.volume));
  assert.equal(idAfterRemove(globalId(G.delayFeedback), 0), globalId(G.delayFeedback));
  assert.equal(idAfterRemove(4096 + 2, 0), 4096 + 2, "macro binding ids stay fixed");
});

test("duckSource migration: every point code selects the same channel after it moves to 0..64", () => {
  // The old engines evaluated lane points in f32: n = q / 65534, value = max × n, floor(value + 0.5).
  for (const oldNone of [8, 16]) {
    let changed = 0;
    for (let q = 0; q <= BLOB.pointMax; q++) {
      const n = q / BLOB.pointMax;
      assert.equal(pointCode(n), q);
      const old = duckSelector(q, oldNone);
      const want = old === oldNone ? DUCK_NONE : old;
      const moved = migrateDuckPoint(n, oldNone) as number;
      const got = duckSelector(pointCode(moved));
      if (got !== want) assert.fail(`range ${oldNone}: code ${q} selected ${old}, now ${got}`);
      if (pointCode(moved) !== q) changed++;
    }
    assert.ok(changed > 0);
  }
  // Half-step boundaries are decided by the old f32 arithmetic, not by ideal rounding.
  for (const oldNone of [8, 16]) {
    for (let k = 0; k < oldNone; k++) {
      const edge = ((k + 0.5) * BLOB.pointMax) / oldNone;
      for (const q of [Math.floor(edge), Math.ceil(edge)]) {
        const old = duckSelector(q, oldNone);
        assert.ok(old === k || old === k + 1);
        assert.equal(duckSelector(pointCode(migrateDuckPoint(q / BLOB.pointMax, oldNone) as number)), old === oldNone ? DUCK_NONE : old);
      }
    }
  }
});

test("version 7 to 14 songs: duckSource none (16) becomes 64 in values, pattern and song lane points and macro ends", () => {
  const raw = JSON.parse(v14SongJson());
  raw.globals[G.duckSource] = 16;
  const duckId = globalId(G.duckSource);
  raw.patterns[0].lanes.push({ target: duckId, interp: 0, points: [1, 3 / 16, 0.95, ...Array(61).fill(null)] });
  raw.songLanes.push({ target: duckId, interp: 0, points: [{ pos: 0, value: 1 }, { pos: 1, value: 5 / 16 }] });
  raw.macros[1] = { name: "d", targets: [{ id: duckId, a: 16, b: 4 }] };
  const s = parseSong(JSON.stringify(raw));
  assert.equal(s.globals[G.duckSource], DUCK_NONE);
  const lane = s.patterns[0].lanes.find((l) => l.target === duckId)!;
  assert.deepEqual(selectors(lane.points), [DUCK_NONE, 3, 15]);
  assert.deepEqual(s.songLanes.find((l) => l.target === duckId)!.points.map((p) => duckSelector(pointCode(p.value))), [DUCK_NONE, 5]);
  assert.deepEqual(s.macros[1]?.targets[0], { id: duckId, a: DUCK_NONE, b: 4 });
  // Other lanes keep their points exactly.
  assert.deepEqual(s.patterns[0].lanes[0].points, JSON.parse(v14SongJson()).patterns[0].lanes[0].points.map((x: number | null) => (x === null ? null : Math.max(0, Math.min(1, x)))));
  // A value past the old range was none in its version, and stays none.
  raw.globals[G.duckSource] = 40;
  assert.equal(parseSong(JSON.stringify(raw)).globals[G.duckSource], DUCK_NONE);
  // Version 15 values are taken as they are.
  const now = JSON.parse(serialiseSong(s));
  now.globals[G.duckSource] = 16;
  now.channels = Array.from({ length: 20 }, (_, i) => ({ name: `c${i}`, params: [] }));
  now.patterns.forEach((p: { cells: unknown[]; ghosts?: unknown[] }) => { p.cells = []; p.ghosts = undefined; });
  assert.equal(parseSong(JSON.stringify(now)).globals[G.duckSource], 16, "channel 17 in a version 15 song");
});

test("the status has two trigger words: bits 31, 32 and 63 are channels 31, 32 and 63", () => {
  const w = new Uint32Array(STATUS.words);
  const f = new Float32Array(w.buffer);
  w[STATUS.trigBitsLo] = 2 ** 31;
  w[STATUS.trigBitsHi] = (1 | 2 ** 31) >>> 0;
  w[STATUS.channelCount] = 64;
  f[STATUS.channelPeak0 + 63] = 0.5;
  const st = decodeStatus(w);
  assert.equal(STATUS.words, 98);
  assert.equal(st.channelCount, 64);
  assert.equal(st.channelPeaks.length, 64);
  assert.equal(st.channelPeaks[63], 0.5);
  const on = Array.from({ length: 64 }, (_, ch) => ch).filter((ch) => triggered(st, ch));
  assert.deepEqual(on, [31, 32, 63]);
  assert.equal(triggered(st, 64), false);
  assert.equal(triggered(st, -1), false);
});

test("a change of channel count goes to the engine as a replace load", () => {
  const c = (channels: number) => ({ channels, instruments: 16 });
  assert.equal(loadModeFor(LOAD_MODE.edit, c(16), c(16)), LOAD_MODE.edit);
  assert.equal(loadModeFor(LOAD_MODE.replace, c(16), c(16)), LOAD_MODE.replace);
  assert.equal(loadModeFor(LOAD_MODE.edit, c(17), c(16)), LOAD_MODE.replace);
  assert.equal(loadModeFor(LOAD_MODE.edit, c(16), null), LOAD_MODE.replace, "an unknown engine count replaces");
});

test("every channel param has an id in both banks, and the generated specs agree", () => {
  for (const p of CHANNEL_PARAMS) {
    for (const ch of [0, 15, 16, 63]) assert.equal(paramForId(channelId(ch, p.index))?.spec.key, p.key);
  }
  const duck = GLOBAL_PARAMS.find((p) => p.index === G.duckSource)!;
  assert.deepEqual([duck.min, duck.max, duck.curve], [0, 64, "enum"]);
});
