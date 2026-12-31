import assert from "node:assert/strict";
import { test } from "node:test";
import { INST_TYPE } from "../../web/src/contract.gen.ts";
import { emptySong, newChannel, newInstrument, newPattern, padChannels, sanitiseSong } from "../../web/src/model/song.ts";
import { put } from "../../web/src/model/songKit.ts";
import { FLAG_SONG_CHORD } from "../../web/src/model/songChords.ts";
import { decodeWav } from "../../web/src/samples/wav.ts";
import { finish, halfRate, level, midiHz, peakOf, room, SR, wavBytes, widen, type Audio } from "./dsp.ts";
import { planKit, type Kit } from "./kit.ts";
import * as M from "./models.ts";

/** Energy near a frequency, by correlation over one second. */
const tone = (a: Audio, hz: number) => { let c = 0, s = 0; const n = Math.min(SR, a.l.length); for (let i = 0; i < n; i++) { const w = (2 * Math.PI * hz * i) / SR, x = (a.l[i] + a.r[i]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)); c += x * Math.cos(w); s += x * Math.sin(w); } return Math.hypot(c, s) / n; };

const MODELS: Record<string, (seed: number) => Audio> = {
  piano: (s) => M.piano([[60]], 0.5, 1, s), "electric piano": (s) => M.electricPiano([[60]], 0.5, 1, s), marimba: (s) => M.bars("marimba", [[60]], 0.5, 1, s), vibraphone: (s) => M.bars("vibraphone", [[60]], 0.5, 1, s),
  kalimba: (s) => M.bars("kalimba", [[60]], 0.5, 1, s), glass: (s) => M.bars("glass", [[60]], 0.5, 1, s), bell: (s) => M.bell([[60]], 0.5, 1, s), nylon: (s) => M.plucked([[60]], 0.5, 1, s), bowed: (s) => M.bowed([[60]], 0.5, 1, s, { players: 2, attack: 0.1 }), wind: (s) => M.wind(60, 0.5, 1, s),
  kick: (s) => M.kick(0.8, s), snare: (s) => M.snare(0.8, s), rim: (s) => M.rim(0.8, s), tom: (s) => M.tom(90, 0.8, s), hat: (s) => M.hat(0.8, s), cymbal: (s) => M.cymbal(0.8, s, { seconds: 1 }), shaker: (s) => M.shaker(0.8, s), clap: (s) => M.clap(0.8, s), knock: (s) => M.woodKnock(300, 0.8, s),
};
test("every model makes sound, the same for the same seed and another take for another", () => {
  for (const [name, make] of Object.entries(MODELS)) {
    const a = make(1), b = make(1), c = make(2);
    assert.ok(peakOf(a) > 1e-3 && Number.isFinite(peakOf(a)), `${name} is silent or not finite`);
    assert.deepEqual(a.l, b.l, `${name} is not repeatable`);
    assert.ok(a.l.some((x, i) => x !== c.l[i]), `${name} ignores its seed`);
  }
});
test("pitched models are in tune", () => {
  for (const name of ["piano", "electric piano", "marimba", "vibraphone", "kalimba", "glass", "nylon", "bowed", "wind"]) {
    const a = MODELS[name](3), at = tone(a, midiHz(60));
    for (const off of [-1, 1]) assert.ok(at > 3 * tone(a, midiHz(60 + off)), `${name} is not strongest at its own note`);
  }
});
test("a room keeps the length, and widen makes the low end mono", () => {
  const a = room(MODELS.piano(1), -9, { t60: 0.5 }); assert.equal(a.l.length, SR);
  const x = { l: Float32Array.from({ length: SR }, (_, i) => Math.sin((2 * Math.PI * 50 * i) / SR)), r: new Float32Array(SR) };
  widen(x, 1); let side = 0, mid = 0; for (let i = SR / 2; i < SR; i++) { side += (x.l[i] - x.r[i]) ** 2; mid += (x.l[i] + x.r[i]) ** 2; }
  assert.ok(side < mid / 100);
});
test("a room is about as loud as it is asked to be, for low and middle sounds", () => {
  const rms = (a: Audio) => { let x = 0; for (let i = 0; i < a.l.length; i++) x += a.l[i] ** 2 + a.r[i] ** 2; return 10 * Math.log10(x); };
  for (const hz of [150, 400, 900]) {
    const dry = () => { const l = Float32Array.from({ length: 2 * SR }, (_, i) => (i < SR ? 0.3 * Math.sin((2 * Math.PI * (hz * i + 40 * Math.sin(i / 3000)))  / SR) : 0)); return { l, r: l.slice() }; };
    const d = dry(), w = room(dry(), -7, { t60: 0.75, size: 2.5, dark: 3200, seed: 27 }); for (let i = 0; i < d.l.length; i++) { w.l[i] -= d.l[i]; w.r[i] -= d.r[i]; }
    assert.ok(Math.abs(rms(w) - rms(d) + 7) < 6, `${hz} Hz: the room is ${(rms(w) - rms(d)).toFixed(1)} dB, asked for -7`);
  }
});
test("level evens out loudness, and half rate keeps the pitch and the length in seconds", () => {
  const rms = (a: Audio) => { let x = 0; for (let i = 0; i < SR / 4; i++) x += a.l[i] ** 2; return Math.sqrt(x); };
  const sine = (g: number): Audio => { const l = Float32Array.from({ length: SR }, (_, i) => g * Math.sin((2 * Math.PI * 440 * i) / SR)); return { l, r: l.slice() }; };
  assert.ok(Math.abs(rms(level(sine(0.1), -14, 0.25)) / rms(level(sine(0.7), -14, 0.25)) - 1) < 1e-3);
  const h = decodeWav(wavBytes(halfRate(sine(0.5)), SR / 2)); assert.equal(h.rate, SR / 2); assert.equal(h.frames, SR / 2);
  let ups = 0; for (let i = 1; i < h.frames; i++) if (h.data[2 * i - 2] < 0 && h.data[2 * i] >= 0) ups++; assert.ok(Math.abs(ups - 440) <= 1);
});
test("finished samples reach their level and survive the WAV file", () => {
  const a = finish(MODELS.nylon(1), -3), w = decodeWav(wavBytes(a));
  assert.ok(Math.abs(20 * Math.log10(peakOf(a)) + 3) < 0.01); assert.equal(w.rate, SR); assert.equal(w.channels, 2); assert.equal(w.frames, a.l.length);
  assert.ok(Math.abs(w.data[2000] - a.l[1000]) < 1e-4);
});
test("planKit gives each chord a sample, shares close notes, alternates takes and keeps other parts", () => {
  const song = emptySong(3, 4), p = newPattern("a", 3); song.patterns = [p]; song.order = [0];
  song.channels = padChannels(["keys", "drum", "synth"].map((n, i) => newChannel(n, { defaultInstrument: i + 1, width: 0.5 })), 3);
  song.instruments = [INST_TYPE.stab, INST_TYPE.hat, INST_TYPE.sub, 0].map((t, i) => (t ? newInstrument(t, `i${i}`, {}) : null));
  song.chords[0] = { name: "x", intervals: [0, 7, 15] };
  put(p, 0, 0, { note: 50, inst: 1, chord: 0, flags: FLAG_SONG_CHORD }); put(p, 8, 0, { note: 60, inst: 1 }); put(p, 16, 0, { note: 62, inst: 1 }); put(p, 24, 0, { note: 254 });
  for (const r of [0, 4, 8]) put(p, r, 1, { note: 40 + r, inst: 2, vol: 40 });
  put(p, 0, 2, { note: 30, inst: 3 });
  const make = () => ({ l: new Float32Array(1), r: new Float32Array(1) }), kit: Kit = { 1: { name: "piano", share: 2, make }, 2: { name: "hat", drum: true, takes: 2, make } };
  const { samples } = planKit(song, "t", kit, {});
  assert.deepEqual(samples.map((x) => x.file), ["t piano D3-A3-F4.wav", "t hat take1.wav", "t hat take2.wav", "t piano D4.wav"]);
  const cell = (r: number, c: number) => p.cells[r * 3 + c], inst = (r: number, c: number) => song.instruments[cell(r, c).inst - 1]!;
  assert.equal(cell(0, 0).flags & FLAG_SONG_CHORD, 0); assert.equal(cell(8, 0).inst, cell(16, 0).inst); assert.notEqual(cell(0, 1).inst, cell(4, 1).inst); assert.equal(cell(0, 1).inst, cell(8, 1).inst);
  assert.equal(inst(0, 2).type, INST_TYPE.sub); assert.equal(inst(0, 0).type, INST_TYPE.sampler);
  const saved = sanitiseSong(structuredClone(song)); assert.equal(saved.samples.length, 4); assert.deepEqual(saved.channels.map((c) => c.params[22]), [0, 0, 0.5]);
});
