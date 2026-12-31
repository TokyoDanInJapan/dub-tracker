// Channel effects and song chords on the web side: ids, resolution against the
// song, the version 17 blob sections, JSON, migration, structural edits and the EQ response.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOB, CH, G, INSERT_TYPE, LIMITS, decodeInsertParamId } from "../contract.gen.ts";
import { blobLayout, blobLength, encodeSong } from "./encode.ts";
import { removeChannel } from "./channels.ts";
import { FACTORY_EFFECT_PRESETS, insertFromPreset } from "./effectPresets.ts";
import { eqGainDb } from "./eqResponse.ts";
import { addInsert, countRemoved, dropSlots, newInsert, pasteChain, removeInsert, retypeInsert, sanitiseInserts, swapInserts } from "./inserts.ts";
import { automatableIds, channelId, globalId, insertId, insertTypeSpec, paramForId } from "./params.ts";
import { emptySong, newChannel, newLane, parseSong, sanitiseCell, sanitiseSong, serialiseSong, emptyCell, type Song } from "./song.ts";
import {
  FLAG_SONG_CHORD, cellChordIntervals, previewChordArg, replaceSongChordUses, sanitiseSongChords, songChordUses, voiceIntervals,
} from "./songChords.ts";
import { makeChord } from "./music.ts";

const EQ = INSERT_TYPE.eq;
const ix = (key: string) => ({ on: 0, mix: 1, shape: 2, hz: 3, db: 4, q: 5, slope: 6, shelfSlope: 7 } as Record<string, number>)[key];

function songWithEq(): Song {
  const s = emptySong(4);
  s.channels[1].inserts[0] = newInsert(EQ, { shape: 0, hz: 933, db: -9, q: 5 });
  s.channels[1].inserts[2] = newInsert(EQ, { shape: 3, hz: 80, slope: 1 });
  return s;
}

test("insert ids: 8192 + 64 × channel + 16 × slot + index, with index 15 invalid", () => {
  assert.equal(insertId(0, 0, 0), 8192);
  assert.equal(insertId(0, 3, 14), 8254);
  assert.equal(insertId(63, 3, 14), 12286);
  assert.throws(() => insertId(0, 0, 15));
  assert.throws(() => insertId(0, 4, 0));
  assert.throws(() => insertId(64, 0, 0));
  assert.deepEqual(decodeInsertParamId(insertId(17, 2, 5)), { ch: 17, slot: 2, index: 5 });
  assert.equal(decodeInsertParamId(8192 + 15), undefined);
  assert.equal(decodeInsertParamId(12287), undefined);
  assert.equal(decodeInsertParamId(8191), undefined);
});

test("an insert id resolves only against a song, on a used slot whose type defines the index", () => {
  const s = songWithEq();
  assert.equal(paramForId(insertId(1, 0, ix("hz")), s)?.spec.key, "hz");
  assert.equal(paramForId(insertId(1, 0, ix("hz")), s)?.scope, "insert");
  assert.equal(paramForId(insertId(1, 0, ix("hz")), 4), null, "a channel count cannot resolve it");
  assert.equal(paramForId(insertId(1, 1, ix("hz")), s), null, "an empty slot");
  assert.equal(paramForId(insertId(1, 0, 9), s), null, "an index eq does not define");
  assert.equal(paramForId(insertId(4, 0, 0), s), null, "a channel the song lacks");
  const ids = automatableIds(s);
  assert.ok(ids.includes(insertId(1, 0, ix("on"))) && ids.includes(insertId(1, 2, ix("shelfSlope"))));
  assert.ok(!ids.some((id) => decodeInsertParamId(id)?.slot === 1));
  assert.equal(paramForId(insertId(1, 0, ix("on")), s)?.spec.automation, "step");
  assert.equal(paramForId(insertId(1, 0, ix("shape")), s)?.spec.automation, "step");
  assert.equal(paramForId(insertId(1, 0, ix("mix")), s)?.spec.automation, "linear");
});

test("the version 17 blob holds the inserts after the channels and the song chords after the instruments", () => {
  const s = songWithEq();
  s.chords[3] = { name: "B shape", intervals: [0, 5, 8, 12, 17] };
  s.chords[15] = { name: "low", intervals: [-24, 48] };
  const buf = encodeSong(s);
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  const at = blobLayout(4, s.order.length, 16, s.patterns.length);
  assert.equal(at.inserts, BLOB.channelParamsOffset + 4 * BLOB.channelRecordSize);
  assert.equal(at.instruments, at.inserts + 4 * LIMITS.insertSlots * BLOB.insertRecordSize);
  assert.equal(at.songChords, at.instruments + LIMITS.defaultInstrumentSlots * BLOB.instrumentRecordSize);
  assert.equal(at.orders, at.songChords + LIMITS.songChords * BLOB.songChordRecordSize);
  assert.equal(buf.byteLength, blobLength(s.patterns, s.order.length, s.songLanes, s));
  const rec = (ch: number, slot: number) => at.inserts + (ch * LIMITS.insertSlots + slot) * BLOB.insertRecordSize;
  assert.equal(v.getUint32(rec(1, 0), true), EQ);
  assert.equal(v.getFloat32(rec(1, 0) + 4 + ix("hz") * 4, true), Math.fround(933));
  assert.equal(v.getFloat32(rec(1, 0) + 4 + ix("on") * 4, true), 1);
  assert.equal(v.getFloat32(rec(1, 0) + 4 + 8 * 4, true), 0, "a param eq does not define is +0");
  assert.equal(v.getUint32(rec(1, 2), true), EQ);
  for (const [ch, slot] of [[0, 0], [1, 1], [1, 3], [3, 3]]) assert.ok(u8.subarray(rec(ch, slot), rec(ch, slot) + 64).every((x) => x === 0), `empty ${ch}.${slot}`);
  const chord = (i: number) => u8.subarray(at.songChords + i * 8, at.songChords + i * 8 + 8);
  assert.deepEqual([...chord(3)], [5, 0, 5, 8, 12, 17, 0, 0]);
  assert.deepEqual([...new Int8Array(chord(15).buffer, chord(15).byteOffset, 8)], [2, -24, 48, 0, 0, 0, 0, 0]);
  assert.ok(chord(0).every((x) => x === 0));
});

test("inserts and song chords round-trip through JSON", () => {
  const s = songWithEq();
  s.chords[0] = { name: "sus", intervals: [0, 5, 7] };
  s.patterns[0].lanes = [newLane(insertId(1, 0, ix("hz")), s)];
  s.patterns[0].lanes[0].points[3] = 0.25;
  const back = parseSong(serialiseSong(s));
  assert.deepEqual(back, s);
  assert.equal(back.patterns[0].lanes.length, 1);
});

test("sanitising drops lanes and macro targets on slots that do not define them", () => {
  const s = songWithEq();
  s.patterns[0].lanes = [newLane(insertId(1, 0, ix("hz")), s), newLane(insertId(1, 1, ix("hz")), s), newLane(insertId(1, 0, 9), s)];
  s.macros[0] = { name: "m", targets: [{ id: insertId(1, 1, ix("db")), a: 0, b: 1 }, { id: insertId(1, 0, ix("db")), a: -3, b: 3 }] };
  sanitiseSong(s);
  assert.deepEqual(s.patterns[0].lanes.map((l) => l.target), [insertId(1, 0, ix("hz"))]);
  assert.deepEqual(s.macros[0]!.targets.map((t) => t.id), [insertId(1, 0, ix("db"))]);
  // Out-of-range params and unknown types are cleaned.
  assert.deepEqual(sanitiseInserts([{ type: 99, params: [] }, { type: EQ, params: [5, 2, 9.4, 1e6, -100] }]).map((x) => x && x.params.slice(0, 5)), [null, [1, 1, 5, 20000, -24], null, null]);
});

test("an older song opens with no effects and no song chords, and its LFO shape lanes are re-encoded", () => {
  const s = emptySong(2);
  const raw = JSON.parse(serialiseSong(s));
  raw.version = 16;
  raw.channels[0].inserts = [{ type: EQ, params: [] }];
  raw.chords = [{ name: "x", intervals: [0, 1] }];
  const shape = channelId(0, CH.lfoShape);
  raw.patterns[0].lanes = [{ target: shape, interp: 0, points: [0, 0.5, 1, ...new Array(61).fill(null)] }];
  raw.songLanes = [{ target: shape, interp: 0, points: [{ pos: 0, value: 1 }] }];
  raw.patterns[0].cells[0] = [60, 1, 255, 3, 255, 0, 0, FLAG_SONG_CHORD | 1, 0, 0, 0, 0];
  const back = parseSong(JSON.stringify(raw));
  assert.equal(back.channels[0].inserts.every((x) => x === null), true);
  assert.equal(back.chords.every((x) => x === null), true);
  assert.deepEqual(back.patterns[0].lanes[0].points.slice(0, 3), [0, 1 / 5, 2 / 5], "sine, triangle and smoothRandom keep their values");
  assert.equal(back.songLanes[0].points[0].value, 2 / 5);
  assert.equal(back.patterns[0].cells[0].flags, 1, "flag bit 1 was never a song chord before version 17");
  assert.equal(back.channels[0].params[CH.widthTopHz], 20000);
});

test("structural edits move or remove the lanes and macro targets on their slots", () => {
  const s = songWithEq();
  const hz0 = insertId(1, 0, ix("hz")), hz2 = insertId(1, 2, ix("hz"));
  s.patterns[0].lanes = [newLane(hz0, s), newLane(hz2, s), newLane(channelId(1, CH.cutoff), s)];
  s.songLanes = [{ target: hz2, interp: 1, points: [] }];
  s.macros[0] = { name: "m", targets: [{ id: hz0, a: 100, b: 200 }] };
  assert.equal(countRemoved(s, dropSlots(1, [0])), 2);
  const swap = swapInserts(s, 1, 0, 2);
  assert.equal(swap(hz0), hz2);
  assert.deepEqual(s.patterns[0].lanes.map((l) => l.target), [hz2, hz0, channelId(1, CH.cutoff)]);
  assert.equal(s.songLanes[0].target, hz0);
  assert.equal(s.macros[0]!.targets[0].id, hz2);
  assert.equal(s.channels[1].inserts[2]!.params[ix("hz")], 933, "the bell moved to slot 2");
  retypeInsert(s, 1, 2, EQ);
  assert.equal(s.macros[0], null, "a retyped slot loses its targets, and an empty macro its slot");
  assert.deepEqual(s.patterns[0].lanes.map((l) => l.target), [hz0, channelId(1, CH.cutoff)]);
  removeInsert(s, 1, 0);
  assert.equal(s.songLanes.length, 0);
  assert.equal(addInsert(s, 1, EQ), 0, "the first empty slot");
  for (let i = 0; i < 3; i++) addInsert(s, 1, EQ);
  assert.equal(addInsert(s, 1, EQ), null, "four slots at most");
  s.patterns[0].lanes.push(newLane(insertId(1, 3, ix("db")), s));
  pasteChain(s, 1, [null, null, null, null]);
  assert.deepEqual(s.patterns[0].lanes.map((l) => l.target), [channelId(1, CH.cutoff)]);
});

test("removing a channel removes its insert targets and moves higher channels' down", () => {
  const s = emptySong(20);
  s.channels[3].inserts[1] = newInsert(EQ);
  s.channels[17].inserts[1] = newInsert(EQ);
  s.patterns[0].lanes = [newLane(insertId(3, 1, ix("hz")), s), newLane(insertId(17, 1, ix("hz")), s), newLane(globalId(G.delayFeedback), s)];
  removeChannel(s, 3);
  assert.deepEqual(s.patterns[0].lanes.map((l) => l.target), [insertId(16, 1, ix("hz")), globalId(G.delayFeedback)]);
  assert.equal(s.channels[16].inserts[1]?.type, EQ);
});

test("the EQ curve follows the engine's filters", () => {
  const params = newChannel("x").params;
  const flat = [null, null, null, null];
  const with1 = (over: Record<string, number>) => [newInsert(EQ, over), null, null, null];
  const close = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
  close(eqGainDb(1000, params, flat), 0, 1e-9, "flat");
  close(eqGainDb(933, params, with1({ shape: 0, hz: 933, db: -9, q: 5 })), -9, 1e-6, "bell centre");
  const bi = { ...Object.fromEntries([[CH.eqHz, 933], [CH.eqDb, -9], [CH.eqQ, 5]]) };
  const builtin = params.slice(); for (const [k, v] of Object.entries(bi)) builtin[Number(k)] = v;
  for (const f of [100, 635, 933, 1270, 8000]) close(eqGainDb(f, builtin, flat), eqGainDb(f, params, with1({ shape: 0, hz: 933, db: -9, q: 5 })), 1e-9, `bell = built-in at ${f}`);
  close(eqGainDb(1000, params, with1({ shape: 1, hz: 1000, db: 12 })), 6, 0.2, "low shelf at hz");
  close(eqGainDb(1000, params, with1({ shape: 2, hz: 1000, db: -12 })), -6, 0.2, "high shelf at hz");
  close(eqGainDb(20, params, with1({ shape: 1, hz: 1000, db: 12 })), 12, 0.1, "low shelf far below");
  close(eqGainDb(1000, params, with1({ shape: 3, hz: 1000, q: 0.707 })), -3.01, 0.05, "high-pass 12");
  close(eqGainDb(1000, params, with1({ shape: 4, hz: 1000, q: 0.707, slope: 1 })), -6.02, 0.05, "low-pass 24");
  for (const f of [500, 2000]) close(eqGainDb(f, params, with1({ shape: 3, hz: 1000, slope: 1 })), 2 * eqGainDb(f, params, with1({ shape: 3, hz: 1000 })), 1e-9, `24 is twice 12 at ${f}`);
  assert.ok(eqGainDb(1000, params, with1({ shape: 5, hz: 1000, q: 2 })) < -30, "notch");
  close(eqGainDb(1000, params, [{ ...newInsert(EQ, { shape: 0, hz: 1000, db: 12 }), params: newInsert(EQ, { shape: 0, hz: 1000, db: 12, on: 0 }).params }, null, null, null]), 0, 1e-9, "off");
});

test("song chords voice like built-in ones, and a cell selects one with flag bit 1", () => {
  assert.deepEqual(voiceIntervals([0, 5, 8, 12, 17], makeChord(0)), [0, 5, 8, 12, 17]);
  assert.deepEqual(voiceIntervals([0, 5, 8, 12, 17], makeChord(0, 0, false, true)), [0, 5, 5, 8, 12], "drop keeps both E4s");
  assert.deepEqual(voiceIntervals([0, 3, 7], makeChord(0, 1)), [3, 7, 12]);
  const chords = sanitiseSongChords([{ name: "B", intervals: [17, 0, 5, 12, 8, 8] }, { name: "", intervals: [99, -99] }, { intervals: [] }]);
  assert.deepEqual(chords[0], { name: "B", intervals: [0, 5, 8, 12, 17] });
  assert.deepEqual(chords[1], { name: "chord 2", intervals: [-24, 48] });
  assert.equal(chords[2], null);
  assert.equal(chords.length, LIMITS.songChords);
  assert.deepEqual(cellChordIntervals(chords, makeChord(0, 0, false, true), FLAG_SONG_CHORD), [0, 5, 5, 8, 12]);
  assert.deepEqual(cellChordIntervals(chords, makeChord(5), FLAG_SONG_CHORD), [0], "an empty song chord plays the note alone");
  assert.deepEqual(cellChordIntervals(chords, makeChord(1), 0), [0, 3, 7], "built-in min");
  assert.equal(sanitiseCell({ ...emptyCell(), note: 60, chord: 0, flags: FLAG_SONG_CHORD | 1 | 8 }).flags, FLAG_SONG_CHORD | 1);
  assert.equal(previewChordArg(makeChord(3, 1), FLAG_SONG_CHORD), 0x100 | makeChord(3, 1));
  assert.equal(previewChordArg(makeChord(3, 1), 1), makeChord(3, 1));
});

test("a song chord's uses can be counted and pointed elsewhere, keeping their voicing", () => {
  const s = emptySong(2);
  s.chords[2] = { name: "a", intervals: [0, 7] };
  s.patterns[0].cells[0] = { ...emptyCell(), note: 60, chord: makeChord(2, 1, false, true), flags: FLAG_SONG_CHORD | 1 };
  s.patterns[0].ghosts[1] = { ...emptyCell(), note: 62, chord: makeChord(2), flags: FLAG_SONG_CHORD };
  s.patterns[0].cells[2] = { ...emptyCell(), note: 64, chord: makeChord(2) };
  assert.equal(songChordUses(s, 2), 2);
  replaceSongChordUses(s, 2, { songChord: false, type: 1 });
  assert.equal(s.patterns[0].cells[0].chord, makeChord(1, 1, false, true));
  assert.equal(s.patterns[0].cells[0].flags, 1, "the lock stays");
  assert.equal(s.patterns[0].cells[2].chord, makeChord(2), "a built-in chord 2 is not a use");
  assert.equal(songChordUses(s, 2), 0);
});

test("a compressor's source follows its channel when another one goes, and is its own channel when that one goes", () => {
  const s = emptySong(5), source = insertTypeSpec(INSERT_TYPE.compressor)!.params.find((p) => p.key === "source")!, at = (ch: number) => s.channels[ch].inserts[0]!.params[source.index];
  for (const ch of [0, 1, 2]) s.channels[ch].inserts[0] = newInsert(INSERT_TYPE.compressor, { source: [4, 3, 64][ch] });
  removeChannel(s, 3);
  assert.deepEqual([at(0), at(1), at(2)], [3, source.default, source.default]);
  s.channels[1].inserts[0]!.params[source.index] = 9;
  assert.equal(parseSong(serialiseSong(s)).channels[1].inserts[0]!.params[source.index], source.default, "a channel that the song lacks");
  const blob = new DataView(encodeSong(s)), rec = BLOB.channelParamsOffset + 4 * BLOB.channelRecordSize;
  assert.equal(blob.getUint32(rec, true), INSERT_TYPE.compressor);
  assert.equal(blob.getFloat32(rec + 4 + source.index * 4, true), 3);
});

test("every factory effect preset keeps its values: they are known params, in range", () => {
  assert.equal(new Set(FACTORY_EFFECT_PRESETS.map((p) => p.id)).size, FACTORY_EFFECT_PRESETS.length);
  for (const p of FACTORY_EFFECT_PRESETS) {
    const type = insertTypeSpec(p.type)!, ins = insertFromPreset(p);
    for (const [k, v] of Object.entries(p.values)) assert.equal(ins.params[type.params.find((x) => x.key === k)!.index], v, `${p.name}: ${k}`);
  }
});
