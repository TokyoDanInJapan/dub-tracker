# Demo: Pale Harbour

## 28. Pale Harbour, modelled on mf (27 November 2026)

Pale Harbour is a demo modelled on the measurements of mf, a recording by the user. The
recording is not in git. It was first built as a track (`tracks/mf.ts`) on M13, and became the
demo `web/src/model/demoPaleHarbour.ts` (key `pale-harbour`) after M14 was merged. No audio from
mf is used.

### 28.1 What mf measures

Read from mf's Demucs stems (`~/.cache/dub-techno-sep/stems/mf`). Bar 1 starts 0.15 s into mf.

- **Tempo and key:** 125.00 BPM, straight timing, and one chord all song (E minor: E G B D F#).
  The whole track is about 12 cents flat.
- **Low stab:** a chord stab on steps 3 and 11 of every bar, B1, E2 and B2 loudest, dark, held
  two 16ths and cut. It fades in over bars 1 to 9 and out over bars 217 to 222.
- **Upper stab:** E minor 9 at a level that changes bar by bar. A dark low voicing plays on
  steps 3 and 11, and a brighter high voicing on steps 7 and 15 and extra hits. Both go into a
  dotted-8th echo, about 10 dB down per repeat and wide.
- **Kick:** G1 (48.7 Hz) after a sweep from above 100 Hz, booming (-3 dB at 280 ms and -6 dB at
  440 ms), with a click. It drops out nine times, measured per beat.
- **Bass:** a near-sine sub line in a 4-bar phrase from bar 27, with a sub-octave and a fifth
  above, each about 13 dB down.
- **Drums:** a snare on beats 2 and 4 in three sections, falling 20 dB in about 70 ms. Offbeat
  open hats (3 to 8 kHz, about 60 ms) in four sections, and short ticks.
- **Hiss:** wide noise, 1 to 8 kHz, all song, pumping about 4 dB with the kick.

### 28.2 What the demo does

- 225 bars and a 3-bar tail (7:18), as one 64-row pattern per 4 bars. Identical blocks share a
  pattern, and the order has 57 entries.
- 12 channels. The B1 under the low stab, the bass's sub-octave and its fifth, and the stab's
  high voicing each have their own channel.
- The kick beats, snare, hat and stab levels per 16th (in 3 dB steps), and the bass line's on/off
  and endings are written per bar in one table (`EVENTS`), read from the stems.
- 5 song lanes: the low stab's fade-in and fade-out (two channels), the hiss's level, and the
  cutoffs of both upper stabs (dark in the intro, brightest in bars 25 to 44 and 173 to 212).
- Two macros: **Echo** (stab delay send and feedback) and **Open** (both stab cutoffs).
- M14's width, knock and extra lanes are not used yet.

### 28.3 Comparison

`cmp2.py` on the full mixes, rendered at 44.1 kHz on M13:

| Bars | Power shares below 300 Hz (mf / demo, %) | Third octaves within 5 dB | Side/mid 1-5 kHz (mf / demo, dB) |
| --- | --- | --- | --- |
| 11-24 | 56.2 / 52.6, 28.9 / 31.1, 9.2 / 11.8, 5.1 / 3.9 | 26 of 26 | -2.1 / -3.4 |
| 25-56 | 48.7 / 48.3, 32.5 / 33.6, 11.9 / 11.4, 5.1 / 4.0 | 26 of 26 | -3.1 / -3.9 |
| 65-120 | 49.8 / 47.6, 31.5 / 33.0, 11.4 / 11.1, 4.4 / 4.3 | 25 of 26 | -3.0 / -6.3 |
| 139-186 | 48.3 / 47.8, 32.2 / 33.4, 12.0 / 11.2, 5.0 / 4.2 | 25 of 26 | -2.6 / -5.6 |

The power-share bands are 20-50, 50-90, 90-150 and 150-300 Hz. The only band more than 5 dB
out is 635 Hz, 6 dB short in bars 65 to 186. The chord and the stab voicings were checked with
`repet.py` on both other stems, and the arrangement with `arrdiff.py`.

### 28.4 Gaps

The gaps that remain are in §25.4.5.

### 28.5 Tuning pass on M14 (27 November 2026)

A tuning pass against the gaps in §25.4.5, using the M14 features (§27). Only
`demoPaleHarbour.ts` changed. Every render used the M14 wasm snapshot
(`~/.cache/dub-techno-sep/wasm/m14-2518889b.wasm`, SHA-256 `2518889b…`). Scratch files and
renders are in `~/.cache/dub-techno-sep/work/tune-paleharbour-m14/`. The final figures are in
`fin_cmp.txt` (`cmp2.py`, four sections) and `fin_sm.txt` (side/mid per 8 bars), and the exact
stems of the final render are in `fin/`.

- **Baseline:** the unchanged demo renders byte for byte the same on M13 and M14 (`cmp` on the
  22.05 kHz `.f32` from `demo-stem.ts`). The M13 wasm cannot load a version 13 blob, so the M13
  render used the tree of `9b18dc8`, where the same music is `tracks/mf.ts`. Its figures match
  §28.3.
- **What changed:**
  - **High voicing:** saw waves (`oscMix` 0, was 1, a square). mf's high hits carry their 2nd
    harmonics (D5 to G5, 10 to 16 dB under the notes), which a square wave lacks. That was the
    hole at 635 Hz. Its EQ lift moved from 900 Hz +6 dB to 700 Hz +8 dB, and a song lane moves
    it to 1.4 kHz in bars 25-44, where mf's high voicing is brightest.
  - **Low voicing:** gate 10 ticks (was 9), `detune` 5 (was 14) and delay send 0.8 (was 0.6).
    The detune of 14 made a null 120 ms after every hit. mf's low voicing at 150-260 Hz falls
    3, 6 and 12 dB at 120, 180 and 240 ms, and its first echo is 4 dB under the hit. Ours now
    falls 3 and 12 dB at 120 and 220 ms, and its first echo is 6 dB under (before: 60, 100 and
    120 ms, and 8 dB).
  - **Width above 1 kHz:** channel `width` 1 on both stab channels and 0.5 on the snare
    (`widthHz` 1000). A song lane sets the high voicing's width to 0.3 in bars 25-44 and 0.6 in
    bars 173-212, where its open filter makes it wide already.
  - **Width below 150 Hz:** mf's low end is wide only after each hit. Its side/mid at 99-125 Hz
    is -20 to -26 dB on the stab hits (steps 3 and 11) and -4 to -10 dB a 16th later. So the
    width comes from the reverb, not from channel width. The low stab and its B1 channel now
    send 0.3 to the reverb, the reverb's high-pass is 60 Hz (was 200) and its low width is 2
    (was 0.3). mf's low end is narrow (-28 to -30 dB) to bar 48, in bars 161-168 and in the
    fade. There, song lanes set the low stab's reverb send to 0 and the reverb's low width back
    to 0.3.
  - The song now has 10 song lanes (was 5).
- **The 200 Hz gap was not the kick.** On the drums stems, in the first 80 ms after the beat,
  our kick is 10 to 14 dB over mf at 200 Hz (against 62 Hz). The shortfall was in the stabs: per
  step, the mix at 198 Hz was 4 to 5 dB short on the low stab hits and 9 to 12 dB short on
  steps 7, 8 and 16, where mf's low voicing still sounds. The longer low voicing closes about
  1 dB of it.
- **Results** (mf, before, after). Third octaves are `cmp2.py` figures (Hann, 16384 samples,
  mid only) against the 50 Hz band, ours minus mf. Side/mid is the side power over the mid
  power in each band.

  | Gap | Measure | mf | Before | After |
  | --- | --- | --- | --- | --- |
  | Width, bars 65-120 | side/mid <150 Hz / 150 Hz-1 kHz / 1-5 kHz / >5 kHz | -23.2 / -6.0 / -3.0 / -7.9 | -32.3 / -8.3 / -6.3 / -11.1 | -23.7 / -5.8 / -3.0 / -8.5 |
  | Width, bars 139-186 | the same | -22.8 / -5.9 / -2.6 / -10.0 | -32.2 / -8.5 / -5.6 / -11.2 | -24.4 / -6.2 / -2.9 / -9.4 |
  | Width, bars 25-56 | the same | -27.5 / -8.5 / -3.1 / -9.0 | -32.2 / -8.6 / -3.9 / -10.6 | -28.3 / -8.0 / -2.3 / -9.7 |
  | Width, bars 11-24 | the same | -29.7 / -13.0 / -2.1 / -4.4 | -32.2 / -14.8 / -3.4 / -4.0 | -31.7 / -11.8 / -3.1 / -4.0 |
  | Width per 8 bars, bars 9-216 | side/mid <150 Hz, ours minus mf | 0 | -11.6 to +0.1 | -3.1 to +1.9 |
  | 635 Hz | third octave, bars 25-56 / 65-120 / 139-186 | 0 | -5 / -6 / -6 | -1 / -1 / -1 |
  | 317, 400, 504 Hz, bars 25-56 | third octaves | 0 | +3 / +4 / +3 | +1 / +1 / 0 |
  | 317, 400, 504 Hz, bars 65-120 | third octaves | 0 | +3 / +3 / +2 | +1 / +1 / 0 |
  | 317, 400, 504 Hz, bars 139-186 | third octaves | 0 | +2 / +3 / +2 | 0 / +1 / -1 |
  | 300-600 Hz | power share %, bars 25-56 / 65-120 / 139-186 | 0.9 / 1.3 / 1.3 | 1.7 / 2.2 / 2.0 | 1.0 / 1.5 / 1.3 |
  | 200 Hz | third octave, bars 11-24 / 25-56 / 65-120 / 139-186 | 0 | -3 / -3 / -2 / -3 | -2 / -2 / -1 / -2 |
  | Loudness | RMS dBFS, bars 65-120 | -10.6 | -15.0 | -15.0 |

- **Regression checks** (mf, before, after):

  | Bars | Power shares below 300 Hz (%) | RMS dBFS | Crest dB |
  | --- | --- | --- | --- |
  | 11-24 | 56.2 28.9 9.2 5.1 / 52.6 31.1 11.8 3.9 / 52.4 31.1 11.6 4.2 | -10.3 / -15.3 / -15.3 | 11.0 / 9.8 / 10.0 |
  | 25-56 | 48.7 32.5 11.9 5.1 / 48.3 33.6 11.4 4.0 / 48.5 33.7 11.3 4.6 | -10.5 / -15.2 / -15.2 | 10.5 / 13.1 / 12.5 |
  | 65-120 | 49.8 31.5 11.4 4.4 / 47.6 33.0 11.1 4.3 / 47.7 33.0 10.8 5.1 | -10.6 / -15.0 / -15.0 | 11.3 / 13.3 / 13.4 |
  | 139-186 | 48.3 32.2 12.0 5.0 / 47.8 33.4 11.2 4.2 / 47.8 33.4 10.9 4.9 | -10.6 / -15.1 / -15.0 | 11.1 / 13.4 / 13.2 |

  The shares are 20-50, 50-90, 90-150 and 150-300 Hz. Every share moved by less than 1 point.
  No third octave outside the gaps moved by more than 1 dB, except 800 Hz, which rose 2 dB in
  bars 25-56 and 65-120 and 3 dB in bars 139-186 (from -1 or 0 to +1 or +2 against mf). These
  are the high voicing's new 2nd harmonics (F#5 and G5). Moving its EQ to 620 or 650 Hz did
  not lower them. Every third octave is still within 5 dB of mf.
- **Tried and reverted:**
  - **Channel width on the low stab** (`width` 0.3 to 2, `widthHz` 100). Width 0.3 gave -24 dB
    below 150 Hz, but it widened the hits themselves (-12 to -17 dB at 125 Hz on steps 3 and
    11), where mf is narrowest. The reverb puts the width in the tails, as in mf.
  - **The reverb with only a send lane.** The stab echoes feed the reverb, so its low side kept
    bars 9-48 and the fade 2 to 9 dB too wide. The reverb's low width needed its own lane.
  - **A pulse or a mixed wave on the high voicing** (`pulseWidth` 0.2 to 0.35, or `oscMix` 0.25
    to 0.5). These closed 635 Hz only by adding 3 to 5 dB at 800 Hz to 1 kHz, or left 635 Hz 2
    to 5 dB short.
  - **A louder G2 in the low stab** (`chordLevel2` -3 or 0). It closed 200 Hz, but the
    90-150 Hz share went 0.8 points over. mf's own G2 is 8.5 dB under its B2, and ours is
    already 5.6 dB under.
  - **The delay's high-pass at 120 to 180 Hz.** No change at 200 Hz.
  - **Kick knock** (0.2 to 0.3, at 700 Hz or 1 kHz). mf's kick has 5 to 10 dB more than ours
    in every third octave from 800 Hz to 2 kHz. The knock is one sine, so it put one third
    octave 27 to 30 dB over mf. It does not touch the 200 Hz gap.
  - **A new balance between the voicings** (the high voicing 3 dB down with delay send 0.4,
    and D4 and F#4 in the low voicing at -4 dB). The per-step levels at 315-400 Hz then matched
    mf, but 504, 635 and 1270 Hz fell 2 dB in the mix. A saw on the low voicing made it
    quieter and did not help.
  - **Loudness.** The other demos' M13 renders are -16.2 to -17.2 dBFS RMS over the whole song
    (the loudest 30 s: -15.6 to -16.4). Pale Harbour is already -15.9 (-14.8), the loudest of
    the four, so the master gain and the limiter were not changed.
- **Final render:** `tools/render.ts --demo=pale-harbour --rate 44100` gives 443.8 s, peak
  -1.6 dBFS and RMS -15.9 dBFS, SHA-256 `5984cc5a…` (`pale-harbour-final.wav`). The `.f32`
  from `demo-stem.ts` has SHA-256 `4efd42a8…`.
- **The gaps that remain are in §25.4.5.**

### 28.6 Second tuning pass on M14 (27 November 2026)

A second pass against the gaps left in §25.4.5: the voicing balance per hit, the kick attack and
the 800 Hz band. The loudness was left as it is (a choice, recorded there). Only
`demoPaleHarbour.ts` changed. Every render used the M14 wasm snapshot
(`~/.cache/dub-techno-sep/wasm/m14-2518889b.wasm`, SHA-256 `2518889b…`). Scratch files and
renders are in `~/.cache/dub-techno-sep/work/tune-paleharbour-m14b/`. The exact stems of the
render before are in `base/` and after in `fin/`. `fin_m3.txt` and `fin_rel.txt` hold the final
figures.

- **Baseline:** the module left by §28.5 renders byte for byte as its final render
  (`tools/render.ts --demo=pale-harbour --rate 44100`, SHA-256 `5984cc5a…`). Its `.f32` from
  `demo-stem.ts` is `4efd42a8…`, as recorded.
- **How the gaps were measured.** Third octaves are `cmp2.py` figures (Hann, 16384 samples, mid
  only, against the 50 Hz band, ours minus mf), read to 0.1 dB. The voicing balance is read in one
  file at a time, so that no level offset between mf and ours enters it. It uses the first 80 ms
  after each 16th (Hann), power-averaged over the bars. The low hits are steps 3 and 11, the high
  hits steps 7 and 15, and the echoes steps 2, 10 and 16. Four figures follow from it: the high
  hits minus the low hits at 315-400 Hz, the echoes minus the high hits at 315-400 Hz, and the
  tone of each voicing (504-635 Hz minus 315-400 Hz).
- **What mf's stabs are.** Read from mf's other stem at the hit steps, bars 65-120 (one 16th,
  Hann, levels against B4):
  - The low voicing carries its 2nd harmonics. E4 is 2 dB under E3 and G4 is 5 dB under G3.
    Ours, with square waves, had them 32 and 26 dB under.
  - In the high voicing B4 is the loudest note, and D4, E4, F#4 and G4 are 4 to 5 dB under it.
    Its 2nd harmonics are 12 to 21 dB under B4. Ours had all five notes within 2 dB, and the 2nd
    harmonics 2 to 4 dB under B4.
  - mf's high hits fall 3 dB by 140 ms and 6 dB by 180 ms at 280-450 Hz. Ours held their level
    into the next 16th (step 8 was as loud as step 7 at 400 Hz) and then sounded on into steps 9
    and 10. On step 16 our "echo" excess was this tail. On step 10 the tail and the delay both
    added to it.
- **What changed:**
  - **Low voicing:** saw waves (`oscMix` 0, was 1, a square), the channel volume 1.37 (was 0.9)
    to keep its level, and G3 2 dB up (`chordLevel2` -1, was -3). Its notes and harmonics are now
    within 2 dB of mf's (G3 4 dB over). E4 is 5 dB under E3 and G4 7 dB under G3.
  - **High voicing:** D4, E4, F#4 and G4 3 dB under B4 (`chordLevel1`, `2`, `4`, `5` -3, were 0),
    a shorter envelope (`decay` 0.2, was 0.4, `sustain` 0.3, was 0.5), the channel volume 1.35 (was
    1.05) and the delay send 0.35 (was 0.6). D4 to G4 now read 2 to 4 dB under B4, and the 2nd
    harmonics 5 to 7 dB under B4.
  - **High voicing tone:** the EQ lift is 11 dB at 660 Hz (was 8 dB at 700 Hz), and 12 dB at
    1.4 kHz in bars 25-44 (a new song lane on `eqDb`). The cutoff lane outside the bright bars is
    2 kHz (was 1.6 kHz).
  - **High voicing width:** channel width 1.3 outside the bright bars (was 1), and 0.1 in bars
    25-44 (was 0.3). The new tone has less content above 1 kHz, which had made the 1-5 kHz band
    1 dB narrower.
  - The song has 11 song lanes (was 10) and still 12 channels.
- **Results.** mf, before (§28.5) and after. Where three figures are given, they are bars 65-120
  / 139-186 / 25-56.

  | Gap | Measure | mf | Before | After |
  | --- | --- | --- | --- | --- |
  | Voicing balance | high hits minus low hits, 315-400 Hz, mix | -3.3 / -4.5 / -8.0 | -1.0 / -1.2 / -5.6 | -2.0 / -2.5 / -7.2 |
  | Voicing balance | echoes minus high hits, 315-400 Hz, mix | -9.4 / -7.7 / -8.0 | -5.9 / -6.7 / -5.2 | -8.0 / -9.2 / -7.4 |
  | Voicing balance | low hits, 504-635 minus 315-400 Hz, mix | +0.2 / -0.4 / -1.1 | -4.6 / -4.0 / -4.0 | -1.9 / -1.6 / -2.1 |
  | Voicing balance | the same, other stem | +0.8 / -0.1 / +1.0 | -6.2 / -5.0 / -5.6 | -0.2 / +0.5 / +0.3 |
  | Voicing balance | high hits, 504-635 minus 315-400 Hz, mix | +1.5 / +1.5 / +1.6 | -3.0 / -3.0 / -3.2 | +0.7 / +0.6 / +0.1 |
  | Voicing balance | high hits, 800 minus 315-400 Hz, mix | -9.7 / -10.0 / -5.4 | -8.1 / -7.8 / -7.0 | -6.5 / -6.4 / -5.6 |
  | Voicing balance | echoes at 400 Hz, ours minus mf, mix, bars 65-120 | 0 | +11.3 | +7.6 |
  | 800 Hz | third octave, bars 25-56 / 65-120 / 139-186 | 0 | +0.5 / +1.7 / +1.7 | -0.7 / +0.6 / +0.5 |
  | 800 Hz | third octave, bars 11-24 | 0 | +2.5 | +2.2 |
  | Loudness | RMS dBFS, bars 65-120 | -10.6 | -15.0 | -15.0 |

- **The kick attack is not what §25.4.5 said.** The kick did not change. Measured again on the
  drums stems (bars 11-24 and 27-40, every beat, against the 63 Hz band):
  - With an 80 ms Hann window, ours has 9 to 12 dB more than mf at 125-315 Hz (-19, -25 and -36 dB
    at 125, 198 and 315 Hz, mf -28, -37 and -47). At 800 Hz to 2 kHz the two are within 4 dB (ours
    -55 to -58, mf -54 to -58).
  - With a rectangular 80 ms window, our click puts 14 dB more than mf at 800 Hz to 2 kHz. In
    5 ms frames, ours is 20 dB over mf in the first 5 ms and 2 to 5 dB under from 10 ms.
  - So on the drums stems our kick attack is brighter than mf's, not darker. The §28.5 figure came
    from a different window and bar range.
  - In the mix, mf is 1 to 12 dB brighter than ours at 1.3-2 kHz on steps 1 and 9 in bars 65-120.
    That energy sits in mf's other stem, on some bars only (mostly the first and last bar of each
    4-bar phrase), and it holds B4, D#5, F#6 and A#6 partials. It is not the kick. The two readings disagree, so
    the kick was left as it is (see §25.4.5).
- **The 635 Hz band.** mf's stabs carry D#5 and G#4 at 6 to 12 dB under B4 on almost every step
  (other stem, steps 3, 6 to 8 and 15). Our stab and voicings have no D#5 at all (37 dB under).
  The high voicing's 2nd harmonics had filled the 635 Hz band in its place. With them set right,
  the band falls about 1 dB.
- **Checks of the gaps §28.5 closed** (before, after):

  | Check | mf | Before | After |
  | --- | --- | --- | --- |
  | Side/mid <150 Hz / 150 Hz-1 kHz / 1-5 kHz / >5 kHz, bars 65-120 | -23.2 / -6.0 / -3.0 / -7.9 | -23.7 / -5.8 / -3.0 / -8.5 | -23.7 / -5.6 / -3.1 / -8.5 |
  | The same, bars 139-186 | -22.8 / -5.9 / -2.6 / -10.0 | -24.4 / -6.2 / -2.9 / -9.4 | -24.4 / -6.1 / -3.2 / -9.4 |
  | The same, bars 25-56 | -27.5 / -8.5 / -3.1 / -9.0 | -28.3 / -8.0 / -2.3 / -9.7 | -28.3 / -8.2 / -2.9 / -9.7 |
  | The same, bars 11-24 | -29.7 / -13.0 / -2.1 / -4.4 | -31.7 / -11.8 / -3.1 / -4.0 | -31.7 / -12.8 / -3.1 / -4.0 |
  | Side/mid per 8 bars below 150 Hz, bars 9-216, ours minus mf | 0 | -3.1 to +1.9 | -3.1 to +1.9 |
  | 635 Hz, bars 25-56 / 65-120 / 139-186 | 0 | -0.8 / -0.7 / -1.0 | -1.6 / -1.5 / -1.9 |
  | 317 / 400 / 504 Hz, bars 25-56 | 0 | +0.8 / +0.9 / -0.1 | +0.1 / -0.1 / +1.3 |
  | 317 / 400 / 504 Hz, bars 65-120 | 0 | +0.8 / +1.4 / -0.4 | -0.1 / +0.2 / +1.4 |
  | 317 / 400 / 504 Hz, bars 139-186 | 0 | 0.0 / +0.6 / -0.5 | -0.9 / -0.7 / +1.1 |
  | 300-600 Hz power share %, bars 25-56 / 65-120 / 139-186 | 0.9 / 1.3 / 1.3 | 1.0 / 1.5 / 1.3 | 0.9 / 1.4 / 1.3 |
  | 200 Hz, bars 11-24 / 25-56 / 65-120 / 139-186 | 0 | -2.2 / -2.3 / -0.8 / -1.7 | -2.4 / -2.3 / -0.9 / -1.8 |

  None reopened by more than about 1 dB. The 635 Hz band fell 0.8 to 0.9 dB, and 504 Hz is now
  +1.1 to +1.4 dB (0.6 to 1.2 dB further from mf).
- **Regression checks** (mf / before / after):

  | Bars | Power shares below 300 Hz (%) | RMS dBFS | Crest dB |
  | --- | --- | --- | --- |
  | 11-24 | 56.2 28.9 9.2 5.1 / 52.4 31.1 11.6 4.2 / 52.6 31.1 11.7 3.9 | -10.3 / -15.3 / -15.3 | 11.0 / 10.0 / 10.2 |
  | 25-56 | 48.7 32.5 11.9 5.1 / 48.5 33.7 11.3 4.6 / 48.7 33.9 11.4 4.2 | -10.5 / -15.2 / -15.2 | 10.5 / 12.5 / 12.5 |
  | 65-120 | 49.8 31.5 11.4 4.4 / 47.7 33.0 10.8 5.1 / 48.0 33.2 10.9 4.6 | -10.6 / -15.0 / -15.0 | 11.3 / 13.4 / 13.5 |
  | 139-186 | 48.3 32.2 12.0 5.0 / 47.8 33.4 10.9 4.9 / 48.2 33.6 11.0 4.5 | -10.6 / -15.0 / -15.1 | 11.1 / 13.2 / 13.2 |

  The shares are 20-50, 50-90, 90-150 and 150-300 Hz. Every share moved by 0.5 points or less.
  Third octaves outside the gaps that moved away from mf:
  - 504 Hz by 0.6 to 1.2 dB in every section (now +1.1 to +1.4, and +4.2 in bars 11-24).
  - 1270 Hz by 0.7 to 1.2 dB (now -1.8 to -2.7).
  - 2540 Hz by 0.6 dB in bars 25-56.
  Every other third octave moved by less than 1 dB or towards mf, and every third octave of the
  main sections is still within 5 dB of mf. The harmony reads the same on `repet.py` (other
  stems, bars 65-112): E minor 9 on every hit, with B4 stronger on step 7, as in mf.
- **Tried and reverted:**
  - **Moving the high hits on steps 7 and 15 to a channel of their own** (channel 12, a darker
    saw at 540 Hz with resonance 0.6), with the bright extra hits left on the high voicing. The
    hits matched mf's partials up to G5 within 4 dB, but the 635 Hz band fell 3 to 4 dB, 1270 Hz
    2 to 4 dB and the 1-5 kHz width 1.2 to 1.4 dB. The extra hits are too few (14 in bars 65-120)
    to matter.
  - **D4 to G4 at -4 to -9 dB in the high voicing, with the old EQ lift.** The 315-400 Hz balance
    came within 1 dB of mf, but the 635 and 1270 Hz bands fell 2 to 4 dB.
  - **A pulse width of 0.33 or 0.25 on the low voicing.** It gives the 2nd harmonic but removes
    the 3rd, which mf's low hits carry (D5 7 dB under B4).
  - **A higher cutoff or an EQ on the low voicing** (600 to 1100 Hz, or +6 to +9 dB at 650 or
    800 Hz). The low hits went 2 to 4 dB over mf at 500-800 Hz, and the 635 Hz band rose only
    1 to 2 dB.
  - **An EQ at 620 Hz on the low stab** (+8 dB). The channel EQ is too broad, and 250-500 Hz rose
    2 to 4 dB.
  - **A filter envelope on the low stab** (cutoff 250 to 300 Hz, 12 to 18 semitones, 50 to
    100 ms). It changed the low stab's second 16th only above 500 Hz, and no mix band by more than
    0.5 dB.
  - **A resonant low-pass on the high voicing** (650 to 750 Hz, resonance 0.5 to 0.7) in place
    of the EQ lift. The 635 Hz band fell 2 to 3 dB.
  - **The delay's EQ at 650 to 800 Hz, its high-pass at 350 to 500 Hz, or the reverb's EQ at
    650 Hz.** Each EQ is broad, so 504, 800 and 1008 Hz rose with 635 Hz. The higher high-pass
    narrowed the low end by 1.3 dB.
  - **The reverb return at 1.5** (was 1). No change at 635 Hz, and the low end 3 dB too wide.
  - **A sub oscillator on the low voicing**, to make G#4 and D#5 as 5th harmonics. The engine's
    sub oscillator is a sine, so it adds no harmonics.
  - **Kick pitch envelope 18 semitones** (was 24). It brought the attack's 125 and 315 Hz within
    3 dB of mf, but the 50-90 Hz share rose about 3 points and the 90-150 Hz share fell about 2.4
    points.
  - **Kick click 0.3 or 0.4** (was 0.7). It matches mf's drums stem with a Hann window, but no
    mix band moved, and the mix and stem readings of the attack disagree.
  - **Kick knock 0.08 at 1.3 kHz** (30 ms). It filled the 1270 Hz band, but as one sine: step 1
    went from 8 dB under mf to 9 dB over at 1270 Hz, with no change at 1008 or 1600 Hz.
  - **High voicing detune 0, 5 or 8 cents** (is 14). It removed a dip at 80-120 ms, but the
    bands at 317-1008 Hz rose 1 to 2 dB and the hit balance moved away from mf.
- **Final render:** `tools/render.ts --demo=pale-harbour --rate 44100` gives 443.8 s, peak
  -1.6 dBFS and RMS -15.9 dBFS, SHA-256 `dc7965f7…` (`pale-harbour-final.wav`). The `.f32` from
  `demo-stem.ts` has SHA-256 `795937df…`.
- **The gaps that remain are in §25.4.5.**

### 28.7 Tuning pass on M17 (28 November 2026)

A pass against the gaps in §25.4.5: the high voicing's brightness, G#4 and D#5 in the stabs, the
bright events on the beats and the kick attack. The loudness was left as it is (a choice). Only
`demoPaleHarbour.ts` changed. Every render used the M17 wasm snapshot
(`~/.cache/dub-techno-sep/wasm/m17-915024cc.wasm`, SHA-256 `915024cc…`). Scratch files are in
`~/.cache/dub-techno-sep/work/tune-paleharbour-m17/`. The exact stems of the render before are in
`base/` and after in `fin/`, with the figures in `base_m3.txt`, `fin_m3.txt`, `fin_rel.txt`,
`fin_sm.txt` and `fin_arr.txt`.

- **Baseline:** the module left by §28.6 renders byte for byte as its final render on M17
  (`tools/render.ts --demo=pale-harbour --rate 44100`, SHA-256 `dc7965f7…`). Its `.f32` from
  `demo-stem.ts` is `795937df…`, as recorded.
- **What mf's upper stab does.** Read from mf's other stem in bars 65-120 (80 ms after each 16th,
  Hann). The brightness (1.26-2.54 kHz against 280-450 Hz) depends on the step:
  - Steps 7 and 15 are dark (-18 and -15 dB). Their 2nd harmonics are 12 to 24 dB under B4.
  - Steps 1, 9 and 13 are bright (+2, +1 and 0 dB), and steps 6, 8 and 11 fairly bright (-6, -7
    and -9 dB).
  - Ours was the other way round. Steps 7 and 15 were the brightest (-12 dB), with 2nd harmonics
    3 to 6 dB under B4, and steps 1, 9 and 11 were dark (-8, -11 and -16 dB).
  - The bright hits hold B4, D5, D#5, F#5, F#6 and A#6, with E4, F#4 and G4 4 to 6 dB under B4.
    This fits E minor 9 on E4 (E4 G4 B4 D5 F#5) in saws, with their harmonics, plus D#5. They fall
    12 dB in 110 ms.
  - Most of the stab column's extra hits on steps 6 and 8 (20 of 24 and 12 of 17) are bright
    hits too.
- **What changed:**
  - **A bright upper voicing** on a new channel ("stab upper", channel 12): E minor 9 on E4, saws
    with an open filter, a 1150 Hz lift and a short envelope. It plays the stab column's extra
    hits, which the high voicing no longer plays, and the bright hits of a new `EVENTS` column. That
    column holds mf's other stem at 1.3-2.6 kHz per 16th, in 3 dB steps, where a hit is more than
    3 dB over the step a dotted 8th earlier (and at least 7 on steps 3 and 11, where the low voicing
    plays). It has 194 hits, mostly on steps 1, 6, 8, 9, 11 and 13. A song lane sets its width to
    0.4 to bar 56 and 0.9 after.
  - **The high voicing** now plays steps 7 and 15 only, through a resonant channel low-pass at
    540 Hz (resonance 0.6, was 2 kHz) and a narrow lift at B4 (494 Hz, 6 dB, Q 4, was 11 dB at
    660 Hz). In bars 25-44 the low-pass opens to 1.5 kHz (was 12 kHz with a 12 dB lift at 1.4 kHz).
    Bars 173-212 are no longer bright, since mf's steps 7 and 15 are dark there too (-17 and
    -14 dB). Its volume is 1.5 (was 1.35) and its width crossover 500 Hz.
  - **G#4 and D#5 ("stab colour", channel 13).** Two sine modes of the membrane instrument, G#4 at
    16 cents flat and D#5 at 1.491 times G#4, as measured in mf. They are struck with every upper
    stab hit and every bright hit, 6 dB under it, and fall about 10 dB in 120 ms. A narrow cut at
    412 Hz puts G#4 3 dB under D#5, as in mf. A song lane sets the layer 4 dB lower in the intro.
    **Listen to this layer.** The measurements support it, but G#4 and D#5 against E minor 9 make
    semitone clashes (G against G#, D against D#). It has its own channel, so muting channel 13
    removes it without changing anything else.
  - **The low voicing** has a narrow lift at 650 Hz (9 dB, Q 3, was 2 dB at 1 kHz with the broad
    bell), for the D5 and E5 that mf's low hits carry.
  - **The kick click** is 0.3 (was 0.7).
  - The song has 14 of 16 channels in use (was 12) and 11 song lanes (three constant EQ lanes on
    the high voicing became channel settings, and the upper voicing's width and the colour's level
    gained lanes).
- **Results.** mf, before and after. Where three figures are given, they are bars 65-120 / 139-186
  / 25-44 (or 25-56 for the mix balance).

  | Gap | Measure | mf | Before | After |
  | --- | --- | --- | --- | --- |
  | High voicing | 2nd harmonics D5 E5 F#5 G5 B5 against B4, steps 7 and 15, other stem, bars 65-120 | -12 -19 -18 -21 -24 | -6 -6 -4 -6 -3 | -12 -16 -9 -17 -16 |
  | High voicing | the same, bars 139-186 | -12 -18 -18 -21 -25 | -6 -5 -4 -6 -2 | -11 -16 -9 -17 -16 |
  | High voicing | the same, bars 25-44 | -10 -14 -14 -15 -13 | -6 -3 +2 -2 +7 | -5 -10 -1 -9 -3 |
  | High voicing | D4 E4 F#4 G4 against B4, steps 7 and 15, bars 65-120 | -4 -5 -5 -5 | -3 -3 -2 -3 | -5 -6 -5 -5 |
  | High voicing | high hits, 800 minus 315-400 Hz, mix | -9.7 / -10.0 / -5.4 | -6.5 / -6.4 / -5.6 | -10.2 / -10.1 / -6.7 |
  | High voicing | high hits minus low hits, 315-400 Hz, mix | -3.3 / -4.5 / -8.0 | -2.0 / -2.5 / -7.2 | -3.8 / -4.2 / -8.3 |
  | High voicing | high hits, 504-635 minus 315-400 Hz, mix | +1.5 / +1.5 / +1.6 | +0.7 / +0.6 / +0.1 | +2.3 / +2.3 / +2.0 |
  | Brightness per step | 1.26-2.54 kHz minus 280-450 Hz, steps 1 9 11 13 / 7 15, other stem, bars 65-120 | +2 +1 -9 0 / -18 -15 | -8 -11 -16 -8 / -12 -12 | -1 -2 -5 -2 / -17 -16 |
  | Bright events | mix per step, ours minus mf, 1270 / 1600 / 2016 Hz, step 1, bars 65-120 | 0 | -7 / -9 / -12 | +2 / +2 / -6 |
  | Bright events | the same, step 9 | 0 | -4 / -5 / -8 | -1 / 0 / -5 |
  | G#4 and D#5 | against B4, all stab steps, other stem, bars 65-120 / 139-186 / 25-56 | -9 -8 / -9 -9 / -9 -7 | -13 -23 / -14 -24 / -15 -24 | -11 -8 / -11 -8 / -8 -4 |
  | G#4 and D#5 | the same, mix, bars 65-120 / 139-186 | -9 -8 / -8 -9 | -11 -15 / -11 -15 | -9 -8 / -9 -8 |
  | Kick click | drums stem, 1-2 kHz against 63 Hz, first 80 ms, rectangular window | -51 to -56 | -40 to -42 | -42 to -48 |
  | Loudness | RMS dBFS, bars 65-120 | -10.6 | -15.0 | -15.0 |

  The mix figures are levels in one file at a time (80 ms Hann after each 16th, power-averaged), so
  that no level offset between mf and ours enters them. The note levels are the strongest bin
  within 35 cents of each note in the first 16th (Hann, N=8192).
- **Harmony.** `repet.py` on both other stems (bars 65-112) still reads E minor 9 on every hit.
  Step 15 of the second bar now reads D4 E4 F#4 G4 B4, as in mf (before, B4 D5 E5 F#5 B5). G#4 and
  D#5 now appear on steps 9 and 10, as in mf.
- **Regression checks** (mf / before / after):

  | Bars | Power shares below 300 Hz (%) | RMS dBFS | Crest dB | Side/mid <150 Hz / 150 Hz-1 kHz / 1-5 kHz / >5 kHz |
  | --- | --- | --- | --- | --- |
  | 11-24 | 56.2 28.9 9.2 5.1 / 52.6 31.1 11.7 3.9 / 52.5 31.1 11.7 3.9 | -10.3 / -15.3 / -15.3 | 11.0 / 10.2 / 10.6 | -29.7 -13.0 -2.1 -4.4 / -31.7 -12.8 -3.1 -4.0 / -31.7 -12.4 -2.3 -3.5 |
  | 25-56 | 48.7 32.5 11.9 5.1 / 48.7 33.9 11.4 4.2 / 48.8 33.9 11.4 4.1 | -10.5 / -15.2 / -15.2 | 10.5 / 12.5 / 12.7 | -27.5 -8.5 -3.1 -9.0 / -28.3 -8.2 -2.9 -9.7 / -28.3 -8.6 -3.1 -9.5 |
  | 65-120 | 49.8 31.5 11.4 4.4 / 48.0 33.2 10.9 4.6 / 48.2 33.3 11.0 4.5 | -10.6 / -15.0 / -15.0 | 11.3 / 13.5 / 13.5 | -23.2 -6.0 -3.0 -7.9 / -23.7 -5.6 -3.1 -8.5 / -23.7 -5.5 -3.0 -8.3 |
  | 139-186 | 48.3 32.2 12.0 5.0 / 48.2 33.6 11.0 4.5 / 48.3 33.7 11.1 4.4 | -10.6 / -15.1 / -15.1 | 11.1 / 13.2 / 13.2 | -22.8 -5.9 -2.6 -10.0 / -24.4 -6.1 -3.2 -9.4 / -24.4 -5.9 -3.1 -9.3 |

  The shares are 20-50, 50-90, 90-150 and 150-300 Hz. Every share moved by 0.2 points or less.
  - **Third octaves** (`cmp2.py`, Hann, 16384 samples, mid only, against the 50 Hz band, ours minus
    mf), before and after:

    | Bars | 317 | 400 | 504 | 635 | 800 | 1008 | 1270 | 1600 | 2016 |
    | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
    | 11-24 | -0.4 / -0.4 | +0.7 / +0.7 | +4.2 / +4.1 | +2.1 / +2.8 | +2.2 / +3.0 | -0.4 / +2.3 | -2.8 / +2.0 | -3.8 / +1.6 | -3.5 / -1.4 |
    | 25-56 | +0.1 / -0.6 | -0.1 / -0.8 | +1.3 / +0.7 | -1.6 / -0.4 | -0.7 / -0.6 | +0.9 / -1.4 | -1.8 / -1.7 | +3.1 / +1.5 | +0.3 / -1.1 |
    | 65-120 | -0.1 / -0.9 | +0.2 / -0.6 | +1.4 / +1.0 | -1.5 / -1.7 | +0.6 / -0.2 | +1.4 / +0.2 | -2.6 / -1.6 | -0.3 / +1.0 | +0.1 / +0.7 |
    | 139-186 | -0.9 / -1.5 | -0.7 / -1.3 | +1.1 / +0.7 | -1.9 / -2.0 | +0.5 / -0.6 | +1.1 / -0.7 | -2.7 / -2.0 | +0.4 / +1.3 | +0.9 / +1.1 |

    One band moved away from mf by more than 1 dB: 1008 Hz in bars 11-24 (from -0.4 to +2.3). The
    intro is dark, and the throws in bars 17 and 21 now carry bright hits. Smaller moves away are
    317 and 400 Hz (0.5 to 0.8 dB), 1600 Hz in bars 65-186 (0.7 to 0.9 dB) and 635 to 800 Hz in
    bars 11-24 (0.7 to 0.8 dB). Every third octave of the main sections is still within 5 dB of mf.
  - **The song over time** (`arrdiff.py` per 4 bars). The mean gap fell in every band from 250 Hz
    up (600 Hz-1.5 kHz 1.77 to 1.71 dB, 1.5-4 kHz 1.98 to 1.77 dB) and is unchanged below. Blocks
    that moved away by more than 1 dB: 600 Hz-1.5 kHz in bars 17-24 (+1 to +4 and 0 to +2), 33-36
    (-1 to -3), 49-52 (0 to -2), 69-72 (-4 to -6), 109-112 (0 to -2) and 169-172 (-2 to -5), and
    1.5-4 kHz in bars 33-36 (-1 to -4).
  - **Checks of the gaps earlier passes closed:** the side/mid per 8 bars below 150 Hz is still
    -3.1 to +1.9 dB against mf. The 300-600 Hz share is 0.6 / 0.9 / 1.3 / 1.2% (mf 0.5 / 0.9 / 1.3 /
    1.3, before 0.6 / 1.0 / 1.5 / 1.3). The 200 Hz band is -2.4 / -2.4 / -1.0 / -1.8 dB (before
    -2.4 / -2.3 / -0.9 / -1.8). The echo balance (echoes minus high hits, 315-400 Hz) is -9.0 /
    -9.1 / -7.0 dB (mf -9.4 / -7.7 / -8.0, before -8.0 / -9.2 / -7.4). None reopened by more than
    about 1 dB.
- **Tried and reverted:**
  - **The bright hits as the high voicing (D4 to B4) with a 1.3 kHz lift**, on top of the old
    bright high voicing. The 1-5 kHz side/mid rose 1.3 to 2.9 dB over mf, 1600 Hz reached +5.7 dB
    in bars 25-56, and the hits lacked mf's 500-800 Hz (D5, D#5 and F#5).
  - **The bright rule of digit 5 on steps 3 and 11.** Step 3 read 5 dB brighter than mf. On the
    low-voicing steps a bright hit now needs digit 7.
  - **A 900 Hz low-pass on the high voicing** with a 3 dB lift. Its 2nd harmonics were still only
    5 to 7 dB under B4.
  - **The upper voicing's width at 1.3 all song.** The 1-5 kHz side/mid was +0.4 and +0.6 dB in
    bars 11-56 (mf -2.1 and -3.1). A lane now sets 0.4 there.
  - **The upper voicing's lift at 1.6, 2 or 2.4 kHz, or 6 dB at 1150 Hz.** 1270 Hz fell to -2.1 to
    -3.3 dB.
  - **The colour layer at the bright hits' full level.** D#5 was 4 to 5 dB over mf on steps 1, 6,
    8 and 9.
  - **A lower kick sweep** (18 semitones over 0.018 s, or 20 over 0.013 s with the low stab's G2 at
    -2 dB). The attack came within 3 to 5 dB of mf at 99-315 Hz, but the 50-90 Hz share rose 2.3
    to 6.5 points, the 90-150 Hz share fell 1.4 to 2.2 points and 159 Hz fell 1.4 dB. Our kick's
    sweep is the main source of our 90-300 Hz.
  - **A kick click of 0.1.** It brought the drums stem 3 to 6 dB closer again at 1-4 kHz, but no
    mix band moved, even in 20 ms windows on the beats. The click stays at 0.3, the value §25.4.5
    proposed, as the smaller change.
  - **A 620 Hz lift on the low voicing** (6 dB, Q 2). It closed less of the 635 Hz band than the
    650 Hz lift with Q 3 and raised 504 Hz.
- **Final render:** `tools/render.ts --demo=pale-harbour --rate 44100` gives 443.8 s, peak
  -1.6 dBFS and RMS -15.9 dBFS, SHA-256 `feaf8c66…` (`pale-harbour-final.wav`). The `.f32` from
  `demo-stem.ts` has SHA-256 `b3a9138e…`.
- **The gaps that remain are in §25.4.5.**
