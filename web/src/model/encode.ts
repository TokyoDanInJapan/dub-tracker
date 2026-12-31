// Encodes a Song into the engine's binary blob (spec/contract.json "blob").
import { BLOB, BLOB_VERSION, CH, CHANNEL_PARAMS, G, GLOBAL_PARAMS, LIMITS, type ParamSpec } from "../contract.gen.ts";
import {
  DEFAULT_INSTRUMENTS, MAX_CHANNELS, MAX_INSTRUMENTS, MAX_LANES, ROWS, channelCount, instrumentCount, instrumentType, isLocked,
  type Cell, type Lane, type Pattern, type Song,
} from "./song.ts";
import { ctxChannels, globalId, insertTypeSpec, laneInterpAllowed, type ParamCtx } from "./params.ts";
import { patternRows } from "./patternRows.ts";
import { validDuckCode, validDuckValue } from "./duck.ts";
import { MAX_SONG_LANES, MAX_SONG_POINTS_TOTAL, sanitiseSongLanes, totalSongPoints, type SongLane } from "./songLanes.ts";

export interface EncodeOptions {
  /** Merge ghost cells over real cells (audition mode). */
  mergeGhosts?: boolean;
}

const align4 = (n: number) => Math.ceil(n / 4) * 4;
const DUCK_ID = globalId(G.duckSource);

/**
 * Where each section starts in a version 20 blob of `channels` channels and `instruments`
 * instrument slots: N channel records from channelParamsOffset, N × insertSlots
 * insert records, the M instrument records (I = 320 + 384N), the song chords (H = I + 256M), the
 * orders (H + 128), the length of each of the `patterns` and the cells.
 */
export function blobLayout(channels: number, orderLength: number, instruments: number, patterns: number) {
  if (!(Number.isInteger(channels) && channels >= 1 && channels <= MAX_CHANNELS)) throw new Error(`channel count ${channels} out of range`);
  if (!(Number.isInteger(instruments) && instruments >= 1 && instruments <= MAX_INSTRUMENTS)) throw new Error(`instrument count ${instruments} out of range`);
  const inserts = BLOB.channelParamsOffset + channels * BLOB.channelRecordSize;
  const records = inserts + channels * LIMITS.insertSlots * BLOB.insertRecordSize;
  const songChords = records + instruments * BLOB.instrumentRecordSize;
  const orders = songChords + LIMITS.songChords * BLOB.songChordRecordSize;
  const lengths = align4(orders + orderLength * 2);
  const cells = lengths + align4(patterns);
  return { inserts, instruments: records, songChords, orders, lengths, cells, patternBytes: ROWS * channels * BLOB.cellSize };
}

/**
 * The lanes the engine gets for a pattern of a song: automatable on that song (pass the song, or
 * a channel count for a song without inserts), and unique by target. The length and the writer
 * both use this, so they never disagree.
 */
export function encodedLanes(p: Pattern, channels: ParamCtx): Lane[] {
  const seen = new Set<number>();
  return p.lanes.filter((l) => {
    if (laneInterpAllowed(l.target, channels) === "none" || seen.has(l.target)) return false;
    seen.add(l.target);
    return true;
  });
}

/**
 * Blob size for a song of `channels` channels and `instruments` slots (16 unless given). `patterns`
 * is the pattern list, or a count of patterns with no lanes. Version 13 and later store pattern
 * lanes sparsely: a u16 count per pattern, padded to 4 bytes, then the active records.
 */
export function blobLength(patterns: number | readonly Pattern[], orderLength: number, songLanes: readonly SongLane[], channels: ParamCtx, instruments: number = DEFAULT_INSTRUMENTS): number {
  const numPatterns = typeof patterns === "number" ? patterns : patterns.length;
  const records = typeof patterns === "number" ? 0 : patterns.reduce((n, p) => n + encodedLanes(p, channels).length, 0);
  const lanes = align4(numPatterns * 2) + records * BLOB.laneRecordSize;
  const at = blobLayout(ctxChannels(channels), orderLength, instruments, numPatterns);
  return at.cells + numPatterns * at.patternBytes + lanes + songLanesBytes(songLanes);
}

/** The v8 song-lane suffix: always present, even with no lanes. */
const songLanesBytes = (lanes: readonly SongLane[]) =>
  BLOB.songLanes.suffixSize + lanes.reduce((n, l) => n + BLOB.songLanes.recordHeaderSize + l.points.length * BLOB.songLanes.pointSize, 0);

export function encodeSong(song: Song, opts: EncodeOptions = {}): ArrayBuffer {
  const numPatterns = song.patterns.length;
  const orderLength = song.order.length;
  const n = channelCount(song);
  const m = instrumentCount(song);
  const at = blobLayout(n, orderLength, m, numPatterns);
  song.patterns.forEach((p, i) => {
    if (p.cells.length !== ROWS * n || p.ghosts.length !== ROWS * n) throw new Error(`pattern ${i} is not ${n} channels wide`);
  });
  if (numPatterns < 1 || numPatterns > LIMITS.maxPatterns) throw new Error(`pattern count ${numPatterns} out of range`);
  if (orderLength < 1 || orderLength > LIMITS.maxOrders) throw new Error(`order length ${orderLength} out of range`);
  // Song lanes as the engine will see them: sanitised against this order list. A song with more
  // valid lanes than the engine takes is an error, not a silent cut.
  const songLanes = sanitiseSongLanes(song.songLanes, orderLength, undefined, Infinity, Infinity, song);
  if (songLanes.length > MAX_SONG_LANES) throw new Error(`${songLanes.length} song lanes, more than the limit of ${MAX_SONG_LANES}`);
  const points = totalSongPoints(songLanes);
  if (points > MAX_SONG_POINTS_TOTAL) throw new Error(`${points} song lane points, more than the limit of ${MAX_SONG_POINTS_TOTAL}`);
  // Pattern lanes past the limit are an error too, not a silent cut.
  const patternLanes = song.patterns.map((p) => encodedLanes(p, song));
  patternLanes.forEach((l, i) => { if (l.length > MAX_LANES) throw new Error(`pattern ${i} has ${l.length} lanes, more than the limit of ${MAX_LANES}`); });
  const total = blobLength(song.patterns, orderLength, songLanes, song, m);
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);

  // Header
  for (let i = 0; i < 4; i++) u8[i] = BLOB.magic.charCodeAt(i);
  v.setUint16(4, BLOB_VERSION, true);
  v.setUint16(6, BLOB.headerSize, true);
  v.setUint32(8, total, true);
  u8[12] = n;
  u8[13] = ROWS;
  u8[14] = song.ticksPerRow;
  u8[15] = m; // instrumentCount (version 18)
  v.setUint16(16, numPatterns, true);
  v.setUint16(18, orderLength, true);
  v.setFloat32(20, song.bpm, true);
  v.setFloat32(24, song.swing, true);
  v.setUint32(28, song.seed >>> 0, true);

  // Params: only defined slots are written (unused slots stay 0), clamped to the contract range.
  const writeParams = (base: number, specs: readonly ParamSpec[], values: number[]) => {
    for (const p of specs) v.setFloat32(base + p.index * 4, clampParam(p, values[p.index]), true);
  };
  writeParams(BLOB.globalParamsOffset, GLOBAL_PARAMS, song.globals);
  // The engine takes a duck source only below the song's channel count, or none.
  const duck = BLOB.globalParamsOffset + G.duckSource * 4;
  v.setFloat32(duck, validDuckValue(v.getFloat32(duck, true), n), true);
  for (let ch = 0; ch < n; ch++) {
    const base = BLOB.channelParamsOffset + ch * BLOB.channelRecordSize;
    writeParams(base, CHANNEL_PARAMS, song.channels[ch].params);
    // The engine takes a default instrument only from 1 to M.
    const slot = base + CH.defaultInstrument * 4;
    v.setFloat32(slot, Math.min(v.getFloat32(slot, true), m), true);
  }
  // Inserts (v17): a type, then its params. An empty slot stays all zero.
  for (let ch = 0; ch < n; ch++) {
    for (let slot = 0; slot < LIMITS.insertSlots; slot++) {
      const ins = song.channels[ch].inserts?.[slot];
      const type = ins ? insertTypeSpec(ins.type) : undefined;
      if (!ins || !type) continue;
      const base = at.inserts + (ch * LIMITS.insertSlots + slot) * BLOB.insertRecordSize;
      v.setUint32(base, ins.type, true);
      writeParams(base + 4, type.params, ins.params);
    }
  }
  for (let s = 0; s < m; s++) {
    const base = at.instruments + s * BLOB.instrumentRecordSize;
    const ins = song.instruments[s];
    v.setUint32(base, ins ? ins.type : 0, true);
    if (!ins) continue;
    writeParams(base + 4, instrumentType(ins.type)!.params, ins.params);
  }

  // Song chords (v17): a count, the intervals ascending, then zero padding. An empty slot stays all zero.
  for (let i = 0; i < LIMITS.songChords; i++) {
    const c = song.chords?.[i];
    if (!c?.intervals.length) continue;
    const base = at.songChords + i * BLOB.songChordRecordSize;
    u8[base] = c.intervals.length;
    c.intervals.forEach((x, k) => v.setInt8(base + 1 + k, x));
  }

  // Orders
  for (let i = 0; i < orderLength; i++) v.setUint16(at.orders + i * 2, song.order[i], true);

  // Rows that each pattern plays (v20)
  song.patterns.forEach((p, i) => { u8[at.lengths + i] = patternRows(p); });

  // Patterns: rows of N cells.
  let off = at.cells;
  for (const p of song.patterns) {
    for (let i = 0; i < ROWS * n; i++) {
      const g = opts.mergeGhosts && !isLocked(p.cells[i]) ? p.ghosts[i] : null;
      writeCell(u8, v, off, g ?? p.cells[i], m);
      off += BLOB.cellSize;
    }
  }

  // Automation lanes (v13, sparse): a count per pattern, padding, then the active records.
  // Invalid or duplicate lanes are left out, so the engine never rejects a song for a lane.
  patternLanes.forEach((l, i) => v.setUint16(off + i * 2, l.length, true));
  off += align4(numPatterns * 2);
  for (const lanes of patternLanes) {
    for (const lane of lanes) {
      writeLane(v, off, lane, song);
      off += BLOB.laneRecordSize;
    }
  }

  // Song lanes (v8): a count, then each lane's header and its sparse points.
  const SL = BLOB.songLanes;
  v.setUint16(off, songLanes.length, true);
  v.setUint16(off + 2, 0, true);
  off += SL.suffixSize;
  for (const l of songLanes) {
    const interp = l.interp === 1 && laneInterpAllowed(l.target, song) === "linear" ? BLOB.laneInterpolation.linear : BLOB.laneInterpolation.step;
    v.setUint16(off, l.target, true);
    v.setUint8(off + 2, interp);
    v.setUint8(off + 3, 0);
    v.setUint16(off + 4, l.points.length, true);
    v.setUint16(off + 6, 0, true);
    off += SL.recordHeaderSize;
    for (const p of l.points) {
      const q = Math.round(p.value * BLOB.pointMax);
      v.setUint16(off, p.pos, true);
      v.setUint16(off + 2, l.target === DUCK_ID ? validDuckCode(q, n) : q, true);
      off += SL.pointSize;
    }
  }
  if (off !== total) throw new Error(`encoder wrote ${off} bytes, expected ${total}`);
  return buf;
}

function writeLane(v: DataView, off: number, lane: Lane, song: Song) {
  const channels = channelCount(song);
  const interp = lane.interp === 1 && laneInterpAllowed(lane.target, song) === "linear" ? BLOB.laneInterpolation.linear : BLOB.laneInterpolation.step;
  v.setUint16(off + BLOB.lane[0].offset, lane.target, true);
  v.setUint8(off + BLOB.lane[1].offset, interp);
  v.setUint8(off + BLOB.lane[2].offset, 0);
  for (let r = 0; r < ROWS; r++) {
    const x = lane.points[r];
    const ok = typeof x === "number" && Number.isFinite(x);
    const u = ok ? Math.round(Math.max(0, Math.min(1, x)) * BLOB.pointMax) : BLOB.pointEmpty;
    v.setUint16(off + BLOB.lane[3].offset + r * 2, ok && lane.target === DUCK_ID ? validDuckCode(u, channels) : u, true);
  }
}

/** Clamp to the range as the engine sees it (f32), and round enums. */
export function clampParam(p: ParamSpec, value: number | undefined): number {
  let x = typeof value === "number" && Number.isFinite(value) ? value : p.default;
  if (p.curve === "enum" || p.curve === "toggle") x = Math.round(x);
  const lo = Math.fround(p.min), hi = Math.fround(p.max);
  const f = Math.fround(x);
  return f < lo ? lo : f > hi ? hi : f;
}

/** A cell's bytes. An instrument outside 0 to M, the song's count, is written as 0, so the engine never rejects a song for it. */
function writeCell(u8: Uint8Array, v: DataView, off: number, c: Cell, instruments: number) {
  u8[off] = c.note;
  u8[off + 1] = c.inst >= 0 && c.inst <= instruments ? c.inst : 0;
  u8[off + 2] = c.vol;
  u8[off + 3] = c.chord;
  u8[off + 4] = c.prob;
  u8[off + 5] = c.cond;
  v.setInt8(off + 6, c.micro);
  u8[off + 7] = c.flags;
  u8[off + 8] = c.fx1c;
  u8[off + 9] = c.fx1p;
  u8[off + 10] = c.fx2c;
  u8[off + 11] = c.fx2p;
}
