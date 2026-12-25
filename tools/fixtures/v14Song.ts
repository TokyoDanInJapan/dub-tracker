// A version 14 song file, written as plain data so that the version 14 encoder (M15) and the
// version 15 encoder (M16) can each read it. It uses all 16 channels, every cell field, ghosts,
// pattern and song lanes on low and high channels, and macros. Its duck source is a channel, as
// version 15 moved only "none" (PLAN.md §30.3). Nothing here may depend on app code.
export function v14SongJson(): string {
  const frac = (i: number, k: number) => ((i * 0.6180339 + k * 0.4142135) % 1 + 1) % 1;
  const channels = Array.from({ length: 16 }, (_, ch) => ({
    name: `c${ch + 1}`,
    params: Array.from({ length: 32 }, (_, i) => Math.round(frac(i + 3, ch + 1) * 1000) / 1000),
  }));
  for (const c of channels) { c.params[7] = 0; c.params[8] = 1 + (c.params[8] > 0.5 ? 1 : 0); } // unmuted, instrument 1 or 2
  const globals = Array.from({ length: 64 }, (_, i) => Math.round(frac(i, 7) * 1000) / 1000);
  globals[15] = 5; // duck source: channel 6
  const cell = (row: number, ch: number): number[] | 0 => {
    if ((row * 7 + ch * 3) % 5 !== 0) return 0;
    const note = 36 + ((row + ch * 5) % 48);
    return [note, 1 + (ch % 2), (row * 3 + ch) % 65, ch % 3 === 0 ? 0x13 : 0, row % 4 === 0 ? 255 : 60 + (ch % 40),
      row % 8 === 0 ? 0x24 : 0, ((row + ch) % 11) - 5, row % 16 === 0 ? 1 : 0, ch % 4 === 0 ? 0x53 : 0, (row * 9) & 255, 0, 0];
  };
  const pattern = (k: number) => ({
    name: `p${k}`,
    cells: Array.from({ length: 64 * 16 }, (_, i) => cell((i >> 4) + k, i & 15)),
    ghosts: Array.from({ length: 64 * 16 }, (_, i) => (i % 97 === k ? [60 + k, 2, 40, 0, 255, 0, 0, 0, 0, 0, 0, 0] : 0)),
    lanes: [
      { target: 2, interp: 1, points: Array.from({ length: 64 }, (_, r) => (r % 8 === 0 ? frac(r, k) : null)) },
      { target: 256 + 15 * 32 + 2, interp: 1, points: Array.from({ length: 64 }, (_, r) => (r % 16 === 3 ? frac(r, k + 1) : null)) },
      { target: 256 + 0 * 32 + 11, interp: 0, points: Array.from({ length: 64 }, (_, r) => (r === 0 ? 0.6 : null)) },
    ],
  });
  const instrument = (type: number, k: number) => ({ name: `i${k}`, type, params: Array.from({ length: 63 }, (_, i) => Math.round(frac(i, k) * 1000) / 1000) });
  return JSON.stringify({
    format: "dubtracker-song", version: 14, name: "v14 fixture", bpm: 117, swing: 0.12, ticksPerRow: 6, seed: 12345,
    globals, channels,
    instruments: [instrument(1, 1), instrument(5, 2), ...Array.from({ length: 14 }, () => null)],
    patterns: [pattern(0), pattern(1)],
    order: [0, 1, 0, 1],
    samples: [],
    macros: [{ name: "m", targets: [{ id: 256 + 15 * 32 + 4, a: 0.1, b: 0.9 }, { id: 2, a: 0.2, b: 0.8 }] }, null, null, null, null, null, null, null],
    songLanes: [
      { target: 256 + 7 * 32 + 0, interp: 1, points: [{ pos: 0, value: 0.2 }, { pos: 70, value: 0.9 }, { pos: 200, value: 0.4 }] },
      { target: 256 + 12 * 32 + 5, interp: 0, points: [{ pos: 10, value: 0.5 }] },
    ],
  });
}
