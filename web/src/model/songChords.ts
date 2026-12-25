// Song chords (PLAN.md §33.5): up to LIMITS.songChords chords a song defines for itself. A cell
// selects one with flag bit 1 (FLAG_SONG_CHORD) and the low four bits of its chord byte. The
// inversion, spread and drop bits apply as for built-in chords. Slots are positional: deleting a
// chord empties its slot, and a cell on an empty slot plays its note alone.
import { BLOB, CHORDS, LIMITS } from "../contract.gen.ts";
import { chordDrop, chordInversion, chordSpread, chordType } from "./music.ts";

export interface SongChord { name: string; intervals: number[] }

export const SONG_CHORDS = LIMITS.songChords;
export const SONG_CHORD_NAME_MAX = 12;
export const [MIN_INTERVAL, MAX_INTERVAL] = BLOB.songChordIntervalRange;
/** Cell flag bit 1: the chord byte's type bits select a song chord. */
export const FLAG_SONG_CHORD = 2;
/** Preview argument bit 8: the chord byte selects a song chord (PLAN.md §33.5). */
export const PREVIEW_SONG_CHORD = 0x100;

export const emptySongChords = (): (SongChord | null)[] => Array.from({ length: SONG_CHORDS }, () => null);

/** Intervals as the engine takes them: whole, distinct, in range, ascending, at most maxChordNotes. Null if none are left. */
export function cleanIntervals(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  const set = new Set<number>();
  for (const v of raw) if (typeof v === "number" && Number.isFinite(v)) set.add(Math.max(MIN_INTERVAL, Math.min(MAX_INTERVAL, Math.round(v))));
  const out = [...set].sort((a, b) => a - b).slice(0, LIMITS.maxChordNotes);
  return out.length ? out : null;
}

/** A song's chord table from untrusted data: exactly SONG_CHORDS slots. */
export function sanitiseSongChords(raw: unknown): (SongChord | null)[] {
  const list = Array.isArray(raw) ? raw : [];
  return Array.from({ length: SONG_CHORDS }, (_, i) => {
    const r = list[i] as { name?: unknown; intervals?: unknown } | null | undefined;
    const intervals = r ? cleanIntervals(r.intervals) : null;
    if (!intervals) return null;
    const name = typeof r!.name === "string" && r!.name.trim() ? r!.name.trim().slice(0, SONG_CHORD_NAME_MAX) : `chord ${i + 1}`;
    return { name, intervals };
  });
}

/** Whether a cell's chord byte selects a song chord. */
export const isSongChord = (flags: number) => (flags & FLAG_SONG_CHORD) !== 0;

/**
 * The voicing rule of the contract's $chordVoicing, on any interval list: inversion raises the
 * lowest notes by 12, spread raises every note at an odd sorted index, and drop lowers the
 * highest. Duplicates stay: each is its own voice.
 */
export function voiceIntervals(intervals: readonly number[], byte: number): number[] {
  let notes = [...intervals].sort((x, y) => x - y);
  if (!notes.length) return [0];
  const inv = Math.min(chordInversion(byte), notes.length - 1);
  for (let i = 0; i < inv; i++) notes[i] += 12;
  notes.sort((x, y) => x - y);
  if (chordSpread(byte)) notes = notes.map((n, i) => (i % 2 === 1 ? n + 12 : n));
  notes.sort((x, y) => x - y);
  if (chordDrop(byte)) notes[notes.length - 1] -= 12;
  return notes.sort((x, y) => x - y);
}

/** The intervals a cell's chord plays, from the song table or the built-ins. [0] for none, or an empty song slot. */
export function cellChordIntervals(chords: readonly (SongChord | null)[], chord: number, flags: number): number[] {
  if (isSongChord(flags)) {
    const c = chords[chordType(chord)];
    return c ? voiceIntervals(c.intervals, chord) : [0];
  }
  const spec = CHORDS.find((c) => c.id === chordType(chord));
  return spec ? voiceIntervals(spec.intervals, chord) : [0];
}

/** A short grid label for a song chord: its first two characters, or "··" for an empty slot. */
export function songChordLabel(chords: readonly (SongChord | null)[], chord: number): string {
  const c = chords[chordType(chord)];
  return c ? (c.name + "  ").slice(0, 2) : "··";
}

/** The preview call's chord argument for a cell (bit 8 for a song chord). */
export const previewChordArg = (chord: number, flags: number) => (chord & 0xff) | (isSongChord(flags) ? PREVIEW_SONG_CHORD : 0);

/** The song's parts that hold cells. */
interface CellHolder { patterns: { cells: { chord: number; flags: number }[]; ghosts: ({ chord: number; flags: number } | null)[] }[] }

/** How many cells and ghosts select song chord `i`. */
export function songChordUses(song: CellHolder, i: number): number {
  let n = 0;
  for (const p of song.patterns) for (const c of [...p.cells, ...p.ghosts]) if (c && isSongChord(c.flags) && chordType(c.chord) === i) n++;
  return n;
}

/**
 * Point every cell and ghost on song chord `i` somewhere else, keeping its voicing bits: another
 * song chord, a built-in type, or no chord at all (null).
 */
export function replaceSongChordUses(song: CellHolder, i: number, to: { songChord: boolean; type: number } | null): void {
  for (const p of song.patterns) {
    for (const c of [...p.cells, ...p.ghosts]) {
      if (!c || !isSongChord(c.flags) || chordType(c.chord) !== i) continue;
      if (!to || (!to.songChord && to.type === 0)) { c.chord = 0; c.flags &= ~FLAG_SONG_CHORD; continue; }
      c.chord = (c.chord & 0xf0) | (to.type & 0x0f);
      c.flags = to.songChord ? c.flags | FLAG_SONG_CHORD : c.flags & ~FLAG_SONG_CHORD;
    }
  }
}

/** Intervals typed as text: numbers separated by spaces or commas. Null when nothing usable is left. */
export const parseIntervals = (text: string): number[] | null => cleanIntervals(text.split(/[\s,]+/).filter(Boolean).map(Number));
