// Sampler, end to end: TypeScript upload and song → real engine wasm. Generated PCM only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ERR, INST_TYPE, LIMITS, LOAD_MODE, SAMPLE_EXPORTS, STATUS } from "../web/src/contract.gen.ts";
import { encodeSong } from "../web/src/model/encode.ts";
import { cellIndex, emptySong, newInstrument, parseSong, serialiseSong, type Song } from "../web/src/model/song.ts";
import { EngineInstance, analyse, renderOffline, type SampleData } from "../web/src/audio/wasm.ts";
import { findWasm } from "./render.ts";

const module = new WebAssembly.Module(readFileSync(findWasm()));
const RATE = 48000;

/** A sine burst: `seconds` long at `rate`, mono or stereo. */
function tone(seconds: number, rate = 44100, channels: 1 | 2 = 1, hz = 220): SampleData {
  const frames = Math.round(seconds * rate);
  const data = new Float32Array(frames * channels);
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) data[i * channels + c] = 0.5 * Math.sin((2 * Math.PI * hz * i) / rate);
  return { data, channels, rate };
}

/** One sampler instrument on channel 0, one note at row 0. */
function samplerSong(params: Record<string, number> = {}, bpm = 120): Song {
  const s = emptySong();
  s.bpm = bpm;
  s.instruments[0] = newInstrument(INST_TYPE.sampler, "smp", { sample: 0, ...params });
  s.channels[0].params[8] = 1; // default instrument
  Object.assign(s.patterns[0].cells[cellIndex(0, 0, 16)], { note: 60, inst: 1 });
  s.samples = [{ slot: 0, name: "tone.wav", hash: "00000000deadbeef" }];
  return s;
}

const secondsAbove = (x: Float32Array, threshold: number) => {
  let last = -1;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > threshold) last = i;
  return (last + 1) / RATE;
};

test("the engine exports the sample ABI", () => {
  const names = WebAssembly.Module.exports(module).map((e) => e.name);
  for (const n of SAMPLE_EXPORTS) assert.ok(names.includes(n), `missing export ${n}`);
});

test("a chunked upload becomes ready, plays, and shows in the status words", () => {
  const eng = new EngineInstance(module, RATE);
  const t = tone(0.5, 44100, 2);
  assert.equal(eng.uploadSample(0, t), 0);
  assert.equal(eng.load(encodeSong(samplerSong()), LOAD_MODE.replace, 1), 0);
  eng.ex.dt_play(0, 0);
  const l = new Float32Array(RATE), r = new Float32Array(RATE);
  eng.render(l, r, 0, RATE);
  const st = analyse(l, r);
  assert.equal(st.nonFinite, 0);
  assert.ok(st.peak > 0.05, `peak ${st.peak}`);
  eng.refresh();
  assert.equal(eng.status[STATUS.samplesReadyLo] & 1, 1);
  assert.equal(eng.status[STATUS.samplePoolUsed], t.data.length);
  assert.equal(eng.status[STATUS.samplePoolCapacity], LIMITS.defaultSamplePoolFloats);
});

test("memory does not grow after init through uploads, frees and playback", () => {
  const eng = new EngineInstance(module, RATE);
  const buf = eng.ex.memory.buffer;
  const l = new Float32Array(4096), r = new Float32Array(4096);
  assert.equal(eng.load(encodeSong(samplerSong()), LOAD_MODE.replace, 1), 0);
  eng.ex.dt_play(0, 0);
  for (let i = 0; i < 10; i++) {
    assert.equal(eng.uploadSample(i % 3, tone(0.2 + i * 0.05)), 0);
    eng.render(l, r, 0, 4096);
    if (i % 2) assert.equal(eng.ex.dt_sample_free(i % 3), 0);
  }
  assert.equal(eng.ex.memory.buffer, buf);
});

test("syncBeats sets the length from the tempo, not the source rate", () => {
  // A 1-second tone synced to 4 beats lasts 2 s at 120 BPM and about 2.67 s at 90 BPM.
  for (const [bpm, want] of [[120, 2], [90, 8 / 3]] as const) {
    const s = samplerSong({ syncBeats: 4 }, bpm);
    const r = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm, orderLength: 1, tailSeconds: 0, samples: [{ slot: 0, sample: tone(1) }] });
    const len = secondsAbove(r.left, 0.01);
    assert.ok(Math.abs(len - want) < 0.03, `${bpm} BPM: ${len.toFixed(3)} s, want ${want.toFixed(3)} s`);
  }
});

test("an unsynced one-shot plays at the source rate and follows the note", () => {
  const s = samplerSong();
  const r = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: 120, orderLength: 1, tailSeconds: 0, samples: [{ slot: 0, sample: tone(0.5) }] });
  assert.ok(Math.abs(secondsAbove(r.left, 0.01) - 0.5) < 0.02);
  // An octave up plays twice as fast.
  s.patterns[0].cells[cellIndex(0, 0, 16)].note = 72;
  const up = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: 120, orderLength: 1, tailSeconds: 0, samples: [{ slot: 0, sample: tone(0.5) }] });
  assert.ok(Math.abs(secondsAbove(up.left, 0.01) - 0.25) < 0.02);
});

test("an empty slot plays silence, and a full pool is reported", () => {
  const s = samplerSong();
  const r = renderOffline(module, encodeSong(s), { sampleRate: RATE, bpm: 120, orderLength: 1, tailSeconds: 0 });
  assert.equal(analyse(r.left, r.right).peak, 0);
  const small = new EngineInstance(module, RATE, 1000);
  assert.equal(small.uploadSample(0, tone(1)), ERR.samplePoolFull);
  small.refresh();
  assert.equal(small.statusI[STATUS.lastSampleError], ERR.samplePoolFull);
});

test("uploads reject bad input and out-of-order chunks without side effects", () => {
  const eng = new EngineInstance(module, RATE);
  assert.ok(eng.ex.dt_sample_alloc(LIMITS.sampleSlots, 100, 1, 44100) < 0, "slot out of range");
  assert.ok(eng.ex.dt_sample_alloc(0, 100, 3, 44100) < 0, "three channels");
  assert.ok(eng.ex.dt_sample_alloc(0, 100, 1, 1000) < 0, "rate too low");
  assert.equal(eng.ex.dt_sample_alloc(0, 100, 1, 44100), 0);
  const data = new Float32Array(100).fill(0.1);
  assert.equal(eng.writeSampleChunk(0, data, 50, 50), ERR.badSampleRange, "chunk out of order");
  assert.equal(eng.ex.dt_sample_commit(0), ERR.badSampleState, "commit before every float is written");
  data[10] = NaN;
  assert.ok(eng.writeSampleChunk(0, data, 0, 50) < 0, "non-finite data");
  data[10] = 0.1;
  assert.equal(eng.writeSampleChunk(0, data, 0, 50), 0);
  assert.equal(eng.writeSampleChunk(0, data, 50, 50), 0);
  assert.equal(eng.ex.dt_sample_commit(0), 0);
});

test("sample references survive a save and load, and bad ones are dropped", () => {
  const s = samplerSong();
  const raw = JSON.parse(serialiseSong(s));
  raw.samples.push({ slot: 0, name: "dup", hash: "1111111111111111" }, { slot: 99, name: "x", hash: "2222222222222222" }, { slot: 3, name: "y", hash: "not hex" });
  const back = parseSong(JSON.stringify(raw));
  assert.deepEqual(back.samples, s.samples);
});

test("a failed upload frees its reservation, and a failed alloc keeps the old audio", () => {
  const eng = new EngineInstance(module, RATE);
  const bad = tone(0.1);
  bad.data[100] = NaN;
  assert.equal(eng.uploadSample(0, bad), ERR.nonFiniteSample);
  eng.refresh();
  assert.equal(eng.status[STATUS.samplePoolUsed], 0, "the reservation is freed");
  assert.equal(eng.status[STATUS.samplesReadyLo] & 1, 0);
  // A ready slot survives a replacement that cannot be allocated.
  const small = new EngineInstance(module, RATE, 10000);
  assert.equal(small.uploadSample(1, tone(0.1)), 0);
  assert.equal(small.uploadSample(1, tone(1)), ERR.samplePoolFull);
  small.refresh();
  assert.equal(small.status[STATUS.samplesReadyLo] & 2, 2, "slot 1 still holds its first sample");
});

test("removing a sample removes its instruments, and unused references are pruned", async () => {
  const { pruneSampleRefs, removeSampleRef, samplerSlotsInUse } = await import("../web/src/model/song.ts");
  const s = samplerSong();
  s.instruments[1] = newInstrument(INST_TYPE.sampler, "two", { sample: 5 });
  s.samples.push({ slot: 5, name: "five.wav", hash: "5555555555555555" }, { slot: 9, name: "nine.wav", hash: "9999999999999999" });
  assert.deepEqual([...samplerSlotsInUse(s)].sort(), [0, 5]);
  assert.equal(pruneSampleRefs(s), 1, "slot 9 has no instrument");
  assert.deepEqual(removeSampleRef(s, 5), ["two"]);
  assert.equal(s.instruments[1], null);
  assert.deepEqual(s.samples.map((r) => r.slot), [0]);
});
