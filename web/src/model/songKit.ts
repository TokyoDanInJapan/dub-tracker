// The helpers every built-in demo and track builder uses to write a song in code.
import { CHANNEL_PARAMS, GLOBAL_PARAMS, type ParamSpec } from "../contract.gen.ts";
import { toNorm } from "./music.ts";
import { cellAt, type Cell, type Pattern } from "./song.ts";
import type { SongLane } from "./songLanes.ts";

/** Write part of a cell, and leave its other fields as they are. */
export function put(p: Pattern, row: number, ch: number, c: Partial<Cell>) {
  Object.assign(cellAt(p, row, ch), c);
}

/** The code of an effect command, from its letter. */
export const fx = (letter: string) => letter.charCodeAt(0);

export const chSpec = (key: string) => CHANNEL_PARAMS.find((x) => x.key === key)!;
export const gSpec = (key: string) => GLOBAL_PARAMS.find((x) => x.key === key)!;

/** The cell volume for a level in dB: gain is (v/64)². */
export const dbv = (db: number) => Math.max(0, Math.min(64, Math.round(64 * 10 ** (db / 40))));
/** The linear gain for a level in dB. */
export const db = (x: number) => 10 ** (x / 20);

/** True when bar `b` is in lo to hi, both included. */
export const inRange = (b: number, lo: number, hi: number) => b >= lo && b <= hi;

/**
 * Makes the song lane writer for a song of `bars` bars. A lane takes a value per bar. Each bar gets
 * a point at its first row, so playback can start anywhere. Where the value changes without `ramp`,
 * the previous value is also held to the bar's last row, so the change is a step.
 */
export const barLanes = (bars: number) =>
  (target: number, spec: ParamSpec, value: (b: number) => number, ramp: (b: number) => boolean = () => false): SongLane => {
    const points: { pos: number; value: number }[] = [];
    for (let b = 1; b <= bars; b++) {
      const pos = (b - 1) * 16;
      if (b > 1 && !ramp(b) && value(b) !== value(b - 1)) points.push({ pos: pos - 1, value: toNorm(spec, value(b - 1)) });
      points.push({ pos, value: toNorm(spec, value(b)) });
    }
    return { target, interp: spec.automation === "step" ? 0 : 1, points };
  };
