// The engine's status words (spec/contract.json "status"), decoded, and the load-mode rule for
// channel and instrument count changes. Kept apart from engine.ts so that Node tests can import it.
import { LIMITS, LOAD_MODE, STATUS, STATUS_FLAGS } from "../contract.gen.ts";

export interface EngineStatus {
  frames: number;
  playing: boolean;
  orderIndex: number;
  pattern: number;
  row: number;
  tick: number;
  appliedRevision: number;
  errorFlags: number;
  /** Bit n = channel n triggered, for channels 0 to 31. */
  trigBitsLo: number;
  /** Bit n = channel 32 + n triggered, for channels 32 to 63. */
  trigBitsHi: number;
  activeVoices: number;
  /** One peak per channel the engine has, 64 in all. Channels the song does not have read 0. */
  channelPeaks: number[];
  /** The channels the loaded song has: 16 for versions 1 to 14, and N for version 15. */
  channelCount: number;
  masterPeak: [number, number];
  lastLoadError: number;
  passCount: number;
  rowStartFrame: number;
  samplePoolUsed: number;
  samplePoolCapacity: number;
  /** Bit n = slot n is ready, for slots 0 to 63. */
  samplesReady: bigint;
  lastSampleError: number;
  /** Extra output latency of the engine's processing, in frames. */
  outputLatencyFrames: number;
  /** Chase (PLAN.md §20.13): 0 idle, 1 preparing, 2 launched. */
  chaseState: number;
  chaseGeneration: number;
  chaseOrderIndex: number;
  chaseRow: number;
  /** Absolute frame of the chased launch, valid when chaseState is 2. */
  chaseLaunchFrame: number;
  chaseError: number;
  /** Preroll rows still to render while preparing (PLAN.md §20.16). */
  chasePrerollRemaining: number;
  receivedAt: number;
}

export function decodeStatus(w: Uint32Array): EngineStatus {
  const f = new Float32Array(w.buffer, w.byteOffset, w.length);
  const i = new Int32Array(w.buffer, w.byteOffset, w.length);
  return {
    frames: w[STATUS.framesLo] + w[STATUS.framesHi] * 2 ** 32,
    playing: w[STATUS.playing] !== 0,
    orderIndex: w[STATUS.orderIndex],
    pattern: w[STATUS.pattern],
    row: w[STATUS.row],
    tick: w[STATUS.tick],
    appliedRevision: w[STATUS.appliedRevision],
    errorFlags: w[STATUS.errorFlags],
    trigBitsLo: w[STATUS.trigBitsLo],
    trigBitsHi: w[STATUS.trigBitsHi],
    activeVoices: w[STATUS.activeVoices],
    channelPeaks: Array.from(f.subarray(STATUS.channelPeak0, STATUS.channelPeak0 + LIMITS.channels)),
    channelCount: w[STATUS.channelCount],
    masterPeak: [f[STATUS.masterPeakL], f[STATUS.masterPeakR]],
    lastLoadError: i[STATUS.lastLoadError],
    passCount: w[STATUS.passCount],
    rowStartFrame: w[STATUS.rowStartFrameLo] + w[STATUS.rowStartFrameHi] * 2 ** 32,
    samplePoolUsed: w[STATUS.samplePoolUsed],
    samplePoolCapacity: w[STATUS.samplePoolCapacity],
    samplesReady: BigInt(w[STATUS.samplesReadyLo]) | (BigInt(w[STATUS.samplesReadyHi]) << 32n),
    lastSampleError: i[STATUS.lastSampleError],
    outputLatencyFrames: w[STATUS.outputLatencyFrames],
    chaseState: w[STATUS.chaseState],
    chaseGeneration: w[STATUS.chaseGeneration],
    chaseOrderIndex: w[STATUS.chaseOrderIndex],
    chaseRow: w[STATUS.chaseRow],
    chaseLaunchFrame: w[STATUS.chaseLaunchFrameLo] + w[STATUS.chaseLaunchFrameHi] * 2 ** 32,
    chaseError: i[STATUS.chaseError],
    chasePrerollRemaining: w[STATUS.chasePrerollRemaining],
    receivedAt: performance.now(),
  };
}

export function describeFlags(flags: number): string[] {
  return Object.entries(STATUS_FLAGS).filter(([, bit]) => flags & bit).map(([k]) => k);
}

/**
 * Whether channel `ch` triggered, from the status's two trigger words. JavaScript shifts are
 * 32-bit, so a channel above 31 reads the high word.
 */
export function triggered(st: Pick<EngineStatus, "trigBitsLo" | "trigBitsHi">, ch: number): boolean {
  if (!(ch >= 0 && ch < LIMITS.channels)) return false;
  const word = ch < 32 ? st.trigBitsLo : st.trigBitsHi;
  return ((word >>> (ch & 31)) & 1) === 1;
}

/** A song's two structural counts: channels N and instrument slots M. */
export interface SongCounts { channels: number; instruments: number }

/** The counts of a song, as the encoder writes them in the header. */
export const songCounts = (song: { channels: readonly unknown[]; instruments: readonly unknown[] }): SongCounts =>
  ({ channels: song.channels.length, instruments: song.instruments.length });

/**
 * The load mode a song needs: a change of channel count (PLAN.md §30.3) or of instrument count
 * (PLAN.md §34.3) is structural, and the engine takes it only in a replace load. `sent` holds
 * the counts of the last song sent, or null when the engine's counts are not known: before the
 * first load, and after a rejected one.
 */
export function loadModeFor(mode: number, counts: SongCounts, sent: SongCounts | null): number {
  return sent && sent.channels === counts.channels && sent.instruments === counts.instruments ? mode : LOAD_MODE.replace;
}
