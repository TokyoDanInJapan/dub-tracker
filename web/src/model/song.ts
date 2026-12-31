// Song model. The TypeScript song is the source of truth; the engine receives an encoded blob.
import {
  BLOB, BLOB_VERSION, CH, CHANNEL_PARAMS, CHORDS, COMMANDS, G, GLOBAL_PARAMS, INST_TYPE, INSTRUMENT_TYPES, LIMITS, PARAM_ID_SPACE,
  type InstrumentTypeSpec, type ParamSpec,
} from "../contract.gen.ts";
import { channelId, globalId, isAutomatable, isStepOnly, targetSince, type ParamCtx } from "./params.ts";
import { mapInsertChannels, emptyInserts, sanitiseInserts, type Insert } from "./inserts.ts";
import { FLAG_SONG_CHORD, emptySongChords, sanitiseSongChords, type SongChord } from "./songChords.ts";
import { emptyMacros, sanitiseMacros, type MacroSlots } from "./macros.ts";
import { migrateDuckPoint, migrateDuckValue, oldDuckNone, validDuckValue } from "./duck.ts";
import { remapEntries, sanitiseSongLanes, type SongLane } from "./songLanes.ts";
import { setPatternRows } from "./patternRows.ts";

/** Song files share the blob's version, so both move together when the contract adds params. */
export const SONG_VERSION = BLOB_VERSION;
/** The most channels a song can have, and the count a new song starts with. */
export const MAX_CHANNELS = LIMITS.channels;
export const DEFAULT_CHANNELS = LIMITS.defaultChannels;
/**
 * The most instrument slots a song can have, the count a new song starts with, and the count of
 * every song before version 18.
 */
export const MAX_INSTRUMENTS = LIMITS.instrumentSlots;
export const DEFAULT_INSTRUMENTS = LIMITS.defaultInstrumentSlots;
export const FIXED_INSTRUMENTS = LIMITS.fixedLayoutInstrumentSlots;
export const ROWS = LIMITS.rows;

export interface Cell {
  note: number; // 0 empty, 1..127 MIDI, 254 note-off
  inst: number; // 0 none, 1..M (the song's instrument count)
  vol: number; // 255 empty, 0..64
  chord: number; // bits 0-3 type, 4-5 inversion, 6 spread, 7 drop
  prob: number; // 255 always, 0..100
  cond: number; // 0 none, (A<<4)|B
  micro: number; // -48..48
  flags: number; // bit 0 lock, bit 1 song chord (version 17)
  fx1c: number; fx1p: number;
  fx2c: number; fx2p: number;
}

export const FLAG_LOCK = 1;

export function emptyCell(): Cell {
  return { note: 0, inst: 0, vol: BLOB.volumeEmpty, chord: 0, prob: BLOB.probAlways, cond: 0, micro: 0, flags: 0, fx1c: 0, fx1p: 0, fx2c: 0, fx2p: 0 };
}

export function isEmptyCell(c: Cell): boolean {
  return c.note === 0 && c.inst === 0 && c.vol === BLOB.volumeEmpty && c.chord === 0 &&
    c.prob === BLOB.probAlways && c.cond === 0 && c.micro === 0 && c.fx1c === 0 && c.fx2c === 0;
}

export function isLocked(c: Cell): boolean {
  return (c.flags & FLAG_LOCK) !== 0;
}

/** An automation lane: one param, with an optional point (normalised 0..1) on each row. */
export interface Lane {
  target: number; // global or channel param id
  interp: 0 | 1; // 0 step, 1 linear
  points: (number | null)[]; // length ROWS
}

export const MAX_LANES = LIMITS.maxAutomationLanes;

/**
 * A pattern's cells are rows of the song's channel count N: cell (row, ch) is at row × N + ch, as
 * in the blob. Every pattern of a song has the same width, song.channels.length.
 */
export interface Pattern {
  name: string;
  cells: Cell[]; // index row * N + channel
  ghosts: (Cell | null)[]; // same indexing; a ghost proposes a replacement cell
  lanes: Lane[];
  /** Rows it plays, from the first, when that is fewer than all of them (model/patternRows.ts). */
  rows?: number;
}

/** A channel strip: its params, and its insert slots, each empty or an effect. */
export interface Channel { name: string; params: number[]; inserts: (Insert | null)[] }
export interface Instrument { name: string; type: number; params: number[] }

/** A sample a song uses: the slot it loads into, and the library entry (by content hash). */
export interface SampleRef { slot: number; name: string; hash: string }

export interface Song {
  format: "dubtracker-song";
  version: number;
  name: string;
  bpm: number;
  swing: number;
  ticksPerRow: number;
  seed: number;
  globals: number[];
  channels: Channel[];
  instruments: (Instrument | null)[];
  patterns: Pattern[];
  order: number[];
  /** Audio is not stored in the song, only references to the sample library. */
  samples: SampleRef[];
  /** Dub macro slots. Older builds carry the field through unread. */
  macros: MacroSlots;
  /** Song lanes, from song version 8. */
  songLanes: SongLane[];
  /** The song's own chords, from song version 17. Cells with flag bit 1 select them. */
  chords: (SongChord | null)[];
}

/** The song's channel count N. */
export const channelCount = (song: Song): number => song.channels.length;
/** The song's instrument count M: its slots are 1 to M. */
export const instrumentCount = (song: { instruments: readonly unknown[] }): number => song.instruments.length;
/** The width of a pattern's rows: its song's channel count. */
export const patternWidth = (p: Pattern): number => p.cells.length / ROWS;
/** Index of cell (row, ch) in a pattern whose rows are `width` cells wide. */
export const cellIndex = (row: number, ch: number, width: number) => row * width + ch;
/** The cell at (row, ch) of a pattern. */
export const cellAt = (p: Pattern, row: number, ch: number): Cell => p.cells[cellIndex(row, ch, patternWidth(p))];

export function newPattern(name: string, channels: number): Pattern {
  return {
    name,
    cells: Array.from({ length: ROWS * channels }, emptyCell),
    ghosts: Array.from({ length: ROWS * channels }, () => null),
    lanes: [],
  };
}

/** An empty lane. Pass the song for an insert target, whose interpolation depends on its slot's type. */
export function newLane(target: number, ctx?: ParamCtx): Lane {
  return { target, interp: isStepOnly(target, ctx) ? 0 : 1, points: Array.from({ length: ROWS }, () => null) };
}

export function defaults(specs: readonly ParamSpec[], size: number): number[] {
  const out = new Array(size).fill(0);
  for (const p of specs) out[p.index] = p.default;
  return out;
}

export function instrumentType(type: number): InstrumentTypeSpec | undefined {
  return INSTRUMENT_TYPES.find((t) => t.id === type);
}

/** The first song version of an instrument type added later (the engine rejects it in older blobs). */
const TYPE_SINCE: Record<number, number> = { [INST_TYPE.membrane]: 10 };
/** Whether an instrument type exists in song version `version`. */
export const typeExistsIn = (type: number, version: number): boolean => !!instrumentType(type) && (TYPE_SINCE[type] ?? 1) <= version;
/** Whether an instrument type plays chords (the contract's polyphonic types). */
export const isPolyphonic = (type: number): boolean => !!instrumentType(type)?.polyphonic;
/** Whether a chord type (0 none) exists in a song version. Older engines reject newer types. */
export const chordExistsIn = (type: number, version: number): boolean => {
  if (type === 0) return true;
  const spec = CHORDS.find((c) => c.id === type);
  return !!spec && (spec.since ?? 1) <= version;
};
/**
 * A cell from a song of `version`: a chord type that version did not have becomes no chord, as
 * before. The byte is normalised first, as sanitiseCell rounds it, so 12.7 cannot become type 13.
 */
const gateChord = (c: Cell, version: number): Cell => {
  const byte = typeof c.chord === "number" && Number.isFinite(c.chord) ? Math.round(c.chord) & 0xff : 0;
  const flags = typeof c.flags === "number" && Number.isFinite(c.flags) ? Math.round(c.flags) : 0;
  // Song chords exist from version 17. An older file's flag bit 1 was never written as one.
  if (flags & FLAG_SONG_CHORD) return version >= BLOB.songChordsSince ? c : { ...c, flags: flags & ~FLAG_SONG_CHORD };
  return chordExistsIn(byte & 0x0f, version) ? c : { ...c, chord: 0 };
};

export function newInstrument(type: number, name?: string, overrides: Record<string, number> = {}): Instrument {
  const t = instrumentType(type);
  if (!t) throw new Error(`unknown instrument type ${type}`);
  const params = defaults(t.params, PARAM_ID_SPACE.instrument.slots - 1);
  for (const [k, v] of Object.entries(overrides)) {
    const p = t.params.find((x) => x.key === k);
    if (!p) throw new Error(`unknown param ${t.key}.${k}`);
    params[p.index] = v;
  }
  return { name: name ?? t.key, type, params };
}

export function newChannel(name: string, overrides: Record<string, number> = {}): Channel {
  const params = defaults(CHANNEL_PARAMS, PARAM_ID_SPACE.channel.slots);
  for (const [k, v] of Object.entries(overrides)) {
    const p = CHANNEL_PARAMS.find((x) => x.key === k);
    if (!p) throw new Error(`unknown channel param ${k}`);
    params[p.index] = v;
  }
  return { name, params, inserts: emptyInserts() };
}

export function newGlobals(overrides: Record<string, number> = {}): number[] {
  const g = defaults(GLOBAL_PARAMS, PARAM_ID_SPACE.global.slots);
  for (const [k, v] of Object.entries(overrides)) {
    const p = GLOBAL_PARAMS.find((x) => x.key === k);
    if (!p) throw new Error(`unknown global param ${k}`);
    g[p.index] = v;
  }
  return g;
}

/** Fill a channel list up to the song's count with empty strips named ch9 and so on. */
export function padChannels(channels: Channel[], count: number): Channel[] {
  return Array.from({ length: count }, (_, i) => channels[i] ?? newChannel(`ch${i + 1}`));
}

/** An empty song with `channels` channels and `instruments` empty instrument slots (16 of each unless given). */
export function emptySong(channels: number = DEFAULT_CHANNELS, instruments: number = DEFAULT_INSTRUMENTS): Song {
  if (!(Number.isInteger(channels) && channels >= 1 && channels <= MAX_CHANNELS)) throw new RangeError(`a song has 1 to ${MAX_CHANNELS} channels, not ${channels}`);
  if (!(Number.isInteger(instruments) && instruments >= 1 && instruments <= MAX_INSTRUMENTS)) throw new RangeError(`a song has 1 to ${MAX_INSTRUMENTS} instruments, not ${instruments}`);
  return {
    format: "dubtracker-song",
    version: SONG_VERSION,
    name: "untitled",
    bpm: 120,
    swing: 0,
    ticksPerRow: 6,
    seed: 1,
    globals: newGlobals(),
    channels: Array.from({ length: channels }, (_, i) => newChannel(`ch${i + 1}`)),
    instruments: Array.from({ length: instruments }, () => null),
    patterns: [newPattern("p00", channels)],
    order: [0],
    samples: [],
    macros: emptyMacros(),
    songLanes: [],
    chords: emptySongChords(),
  };
}

// ---------------------------------------------------------------- JSON (de)serialisation
// Cells are stored compactly as 12-number arrays; empty cells and absent ghosts as 0.

type CompactCell = number[] | 0;

const toCompact = (c: Cell): number[] => [c.note, c.inst, c.vol, c.chord, c.prob, c.cond, c.micro, c.flags, c.fx1c, c.fx1p, c.fx2c, c.fx2p];
const fromCompact = (a: number[]): Cell => ({
  note: a[0], inst: a[1], vol: a[2], chord: a[3], prob: a[4], cond: a[5], micro: a[6], flags: a[7],
  fx1c: a[8], fx1p: a[9], fx2c: a[10], fx2p: a[11],
});

/**
 * The output latency the engine reports once this song's replace-only settings are applied:
 * the limiter's 5 ms lookahead and the drive oversampling filters. The four totals differ at
 * every supported rate, so a mismatch means that a replace load is due.
 */
export function expectedLatencyFrames(globals: readonly number[], sampleRate: number): number {
  return (globals[G.limiterEnabled] ? Math.ceil(sampleRate * 0.005) : 0)
    + (globals[G.driveOversampling] ? LIMITS.driveOversamplingLatencyFrames : 0);
}

export function serialiseSong(song: Song): string {
  const out = {
    ...song,
    patterns: song.patterns.map((p) => ({
      name: p.name,
      cells: p.cells.map((c): CompactCell => (isEmptyCell(c) && c.flags === 0 ? 0 : toCompact(c))),
      ghosts: p.ghosts.some((g) => g) ? p.ghosts.map((g): CompactCell => (g ? toCompact(g) : 0)) : undefined,
      lanes: p.lanes.length ? p.lanes : undefined,
      rows: p.rows,
    })),
  };
  return JSON.stringify(out);
}

export function parseSong(text: string): Song {
  const raw = JSON.parse(text);
  if (raw?.format !== "dubtracker-song") throw new Error("not a dubtracker song");
  if (!(Number.isInteger(raw.version) && raw.version >= 1 && raw.version <= SONG_VERSION)) throw new Error(`unsupported song version ${raw.version}`);
  // Version 15 songs declare their channel count N by their channel list, and their rows are N
  // cells wide. Versions 7 to 14 had 16 channels. Versions 1 to 6 stored 8, so their rows were 8
  // cells wide, and they open with 16 channels, the rest empty.
  const fixed = raw.version < BLOB.variableChannelsSince;
  const n = fixed ? LIMITS.fixedLayoutChannels : Array.isArray(raw.channels) ? raw.channels.length : 0;
  if (!(n >= 1 && n <= MAX_CHANNELS)) throw new Error(`a song needs 1 to ${MAX_CHANNELS} channels`);
  const size = ROWS * n;
  const width = raw.version <= BLOB.legacyLayout.maxVersion ? BLOB.legacyLayout.channels : n;
  const at = (list: unknown, i: number): unknown => {
    const ch = i % n;
    return ch < width && Array.isArray(list) ? list[Math.floor(i / n) * width + ch] : undefined;
  };
  // Version 18 songs declare their instrument count M by their instrument list. Older songs have
  // exactly 16.
  const m = raw.version < BLOB.variableInstrumentsSince ? FIXED_INSTRUMENTS : Array.isArray(raw.instruments) ? raw.instruments.length : 0;
  if (!(m >= 1 && m <= MAX_INSTRUMENTS)) throw new Error(`a song needs 1 to ${MAX_INSTRUMENTS} instruments`);
  // A lane on a param, or a channel bank, newer than the file cannot have been written by its writer.
  const known = (target: unknown) => (targetSince(Number(target)) ?? 0) <= raw.version;
  const song: Song = {
    ...emptySong(n),
    ...raw,
    patterns: (raw.patterns as any[]).map((p) => ({
      name: String(p.name ?? "pattern"),
      cells: Array.from({ length: size }, (_, i) => { const c = at(p.cells, i); return Array.isArray(c) ? gateChord(fromCompact(c), raw.version) : emptyCell(); }),
      ghosts: Array.from({ length: size }, (_, i) => { const g = at(p.ghosts, i); return Array.isArray(g) ? gateChord(fromCompact(g), raw.version) : null; }),
      lanes: Array.isArray(p.lanes) ? p.lanes.filter((l: { target?: unknown }) => known(l?.target)) : [],
      ...(raw.version >= BLOB.patternLengthsSince && p.rows !== undefined ? { rows: p.rows } : {}),
    })),
    version: SONG_VERSION,
  };
  if (!Array.isArray(raw.patterns) || raw.patterns.length < 1 || raw.patterns.length > LIMITS.maxPatterns) {
    throw new Error(`a song needs 1 to ${LIMITS.maxPatterns} patterns`);
  }
  // Fill params that newer contracts added.
  song.globals = reservedGroups(mergeDefaults(newGlobals(), raw.globals), raw.globals, GLOBAL_PARAMS, RESERVED.global, raw.version);
  song.channels = Array.from({ length: n }, (_, i) => {
    const c = raw.channels?.[i];
    const base = newChannel(`ch${i + 1}`);
    if (!c) return base;
    // Inserts exist from version 17.
    return { name: String(c.name), params: mergeDefaults(base.params, c.params), inserts: raw.version >= BLOB.insertsSince ? sanitiseInserts(c.inserts) : emptyInserts() };
  });
  song.chords = raw.version >= BLOB.songChordsSince ? sanitiseSongChords(raw.chords) : emptySongChords();
  song.instruments = Array.from({ length: m }, (_, i) => {
    const ins = raw.instruments?.[i];
    if (!ins || !typeExistsIn(ins.type, raw.version)) return null;
    return { name: String(ins.name), type: ins.type, params: migrateInstrument(ins.type, ins.params, raw.version) };
  });
  song.order = Array.isArray(raw.order) ? raw.order : [0];
  migrateParams(song, raw.version);
  // Song lanes: none before version 8, and, as for pattern lanes, none on a param newer than the file.
  song.songLanes = raw.version < 8 || !Array.isArray(raw.songLanes) ? [] : (raw.songLanes as SongLane[]).filter(
    (l) => known((l as { target?: unknown })?.target));
  if (raw.version < BLOB.variableChannelsSince) migrateDuckSource(song, oldDuckNone(raw.version));
  if (raw.version <= 8) migrateLfoTarget(song);
  if (raw.version < BLOB.insertsSince) migrateLfoShape(song);
  return sanitiseSong(song);
}

/**
 * M8 slices 2 to 4 added these param groups without a new song version. Files before version 4, written before each
 * slice hold zeros there, or nothing. Such a group takes its legacy values, as in the engine, so
 * the song keeps its old sound. No group can be all zero once written, because each has a
 * param whose minimum is above zero.
 */
const RESERVED: { global: [number, number][]; instrument: Record<number, [number, number][]> } = {
  global: [[35, 41], [46, 49]],
  instrument: { [INST_TYPE.stab]: [[18, 22]], [INST_TYPE.atmos]: [[13, 21]] },
};

function reservedGroups(out: number[], given: unknown, specs: readonly ParamSpec[], groups: [number, number][], version: number): number[] {
  if (version > 3) return out; // as in the engine: every pre-v4 writer left these zero
  const at = (i: number) => (Array.isArray(given) ? given[i] : undefined);
  for (const [lo, hi] of groups) {
    let empty = true;
    for (let i = lo; i < hi; i++) if (at(i) !== undefined && at(i) !== 0) empty = false;
    if (empty) for (const p of specs) if (p.index >= lo && p.index < hi) out[p.index] = p.legacy;
  }
  return out;
}

/**
 * An instrument's params as written by song version `fromVersion`, brought to the current
 * contract: defaults for missing slots, legacy values for params added later, the pre-v4
 * reserved groups, then (in sanitiseSong) the contract ranges. Shared by songs and presets.
 */
export function migrateInstrument(type: number, given: unknown, fromVersion: number): number[] {
  const specs = instrumentType(type)!.params;
  const params = mergeDefaults(newInstrument(type).params, given as number[]);
  for (const p of specs) if (p.since > fromVersion) params[p.index] = p.legacy;
  // Slices could not loop, and played once whatever the loop said.
  const ix = (key: string) => specs.find((p) => p.key === key)!.index;
  if (type === INST_TYPE.sampler && fromVersion < BLOB.sliceLoopsSince && params[ix("slices")] > 0) params[ix("loop")] = 0;
  return reservedGroups(params, given, specs, RESERVED.instrument[type] ?? [], fromVersion);
}

/**
 * Before version 15, the last value of `duckSource` meant none: 8 in versions 1 to 6, which had 8
 * channels, and 16 in versions 7 to 14. It is 64 now. Base values, pattern and song
 * lane points (decoded against the old range, as that version's engine did) and macro ends all
 * move, before sanitising. Real channels keep their numbers.
 */
function migrateDuckSource(song: Song, oldNone: number) {
  song.globals[G.duckSource] = migrateDuckValue(song.globals[G.duckSource], oldNone) as number;
  const id = globalId(G.duckSource);
  for (const p of song.patterns) {
    for (const l of p.lanes) {
      if (Number(l?.target) !== id || !Array.isArray(l.points)) continue;
      l.points = l.points.map((n: unknown) => migrateDuckPoint(n, oldNone)) as Lane["points"];
    }
  }
  for (const l of song.songLanes ?? []) {
    if (Number(l?.target) !== id || !Array.isArray(l.points)) continue;
    l.points = l.points.map((pt) => (pt && typeof pt === "object" ? { ...pt, value: migrateDuckPoint(pt.value, oldNone) as number } : pt));
  }
  if (Array.isArray(song.macros)) {
    for (const m of song.macros as unknown[]) {
      const targets = (m as { targets?: unknown })?.targets;
      if (!Array.isArray(targets)) continue;
      for (const t of targets) {
        if (t && typeof t === "object" && (t as { id?: unknown }).id === id) {
          const tt = t as { a?: unknown; b?: unknown };
          tt.a = migrateDuckValue(tt.a, oldNone);
          tt.b = migrateDuckValue(tt.b, oldNone);
        }
      }
    }
  }
}

/**
 * Versions up to 8 had four LFO targets (0 to 3); version 9 has six. Values are
 * whole targets and keep their meaning, but normalised lane points move: decode each against the
 * old range, as the engine does, and re-encode the target against 0..5.
 */
function migrateLfoTarget(song: Song) {
  migrateEnumLanes(song, CH.lfoTarget, 3, 5);
}

/**
 * Versions up to 16 had three LFO shapes (0 to 2). Version 17 has six: the
 * shapes keep their values, and lane points are re-encoded, as for the LFO targets in version 9.
 */
function migrateLfoShape(song: Song) {
  migrateEnumLanes(song, CH.lfoShape, 2, 5);
}

/** Re-encode the lane points of a channel enum whose range grew from 0..OLD_MAX to 0..NEW_MAX. */
function migrateEnumLanes(song: Song, index: number, OLD_MAX: number, NEW_MAX: number) {
  const ids = new Set(song.channels.map((_, ch) => channelId(ch, index)));
  const remap = (n: unknown) => {
    if (typeof n !== "number" || !Number.isFinite(n)) return n;
    const q = Math.round(Math.max(0, Math.min(1, n)) * BLOB.pointMax) / BLOB.pointMax;
    return Math.floor(q * OLD_MAX + 0.5) / NEW_MAX;
  };
  for (const p of song.patterns) {
    for (const l of p.lanes) if (ids.has(Number(l?.target)) && Array.isArray(l.points)) l.points = l.points.map(remap) as Lane["points"];
  }
  for (const l of song.songLanes ?? []) {
    if (!ids.has(Number(l?.target)) || !Array.isArray(l.points)) continue;
    l.points = l.points.map((pt) => (pt && typeof pt === "object" ? { ...pt, value: remap(pt.value) as number } : pt));
  }
}

/**
 * Params added after `fromVersion` take their legacy values, which reproduce the older sound.
 * Older files hold zeros in those slots, which would mean a mono return or a 40 Hz EQ.
 */
export function migrateParams(song: Song, fromVersion: number) {
  for (const p of GLOBAL_PARAMS) if (p.since > fromVersion) song.globals[p.index] = p.legacy;
  for (const c of song.channels) for (const p of CHANNEL_PARAMS) if (p.since > fromVersion) c.params[p.index] = p.legacy;
}

const clampNum = (v: unknown, min: number, max: number, def: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def;

/** Clamp a param array to its specs: ranges, whole enums, zero unused slots. */
export function sanitiseParams(values: number[], specs: readonly ParamSpec[], size: number): number[] {
  const out = new Array(size).fill(0);
  for (const p of specs) {
    let v = clampNum(values[p.index], p.min, p.max, p.default);
    if (p.curve === "enum" || p.curve === "toggle") v = Math.round(v);
    out[p.index] = v;
  }
  return out;
}

const VALID_COMMANDS = new Set(COMMANDS.map((c) => c.code));

/**
 * Make a cell valid for the engine: anything out of range becomes empty or is clamped. An
 * instrument above the song's count `instruments` (M) becomes 0, keep the channel's instrument.
 */
export function sanitiseCell(c: Cell, instruments: number = MAX_INSTRUMENTS): Cell {
  const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);
  const note = int(c.note), inst = int(c.inst), vol = int(c.vol), prob = int(c.prob), cond = int(c.cond);
  const a = cond >> 4, b = cond & 15;
  const fx = (cmd: unknown, p: unknown): [number, number] => (VALID_COMMANDS.has(int(cmd)) ? [int(cmd), int(p) & 255] : [0, 0]);
  const [fx1c, fx1p] = fx(c.fx1c, c.fx1p);
  const [fx2c, fx2p] = fx(c.fx2c, c.fx2p);
  return {
    note: (note >= 1 && note <= 127) || note === BLOB.noteOff ? note : 0,
    inst: inst >= 0 && inst <= instruments ? inst : 0,
    vol: vol >= 0 && vol <= 64 ? vol : BLOB.volumeEmpty,
    // A song chord may be any of the 16 slots. A built-in type must exist.
    chord: int(c.flags) & FLAG_SONG_CHORD || (int(c.chord) & 0x0f) <= CHORDS.length ? int(c.chord) & 0xff : 0,
    prob: prob >= 0 && prob <= 100 ? prob : BLOB.probAlways,
    cond: cond !== 0 && a >= 1 && a <= b && b <= 15 ? cond : 0,
    micro: Math.max(-LIMITS.maxMicro, Math.min(LIMITS.maxMicro, int(c.micro))),
    flags: int(c.flags) & (FLAG_LOCK | FLAG_SONG_CHORD),
    fx1c, fx1p, fx2c, fx2p,
  };
}

/** Valid, de-duplicated lanes with points clamped to 0..1, on targets the context (a song, or a channel count) has. */
export function sanitiseLanes(lanes: unknown, channels: ParamCtx): Lane[] {
  if (!Array.isArray(lanes)) return [];
  const seen = new Set<number>();
  const out: Lane[] = [];
  for (const l of lanes) {
    const target = Number(l?.target);
    if (!isAutomatable(target, channels) || seen.has(target) || out.length >= MAX_LANES) continue;
    seen.add(target);
    const pts = Array.isArray(l.points) ? l.points : [];
    out.push({
      target,
      interp: isStepOnly(target, channels) ? 0 : l.interp === 0 ? 0 : 1,
      points: Array.from({ length: ROWS }, (_, i) => (typeof pts[i] === "number" && Number.isFinite(pts[i]) ? Math.max(0, Math.min(1, pts[i])) : null)),
    });
  }
  return out;
}

/** Bring every value in a song into the contract's ranges, so the engine always accepts it. */
export function sanitiseSong(song: Song): Song {
  song.name = String(song.name ?? "untitled");
  song.bpm = clampNum(song.bpm, LIMITS.minBpm, LIMITS.maxBpm, 120);
  song.swing = clampNum(song.swing, 0, LIMITS.maxSwing, 0);
  song.ticksPerRow = Math.round(clampNum(song.ticksPerRow, LIMITS.minTicksPerRow, LIMITS.maxTicksPerRow, 6));
  song.seed = Math.round(clampNum(song.seed, 0, 2 ** 32 - 1, 1)) >>> 0;
  if (!Array.isArray(song.channels) || song.channels.length < 1) song.channels = [newChannel("ch1")];
  song.channels = song.channels.slice(0, MAX_CHANNELS).map((c, i) => ({
    name: String(c?.name ?? `ch${i + 1}`), params: Array.isArray(c?.params) ? c.params : [], inserts: sanitiseInserts(c?.inserts),
  }));
  song.chords = sanitiseSongChords(song.chords);
  const n = song.channels.length;
  // 1 to 64 instrument slots. A list too long loses its last slots, and an empty one gets one slot.
  if (!Array.isArray(song.instruments)) song.instruments = [];
  song.instruments = song.instruments.slice(0, MAX_INSTRUMENTS).map((ins) => (ins && instrumentType(ins.type) ? ins : null));
  if (!song.instruments.length) song.instruments = [null];
  const m = song.instruments.length;
  song.globals = sanitiseParams(song.globals, GLOBAL_PARAMS, PARAM_ID_SPACE.global.slots);
  // A duck source must be one of the song's channels, or none.
  song.globals[G.duckSource] = validDuckValue(song.globals[G.duckSource], n);
  for (const c of song.channels) {
    mapInsertChannels(c.inserts, (x) => validDuckValue(x, n));
    c.params = sanitiseParams(c.params, CHANNEL_PARAMS, PARAM_ID_SPACE.channel.slots);
    // A channel's default instrument is one of the song's slots, clamped as any param is.
    c.params[CH.defaultInstrument] = Math.min(c.params[CH.defaultInstrument], m);
  }
  for (const ins of song.instruments) {
    if (!ins) continue;
    ins.params = sanitiseParams(ins.params, instrumentType(ins.type)!.params, PARAM_ID_SPACE.instrument.slots - 1);
    if (ins.type === INST_TYPE.sampler) sanitiseSampler(ins.params);
  }
  song.patterns = song.patterns.slice(0, LIMITS.maxPatterns);
  for (const p of song.patterns) {
    fitWidth(p, n);
    setPatternRows(p, p.rows);
    p.cells = p.cells.map((c) => sanitiseCell(c, m));
    p.ghosts = p.ghosts.map((g) => (g ? sanitiseCell(g, m) : null));
    p.lanes = sanitiseLanes(p.lanes, song);
  }
  // Keep the valid order entries, and remember where each surviving entry moved, so song lane
  // points follow their entries rather than shifting onto others.
  const rawLength = Array.isArray(song.order) ? song.order.length : 0;
  // Uncapped here: the cap applies after dropped entries have lost their points.
  const lanes = sanitiseSongLanes(song.songLanes, rawLength, Infinity, undefined, undefined, song);
  const moved = new Map<number, number>();
  const order: number[] = [];
  (Array.isArray(song.order) ? song.order : []).forEach((x, i) => {
    const v = Math.round(Number(x));
    if (v >= 0 && v < song.patterns.length && order.length < LIMITS.maxOrders) {
      moved.set(i, order.length);
      order.push(v);
    }
  });
  song.order = order.length ? order : [0];
  song.songLanes = sanitiseSongLanes(remapEntries(lanes, (e) => moved.get(e) ?? null), song.order.length, undefined, undefined, undefined, song);
  song.samples = sanitiseSampleRefs(song.samples);
  song.macros = sanitiseMacros(song.macros, song);
  return song;
}

/**
 * Give a pattern rows of `width` cells, whatever it held: missing cells are empty and missing
 * ghosts absent. A pattern that already fits is left as it is.
 */
function fitWidth(p: Pattern, width: number) {
  const size = ROWS * width;
  if (!Array.isArray(p.cells)) p.cells = [];
  if (!Array.isArray(p.ghosts)) p.ghosts = [];
  if (p.cells.length === size && p.ghosts.length === size) return;
  // Rows as wide as the stored cells suggest, or as wide as wanted if that is unclear.
  const from = p.cells.length % ROWS === 0 && p.cells.length > 0 ? p.cells.length / ROWS : width;
  const pick = <T>(list: T[], fill: () => T) => Array.from({ length: size }, (_, i) => {
    const ch = i % width;
    const v = ch < from ? list[Math.floor(i / width) * from + ch] : undefined;
    return v === undefined ? fill() : v;
  });
  p.cells = pick(p.cells, emptyCell);
  p.ghosts = pick(p.ghosts, () => null);
}

/** Repair sampler param combinations the contract forbids. */
export function sanitiseSampler(p: number[]) {
  const ix = (k: string) => instrumentType(INST_TYPE.sampler)!.params.find((x) => x.key === k)!.index;
  const sync = ix("syncBeats");
  if (p[sync] > 0 && p[sync] < 1 / 64) p[sync] = 0;
}

export const samplerSlotIndex = () => instrumentType(INST_TYPE.sampler)!.params.find((x) => x.key === "sample")!.index;

/** Sample slots that sampler instruments play. */
export function samplerSlotsInUse(song: Song): Set<number> {
  const ix = samplerSlotIndex();
  return new Set(song.instruments.filter((i) => i?.type === INST_TYPE.sampler).map((i) => Math.round(i!.params[ix])));
}

/** Drop sample references that no sampler instrument plays. Returns how many were dropped. */
export function pruneSampleRefs(song: Song): number {
  const used = samplerSlotsInUse(song);
  const before = song.samples.length;
  song.samples = song.samples.filter((r) => used.has(r.slot));
  return before - song.samples.length;
}

/** Remove a sample from the song, with every sampler instrument that plays it. */
export function removeSampleRef(song: Song, slot: number): string[] {
  const ix = samplerSlotIndex();
  const removed: string[] = [];
  song.instruments = song.instruments.map((i) => {
    if (i?.type === INST_TYPE.sampler && Math.round(i.params[ix]) === slot) {
      removed.push(i.name);
      return null;
    }
    return i;
  });
  song.samples = song.samples.filter((r) => r.slot !== slot);
  return removed;
}

/** Valid, unique slots with a hash. */
export function sanitiseSampleRefs(refs: unknown): SampleRef[] {
  if (!Array.isArray(refs)) return [];
  const seen = new Set<number>();
  const out: SampleRef[] = [];
  for (const r of refs) {
    const slot = Math.round(Number(r?.slot));
    const hash = typeof r?.hash === "string" ? r.hash.toLowerCase() : "";
    if (!(slot >= 0 && slot < LIMITS.sampleSlots) || seen.has(slot) || !/^[0-9a-f]{8,64}$/.test(hash)) continue;
    seen.add(slot);
    out.push({ slot, hash, name: String(r.name ?? hash) });
  }
  return out.sort((a, b) => a.slot - b.slot);
}

function mergeDefaults(base: number[], given: unknown): number[] {
  if (!Array.isArray(given)) return base;
  return base.map((v, i) => (typeof given[i] === "number" && Number.isFinite(given[i]) ? given[i] : v));
}

export function cloneSong(song: Song): Song {
  return structuredClone(song);
}
