// Defaults from sample file names, for example "DT_StabLoop_01_Em_110bpm.wav".

const PCS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export interface NameHints {
  /** MIDI note of the key, in octave 3 (C3 = 48), so it sits in a playable range. */
  rootNote?: number;
  /** The key as written, for example "Em" or "F#". */
  key?: string;
  minor?: boolean;
  bpm?: number;
}

export function parseSampleName(name: string): NameHints {
  const stem = name.replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]+$/i, "");
  const out: NameHints = {};
  const bpm = /(?:^|[_\s-])(\d{2,3}(?:\.\d+)?)\s*bpm(?:$|[_\s-])/i.exec(stem);
  if (bpm) {
    const b = Number(bpm[1]);
    if (b >= 40 && b <= 240) out.bpm = b;
  }
  // A key is a separate token: a letter, an optional sharp or flat, and an optional "m" or "min".
  const key = /(?:^|[_\s-])([A-G])([#b]?)(m|min)?(?=$|[_\s-])/.exec(stem);
  if (key) {
    const pc = (PCS[key[1]] + (key[2] === "#" ? 1 : key[2] === "b" ? -1 : 0) + 12) % 12;
    out.rootNote = 48 + pc;
    out.key = key[1] + key[2] + (key[3] ? "m" : "");
    out.minor = !!key[3];
  }
  return out;
}

/** Beats in a loop of `frames` at `rate`, recorded at `bpm`, rounded to a whole number of beats. */
export function loopBeats(frames: number, rate: number, bpm: number): number {
  const beats = (frames / rate) * (bpm / 60);
  return Math.max(1, Math.round(beats));
}
