// Note names, chord voicing, param curves and the probability hash (mirrors the engine).
import { CHORDS, COMMANDS, HASH, type ParamSpec } from "../contract.gen.ts";

const NAMES = ["C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"];

/** MIDI 60 → "C-4". */
export function noteName(n: number): string {
  if (n === 254) return "OFF";
  if (n < 1 || n > 127) return "···";
  return NAMES[n % 12] + Math.floor(n / 12 - 1);
}

export const midiToHz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// ---------------------------------------------------------------- chords

export const chordType = (b: number) => b & 0x0f;
export const chordInversion = (b: number) => (b >> 4) & 0x03;
export const chordSpread = (b: number) => (b & 0x40) !== 0;
export const chordDrop = (b: number) => (b & 0x80) !== 0;
export const makeChord = (type: number, inversion = 0, spread = false, drop = false) =>
  (type & 0x0f) | ((inversion & 3) << 4) | (spread ? 0x40 : 0) | (drop ? 0x80 : 0);

/** Semitone offsets from the root after voicing, per the contract's $chordVoicing rule. */
export function voiceChord(b: number): number[] {
  const spec = CHORDS.find((c) => c.id === chordType(b));
  if (!spec) return [0];
  let notes = [...spec.intervals].sort((x, y) => x - y);
  const inv = Math.min(chordInversion(b), notes.length - 1);
  for (let i = 0; i < inv; i++) notes[i] += 12;
  notes.sort((x, y) => x - y);
  if (chordSpread(b)) notes = notes.map((n, i) => (i % 2 === 1 ? n + 12 : n));
  notes.sort((x, y) => x - y);
  if (chordDrop(b)) notes[notes.length - 1] -= 12;
  return notes.sort((x, y) => x - y);
}

export function chordLabel(b: number): string {
  const spec = CHORDS.find((c) => c.id === chordType(b));
  return spec ? spec.label : "··";
}

// ---------------------------------------------------------------- curves

export function byteToValue(p: ParamSpec, x: number): number {
  switch (p.curve) {
    case "lin": return p.min + ((p.max - p.min) * x) / 255;
    case "exp": return p.min * Math.pow(p.max / p.min, x / 255);
    case "enum": return Math.min(x, p.max);
    case "toggle": return x !== 0 ? 1 : 0;
    case "bipolar": {
      const u = Math.max(-1, Math.min(1, (x - 128) / 127));
      const mid = (p.min + p.max) / 2;
      return mid + (u * (p.max - p.min)) / 2;
    }
  }
}

export function valueToByte(p: ParamSpec, v: number): number {
  const clamp = (x: number) => Math.max(0, Math.min(255, Math.round(x)));
  switch (p.curve) {
    case "lin": return clamp(((v - p.min) / (p.max - p.min)) * 255);
    case "exp": return clamp((Math.log(v / p.min) / Math.log(p.max / p.min)) * 255);
    case "enum": return clamp(v);
    case "toggle": return v ? 1 : 0;
    case "bipolar": {
      const mid = (p.min + p.max) / 2;
      return clamp(128 + ((v - mid) / ((p.max - p.min) / 2)) * 127);
    }
  }
}

/** Value → 0..1 slider position. */
export function toNorm(p: ParamSpec, v: number): number {
  if (p.curve === "exp") return Math.log(v / p.min) / Math.log(p.max / p.min);
  return (v - p.min) / (p.max - p.min);
}

export function fromNorm(p: ParamSpec, n: number): number {
  n = Math.max(0, Math.min(1, n));
  if (p.curve === "exp") return p.min * Math.pow(p.max / p.min, n);
  const v = p.min + n * (p.max - p.min);
  return p.curve === "enum" || p.curve === "toggle" ? Math.round(v) : v;
}

export function formatValue(p: ParamSpec, v: number): string {
  if (p.unit === "Hz") return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`;
  if (p.unit === "s") return v < 0.001 ? `${(v * 1000).toFixed(1)}ms` : v < 1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`;
  if (p.curve === "enum" || p.curve === "toggle") return String(Math.round(v));
  if (p.unit === "semitones" || p.unit === "cents") return v.toFixed(1);
  return v.toFixed(2);
}

export const commandByLetter = (code: number) => COMMANDS.find((c) => c.code === code);

// ---------------------------------------------------------------- hash

export function hash(seed: number, pattern: number, row: number, channel: number, pass: number): number {
  let x = (seed ^ Math.imul(pattern, HASH.K1) ^ Math.imul(row, HASH.K2) ^ Math.imul(channel, HASH.K3) ^ Math.imul(pass, HASH.K4)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, HASH.M1) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, HASH.M2) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

/** Whether a note cell plays on the given pass (probability and condition). */
export function cellPlays(seed: number, pattern: number, row: number, channel: number, pass: number, prob: number, cond: number): boolean {
  if (cond !== 0) {
    const a = cond >> 4, b = cond & 15;
    if (pass % b !== a - 1) return false;
  }
  if (prob === 255) return true;
  return hash(seed, pattern, row, channel, pass) % 100 < prob;
}

// ---------------------------------------------------------------- seeded RNG for generators

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
