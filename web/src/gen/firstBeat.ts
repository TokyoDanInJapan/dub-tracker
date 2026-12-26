// The beat that the getting-started checklist writes into an empty song: kick, hat, bass and chords as ghosts, for the starter
// song's sounds (model/starter.ts). Only the chords change with the seed.
import { CH, INST_TYPE } from "../contract.gen.ts";
import { emptyCell, type Pattern, type Song } from "../model/song.ts";
import { generateChordWalk, generateEuclid, type Ghost } from "./generators.ts";

const TYPE = { kick: INST_TYPE.kick, hat: INST_TYPE.hat, sub: INST_TYPE.sub, stab: INST_TYPE.stab } as const;

export const hasNotes = (p: Pattern) => p.cells.some((c) => c.note !== 0);

/** The starter song's channel with this name and the instrument on it, or null when the song no longer has them. */
export function starterPart(song: Song, name: keyof typeof TYPE): { channel: number; inst: number } | null {
  const channel = song.channels.findIndex((c) => c.name === name), inst = song.channels[channel]?.params[CH.defaultInstrument] ?? 0;
  return song.instruments[inst - 1]?.type === TYPE[name] ? { channel, inst } : null;
}

/** The beat for this pattern, or null when the pattern has notes or the song has other sounds. */
export function firstBeat(song: Song, p: Pattern, seed: number): Ghost[] | null {
  const kick = starterPart(song, "kick"), hat = starterPart(song, "hat"), sub = starterPart(song, "sub"), stab = starterPart(song, "stab");
  if (hasNotes(p) || !kick || !hat || !sub || !stab) return null;
  const instruments = song.instruments.length;
  const chords = generateChordWalk(p, { ...stab, instruments, key: 48, scale: "minor", vocabulary: [2, 3], rhythm: "dub 3+3+2", barsPerChange: 2, vol: 58, throwChance: 0.2, prob: 100 }, seed);
  const euclid = { hits: 4, steps: 16, rowsPerStep: 1, prob: 100, clear: false, instruments };
  const bass = chords.filter((g) => g.row % 16 === 3).flatMap((g) => [6, 10].map((step): Ghost => ({
    row: g.row - 3 + step, channel: sub.channel, cell: { ...emptyCell(), note: 24 + (g.cell.note % 12), inst: sub.inst, vol: 54, fx1c: "G".charCodeAt(0), fx1p: 18 },
  })));
  return [
    ...generateEuclid(p, { ...euclid, ...kick, rotate: 0, note: 29, vol: 62, humanise: 0 }, seed),
    ...generateEuclid(p, { ...euclid, ...hat, rotate: 2, note: 60, vol: 38, humanise: 0.2 }, seed),
    ...bass, ...chords,
  ];
}
