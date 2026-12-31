// Generators: pure, seeded functions that propose ghost cells. They never touch locked cells.
import { BLOB, CHORDS } from "../contract.gen.ts";
import { makeChord, rng, voiceChord } from "../model/music.ts";
import { DEFAULT_INSTRUMENTS, ROWS, cellAt, cellIndex, emptyCell, isLocked, patternWidth, type Cell, type Pattern } from "../model/song.ts";
import { patternRows } from "../model/patternRows.ts";

export interface Ghost { row: number; channel: number; cell: Cell }

/** User probability (0..100, where 100 or more means always) → cell byte. */
export const probByte = (p: number) => (!(p < 100) ? BLOB.probAlways : Math.max(0, Math.round(p)));
const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)));
const cleanNote = (n: number) => clampInt(n, 1, 127);
/** A slot from 1 to the song's instrument count M (16 unless given). */
const cleanInst = (n: number, instruments: number = DEFAULT_INSTRUMENTS) => clampInt(n, 1, instruments);

/** Euclidean rhythm (Bresenham form): `hits` spread as evenly as possible over `steps`. */
export function euclid(hits: number, steps: number, rotate = 0): boolean[] {
  const out = new Array<boolean>(steps).fill(false);
  if (steps <= 0) return out;
  hits = Math.max(0, Math.min(hits, steps));
  for (let i = 0; i < steps; i++) {
    if ((i * hits) % steps < hits) out[(i + rotate) % steps] = true;
  }
  return out;
}

export interface EuclidParams {
  channel: number;
  hits: number;
  steps: number;
  rotate: number;
  rowsPerStep: number;
  note: number;
  inst: number;
  /** The song's instrument count M, the most `inst` can be. 16 unless given. */
  instruments?: number;
  vol: number;
  /** Random volume variation 0..1. */
  humanise: number;
  /** Probability for hits that are not on the first step of the cycle (255 = always). */
  prob: number;
  /** Clear non-hit rows in the channel (propose empty ghosts). */
  clear: boolean;
}

export function generateEuclid(p: Pattern, input: EuclidParams, seed: number): Ghost[] {
  const r = rng(seed);
  const params = {
    ...input,
    channel: clampInt(input.channel, 0, patternWidth(p) - 1),
    steps: clampInt(input.steps, 1, 64), hits: clampInt(input.hits, 0, 64), rotate: clampInt(input.rotate, 0, 63),
    rowsPerStep: clampInt(input.rowsPerStep, 1, 16), note: cleanNote(input.note), inst: cleanInst(input.inst, input.instruments),
    vol: clampInt(input.vol, 1, 64), prob: probByte(input.prob),
  };
  const rhythm = euclid(params.hits, params.steps, params.rotate);
  const out: Ghost[] = [];
  for (let row = 0; row < patternRows(p); row++) {
    const existing = cellAt(p, row, params.channel);
    if (isLocked(existing)) continue;
    const onGrid = row % params.rowsPerStep === 0;
    const step = Math.floor(row / params.rowsPerStep) % params.steps;
    if (onGrid && rhythm[step]) {
      const vol = Math.max(1, Math.min(64, Math.round(params.vol * (1 - params.humanise * r()))));
      const cell = { ...emptyCell(), note: params.note, inst: params.inst, vol, prob: step === 0 ? BLOB.probAlways : params.prob };
      out.push({ row, channel: params.channel, cell });
    } else if (params.clear && existing.note !== 0) {
      out.push({ row, channel: params.channel, cell: { ...emptyCell(), fx1c: existing.fx1c, fx1p: existing.fx1p, fx2c: existing.fx2c, fx2p: existing.fx2p } });
    }
  }
  return out;
}

// ---------------------------------------------------------------- chord walker

export const SCALES: Record<string, number[]> = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};

/** Rhythm templates over 16 rows. Values are relative volume (0 = no hit). */
export const STAB_RHYTHMS: Record<string, number[]> = {
  offbeat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
  "dub 3+3+2": [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0],
  sparse: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  push: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0.7, 0, 0, 1, 0, 0],
};

export interface ChordWalkParams {
  channel: number;
  inst: number;
  /** The song's instrument count M, the most `inst` can be. 16 unless given. */
  instruments?: number;
  /** Root of the key as MIDI note, for example 48 = C-3. */
  key: number;
  scale: keyof typeof SCALES;
  /** Chord type ids the walker may use. */
  vocabulary: number[];
  rhythm: keyof typeof STAB_RHYTHMS;
  /** Bars (16 rows) per chord change. 0 = keep one chord. */
  barsPerChange: number;
  vol: number;
  /** Chance 0..1 that a hit gets a delay throw (T00). */
  throwChance: number;
  /** Probability for non-downbeat hits (255 = always). */
  prob: number;
}

const DEGREE_WEIGHTS = [5, 0.5, 2, 2.5, 2, 2.5, 2];

/** Find the voicing (inversion, spread) of a chord whose notes sit closest to `target`. */
function closestVoicing(root: number, type: number, target: number[] | null): { root: number; chord: number } {
  let best = { root, chord: makeChord(type), cost: Infinity };
  for (const shift of [-12, 0]) {
    for (let inv = 0; inv < 4; inv++) {
      for (const spread of [false, true]) {
        const chord = makeChord(type, inv, spread);
        const notes = voiceChord(chord).map((n) => n + root + shift);
        const centre = notes.reduce((a, b) => a + b, 0) / notes.length;
        let cost = Math.abs(centre - 58) * 0.3; // keep the stab around A#3
        if (target) {
          for (const n of notes) cost += Math.min(...target.map((t) => Math.abs(t - n)));
        }
        if (cost < best.cost) best = { root: root + shift, chord, cost };
      }
    }
  }
  return { root: best.root, chord: best.chord };
}

export function generateChordWalk(p: Pattern, input: ChordWalkParams, seed: number): Ghost[] {
  const r = rng(seed);
  const vocabulary = input.vocabulary.filter((t) => CHORDS.some((c) => c.id === t));
  const params = {
    ...input, channel: clampInt(input.channel, 0, patternWidth(p) - 1), key: cleanNote(input.key), inst: cleanInst(input.inst, input.instruments), vol: clampInt(input.vol, 1, 64),
    prob: probByte(input.prob), barsPerChange: clampInt(input.barsPerChange, 0, 4),
    vocabulary: vocabulary.length ? vocabulary : [3],
  };
  const scale = SCALES[params.scale];
  const pick = <T>(xs: T[], w?: number[]) => {
    const weights = w ?? xs.map(() => 1);
    let t = r() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < xs.length; i++) if ((t -= weights[i]) <= 0) return xs[i];
    return xs[xs.length - 1];
  };
  const rhythm = STAB_RHYTHMS[params.rhythm];
  const rowsPerChange = params.barsPerChange > 0 ? params.barsPerChange * 16 : ROWS;
  const out: Ghost[] = [];
  let prev: number[] | null = null;
  let current = { root: params.key, chord: makeChord(params.vocabulary[0] ?? 3) };
  for (let row = 0; row < patternRows(p); row++) {
    if (row % rowsPerChange === 0) {
      const degree = row === 0 ? 0 : pick(scale.map((_, i) => i), DEGREE_WEIGHTS);
      const type = pick(params.vocabulary);
      current = closestVoicing(params.key + scale[degree], type, prev);
      prev = voiceChord(current.chord).map((n) => n + current.root);
    }
    const existing = cellAt(p, row, params.channel);
    if (isLocked(existing)) continue;
    const level = rhythm[row % 16];
    if (level > 0) {
      const throwIt = r() < params.throwChance;
      out.push({
        row, channel: params.channel,
        cell: {
          ...emptyCell(), note: current.root, inst: params.inst, chord: current.chord,
          vol: Math.max(1, Math.min(64, Math.round(params.vol * level * (0.85 + 0.15 * r())))),
          prob: row % 16 === rhythm.indexOf(1) ? BLOB.probAlways : params.prob,
          fx1c: throwIt ? "T".charCodeAt(0) : existing.fx1c,
          fx1p: throwIt ? 0 : existing.fx1p,
          fx2c: existing.fx2c, fx2p: existing.fx2p,
        },
      });
    } else if (existing.note !== 0) {
      out.push({ row, channel: params.channel, cell: { ...emptyCell(), fx1c: existing.fx1c, fx1p: existing.fx1p, fx2c: existing.fx2c, fx2p: existing.fx2p } });
    }
  }
  return out;
}

// ---------------------------------------------------------------- ghost layer operations

export function applyGhosts(p: Pattern, ghosts: Ghost[]): void {
  const width = patternWidth(p);
  for (const g of ghosts) {
    if (!(g.row >= 0 && g.row < patternRows(p) && g.channel >= 0 && g.channel < width)) continue;
    const i = cellIndex(g.row, g.channel, width);
    if (!isLocked(p.cells[i])) p.ghosts[i] = g.cell;
  }
}

export interface Region { row0: number; row1: number; ch0: number; ch1: number }

const inRegion = (i: number, reg: Region | null, width: number) => {
  if (!reg) return true;
  const row = Math.floor(i / width), ch = i % width;
  return row >= reg.row0 && row <= reg.row1 && ch >= reg.ch0 && ch <= reg.ch1;
};

/** Copy ghosts into real cells. Returns the number of cells changed. */
export function acceptGhosts(p: Pattern, reg: Region | null): number {
  let n = 0;
  const width = patternWidth(p);
  p.ghosts.forEach((g, i) => {
    if (!g || !inRegion(i, reg, width) || isLocked(p.cells[i])) return;
    p.cells[i] = { ...g, flags: p.cells[i].flags };
    p.ghosts[i] = null;
    n++;
  });
  return n;
}

export function rejectGhosts(p: Pattern, reg: Region | null): number {
  let n = 0;
  const width = patternWidth(p);
  p.ghosts.forEach((g, i) => {
    if (g && inRegion(i, reg, width)) { p.ghosts[i] = null; n++; }
  });
  return n;
}

export const hasGhosts = (p: Pattern) => p.ghosts.some((g) => g !== null);

// ---------------------------------------------------------------- density and humanise

export interface DensityParams {
  channel: number;
  /** Target share of grid positions with a hit, 0..1. */
  density: number;
  rowsPerStep: number;
  /** Random volume variation 0..1, applied to every kept hit. */
  humanise: number;
  /** Maximum random micro offset in 1/96 rows (0 = keep timing). */
  microJitter: number;
  /** Probability for added hits, 0..100 (100 = always). */
  prob: number;
}

const isHit = (c: Cell) => c.note >= 1 && c.note <= 127;

/** How strongly a row is felt as a beat: bar start > beat > offbeat > sixteenth. */
function rowStrength(row: number): number {
  return row % 16 === 0 ? 4 : row % 4 === 0 ? 3 : row % 2 === 0 ? 2 : 1;
}

export function generateDensity(p: Pattern, input: DensityParams, seed: number): Ghost[] {
  const r = rng(seed);
  const ch = clampInt(input.channel, 0, patternWidth(p) - 1);
  const step = clampInt(input.rowsPerStep, 1, 16);
  const grid = Array.from({ length: Math.ceil(patternRows(p) / step) }, (_, i) => i * step);
  const cells = grid.map((row) => ({ row, cell: cellAt(p, row, ch) }));
  const free = cells.filter((x) => !isLocked(x.cell));
  const hits = free.filter((x) => isHit(x.cell));
  const lockedHits = cells.filter((x) => isLocked(x.cell) && isHit(x.cell)).length;
  const want = Math.round(Math.max(0, Math.min(1, input.density)) * grid.length) - lockedHits;
  const template = hits[0]?.cell ?? cells.find((x) => isHit(x.cell))?.cell;
  const out = new Map<number, Cell>();

  if (want < hits.length) {
    // Remove the weakest positions first, with seeded tie-breaking.
    const ranked = hits.map((x) => ({ ...x, key: rowStrength(x.row) + r() * 0.9 })).sort((a, b) => a.key - b.key);
    for (const x of ranked.slice(0, hits.length - want)) {
      out.set(x.row, { ...emptyCell(), fx1c: x.cell.fx1c, fx1p: x.cell.fx1p, fx2c: x.cell.fx2c, fx2p: x.cell.fx2p });
    }
  } else if (want > hits.length && template) {
    // Add on empty positions, favouring offbeats (dub hats and percussion live there).
    const empty = free.filter((x) => x.cell.note === 0);
    const ranked = empty.map((x) => ({ ...x, key: (rowStrength(x.row) === 2 ? 2 : rowStrength(x.row) === 1 ? 1 : 0.5) + r() })).sort((a, b) => b.key - a.key);
    for (const x of ranked.slice(0, want - hits.length)) {
      out.set(x.row, { ...x.cell, note: template.note, inst: template.inst, vol: template.vol, chord: template.chord, prob: probByte(input.prob) });
    }
  }
  // Humanise every hit that remains.
  for (const x of free) {
    const base = out.get(x.row) ?? (isHit(x.cell) ? x.cell : null);
    if (!base || !isHit(base)) continue;
    let changed = false;
    const c = { ...base };
    if (input.humanise > 0) {
      const v = c.vol === BLOB.volumeEmpty ? 64 : c.vol;
      c.vol = clampInt(v * (1 - Math.min(1, input.humanise) * r() * 0.6), 1, 64);
      changed = true;
    }
    if (input.microJitter > 0) {
      const j = clampInt(input.microJitter, 0, 48);
      c.micro = clampInt((r() * 2 - 1) * j, -48, 48);
      changed = true;
    }
    if (changed) out.set(x.row, c);
  }
  return [...out].map(([row, cell]) => ({ row, channel: ch, cell }));
}

// ---------------------------------------------------------------- mutate

export type MutateOp = "rotate" | "reverse" | "swap" | "shuffle velocity";

export interface MutateParams { region: Region; op: MutateOp; amount: number }

/** Rearrange cells per channel inside a region. Locked cells stay in place and are skipped. */
export function generateMutate(p: Pattern, input: MutateParams, seed: number): Ghost[] {
  const r = rng(seed);
  const reg = input.region;
  const out: Ghost[] = [];
  for (let ch = Math.max(0, reg.ch0); ch <= Math.min(reg.ch1, patternWidth(p) - 1); ch++) {
    const rows: number[] = [];
    for (let row = reg.row0; row <= reg.row1; row++) if (!isLocked(cellAt(p, row, ch))) rows.push(row);
    const src = rows.map((row) => cellAt(p, row, ch));
    let dst = src.map((c) => ({ ...c }));
    const n = src.length;
    if (n < 2) continue;
    switch (input.op) {
      case "rotate": {
        const k = ((Math.round(input.amount) % n) + n) % n;
        dst = src.map((_, i) => ({ ...src[(i - k + n) % n] }));
        break;
      }
      case "reverse":
        dst = [...src].reverse().map((c) => ({ ...c }));
        break;
      case "swap":
        for (let i = 0; i + 1 < n; i++) {
          if ((isHit(dst[i]) || isHit(dst[i + 1])) && r() < Math.min(1, input.amount)) {
            [dst[i], dst[i + 1]] = [dst[i + 1], dst[i]];
            i++;
          }
        }
        break;
      case "shuffle velocity": {
        const vols = dst.filter(isHit).map((c) => c.vol);
        for (let i = vols.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [vols[i], vols[j]] = [vols[j], vols[i]]; }
        let k = 0;
        for (const c of dst) if (isHit(c)) c.vol = vols[k++];
        break;
      }
    }
    rows.forEach((row, i) => {
      if (JSON.stringify(dst[i]) !== JSON.stringify(src[i])) out.push({ row, channel: ch, cell: { ...dst[i], flags: 0 } });
    });
  }
  return out;
}

// ---------------------------------------------------------------- dub-move sprinkler

export interface SprinkleParams {
  channel: number;
  /** 0..1: how many candidate places get a move. */
  density: number;
  throws: boolean;
  sendSwells: boolean;
  feedbackSwells: boolean;
  /** Base values the swells return to (byte form, from the song). */
  baseSendByte: number;
  baseFeedbackByte: number;
}

/** Put an effect command into a free fx slot; returns null when both slots are busy with other commands. */
function withFx(c: Cell, cmd: number, param: number): Cell | null {
  if (c.fx1c === cmd || c.fx1c === 0) return { ...c, fx1c: cmd, fx1p: param };
  if (c.fx2c === cmd || c.fx2c === 0) return { ...c, fx2c: cmd, fx2p: param };
  return null;
}

const T = "T".charCodeAt(0), S = "S".charCodeAt(0), F = "F".charCodeAt(0);

export function generateSprinkle(p: Pattern, input: SprinkleParams, seed: number): Ghost[] {
  const r = rng(seed);
  const ch = clampInt(input.channel, 0, patternWidth(p) - 1);
  const d = Math.max(0, Math.min(1, input.density));
  const cells = new Map<number, Cell>();
  const get = (row: number) => cells.get(row) ?? cellAt(p, row, ch);
  const next = (row: number, cmd: number, param: number) =>
    isLocked(cellAt(p, row, ch)) ? null : withFx(get(row), cmd, param);
  const put = (row: number, cmd: number, param: number) => {
    const n = next(row, cmd, param);
    if (n) cells.set(row, n);
    return !!n;
  };
  /** A swell and its reset go in together or not at all, so a swell never stays up. */
  const putPair = (a: number, b: number, cmd: number, up: number, down: number) => {
    if (!next(a, cmd, up) || !next(b, cmd, down)) return;
    put(a, cmd, up);
    put(b, cmd, down);
  };
  if (input.throws) {
    // Throw hits in the second half of a bar, more often near the bar end.
    for (let row = 0; row < patternRows(p); row++) {
      if (!isHit(cellAt(p, row, ch))) continue;
      const pos = row % 16;
      const weight = pos >= 12 ? 1 : pos >= 8 ? 0.6 : 0.2;
      if (r() < d * weight) put(row, T, 0);
    }
  }
  // Swells need a whole bar, so that each one ends before its pattern does.
  const rows = patternRows(p), bars = Math.floor(rows / 16);
  for (let bar = 0; bar < bars; bar++) {
    if (input.sendSwells && r() < d) {
      const start = bar * 16 + 12 + Math.floor(r() * 3);
      putPair(start, (bar * 16 + 16) % rows, S, 0xe0, input.baseSendByte);
    }
  }
  if (bars && input.feedbackSwells && r() < d + 0.2) {
    const bar = Math.max(0, bars - 1 - Math.floor(r() * 2 * d));
    const start = bar * 16 + 8 + Math.floor(r() * 4);
    putPair(start, Math.min(rows - 1, bar * 16 + 15), F, 0xe8, input.baseFeedbackByte);
  }
  return [...cells].map(([row, cell]) => ({ row, channel: ch, cell }));
}
