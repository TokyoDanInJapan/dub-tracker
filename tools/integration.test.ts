// End-to-end: TypeScript encoder → real engine wasm. Requires `npm run build:engine` first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BLOB, CH, CHANNEL_PARAMS, ERR, G, INSTRUMENT_TYPES, LIMITS, LOAD_MODE, STATUS } from "../web/src/contract.gen.ts";
import { blobLayout, encodeSong } from "../web/src/model/encode.ts";
import { testSong } from "../web/src/model/testSong.ts";
import { cellIndex, cloneSong, emptyCell, expectedLatencyFrames, newLane, newPattern, parseSong, sanitiseSong, serialiseSong, type Song } from "../web/src/model/song.ts";
import { remapEntries } from "../web/src/model/songLanes.ts";
import { addChannel, removeChannel } from "../web/src/model/channels.ts";
import { addInstrument, moveInstrument, removeInstrument } from "../web/src/model/instruments.ts";
import { channelId, globalId } from "../web/src/model/params.ts";
import { EngineInstance, analyse, renderOffline, renderPreview, songSeconds } from "../web/src/audio/wasm.ts";
import { PREVIEW_FADE_SECONDS, buildPreviewSong, previewSeconds } from "../web/src/model/preview.ts";
import { makeChord } from "../web/src/model/music.ts";
import { DEMOS } from "../web/src/model/demos.ts";
import { findWasm, loadDemo } from "./render.ts";
import { encodeLegacy } from "./legacy.ts";
import { songRows } from "../web/src/model/patternRows.ts";

const module = new WebAssembly.Module(readFileSync(findWasm()));
const RATE = 48000;

/** The first index where two renders differ, or -1. As in deepEqual, -0 is not 0 and NaN equals NaN. */
function firstDifference(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (!Object.is(a[i], b[i])) return i;
  return a.length === b.length ? -1 : n;
}

/**
 * Two renders are equal bit for bit. Reports only the first differing sample: deepEqual prints
 * every one, and on a long render that takes all the memory of the machine.
 */
function sameAudio(actual: Float32Array, expected: Float32Array, label = "audio"): void {
  const i = firstDifference(actual, expected);
  if (i >= 0) assert.fail(`${label}: first difference at sample ${i}: ${actual[i]}, expected ${expected[i]} (${actual.length} and ${expected.length} samples)`);
}

test("the audio check finds the first difference, and only that", () => {
  const f = (...v: number[]) => Float32Array.from(v);
  sameAudio(f(0, 1, NaN), f(0, 1, NaN));
  assert.equal(firstDifference(f(1, 2, 3), f(1, 5, 6)), 1);
  assert.equal(firstDifference(f(0), f(-0)), 0);
  assert.equal(firstDifference(f(1), f(1, 2)), 1);
  assert.throws(() => sameAudio(f(1, 2, 3), f(1, 5, 6), "left"), { message: "left: first difference at sample 1: 2, expected 5 (3 and 3 samples)" });
});

test("wasm has no imports and the expected exports", () => {
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const names = WebAssembly.Module.exports(module).map((e) => e.name);
  for (const n of ["memory", "dt_init", "dt_load_song", "dt_process", "dt_status", "dt_status_ack", "dt_set_live", "dt_preview_on"]) {
    assert.ok(names.includes(n), `missing export ${n}`);
  }
});

test("demo renders with sound and no non-finite samples", () => {
  const s = testSong();
  const r = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: 8 * 64, tailSeconds: 4 });
  const st = analyse(r.left, r.right);
  assert.equal(st.nonFinite, 0);
  assert.ok(st.peak > 0.05 && st.peak <= 1.0, `peak ${st.peak}`);
  assert.ok(Math.abs(st.dcOffset) < 0.01, `dc ${st.dcOffset}`);
});

test("rendering is deterministic", () => {
  const s = testSong();
  const blob = encodeSong(s);
  const opts = { sampleRate: RATE, bpm: s.bpm, rows: 1 * 64, tailSeconds: 0.5 };
  const a = renderOffline(module, blob.slice(0), opts);
  const b = renderOffline(module, blob.slice(0), opts);
  sameAudio(a.left, b.left, "left");
  sameAudio(a.right, b.right, "right");
});

test("output is identical for any block partition, through the JS wrapper", () => {
  const blob = encodeSong(testSong());
  const frames = RATE * 3;
  const run = (sizes: number[]) => {
    const eng = new EngineInstance(module, RATE);
    assert.equal(eng.load(blob, LOAD_MODE.replace, 1), 0);
    eng.ex.dt_play(1, 0);
    const l = new Float32Array(frames), r = new Float32Array(frames);
    let off = 0, i = 0;
    while (off < frames) {
      const n = Math.min(sizes[i++ % sizes.length], frames - off);
      eng.render(l, r, off, n);
      off += n;
    }
    return l;
  };
  sameAudio(run([128]), run([1, 37, 128, 64, 3, 100]));
});

test("memory does not grow after init, across loads and rendering", () => {
  const eng = new EngineInstance(module, RATE);
  const before = eng.ex.memory.buffer.byteLength;
  const s = testSong();
  const l = new Float32Array(RATE), r = new Float32Array(RATE);
  for (let i = 0; i < 20; i++) {
    s.patterns[1].cells[cellIndex(i, 4, 16)].note = 50 + i;
    assert.equal(eng.load(encodeSong(s), i === 0 ? LOAD_MODE.replace : LOAD_MODE.edit, i + 1), 0);
    if (i === 0) eng.ex.dt_play(0, 0);
    eng.render(l, r, 0, 2048);
  }
  assert.equal(eng.ex.memory.buffer.byteLength, before);
  eng.refresh();
  assert.equal(eng.status[STATUS.appliedRevision], 20);
});

test("malformed blobs are rejected and leave the song intact", () => {
  const eng = new EngineInstance(module, RATE);
  const demo = testSong();
  const good = encodeSong(demo);
  assert.equal(eng.load(good, LOAD_MODE.replace, 1), 0);
  const bad = new Uint8Array(good.slice(0));
  bad[0] = 0x58; // magic
  assert.ok(eng.load(bad, LOAD_MODE.edit, 2) < 0);
  const badCell = new Uint8Array(good.slice(0));
  const pat0 = BLOB.ordersOffset + Math.ceil((demo.order.length * 2) / 4) * 4;
  badCell[pat0 + 4] = 150; // invalid probability
  assert.ok(eng.load(badCell, LOAD_MODE.edit, 3) < 0);
  eng.refresh();
  assert.equal(eng.status[STATUS.appliedRevision], 1);
});

test("live override and release do not break output", () => {
  const eng = new EngineInstance(module, RATE);
  eng.load(encodeSong(testSong()), LOAD_MODE.replace, 1);
  eng.ex.dt_play(1, 0);
  const l = new Float32Array(RATE), r = new Float32Array(RATE);
  eng.render(l, r, 0, RATE / 2);
  eng.ex.dt_set_live(channelId(4, CH.delaySend), 1); // stab delay send
  eng.ex.dt_set_live(2, 1.1); // delay feedback max
  eng.render(l, r, 0, RATE);
  eng.ex.dt_set_live(2, NaN);
  eng.ex.dt_set_live(channelId(4, CH.delaySend), NaN);
  eng.render(l, r, 0, RATE);
  assert.equal(analyse(l, r).nonFinite, 0);
});

test("a sanitised song with hostile values is accepted by the engine", async () => {
  const { parseSong, serialiseSong } = await import("../web/src/model/song.ts");
  const raw = JSON.parse(serialiseSong(testSong()));
  raw.globals = raw.globals.map(() => 1e9);
  raw.channels[0].params = raw.channels[0].params.map(() => -5);
  raw.instruments[0].params = raw.instruments[0].params.map(() => 1e9);
  raw.swing = 0.9;
  raw.ticksPerRow = 0;
  const s = parseSong(JSON.stringify(raw));
  const eng = new EngineInstance(module, RATE);
  assert.equal(eng.load(encodeSong(s), LOAD_MODE.replace, 1), 0);
});

// ---------------------------------------------------------------- automation lanes (blob v2)

/** The demo's main pattern on its own, with a master-gain lane. */
function gainLaneSong(points: Record<number, number>, interp: 0 | 1): Song {
  const s = testSong();
  s.order = [1];
  const lane = newLane(globalId(G.masterGain));
  lane.interp = interp;
  for (const [row, n] of Object.entries(points)) lane.points[Number(row)] = n;
  s.patterns[1].lanes = [lane];
  // Start from silence, so the 20 ms gain smoothing does not leak sound before the first point.
  s.globals[G.masterGain] = 0;
  return s;
}

function quarterRms(s: Song): number[] {
  const r = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: 1 * 64, tailSeconds: 0 });
  const q = Math.floor(r.left.length / 4);
  return [0, 1, 2, 3].map((i) => analyse(r.left, r.right, i * q, (i + 1) * q).rms);
}

test("a linear lane ramps master gain across the pattern", () => {
  const [first, , , last] = quarterRms(gainLaneSong({ 0: 0, 63: 0.6 }, 1));
  assert.ok(last > 4 * first, `first ${first}, last ${last}`);
});

test("a step lane holds its value until the next point", () => {
  const [a, b, c, d] = quarterRms(gainLaneSong({ 0: 0, 32: 0.4 }, 0));
  assert.ok(a < 0.002 && b < 0.002, `silent half ${a} ${b}`);
  assert.ok(c > 0.01 && d > 0.01, `loud half ${c} ${d}`);
});

test("lane ramps are identical for any block partition", () => {
  const s = gainLaneSong({ 0: 0.1, 20: 0.7, 63: 0.2 }, 1);
  const cutoff = newLane(channelId(4, CHANNEL_PARAMS.find((p) => p.key === "cutoff")!.index));
  cutoff.points[0] = 0.2;
  cutoff.points[40] = 0.9;
  s.patterns[1].lanes.push(cutoff);
  const blob = encodeSong(s);
  const frames = RATE * 4;
  const run = (sizes: number[]) => {
    const eng = new EngineInstance(module, RATE);
    assert.equal(eng.load(blob, LOAD_MODE.replace, 1), 0);
    eng.ex.dt_play(0, 0);
    const l = new Float32Array(frames), r = new Float32Array(frames);
    for (let off = 0, i = 0; off < frames; ) {
      const n = Math.min(sizes[i++ % sizes.length], frames - off);
      eng.render(l, r, off, n);
      off += n;
    }
    return l;
  };
  sameAudio(run([128]), run([1, 37, 128, 64, 3, 100]));
});

// ---------------------------------------------------------------- live batches (M9 slice 1)

test("a live batch equals the same writes as single calls, and changes the output", () => {
  const s = testSong();
  s.order = [6];
  const blob = encodeSong(s);
  const start = () => {
    const eng = new EngineInstance(module, RATE);
    assert.equal(eng.load(blob, LOAD_MODE.replace, 1), 0);
    eng.ex.dt_play(0, 0);
    return eng;
  };
  const run = (eng: EngineInstance) => {
    const l = new Float32Array(RATE), r = new Float32Array(RATE);
    for (let i = 0; i < RATE; i += 128) eng.render(l, r, i, Math.min(128, RATE - i));
    return l;
  };
  const [batch, single, untouched] = [start(), start(), start()];
  for (const eng of [batch, single, untouched]) run(eng);
  const pairs: [number, number][] = [
    [globalId(G.delayFeedback), 0.9], [channelId(4, CH.cutoff), 500], [globalId(G.reverbReturn), 1.4], [globalId(G.delayFeedback), 0.95],
  ];
  batch.liveBatch(pairs.flat());
  for (const [id, v] of pairs) single.ex.dt_set_live(id, v);
  const a = run(batch), b = run(single), c = run(untouched);
  sameAudio(a, b);
  assert.notEqual(firstDifference(a, c), -1, "the writes change the output");
});

test("a released live override hands the param back to its moving lane", () => {
  const s = gainLaneSong({ 0: 0.1, 63: 0.6 }, 1);
  const blob = encodeSong(s);
  const frames = Math.round(songSeconds(s.bpm, 64) * RATE);
  const run = (override: boolean) => {
    const eng = new EngineInstance(module, RATE);
    assert.equal(eng.load(blob, LOAD_MODE.replace, 1), 0);
    eng.ex.dt_play(0, 0);
    const l = new Float32Array(frames), r = new Float32Array(frames);
    if (override) eng.liveBatch([globalId(G.masterGain), 1.5]);
    for (let i = 0; i < frames; i += 128) {
      if (override && i === Math.floor(frames / 2 / 128) * 128) eng.liveBatch([globalId(G.masterGain), NaN]);
      eng.render(l, r, i, Math.min(128, frames - i));
    }
    return { l, r };
  };
  const held = run(true), lane = run(false);
  const q = Math.floor(frames / 4);
  const firstHeld = analyse(held.l, held.r, 0, q).rms, firstLane = analyse(lane.l, lane.r, 0, q).rms;
  assert.ok(firstHeld > 3 * firstLane, "the override masked the lane");
  const db = 20 * Math.log10(analyse(held.l, held.r, 3 * q, frames).rms / analyse(lane.l, lane.r, 3 * q, frames).rms);
  assert.ok(Math.abs(db) < 0.01, `last quarter differs by ${db.toFixed(4)} dB`);
});

test("previews render to an exact length with sound, and start on time whatever the latency", () => {
  const song = testSong();
  const onset = (globals: Partial<Record<"limiterEnabled" | "driveOversampling", number>>) => {
    const s = structuredClone(song);
    for (const [k, v] of Object.entries(globals)) s.globals[G[k as keyof typeof G]] = v;
    const p = buildPreviewSong(s, { channel: s.channels[4], instrument: s.instruments[4]!, note: 53, chord: makeChord(8, 0) });
    const seconds = previewSeconds(p.bpm, p.swing);
    const out = renderPreview(module, encodeSong(p), {
      sampleRate: RATE, seconds, latencyFrames: expectedLatencyFrames(p.globals, RATE), fadeSeconds: PREVIEW_FADE_SECONDS,
    });
    assert.equal(out.left.length, Math.round(seconds * RATE));
    const st = analyse(out.left, out.right);
    assert.equal(st.nonFinite, 0);
    assert.ok(st.rms > 1e-3, "the stab preview sounds");
    assert.ok(Math.abs(out.left[out.left.length - 1]) < 1e-6, "it ends faded");
    return out.left.findIndex((x) => Math.abs(x) > 1e-4);
  };
  const plain = onset({ limiterEnabled: 0, driveOversampling: 0 });
  for (const g of [{ limiterEnabled: 1, driveOversampling: 0 }, { limiterEnabled: 0, driveOversampling: 1 }, { limiterEnabled: 1, driveOversampling: 1 }]) {
    assert.ok(Math.abs(onset(g) - plain) <= 2, `onset moved with ${JSON.stringify(g)}`);
  }
});

for (const demo of DEMOS) {
  test(`${demo.name} renders with sound in every section, under the limiter's ceiling`, async () => {
    const { song: s, samples } = await loadDemo(demo.key);
    assert.equal(samples.length, s.samples.length, "the set holds every sample");
    // Six order entries, spread over the song. The song lanes move with their entries.
    const entries = [0, 1, 2, 3, 4, 5].map((i) => Math.floor(((i + 0.5) * s.order.length) / 6));
    s.order = entries.map((e) => s.order[e]);
    s.songLanes = remapEntries(s.songLanes, (e) => (entries.includes(e) ? entries.indexOf(e) : null));
    const r = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: songRows(s), tailSeconds: 0, samples });
    const per = r.left.length / s.order.length;
    const ceiling = 10 ** (s.globals[G.limiterCeilingDb] / 20);
    for (let i = 0; i < s.order.length; i++) {
      const st = analyse(r.left, r.right, Math.floor(i * per), Math.floor((i + 1) * per));
      assert.equal(st.nonFinite, 0);
      assert.ok(st.rms > 1e-3, `entry ${entries[i]} is silent`);
      assert.ok(st.peak <= ceiling + 1e-6, `entry ${entries[i]} peaks at ${st.peak}`);
    }
  });
  test(`${demo.name}: its set holds the song that tracks/${demo.key}.ts makes`, async () => {
    const { song } = await loadDemo(demo.key), { make } = (await import(`../tracks/${demo.key}.ts`)) as { make: () => Song };
    assert.equal(serialiseSong(song), serialiseSong(sanitiseSong(make())));
  });
}

test("channel 16 plays, meters and takes live moves", () => {
  const s = testSong();
  s.order = [6];
  // Move the kick from channel 1 to channel 16.
  s.channels[15] = { ...structuredClone(s.channels[0]), name: "kick 16" };
  s.channels[0].params[CH.mute] = 1;
  for (const p of s.patterns) for (let row = 0; row < 64; row++) {
    p.cells[cellIndex(row, 15, 16)] = { ...p.cells[cellIndex(row, 0, 16)] };
  }
  const eng = new EngineInstance(module, RATE);
  assert.equal(eng.load(encodeSong(s), LOAD_MODE.replace, 1), 0);
  eng.ex.dt_play(0, 0);
  const l = new Float32Array(RATE), r = new Float32Array(RATE);
  let peak16 = 0, peak1 = 0;
  for (let i = 0; i < RATE; i += 128) {
    eng.render(l, r, i, 128);
    eng.refresh();
    peak16 = Math.max(peak16, eng.statusF[STATUS.channelPeak0 + 15]);
    peak1 = Math.max(peak1, eng.statusF[STATUS.channelPeak0]);
    eng.ex.dt_status_ack();
  }
  assert.ok(peak16 > 0.05, `channel 16 peak ${peak16}`);
  assert.equal(peak1, 0, "the muted channel 1 stays silent");
  // A live move on channel 16's volume silences it.
  eng.liveBatch([channelId(15, CH.volume), 0]);
  for (let i = 0; i < RATE / 4; i += 128) eng.render(l, r, i, 128);
  eng.refresh();
  eng.ex.dt_status_ack();
  eng.render(l, r, 0, 128);
  eng.refresh();
  assert.ok(eng.statusF[STATUS.channelPeak0 + 15] < 1e-3, "live volume 0 reached channel 16");
});

/** Deep Station's pattern 6 with the kick copied from channel 1 onto `chs` of a song with `n` channels, and channel 1 muted. */
function kickOn(n: number, chs: number[]): Song {
  const s = testSong();
  s.order = [6];
  while (s.channels.length < n) addChannel(s);
  s.channels[0].params[CH.mute] = 1;
  for (const ch of chs) {
    s.channels[ch] = { ...structuredClone(s.channels[0]), name: `kick ${ch + 1}` };
    s.channels[ch].params[CH.mute] = 0;
    for (const p of s.patterns) for (let row = 0; row < 64; row++) p.cells[cellIndex(row, ch, n)] = { ...p.cells[cellIndex(row, 0, n)] };
  }
  return s;
}

test("songs of 1 to 64 channels load, and the status reports their count", () => {
  const eng = new EngineInstance(module, RATE);
  let rev = 0;
  for (const n of [1, 15, 16, 17, 31, 32, 33, 63, 64]) {
    const s = testSong();
    while (s.channels.length > n) removeChannel(s, s.channels.length - 1);
    while (s.channels.length < n) addChannel(s);
    assert.equal(eng.load(encodeSong(s), LOAD_MODE.replace, ++rev), 0, `N=${n}`);
    eng.ex.dt_play(0, 0);
    eng.render(new Float32Array(128), new Float32Array(128), 0, 128);
    eng.refresh();
    assert.equal(eng.status[STATUS.channelCount], n);
    assert.equal(eng.status[STATUS.appliedRevision], rev);
  }
});

test("channels 32, 33 and 64 play, meter and set their trigger bits", () => {
  const s = kickOn(64, [31, 32, 63]);
  const eng = new EngineInstance(module, RATE);
  assert.equal(eng.load(encodeSong(s), LOAD_MODE.replace, 1), 0);
  eng.ex.dt_play(0, 0);
  const l = new Float32Array(RATE / 2), r = new Float32Array(RATE / 2);
  const peaks = new Float32Array(64);
  let lo = 0, hi = 0;
  for (let i = 0; i < l.length; i += 128) {
    eng.render(l, r, i, 128);
    eng.refresh();
    for (let ch = 0; ch < 64; ch++) peaks[ch] = Math.max(peaks[ch], eng.statusF[STATUS.channelPeak0 + ch]);
    lo |= eng.status[STATUS.trigBitsLo];
    hi |= eng.status[STATUS.trigBitsHi];
    eng.ex.dt_status_ack();
  }
  for (const ch of [31, 32, 63]) assert.ok(peaks[ch] > 0.05, `channel ${ch + 1} peak ${peaks[ch]}`);
  assert.ok((lo >>> 31) & 1, "bit 31: channel 32");
  assert.equal(hi & 1, 1, "high bit 0: channel 33");
  assert.ok((hi >>> 31) & 1, "high bit 31: channel 64");
  assert.equal(peaks[0], 0, "the muted channel 1 stays silent");
  // An edit load may not change the count. A replace load may, and the removed channels fall silent.
  const small = kickOn(16, [15]);
  assert.equal(eng.load(encodeSong(small), LOAD_MODE.edit, 2), ERR.badHeader);
  eng.refresh();
  assert.equal(eng.status[STATUS.channelCount], 64, "a rejected load keeps the count");
  assert.equal(eng.load(encodeSong(small), LOAD_MODE.replace, 3), 0);
  eng.ex.dt_play(0, 0);
  eng.ex.dt_status_ack();
  for (let i = 0; i < l.length; i += 128) eng.render(l, r, i, 128);
  eng.refresh();
  assert.equal(eng.status[STATUS.channelCount], 16);
  assert.equal(eng.status[STATUS.trigBitsHi], 0);
  for (let ch = 16; ch < 64; ch++) assert.equal(eng.statusF[STATUS.channelPeak0 + ch], 0, `channel ${ch + 1} is gone`);
});

test("a song lane ramps master gain exactly across two occurrences of one pattern", () => {
  const s = testSong();
  s.order = [1, 1];
  // A linear signal path after the master gain: no glue, drive or limiter.
  Object.assign(s.globals, { [G.glueEnabled]: 0, [G.masterDrive]: 0, [G.limiterEnabled]: 0, [G.masterGain]: 1 });
  const flat = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: 2 * 64, tailSeconds: 0 });
  // Gain from 0 at position 0 to 1 at position 127 (the param runs 0 to 2, so 1 is n = 0.5).
  s.songLanes = [{ target: globalId(G.masterGain), interp: 1, points: [{ pos: 0, value: 0 }, { pos: 127, value: 0.5 }] }];
  const ramp = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: 2 * 64, tailSeconds: 0 });
  const rowFrames = (RATE * 60) / (s.bpm * 4);
  const win = Math.round(RATE * 0.05);
  for (const pos of [16, 48, 63, 64, 80, 112]) {
    const mid = Math.round((pos + 0.5) * rowFrames);
    const a = analyse(ramp.left, ramp.right, mid - win, mid + win).rms;
    const b = analyse(flat.left, flat.right, mid - win, mid + win).rms;
    if (b < 1e-3) continue; // too quiet to measure a ratio
    const want = (pos + 0.5) / 127;
    assert.ok(Math.abs(a / b - want) < 0.02, `position ${pos}: gain ${(a / b).toFixed(4)}, expected ${want.toFixed(4)}`);
  }
});

test("a chased start prepares in silence, launches, and plays mid-ramp at the ramp's level", () => {
  const s = testSong();
  s.order = [1, 1];
  Object.assign(s.globals, { [G.glueEnabled]: 0, [G.masterDrive]: 0, [G.limiterEnabled]: 0, [G.masterGain]: 2 });
  // Gain 0 at position 0 to 1 at position 127. Unchased, entry 1 would play at the base gain (2).
  s.songLanes = [{ target: globalId(G.masterGain), interp: 1, points: [{ pos: 0, value: 0 }, { pos: 127, value: 0.5 }] }];
  const blob = encodeSong(s);
  const rowFrames = (RATE * 60) / (s.bpm * 4);
  const run = (chased: boolean) => {
    const eng = new EngineInstance(module, RATE);
    assert.equal(eng.load(blob, LOAD_MODE.replace, 1), 0);
    if (chased) assert.equal(eng.ex.dt_play_chased(1, 0, 7), 0);
    else eng.ex.dt_play(1, 0);
    const l = new Float32Array(128), r = new Float32Array(128);
    const outL: number[] = [], outR: number[] = [];
    let preparing = 0, launchedAt = -1;
    for (let block = 0; block < 400; block++) {
      eng.render(l, r, 0, 128);
      eng.refresh();
      if (chased && eng.status[STATUS.chaseState] === 1) {
        preparing++;
        assert.ok(l.every((x) => x === 0) && r.every((x) => x === 0), "silent while preparing");
        continue;
      }
      if (launchedAt < 0) launchedAt = block;
      outL.push(...l); outR.push(...r);
      if (outL.length > rowFrames * 8) break;
    }
    if (chased) {
      assert.equal(eng.status[STATUS.chaseState], 2);
      assert.equal(eng.status[STATUS.chaseGeneration], 7);
      assert.deepEqual([eng.status[STATUS.chaseOrderIndex], eng.status[STATUS.chaseRow]], [1, 0]);
    }
    return { l: Float32Array.from(outL), r: Float32Array.from(outR), preparing };
  };
  const chased = run(true), plain = run(false);
  // The 64-row prefix fits one preparation call at 256 rows per call, then the launch.
  assert.equal(chased.preparing, 1);
  // Over the first eight rows the ramp runs from 64/127 to 72/127 of unit gain, against 2 unchased.
  const ratio = analyse(chased.l, chased.r, 0, Math.round(rowFrames * 8)).rms / analyse(plain.l, plain.r, 0, Math.round(rowFrames * 8)).rms;
  const want = ((64 + 72) / 2 / 127) / 2;
  assert.ok(Math.abs(ratio - want) < 0.03, `chased level ${ratio.toFixed(3)} of unchased, expected ${want.toFixed(3)}`);
});

test("note chase: a start at bar 100 restores a pad and a tone held from 35 and 12 bars before, an unchased start does not", () => {
  // Bar 100 is order entry 24, row 48. The pad is struck at bar 65 (entry 16), and the tone at bar 88 (entry 21, row 48).
  const PAD = 1, TONE = 2, base = testSong(), rowFrames = (RATE * 60) / (base.bpm * 4), n = base.channels.length;
  base.patterns = ["empty", "pad", "tone"].map((name) => newPattern(name, n));
  base.patterns[1].cells[cellIndex(0, PAD, n)] = { ...emptyCell(), note: 52, inst: 5 };
  base.patterns[2].cells[cellIndex(48, TONE, n)] = { ...emptyCell(), note: 70, inst: 4 };
  base.order = Array.from({ length: 28 }, (_, i) => (i === 16 ? 1 : i === 21 ? 2 : 0));
  base.songLanes = [];
  for (const slot of [4, 3]) { const type = INSTRUMENT_TYPES.find((x) => x.id === base.instruments[slot]!.type)!; base.instruments[slot]!.params[type.params.find((x) => x.key === "sustain")!.index] = 0.8; }
  const run = (ch: number, mode: "chased" | "plain" | "off") => {
    const song = cloneSong(base);
    song.channels.forEach((c, i) => (c.params[CH.mute] = i === ch ? 0 : 1));
    if (mode === "off") song.globals[G.noteChase] = 0;
    const eng = new EngineInstance(module, RATE);
    assert.equal(eng.load(encodeSong(song), LOAD_MODE.replace, 1), 0);
    if (mode === "plain") eng.ex.dt_play(24, 48);
    else assert.equal(eng.ex.dt_play_chased(24, 48, 5), 0);
    const l = new Float32Array(128), r = new Float32Array(128);
    const outL: number[] = [], outR: number[] = [];
    for (let block = 0; block < 2000 && outL.length < rowFrames * 16; block++) {
      eng.render(l, r, 0, 128);
      eng.refresh();
      if (mode !== "plain" && eng.status[STATUS.chaseState] === 1) continue;
      outL.push(...l); outR.push(...r);
    }
    // The second half of the first bar, after the fresh attacks have risen.
    return analyse(Float32Array.from(outL), Float32Array.from(outR), Math.round(rowFrames * 8), outL.length).rms;
  };
  for (const [ch, name] of [[PAD, "pad"], [TONE, "tone"]] as const) {
    const chased = run(ch, "chased"), plain = run(ch, "plain"), off = run(ch, "off");
    assert.ok(chased > 1e-4, `${name} chased ${chased}`);
    assert.ok(plain < 1e-6, `${name} unchased ${plain}`);
    assert.ok(off < 1e-6, `${name} with note chase off ${off}`);
  }
});

test("a chased start with preroll begins with the delay tail of a hit before it", () => {
  // One rim hit at row 56 of entry 0, into a long delay. The start point is entry 1, row 0.
  const s = testSong();
  s.patterns = [newPattern("a", 16)];
  s.order = [0, 0];
  s.songLanes = [];
  for (const c of s.channels) c.params[CH.mute] = 1;
  s.channels[2].params[CH.mute] = 0;
  s.channels[2].params[CH.delaySend] = 1;
  s.channels[2].params[CH.reverbSend] = 0;
  Object.assign(s.globals, { [G.delayFeedback]: 0.7, [G.delayDivision]: 2, [G.reverbReturn]: 0, [G.limiterEnabled]: 0 });
  s.patterns[0].cells[cellIndex(56, 2, 16)] = { ...s.patterns[0].cells[cellIndex(56, 2, 16)], note: 62, inst: 3, vol: 64 };
  const blob = encodeSong(s);
  const after = (prerollRows: number) => {
    const eng = new EngineInstance(module, RATE);
    assert.equal(eng.load(blob, LOAD_MODE.replace, 1), 0);
    assert.equal(eng.ex.dt_play_chased_preroll(1, 0, 3, prerollRows), 0);
    const l = new Float32Array(128), r = new Float32Array(128);
    for (let i = 0; i < 4000; i++) {
      eng.render(l, r, 0, 128);
      eng.refresh();
      if (eng.status[STATUS.chaseState] === 2) break;
      assert.ok(l.every((x) => x === 0), "silent while preparing");
    }
    assert.equal(eng.status[STATUS.chaseState], 2);
    assert.equal(eng.status[STATUS.chasePrerollRemaining], 0);
    // The first half second after launch: rows 0 to 3 of entry 1 have no notes of their own.
    // The launching callback already carries audible output: keep it, so the boundary is tested too.
    const n = Math.round(RATE * 0.5), outL = new Float32Array(n), outR = new Float32Array(n);
    outL.set(l); outR.set(r);
    for (let i = 128; i < n; i += 128) eng.render(outL, outR, i, Math.min(128, n - i));
    const jump = Math.max(...Array.from(outL.subarray(1, 256), (x, i) => Math.abs(x - outL[i])));
    assert.ok(jump < 0.5, `no click at the launch boundary: largest step ${jump}`);
    return analyse(outL, outR).rms;
  };
  const withTail = after(16), dry = after(0);
  assert.ok(withTail > 1e-3, `echoes after a preroll start: rms ${withTail}`);
  assert.ok(dry < withTail / 30, `a start without preroll is dry: rms ${dry} against ${withTail}`);
});

test("legacy blobs (8 channels) decode, and an 8-channel song renders the same in v6 and v7", () => {
  const s = testSong();
  s.order = [6, 7];
  // A duckSource lane: channel 4, then none, so the legacy re-encoding of its points is exercised.
  // Version 15 points run over 0..64, where 64 is none.
  const duck = newLane(globalId(G.duckSource));
  duck.points[0] = 3 / 64;
  duck.points[32] = 1;
  s.patterns[6].lanes.push(duck);
  const v7 = encodeSong(s);
  const render = (blob: ArrayBuffer) => renderOffline(module, blob, { sampleRate: RATE, bpm: s.bpm, rows: songRows(s), tailSeconds: 1 });
  const a = render(v7), b = render(encodeLegacy(v7, 6));
  sameAudio(b.left, a.left, "left");
  sameAudio(b.right, a.right, "right");
  const eng = new EngineInstance(module, RATE);
  const v1 = encodeLegacy(v7, 1);
  assert.equal(eng.load(v1, LOAD_MODE.replace, 1), 0);
  // A v1 length with a v2 version is rejected, and so is a legacy header claiming 16 channels.
  const bad = new Uint8Array(v1.slice(0));
  new DataView(bad.buffer).setUint16(4, 2, true);
  assert.ok(eng.load(bad.buffer, LOAD_MODE.edit, 2) < 0);
  const wide = new Uint8Array(encodeLegacy(v7, 6));
  wide[12] = 16;
  assert.equal(eng.load(wide.buffer, LOAD_MODE.edit, 3), ERR.badHeader);
  // Loads alternate between layouts into the reused banks.
  assert.equal(eng.load(v7, LOAD_MODE.edit, 4), 0);
  assert.equal(eng.load(encodeLegacy(v7, 6), LOAD_MODE.edit, 5), 0);
  assert.equal(eng.load(v7, LOAD_MODE.edit, 6), 0);
});

/** A blob as a version 17 file of the same song: the version and byte 15 differ, and there are no pattern lengths. */
function asVersion17(blob: ArrayBuffer): ArrayBuffer {
  const full = new Uint8Array(blob), v = new DataView(blob);
  const at = blobLayout(full[12], v.getUint16(18, true), full[15], v.getUint16(16, true));
  const b = new Uint8Array([...full.subarray(0, at.lengths), ...full.subarray(at.cells)]);
  new DataView(b.buffer).setUint32(8, b.length, true);
  assert.equal(b[15], 16);
  b[4] = 17;
  b[15] = 0;
  return b.buffer;
}

test("a version 17 blob and its version 18 form render the same, and swap in an edit load", () => {
  const s = testSong();
  s.order = [6];
  const blob = encodeSong(s);
  const opts = { sampleRate: RATE, bpm: s.bpm, rows: 1 * 64, tailSeconds: 0.5 };
  const a = renderOffline(module, blob.slice(0), opts), b = renderOffline(module, asVersion17(blob), opts);
  sameAudio(b.left, a.left, "left");
  sameAudio(b.right, a.right, "right");
  const eng = new EngineInstance(module, RATE);
  assert.equal(eng.load(asVersion17(blob), LOAD_MODE.replace, 1), 0);
  assert.equal(eng.load(blob, LOAD_MODE.edit, 2), 0);
  assert.equal(eng.load(asVersion17(blob), LOAD_MODE.edit, 3), 0);
});

test("a song of 64 slots plays them all, and adding, moving and removing slots keeps its instruments", () => {
  const base = testSong();
  base.order = [6];
  const render = (s: Song) => renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: 1 * 64, tailSeconds: 0.5 });
  const a = render(base);
  const same = (s: Song, want: typeof a, why: string) => { const r = render(s); sameAudio(r.left, want.left, `${why}, left`); sameAudio(r.right, want.right, `${why}, right`); };
  const s = cloneSong(base);
  while (s.instruments.length < 64) addInstrument(s);
  same(s, a, "48 empty slots");
  // Every used slot goes past 16, so every note and default names a high slot. The slot number is
  // part of a voice's random seed, so the noise differs and only the level can be compared.
  for (let k = 0; k < 16; k++) moveInstrument(s, 1, 64);
  assert.ok(s.instruments.slice(0, 48).every((i) => i === null));
  const high = render(s);
  for (const side of ["left", "right"] as const) {
    const level = 20 * Math.log10(analyse(high[side], high[side]).rms / analyse(a[side], a[side]).rms);
    assert.ok(Math.abs(level) < 0.1, `slots 49 to 64, ${side}: ${level} dB`);
  }
  same(parseSong(serialiseSong(s)), high, "through JSON");
  while (s.instruments.length > 16) removeInstrument(s, 1);
  same(s, a, "back to 16");
});

test("the engine takes instrument counts and references within range, and a count change only as a replace", () => {
  const song = (m: number) => {
    const s = testSong();
    while (s.instruments.length < m) addInstrument(s);
    while (s.instruments.length > m) removeInstrument(s, s.instruments.length);
    s.patterns[0].cells[0] = { ...emptyCell(), note: 60, inst: m };
    s.channels[0].params[CH.defaultInstrument] = m;
    return s;
  };
  const eng = new EngineInstance(module, RATE);
  let rev = 0;
  for (const m of [1, 16, 17, 64]) {
    const s = song(m), blob = encodeSong(s);
    assert.equal(eng.load(blob, LOAD_MODE.replace, ++rev), 0, `M=${m}`);
    const applied = rev;
    assert.equal(eng.load(blob, LOAD_MODE.edit, ++rev), 0, `M=${m} edit`);
    const other = encodeSong(song(m === 64 ? 63 : m + 1));
    assert.equal(eng.load(other, LOAD_MODE.edit, ++rev), ERR.badHeader, `M=${m}: a count change is not an edit`);
    const at = blobLayout(16, s.order.length, m, s.patterns.length);
    const corrupt = (f: (b: Uint8Array, v: DataView) => void) => {
      const b = new Uint8Array(blob.slice(0));
      f(b, new DataView(b.buffer));
      return eng.load(b.buffer, LOAD_MODE.replace, ++rev);
    };
    for (const bad of [0, 65, 255]) assert.equal(corrupt((b) => { b[15] = bad; }), ERR.badHeader, `M=${m}: byte 15 = ${bad}`);
    assert.equal(corrupt((b) => { b[at.cells + 1] = m + 1; }), ERR.badCell, `M=${m}: a cell above M`);
    assert.equal(corrupt((_, v) => v.setFloat32(BLOB.channelParamsOffset + CH.defaultInstrument * 4, m + 1, true)), ERR.badEnum, `M=${m}: a default above M`);
    if (m !== 16) assert.ok(corrupt((b) => { b[15] = 16; }) < 0, `M=${m}: the length must fit the count`);
    assert.equal(corrupt((b) => { b[4] = 17; }), ERR.badHeader, "version 17 holds 0 in byte 15");
    eng.refresh();
    assert.equal(eng.status[STATUS.appliedRevision], applied + 1, "the rejected loads changed nothing");
  }
});

test("invalid lane records are rejected with badLane", () => {
  const s = testSong();
  s.patterns[0].lanes = [newLane(globalId(G.delayFeedback)), newLane(globalId(G.delayLp))];
  const good = new Uint8Array(encodeSong(s));
  // v13: after the cells, a u16 lane count per pattern padded to 4 bytes, then the active
  // records, pattern-major. Pattern 0's two records come first.
  const align4 = (n: number) => Math.ceil(n / 4) * 4;
  const cellsEnd = blobLayout(16, s.order.length, 16, s.patterns.length).cells + s.patterns.length * 64 * 16 * BLOB.cellSize;
  assert.equal(new DataView(good.buffer).getUint16(cellsEnd, true), 2);
  const lanesOff = cellsEnd + align4(s.patterns.length * 2);
  const eng = new EngineInstance(module, RATE);
  assert.equal(eng.load(good.slice().buffer, LOAD_MODE.replace, 1), 0);
  const corrupt = (f: (v: DataView) => void) => {
    const b = good.slice();
    f(new DataView(b.buffer));
    return eng.load(b.buffer, LOAD_MODE.edit, 2);
  };
  const rec1 = lanesOff + BLOB.laneRecordSize;
  assert.equal(corrupt((v) => v.setUint8(lanesOff + 3, 1)), ERR.badLane, "reserved byte");
  assert.equal(corrupt((v) => v.setUint8(lanesOff + 2, 2)), ERR.badLane, "interp value");
  assert.equal(corrupt((v) => v.setUint16(rec1, globalId(G.delayFeedback), true)), ERR.badLane, "duplicate target");
  assert.equal(corrupt((v) => { v.setUint16(lanesOff, globalId(G.delayDivision), true); v.setUint8(lanesOff + 2, 1); }), ERR.badLane, "linear enum");
  assert.equal(corrupt((v) => v.setUint16(lanesOff, 1024, true)), ERR.badLane, "instrument target");
  assert.equal(corrupt((v) => v.setUint16(lanesOff, 12288, true)), ERR.badLane, "instrument target in the bank of slots 17 to 64");
  assert.equal(corrupt((v) => v.setUint16(lanesOff, channelId(0, CHANNEL_PARAMS.find((p) => p.key === "mute")!.index), true)), ERR.badLane, "toggle target");
  assert.equal(corrupt((v) => v.setUint16(rec1, BLOB.laneUnused, true)), ERR.badLane, "a counted record marked unused");
  assert.equal(corrupt((v) => v.setUint16(cellsEnd, 65, true)), ERR.badLane, "more lanes than the limit");
  eng.refresh();
  assert.equal(eng.status[STATUS.appliedRevision], 1);
});

test("the demo's noise bed is continuous: no dips when its note retriggers", () => {
  const s = testSong();
  s.channels.forEach((c, i) => { if (i !== 7) c.params[CHANNEL_PARAMS.find((p) => p.key === "mute")!.index] = 1; });
  // Crackle is random events, so its level varies by design. Measure the bed alone.
  s.instruments[5]!.params[INSTRUMENT_TYPES.find((t) => t.key === "atmos")!.params.find((p) => p.key === "crackle")!.index] = 0;
  const orders = 10; // intro passes, groove and build: 9 retriggers
  const r = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: orders * 64, tailSeconds: 0 });
  const win = RATE / 2;
  const levels: number[] = [];
  for (let i = 3 * RATE; i + win <= r.left.length; i += win) levels.push(20 * Math.log10(analyse(r.left, r.right, i, i + win).rms));
  const spread = Math.max(...levels) - Math.min(...levels);
  assert.ok(spread < 2, `noise bed level varies by ${spread.toFixed(2)} dB`);
});

test("the safety limiter holds a hot mix under its ceiling and reports its latency", () => {
  const s = testSong();
  s.order = [6]; // the peak pattern
  s.globals[G.masterGain] *= 2; // 6 dB too hot, whatever the demo's own trim
  s.globals[G.limiterEnabled] = 1;
  s.globals[G.limiterCeilingDb] = -1;
  const r = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: 1 * 64, tailSeconds: 0 });
  const ceiling = 10 ** (-1 / 20);
  const st = analyse(r.left, r.right);
  assert.ok(st.peak <= ceiling + 1e-6, `peak ${st.peak} above ${ceiling}`);
  assert.ok(st.peak > ceiling * 0.9, "the limiter works at the ceiling, not far below it");
  const eng = new EngineInstance(module, RATE);
  assert.equal(eng.load(encodeSong(s), LOAD_MODE.replace, 1), 0);
  eng.render(new Float32Array(128), new Float32Array(128), 0, 128);
  eng.refresh();
  assert.equal(eng.status[STATUS.outputLatencyFrames], Math.ceil(RATE * 0.005));
  s.globals[G.limiterEnabled] = 0;
  const off = new EngineInstance(module, RATE);
  assert.equal(off.load(encodeSong(s), LOAD_MODE.replace, 1), 0);
  off.render(new Float32Array(128), new Float32Array(128), 0, 128);
  off.refresh();
  assert.equal(off.status[STATUS.outputLatencyFrames], 0);
});

test("drive oversampling adds its fixed latency, which the web predicts, and leaves the level alone", () => {
  const s = testSong();
  s.order = [6];
  s.globals[G.masterDrive] = 1;
  for (const c of s.channels) c.params[CH.drive] = 1;
  const render = (os: number) => {
    s.globals[G.driveOversampling] = os;
    return renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: 1 * 64, tailSeconds: 0 });
  };
  const off = render(0), on = render(1);
  const lag = LIMITS.driveOversamplingLatencyFrames;
  const energy = (x: Float32Array, a: number, b: number) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return e; };
  const residual = (shift: number) => {
    let e = 0;
    for (let i = RATE; i < off.left.length - 2 * lag; i++) { const d = on.left[i + shift] - off.left[i]; e += d * d; }
    return e / energy(off.left, RATE, off.left.length - 2 * lag);
  };
  // Aligned by the stated latency, the two renders differ only by the removed aliasing and the filter.
  assert.ok(residual(lag) < 1e-4, `aligned residual ${residual(lag)}, above -40 dB`);
  assert.ok(residual(lag) < residual(lag - 1) && residual(lag) < residual(lag + 1), "the residual is smallest at the stated latency");
  const db = 10 * Math.log10(energy(on.left, RATE + lag, on.left.length) / energy(off.left, RATE, off.left.length - lag));
  assert.ok(Math.abs(db) < 0.5, `level change ${db.toFixed(2)} dB`);
  // During playback, an edit load that flips G54 changes neither the latency nor the audio.
  const block = (eng: EngineInstance, frames: number) => {
    const l = new Float32Array(frames), r = new Float32Array(frames);
    for (let i = 0; i < frames; i += 128) eng.render(l, r, i, Math.min(128, frames - i));
    eng.refresh();
    return l;
  };
  for (const limiter of [0, 1]) for (const os of [0, 1]) {
    s.globals[G.limiterEnabled] = limiter;
    s.globals[G.driveOversampling] = os;
    const label = `limiter ${limiter}, oversampling ${os}`;
    const want = expectedLatencyFrames(s.globals, RATE);
    const [control, edited] = [0, 1].map(() => {
      const eng = new EngineInstance(module, RATE);
      assert.equal(eng.load(encodeSong(s), LOAD_MODE.replace, 1), 0);
      eng.ex.dt_play(0, 0);
      return eng;
    });
    const a0 = block(control, RATE / 2), b0 = block(edited, RATE / 2);
    sameAudio(b0, a0, label);
    assert.ok(a0.some((x) => x !== 0), `${label}: playing`);
    assert.equal(edited.status[STATUS.outputLatencyFrames], want, label);
    const flipped = { ...s, globals: s.globals.slice() };
    flipped.globals[G.driveOversampling] = 1 - os;
    assert.equal(edited.load(encodeSong(flipped), LOAD_MODE.edit, 2), 0);
    const a1 = block(control, RATE / 2), b1 = block(edited, RATE / 2);
    sameAudio(b1, a1, `${label}: an edit load of G54 leaves the audio alone`);
    assert.equal(edited.status[STATUS.outputLatencyFrames], want, `${label}: and the latency`);
  }
});

test("the shaped noise bed: an old v3 song stays on the legacy atmos, and model 1 is wide and continuous", async () => {
  const { INST_TYPE } = await import("../web/src/contract.gen.ts");
  const { emptySong, newInstrument, parseSong, serialiseSong } = await import("../web/src/model/song.ts");
  const atmosSong = (params: Record<string, number>) => {
    const s = emptySong();
    s.instruments[0] = newInstrument(INST_TYPE.atmos, "atmos", { attack: 0.01, ...params });
    s.channels[0].params[CHANNEL_PARAMS.find((p) => p.key === "defaultInstrument")!.index] = 1;
    s.channels[0].params[CHANNEL_PARAMS.find((p) => p.key === "delaySend")!.index] = 0;
    s.channels[0].params[CHANNEL_PARAMS.find((p) => p.key === "reverbSend")!.index] = 0;
    s.patterns[0].cells[cellIndex(0, 0, 16)].note = 60;
    s.patterns[0].cells[cellIndex(0, 0, 16)].inst = 1;
    return s;
  };
  const render = (s: Song) => renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: 120, rows: 1 * 64, tailSeconds: 0 });
  // A v3 file saved before slice 4 holds zeros at atmos 13 to 20. It must render as model 0 does.
  const raw = JSON.parse(serialiseSong(atmosSong({ noiseModel: 0 })));
  raw.instruments[0].params = raw.instruments[0].params.map((v: number, i: number) => (i >= 13 && i <= 20 ? 0 : v));
  const old = render(parseSong(JSON.stringify(raw)));
  const legacy = render(atmosSong({ noiseModel: 0 }));
  sameAudio(old.left, legacy.left, "left");
  // Model 1 at defaults is close in level to model 0, wider, and has no gaps.
  const shaped = render(atmosSong({ noiseModel: 1 }));
  const from = RATE; // skip the attack
  const rms = (x: Float32Array) => Math.sqrt(x.subarray(from).reduce((a, v) => a + v * v, 0) / (x.length - from));
  const db = (a: number, b: number) => 20 * Math.log10(a / b);
  const both = (r: { left: Float32Array; right: Float32Array }) => Math.hypot(rms(r.left), rms(r.right));
  assert.ok(Math.abs(db(both(shaped), both(legacy))) < 3, `model 1 is ${db(both(shaped), both(legacy)).toFixed(1)} dB from model 0`);
  const side = (r: { left: Float32Array; right: Float32Array }) => rms(r.left.map((v, i) => (v - r.right[i]) / 2));
  const mid = (r: { left: Float32Array; right: Float32Array }) => rms(r.left.map((v, i) => (v + r.right[i]) / 2));
  assert.ok(db(side(shaped), mid(shaped)) > db(side(legacy), mid(legacy)), "the shaped bed is wider");
  const w = RATE / 20;
  let lo = Infinity;
  for (let i = from; i + w <= shaped.left.length; i += w) lo = Math.min(lo, analyse(shaped.left, shaped.right, i, i + w).rms);
  const all = analyse(shaped.left, shaped.right, from, shaped.left.length).rms;
  assert.ok(db(lo, all) > -6, `a 50 ms window drops ${db(lo, all).toFixed(1)} dB`);
});

/**
 * One piece of music written twice: in patterns of the lengths given, and packed into whole patterns.
 * It has a note on many rows, a gate, a slide, a synced LFO, swing, and a song lane that ramps over the
 * whole of it, with a hidden note and a hidden lane point past the end of every short pattern.
 */
function shortAndWhole(lengths: number[]) {
  const total = lengths.reduce((a, b) => a + b, 0);
  assert.equal(total % 64, 0);
  const blank = () => { const s = testSong(); s.swing = 0.2; s.patterns = []; s.order = []; s.songLanes = []; return s; };
  const short = blank(), whole = blank(), n = short.channels.length;
  const lane = (points: { pos: number; value: number }[]) => [{ target: globalId(G.delayFeedback), interp: 1 as const, points }];
  for (const s of [short, whole]) {
    const p = s.channels[4].params;
    p[CH.lfoTarget] = 1; p[CH.lfoDepth] = 0.6; p[CH.lfoSync] = 8; // slower than any pattern here, so its phase shows the song position
  }
  const put = (p: Song["patterns"][number], row: number, k: number) => {
    if (k % 4 === 0) p.cells[cellIndex(row, 0, n)] = { ...emptyCell(), note: 36, inst: 1, vol: 50 };
    if (k % 7 === 0) p.cells[cellIndex(row, 4, n)] = { ...emptyCell(), note: 48 + (k % 12), inst: 5, vol: 40, fx1c: "G".charCodeAt(0), fx1p: 14, fx2c: "L".charCodeAt(0), fx2p: k % 2 ? 0x10 : 0x01 };
  };
  const wholeAt = (k: number) => { while (whole.patterns.length <= k >> 6) { whole.order.push(whole.patterns.length); whole.patterns.push(newPattern("w", n)); } return whole.patterns[k >> 6]; };
  const a: { pos: number; value: number }[] = [], b: typeof a = [];
  let k = 0;
  lengths.forEach((rows, e) => {
    const p = newPattern(`s${e}`, n);
    for (let row = 0; row < rows; row++, k++) {
      put(p, row, k);
      put(wholeAt(k), k % 64, k);
      if (k % 37 === 5) { const value = (k % 5) / 5; a.push({ pos: e * 64 + row, value }); b.push({ pos: k, value }); }
    }
    if (rows < 64) {
      p.rows = rows;
      p.cells[cellIndex(rows, 0, n)] = { ...emptyCell(), note: 90, inst: 1, vol: 64 };
      a.push({ pos: e * 64 + rows, value: 1 });
    }
    short.order.push(e);
    short.patterns.push(p);
  });
  short.songLanes = lane(a);
  whole.songLanes = lane(b);
  return { short, whole };
}

test("music in short patterns sounds exactly as it does in whole ones, from the start and from the middle", () => {
  const { short, whole } = shortAndWhole([48, 6, 64, 10, 64, 48, 16]);
  const render = (s: Song) => renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: s.bpm, rows: songRows(s), tailSeconds: 0.5 });
  const a = render(short), b = render(whole);
  assert.equal(songRows(short), 256);
  assert.ok(analyse(a.left, a.right).peak > 0.05);
  sameAudio(a.left, b.left, "left");
  sameAudio(a.right, b.right, "right");
  // Row 3 of entry 4 is played row 48 + 6 + 64 + 10 + 3 = 131: row 3 of the third whole pattern.
  for (const preroll of [0, 20, 80]) {
    const start = (s: Song, order: number, row: number) => {
      const e = new EngineInstance(module, RATE);
      assert.equal(e.load(encodeSong(s), LOAD_MODE.replace, 1), 0);
      assert.equal(e.ex.dt_play_chased_preroll(order, row, 1, preroll), 0);
      const l = new Float32Array(RATE * 6), r = new Float32Array(RATE * 6);
      e.render(l, r, 0, l.length);
      return l;
    };
    const x = start(short, 4, 3);
    assert.ok(x.some((v) => Math.abs(v) > 0.05));
    sameAudio(x, start(whole, 2, 3), `started with ${preroll} rows of preroll`);
  }
});

test("a short pattern loops at its own length, and shortening it while it plays is safe", () => {
  const { short } = shortAndWhole([6, 58]);
  const e = new EngineInstance(module, RATE), frames = Math.round(songSeconds(short.bpm, 1) * RATE);
  const l = new Float32Array(frames), seen: number[][] = [];
  const run = (rows: number) => { for (let i = 0; i < rows; i++) { e.render(l, l, 0, frames); seen.push([e.status[STATUS.orderIndex], e.status[STATUS.row]]); } };
  short.swing = 0;
  assert.equal(e.load(encodeSong(short), LOAD_MODE.replace, 1), 0);
  e.ex.dt_set_loop_pattern(1);
  e.ex.dt_play(0, 0);
  e.render(l, l, 0, frames >> 1); // read the row in the middle of each one
  seen.push([e.status[STATUS.orderIndex], e.status[STATUS.row]]);
  run(13);
  assert.deepEqual(seen.map((x) => x[1]), [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5, 0, 1]);
  assert.ok(seen.every((x) => x[0] === 0));
  e.ex.dt_play(1, 30);
  run(1);
  short.patterns[1].rows = 10;
  assert.equal(e.load(encodeSong(short), LOAD_MODE.edit, 2), 0);
  run(4);
  assert.ok(seen.at(-1)![1] < 10, `row ${seen.at(-1)}`);
  assert.equal(e.ex.dt_play_chased(1, 10, 1), ERR.badCell, "a start past the end is refused");
});

test("the engine refuses a pattern length that it cannot play", () => {
  const { short } = shortAndWhole([48, 16]);
  const at = blobLayout(short.channels.length, 2, short.instruments.length, 2);
  for (const [offset, value, code] of [[0, 0, ERR.limitExceeded], [0, 65, ERR.limitExceeded], [1, 7, ERR.limitExceeded], [2, 1, ERR.badHeader], [0, 2, 0], [1, 64, 0]]) {
    const u8 = new Uint8Array(encodeSong(short));
    u8[at.lengths + offset] = value;
    assert.equal(new EngineInstance(module, RATE).load(u8.buffer as ArrayBuffer, LOAD_MODE.replace, 1), code, `${value} at ${offset}`);
  }
});

test("a slice loops through the encoder, and a loop fitted to beats follows a tempo edit while it plays", () => {
  const type = INSTRUMENT_TYPES.find((i) => i.key === "sampler")!, ix = (k: string) => type.params.find((p) => p.key === k)!.index;
  const s = testSong(), n = s.channels.length;
  s.patterns = [newPattern("p", n)];
  s.order = [0];
  s.songLanes = [];
  s.bpm = 120;
  s.globals[G.limiterEnabled] = 0;
  const params = type.params.reduce<number[]>((a, p) => { a[p.index] = p.default; return a; }, []);
  Object.assign(params, { [ix("sample")]: 0, [ix("loop")]: 1, [ix("slices")]: 2, [ix("syncBeats")]: 2, [ix("loopCrossfade")]: 0 });
  s.instruments[0] = { name: "loop", type: type.id, params };
  s.patterns[0].cells[0] = { ...emptyCell(), note: params[ix("rootNote")] + 1, inst: 1 };
  s.channels[0].params[CH.delaySend] = s.channels[0].params[CH.reverbSend] = 0;
  const data = Float32Array.from({ length: 40000 }, (_, i) => (i < 20000 ? 0 : 0.5 * Math.sin(i * 0.02 + 3 * Math.sin(i * 0.0007))));
  const e = new EngineInstance(module, RATE, data.length);
  assert.equal(e.uploadSample(0, { rate: RATE, channels: 1, data } as never), 0);
  assert.equal(e.load(encodeSong(parseSong(serialiseSong(s))), LOAD_MODE.replace, 1), 0);
  e.ex.dt_play(0, 0);
  const take = (frames: number) => { const l = new Float32Array(frames); e.render(l, new Float32Array(frames), 0, frames); return l; };
  /** How far the sound is from repeating every `beat` frames, against its own level. */
  const drift = (l: Float32Array, beat: number) => {
    let d = 0, w = 0;
    for (let i = 0; i + beat < l.length; i++) { d += (l[i + beat] - l[i]) ** 2; w += l[i] ** 2; }
    assert.ok(w > 1, "it sounds");
    return d / w;
  };
  take(RATE); // each half of the sample lasts one of its two beats
  assert.ok(drift(take(RATE * 1.5), 24000) < 1e-3);
  s.bpm = 90;
  assert.equal(e.load(encodeSong(s), LOAD_MODE.edit, 2), 0);
  take(RATE);
  const after = take(RATE * 1.5);
  assert.ok(drift(after, 32000) < 1e-3, `in time at 90 BPM: ${drift(after, 32000)}`);
  assert.ok(drift(after, 24000) > 0.1);
});
