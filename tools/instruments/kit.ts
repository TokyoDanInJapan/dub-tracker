// Turn a song written for synth instruments into one that plays samples, modelled or recorded. The notes stay in the track module.
// A kit says, for an instrument slot, how to make the sound. planKit() finds every note, chord and loudness that the slot plays,
// gives each its own sample and sampler instrument, and points the cells at them. A chord is one sample: its strings ring together,
// and it takes one voice. build.ts makes the audio, and writes the hashes that the song needs to tracks/samples/<track>.ts.
import { CH, INST_TYPE, LIMITS } from "../../web/src/contract.gen.ts";
import { newInstrument, type Cell, type Song } from "../../web/src/model/song.ts";
import { cellChordIntervals, FLAG_SONG_CHORD } from "../../web/src/model/songChords.ts";
import { type Audio, seedOf } from "./dsp.ts";
import type { Struck } from "./models.ts";

/** What one sample must be: the notes from the lowest, how hard (0 to 1), and a seed for this take. */
export interface Hit { notes: number[]; vel: number; seed: number; take: number }
export interface Sound {
  /** The name of the samples and instruments. */
  name: string;
  make: (hit: Hit) => Audio;
  /** Takes that alternate when a note comes again, so no two neighbours are the same recording. Default 1. */
  takes?: number;
  /** Loudness layers: the softest vol/64 of each, from the hardest. Default one layer, at `vel`. The cell's volume still sets the level. */
  layers?: { from: number; vel: number }[];
  /** Single notes this close (in semitones) may share a sample, which is then repitched. Default 0. */
  share?: number;
  /** The slot's note does not matter (drums): every note uses the same samples, at their own pitch. */
  drum?: boolean;
  /** Width: 0 is mono, 1 as the model gives it. Default 1, drums 0.5. The low end is always mono. The channel's own width is turned off. */
  width?: number;
  /** Store it at half the sample rate, which halves its memory. For dark sounds, with nothing above 8 kHz. */
  half?: boolean;
  /** Sampler params. `release` is how fast the damper falls after a gate or note off. */
  params?: Record<string, number>;
}
export type Kit = Record<number, Sound>;
export interface Sample { file: string; slot: number; sound: Sound; hit: Hit }

const NOTE_OFF = 254;
/** The notes of a cell, from the lowest. */
export function notesOf(song: Song, c: Cell): number[] {
  return cellChordIntervals(song.chords, c.chord, c.flags).map((i) => c.note + i).sort((a, b) => a - b);
}
/** Notes struck by a hand: from the lowest, each a little late and not quite equally loud. `spread` in seconds per note. */
export const strum = ({ notes, seed }: Hit, spread = 0.009): Struck => notes.map((n, i) => {
  const r = (k: number) => (((seedOf(`${seed}/${i}/${k}`) >>> 0) % 1000) / 1000);
  return [n, i ? spread * (i + r(1) * 0.8) : 0, -2.4 * r(2) + (i === notes.length - 1 ? 0.8 : 0)];
});

/** The song with its kit, and the samples it needs. `hashes` comes from tracks/samples/<track>.ts. */
export function planKit(song: Song, key: string, kit: Kit, hashes: Record<string, string>): { song: Song; samples: Sample[] } {
  const samples: Sample[] = [], made = new Map<string, number>(), turn = new Map<string, number>(), used = new Set(song.samples.map((x) => x.slot));
  // Single notes that share: pick the fewest samples that reach every note.
  const roots = new Map<number, Map<number, number>>();
  const cells = song.patterns.flatMap((p) => p.cells).filter((c) => c.inst && kit[c.inst] && c.note < 128);
  for (const [slot, sound] of Object.entries(kit)) {
    const notes = [...new Set(cells.filter((c) => c.inst === +slot && notesOf(song, c).length === 1).map((c) => c.note))].sort((a, b) => a - b), map = new Map<number, number>(), reach = sound.share ?? 0;
    for (let i = 0; i < notes.length;) { const low = notes[i]; let root = low; for (const n of notes) if (n - low <= reach && n > root) root = n; while (i < notes.length && notes[i] - root <= reach) map.set(notes[i++], root); }
    roots.set(+slot, map);
  }
  const tally = () => { const n = new Map<string, number>(); for (const x of samples) n.set(x.sound.name, (n.get(x.sound.name) ?? 0) + 1); return `${[...n].map(([a, b]) => `${a} ${b}`).join(", ")} so far`; };
  const freeSlot = () => { for (let i = 0; i < LIMITS.sampleSlots; i++) if (!used.has(i)) { used.add(i); return i; } throw new Error(`${key}: more than ${LIMITS.sampleSlots} samples: ${tally()}`); };
  const freeInst = () => { const i = song.instruments.findIndex((x) => !x); if (i >= 0) return i; if (song.instruments.length >= LIMITS.instrumentSlots) throw new Error(`${key}: more than ${LIMITS.instrumentSlots} instruments: ${tally()}`); return song.instruments.push(null) - 1; };
  // The synth instruments that the kit replaces make room for the samplers.
  for (const slot of Object.keys(kit)) song.instruments[+slot - 1] = null;
  const first = new Map<number, number>();
  for (const c of cells) {
    const old = c.inst, sound = kit[old], notes = sound.drum ? [60] : notesOf(song, c), single = notes.length === 1, root = sound.drum ? 60 : single ? roots.get(old)!.get(c.note)! : c.note;
    const level = Math.min(64, c.vol) / 64, layers = sound.layers ?? [{ from: 0, vel: 0.6 }], at = Math.max(0, layers.findIndex((x) => level >= x.from)), layer = level < layers[layers.length - 1].from ? layers.length - 1 : at;
    const id = `${old} ${single ? root : notes.join("-")} ${layer}`, take = (turn.get(id) ?? 0) % (sound.takes ?? 1); turn.set(id, take + 1);
    let inst = made.get(`${id} ${take}`);
    if (inst === undefined) {
      const hit: Hit = { notes: single ? [root] : notes, vel: layers[layer].vel, seed: seedOf(`${sound.name} ${id} ${take}`), take };
      const what = [sound.drum ? "" : hit.notes.map(noteName).join("-"), layers.length > 1 ? `v${layers.length - layer}` : "", (sound.takes ?? 1) > 1 ? `take${take + 1}` : ""].filter(Boolean).join(" ");
      const name = `${sound.name}${what ? ` ${what}` : ""}`, file = `${key} ${name}.wav`, slot = freeSlot();
      inst = freeInst() + 1;
      song.instruments[inst - 1] = newInstrument(INST_TYPE.sampler, name, { gain: 1, attack: 0.0005, decay: 1, sustain: 1, release: 0.12, ...sound.params, sample: slot, rootNote: root, track: sound.drum ? 0 : 1 });
      song.samples.push({ slot, name: file, hash: hashes[file] ?? "0".repeat(16) });
      samples.push({ file, slot, sound, hit }); made.set(`${id} ${take}`, inst);
      if (!first.has(old)) first.set(old, inst);
    }
    c.inst = inst;
    if (!single) { c.chord = 0; c.flags &= ~FLAG_SONG_CHORD; }
  }
  for (const c of song.patterns.flatMap((p) => p.cells)) if (c.note !== NOTE_OFF && kit[c.inst] && !cells.includes(c)) c.inst = first.get(c.inst) ?? 0;
  const di = CH.defaultInstrument; for (const ch of song.channels) if (kit[ch.params[di]]) ch.params[di] = first.get(ch.params[di]) ?? 1;
  // The samples are stereo already: a widened channel would double it. A channel that also plays synth sounds keeps its width.
  song.channels.forEach((c, ch) => { const own = song.patterns.flatMap((p) => p.cells.filter((x, i) => i % song.channels.length === ch && x.inst && x.note < 128)); if (own.length && own.every((x) => song.instruments[x.inst - 1]?.type === INST_TYPE.sampler)) c.params[CH.width] = 0; });
  return { song, samples };
}
const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
export const noteName = (n: number) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
