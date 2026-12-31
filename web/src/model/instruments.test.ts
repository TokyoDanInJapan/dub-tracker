// Songs of 1 to 64 instrument slots: the version 18 blob and JSON, the two
// instrument id banks, and adding, removing and moving slots.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  BLOB, BLOB_VERSION, CH, CHANNEL_PARAMS, G, INST_TYPE, LIMITS, LOAD_MODE, decodeChannelParamId, decodeInsertParamId, decodeInstrumentParamId,
  instrumentParamId,
} from "../contract.gen.ts";
import { loadModeFor, songCounts } from "../audio/status.ts";
import { testSong } from "./testSong.ts";
import { blobLayout, blobLength, encodeSong } from "./encode.ts";
import { addInstrument, instrumentIdAfter, moveInstrument, removeInstrument, slotMapAfterRemove, slotUses } from "./instruments.ts";
import { automatableIds, channelId, globalId, insertId, isAutomatable, paramForId, targetSince } from "./params.ts";
import { macroSlotOf } from "./macros.ts";
import { buildPreviewSong } from "./preview.ts";
import { generateChordWalk, generateEuclid } from "../gen/generators.ts";
import {
  cellIndex, cloneSong, emptyCell, emptySong, newInstrument, newLane, newPattern, parseSong, sanitiseSong, serialiseSong, type Song,
} from "./song.ts";
import { clearStabV19, encodeLegacy } from "../../../tools/legacy.ts";
import { v14SongJson } from "../../../tools/fixtures/v14Song.ts";

const sha = (b: Uint8Array | ArrayBuffer) => createHash("sha256").update(new Uint8Array(b)).digest("hex");
const GAIN = 0;

/** A song of n channels and m slots, where slot s is a stab named i<s> with gain s / 100. */
function songOf(m: number, n = 16): Song {
  const s = emptySong(n, m);
  s.instruments = s.instruments.map((_, i) => newInstrument(INST_TYPE.stab, `i${i + 1}`, { gain: (i + 1) / 100 }));
  return s;
}

/** The name of the instrument that every reference names: what must survive a renumbering. */
function named(s: Song) {
  const name = (slot: number) => (slot === 0 ? null : s.instruments[slot - 1]?.name);
  return {
    cells: s.patterns.map((p) => p.cells.map((c) => name(c.inst))),
    ghosts: s.patterns.map((p) => p.ghosts.map((g) => (g ? name(g.inst) : undefined))),
    channels: s.channels.map((c) => name(c.params[CH.defaultInstrument])),
  };
}

/** A song of 20 slots with every slot named by a cell, a ghost in a second pattern, and a channel default. */
function referringSong(): Song {
  const s = songOf(20, 20);
  s.patterns.push(newPattern("p01", 20));
  for (let k = 1; k <= 20; k++) {
    s.patterns[0].cells[cellIndex(k, 0, 20)] = { ...emptyCell(), note: 60, inst: k };
    s.patterns[1].ghosts[cellIndex(k, 1, 20)] = { ...emptyCell(), note: 61, inst: k };
    s.channels[k - 1].params[CH.defaultInstrument] = k;
  }
  s.patterns[0].cells[cellIndex(40, 3, 20)] = { ...emptyCell(), note: 62, inst: 0 };
  return s;
}

test("a new song has 16 instrument slots", () => {
  assert.equal(emptySong().instruments.length, 16);
  for (const bad of [0, 65, 1.5]) assert.throws(() => emptySong(16, bad));
});

test("the blob holds M in byte 15 and M records at 320 + 384N, then the chords and the orders", () => {
  for (const n of [1, 15, 16, 17, 64]) {
    for (const m of [1, 15, 16, 17, 63, 64]) {
      const what = `N=${n} M=${m}`;
      const s = songOf(m, n);
      s.chords[0] = { name: "c", intervals: [0, 3, 7] };
      s.order = [0, 0, 0];
      s.patterns[0].cells[cellIndex(2, n - 1, n)] = { ...emptyCell(), note: 70, inst: m };
      s.channels[n - 1].params[CH.defaultInstrument] = m;
      const buf = encodeSong(s), v = new DataView(buf), u8 = new Uint8Array(buf);
      const I = 320 + 384 * n, H = I + 256 * m, D = H + 128, L = Math.ceil((D + 6) / 4) * 4, C = L + 4;
      assert.deepEqual(blobLayout(n, 3, m, 1), { inserts: 320 + 128 * n, instruments: I, songChords: H, orders: D, lengths: L, cells: C, patternBytes: 768 * n }, what);
      assert.equal(v.getUint16(4, true), BLOB_VERSION);
      assert.equal(u8[12], n, what);
      assert.equal(u8[15], m, what);
      assert.ok(u8.subarray(32, 64).every((x) => x === 0), "reserved header bytes");
      for (let i = 0; i < m; i++) {
        assert.equal(v.getUint32(I + 256 * i, true), INST_TYPE.stab, what);
        assert.equal(v.getFloat32(I + 256 * i + 4 + GAIN * 4, true), Math.fround((i + 1) / 100), what);
      }
      assert.deepEqual([...u8.subarray(H, H + 8)], [3, 0, 3, 7, 0, 0, 0, 0], what);
      assert.ok(u8.subarray(H + 8, D).every((x) => x === 0), what);
      const cell = C + (2 * n + n - 1) * BLOB.cellSize;
      assert.deepEqual([u8[cell], u8[cell + 1]], [70, m], what);
      assert.equal(v.getFloat32(320 + 128 * (n - 1) + CH.defaultInstrument * 4, true), m, what);
      const total = C + 768 * n + 4 + 4;
      assert.equal(buf.byteLength, total, what);
      assert.equal(v.getUint32(8, true), total, what);
      assert.equal(blobLength(s.patterns, 3, [], n, m), total, what);
    }
  }
  assert.throws(() => blobLayout(16, 1, 0, 1));
  assert.throws(() => blobLayout(16, 1, 65, 1));
});

test("the largest blob is 3,859,844 bytes, and the smallest 1,872", () => {
  const largest = (n: number, m: number) => {
    const s = emptySong(n, m);
    s.patterns = Array.from({ length: LIMITS.maxPatterns }, (_, i) => newPattern(`p${i}`, n));
    s.order = Array.from({ length: LIMITS.maxOrders }, (_, i) => i % LIMITS.maxPatterns);
    const ids = automatableIds(n);
    for (const p of s.patterns) p.lanes = ids.slice(0, LIMITS.maxAutomationLanes).map((id) => newLane(id));
    const per = LIMITS.maxSongLanePointsTotal / LIMITS.maxSongLanes;
    s.songLanes = ids.slice(-LIMITS.maxSongLanes).map((target) => ({ target, interp: 0 as const, points: Array.from({ length: per }, (_, k) => ({ pos: k * 16, value: 0.5 })) }));
    return encodeSong(s).byteLength;
  };
  assert.equal(largest(64, 64), 3_859_844);
  assert.equal(LIMITS.uploadCapacity - largest(64, 64), 334_460);
  assert.equal(largest(16, 64), 1_482_116);
  assert.equal(largest(16, 16), 1_469_828);
  assert.equal(encodeSong(emptySong(1, 1)).byteLength, 1_872);
  // The review's offsets of the largest blob.
  const at = blobLayout(64, 128, 64, 64);
  assert.deepEqual([at.inserts, at.instruments, at.instruments + 16 * 256, at.songChords, at.orders, at.lengths, at.cells], [8512, 24896, 28992, 41280, 41408, 41664, 41728]);
});

test("with 16 slots the blob is the version 17 blob, apart from the version, byte 15, M20's stab params and the pattern lengths", () => {
  // The hashes are those of the M18 (version 17) encoder for the same songs.
  const V17: Record<string, string> = {
    "deep-station": "9c39335ebf2c7a92fd35f45d4bfa917336220057b237f57f87b07758d6f42609",
    "v14": "2e82d8f8b15e7f78837e941f60a9fd644a4bd8d7585f64fa6830f02ab22d3320",
  };
  const songs: [string, Song][] = [["deep-station", testSong()], ["v14", parseSong(v14SongJson())]];
  assert.deepEqual(songs.map(([k]) => k), Object.keys(V17));
  for (const [key, s] of songs) {
    const full = new Uint8Array(encodeSong(s)), at = blobLayout(s.channels.length, s.order.length, 16, s.patterns.length);
    const b = new Uint8Array([...full.subarray(0, at.lengths), ...full.subarray(at.cells)]);
    new DataView(b.buffer).setUint32(8, b.length, true);
    assert.deepEqual([b[4], b[15]], [BLOB_VERSION, 16]);
    b[4] = 17;
    b[15] = 0;
    clearStabV19(new DataView(b.buffer), blobLayout(s.channels.length, s.order.length, 16, s.patterns.length).instruments, 16);
    assert.equal(sha(b), V17[key], key);
  }
});

test("JSON of 1 to 64 slots round-trips, and older files have exactly 16", () => {
  for (const m of [1, 15, 16, 17, 63, 64]) {
    const s = songOf(m);
    s.patterns[0].cells[0] = { ...emptyCell(), note: 60, inst: m };
    s.channels[3].params[CH.defaultInstrument] = m;
    assert.deepEqual(parseSong(serialiseSong(s)), s, `M=${m}`);
  }
  for (const m of [0, 65]) {
    const raw = JSON.parse(serialiseSong(emptySong()));
    raw.instruments = Array.from({ length: m }, () => null);
    assert.throws(() => parseSong(JSON.stringify(raw)), /instruments/);
    delete raw.instruments;
    assert.throws(() => parseSong(JSON.stringify(raw)), /instruments/);
  }
  // Whatever list an older file holds, it opens with 16 slots, and no reference above 16.
  for (let version = 1; version <= 17; version++) {
    for (const m of [3, 16, 40]) {
      const raw = JSON.parse(serialiseSong(songOf(m)));
      raw.version = version;
      raw.channels[0].params[CH.defaultInstrument] = 40;
      raw.patterns[0].cells[0] = [60, 17, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0];
      raw.patterns[0].cells[1] = [60, 16, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0];
      const s = parseSong(JSON.stringify(raw));
      assert.equal(s.instruments.length, 16, `v${version} M=${m}`);
      assert.deepEqual(s.instruments.map((i) => i?.name), Array.from({ length: 16 }, (_, i) => (i < m ? `i${i + 1}` : undefined)));
      assert.equal(s.channels[0].params[CH.defaultInstrument], 16, "clamped to 16, as before");
      assert.deepEqual(s.patterns[0].cells.slice(0, 2).map((c) => c.inst), [0, 16]);
    }
  }
});

test("cells take instruments 0 to M and channels defaults 1 to M", () => {
  for (const m of [1, 16, 40, 64]) {
    const s = songOf(m);
    [0, 1, m, m + 1, 65, -1].forEach((inst, i) => {
      s.patterns[0].cells[i] = { ...emptyCell(), note: i === 1 ? BLOB.noteOff : 60, inst };
      s.patterns[0].ghosts[i] = { ...emptyCell(), note: 60, inst };
      s.channels[i].params[CH.defaultInstrument] = inst;
    });
    // The encoder never writes a reference that the engine would reject.
    const raw = encodeSong(s, { mergeGhosts: true });
    const at = blobLayout(16, 1, m, 1), v = new DataView(raw);
    for (let i = 0; i < 6; i++) {
      assert.ok(v.getUint8(at.cells + i * 12 + 1) <= m, `M=${m} cell ${i}`);
      const d = v.getFloat32(320 + 128 * i + CH.defaultInstrument * 4, true);
      assert.ok(d >= 1 && d <= m, `M=${m} default ${i}`);
    }
    const out = sanitiseSong(cloneSong(s));
    assert.deepEqual(out.patterns[0].cells.slice(0, 6).map((c) => c.inst), [0, 1, m, 0, 0, 0], `M=${m}`);
    assert.deepEqual(out.patterns[0].ghosts.slice(0, 6).map((c) => c!.inst), [0, 1, m, 0, 0, 0], `M=${m}`);
    assert.deepEqual(out.channels.slice(0, 6).map((c) => c.params[CH.defaultInstrument]), [1, 1, m, m, m, 1], `M=${m}`);
  }
});

test("legacy blobs keep 16 instruments and hold 0 in byte 15", () => {
  const s = songOf(16);
  const src = encodeSong(s);
  for (let version = 1; version <= 6; version++) {
    const b = new Uint8Array(encodeLegacy(src, version));
    assert.deepEqual([b[4], b[12], b[15]], [version, 8, 0]);
    const lg = BLOB.legacyLayout;
    assert.equal(lg.ordersOffset - lg.instrumentsOffset, 16 * 256);
    const I = blobLayout(16, 1, 16, 1).instruments;
    assert.deepEqual(b.subarray(lg.instrumentsOffset, lg.ordersOffset), new Uint8Array(src).subarray(I, I + 4096));
  }
  for (const m of [15, 17, 64]) assert.throws(() => encodeLegacy(encodeSong(songOf(m)), 6), /16 instruments/);
});

test("instrument ids: slots 1 to 16 keep 1024 to 2047, slots 17 to 64 use 12288 to 15359", () => {
  const fixed: [number, number, number][] = [[1, 0, 1024], [16, 0, 1984], [16, 62, 2046], [17, 0, 12288], [17, 62, 12350], [64, 0, 15296], [64, 62, 15358]];
  for (const [slot, index, id] of fixed) {
    assert.equal(instrumentParamId(slot, index), id);
    assert.deepEqual(decodeInstrumentParamId(id), { slot, index, since: slot <= 16 ? 1 : 18 });
  }
  const seen = new Set<number>();
  for (let slot = 1; slot <= 64; slot++) {
    for (let index = 0; index <= 62; index++) {
      const id = instrumentParamId(slot, index)!;
      assert.deepEqual([decodeInstrumentParamId(id)!.slot, decodeInstrumentParamId(id)!.index], [slot, index]);
      assert.equal(decodeChannelParamId(id), undefined);
      assert.equal(decodeInsertParamId(id), undefined);
      assert.equal(macroSlotOf(id), null);
      seen.add(id);
    }
    assert.equal(instrumentParamId(slot, 63), undefined, "index 63 is reserved");
    assert.equal(decodeInstrumentParamId((slot <= 16 ? 1024 + 64 * (slot - 1) : 12288 + 64 * (slot - 17)) + 63), undefined);
  }
  assert.equal(seen.size, 64 * 63);
  for (const [slot, index] of [[0, 0], [65, 0], [1, -1], [1.5, 0], [1, 0.5], [NaN, 0]]) assert.equal(instrumentParamId(slot, index), undefined);
  for (const id of [1023, 2048, 4096, 8192, 12286, 12287, 15360, 65535, 1024.5, NaN]) assert.equal(decodeInstrumentParamId(id), undefined, String(id));
});

test("instrument ids of both banks stay out of live control, lanes and macros", () => {
  for (const slot of [1, 16, 17, 64]) {
    const id = instrumentParamId(slot, 0)!;
    const s = songOf(64);
    assert.equal(paramForId(id, s), null);
    assert.equal(isAutomatable(id, s), false);
    assert.equal(targetSince(id), undefined);
    assert.ok(!automatableIds(s).includes(id));
    s.patterns[0].lanes = [newLane(id)];
    s.songLanes = [{ target: id, interp: 0, points: [{ pos: 0, value: 0 }] }];
    s.macros[0] = { name: "m", targets: [{ id, a: 0, b: 1 }] };
    const buf = encodeSong(s), at = blobLayout(16, 1, 64, 1);
    assert.equal(buf.byteLength, at.cells + at.patternBytes + 4 + 4, "the encoder leaves the lanes out");
    const back = parseSong(serialiseSong(s));
    assert.deepEqual([back.patterns[0].lanes, back.songLanes, back.macros[0]], [[], [], null]);
  }
});

test("adding a slot appends an empty one and changes nothing else", () => {
  const s = referringSong();
  const before = cloneSong(s);
  const { forward, back } = addInstrument(s);
  assert.deepEqual(s, { ...before, instruments: [...before.instruments, null] });
  assert.deepEqual([forward(20), back(20), back(21)], [20, 20, null]);
  while (s.instruments.length < 64) addInstrument(s);
  assert.throws(() => addInstrument(s));
  assert.equal(s.instruments.length, 64);
});

test("removing slot k moves higher references down, and references to k to slot 1", () => {
  for (const k of [1, 2, 16, 17, 20]) {
    const s = referringSong();
    const before = named(s), names = s.instruments.map((i) => i!.name);
    assert.deepEqual(slotUses(s, k), { cells: 2, channels: [k - 1] });
    removeInstrument(s, k);
    assert.deepEqual(s.instruments.map((i) => i!.name), names.filter((_, i) => i !== k - 1), `k=${k}`);
    // Every reference names the instrument it did, or the one now in slot 1 if its own went.
    const expected = (x: string | null | undefined) => (x === `i${k}` ? s.instruments[0]!.name : x);
    const after = named(s);
    assert.deepEqual(after.cells, before.cells.map((p) => p.map(expected)), `k=${k} cells`);
    assert.deepEqual(after.ghosts, before.ghosts.map((p) => p.map(expected)), `k=${k} ghosts`);
    assert.deepEqual(after.channels, before.channels.map(expected), `k=${k} channel defaults`);
    assert.equal(s.patterns[0].cells[cellIndex(40, 3, 20)].inst, 0, "keep the channel's instrument stays");
    assert.equal(s.patterns[0].cells[cellIndex(k, 0, 20)].inst, 1);
    assert.equal(new Uint8Array(encodeSong(s))[15], 19);
  }
  const s = songOf(1);
  assert.throws(() => removeInstrument(s, 1), /at least one/);
  for (const k of [0, 21, 1.5]) assert.throws(() => removeInstrument(referringSong(), k));
  // Slot 1 may be empty afterwards: the references still go there.
  const e = songOf(3);
  e.instruments[0] = null;
  e.patterns[0].cells[0].inst = 3;
  removeInstrument(e, 3);
  assert.equal(e.patterns[0].cells[0].inst, 1);
});

test("removing a sampler keeps the song's samples and their slot numbers", () => {
  const s = songOf(4);
  s.instruments[1] = newInstrument(INST_TYPE.sampler, "a", { sample: 5 });
  s.instruments[3] = newInstrument(INST_TYPE.sampler, "b", { sample: 9 });
  s.samples = [{ slot: 5, name: "a", hash: "a".repeat(64) }, { slot: 9, name: "b", hash: "b".repeat(64) }];
  const samples = structuredClone(s.samples), b = structuredClone(s.instruments[3]);
  removeInstrument(s, 2);
  assert.deepEqual(s.samples, samples);
  assert.deepEqual(s.instruments[2], b);
});

test("moving a slot keeps what every reference names", () => {
  for (const [from, to] of [[1, 20], [20, 1], [16, 17], [17, 16], [5, 6], [3, 3], [2, 19]]) {
    const s = referringSong();
    const before = named(s);
    const names = s.instruments.map((i) => i!.name);
    const { forward, back } = moveInstrument(s, from, to);
    assert.equal(s.instruments[to - 1]!.name, `i${from}`);
    assert.deepEqual(named(s), before, `${from} to ${to}`);
    names.splice(to - 1, 0, names.splice(from - 1, 1)[0]);
    assert.deepEqual(s.instruments.map((i) => i!.name), names);
    for (let x = 1; x <= 20; x++) assert.equal(back(forward(x)!), x);
  }
  for (const [a, b] of [[0, 1], [1, 21], [1.5, 2]]) assert.throws(() => moveInstrument(referringSong(), a, b));
});

test("instrument ids follow their slots across the bank boundary, and other ids stay", () => {
  const map = slotMapAfterRemove(3);
  assert.equal(instrumentIdAfter(instrumentParamId(17, 5)!, map), instrumentParamId(16, 5));
  assert.equal(instrumentIdAfter(instrumentParamId(18, 62)!, map), instrumentParamId(17, 62));
  assert.equal(instrumentIdAfter(instrumentParamId(2, 5)!, map), instrumentParamId(2, 5));
  assert.equal(instrumentIdAfter(instrumentParamId(3, 5)!, map), null);
  const { forward, back } = moveInstrument(songOf(20), 16, 17);
  assert.equal(instrumentIdAfter(1984, forward), 12288);
  assert.equal(instrumentIdAfter(12288, forward), 1984);
  assert.equal(instrumentIdAfter(12288, back), 1984);
  for (const id of [globalId(G.duckSource), channelId(0, CH.volume), channelId(63, CH.volume), insertId(0, 0, 0), insertId(63, 3, 14), 4096, 4103, 2047, 65535]) {
    assert.equal(instrumentIdAfter(id, map), id, String(id));
  }
  // Were a song to hold one, it would move with the slot or go with it, and leave the rest.
  const s = referringSong();
  s.macros[0] = { name: "m", targets: [{ id: instrumentParamId(17, 1)!, a: 0, b: 1 }, { id: instrumentParamId(3, 1)!, a: 0, b: 1 }, { id: channelId(0, 0), a: 0, b: 1 }] };
  s.patterns[0].lanes = [newLane(instrumentParamId(3, 1)!), newLane(channelId(0, 0))];
  s.songLanes = [{ target: instrumentParamId(17, 1)!, interp: 0, points: [] }];
  removeInstrument(s, 3);
  assert.deepEqual(s.macros[0]!.targets.map((x) => x.id), [instrumentParamId(16, 1), channelId(0, 0)]);
  assert.deepEqual(s.patterns[0].lanes.map((l) => l.target), [channelId(0, 0)]);
  assert.deepEqual(s.songLanes.map((l) => l.target), [instrumentParamId(16, 1)]);
});

test("a change of either count, or an unknown engine state, goes as a replace load", () => {
  const c = (channels: number, instruments: number) => ({ channels, instruments });
  assert.deepEqual(songCounts(emptySong(20, 30)), c(20, 30));
  assert.equal(loadModeFor(LOAD_MODE.edit, c(16, 16), c(16, 16)), LOAD_MODE.edit);
  assert.equal(loadModeFor(LOAD_MODE.replace, c(16, 16), c(16, 16)), LOAD_MODE.replace);
  assert.equal(loadModeFor(LOAD_MODE.edit, c(16, 17), c(16, 16)), LOAD_MODE.replace);
  assert.equal(loadModeFor(LOAD_MODE.edit, c(17, 16), c(16, 16)), LOAD_MODE.replace);
  assert.equal(loadModeFor(LOAD_MODE.edit, c(16, 17), c(17, 16)), LOAD_MODE.replace, "N and M are not interchangeable");
  assert.equal(loadModeFor(LOAD_MODE.edit, c(16, 16), null), LOAD_MODE.replace);
});

test("generators write slots up to the song's count", () => {
  const p = emptySong().patterns[0];
  const euclid = { channel: 0, hits: 4, steps: 16, rotate: 0, rowsPerStep: 1, note: 60, vol: 64, humanise: 0, prob: 100, clear: false };
  const walk = { channel: 4, key: 48, scale: "minor" as const, vocabulary: [2], rhythm: "offbeat", barsPerChange: 1, vol: 50, throwChance: 0, prob: 100 };
  for (const [inst, instruments, want] of [[64, 64, 64], [40, 40, 40], [40, 20, 20], [99, 64, 64], [0, 64, 1], [5, 3, 3]]) {
    assert.ok(generateEuclid(p, { ...euclid, inst, instruments }, 1).every((g) => g.cell.inst === want));
    assert.ok(generateChordWalk(p, { ...walk, inst, instruments }, 1).every((g) => g.cell.inst === want));
  }
});

test("a preview song keeps 16 slots, whatever the song has", () => {
  const s = songOf(64);
  const p = buildPreviewSong(s, { channel: s.channels[0], instrument: s.instruments[63]!, note: 60, chord: 0 });
  assert.equal(p.instruments.length, 16);
  assert.equal(p.instruments[0]!.name, "i64");
  assert.equal(new Uint8Array(encodeSong(p))[15], 16);
});

test("the contract's instrument limits", () => {
  assert.equal(BLOB_VERSION, 20);
  assert.deepEqual([LIMITS.instrumentSlots, LIMITS.defaultInstrumentSlots, LIMITS.fixedLayoutInstrumentSlots], [64, 16, 16]);
  const d = CHANNEL_PARAMS.find((p) => p.index === CH.defaultInstrument)!;
  assert.deepEqual([d.min, d.max, d.default, d.automation, d.since], [1, 64, 1, "none", 1]);
});
