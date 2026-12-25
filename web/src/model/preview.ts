// Isolated previews (PLAN.md §20.3): a minimal song that plays one note or chord through one
// channel's settings and one instrument, rendered offline and played over the engine's output.
import { BLOB, CH, INST_TYPE } from "../contract.gen.ts";
import {
  DEFAULT_CHANNELS, cellIndex, emptyCell, emptySong, newPattern, samplerSlotIndex, type Channel, type Instrument, type SampleRef, type Song,
} from "./song.ts";
import { emptyInserts } from "./inserts.ts";
import { FLAG_SONG_CHORD } from "./songChords.ts";

/** A preview holds its note this long, then releases. */
export const PREVIEW_GATE_SECONDS = 2;
export const PREVIEW_RELEASE_SECONDS = 0.5;
export const PREVIEW_FADE_SECONDS = 0.04;
/** Changing how previews render invalidates cached ones. */
export const PREVIEW_POLICY = 1;
const FALLBACK_ROOT = 48; // C3

export interface PreviewRequest {
  /** The channel whose base settings the preview plays through. */
  channel: Channel;
  instrument: Instrument;
  note: number;
  chord: number;
  /** The cell's flags: bit 1 makes `chord` a song chord (PLAN.md §33.5). */
  flags?: number;
}

/** Notes 1 to 127 play. Anything else (empty, note-off) falls back to C3. */
export const previewRoot = (note: number) => (Number.isInteger(note) && note >= 1 && note <= 127 ? note : FALLBACK_ROOT);

/** When row n starts, in seconds, with swing: even rows last (1 + swing) and odd rows (1 - swing) 16ths. */
export function rowStart(n: number, bpm: number, swing: number): number {
  const straight = 60 / (bpm * 4);
  let t = 0;
  for (let r = 0; r < n; r++) t += straight * (r % 2 === 0 ? 1 + swing : 1 - swing);
  return t;
}

/** The first row that starts at or after the gate time, at this song's tempo and swing. */
export function gateRow(bpm: number, swing = 0): number {
  for (let r = 1; r < 64; r++) if (rowStart(r, bpm, swing) >= PREVIEW_GATE_SECONDS - 1e-9) return r;
  return 63;
}

/** A preview's length: the gate, then the release, then the short fade. */
export function previewSeconds(bpm: number, swing: number): number {
  return rowStart(gateRow(bpm, swing), bpm, swing) + PREVIEW_RELEASE_SECONDS + PREVIEW_FADE_SECONDS;
}

/**
 * Build the preview song from the current one. Fresh arrays throughout: nothing in the result is
 * shared with `song`, so it can be encoded after later edits without changing.
 */
export function buildPreviewSong(song: Song, req: PreviewRequest): Song {
  if (!req.instrument) throw new Error("no instrument to preview");
  // The preview song keeps 16 channels, whatever the song has: only channel 0 sounds.
  const s = emptySong(DEFAULT_CHANNELS);
  s.name = "preview";
  s.bpm = song.bpm;
  s.swing = song.swing;
  s.ticksPerRow = song.ticksPerRow;
  s.seed = song.seed;
  s.globals = song.globals.slice();
  s.channels = s.channels.map((_, i) => {
    const params = i === 0 ? req.channel.params.slice() : s.channels[i].params.slice();
    params[CH.mute] = i === 0 ? 0 : 1;
    params[CH.defaultInstrument] = 1;
    // Channel 0 plays through the channel's effects too.
    return { name: i === 0 ? "preview" : s.channels[i].name, params, inserts: i === 0 ? structuredClone(req.channel.inserts ?? emptyInserts()) : emptyInserts() };
  });
  s.chords = structuredClone(song.chords);
  const ins = structuredClone(req.instrument);
  s.instruments = s.instruments.map(() => null);
  s.instruments[0] = ins;
  // Keep only the sample this instrument plays, at its own slot.
  s.samples = [];
  if (ins.type === INST_TYPE.sampler) {
    const slotParam = ins.params[samplerSlotIndex()];
    const ref = song.samples.find((r: SampleRef) => r.slot === Math.round(slotParam));
    if (ref) s.samples = [{ ...ref }];
  }
  const p = newPattern("preview", DEFAULT_CHANNELS);
  p.cells[cellIndex(0, 0, DEFAULT_CHANNELS)] = { ...emptyCell(), note: previewRoot(req.note), inst: 1, vol: 48, chord: req.chord & 0xff, flags: (req.flags ?? 0) & FLAG_SONG_CHORD };
  p.cells[cellIndex(gateRow(song.bpm, song.swing), 0, DEFAULT_CHANNELS)] = { ...emptyCell(), note: BLOB.noteOff };
  s.patterns = [p];
  s.order = [0];
  s.macros = s.macros.map(() => null);
  return s;
}
