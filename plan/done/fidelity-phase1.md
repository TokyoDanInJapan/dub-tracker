# Fidelity proposal and its Phase 1

§17. Phase 2 became M8, and Phase 3 became M7 and M9. This is a record of implemented work.
Section numbers are those of the original single `PLAN.md`, so references such as §21.2 in code
comments still apply. Gap lists here are as measured on the date given. The current open items are
in `../pending/open-items.md`.

## 17. Proposal: fidelity and features (draft, 14 November 2026)

Sources: measurements of four reference tracks, measurements of the AADT sample pack in
`input/samples` (not in git), and a code review of the engine by Codex.

### 17.1 What the measurements show

| Area | Demo | References and samples |
| --- | --- | --- |
| Chord fundamentals | `oscMix` 0.35 cancels them by 26 dB (`dsp.rs` oscillator: saw −2/π against square +4/π, cancelling at 1/3) | full |
| 160 to 250 Hz | 6 to 9 dB low | |
| 300 to 640 Hz | 3 to 5 dB hot, 6 to 8 dB with a brighter saw | |
| 1.3 to 6.4 kHz | 11 to 13 dB low | reverb shimmer, delay highs, hats, crackle |
| Midrange wash | gaps of −16 dB between hits | pads fill the gaps (floor −9 dB, fully stereo) |
| Stereo, 300 Hz to 3 kHz | correlation 0.84 | about 0.7 |
| Kick | decay 0.55 s | about 230 ms to −30 dB, pitch from 80 to 180 Hz down to 44 to 55 Hz in 60 ms |
| Hats | 35 ms, mono | about 90 ms, fully stereo |
| Sub | pure sine | pure sine, so no change |

### 17.2 Phase 1: quick wins (about 2 days)

Engine (Codex):
1. Fix the oscillator polarity so saw and pulse fundamentals add. Keep the old blend as an option.
2. Make the master stage cleanly bypassable at zero drive, and add an output trim after it.
3. Smooth the mute toggle, which skips its 5 ms ramp now.
4. Calibrate the delay saturation, so feedback does not change with drive.

Demo (Claude):
1. Move the open hat onto the hat channel, and use channel 6 for a pad: a stab patch with a slow
   attack, low sustain and a long release, into a generous reverb send.
2. Retune the stab after the oscillator fix: lower gain, longer decay, a smaller LFO depth, a
   narrower spread and a lower cutoff against the hotter 300 to 640 Hz region.
3. Reverb: shorter predelay, longer decay, a higher return, more delay-to-reverb and a lower
   `duckReturns`. Raise `delayLp` and lower the reverb damping to restore presence.
4. Kick decay of about 0.45 s, wider and longer hats, articulated sub gates, `masterDrive` 0.
5. Reset automated params explicitly at row 0, and use fewer, larger chord changes and throws.
6. Check every step against the references with the analysis scripts.

### 17.3 Phase 2: engine features (about 2 weeks)

1. Independent dry, send and return ducking.
2. Channel high-pass and a broad EQ, and return EQ with split-band width.
3. Plate reverb controls: damping in Hz, calibrated decay time, diffusion and modulation depth.
4. Extra delay taps and adjustable crossfeed.
5. Stab articulation: phase variation, velocity to filter and gentle pitch drift.
6. A shaped noise bed: coloured noise, slow movement and time-based crackle.
7. A lookahead safety limiter, then optional glue compression.
8. Oversampling for drive stages where aliasing is audible.

### 17.4 Phase 3: sampler and tracker features

1. **Sampler instrument.** One-shots and loops, a root note, start and end points, loop modes,
   tempo sync for loops (the AADT pack is at 110 BPM), reverse, and a filter. Samples load into a
   preallocated pool in the engine, with no allocation in `process`. Songs reference samples by
   name, and the browser stores the audio, so songs stay small and samples never enter git.
2. **Reference A/B panel:** loudness-matched playback of a reference track, with band power,
   crest factor and M/S spectrum compared live.
3. **Song-level automation** across order entries, alongside the pattern lanes.
4. **Dub snapshots and macros:** morph several sends, filters and returns at once, from MIDI.
5. **Preroll and state chase,** so a section plays with its preceding automation and tails.
6. **Chord and preset browser** with voiced previews and saved patches.

### 17.5 Status: Phase 1 done (14 November 2026)

Engine (Codex):
- The oscillator fundamentals add at every mix. The stab level is recalibrated, and the m9
  reference measures −8.00 dBFS.
- `masterDrive` 0 bypasses the master stage exactly. Drive above 0 is gain-compensated, and
  `outputTrim` (global 22) sets the level after it.
- Mute ramps over 5 ms.
- Delay saturation has unity small-signal gain, so feedback no longer changes with drive.
- Atmos retriggers are legato.
- 59 Rust tests pass.

Demo (Claude): a pad layer, the open hat on the hat channel, gated sub offbeats, longer chord
phrases, a denser reverb, a brighter delay, a clean master and row-0 resets in every pattern.

| | Before | After | References |
| --- | --- | --- | --- |
| Crest factor | 12.6 dB | 15.1 dB | 14 to 17 dB |
| RMS / peak | −15.4 / −2.7 dBFS | −16.7 / −1.2 dBFS | −14 to −18 dBFS RMS |
| 160 to 250 Hz | 6 to 9 dB low | within 4 dB | |
| 300 to 640 Hz | 3 to 5 dB hot | in range | |
| 1.3 to 4 kHz | 11 to 13 dB low | 5 to 9.5 dB low | |
| Wash between hits | −16.4 dB | −9.9 dB | −10 to −15 dB |
| L/R correlation, mids | 0.84 | 0.50 | about 0.7 |
| Hats, breakdown drop | about 4 dB | 9 dB | 17 to 20 dB |

Still open, and expected from Phase 2:
- Presence. Return EQ and better reverb controls should help.
- Mid width. Split-band width on the returns should fix it.
- Energy below 35 Hz.
