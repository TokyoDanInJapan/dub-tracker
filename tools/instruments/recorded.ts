// Recorded instruments: public-domain (CC0) recordings, for the parts that a model does not play well enough.
// The recordings are not in git. Each file is fetched the first time a build needs it, at a fixed commit of its library, and kept in
// ~/.cache/dub-tracker/recordings (or DUB_RECORDINGS). ffmpeg decodes it. The songs carry only the finished samples.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { add, audio, type Audio, filter, gainOf, peakOf, scale, SR } from "./dsp.ts";
import type { Struck } from "./models.ts";

/** Every library here is CC0 1.0. */
export const LIBRARIES = {
  "VCSL": ["sgossner/VCSL", "7f9e4b50cf48d03092cbcb8091c77bc67cd81409"],
  "VSCO-2-CE": ["sgossner/VSCO-2-CE", "52ceb8232052f43e60090dbdccc6eff7d0252ac2"],
  "karoryfer.big-rusty-drums": ["sfzinstruments/karoryfer.big-rusty-drums", "f07ce00df34a46b6b08375be56fe116cf15782bc"],
  "spanish-classical-guitar": ["freepats/spanish-classical-guitar", "6f4eb1b092acc88f5448cea1a0001bd07b971af8"],
  "karoryfer.black-and-green-guitars": ["sfzinstruments/karoryfer.black-and-green-guitars", "b3b3249d37dc977a1a297bd2dc053e6d9b6b805c"],
  "virtuosity_drums": ["sfzinstruments/virtuosity_drums", "9f04cf9a734527edfbb0a4eee1f674e45bbf71bc"],
} as const;
export type Library = keyof typeof LIBRARIES;

const CACHE = process.env.DUB_RECORDINGS ?? join(homedir(), ".cache/dub-tracker/recordings");
export const recordingUrl = (lib: Library, path: string) => `https://raw.githubusercontent.com/${LIBRARIES[lib].join("/")}/${path.split("/").map(encodeURIComponent).join("/")}`;
function local(lib: Library, path: string): string {
  const file = join(CACHE, lib, path);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    const part = `${file}.${process.pid}-${Math.random().toString(36).slice(2)}.part`;
    execFileSync("curl", ["-sS", "--fail", "--retry", "3", "-o", part, recordingUrl(lib, path)]);
    renameSync(part, file);
  }
  return file;
}

/** A recording at 44.1 kHz, moved by `semitones` as a tape would (speed and pitch together), from `from` seconds, for at most `seconds`. */
export function recording(lib: Library, path: string, seconds: number, semitones = 0, from = 0): Audio {
  const af = [`aresample=${SR}`, ...(semitones ? [`asetrate=${Math.round(SR * 2 ** (semitones / 12))}`, `aresample=${SR}`] : []), ...(from ? [`atrim=start=${from}`] : [])].join(",");
  const raw = execFileSync("ffmpeg", ["-v", "error", "-threads", "1", "-i", local(lib, path), "-af", af, "-ac", "2", "-t", String(seconds), "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~7))), out = audio(seconds), n = Math.min(out.l.length, x.length / 2);
  for (let i = 0; i < n; i++) { out.l[i] = x[2 * i]; out.r[i] = x[2 * i + 1]; }
  // A recording that is shorter than asked must not stop with a click.
  const fade = Math.round(0.05 * SR); if (n < out.l.length) for (let i = 1; i <= Math.min(fade, n); i++) { out.l[n - i] *= i / fade; out.r[n - i] *= i / fade; }
  return out;
}

/** The loudness (RMS) of the loudest `seconds` of a sound. */
export function loudness(a: Audio, seconds: number): number {
  const w = Math.min(a.l.length, Math.round(seconds * SR)); let sum = 0, top = 0;
  for (let i = 0; i < a.l.length; i++) { sum += a.l[i] ** 2 + a.r[i] ** 2; if (i >= w) sum -= a.l[i - w] ** 2 + a.r[i - w] ** 2; top = Math.max(top, sum); }
  return Math.sqrt(top / (2 * w));
}

/** The notes that a library has of one instrument, and the file of each. */
export interface Bank { lib: Library; notes: Record<number, string> }
const PITCH: Record<string, number> = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
/** Most of these libraries name their notes an octave low: their C3 is middle C, 60. The solo violin and the harp use the usual names, with `up` 1. `cents` is how far the recordings are out of tune. */
const bank = (lib: Library, names: string, file: (name: string) => string, up = 2, cents = 0): Bank =>
  ({ lib, notes: Object.fromEntries(names.split(" ").map((n) => [PITCH[n.slice(0, -1)] + 12 * (Number(n.slice(-1)) + up) + cents / 100, file(n)])) });
const KNIGHT = [1, 2, 3, 4].flatMap((o) => ["C#", "D#", "F", "G", "A", "B"].map((n) => `${n}${o}`)).join(" ");
const knight = (layer: 1 | 2) => bank("VCSL", KNIGHT, (n) => `Chordophones/Zithers/Upright Piano, Knight/Sustains/Player_vl${layer}_rr1_${n}.wav`);
const violin = (how: "p" | "f") => bank("VSCO-2-CE", "G3 A3 C4 E4 G4 A4 C5 E5 G5 A5 C6 E6", (n) => `Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_${n}_${how}.wav`, 1);
const clarinet = (layer: 1 | 3) => bank("VSCO-2-CE", "D2 F2 A#2 D3 F3 A#3 D4 F4 A#4 D5", (n) => `Woodwinds/Clarinet/susLong/DCClar_susLong_${n}_v${layer}_rr1_sum.wav`);
/** Its lowest string is flat by more than the rest is sharp. */
const pizzicato = (take: 1 | 2): Bank => {
  const file = (n: string) => `Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_${n}_v1_rr${take}.wav`, b = bank("VSCO-2-CE", "A#0 C1 D1 F#1 G#1 A1 C#2 E2", file, 2, 10);
  return { ...b, notes: { ...b.notes, 29.78: file("F#0") } };
};
const horn = (layer: 2 | 3) => bank("VSCO-2-CE", "C1 D#1 G1 A#1 D2 F2 A2 C3", (n) => `Brass/F Horn/sus/MOHorn_sus_${n}_v${layer}_1.wav`);
const vibes = (layer: 1 | 2) => bank("VCSL", "F2 A2 C3 E3 G3 B3 D4 F4 A4 C5 E5", (n) => `Idiophones/Struck Idiophones/Vibraphone/Soft Mallets/Vibes_soft_${n}_v${layer}_rr${layer === 1 && (n === "C3" || n === "E3") ? 2 : 1}_Main.wav`);
export const BANKS = {
  /** A Steinway B grand, played firmly. */
  grandFirm: bank("VCSL", "F#2 G#2 A#2 C3 D3 E3 F#3 G#3 A#3 C4 D4 E4 F#4 G#4 A#4 C5 D5 E5 F#5 G#5", (n) => `Chordophones/Zithers/Grand Piano, Steinway B/Sus/JHPiano_Sus_Close_${n}_vl3_rr1.wav`, 1, 7),
  /** A Knight upright, played softly and firmly. */
  uprightSoft: knight(1), uprightFirm: knight(2),
  violas: bank("VSCO-2-CE", "C2 D2 E2 G2 B2 D3 F3 A3 C4 E4 G4 B4 D5", (n) => `Strings/Viola Section/susvib/ViolaEns_susvib_${n}_v1_1.wav`),
  cellos: bank("VSCO-2-CE", "C1 E1 G1 B1 D2 F2 A2 C3 E3 G3 B3 D4 F4", (n) => `Strings/Cello Section/susvib/susvib_${n}_v1_1.wav`),
  contrabass: bank("VSCO-2-CE", "F#0 G0 A#0 C1 D1 E1 F#1 G#1 A1 C#2 E2 G#2 B2", (n) => `Strings/Solo Contrabass/SusVib/BKCtbss_SusVib_${n}_v1_rr1.wav`),
  violins: bank("VSCO-2-CE", "G2 A2 B2 D3 F#3 A3 C4 E4 G4 B4 D5", (n) => `Strings/Violin Section/susVib/VlnEns_susVib_${n}_v1.wav`),
  // Its top file, F#5, plays F5, so it is not here.
  clarinet: bank("VSCO-2-CE", "D2 F2 A#2 D3 F3 A#3 D4 F4 A#4 D5", (n) => `Woodwinds/Clarinet/susLong/DCClar_susLong_${n}_v2_rr1_sum.wav`),
  violasFirm: bank("VSCO-2-CE", "C2 D2 E2 G2 B2 D3 F3 A3 C4 E4 G4 B4 D5", (n) => `Strings/Viola Section/susvib/ViolaEns_susvib_${n}_v2_1.wav`),
  cellosFirm: bank("VSCO-2-CE", "C1 E1 G1 B1 D2 F2 A2 C3 E3 G3 B3 D4 F4", (n) => `Strings/Cello Section/susvib/susvib_${n}_v3_1.wav`),
  violinsFirm: bank("VSCO-2-CE", "G2 A2 B2 D3 F#3 A3 C4 E4 G4 B4 D5", (n) => `Strings/Violin Section/susVib/VlnEns_susVib_${n}_v2.wav`),
  contrabassFirm: bank("VSCO-2-CE", "F#0 G0 A#0 C1 D1 E1 F#1 G#1 A1 C#2 E2 G#2 B2", (n) => `Strings/Solo Contrabass/SusVib/BKCtbss_SusVib_${n}_v3_rr1.wav`),
  contrabassPlucked: pizzicato(1),
  contrabassPluckedAgain: pizzicato(2),
  /** One violin, played softly and firmly. */
  violinSoft: violin("p"), violinFirm: violin("f"),
  harp: bank("VSCO-2-CE", "B1 D2 F2 A2 C3 E3 G3 B3 D4 F4 A4 C5 E5 G5 B5 D6", (n) => `Strings/Harp/KSHarp_${n}_mf.wav`, 1, -8),
  vibesHard: bank("VCSL", "A2 C3 E3 G3 B3 D4 F4 A4 C5 E5", (n) => `Idiophones/Struck Idiophones/Vibraphone/Hard Mallets/Vibes_hard_${n}_v2_rr1_Main.wav`),
  handChimes: bank("VCSL", "C3 D3 E3 F#3 G#3 A#3 C4 D4 E4 F#4 G#4 C5 D5 E5 F#5 G#5", (n) => `Idiophones/Struck Idiophones/Hand Chimes/sus_${n}_r01_main.wav`),
  /** Four wine glasses, rubbed on the rim, at the pitches that they really have. */
  glasses: { lib: "VCSL", notes: Object.fromEntries([[75.25, "glass1_D#4_Slow_1_Main"], [77.87, "glass2_F#4_Slow_1_Main"], [82.57, "glass3_A#4_Slow_1_Main"], [86.07, "glass4_D5_Slow_2_Main"]].map(([n, f]) => [n, `Idiophones/Friction Idiophones/Wine Glasses/Sustains/Slow/${f}.wav`])) } as Bank,
  /** The same clarinet, played softly and firmly, for a note that swells. */
  clarinetSoft: clarinet(1), clarinetFirm: clarinet(3),
  /** A classical guitar with nylon strings. */
  nylonGuitar: bank("spanish-classical-guitar", "E2 F2 G2 A2 B2 C3 D3 E3 F3 F#3 G3 G#3 A3 A#3 B3 C4 C#4 D4 D#4 E4 F4 F#4 G4 A4 A#4 B4 C5 C#5 D5 D#5 E5", (n) => `samples/${n}.flac`, 1),
  marimba: bank("VCSL", "F1 C2 G2 B2 F3 C4 G4 B4", (n) => `Idiophones/Struck Idiophones/Marimba/Marimba_hit_Outrigger_${n}_med_01.wav`),
  /** A French horn, played softly and firmly. */
  hornSoft: horn(2), hornFirm: horn(3),
  /** Soft mallets, played softly and firmly. */
  vibesSoft: vibes(1), vibesFirm: vibes(2),
  vibesBowed: bank("VCSL", "A2 E3 G3 D4 A4 E5", (n) => `Idiophones/Struck Idiophones/Vibraphone/Bowed/Vibes_bowed_${n}_rr1_Main.wav`),
  flute: bank("VSCO-2-CE", "C3 E3 A3 C4 E4 A4 C5 E5 A5 C6", (n) => `Woodwinds/Flute/susvib/LDFlute_susvib_${n}_v1_1.wav`),
};

/** An electric guitar, played clean, a string at a time. Its files are named an octave high, and it has every note from E2 to G5. `take` is 0 to 3. */
export const electricGuitar = (how: "p" | "f", take: number): Bank => {
  const names = ["c", "db", "d", "eb", "e", "f", "gb", "g", "ab", "a", "bb", "b"];
  return { lib: "karoryfer.black-and-green-guitars", notes: Object.fromEntries(Array.from({ length: 40 }, (_, i) => 40 + i).map((n) => [n, `Samples/green/ord/twang_${names[n % 12]}${Math.floor(n / 12)}_${how}_rr${(take % 4) + 1}.wav`])) };
};
/** Short bows, off the string. `layer` 1 is soft, 2 firm, and each note has two strokes. */
export const shortBows = (who: "violas" | "cellos", layer: 1 | 2, stroke: number): Bank => {
  const rr = (stroke % 2) + 1;
  return who === "violas" ? bank("VSCO-2-CE", "C2 E2 G2 B2 D3 F3 A3 C4 E4 G4 B4 D5", (n) => `Strings/Viola Section/spic/Violas_spic_${n}_v${layer}_rr${rr}.wav`)
    : bank("VSCO-2-CE", "C1 E1 G1 B1 D2 F2 A2 C3 E3 G3 B3 D4 F4", (n) => `Strings/Cello Section/spic/spic_${n}_v${layer}_RR${rr}.wav`);
};

/** The recorded note nearest to `note`, or with `other` 1 the next nearest: the same note from another recording is another take. */
export const nearest = (b: Bank, note: number, other = 0) => Object.keys(b.notes).map(Number).sort((x, y) => Math.abs(x - note) - Math.abs(y - note) || x - y)[other];
/** Notes of a bank together, each made equally loud first, as the recordings are not. */
export function played(b: Bank, notes: Struck, seconds: number, other = 0): Audio {
  const out = audio(seconds);
  for (const [n, late = 0, db = 0] of notes) {
    const root = nearest(b, n, other), a = recording(b.lib, b.notes[root], seconds - late, n - root);
    add(out, a, late, (0.1 * gainOf(db)) / (loudness(a, 0.4) || 1));
  }
  return out;
}

/** Start `from` semitones away and slide to the note in `time` seconds. */
export function slideIn(a: Audio, from: number, time: number): Audio {
  const n = a.l.length, out = audio(n / SR); let pos = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.floor(pos), f = pos - k; if (k + 1 >= n) break;
    out.l[i] = a.l[k] * (1 - f) + a.l[k + 1] * f; out.r[i] = a.r[k] * (1 - f) + a.r[k + 1] * f;
    pos += 2 ** ((from * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, i / (time * SR))))) / 12);
  }
  return out;
}
/** Slide to `to` semitones away, from `at` seconds, in `time` seconds. */
export function slideTo(a: Audio, to: number, at: number, time: number): Audio {
  const n = a.l.length, out = audio(n / SR); let pos = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.floor(pos), f = pos - k; if (k + 1 >= n) break;
    out.l[i] = a.l[k] * (1 - f) + a.l[k + 1] * f; out.r[i] = a.r[k] * (1 - f) + a.r[k + 1] * f;
    pos += 2 ** ((to * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, i / SR - at) / time)))) / 12);
  }
  return out;
}
/** A long note that a player shapes: soft at first, firm in the middle and softer at the end, `depth` dB from soft to firm. */
export function swelled(soft: Audio, firm: Audio, depth: number): Audio {
  const n = soft.l.length, out = audio(n / SR);
  for (const c of ["l", "r"] as const) for (let i = 0; i < n; i++) { const m = Math.sin(Math.PI * Math.min(1, i / n / 0.95)) ** 1.2; out[c][i] = (soft[c][i] * (1 - m) + firm[c][i] * m) * gainOf(depth * (m - 1)); }
  return out;
}
/** Vibrato that comes in after `wait` seconds, in pitch and a little in loudness. */
export function vibrato(a: Audio, cents: number, hz: number, wait: number): Audio {
  const n = a.l.length, out = audio(n / SR); let pos = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.floor(pos), f = pos - k; if (k + 1 >= n) break;
    const t = i / SR, x = Math.min(1, Math.max(0, t - wait) / 0.8) * Math.sin(2 * Math.PI * hz * t), g = 1 + 0.07 * x;
    out.l[i] = g * (a.l[k] * (1 - f) + a.l[k + 1] * f); out.r[i] = g * (a.r[k] * (1 - f) + a.r[k + 1] * f); pos += 2 ** ((cents * x) / 1200);
  }
  return out;
}
/** A hand on the drum or plate: the sound falls to a third in `seconds`. */
export const damped = (a: Audio, seconds: number): Audio => { for (const x of [a.l, a.r]) for (let i = 0; i < x.length; i++) x[i] *= Math.exp(-i / (seconds * SR)); return a; };
/** One sound with another a number of dB under its peak. */
export const under = (a: Audio, b: Audio, db: number): Audio => add(a, b, 0, (gainOf(db) * peakOf(a)) / (peakOf(b) || 1));
/** The close microphones hear more skin than wires. This gives a snare the balance it has from a few steps away. */
export const bright = (a: Audio): Audio => filter(a, ["hp", 170], ["bell", 330, 1, -4], ["high", 1900, 0.7, 9]);

/** Several microphones on one stroke. Each is turned over if it would cancel the first one's low end. */
export function mics(lib: Library, seconds: number, list: [path: string, db: number][], semitones = 0): Audio {
  const out = audio(seconds); let first: Audio | undefined;
  for (const [path, db] of list) {
    const a = recording(lib, path, seconds, semitones), low = filter({ l: a.l.slice(), r: a.r.slice() }, ["lp", 500]); let same = 0;
    if (first) for (let i = 0; i < low.l.length; i++) same += low.l[i] * first.l[i]; else first = low;
    add(out, scale(a, 1 / (loudness(a, 0.1) || 1)), 0, (same < 0 ? -0.1 : 0.1) * gainOf(db));
  }
  return out;
}
const RUSTY = "karoryfer.big-rusty-drums";
/** A 14-inch snare: `kind` is the stroke, `layer` how hard, `take` 0 to 3. */
export const snareDrum = (kind: "center" | "rimshot", layer: number, take: number, seconds: number, semitones = 0): Audio => {
  const file = (mic: string) => `Samples/snare_14/${kind}/${mic}/sn_${kind === "center" ? "center" : "rims"}_vl${layer}_rr${(take % 4) + 1}.flac`;
  return mics(RUSTY, seconds, [[file("top"), 0], [file("btm"), -3], [file("oh"), -3]], semitones);
};
export const snareBrush = (layer: number, take: number, seconds: number, semitones = 0): Audio =>
  mics(RUSTY, seconds, [["top", 0], ["oh", -3]].map(([m, db]) => [`Samples/snare_14/brush/${m}/sn_b_vl${layer}_rr${(take % 4) + 1}.flac`, db as number]), semitones);
/** A 14-inch tom with a soft mallet. Its skin is at 93 Hz. */
export const malletTom = (layer: number, take: number, seconds: number, hz = 93): Audio =>
  mics(RUSTY, seconds, [["cl", 0], ["oh", -4]].map(([m, db]) => [`Samples/tom_14/mallet/${m}/t14_m_vl${layer}_rr${(take % 4) + 1}.flac`, db as number]), 12 * Math.log2(hz / 93));
/** A few people clapping once together. */
export const claps = (take: number, seconds: number): Audio => recording("VCSL", `Idiophones/Struck Idiophones/Claps/Clap_rr${(take % 6) + 1}.wav`, seconds);
/** A slit drum, the higher of two, with a soft beater. `layer` is 1 to 3. */
export const slitDrum = (layer: number, seconds: number, semitones = 0): Audio => recording("VCSL", `Idiophones/Struck Idiophones/Slit Drum/LogDrumHi_MedM_v${layer}_rr1_Sum.wav`, seconds, semitones);
/** A stick laid across the rim. */
export const lowSlitDrum = (layer: number, seconds: number, semitones = 0): Audio => recording("VCSL", `Idiophones/Struck Idiophones/Slit Drum/LogDrumLo_MedM_v${layer}_rr1_Sum.wav`, seconds, semitones);
export const woodblock = (take: number, seconds: number, semitones = 0): Audio => recording("VCSL", `Idiophones/Struck Idiophones/Woodblock/wood_click_${["f_rr1", "f_rr2", "mp"][take % 3]}.wav`, seconds, semitones);
export const sideStick = (layer: number, take: number, seconds: number): Audio =>
  mics(RUSTY, seconds, [["top", 0], ["oh", 0]].map(([m, db]) => [`Samples/snare_14/sc/${m}/sn_sc_vl${layer}_rr${(take % 4) + 1}.flac`, db as number]));
/** A brush pushed round the snare: one swish, loudest after `lead` seconds. */
export const brushSwish = (take: number, seconds: number, lead: number): Audio =>
  tighten(recording(RUSTY, `Samples/snare_14/bstir/oh/sn_stir_dl2_rr${(take % 4) + 1}.wav`, seconds + 1.5, 0, 1), lead);
export const rideTip = (layer: number, take: number, seconds: number): Audio =>
  mics(RUSTY, seconds, [["cl", 0], ["oh", -4]].map(([m, db]) => [`Samples/ride_22/rd/${m}/rd_vl${layer}_rr${(take % 3) + 1}.flac`, db as number]));
/** Soft mallets on a hanging cymbal, from nothing to loud. It is loudest `lead` seconds after the start, up to 3.7. */
export const cymbalRoll = (lead: number, seconds: number): Audio =>
  recording("VSCO-2-CE", "VSCO 1 Percussion/varMetal/Cymbals/susp/susp_hit_softmall_roll3_ff.wav", seconds, 0, 3.75 - lead);
export const closedHat = (layer: number, take: number, seconds: number, semitones = 0): Audio =>
  mics(RUSTY, seconds, [["cl", 0], ["oh", -4]].map(([m, db]) => [`Samples/hihat_14/tc/${m}/ht_tc_vl${layer}_rr${(take % 4) + 1}.flac`, db as number]), semitones);
/** Hats a little open. */
export const looseHat = (layer: number, take: number, seconds: number): Audio =>
  mics(RUSTY, seconds, [["cl", 0], ["oh", -4]].map(([m, db]) => [`Samples/hihat_14/qo/${m}/ht_qo_vl${layer}_rr${(take % 4) + 1}.flac`, db as number]));
/** A brush drawn round on the snare: one stroke, cut from a long recording. */
export const brushStir = (take: number, seconds: number): Audio => {
  const a = audio(seconds), n = a.l.length;
  for (const [mic, g] of [["top", 1], ["oh", 0.6]] as const) add(a, recording(RUSTY, `Samples/snare_14/bstir/${mic}/sn_stir_dl2_rr${(take % 4) + 1}.wav`, seconds, 0, 2), 0, g);
  for (let i = 0; i < n; i++) { const g = Math.sin(Math.PI * (i / n) ** 0.7) ** 1.6; a.l[i] *= g; a.r[i] *= g; }
  return a;
};
export const kickDrum = (layer: number, take: number, seconds: number, semitones = 0): Audio =>
  mics(RUSTY, seconds, [["kick", 0], ["oh", -8]].map(([m, db]) => [`Samples/kick_24/kick/${m}/k_vl${layer}_rr${(take % 4) + 1}.flac`, db as number]), semitones);
export const crashCymbal = (layer: number, take: number, seconds: number, semitones = 0): Audio =>
  recording(RUSTY, `Samples/crash_17/cr/oh/cr_vl${layer}_rr${(take % 4) + 1}.flac`, seconds, semitones);
/** A hard crash with a soft mallet on the same cymbal and a suspended cymbal under it. The crash alone is mostly the click of the stick, and dies away at once. */
export const fullCrash = (take: number, seconds: number): Audio =>
  under(under(crashCymbal(5, take, seconds), recording(RUSTY, "Samples/crash_17/mallet/oh/cr_m_vl4_rr1.flac", seconds), -3),
    recording("VCSL", "Idiophones/Struck Idiophones/Suspended Cymbal 2/susCymb2_hit_f1.wav", seconds), -3);
/** A shake swells before its accent. This cuts it so that its loudest 10 ms comes `lead` seconds after the start. */
export function tighten(a: Audio, lead: number): Audio {
  const w = Math.round(0.01 * SR); let best = 0, at = 0;
  for (let i = 0; i + w < a.l.length; i += w >> 1) { let e = 0; for (let j = i; j < i + w; j++) e += a.l[j] ** 2 + a.r[j] ** 2; if (e > best) { best = e; at = i; } }
  const cut = Math.max(0, at - Math.round(lead * SR)), up = Math.round(lead * 0.6 * SR), l = a.l.slice(cut), r = a.r.slice(cut);
  if (cut) for (let i = 0; i < Math.min(up, l.length); i++) { l[i] *= i / up; r[i] *= i / up; }
  return { l, r };
}
/** A big shaker: even takes go away from the player, odd ones come back. */
export const shakerStroke = (take: number, seconds: number, semitones = 0): Audio => {
  const file = (dir: string, mic: string) => `Samples/perc/${dir}/shaker/LShaker_Shake1${take % 2 ? "U" : "D"}_rr${(Math.floor(take / 2) % 7) + 1}_${mic}.wav`;
  return tighten(mics("virtuosity_drums", seconds + 0.25, [[file("close", "Close"), 0], [file("room", "Far"), -9]], semitones), 0.018);
};
