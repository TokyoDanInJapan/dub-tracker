# Demo: Halflight, from p1

§23. This is a record of implemented work. Section numbers are those of the original single
`PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists here are as
measured on the date given. The current open items are in `../pending/open-items.md`.

## 23. Fourth demo: Halflight, from p1 (16 November 2026)

- **Source:** the user asked for a new demo from their track p1 (in `input/songs`, not in git;
  the request named `p1a.m4a`, which does not exist, so p1 was used). The method is the
  `track-from-reference` skill: Demucs stems, then measurement of each part on its own stem.
- **What p1 measures:**
  - **Timing:** 112.00 BPM, straight. About 6.4 s of fade-in, then 136 bars (4:51). Bar numbers
    here count from the first full bar.
  - **Drums:** a kick on every beat and a clap on beats 2 and 4 from bar 1 to 136.
    - The kick is A#1 (58 Hz) after a sweep from about 118 Hz that is gone by 40 ms. It holds,
      then drops: -6 dB at 90 ms, -12 at 130 and -20 at 155.
    - The clap is three or four bursts about 10 ms apart. It centres near 4 kHz with little at
      400 Hz to 1 kHz, over a body near 200 Hz. It rolls on steps 14 to 16 of even bars 32 to 54
      and drops out in bars 75 to 80, with a four-step roll ending bar 80.
    - Offbeat open hats in bars 81 to 128, a narrow band of noise near 2.5 kHz.
    - A drum skin on step 4 of the last bar of each phrase from bar 20: D#3 with inharmonic
      partials at about 1.1, 1.3, 1.7, 1.9 and 2.1 times, -24 dB at 80 ms.
  - **Sub:** D#1 (39 Hz) held all song, ducked about 6 dB by each kick and back by the next 8th.
    Its 2nd harmonic is 13 dB down and its 3rd 16 dB. It is 6 dB down until bar 9 and full by 17.
  - **Pad:** two chords, D# sus2 over A# (A#2 A#3 D#4 F4 A#4) and B major (B2 B3 D#4 F#4 B4).
    - The vamp starts at bar 17. B comes at bar 19 and then every 6 bars from 27 to 63, for 2
      bars each, so the cycle runs across the 4-bar phrases. From bar 65 the pad holds D# sus2.
    - D#4 leads: F4 and A#4 sit about 15 dB under it.
    - The intro (bars 1 to 16) is the same chord filtered, rising about 23 dB, then 13 dB more as
      the vamp comes in. The low notes drop out in bars 75 to 82 and fall away from bar 130.
  - **Held tones:** the track's character.
    - D#5 from about bar 8 to the end.
    - A#4 from bar 33, the loudest part from bar 62. It wanders about ±20 cents and its
      harmonics fall about 12 dB an octave (2nd -13 dB, 4th -20, 8th -31, 16th -45), so its
      upper harmonics fill 3.5 to 7 kHz.
    - A#5 from bar 59, and C#5 a little flat from bar 40, held from bar 88 to the end.
  - **Noise:** a wide noise swell in bars 57 to 61, and noisy bursts every two bars in bars 78
    to 90 and 110 to 120, fading. Demucs puts both in the vocals stem.
- **The demo** (`model/demoHalflight.ts`, key `halflight`) follows that plan with original
  patterns and sounds, on all 16 channels:
  - **Drums:** the kick is gated after six ticks (G06) for p1's hold-then-drop. The clap is two
    rim channels 10 ms apart, each with one retrigger, over a short 200 Hz knock. The skin is a
    membrane.
  - **Pad:** a dark low pad (a fifth with its middle note silent) and an upper pad with one
    instrument per chord, so each chord has p1's note levels (chord levels are per instrument).
    B major is maj7 in its first inversion with the A# silent, as there is no major triad type.
  - **Tones:** a single filtered saw (stab, cutoff 2.8 kHz) with the A#4 channel's EQ taking
    5 dB out near its 2nd harmonic, and a slow random pitch LFO for the wander.
  - **Sub:** the sub voice plus an octave channel, as the sub voice has no 2nd harmonic.
  - **Noise:** the swell is a hat voice held with a 2.5 s attack, as the atmos bed is far too
    quiet for it. Wide air (an atmos bed) sits under the intro on the bursts' channel.
- **Ways it went wrong on the way:**
  - The first reading put the downbeat on p1's first kick, three bars before its first full bar.
    Every event then fell three bars off the phrase (the vamp "at bar 20"). Shifted, the events
    land on phrase boundaries.
  - The vamp held B major after bar 64, because the last change back to D# sus2 fell outside
    the change test. The bar-by-bar note table caught it.
  - With `phaseVariation` on two oscillators at zero detune, the stab cancels random harmonics
    on each note. The tones use `phaseVariation: 0`.
  - The atmos model-1 bed is driven by `rain`, not `hiss`, and four parameter values were out of
    range (the demo test caught those).
- **Measured against p1** (stems of both, the demo rendered at p1's loudness; dB per band):

| | p1 | demo |
| --- | --- | --- |
| Drums 30-90 Hz / 1.5-4 kHz / 4-11 kHz, bars 82-128 | 54.1 / 29.4 / 27.0 | 55.1 / 29.9 / 28.7 |
| Bass 30-90 Hz, bars 1-16 / 18-44 / 82-128 | 51.7 / 55.8 / 55.5 | 51.5 / 55.3 / 55.2 |
| Sub's level per 16th, bars 30-61 | -19 -15 -13 -13 | -19 -16 -14 -13 |
| Kick: -6 / -12 / -20 dB at | 90 / 130 / 155 ms | 80 / 130 / 140 ms |
| Other 90-250 / 250-600 / 600-1500 Hz, bars 82-128 | 42.0 / 47.9 / 45.3 | 40.3 / 48.1 / 44.4 |
| Other 1.5-4 kHz / 4-11 kHz, bars 82-128 | 39.5 / 29.4 | 38.7 / 27.0 |
| Other side/mid, bars 18-44 / 82-128 | -7.6 / -5.6 | -5.9 / -6.5 |
| A#4 / D#5 / A#5 / C#5, bars 97-104 (`tonelvl`, other) | 68 / 58 / 54 / 54 | 62 / 55 / 55 / 52 |
| Chord B's blocks (bars 25-32, 41-48): B2 | 60, 55 | 55, 53 |
| Mix, whole song: 30-90 / 250-600 / 1.5-4k / side | 57.8 / 46.9 / 37.8 / -8.3 | 58.0 / 44.7 / 35.4 / -7.9 |

  - **Loudness:** the demo plays at -16.7 dBFS RMS, beside Deep Station (-16.7), Low Drift
    (-16.2) and Undertow (-17.6).
- **Gaps that remain:**
  - p1's chords hold D#3, F#4 and B4 in the static section and strong 5th harmonics (G5), which
    the demo lacks: third octaves at 160, 400 and 800 Hz read 10, 10 and 19 dB short in the mix.
  - The kick carries about 6 dB too much at 70 to 90 Hz.
  - The top above 5 kHz is narrower than p1's (side/mid -11 against -6 dB).
  - p1's swell and bursts sound vocal (formants near 700 Hz to 1.5 kHz); the demo's are plain
    noise. The A#4 tone reads 3 to 6 dB under p1 in the peak, at its fader's limit.
  - The intro's low notes are about 10 dB short.

### 23.1 Engine changes that would help (suggestions for a later milestone)

Each comes from a workaround in Halflight. None is needed for the demo as it stands.

1. **A louder atmos bed, or lower hat filters.** The model-1 bed reaches only about -41 dBFS RMS
   at full settings, so a noise swell needs a hat voice, whose high-pass cannot go under 1 kHz or
   its band-pass under 2 kHz. Either a wider atmos gain range or hat filter minimums near 200 Hz
   would allow a mid-band swell.
2. **More chord types, or chord levels per cell.** There is no major triad (B major needed maj7
   in its first inversion with member 4 silenced), and chord levels are per instrument, so two
   chords with different balances need two instrument slots. A major triad and add9 types, or a
   small per-song chord table, would help.
3. **A 2nd harmonic on the sub.** The sub voice adds only its 3rd. p1's sub, like ps1's
   (§20.5), has a 2nd harmonic 13 dB down, which needs a second channel.
4. **Note chase on start.** Held tones struck many bars earlier stay silent when playback starts
   after their note-on. Re-triggering a channel's last note (within its sustain) when playback
   starts mid-song would make held-tone tracks playable from anywhere.
5. **A gentler filter slope.** p1's tone falls about 12 dB an octave from its fundamental, which
   the stab's filter only approximates with a channel EQ cut. A 6 dB/oct option or a tilt control
   would match it directly.

### 23.2 Tuning pass on M12 (25 November 2026)

A tuning pass against the gaps measured in §25.4.3, on the M12 engine (`effa102`). Only
`demoHalflight.ts` changed. Scratch files and renders are in
`~/.cache/dub-techno-sep/work/tune-halflight/`, with the final figures in `final.txt`.

- **p1's D#3 and F#3 are a struck riff, not pad notes.** Folded at a 64th of a bar, they are
  hits about a 16th long, with a strong 5th harmonic (G5):
  - every bar from bar 17: D#3 on steps 7 and 9½
  - chord B's bars: F#3 joins those hits
  - even bars from bar 62: F#3, D#3, F#3 and D#3 on steps 11, 12, 14 and 15
- **What changed:**
  - **Riff:** a new stab instrument (slot 16) on channel 6, which carried only the intro air
    and is free from bar 17. It ramps in from -8 dB at bar 17 to full at bar 25. Chord B's hits
    are the minor chord with A#3 silent. The song is at the limit of 8 song lanes, so the
    riff's level is in the fader and the air's in its cell.
  - **Kick:** drive 0.2 to 0.8, `pitchEnv` 12 to 36, `pitchDecay` 0.016 to 0.008, fader 0.71
    to 0.53 (to keep p1's low-band power shares).
  - **Pads:** a +7 dB bell at 1.8 kHz on the pad and high channels. The low pad drops 14 dB in
    bars 75 to 82 (was 32), and the outro drop now starts at bar 129, as in p1.
  - **Swell, bars 57 to 61:** high-pass 300 Hz, low-pass 750 Hz, colour -0.7, motion 0.3
    octaves, `bedGain` 14. The pads, high chord and tones dip under it by 6 to 12 dB.
  - **Width:** reverb damping 6 to 12 kHz, clap pans ±0.4, the A#4 tone's reverb send 1.
  - **Clap:** a rim with body 1, body high-pass 1500 Hz, body decay 0.04 s and no burst noise,
    with an 8 kHz channel low-pass.
  - **Open hat:** decay 0.3 s. **Bursts:** an atmos voice (white noise, 500 Hz to 4 kHz,
    `bedGain` 10) in place of a hat voice.
- **Results** (p1, before, after):

  | Gap | Measure | p1 | Before | After |
  | --- | --- | --- | --- | --- |
  | D#3 / F#3, bars 17-128 | other stem, dB per 8 bars | 49-56 / 47-54 | 1-13 / 0-13 | 50-55 / 42-52 |
  | Mix 160 / 400 / 800 Hz, bars 82-129 | third octaves against p1 | 0 | -7 / -14 / -21 | 0 / -4 / -4 |
  | Kick and sub drive | drums, 120-300 Hz / 300 Hz-1 kHz against the low band | -16 / -28 | -23 / -40 | -18 / -30 |
  | F#3 on even bars, 70-97 | other stem, per bar | 38-43 | absent | 40 |
  | Mix 1.2-2.5 kHz, bars 33-128 | four third octaves against p1 | 0 | -5 to -6 | -3 to +1 |
  | Low pad drop, bars 75-82 | other stem | -11 to -21 | -32 | -14 / -15 |
  | Kick 79 / 100 Hz | third octaves against p1 | 0 | +5 / +3 | +2 / +2 |
  | Width above 5 kHz, bars 82-129 | side/mid | -5.7 | -11.0 | -7.1 |
  | Swell colour, bars 57-61 | 1.5-4 kHz against 250-600 Hz | -19.2 | -2 | -20.0 |
  | Clap tail, bars 59-74 | -6 / -12 / -20 dB times | 25 / 50 / 85 ms | 30 / 30 / 35 ms | 30 / 40 / 60 ms |
  | Open hat | -12 dB time, 6-11 kHz | 85-90 ms | 55 ms | 90 ms |
  | Power shares, bars 82-129 | per band | | 50-90 Hz 39.8% (p1 32.1) | within 1.1 points |

- **The clap-tail target in §25.4.3 was an artefact.** Over bars 33 to 74, `env.py` averaged
  the rolls on steps 14 to 16 into the beat-4 clap. Bars 59 to 74 have no rolls or hats, and
  give p1's real tail: -20 dB at 85 ms.
- **Tried and reverted:** a volume lane for the riff (over the 8-lane limit), delay sends for
  width (the delay's low-pass is at 3.5 kHz), the tone's stereo spread (no effect), a reverb
  width split at 2 kHz (narrowed the mids), less pad detune (no gain at 1.2 to 2.5 kHz) and a
  quiet hat after each clap for its tail (too quiet early).
- **New side effects:** the intro is 3 dB over p1 at 2 kHz, from the pad EQ. The reverb
  damping is global, so every tail is brighter, though the mix's 8 to 10 kHz bands stay within
  2 dB. The remaining gaps are in §25.4.3.

### 23.3 Sub drive pass on M13 (26 November 2026)

A short pass to use the M13 sub `drive` (§26) against the two sub gaps in §25.4.3. Only
`demoHalflight.ts` changed. Every render used the M13 wasm snapshot
(`~/.cache/dub-techno-sep/wasm/m13.wasm`, SHA-256 `6fe63266…`). Scratch files and renders are in
`~/.cache/dub-techno-sep/work/tune-halflight-drive/`. Claude re-rendered the final mix and the
sub alone, and both matched the agent's renders byte for byte.

- **What changed:**
  - **Sub instrument:** `drive` 0.4 (new), `lp` 900 (was 400), `harmonics` 0.15 (was 0.4) and
    `harmonic2` 0.85 (was 1).
  - **Sub channel:** no channel `drive` (was 0.05). Its symmetric clip cost about 3 dB of the
    fundamental and pushed the 2nd down to -18 dB once the sub drive was on.
  - **`SUB_VOL`** 0.63 (was 0.89), which keeps the sub's level: its fundamental is 87 dB as
    before (p1 86).
- **The sub's series**, bars 82-129, in dB against the fundamental (the exact sub render
  against p1's bass stem):

  | Harmonic | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 (G4) | 11 | 12 | 13 | 14 | 15 | 16 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | p1 | -18 | -16 | -26 | -22 | -36 | -28 | -32 | -32 | -35 | -35 | -39 | -38 | -41 | -41 | -43 |
  | Before | -15 | -15 | -24 | -24 | -30 | -34 | -38 | -40 | -45 | -49 | -53 | -56 | -60 | -63 | -68 |
  | After | -15 | -15 | -19 | -25 | -24 | -30 | -30 | -32 | -34 | -36 | -40 | -41 | -42 | -44 | -47 |

- **The mix,** bars 82-129, in dB against the 35-45 Hz band:

  | Measure | p1 | Before | After |
  | --- | --- | --- | --- |
  | G4 line, 388.9 Hz | -32.5 | -46.9 | -36.4 |
  | 11th, 428 Hz | -31.5 | -43.4 | -38.5 |
  | 356-449 Hz in all | -20.0 | -23.9 | -23.3 |
  | 400 Hz third octave (bars 82-129 / 33-128) | 0 / 0 | -4 / -4 | -3 / -4 |
  | Power shares, 20-50 / 50-90 / 90-150 / 150-300 Hz | 43.8 / 32.1 / 4.0 / 3.9 | 43.9 / 31.8 / 5.0 / 3.9 | 43.1 / 32.0 / 5.0 / 4.3 |

  The mix RMS is unchanged (-11.6 dB, p1 -11.7), and every other third octave stays within
  1 dB of before.
- **The 400 Hz gap is mostly not the sub.** p1's band totals -20 dB while its strongest lines
  are only -31 to -35 dB, so most of it is broadband. The sub's 10th now matches p1's bass stem
  (-34 against -35), but the mix's G4 line is still 3.9 dB short, so the rest of p1's G4 is
  outside its bass stem.
- **New side effect:** the drive's fixed bias adds even harmonics, so the 4th and 6th are 7 and
  12 dB over p1. They fall on D#3 and A#3, which are chord tones, and cost 0.4 points of the
  150-300 Hz share. `harmonic2` and `harmonics` cannot cancel them.
- **Tried and reverted:** channel drive 0.05 with sub drive 0.25 to 0.35 (the 2nd fell to
  -18 dB), sub drive 0.45 to 0.6 (the G4 line came within 1 dB of p1, but the 90-150 Hz share
  rose to 5.5-5.8% and the 150-300 Hz share to 4.6-4.9%), and `lp` up to 1200 Hz (1 to 2 dB
  change only).

### 23.4 Tuning pass on M14 (27 November 2026)

A tuning pass against the gaps in §25.4.3, using the M14 features (§27). Only
`demoHalflight.ts` changed. Every render used the M14 wasm snapshot
(`~/.cache/dub-techno-sep/wasm/m14-2518889b.wasm`, SHA-256 `2518889b…`). Scratch files and
renders are in `~/.cache/dub-techno-sep/work/tune-halflight-m14/`, with the final figures in
`fin/meas.txt` and `fin/gaps.txt`.

- **Baseline:** the unchanged demo renders byte for byte the same on M13 and M14 (`cmp` on the
  44.1 kHz WAV). The M13 wasm cannot load a version 13 blob, so the M13 render used the web and
  tools code of `9b18dc8^`, where `demoHalflight.ts` is the same file. The M14 render also
  matches the §23.3 final render, and all its figures match §23.3.
- **What changed:**
  - **A#4 tone:** channel `width` 0.7 with `widthHz` 3000. Its LFO moves the pitch, so a pan
    LFO was not possible.
  - **Kick:** `knock` 0.8, `knockHz` 400, `knockDecay` 0.008. The drive leaves a hole at
    400 Hz in the attack, and the knock fills it.
  - **Sub:** instrument `drive` 0.25 (was 0.4) and `harmonic2` 1 (was 0.85), with channel
    `drive` 0.15 (was 0). `SUB_VOL` 0.93 (was 0.63) keeps the sub's level in the mix.
  - **Clap:** rim `bodyDecay` 0.25 s (was 0.04).
  - **Pad bells:** two new song lanes set `eqDb` on the high chord (0 until bar 16, then 7) and
    on the pad (0 until bar 32, then 7).
  - **Under the swell:** four new song lanes set the kick (-3.5 dB), both claps and the clap
    body (-4.5 dB) in bars 57 to 60. The sub lane falls 2.5 dB there. In bars 59 and 60 the
    high chord stays 6 dB down, the A#4 tone 5 dB and the C#5 tone 10 dB, and the pad's cutoff
    lane is 1200 Hz.
  - The song now has 14 song lanes. The old limit was 8.
- **The sub drive's 4th and 6th are not tuning.** A sweep of sub `drive` (0 to 1),
  `harmonic2` (0 to 1), `harmonics` (0 to 0.6), `lp` and channel `drive` (0 to 1) found no
  setting with the 4th under -26 dB that keeps the series above the 8th. With sub drive 0.2
  the 4th and 6th read -27 and -34 dB, but the 11th to 16th fall to -50 to -66 dB. With
  channel drive alone the 2nd falls to -34 dB. The drive's fixed offset of 0.2 before its
  `tanh` (`engine/src/sub_drive.rs`) makes the even harmonics. An offline model of the voice
  and drive matches the engine within 1 dB. In the model, an offset of 0 with `harmonic2` 1,
  `harmonics` 0.3 and `drive` 0.4 gives a 4th of -26 dB (p1 -26) and keeps the 10th to 16th
  within 2 dB of today. Its 6th is still -28 dB (p1 -36). §25.4.3 gives the engine slice.
- **The clap tail was not engine work.** The rim `body` is at its maximum, but a longer
  `bodyDecay` lengthens the tail under the common envelope. The §25.4.3 entry was wrong.
- **The 400 Hz gap was mostly the kick.** The kick's attack read 11 dB under p1 at 400 Hz
  against 40-120 Hz. The knock fills it, and the mix's 400 Hz third octave goes from 3 dB
  under p1 to 2 dB over.
- **Results** (p1, before, after). Mix figures are `cmp2.py` third octaves against the 40 Hz
  band. Kick figures are 1024 (46 ms) and 2048-sample (93 ms) Hann windows at beats 1 and 3,
  bars 17-60, against 40-120 Hz, on the drums stems. The sub series uses 32768-sample Hann
  windows, bars 82-129, on p1's bass stem and our exact sub render.

  | Gap | Measure | p1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Width above 5 kHz | side/mid, bars 82-129 / 33-81 | -5.7 / -7.4 | -7.1 / -9.2 | -5.5 / -8.1 |
  | 400 Hz, bars 82-129 | third octave against p1 / 356-449 Hz total | 0 / -20.0 | -3 / -23.3 | +2 / -18.5 |
  | 400 Hz, bars 33-128 | third octave against p1 | 0 | -4 | -1 |
  | G4 line, 388.9 Hz | dB against 35-45 Hz | -32.5 | -36.4 | -34.4 |
  | Kick attack, 46 ms | 400 Hz third octave / 300 Hz-1 kHz | -21 / -16 | -32 / -21 | -22 / -19 |
  | Kick, 93 ms | 400 Hz third octave / 300 Hz-1 kHz | -34 / -29 | -39 / -31 | -34 / -29 |
  | Kick attack, 46 ms | 800 Hz to 3.2 kHz third octaves | -34 to -50 | -40 to -59 | -39 to -58 |
  | Sub 2nd, 3rd, 5th, 7th | dB against the fundamental | -18 -16 -22 -28 | -15 -15 -25 -30 | -18 -14 -22 -28 |
  | Sub 4th, 6th | dB against the fundamental | -26 -36 | -19 -24 | -20 -24 |
  | Sub 11th to 16th | dB against the fundamental | -35 -39 -38 -41 -41 -43 | -36 -40 -41 -42 -44 -47 | -35 -37 -39 -40 -41 -44 |
  | Clap tail, bars 59-74 | 1.5-5 kHz, -6 / -12 / -20 dB times (bandenv, 46 ms frames) | 70 / 90 / 130 ms | 60 / 70 / 90 ms | 60 / 80 / 120 ms |
  | Intro, bars 2-16 | 2016 / 2540 Hz third octaves against p1 | 0 / 0 | +3 / +2 | 0 / +2 |
  | Vamp, bars 17-32 | 1600 / 2016 Hz third octaves against p1 | 0 / 0 | +4 / +3 | -1 / 0 |
  | Swell, bars 57-60 | 30-90 Hz per bar against bars 53-56 (`arrdiff`) | 0 | +1 to +3 | 0 to +1 |
  | Swell, bars 59-60 | 1.5-4 kHz / 4-11 kHz per bar (`arrdiff`) | 0 | +3 / +2 to +3 | -1 to -2 / 0 to +1 |
  | Swell, bars 57-58 | 600 Hz-1.5 kHz / 1.5-4 kHz per bar (`arrdiff`) | 0 | -4 / -5 | -2 / -4 |
  | Bursts, bars 110-120 | 600 Hz-1.5 kHz lift in the mix at the burst steps | +0.5 | +1.0 | +1.0 |

- **Regression checks** (p1, before, after):

  | Check | p1 | Before | After |
  | --- | --- | --- | --- |
  | RMS, bars 82-129 / 33-128 / 17-32 (dBFS) | -11.7 / -11.8 / -11.8 | -11.6 / -11.8 / -12.1 | -11.6 / -11.9 / -12.1 |
  | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bars 82-129 (%) | 43.8 / 32.1 / 4.0 / 3.9 | 43.1 / 32.0 / 5.0 / 4.3 | 42.9 / 31.1 / 5.3 / 4.6 |
  | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bars 33-128 (%) | 44.7 / 33.3 / 4.3 / 4.2 | 44.9 / 33.4 / 5.3 / 4.5 | 44.6 / 32.2 / 5.7 / 4.7 |
  | Sub's duck per 16th, bars 82-129 (mix, 38.9 Hz) | -8.2 -1.5 -0.1 0 | -6.7 -2.6 -0.7 0 | -6.8 -2.6 -0.7 0 |
  | Third octaves, bars 82-129 and 33-128 | | | within 1 dB of before, except 400 Hz (the gap) and 6.4 to 10 kHz (1 dB closer to p1) |
  | Third octaves, bars 17-32 | | 400 / 504 / 1008 Hz: -1 / +1 / +7 | +2 / +2 / +5 |

  The 50-90 Hz share falls 0.9 points because the sub's 2nd harmonic is now 3 dB lower, as
  in p1. The 79 Hz third octave moves 1 dB closer to p1. The 90-150 Hz share rises 0.3 points
  with the sub's 3rd. The 400 and 504 Hz bands of bars 17-32 rise with the knock and stay
  within 2 dB of p1.
- **New side effect:** the channel drive on the sub leaves a DC offset of 0.004 in the mix (was
  0.00006). The sub drive has its own DC blocker, but the channel drive has none. The offset is
  about -48 dBFS and pulses with the kick's duck. No test bounds it for Halflight.
- **Tried and reverted:**
  - Tone width 0.4 to 2 at 1 or 3 kHz, and 0.55 at 4.5 kHz. Width 1 overshot (-3.6 dB), and
    0.55 gave -5.7 dB until the longer clap tail added mid above 5 kHz.
  - Knock at 700 to 1200 Hz (0.3 to 1). A single sine at 950 Hz matched the 300 Hz-1 kHz and
    1-2.5 kHz band totals, but put one line 17 dB over p1 in the 1 kHz third octave and 3 dB
    over in the mix of bars 17-32. p1's attack is broad, which one line cannot copy.
  - Knock 0.7 and 0.75 at 400 Hz. They changed the 400 Hz band by under 0.5 dB.
  - Kick `pitchEnv` 48 (was 36). It brought the 46 ms attack within 1 to 5 dB of p1 from
    126 Hz to 3.2 kHz, with the sweep at 83 Hz at 20 ms (p1 75, before 78). But the kick's
    400 Hz energy over the bar fell 6.5 dB, and the mix's 400 Hz third octave went back to 2 dB
    under p1 (4 dB under in bars 33-128). A knock of 1 recovered only 1 dB of that. `pitchDecay`
    0.010 and 0.012 also brightened the attack, but put the sweep at 89 and 97 Hz at 20 ms.
  - Kick `click` 1, with `tone` 3 or 6 kHz. It lifted only 2 to 8 kHz, by 1 to 9 dB.
  - The sub with channel drive 0.15 at `SUB_VOL` 1.0. The sub sat 0.6 dB high in the mix, and
    the 20-50 Hz share rose 3 points.
  - Sub `harmonics` 0 or 0.05 under the new drive. The 3rd stayed at -15 dB, because the
    drives make it.
  - Swell: `noiseLpHz` 900 to 1100, `noiseHpHz` 350 to 400, and a channel low-pass at 1.4 to
    2 kHz. The filters lift 1.5-4 kHz more than 600 Hz-1.5 kHz, and the channel low-pass took
    15 dB off the top. In the mix, `noiseLpHz` 900 changed bars 57-58 by 1 dB only.
  - Bursts: `noiseHpHz` 900 to 1200, a channel high-pass at 800 to 1400 Hz, and lower sends.
    The best took 3.5 dB off the 600 Hz-1.5 kHz excess of the stem but 7 dB off 250-600 Hz.
    In the mix the bursts already lift 600 Hz-1.5 kHz by only 0.5 dB more than p1's.
  - A darker pad (instrument cutoff 1.5 or 3 kHz) against the 1 kHz excess of bars 17-32. It
    is one line near A#5 (932 Hz), which the filter does not reach.
- **Gaps that remain** are in §25.4.3.

### 23.5 Second tuning pass on M14 (27 November 2026)

A second pass against the gaps left in §25.4.3, on the same M14 wasm snapshot
(`m14-2518889b.wasm`, SHA-256 `2518889b…`). The sub was left alone: its 4th and 6th harmonics
and the DC offset wait for M15 (`plan/done/m15-sub-drive-bias.md`). Only `demoHalflight.ts`
changed. Scratch files and renders are in `~/.cache/dub-techno-sep/work/tune-halflight-m14b/`,
with the final figures in `fin/meas.txt` and `fin/f.txt`.

- **Baseline:** the module from §23.4 renders byte for byte as that pass's final render
  (`node tools/render.ts --demo=halflight --rate 44100`, SHA-256 `93f7baf7…`).
- **The 400 Hz band was the kick's excess, not a match.** Folded over the first 160 ms of
  beats 1 and 3 (bars 17-60, 356-449 Hz), the §23.4 kick carried 7.4 dB more 400 Hz than p1's
  drums stem, nearly all in the first 17 ms. It filled a shortfall that p1 carries in its other
  and bass stems. With `pitchEnv` 48 the knock no longer adds to that band in the first 10 ms
  but shapes it: the band peaks 12 to 23 ms in, as p1's does, and its total is within 1 dB of
  p1's drums stem. The mix then needs its 400 Hz from the parts that carry it in p1.
- **Two 400 Hz sources found in p1's other stem:**
  - **A G4 tone in bars 33 to 80,** 14 cents flat (388.9 Hz, the 10th harmonic of D#1). It
    holds steadily, dips a little with each kick, as the pad does, and does not follow the
    chords. p1's mix G4 rises 4 to 9 dB over the sub's own G4 from bar 33 and falls back at
    bar 81. Like the flat C#5, it fits a set of tones on the harmonics of D#1.
  - **Chord B's voicing moves in its second bar.** In the first bar B4 leads. In the second
    bar F#4 (370 Hz) leads and B4 falls about 15 dB. This holds for every pair from bar 27 to
    64. The old voicing kept D#4 on top in both bars.
- **What changed:**
  - **Kick:** `pitchEnv` 48 (was 36), `click` 0.7 (was 0.4), `tone` 4000 Hz (was 3000). The
    knock is unchanged. A new song lane sets the kick channel's low-pass to 1500 Hz in bars 1
    to 8 and 2200 Hz in bars 9 to 16, and opens it from bar 17, because p1's kick attack at 1.6
    to 3.2 kHz is 5 to 12 dB darker in the intro.
  - **Chord B:** the "pad B" voice has B4 at 0 dB, D#4 at -8 and F#4 at -10 (was -9, 0 and -5).
    In each pair's second bar a single F#4 on the "pad" voice takes over. The first pair (bars
    19 and 20) plays 10 and 7 dB quieter, as in p1.
  - **G4:** the flat tone voice (`tune` -0.15) plays G4 on the swell's channel, which is
    silent then. It enters at bar 33 at -16 dB, rises 4 dB at bar 49, gives way to the swell at
    bar 56, comes back at bar 62 (which also ends the swell) and stops at bar 81.
  - **Swell:** `noiseLpHz` 2500 (was 750). A new song lane sets the swell channel's low-pass to
    1000 Hz in bars 59 to 61, so the swell is bright in bars 57 and 58 and dark as it fades.
  - The song now has 16 song lanes.
- **Why the swell needed more top:** p1's stems do not add up to its mix at 1.5 to 4 kHz in
  bars 53 to 61. The four stems sum to 29.2 dB there in bar 56, against 33.4 in the mix, so
  the stems cannot say which part carries it. In the mix, p1's 1.5 to 4 kHz is a broad floor
  with no strong lines. Its median bin is 6 to 7 dB over ours in bars 53 to 61. In bars 53 to
  56 our pad harmonics make up the band total. In bars 57 and 58 the pads dip, and the floor
  is missing. The swell's own top now gives it.
- **Results** (p1, before, after). Kick figures are 1024 (46 ms) and 2048-sample (93 ms) Hann
  windows at beats 1 and 3, bars 17-60, against 40-120 Hz, on the drums stems. Swell figures are
  `arrdiff.py` per bar, ours minus p1. Chord B figures are peak bins per bar on the other stems,
  averaged over the pairs from bar 27 to 64.

  | Gap | Measure | p1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Kick attack, 46 ms | 635 / 800 / 1008 / 1270 / 1600 Hz | -32 / -34 / -37 / -39 / -42 | -34 / -39 / -40 / -49 / -51 | -28 / -40 / -34 / -39 / -44 |
  | Kick attack, 46 ms | 2016 / 2540 / 3200 Hz | -46 / -47 / -50 | -57 / -58 / -58 | -46 / -51 / -53 |
  | Kick, 93 ms | 1270 / 1600 / 2016 / 2540 / 3200 Hz | -50 / -50 / -52 / -53 / -57 | -62 / -63 / -64 / -63 / -62 | -54 / -58 / -59 / -61 / -61 |
  | Kick 400 Hz, first 160 ms | 356-449 Hz total, dB (40-120 Hz: 23.8 / 24.1 / 23.9) | -2.0 | +5.4 | -1.0 |
  | Kick sweep | Hz at 20 ms | 75 | 78 | 83 |
  | Kick attack, bars 2-8 | 1600 / 2016 / 2540 / 3200 Hz | -51 / -55 / -61 / -63 | -51 / -57 / -59 / -60 | -49 / -53 / -59 / -62 |
  | Swell, bar 57 | 600 Hz-1.5 kHz / 1.5-4 kHz / 4-11 kHz | 0 | -2 / -4 / -2 | 0 / +1 / 0 |
  | Swell, bar 58 | 600 Hz-1.5 kHz / 1.5-4 kHz / 4-11 kHz | 0 | -2 / -4 / -4 | +1 / +1 / -1 |
  | Swell, bars 59-60 | 1.5-4 kHz / 4-11 kHz | 0 | -1 / +2, -1 / +1 | 0 / +2, -1 / +1 |
  | G4 line, bars 33-80 | dB against 35-45 Hz (32768 Hann) | -28.0 | -34.4 | -30.2 |
  | Chord B, first bar | D#4 / F#4 / B4 | 43 / 41 / 51 | 50 / 48 / 42 | 43 / 44 / 51 |
  | Chord B, second bar | D#4 / F#4 / B4 | 41 / 55 / 36 | 50 / 48 / 43 | 40 / 52 / 36 |
  | 1 kHz, bars 17-32 | third octave against p1 | 0 | +5 | +4 |

- **Regression checks** (p1, before, after):

  | Check | p1 | Before | After |
  | --- | --- | --- | --- |
  | RMS, bars 82-129 / 33-128 / 17-32 (dBFS) | -11.7 / -11.8 / -11.8 | -11.6 / -11.9 / -12.1 | -11.7 / -11.9 / -12.2 |
  | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bars 82-129 (%) | 43.8 / 32.1 / 4.0 / 3.9 | 42.9 / 31.1 / 5.3 / 4.6 | 44.0 / 30.4 / 5.4 / 4.4 |
  | Shares, bars 33-128 (%) | 44.7 / 33.3 / 4.3 / 4.2 | 44.6 / 32.2 / 5.7 / 4.7 | 45.7 / 31.5 / 5.7 / 4.6 |
  | Shares, bars 17-32 (%) | 46.1 / 36.3 / 7.9 / 5.6 | 47.6 / 34.7 / 7.4 / 5.5 | 48.9 / 33.9 / 7.8 / 5.3 |
  | 400 Hz third octave, bars 82-129 / 33-128 / 17-32 | 0 | +2 / -1 / +2 | -2 / -2 / -1 |
  | 356-449 Hz total against 35-45 Hz, bars 82-129 / 33-80 | -20.0 / -15.3 | -18.4 / -16.9 | -22.4 / -17.6 |
  | Other third octaves, bars 82-129, 33-128 and 17-32 | | | within 1 dB of before |
  | Width above 5 kHz, bars 82-129 / 33-81 (side/mid) | -5.7 / -7.4 | -5.5 / -8.1 | -5.6 / -8.3 |
  | Intro, bars 2-16, 2016 / 2540 / 3200 Hz against p1 | 0 | +1 / +2 / +2 | +1 / +2 / +3 |
  | Sub 2nd to 16th, bars 82-129 | | | within 1 dB of before |
  | Sub's duck per 16th, bars 82-129 | -8.2 -1.5 -0.1 0 | -6.8 -2.6 -0.7 0 | -6.7 -2.6 -0.7 0 |
  | Clap tail, bars 59-74, -6 / -12 / -20 dB | 70 / 90 / 130 ms | 60 / 80 / 120 ms | 60 / 80 / 120 ms |
  | Bursts, bars 110-120, 600 Hz-1.5 kHz lift | +0.5 | +1.0 | +1.1 |

  The low-band shares move by about 1 point, which is under 0.2 dB in level. In bars 82-129 the
  50-90 Hz band falls 0.15 dB and the 20-50 Hz band rises 0.05 dB. The 400 Hz band now reads 1
  to 2 dB under p1 instead of 1 to 2 dB over. What remains is the broad 400 Hz to 1 kHz content
  of p1's bass stem (28 against 25 dB at 400 Hz, 26 against 18 at 635 Hz, bars 33-81), which
  belongs to the sub's drive and waits for M15. The intro's 400 Hz is 4 dB under for the same
  reason.
- **The 1 kHz line in bars 17-32 is not closed.** It is the pad's D#4 3rd harmonic (933 Hz)
  with the riff's 6th and 7th. The pad's D#4 series reads -9, -10, -18 and -18 dB at the 2nd to
  5th against p1's -13, -25, -29 and -33. The channel EQ is a Q 0.707 bell: a cut there that
  takes 2 dB off the 1 kHz band also takes 1 to 1.6 dB off 317 to 635 Hz, and the sum of the
  band errors stays the same. It needs a narrower EQ (see §25.4.3).
- **Tried and reverted:**
  - Kick `click` 1 with `tone` 5000 or 8000 Hz. The attack read within 3 dB of p1 at 2.5 and
    3.2 kHz, but the click's top took the width above 5 kHz in bars 33-81 to -8.6 dB and put
    the 10 kHz band of bars 17-32 1 to 2 dB further over p1.
  - Kick `pitchDecay` 0.007 and 0.009 with `pitchEnv` 48. The first darkened the attack by 2 to
    6 dB, and the second put the sweep at 89 Hz at 20 ms.
  - The knock at 700 or 800 Hz with `pitchEnv` 48, against the 800 Hz hole in the attack. It
    filled 800 Hz but lost the 400 Hz shape, which put the band's energy back in the first 10 ms.
  - A pad EQ cut at 850 to 1200 Hz (-4 to -12 dB) in bars 17-32, with and without a faint noise
    bed at 1.1 to 2 kHz on the swell's channel. The cut moved the 1 kHz error to 317-635 Hz. The
    bed matched p1's noise floor at 1.2 to 1.6 kHz and the width at 1-5 kHz (-6.6 dB against
    -6.7, was -7.9), but did not touch the 1 kHz line, so it was left out of this pass.
  - Pad channel low-pass at 500 to 900 Hz in bars 18-32. It cut 1270 and 1600 Hz by 2 to 4 dB.
  - A pad B attack of 2.5 or 4 s for the rise of F#4 in each pair's second bar. It lowered
    only the first bar, by 5 to 10 dB, and did not move the voicing.
  - Swell `noiseLpHz` 1500 or 4000 Hz without a fade lane. 1500 left bars 57 and 58 1 to 2 dB
    under. 4000 put bars 59 and 60 6 to 11 dB over at 1.5 to 11 kHz.
- **Gaps that remain** are in §25.4.3.

### 23.6 Sub drive bias on M15 (28 November 2026)

The sub uses M15's `driveBias` (§29), on the engine `m15-54e80ffe.wasm` (SHA-256 `54e80ffe…`).
Before the change, the demo rendered on M15 byte for byte as on M14 (`b7afa255…`).

- **Change:** sub `driveBias` 0 (was the fixed 0.2), `drive` 0.4 (was 0.25), `harmonics` 0.3
  (was 0.15). The sub channel's drive of 0.15 is gone, and `SUB_VOL` is 0.59 (was 0.93), which
  keeps the sub's fundamental at the same level (82 dB on the exact sub render).
- **Sub harmonics,** 2nd to 16th in dB against the fundamental, bars 82-129, exact sub render
  against p1's bass stem:

  | | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | p1 | -18 | -16 | -26 | -22 | -35 | -28 | -32 | -32 | -35 | -35 | -39 | -38 | -41 | -41 | -43 |
  | Before | -18 | -14 | -20 | -22 | -24 | -28 | -29 | -31 | -32 | -35 | -37 | -38 | -40 | -41 | -44 |
  | After | -20 | -13 | -26 | -20 | -28 | -27 | -31 | -30 | -34 | -34 | -38 | -39 | -40 | -42 | -44 |

  The 4th now matches p1, and the 6th is 7 dB high (was 11). The mean error over the 2nd to
  16th falls from 2.0 to 1.6 dB.
- **DC offset:** the mix's DC falls from 0.0045 to 0 on the sub render, as the channel drive
  made it.
- **Regression checks** (exact full renders, before against after): RMS within 0.2 dB in bars
  17-32, 33-81 and 82-129, and every third octave within 0.9 dB. The power shares move more:
  20-50 Hz falls 2.6 to 2.7 points and 50-90 Hz rises 1.3 to 1.7, which is about 0.3 dB of
  level. Against p1 in bars 82-129, 20-50 Hz is now 41.4% (p1 43.9, was 44.1) and 50-90 Hz
  31.7% (p1 32.2, was 30.4). The change was kept, as it closes the 4th and the DC offset.
- **400 Hz against p1:** -2.1 / -1.8 / -0.3 dB in bars 82-129 / 33-81 / 17-32 (was -2.5 /
  -2.3 / -0.7).
- **Tried and reverted:** `harmonics` 0.2 and 0.1. The drive makes most of the 3rd, so they
  barely lowered it (-14 dB), and the 4th rose to -25 and -23 dB. `drive` 0.5 put the 2nd at
  -28 dB. `driveBias` 0.05 gave the same series 1 dB worse at the 4th and 6th.
- **Gaps that remain** are in §25.4.3.

### 23.7 Tuning pass on M17 (28 November 2026)

A tuning pass against the gaps in §25.4.3, using M17's channel `eqQ` (§32). Only
`demoHalflight.ts` changed. Every render used `m17-915024cc.wasm` (SHA-256 `915024cc…`). Scratch
files and renders are in `~/.cache/dub-techno-sep/work/tune-halflight-m17/`, with the figures in
`base/full.txt` and `fin/full.txt`.

- **Baseline:** the unchanged demo renders as recorded (`render.ts --demo=halflight --rate 44100`,
  SHA-256 `3491f678…`). The final render is `83481864…`.
- **p1's sub pulses on every 16th.** Folded per 64th of a beat (complex demodulation at 38.89 Hz,
  12 ms smoothing), p1's bass stem rises a 64th after the 2nd, 3rd and 4th 16th of each beat.
  It then falls 1.2, 3.1 and 5.1 dB over the 16th. There is no strike on the beat: under the kick
  it falls on to -11 dB. The pattern is the same in every section from bar 2. It gives
  sidebands at ±7.5 Hz, 17 dB under the fundamental, and these fill p1's 31 Hz third octave. Our
  sub was held, with sidebands 31 dB under.
- **The 1 kHz excess was larger than recorded.** The A#5 line (933 Hz) also put the 1 kHz third
  octave 5.0, 5.4 and 3.7 dB over p1 in bars 33-48, 49-64 and 65-81. In bars 33-81 the pad gives
  most of it (its D#4 3rd and A#4 2nd harmonics). The riff's D#3 6th and the A#4 tone's 2nd
  harmonic give the rest.
- **What changed:**
  - **Sub:** a channel volume LFO, a sine synced to 1/16 with depth 0.44 and phase 0. It peaks a
    64th after each 16th, as p1's does. `SUB_VOL` 0.76 (was 0.59) keeps the fundamental's
    level. A channel bell at 116.7 Hz (Q 5, -3 dB) takes the 3rd harmonic from -13 to -16 dB.
  - **Pad:** lanes set its bell to 933 Hz, Q 5, -9 dB in bars 17 to 81 (0 dB until bar 16). From
    bar 82 the bell is 1800 Hz, Q 0.707, +4 dB (was +7 from bar 33). In bars 33 to 81 a new lane
    sets the pad's filter resonance to 0.7 (was 0.1), and its cutoff in bars 33 to 45 is 2200 Hz
    (was 1400). The resonance lifts 2 to 3 kHz in place of the bell.
  - **Riff:** a channel bell at 933 Hz, Q 5. A lane sets it to -6 dB in bars 17 to 32 and 0 dB
    elsewhere.
  - **Pad low:** a bell at 116.5 Hz, Q 8. A lane sets it to -4 dB from bar 33, because p1's A#2 is
    3 to 5 dB under ours there. Channel width 0.15 above 100 Hz keeps the A#2's side level.
  - **G4 tone:** it no longer stops at bar 81. An N30 slide takes it 2 dB lower and holds it to
    the end. p1's mix G4 line stays at 34.6 dB in bars 82-129 (16384-sample Hann, ±40 cents).
  - **Bed:** a new 17th channel plays the swell instrument from bar 81, at -2 dB with a 1 kHz
    high-pass. p1's mix has a broad floor at 1 to 4 kHz between the lines.
  - The song now has 21 song lanes.
- **Results** (p1, before, after). Third octaves are `cmp2.py --fine`, against the 40 Hz band.
  Sub figures are on the exact sub render and p1's bass stem, bars 82-129, in 32768-sample Hann
  windows. Floors are the median bin in a 16384-sample Hann window.

  | Gap | Measure | p1 | Before | After |
  | --- | --- | --- | --- | --- |
  | 1 kHz, bars 17-32 | third octave | 0 | +4.9 | +0.2 |
  | 1 kHz, bars 33-48 / 49-64 / 65-81 | third octave | 0 | +5.0 / +5.4 / +3.7 | +2.1 / +2.4 / +0.5 |
  | Sub pulse | ±7.5 Hz sidebands against the fundamental (65536 Hann) | -17 / -17 | -31 / -30 | -18 / -18 |
  | Sub pulse | level per 64th over the 4th 16th, from its peak | 0 -1.2 -3.1 -5.2 | 0 +0.1 +0.2 -0.3 | 0 -1.3 -4.4 -3.0 |
  | 31 Hz, bars 82-129 / 33-128 / 17-32 | third octave | 0 | -6.1 / -6.2 / -6.2 | -2.4 / -2.5 / -2.5 |
  | Sub 3rd, 6th | dB against the fundamental | -16, -35 | -13, -28 | -16, -28 |
  | 117 Hz line, bars 82-129 | mid / side, dB | 71.9 / 54.5 | 74.8 / 54.9 | 71.8 / 54.2 |
  | Shares 20-50 / 90-150 Hz, bars 82-129 | % | 43.8 / 4.0 | 41.3 / 6.0 | 42.4 / 4.3 |
  | 400 Hz, bars 82-129 / 33-81 / 17-32 | third octave | 0 | -2.1 / -1.8 / -0.3 | -1.0 / -1.9 / -0.3 |
  | G4 line, bars 82-129 | dB | 34.6 | 30.4 | 34.8 |
  | Floor, bars 82-129 | median bin at 1.1-2 / 2-4 kHz | 14.7 / 11.6 | 5.7 / 6.6 | 14.2 / 10.2 |
  | Floor, bars 129-136 | median bin at 1.1-2 / 2-4 kHz | 13.6 / 9.6 | 5.0 / 4.4 | 14.0 / 8.5 |
  | 800 Hz, bars 82-129 | third octave | 0 | -3.4 | -1.4 |

- **Regression checks** (p1, before, after):

  | Check | p1 | Before | After |
  | --- | --- | --- | --- |
  | RMS, bars 82-129 / 33-128 / 17-32 (dBFS) | -11.7 / -11.8 / -11.8 | -11.9 / -12.1 / -12.4 | -11.9 / -12.2 / -12.5 |
  | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bars 82-129 (%) | 43.8 / 32.1 / 4.0 / 3.9 | 41.3 / 31.7 / 6.0 / 4.3 | 42.4 / 32.0 / 4.3 / 4.3 |
  | Shares, bars 33-128 (%) | 44.7 / 33.3 / 4.3 / 4.2 | 43.1 / 32.9 / 6.4 / 4.5 | 44.4 / 33.4 / 4.6 / 4.5 |
  | Shares, bars 17-32 (%) | 46.1 / 36.3 / 7.9 / 5.6 | 46.3 / 35.6 / 8.7 / 5.2 | 47.4 / 35.9 / 7.6 / 5.2 |
  | Side/mid <150 / 150-1k / 1-5k / >5k Hz, bars 82-129 | -23.8 / -7.4 / -3.8 / -5.7 | -33.1 / -6.6 / -4.1 / -5.6 | -33.7 / -6.6 / -3.6 / -5.2 |
  | Side/mid, bars 33-128 | -23.4 / -8.0 / -4.4 / -6.1 | -31.1 / -6.9 / -4.3 / -6.3 | -32.0 / -7.0 / -3.9 / -6.0 |
  | Side/mid, bars 17-32 | -21.1 / -9.8 / -7.0 / -8.2 | -27.6 / -8.3 / -7.9 / -12.1 | -25.6 / -8.3 / -8.1 / -12.1 |
  | 50 Hz third octave, all sections | 0 | +1.6 | +2.2 |
  | 126 Hz third octave, bars 82-129 / 33-128 | 0 | +1.9 / +1.8 | -0.4 / -0.5 |
  | 1600 Hz third octave, bars 82-129 / 33-128 | 0 | +1.5 / +1.8 | +1.1 / +0.9 |
  | 1270 Hz third octave, bars 65-81 | 0 | -0.3 | -2.0 |
  | Other third octaves, bars 82-129, 33-128 and 17-32 | | | within 1 dB of before |
  | `arrdiff.py` per 4 bars, mean of the absolute error: 30-90 / 90-250 / 250-600 / 600-1.5k / 1.5-4k / 4-11k Hz | 0 | 0.06 / 1.21 / 1.15 / 1.45 / 1.21 / 1.09 | 0.06 / 0.61 / 1.30 / 1.15 / 0.88 / 1.30 |
  | Sub's duck per 16th, bars 82-129 (`sub16.py`) | -8.2 -1.5 -0.1 0 | -6.7 -2.6 -0.7 0 | -6.8 -2.8 -0.7 0 |
  | Width above 5 kHz, bars 82-129 / 33-81 (side/mid) | -5.7 / -7.4 | -5.6 / -8.3 | -5.2 / -8.2 |
  | Bursts, bars 110-120, 250-600 / 600-1500 Hz lift | +1.9 / +0.5 | +1.8 / +1.1 | +1.0 / +1.1 |
  | G4 line, bars 33-80 (dB) | 37.8 | 36.0 | 36.0 |
  | Kick attack and clap tail | | | the same as before |

  The 50 Hz band rises 0.6 dB because the sub's upper sideband (46 Hz) falls in it. The 20-50 Hz
  share of bars 17-32 rises 1.1 points, which is about 0.1 dB of level. In bars 65-81 the 1270 Hz
  band moves 1.7 dB away from p1, because the pad's 1.8 kHz bell no longer lifts it. Over bars
  33-128 that band is -1.1 dB (was -1.0). The bursts' 250-600 Hz lift falls 0.8 dB because the G4
  tone now sounds under them.
- **Harmony:** no chords or struck notes changed. `repet.py` on the other stems (bars 81-128,
  stab layer) reads the same notes, with F#3 on steps 11 and 14 of the even bars as in p1. The G4
  tone is held, so it falls in the bed of that reading.
- **Tried and reverted:**
  - Striking the sub on the 2nd, 3rd and 4th 16th (with a gate and release, or a decay to a
    sustain level). Each strike resets the voice's phase, so the sub became a waveform that repeats
    every 16th. Its spectrum had lines at 37.3 and 44.8 Hz and none at 38.9 Hz.
  - A sub bell at 233 Hz (Q 8, -7 dB). The 6th fell to -35 dB (p1 -35), and the 5th and 7th
    moved 1 dB towards p1. The one bell does more on the 3rd. In the mix the pad's A#3 sits
    10 dB over the sub's 6th, so the 233 Hz line moved only 0.4 dB.
  - The riff's cut to bar 81. It took 1 dB more off the 1 kHz band in bars 33-81, but put 800 Hz
    0.5 to 0.9 dB further under p1.
  - The pad's A#5 cut to the end, with the high chord's bell at +10 or +12 dB. In bars 82-129 the
    1 kHz band fell to -1.8 dB and 1600 Hz to -4.1 dB.
  - A narrower 1.8 kHz bell on the pad (Q 1.5 or 2, 1.8 to 2.5 kHz) in bars 33-81. It took only
    1.4 dB off the 1 kHz band. A narrower bell on the high chord (2 kHz at Q 1.5 or 2.5, or
    1.6 kHz at Q 1.5) moved the bands by under 1 dB, and 1270 Hz in bars 65-81 1 dB further away.
  - Pad `driftCents` 10, pad `detune` 35, and reverb modulation 1.5 ms at 0.6 Hz, against the
    floor. Each raised the median bin by 1 dB at most.
  - The bed from bar 17 (at -11 dB to bar 32 and -4 dB to bar 81). It matched the floor, but put
    2 to 3.2 kHz in bars 17-32 1.4 dB further over p1, 1 to 1.6 kHz in bars 33-64 1 to 2 dB further
    over, and the side/mid at 1-5 kHz in bars 33-81 1 dB wider.
  - Pad low width 0.5 or 1. The side at 117 and 233 Hz overshot p1 by 4 to 10 dB.
  - The G4 tone 9 dB lower from bar 125. p1's mix G4 does not fall there (34.3 dB in bars 125-128).
- **Also found:** p1's bass stem carries a bright attack on each 16th. Its 350 Hz to 2 kHz content
  falls about 13 dB over each 16th. It sits about 15 dB under the mix in those bands. Our sub has
  no attack.
- **Gaps that remain** are in §25.4.3.

### 23.8 Tuning pass on M19 (29 November 2026)

A tuning pass with M18's `sawDown` LFO and `eq` inserts (§33), for the two acceptances in §33.1 and
two more gaps in §25.4.3. Only `demoHalflight.ts` changed. Every render used `m19-2d919050.wasm`
(SHA-256 `2d919050…`). Scratch files and renders are in
`~/.cache/dub-techno-sep/work/m19-passes/halflight/` (`fin/full.txt`, `base/cmp.txt`, `fin/cmp.txt`).

- **Baseline:** the unchanged demo renders byte for byte as in §23.7 (SHA-256 `83481864…`). The
  final render is `6ed8976e…`.
- **The kick's 50 Hz excess is pitch-related.** p1's kick (drums stem) has 3 to 5 dB less than ours
  at 50 to 56 Hz and 1 dB more at 59 to 62 Hz. Its tail (80 to 200 ms) is near 59.3 Hz, and ours
  is near 58.2 Hz.
- **Bars 75 to 81 are separate from 65 to 74.** The 1270 Hz band of bars 65-81 read -2.0 dB, but
  that was -3.7 in bars 65-74 and +5.8 in bars 75-81, where p1 thins out.
- **What changed:**
  - **Sub:** the channel LFO is `sawDown`, 1/16, depth 0.6 and phase 0.88 (was a sine, 0.44 and 0).
    The phase puts the jump 0.12 of a 16th after each 16th. `SUB_VOL` 0.86 (was 0.76) keeps the
    fundamental's level. An `eq` insert at 233.3 Hz (Q 12, -7.3 dB) cuts the 6th.
  - **Kick:** `eq` inserts at 52 Hz (Q 6, -6 dB) and 61 Hz (Q 5, +2.3 dB).
  - **Pad, high chord and riff:** `eq` inserts at 1170 Hz (Q 3, -5 dB), 1245 Hz (Q 6, -6 dB) and
    933 Hz (Q 10, -6 dB). Song lanes apply them in bars 33 to 64 and 75 to 81 only.
  - **A#4 tone:** an insert at 1400 Hz (Q 6, +6 dB) in bars 65 to 74, and one at 932 Hz (Q 8,
    -3 dB) in bars 49 to 64. p1's F6 and A#5 gave the two levels.
  - The song now has 26 song lanes.
- **Results** (p1, before, after). The sub rows are exact sub renders against p1's bass stem, bars
  82-129. Per 64th levels use complex demodulation at 38.89 Hz with three 12 ms box passes.
  Sidebands use a 65536-sample Hann window, the series a 32768 one. Third octaves are
  `cmp2.py --fine`, against the 40 Hz band.

  | Gap | Measure | p1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Sub pulse (acceptance) | 4th 16th, from its first 64th | 0 -1.2 -3.1 -5.2 | 0 -1.3 -4.4 -3.0 | 0 -1.2 -2.9 -5.7 |
  | Sub pulse (acceptance) | 3rd 16th | 0 -1.1 -3.0 -5.0 | 0 -1.2 -4.2 -2.0 | 0 -1.1 -2.7 -4.8 |
  | Sub pulse | 2nd 16th | 0 -0.1 -1.7 -3.4 | 0 -0.6 -3.1 -0.6 | 0 -0.5 -1.6 -3.4 |
  | Sub pulse | 1st 16th (under the kick) | 0 -1.4 -1.7 -3.2 | 0 -1.1 -3.4 -0.3 | 0 -1.0 -2.0 -3.2 |
  | Sub pulse (acceptance) | ±14.9 Hz sidebands, dB | -23.8 / -21.4 | -35.8 / -36.0 | -23.3 / -22.9 |
  | Sub pulse | ±7.5 Hz sidebands, dB | -17.2 / -17.3 | -18.3 / -18.2 | -18.4 / -18.0 |
  | Sub pulse (acceptance) | 38.89 Hz line (peak at 39.03 Hz bin), dB | 91.5 | 91.3 | 91.4 |
  | Sub 6th (acceptance) | dB against the fundamental | -35.4 | -28.0 | -34.8 |
  | Sub 3rd (acceptance) | dB against the fundamental | -16.3 | -15.8 | -15.9 |
  | Rest of the series (acceptance) | largest move, 2nd to 16th | | | 0.5 dB (7th), 0.4 (5th) |
  | 50 Hz third octave | all sections from bar 17 | 0 | +2.1 to +2.2 | -0.2 to -0.3 |
  | 50 Hz third octave | bars 2-16 | 0 | +3.8 | +0.6 |
  | 1008 / 1270 / 1600 Hz | bars 33-48 | 0 | +2.1 / +2.0 / +1.6 | +0.1 / -0.7 / +0.2 |
  | 1008 / 1270 / 1600 Hz | bars 49-64 | 0 | +2.4 / +2.7 / +0.9 | +0.6 / +0.8 / -0.1 |
  | 1270 Hz | bars 65-81 | 0 | -2.0 | -1.0 |
  | 1270 Hz | bars 65-74 / 75-81 | 0 | -3.7 / +5.8 | -1.4 / +3.2 |
  | 0.9-1.8 kHz, bars 33-64 | mean error per 4 bars (`abs4.py`) | 0 | 2.32 dB | 0.97 dB |

  Each of the two §33.1 acceptances passes. The wording gives one set of levels per 16th. The 3rd
  and 4th 16ths of p1 have them. Its 1st and 2nd do not, because the kick ducks them, and ours
  match p1's own shape there within 0.4 dB. Against the beat's loudest 64th, our 1st 16th is
  1.6 to 2.2 dB over p1 and our 2nd 0.6 to 1.1 dB under. That is the duck, and it is as before.
- **Regression checks:**

  | Check | p1 | Before | After |
  | --- | --- | --- | --- |
  | RMS, bars 82-129 / 33-128 / 17-32 (dBFS) | -11.7 / -11.8 / -11.8 | -11.9 / -12.2 / -12.5 | -11.8 / -12.1 / -12.3 |
  | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bars 82-129 (%) | 43.8 / 32.1 / 4.0 / 3.9 | 42.4 / 32.0 / 4.3 / 4.3 | 42.7 / 32.1 / 4.3 / 4.1 |
  | Shares, bars 33-128 (%) | 44.7 / 33.3 / 4.3 / 4.2 | 44.4 / 33.4 / 4.6 / 4.5 | 44.8 / 33.6 / 4.6 / 4.4 |
  | Shares, bars 17-32 (%) | 46.1 / 36.3 / 7.9 / 5.6 | 47.4 / 35.9 / 7.6 / 5.2 | 47.6 / 35.9 / 7.6 / 5.0 |
  | Side/mid <150 / 150-1k / 1-5k / >5k Hz, bars 82-129 | -23.8 / -7.4 / -3.8 / -5.7 | -33.7 / -6.6 / -3.6 / -5.2 | -33.8 / -6.6 / -3.6 / -5.2 |
  | 31 Hz third octave, bars 82-129 | 0 | -2.4 | -2.2 |
  | 63 Hz third octave, bars 17-128 | 0 | -0.5 | -0.2 |
  | 100 Hz third octave, bars 82-129 | 0 | +2.2 | +2.2 |
  | Kick tail, 40-120 Hz: -12 / -20 / -30 dB | 170 / 200 / 230 ms | 150 / 160 / 180 | 150 / 180 / 210 |
  | Kick attack, 46 ms and 93 ms, 126 Hz-3.2 kHz | | within 1 dB of before in every third octave |
  | Sub's duck per 16th (`sub16.py`) | -8.2 -1.5 -0.1 0 | -6.8 -2.8 -0.7 0 | -6.9 -2.7 -0.7 0 |
  | 233 / 117 Hz lines, mid, bars 82-129 (dB) | | 68.7 / 71.8 | 68.4 / 71.9 |
  | G4 line, bars 82-129 / 33-80 (dB) | 34.6 / 37.8 | 34.8 / 36.0 | 34.8 / 36.1 |
  | Floors, clap tail, bursts, width above 5 kHz | | the same as before |
  | Third octaves 31-8063 Hz per 4 bars, bars 17-136, mean error (dB) | 0 | 1.36 | 1.26 |

  No third octave of a section moves 1 dB or more away from p1. Two 4-bar blocks do: bars 33-36 at
  1270 Hz (+0.3 to -1.7) and bars 53-56 at 1600 Hz (-0.8 to -2.0). One bell level for bars 33 to 64
  is the cause. 800 Hz falls a further 0.5 and 0.3 dB under p1 in bars 33-48 and 49-64 (to -0.9
  and -2.4). `lagcorr.py` finds the same best lag (0) and the same scores within 0.01.
- **Tried and reverted:**
  - `sawDown` depth 0.57 to 0.64 and phase 0 to 0.9. Phase 0 put the fourth 64th at -3.6 to -5.0
    dB. Depth 0.64 put it at -6.1 to -6.5.
  - A kick `tune` of 0.2 or 0.3 (both on a cut of bars 1-32) for the 50 Hz gap. 0.3 gave +0.4 dB, but the 159 Hz band of bars
    2-16 fell 1.8 dB and 504 Hz rose 1.4. With `pitchEnv` 47.7 the moves stayed under 1 dB except
    159 Hz (-1.3). The inserts give the same 50 Hz with no change above 80 Hz.
  - A kick bell at 58 Hz in place of 50 Hz. The 50 Hz band fell 0.2 dB only.
  - A pad bell at 1300 Hz, Q 2, in bars 33-64. It put 1600 Hz 0.7 to 0.8 dB under p1.
  - The high chord's D#6 cut at -8 dB. It gained 0.2 dB at 1270 Hz over -6.
- **Tests:** `npx tsc -p web --noEmit` is clean. `instruments.test.ts` pins each demo's blob hash,
  so it needs Halflight's new one. The M18 encoder (commit `306aa14`) gives the same hash as M19.
- **Gaps that remain** are in §25.4.3.

### 23.9 The thin bars before the drop, 75 to 80 (29 November 2026)

On M19 (`m19-2d919050.wasm`). The baseline is §23.8's final render (SHA-256 `6ed8976e…`). The final
render has SHA-256 `fccf28e8…`, -17.2 dBFS RMS and a -5.3 dBFS peak. Scratch files are in
`~/.cache/dub-techno-sep/work/hl-75/` (`bb.py`, `parts.py`, `cut.sh`).

- **What p1 does:** it thins in three steps, in bars 75-76, 77-78 and 79-80, and is back in bar 81.
  Its other stem at 2 kHz reads -23 dB in bars 73-74, then -26, -30 and -39, and -28 in bar 81. Our
  pad, high chord and tone held their level and brightness. §23.8 read bars 75-81 as one block, and
  its cuts ran a bar too long.
- **What changed:** the pad and the high chord fall 3 to 4 dB in bars 75-80. `eq` high shelves on the
  pad, high chord, riff and A#4 tone fall per step on lanes (0 dB elsewhere), and the tone's A#5 cut
  is 8, 10 and 14 dB. The §23.8 cuts now end at bar 80. 30 song lanes, no note changed.

Ours minus p1 in dB, per band (geometric centre in Hz), each against its own 30-90 Hz in bars 82-129:

| Bars | | 630 | 1003 | 1261 | 1598 | 2007 | 2819 | 4213 | 6708 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 75-76 | before | +2.6 | +3.3 | +2.0 | +0.2 | +1.5 | +0.6 | +2.8 | -1.5 |
| | after | +0.6 | +0.8 | +0.7 | -2.1 | -1.0 | -1.6 | +1.4 | -2.3 |
| 77-78 | before | +2.5 | +4.8 | +2.7 | +2.6 | +5.7 | +4.7 | +7.4 | +4.7 |
| | after | +0.4 | +2.1 | +0.6 | -1.1 | +0.5 | -1.0 | +2.5 | +0.4 |
| 79-80 | before | +3.4 | +6.0 | +4.4 | +5.0 | +7.8 | +7.4 | +7.0 | +0.7 |
| | after | +1.0 | +2.4 | +1.6 | +0.8 | +1.1 | +0.8 | +1.9 | -3.1 |
| 81 | before | +1.6 | -0.4 | -3.2 | -1.3 | -0.7 | -0.4 | +0.8 | -1.8 |
| | after | +1.7 | +0.1 | -1.2 | -0.5 | -0.5 | -0.5 | +0.8 | -1.8 |

- **Regressions:** bars 1-74 and 82-136 differ from the baseline by -70 dBFS RMS or less. RMS in bars
  75-80 falls 0.1 dB. Shares there move towards p1 (300-600 Hz 5.8 to 4.8%, p1 4.1. 600-1200 Hz 1.5 to
  1.0%, p1 0.8).
- **Moved away, recorded:** 6.7 kHz in bars 75-76 (-1.5 to -2.3) and 79-80 (+0.7 to -3.1), 1.6 kHz in
  75-76 (+0.2 to -2.1), 2.8 kHz in 75-76 (+0.6 to -1.6), and side/mid above 5 kHz in bars 75-80 (-4.3
  to -5.2, p1 -1.9).
- **Tried and not kept:** a 2 dB lift on the pad in 75-76 (4.2 kHz +2.2), and deeper A#5 cuts on the
  riff and high chord (0.2 to 0.4 dB at 1 kHz).
- **Remaining:** the 4 kHz third octave in bars 75-80 is +4.5 dB (was +8.2), and 317 Hz +1.9 (was +3.9).

### 23.10 The low-end width and D#4 in bars 35 to 44 (29 November 2026)

On M19 (`m19-2d919050.wasm`). The baseline is §23.9's final render (SHA-256 `fccf28e8…`). The final
render has SHA-256 `f387c3df…`, -17.2 dBFS RMS and a -5.4 dBFS peak. Scratch files are in
`~/.cache/dub-techno-sep/work/hl-low/` (`low.py`, `n317.py`, `ds4.py`, `d4.py`, `sec.sh`).

- **Low-end width:** p1's side below 200 Hz is a phase-shifted copy of its mid (coherence 0.95 to 0.97 at
  40 and 63 Hz, the side about 100 degrees ahead at 63 Hz). It rises from -28 dB at 40 Hz to -13 dB at
  200 Hz, and the two sides stay within 1 dB. The kick and the sub take channel width 0.2 above
  100 Hz (a pan, as Undertow has, would not give the phase). Ours were mono.
- **D#4:** the 317 Hz gap is one note. p1's D#4 is loud in chord A's bars 35-38 and 41-44, 6 to 7 dB
  over ours, and quiet from bar 45. It is narrow (-9 dB side/mid) and leans left. Channel 18 plays it
  with the low pad's voice, panned -0.35. A bell on the pad matched its level, but widened 150 Hz to
  1 kHz by 1.7 dB in bars 33-44, as the pad is wide.
- **Pad spread 0.6 (was 1):** 150 Hz to 1 kHz and 1-5 kHz were wider than p1 in most sections.

| Measure | p1 | Before | After |
| --- | --- | --- | --- |
| Side/mid below 150 Hz, bars 2-16 / 33-44 / 65-74 / 82-129 | -22.0 / -22.3 / -24.0 / -23.8 | -48.9 / -28.4 / -33.6 / -33.9 | -23.4 / -23.0 / -24.0 / -24.0 |
| Per third, 40 / 50 / 63 / 79 / 100 / 126 / 159 / 200 Hz, 82-129 | -28.3 / -20.3 / -23.7 / -21.6 / -17.0 / -16.1 / -14.2 / -13.0 | -52.2 / -46.8 / -55.1 / -49.9 / -39.9 / -19.1 / -27.5 / -25.9 | -30.7 / -25.0 / -23.3 / -20.3 / -18.0 / -15.0 / -17.2 / -15.3 |
| D#4, bars 35-38 / 41-44, against 30-90 Hz | -8.8 / -9.5 | -18 / -15 (bars 37-40 / 41-44) | -8.7 / -9.3 |
| 317 Hz third octave, bars 33-44 | 0 | -6.1 | -0.7 |
| 300-600 Hz share, bars 33-44 | 10.9% | 4.4% | 9.2% |
| Mean third-octave error, 40 Hz-5 kHz, bars 33-44 | | 1.19 | 0.91 |
| Side/mid 1-5 kHz, bars 33-44 / 45-56 / 65-74 | -7.4 / -7.4 / -7.1 | -5.6 / -4.8 / -4.9 | -6.3 / -5.4 / -5.4 |

- **Regressions:** the mean third-octave error moves by 0.03 at most in the other sections, and RMS by
  0.1 dB. In bars 33-44 RMS rises 0.2 dB.
- **Moved away, recorded:** 1-5 kHz side/mid in bars 17-32 (-8.2 to -8.6, p1 -6.5), and 150 Hz-1 kHz in
  33-44 (-8.8 to -10.3, p1 -9.1).
- **Remaining:** F4 is 4 to 8 dB under p1 in those bars, 400 Hz 2.6 dB under, and the side at 159 and
  200 Hz is 2 to 3 dB under.
