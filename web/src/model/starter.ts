// The song that the app starts with, and that "New song" gives: eight sounds with a mix and effects set for dub techno, and one empty pattern.
import { CH, G, INST_TYPE } from "../contract.gen.ts";
import { channelId, globalId } from "./params.ts";
import { emptySong, newChannel, newGlobals, newInstrument, newPattern, padChannels, type Song } from "./song.ts";

const CHANNEL_COUNT = 16;
/** Instrument slot of the hat, 1-based as in the instrument column. */
const I_HAT = 2;

export function starterSong(): Song {
  const s = emptySong(CHANNEL_COUNT);
  s.name = "untitled";
  s.bpm = 118;
  s.swing = 0.03;
  s.seed = 4417;
  s.globals = newGlobals({
    // Gentle glue, about 1.4 dB of reduction. It has no makeup gain, so the trim restores the level.
    masterGain: 0.7, masterDrive: 0, outputTrim: 1.87,
    glueEnabled: 1, glueThresholdDb: -24, glueRatio: 1.3, glueAttackMs: 10, glueReleaseMs: 400, glueDetectorHpHz: 40,
    delayDivision: 5, delayFeedback: 0.66, delayHp: 260, delayLp: 5000, delayWow: 0.35, delayFlutter: 0.2,
    delayDrive: 0.35, delayReturn: 0.85, delayToReverb: 0.7,
    // A quiet quarter-note tap interlocks with the dotted-eighth echo.
    delayTap3Division: 3, delayTap3Gain: 0.25,
    // reverbDecay and reverbDamping drive the legacy plate only, kept for a switch back to model 0.
    reverbDecay: 0.95, reverbDamping: 0.35, reverbPredelay: 0.012, reverbReturn: 1.25, reverbHp: 160,
    duckDepth: 0.7, duckRelease: 0.22, duckReturns: 0.2,
    // M8: independent ducking keeps the wash steady while the dry signal pumps.
    duckRouting: 1, delayDuckAmount: 0.5, reverbDuckAmount: 0.3,
    // Presence from the returns, and narrower lows with a wider top.
    delayEqHz: 2000, delayEqDb: 4, reverbEqHz: 2200, reverbEqDb: 5,
    returnWidthSplitHz: 1500, delayWidthLow: 0.6, delayWidthHigh: 1.1, reverbWidthLow: 0.75, reverbWidthHigh: 1.3,
    // M8: the calibrated plate. A slightly shorter tail than the legacy 0.95 leaves room between
    // hits, and brighter damping keeps some shimmer.
    reverbModel: 1, reverbDecaySeconds: 4.5, reverbDampingHz: 8000, reverbDiffusion: 0.85, reverbModDepthMs: 0.6, reverbModRateHz: 0.15,
    // A safety net for throws and feedback swells, not a loudness tool.
    limiterEnabled: 1, limiterCeilingDb: -1, limiterReleaseMs: 120,
  });
  // Sounds calibrated against the AADT one-shots: a kick that falls to F1 and decays in about
  // 230 ms to -30 dB, hats of 60 to 90 ms, and a pure sub.
  s.instruments[0] = newInstrument(INST_TYPE.kick, "kick", { pitchEnv: 24, pitchDecay: 0.045, click: 0.05, drive: 0.25, tone: 300, decay: 0.45 });
  s.instruments[1] = newInstrument(INST_TYPE.hat, "hat", { hp: 5500, bp: 7000, decay: 0.06, gain: 0.8 });
  s.instruments[2] = newInstrument(INST_TYPE.rim, "rim", { tone1: 2000, tone2: 1100, q: 12, decay: 0.06 });
  s.instruments[3] = newInstrument(INST_TYPE.sub, "sub", { harmonics: 0.02, lp: 140, glide: 0, decay: 0.4, sustain: 0.85, release: 0.08 });
  s.instruments[4] = newInstrument(INST_TYPE.stab, "stab", {
    gain: 1.0, oscMix: 0.1, detune: 10, filterCutoff: 420, filterRes: 0.25, filterEnv: 40, filterDecay: 0.3,
    decay: 0.8, release: 0.4, spread: 0.1,
    // Articulation: no two stabs start the same, louder hits open the filter, and a slow drift.
    phaseVariation: 0.7, velocityToFilter: 12, driftCents: 3, driftRateHz: 0.15,
  });
  // A shaped bed, tuned against the reference noise floor from 2 to 11 kHz: pink, wide, with a
  // slowly moving top end and sparse, short crackle. Hiss is mono, so the bed carries the top.
  s.instruments[5] = newInstrument(INST_TYPE.atmos, "atmos", {
    gain: 1.0, crackle: 0.25, hiss: 0, rain: 0.04, width: 1,
    noiseModel: 1, noiseColor: 0, noiseHpHz: 300, noiseLpHz: 7000, noiseMotionHz: 0.03, noiseMotionOctaves: 0.8,
    crackleRateHz: 15, crackleDecayMs: 0.4,
  });
  s.instruments[6] = newInstrument(INST_TYPE.hat, "open hat", { decay: 0.2, hp: 6500, bp: 9000, gain: 0.9 });
  s.instruments[7] = newInstrument(INST_TYPE.stab, "answer", { gain: 1.0, oscMix: 0.1, filterCutoff: 900, filterEnv: 18, decay: 0.6, release: 0.5, spread: 0.4, phaseVariation: 0.7, velocityToFilter: 8, driftCents: 4, driftRateHz: 0.2 });
  s.instruments[8] = newInstrument(INST_TYPE.stab, "pad", {
    gain: 0.8, oscMix: 0.1, detune: 18, filterCutoff: 500, filterRes: 0.1, filterEnv: 6, filterDecay: 1.5,
    attack: 0.25, decay: 1.8, sustain: 0.2, release: 1.8, spread: 0.25,
    phaseVariation: 1, driftCents: 5, driftRateHz: 0.1,
  });
  s.channels = padChannels([
    newChannel("kick", { defaultInstrument: 1, volume: 0.85 }),
    newChannel("hat", { defaultInstrument: I_HAT, volume: 1.45, delaySend: 0.1, reverbSend: 0.12, pan: 0.12, cutoff: 12000 }),
    newChannel("rim", { defaultInstrument: 3, volume: 0.8, delaySend: 0.55, reverbSend: 0.6, pan: -0.25 }),
    newChannel("sub", { defaultInstrument: 4, volume: 0.6, duckAmount: 0.7 }),
    newChannel("stab", { defaultInstrument: 5, volume: 0.85, delaySend: 0.6, reverbSend: 0.5, duckAmount: 0.55, cutoff: 900, lfoDepth: 0.05, lfoRate: 0.02, eqHz: 1700, eqDb: 5 }),
    newChannel("answer", { defaultInstrument: 8, volume: 0.9, delaySend: 0.75, reverbSend: 0.6, duckAmount: 0.6, cutoff: 1100, pan: 0.1, eqHz: 1800, eqDb: 3 }),
    newChannel("pad", { defaultInstrument: 9, volume: 0.55, delaySend: 0.2, reverbSend: 0.8, duckAmount: 0.35, cutoff: 1500, hpHz: 60, eqHz: 2000, eqDb: 2 }),
    newChannel("atmos", { defaultInstrument: 6, volume: 0.9, reverbSend: 0.2, duckAmount: 0.25 }),
  ], CHANNEL_COUNT);

  // Two dub macros for the Perform panel. A is the mix as written, so a macro at 0 changes nothing.
  const STAB_CH = 4, PAD_CH = 6;
  s.macros[0] = {
    name: "Dub out",
    targets: [
      { id: globalId(G.delayFeedback), a: s.globals[G.delayFeedback], b: 0.88 },
      { id: channelId(STAB_CH, CH.delaySend), a: s.channels[STAB_CH].params[CH.delaySend], b: 0.95 },
      { id: globalId(G.reverbReturn), a: s.globals[G.reverbReturn], b: 1.45 },
      { id: channelId(STAB_CH, CH.cutoff), a: s.channels[STAB_CH].params[CH.cutoff], b: 600 },
    ],
  };
  s.macros[1] = {
    name: "Wash",
    targets: [
      { id: channelId(PAD_CH, CH.reverbSend), a: s.channels[PAD_CH].params[CH.reverbSend], b: 1 },
      { id: globalId(G.delayLp), a: s.globals[G.delayLp], b: 8000 },
    ],
  };
  s.patterns = [newPattern("p00", CHANNEL_COUNT)];
  s.order = [0];
  return s;
}
