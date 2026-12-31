import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOB, BLOB_VERSION, CH, CHANNEL_PARAMS, CHORDS, G, INST_TYPE, INSTRUMENT_TYPES, LIMITS } from "../contract.gen.ts";
import { blobLayout, blobLength, encodeSong } from "./encode.ts";
import { testSong } from "./testSong.ts";
import { byteToValue, cellPlays, hash, makeChord, noteName, valueToByte, voiceChord } from "./music.ts";
import { cellIndex, emptyCell, emptySong, expectedLatencyFrames, newGlobals, newInstrument, newLane, parseSong, serialiseSong } from "./song.ts";
import { automatableIds, channelId, globalId, paramForId } from "./params.ts";
import { acceptGhosts, applyGhosts, euclid, generateChordWalk, generateEuclid, rejectGhosts } from "../gen/generators.ts";

test("blob header and layout follow the contract", () => {
  const s = testSong();
  const buf = encodeSong(s);
  const v = new DataView(buf);
  assert.equal(String.fromCharCode(...new Uint8Array(buf, 0, 4)), "DUBT");
  assert.equal(v.getUint16(4, true), BLOB_VERSION);
  assert.equal(v.getUint32(8, true), buf.byteLength);
  assert.equal(buf.byteLength, blobLength(s.patterns, s.order.length, s.songLanes, 16));
  assert.equal(v.getUint16(16, true), s.patterns.length);
  assert.equal(v.getFloat32(20, true), s.bpm);
  assert.equal(v.getFloat32(BLOB.globalParamsOffset + G.delayFeedback * 4, true), Math.fround(s.globals[G.delayFeedback]));
  // first cell of pattern 0 is the kick on channel 0
  const at = blobLayout(16, s.order.length, 16, s.patterns.length);
  const pat0 = at.cells;
  assert.ok(s.patterns[0].cells[0].note > 0);
  assert.equal(new Uint8Array(buf)[pat0], s.patterns[0].cells[0].note);
  // instrument record type
  assert.equal(v.getUint32(at.instruments, true), 1);
});

test("ghost merge replaces cells only when auditioning", () => {
  const s = emptySong();
  s.patterns[0].ghosts[cellIndex(5, 2, 16)] = { ...s.patterns[0].cells[0], note: 60 };
  const pat0 = blobLayout(16, 1, 16, 1).cells;
  const off = pat0 + cellIndex(5, 2, 16) * BLOB.cellSize;
  assert.equal(new Uint8Array(encodeSong(s))[off], 0);
  assert.equal(new Uint8Array(encodeSong(s, { mergeGhosts: true }))[off], 60);
});

test("song JSON round-trips", () => {
  const s = testSong();
  const back = parseSong(serialiseSong(s));
  assert.deepEqual(back, s);
});

test("note names", () => {
  assert.equal(noteName(60), "C-4");
  assert.equal(noteName(61), "C#4");
  assert.equal(noteName(36), "C-2");
  assert.equal(noteName(254), "OFF");
});

test("chord voicing follows the contract rule", () => {
  assert.deepEqual(voiceChord(makeChord(2)), [0, 3, 7, 10]); // m7 root
  assert.deepEqual(voiceChord(makeChord(2, 1)), [3, 7, 10, 12]); // first inversion
  assert.deepEqual(voiceChord(makeChord(1, 0, true)), [0, 7, 15]); // spread min
  assert.deepEqual(voiceChord(makeChord(2, 0, false, true)), [-2, 0, 3, 7]); // drop
  assert.deepEqual(voiceChord(makeChord(1, 3)), [7, 12, 15]); // inversion clamps to count-1
  assert.deepEqual(voiceChord(makeChord(13)), [0, 4, 7]); // maj
  assert.deepEqual(voiceChord(makeChord(13, 1)), [4, 7, 12]); // maj, first inversion (B3 gives D#4 F#4 B4)
  assert.deepEqual(voiceChord(makeChord(14)), [0, 4, 7, 14]); // add9
  assert.deepEqual(voiceChord(makeChord(14, 2, false, true)), [4, 7, 12, 14]); // add9, second inversion, dropped
});

test("command curves round-trip", () => {
  for (const p of CHANNEL_PARAMS) {
    if (p.curve === "enum" || p.curve === "toggle") continue;
    for (const x of [p.curve === "bipolar" ? 1 : 0, 64, 128, 255]) assert.equal(valueToByte(p, byteToValue(p, x)), x, `${p.key} ${x}`);
  }
  const pan = CHANNEL_PARAMS.find((p) => p.key === "pan")!;
  assert.equal(byteToValue(pan, 0x80), 0);
});

test("hash is deterministic and spreads", () => {
  assert.equal(hash(1, 2, 3, 4, 5), hash(1, 2, 3, 4, 5));
  let plays = 0;
  for (let row = 0; row < 64; row++) for (let pass = 0; pass < 16; pass++) if (cellPlays(7, 0, row, 0, pass, 50, 0)) plays++;
  assert.ok(plays > 400 && plays < 620, `50% prob played ${plays}/1024`);
  assert.equal(cellPlays(7, 0, 0, 0, 1, 255, (2 << 4) | 4), true);
  assert.equal(cellPlays(7, 0, 0, 0, 2, 255, (2 << 4) | 4), false);
});

test("euclid", () => {
  assert.deepEqual(euclid(4, 16).map(Number).join(""), "1000100010001000");
  assert.equal(euclid(5, 16).filter(Boolean).length, 5);
  assert.equal(euclid(3, 8, 1)[1], true);
});

test("generators are deterministic and respect locks", () => {
  const s = emptySong();
  const p = s.patterns[0];
  p.cells[cellIndex(0, 1, 16)].flags = 1;
  const params = { channel: 1, hits: 4, steps: 16, rotate: 0, rowsPerStep: 1, note: 60, inst: 2, vol: 48, humanise: 0.3, prob: 255, clear: true };
  const a = generateEuclid(p, params, 9);
  assert.deepEqual(a, generateEuclid(p, params, 9));
  assert.ok(!a.some((g) => g.row === 0), "locked row 0 untouched");
  applyGhosts(p, a);
  assert.equal(acceptGhosts(p, { row0: 0, row1: 15, ch0: 0, ch1: 7 }), 3);
  assert.equal(p.cells[cellIndex(4, 1, 16)].note, 60);
  assert.equal(rejectGhosts(p, null), a.length - 3);

  const w = { channel: 4, inst: 5, key: 48, scale: "minor" as const, vocabulary: [2, 3], rhythm: "offbeat" as const, barsPerChange: 1, vol: 50, throwChance: 0.2, prob: 255 };
  const c1 = generateChordWalk(p, w, 42);
  assert.deepEqual(c1, generateChordWalk(p, w, 42));
  assert.equal(c1.length, 16);
  assert.ok(c1.every((g) => g.cell.chord !== 0 && g.cell.note > 30 && g.cell.note < 80));
});

test("loading JSON clamps out-of-range values and repairs structure", () => {
  const raw = JSON.parse(serialiseSong(testSong()));
  raw.globals[0] = 3; // masterGain above max
  raw.globals[63] = 1; // unused slot
  raw.globals[1] = 2.6; // enum not whole
  raw.bpm = 999;
  raw.order = [0, 99, -1, 1];
  raw.patterns[0].cells[0] = [36, 99, 200, 0, 150, 0x52, 100, 0, 0x5a, 4, 0, 0];
  const s = parseSong(JSON.stringify(raw));
  assert.equal(s.globals[0], 2);
  assert.equal(s.globals[63], 0);
  assert.equal(s.globals[1], 3);
  assert.equal(s.bpm, 240);
  assert.deepEqual(s.order, [0, 1]);
  const c = s.patterns[0].cells[0];
  assert.deepEqual([c.note, c.inst, c.vol, c.prob, c.cond, c.micro, c.fx1c], [36, 0, 255, 255, 0, 48, 0]);
});

test("encoder clamps params to the f32 range", () => {
  const s = emptySong();
  s.globals[G.delayFeedback] = 1.1000000000001;
  const v = new DataView(encodeSong(s));
  assert.ok(v.getFloat32(BLOB.globalParamsOffset + G.delayFeedback * 4, true) <= Math.fround(1.1));
});

test("audition skips ghosts over locked cells", () => {
  const s = emptySong();
  const i = cellIndex(5, 2, 16);
  s.patterns[0].ghosts[i] = { ...s.patterns[0].cells[0], note: 60 };
  s.patterns[0].cells[i].flags = 1;
  const off = BLOB.ordersOffset + 4 + i * BLOB.cellSize;
  assert.equal(new Uint8Array(encodeSong(s, { mergeGhosts: true }))[off], 0);
});

test("generator probability inputs map to valid cell bytes", () => {
  const p = emptySong().patterns[0];
  const g = generateEuclid(p, { channel: 0, hits: 16, steps: 16, rotate: 0, rowsPerStep: 1, note: 60, inst: 1, vol: 64, humanise: 0, prob: 150, clear: false }, 1);
  assert.ok(g.every((x) => x.cell.prob === 255));
  const w = generateChordWalk(p, { channel: 4, inst: 99, key: 200, scale: "minor", vocabulary: [], rhythm: "offbeat", barsPerChange: 9, vol: 99, throwChance: 0, prob: 40 }, 1);
  assert.ok(w.every((x) => x.cell.inst === 16 && x.cell.note <= 127 && x.cell.vol <= 64 && (x.cell.prob === 40 || x.cell.prob === 255)));
});

test("density thins weak positions first and fills towards the target", async () => {
  const { generateDensity } = await import("../gen/generators.ts");
  const s = emptySong();
  const p = s.patterns[0];
  for (let r = 0; r < 64; r++) p.cells[cellIndex(r, 1, 16)].note = 60; // every row
  p.cells[cellIndex(0, 1, 16)].flags = 1; // locked hit counts towards the density
  const thin = generateDensity(p, { channel: 1, density: 0.25, rowsPerStep: 1, humanise: 0, microJitter: 0, prob: 100 }, 3);
  applyGhosts(p, thin);
  acceptGhosts(p, null);
  const hits = p.cells.filter((c, i) => i % 16 === 1 && c.note).length;
  assert.equal(hits, 16);
  assert.ok(p.cells[cellIndex(16, 1, 16)].note && p.cells[cellIndex(32, 1, 16)].note, "bar starts survive");
  assert.deepEqual(thin, generateDensity(emptySongWithAllHits(), { channel: 1, density: 0.25, rowsPerStep: 1, humanise: 0, microJitter: 0, prob: 100 }, 3));
  const fill = generateDensity(p, { channel: 1, density: 0.5, rowsPerStep: 1, humanise: 0, microJitter: 0, prob: 70 }, 3);
  assert.equal(fill.length, 16);
  assert.ok(fill.every((g) => g.cell.prob === 70 && g.cell.note === 60));
});

function emptySongWithAllHits() {
  const p = emptySong().patterns[0];
  for (let r = 0; r < 64; r++) p.cells[cellIndex(r, 1, 16)].note = 60;
  p.cells[cellIndex(0, 1, 16)].flags = 1;
  return p;
}

test("mutate rotates and reverses within a region and skips locks", async () => {
  const { generateMutate } = await import("../gen/generators.ts");
  const p = emptySong().patterns[0];
  p.cells[cellIndex(0, 0, 16)].note = 36;
  p.cells[cellIndex(1, 0, 16)].note = 37;
  const rot = generateMutate(p, { region: { row0: 0, row1: 3, ch0: 0, ch1: 0 }, op: "rotate", amount: 1 }, 1);
  applyGhosts(p, rot);
  acceptGhosts(p, null);
  assert.deepEqual([0, 1, 2, 3].map((r) => p.cells[cellIndex(r, 0, 16)].note), [0, 36, 37, 0]);
  p.cells[cellIndex(1, 0, 16)].flags = 1;
  const rev = generateMutate(p, { region: { row0: 0, row1: 3, ch0: 0, ch1: 0 }, op: "reverse", amount: 0 }, 1);
  assert.ok(!rev.some((g) => g.row === 1));
});

test("dub-move sprinkler adds throws and swells in free fx slots", async () => {
  const { generateSprinkle } = await import("../gen/generators.ts");
  const p = testSong().patterns[1];
  const g = generateSprinkle(p, { channel: 4, density: 1, throws: true, sendSwells: true, feedbackSwells: true, baseSendByte: 140, baseFeedbackByte: 158 }, 5);
  const T = 84, S = 83, F = 70;
  const has = (cmd: number) => g.some((x) => x.cell.fx1c === cmd || x.cell.fx2c === cmd);
  assert.ok(has(T) && has(S) && has(F));
  assert.ok(g.every((x) => x.cell.note === p.cells[cellIndex(x.row, 4, 16)].note), "notes unchanged");
});

test("lane records follow the contract and drop invalid lanes", () => {
  const s = emptySong();
  const pat = s.patterns[0];
  const cutoff = newLane(channelId(4, CHANNEL_PARAMS.find((p) => p.key === "cutoff")!.index));
  cutoff.points[0] = 0;
  cutoff.points[16] = 1;
  cutoff.points[32] = 0.5;
  const division = newLane(globalId(G.delayDivision));
  division.interp = 1; // enum target: must be written as step
  division.points[8] = 3 / 7;
  const mute = newLane(channelId(0, CHANNEL_PARAMS.find((p) => p.key === "mute")!.index)); // toggle: not automatable
  const dup = newLane(cutoff.target);
  pat.lanes.push(cutoff, division, mute, dup);

  const buf = encodeSong(s);
  const v = new DataView(buf);
  assert.equal(buf.byteLength, blobLength(s.patterns, s.order.length, [], 16));
  // v13: a count per pattern, padded to 4 bytes, then only the active records. The v8 song-lane suffix follows.
  const kept = 2;
  const tableOff = buf.byteLength - BLOB.songLanes.suffixSize - kept * BLOB.laneRecordSize - Math.ceil((s.patterns.length * 2) / 4) * 4;
  assert.equal(v.getUint16(tableOff, true), kept);
  const lanesOff = tableOff + Math.ceil((s.patterns.length * 2) / 4) * 4;
  const rec = (i: number) => lanesOff + i * BLOB.laneRecordSize;
  const point = (i: number, row: number) => v.getUint16(rec(i) + 4 + row * 2, true);

  assert.equal(v.getUint16(rec(0), true), cutoff.target);
  assert.equal(v.getUint8(rec(0) + 2), BLOB.laneInterpolation.linear);
  assert.equal(point(0, 0), 0);
  assert.equal(point(0, 16), BLOB.pointMax);
  assert.equal(point(0, 32), 32767);
  assert.equal(point(0, 1), BLOB.pointEmpty);

  assert.equal(v.getUint16(rec(1), true), division.target);
  assert.equal(v.getUint8(rec(1) + 2), BLOB.laneInterpolation.step);

  // The toggle and the duplicate are dropped, and no unused records are written.
  assert.equal(rec(kept), buf.byteLength - BLOB.songLanes.suffixSize);
});

test("the encoder refuses more pattern lanes than the engine takes, rather than dropping them", () => {
  const s = emptySong();
  s.patterns[0].lanes = automatableIds(16).slice(0, LIMITS.maxAutomationLanes + 1).map((id) => newLane(id));
  assert.throws(() => encodeSong(s), new RegExp(`pattern 0 has ${LIMITS.maxAutomationLanes + 1} lanes`));
  s.patterns[0].lanes.pop();
  const buf = encodeSong(s);
  assert.equal(buf.byteLength, blobLength(s.patterns, s.order.length, [], 16));
});

test("lanes survive a save and load, and hostile lanes are sanitised", () => {
  const s = emptySong();
  const lane = newLane(globalId(G.delayFeedback));
  lane.points[4] = 0.25;
  s.patterns[0].lanes.push(lane);
  const raw = JSON.parse(serialiseSong(s));
  raw.patterns[0].lanes.push({ target: 99999, interp: 1, points: [] }, { target: lane.target, interp: 0, points: [1] });
  raw.patterns[0].lanes[0].points[5] = 7;
  raw.patterns[0].lanes[0].points[6] = "x";
  const back = parseSong(JSON.stringify(raw));
  const lanes = back.patterns[0].lanes;
  assert.equal(lanes.length, 1);
  assert.equal(lanes[0].points[4], 0.25);
  assert.equal(lanes[0].points[5], 1);
  assert.equal(lanes[0].points[6], null);
});

test("density covers the last grid row when the step does not divide 64", async () => {
  const { generateDensity } = await import("../gen/generators.ts");
  const p = emptySong().patterns[0];
  p.cells[cellIndex(0, 1, 16)].note = 60;
  const fill = generateDensity(p, { channel: 1, density: 1, rowsPerStep: 3, humanise: 0, microJitter: 0, prob: 100 }, 1);
  assert.equal(fill.length, 21); // rows 3, 6 ... 63
  assert.ok(fill.some((g) => g.row === 63));
});

test("a swell is skipped when its reset row is locked", async () => {
  const { generateSprinkle } = await import("../gen/generators.ts");
  const S = 83;
  for (let seed = 1; seed <= 20; seed++) {
    const p = emptySong().patterns[0];
    for (const row of [16, 32, 48, 0]) p.cells[cellIndex(row, 2, 16)].flags = 1; // lock every reset row
    const g = generateSprinkle(p, { channel: 2, density: 1, throws: false, sendSwells: true, feedbackSwells: false, baseSendByte: 100, baseFeedbackByte: 100 }, seed);
    assert.ok(!g.some((x) => x.cell.fx1c === S || x.cell.fx2c === S), `seed ${seed} left a swell up`);
  }
});

test("songs from before M8 keep their sound: new params take legacy values", () => {
  const raw = JSON.parse(serialiseSong(testSong()));
  raw.version = 2;
  raw.globals = raw.globals.map((v: number, i: number) => (i >= 23 && i <= 34 ? 0 : v)); // old files hold zeros
  raw.channels.forEach((c: { params: number[] }) => c.params.forEach((_, i) => { if (i >= 14 && i <= 19) c.params[i] = 0; }));
  const s = parseSong(JSON.stringify(raw));
  assert.equal(s.version, BLOB_VERSION);
  assert.equal(s.globals[G.duckRouting], 0, "linked ducking, as before");
  assert.equal(s.globals[G.delayWidthLow], 1, "width 1, not a mono return");
  assert.equal(s.globals[G.reverbEqHz], 2400);
  assert.equal(s.channels[4].params[CH.eqDb], 0);
  // A version 3 song keeps what it says.
  const now = parseSong(serialiseSong({ ...testSong(), globals: testSong().globals.map((v, i) => (i === G.delayWidthLow ? 0.5 : v)) }));
  assert.equal(now.globals[G.delayWidthLow], 0.5);
});

test("v3 songs saved before an M8 slice keep their sound: zero or missing groups take legacy values", async () => {
  const { INST_TYPE } = await import("../contract.gen.ts");
  const { newInstrument } = await import("./song.ts");
  const s = emptySong();
  s.instruments[0] = newInstrument(INST_TYPE.atmos, "atmos");
  s.instruments[1] = newInstrument(INST_TYPE.atmos, "short");
  s.instruments[2] = newInstrument(INST_TYPE.atmos, "shaped", { noiseModel: 1, noiseHpHz: 300 });
  const raw = JSON.parse(serialiseSong(s));
  raw.version = 3;
  raw.instruments[0].params = raw.instruments[0].params.map((v: number, i: number) => (i >= 13 && i <= 20 ? 0 : v));
  raw.instruments[1].params = raw.instruments[1].params.slice(0, 13);
  raw.globals = raw.globals.map((v: number, i: number) => ((i >= 35 && i <= 40) || (i >= 46 && i <= 48) ? 0 : v));
  const back = parseSong(JSON.stringify(raw));
  for (const i of [0, 1]) {
    assert.equal(back.instruments[i]!.params[13], 0, "legacy atmos");
    assert.equal(back.instruments[i]!.params[15], 150, "default HP, not the 20 Hz minimum");
  }
  assert.equal(back.instruments[2]!.params[13], 1, "an explicit model 1 is kept");
  assert.equal(back.instruments[2]!.params[15], 300);
  assert.equal(back.globals[G.reverbModel], 0, "legacy plate");
  assert.equal(back.globals[G.reverbDampingHz], 6000);
  assert.equal(back.globals[G.limiterEnabled], 0);
  assert.equal(back.globals[G.limiterReleaseMs], 100);
  // A v2 song gets the legacy atmos too, and its zeroed stab slots get the legacy drift rate.
  raw.version = 2;
  raw.instruments[3] = { name: "stab", type: INST_TYPE.stab, params: newInstrument(INST_TYPE.stab, "stab").params.map((v, i) => (i >= 18 && i <= 21 ? 0 : v)) };
  assert.equal(parseSong(JSON.stringify(raw)).instruments[3]!.params[21], 0.2, "driftRateHz");
  raw.instruments[2].params[13] = 1;
  assert.equal(parseSong(JSON.stringify(raw)).instruments[2]!.params[13], 0);
  // A new song keeps model 1 through a save and load.
  assert.equal(parseSong(serialiseSong(testSong())).instruments[5]!.params[13], testSong().instruments[5]!.params[13]);
});

test("version 4: older songs get today's delay, all zero is kept, and lanes on newer params are dropped", () => {
  const s = testSong();
  s.patterns[0].lanes = [newLane(globalId(G.delayTap2Gain))];
  const raw = JSON.parse(serialiseSong(s));
  assert.equal(raw.version, BLOB_VERSION);
  raw.globals = raw.globals.map((v: number, i: number) => (i >= 41 && i <= 45 ? 0 : v));
  const now = parseSong(JSON.stringify(raw));
  for (let i = 41; i <= 45; i++) assert.equal(now.globals[i], 0, `v4 keeps global ${i} at 0`);
  assert.equal(now.patterns[0].lanes.length, 1);
  raw.version = 3;
  const old = parseSong(JSON.stringify(raw));
  assert.equal(old.version, BLOB_VERSION);
  assert.equal(old.globals[G.delayCrossfeed], 0.15, "the old fixed crossfeed");
  assert.equal(old.globals[G.delayTap2Gain], 0);
  assert.equal(old.globals[G.delayTap2Division], 1);
  assert.equal(old.globals[G.delayTap3Division], 3);
  assert.equal(old.patterns[0].lanes.length, 0, "a v3 writer cannot have made this lane");
});

test("version 5: older songs have glue off, and new songs keep it", () => {
  const s = testSong();
  const raw = JSON.parse(serialiseSong(s));
  raw.globals[G.glueEnabled] = 1;
  raw.globals[G.glueThresholdDb] = -20;
  assert.equal(parseSong(JSON.stringify(raw)).globals[G.glueThresholdDb], -20);
  raw.version = 4;
  raw.globals = raw.globals.map((v: number, i: number) => ((i >= 49 && i <= 53) || i === 55 ? 0 : v));
  const old = parseSong(JSON.stringify(raw));
  assert.equal(old.globals[G.glueEnabled], 0);
  assert.equal(old.globals[G.glueRatio], 2);
  assert.equal(old.globals[G.glueDetectorHpHz], 90);
});

test("version 6: older songs have drive oversampling off, and new songs keep it", () => {
  const raw = JSON.parse(serialiseSong(testSong()));
  for (const os of [0, 1]) {
    raw.version = BLOB_VERSION;
    raw.globals[G.driveOversampling] = os;
    assert.equal(parseSong(JSON.stringify(raw)).globals[G.driveOversampling], os, `v6 round trip with ${os}`);
  }
  for (let v = 1; v < 6; v++) {
    raw.version = v;
    raw.globals[G.driveOversampling] = 1; // whatever is there, a pre-v6 writer left index 54 reserved
    assert.equal(parseSong(JSON.stringify(raw)).globals[G.driveOversampling], 0, `v${v} forces it off`);
  }
  // G54 has no lanes, so a lane on it is dropped in every version.
  for (let v = 2; v <= BLOB_VERSION; v++) {
    raw.version = v;
    raw.patterns[0].lanes = [{ target: globalId(G.driveOversampling), interp: 0, points: [1] }];
    assert.equal(parseSong(JSON.stringify(raw)).patterns[0].lanes.length, 0, `v${v} drops a G54 lane`);
  }
  raw.version = BLOB_VERSION + 1;
  assert.throws(() => parseSong(JSON.stringify(raw)), /unsupported song version/);
});

test("expected output latency covers every limiter and oversampling combination", () => {
  for (const sr of [22050, 44100, 48000, 96000, 192000]) {
    const seen = new Set<number>();
    for (const limiter of [0, 1]) for (const os of [0, 1]) {
      const g = newGlobals({ limiterEnabled: limiter, driveOversampling: os });
      const frames = expectedLatencyFrames(g, sr);
      assert.equal(frames, (limiter ? Math.ceil(sr * 0.005) : 0) + (os ? LIMITS.driveOversamplingLatencyFrames : 0));
      seen.add(frames);
    }
    assert.equal(seen.size, 4, `distinct totals at ${sr} Hz`);
  }
});

/** A version 6 JSON song: 8 channels, so its rows are 8 cells wide. */
function v6Fixture() {
  const raw = JSON.parse(serialiseSong(emptySong()));
  raw.version = 6;
  raw.channels = raw.channels.slice(0, 8);
  raw.patterns[0].cells = Array.from({ length: 64 * 8 }, () => 0);
  raw.patterns[0].cells[5 * 8 + 7] = [60, 1, 40, 0, 255, 0, 0, 0, 0, 0, 0, 0]; // row 5, channel 8
  raw.patterns[0].cells[63 * 8] = [48, 2, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0]; // row 63, channel 1
  raw.patterns[0].ghosts = Array.from({ length: 64 * 8 }, () => 0);
  raw.patterns[0].ghosts[2 * 8 + 3] = [50, 1, 30, 0, 255, 0, 0, 0, 0, 0, 0, 0];
  return raw;
}

test("version 6 songs widen from 8 to 16 channels, cell for cell", () => {
  const s = parseSong(JSON.stringify(v6Fixture()));
  assert.equal(s.version, BLOB_VERSION);
  assert.equal(s.channels.length, 16);
  assert.deepEqual(s.channels.slice(8).map((c) => c.name), ["ch9", "ch10", "ch11", "ch12", "ch13", "ch14", "ch15", "ch16"]);
  const cells = s.patterns[0].cells;
  assert.equal(cells[cellIndex(5, 7, 16)].note, 60);
  assert.equal(cells[cellIndex(63, 0, 16)].note, 48);
  assert.equal(s.patterns[0].ghosts[cellIndex(2, 3, 16)]?.note, 50);
  const used = cells.map((c, i) => (c.note ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(used, [cellIndex(5, 7, 16), cellIndex(63, 0, 16)], "nothing else moved or appeared");
  for (let row = 0; row < 64; row++) for (let ch = 8; ch < 16; ch++) assert.equal(cells[cellIndex(row, ch, 16)].note, 0);
  // A version 7 song keeps 16-wide rows.
  const v7 = parseSong(serialiseSong(s));
  assert.equal(v7.patterns[0].cells[cellIndex(5, 7, 16)].note, 60);
});

test("version 6 duckSource none (8) becomes 64 in values, lane points and macro ends", () => {
  const raw = v6Fixture();
  raw.globals[G.duckSource] = 8;
  const lane = { target: globalId(G.duckSource), interp: 0, points: Array(64).fill(null) };
  lane.points[0] = 1; // 8: none
  lane.points[16] = 3 / 8; // channel 4
  raw.patterns[0].lanes = [lane];
  raw.macros = [{ name: "duck", targets: [{ id: globalId(G.duckSource), a: 8, b: 2 }] }];
  const s = parseSong(JSON.stringify(raw));
  assert.equal(s.globals[G.duckSource], 64);
  const pts = s.patterns[0].lanes[0].points;
  const code = (n: number | null) => Math.round(n! * BLOB.pointMax);
  assert.equal(pts[0], 1);
  assert.equal(code(pts[16]), Math.round((3 * BLOB.pointMax) / 64));
  assert.equal(pts[1], null);
  // Points quantise as the engine decodes them: 0.3125 is channel 3 (index 2), 0.9375 channel 8 (index 7).
  lane.points[1] = 0.3125;
  lane.points[2] = 0.9375;
  const q = parseSong(JSON.stringify(raw)).patterns[0].lanes[0].points;
  assert.equal(code(q[1]), Math.round((2 * BLOB.pointMax) / 64));
  assert.equal(code(q[2]), Math.round((7 * BLOB.pointMax) / 64));
  assert.deepEqual(s.macros[0]?.targets[0], { id: globalId(G.duckSource), a: 64, b: 2 });
  raw.globals[G.duckSource] = 3;
  assert.equal(parseSong(JSON.stringify(raw)).globals[G.duckSource], 3, "a real channel keeps its number");
  // In version 7, 8 is channel 9 and 16 is none.
  raw.version = 7;
  raw.globals[G.duckSource] = 8;
  raw.channels = parseSong(JSON.stringify(v6Fixture())).channels;
  assert.equal(parseSong(JSON.stringify(raw)).globals[G.duckSource], 8, "channel 9 in a v7 song");
  raw.globals[G.duckSource] = 16;
  assert.equal(parseSong(JSON.stringify(raw)).globals[G.duckSource], 64, "none in a v7 song");
});

test("version 8 lfoTarget lane points keep their targets on the wider version 9 range", () => {
  const s8 = emptySong();
  const lane = newLane(channelId(2, CH.lfoTarget));
  lane.points[0] = 1; // pan (3 of 0..3)
  lane.points[8] = 1 / 3; // delaySend
  lane.points[9] = 0.45; // quantises as the engine does: floor(1.35 + 0.5) = 1, delaySend
  s8.patterns[0].lanes = [lane];
  s8.songLanes = [{ target: channelId(5, CH.lfoTarget), interp: 0, points: [{ pos: 0, value: 2 / 3 }] }];
  const raw = JSON.parse(serialiseSong(s8));
  raw.version = 8;
  const s = parseSong(JSON.stringify(raw));
  const pts = s.patterns[0].lanes[0].points;
  assert.equal(pts[0], 3 / 5);
  assert.equal(pts[8], 1 / 5);
  assert.equal(pts[9], 1 / 5);
  assert.equal(pts[1], null);
  assert.equal(s.songLanes[0].points[0].value, 2 / 5, "song lanes too");
  // A version 9 song is taken as it is, and new params take their legacy values in older songs.
  raw.version = 9;
  assert.equal(parseSong(JSON.stringify(raw)).patterns[0].lanes[0].points[0], 1);
  raw.version = 8;
  raw.channels[0].params[CH.lfoSync] = 4;
  assert.equal(parseSong(JSON.stringify(raw)).channels[0].params[CH.lfoSync], 0, "lfoSync is new in version 9");
});

test("song lanes on params newer than the file are dropped, and malformed song lanes read as none", () => {
  const s9 = emptySong();
  s9.songLanes = [{ target: channelId(1, CH.lfoSync), interp: 0, points: [{ pos: 0, value: 0.5 }] }];
  const raw = JSON.parse(serialiseSong(s9));
  assert.equal(parseSong(JSON.stringify(raw)).songLanes.length, 1, "kept in version 9");
  raw.version = 8;
  assert.equal(parseSong(JSON.stringify(raw)).songLanes.length, 0, "lfoSync is newer than version 8");
  raw.version = 9;
  raw.songLanes = {};
  assert.deepEqual(parseSong(JSON.stringify(raw)).songLanes, []);
});

test("version 10: older songs get legacy values for the new params, and no membrane or phase lanes", () => {
  const s10 = emptySong();
  s10.instruments[0] = newInstrument(INST_TYPE.membrane, "tom");
  s10.instruments[1] = newInstrument(INST_TYPE.stab, "stab", { chordLevel2: -12, pitchSettle: 3 });
  s10.channels[0].params[CH.lfoPhase] = 0.25;
  s10.songLanes = [{ target: channelId(0, CH.lfoPhase), interp: 0, points: [{ pos: 0, value: 0.5 }] }];
  const raw = JSON.parse(serialiseSong(s10));
  const kept = parseSong(JSON.stringify(raw));
  assert.equal(kept.instruments[0]?.type, INST_TYPE.membrane);
  assert.equal(kept.channels[0].params[CH.lfoPhase], 0.25);
  assert.equal(kept.songLanes.length, 1);
  raw.version = 9;
  const old = parseSong(JSON.stringify(raw));
  assert.equal(old.instruments[0], null, "no membrane before version 10");
  const stab = INSTRUMENT_TYPES.find((t) => t.id === INST_TYPE.stab)!.params;
  const at = (k: string) => stab.find((p) => p.key === k)!.index;
  assert.equal(old.instruments[1]?.params[at("chordLevel2")], 0);
  assert.equal(old.instruments[1]?.params[at("pitchSettle")], 0);
  assert.equal(old.channels[0].params[CH.lfoPhase], 0);
  assert.equal(old.songLanes.length, 0, "lfoPhase is newer than version 9");
});

test("version 11: older songs get legacy values, no new chord types, and no note chase", () => {
  const s11 = emptySong();
  s11.instruments[0] = newInstrument(INST_TYPE.sub, "sub", { harmonic2: 0.7 });
  s11.instruments[1] = newInstrument(INST_TYPE.stab, "stab", { filterSlope: 1 });
  s11.instruments[2] = newInstrument(INST_TYPE.atmos, "bed", { noiseModel: 1, bedGain: 20 });
  const maj = CHORDS.find((c) => c.key === "maj")!.id, add9 = CHORDS.find((c) => c.key === "add9")!.id;
  s11.patterns[0].cells[cellIndex(0, 0, 16)] = { ...emptyCell(), note: 60, inst: 2, chord: makeChord(maj, 1) };
  s11.patterns[0].ghosts[cellIndex(1, 0, 16)] = { ...emptyCell(), note: 62, inst: 2, chord: makeChord(add9) };
  s11.patterns[0].cells[cellIndex(2, 0, 16)] = { ...emptyCell(), note: 64, inst: 2, chord: makeChord(CHORDS.find((c) => c.key === "min7")!.id, 2) };
  assert.equal(s11.globals[G.noteChase], 1, "new songs chase held notes");
  const raw = JSON.parse(serialiseSong(s11));
  const kept = parseSong(JSON.stringify(raw));
  assert.equal(kept.patterns[0].cells[cellIndex(0, 0, 16)].chord, makeChord(maj, 1));
  assert.equal(kept.patterns[0].ghosts[cellIndex(1, 0, 16)]?.chord, makeChord(add9));
  raw.version = 10;
  const old = parseSong(JSON.stringify(raw));
  const param = (type: number, k: string) => INSTRUMENT_TYPES.find((t) => t.id === type)!.params.find((p) => p.key === k)!.index;
  assert.equal(old.instruments[0]?.params[param(INST_TYPE.sub, "harmonic2")], 0);
  assert.equal(old.instruments[1]?.params[param(INST_TYPE.stab, "filterSlope")], 0);
  assert.equal(old.instruments[2]?.params[param(INST_TYPE.atmos, "bedGain")], 0);
  assert.equal(old.globals[G.noteChase], 0, "older songs do not chase held notes");
  assert.equal(old.patterns[0].cells[cellIndex(0, 0, 16)].chord, 0, "maj did not exist in version 10");
  assert.equal(old.patterns[0].ghosts[cellIndex(1, 0, 16)]?.chord, 0, "nor add9, in ghosts either");
  assert.equal(old.patterns[0].cells[cellIndex(2, 0, 16)].chord, makeChord(CHORDS.find((c) => c.key === "min7")!.id, 2), "older types are kept");
  // A fractional byte is rounded before the gate, as the sanitiser rounds it: 12.7 must not become maj.
  raw.patterns[0].cells[0][3] = 12.7;
  raw.patterns[0].ghosts[1 * 16][3] = 12.7;
  const frac = parseSong(JSON.stringify(raw));
  assert.equal(frac.patterns[0].cells[cellIndex(0, 0, 16)].chord, 0);
  assert.equal(frac.patterns[0].ghosts[cellIndex(1, 0, 16)]?.chord, 0);
});

test("the chord walk ignores chord types the contract does not have", () => {
  const p = emptySong().patterns[0];
  const ghosts = generateChordWalk(p, { channel: 0, inst: 1, key: 48, scale: "minor", vocabulary: [15], rhythm: "offbeat", barsPerChange: 1, vol: 64, throwChance: 0, prob: 255 }, 1);
  assert.ok(ghosts.length > 0);
  assert.ok(ghosts.every((g) => g.cell.chord === 0 || CHORDS.some((c) => c.id === (g.cell.chord & 0x0f))));
});

test("the encoder refuses more song lanes than the engine takes, rather than dropping them", () => {
  const s = emptySong();
  s.songLanes = automatableIds(16).slice(0, LIMITS.maxSongLanes + 1).map((target) => ({ target, interp: 0 as const, points: [] }));
  const n = LIMITS.maxSongLanes;
  assert.throws(() => encodeSong(s), new RegExp(`${n + 1} song lanes, more than the limit of ${n}`));
  s.songLanes.pop();
  assert.doesNotThrow(() => encodeSong(s));
  // The total point limit is refused whole as well.
  const per = LIMITS.maxSongLanePointsTotal / 8;
  s.order = Array.from({ length: Math.ceil(per / 64) }, () => 0);
  s.songLanes = s.songLanes.slice(0, 9).map((l) => ({ ...l, points: Array.from({ length: per }, (_, pos) => ({ pos, value: 0 })) }));
  assert.throws(() => encodeSong(s), new RegExp(`${9 * per} song lane points, more than the limit of ${LIMITS.maxSongLanePointsTotal}`));
  s.songLanes.pop();
  assert.doesNotThrow(() => encodeSong(s));
});

test("param ids cover 16 channels and stop at 768", () => {
  assert.equal(channelId(15, CH.cutoff), 256 + 15 * 32 + CH.cutoff);
  const last = paramForId(channelId(15, CH.cutoff));
  assert.equal(last?.ch, 15);
  assert.equal(last?.spec.key, "cutoff");
  assert.equal(paramForId(768), null);
  assert.ok(automatableIds(16).includes(channelId(15, CH.delaySend)));
});
