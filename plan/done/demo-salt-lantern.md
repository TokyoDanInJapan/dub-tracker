# Demo: Salt Lantern

## 31. Salt Lantern, modelled on bcn (28 November 2026)

Salt Lantern is a demo modelled on the measurements of bcn, a recording by the user. The
recording is not in git. It was built as a track (`tracks/bcn.ts`) on M16 and became the demo
`web/src/model/demoSaltLantern.ts` (key `salt-lantern`) before it was first committed. No audio
from bcn is used.

### 31.1 What bcn measures

Read from bcn's Demucs stems (`~/.cache/dub-techno-sep/stems/bcn`). Bar 1 starts 0.1216 s into
bcn.

- **Tempo:** 86.92 BPM, straight 16ths. Every event sits on that 16th grid. bcn also reads as
  173.84 BPM in half time.
- **Harmony:** around F#, with a chromatic fall in every bar: F#7, then F7, then E. The intro and
  riff 2 use F#m and Am.
- **Sections:**

  | Bars | Section |
  | --- | --- |
  | 1-8 | Pad only: F#m (C#3 F#3 A3) in odd bars, Am (A2 E3 C4) in even bars. Hiss from bar 5 |
  | 9-22 | Kit A with the pad |
  | 25-28 | Bass alone, with the pad's band |
  | 29-36 | Build: riff 2, a low synth doubling the bass, kit B from bar 33, a fill in 35-36 |
  | 37-47 | Kit B and bass |
  | 48-52 | Riff 1 enters. Bar 52 is a break |
  | 53-60 | Kit A, bass and both riffs |
  | 61-76 | Kit B with riff 1, then riff 2 |
  | 77-84 | Bass and riff 2, no drums |
  | 85-91 | Breakdown: both riffs, dark, no bass |
  | 93-124 | Kit B and bass with riff 1, then riff 2, then riff 1, and a texture in 105-112 |
  | 125-152 | Kit B, bass and a high noisy texture (gone in 137-139) |
  | 149-157 | The bass fades. Bar 157 is the last hit |

- **Kit A:** a kick falling from 140 to 78 Hz in 60 ms, held about 120 ms, on steps 1, 6, 9 and
  14. A clap on 3, 7, 11 and 15, at 0.8-2.5 kHz, falling 6, 12 and 20 dB at 100, 160 and 210 ms.
- **Kit B:** a kick falling from 160 Hz to 80-100 Hz, with little below 70 Hz. Step 14 is left
  out in the 4th bar of each phrase. A snare with tones near 200 and 466 Hz, falling 12 dB by
  120 ms, and 16th hats at 3-5 kHz.
- **Bass:** a near sine (2nd harmonic -20 dB, 3rd -27 dB): F#2 to step 11, F2 on 12-14 and E2 on
  15-16, with F2 and E2 3 dB louder. A sub-octave F#1 on steps 1-7, 14 dB under, and a fifth
  (C#3) about 18 dB under, on F#2 only. Its pitch wobbles by 15 to 20 cents at about 5 Hz.
- **Riff 1:** F#7 (F#4 A#4 C#5 E5, E5 loudest and about 25 cents flat) on steps 2, 5 and 8, and
  F7 (Eb5 on top) on step 12, with a soft hit on 10 except in the 4th bar of a phrase. Each stab
  rises over 40 ms and is cut at about 100 ms.
- **Riff 2:** F#m7 on steps 9-13, then a softer Am on 14-16.
- **Texture and hiss:** high noise on every 16th except the snare steps, in bars 105-112,
  125-136 and 140-151. A hiss at 5-9 kHz plays only with the drums.

### 31.2 What the demo does

- 157 bars and a 3-bar tail (7:22), as one 64-row pattern per 4 bars, 40 patterns and 40 order
  entries. 15 of 16 channels, 13 instruments and 3 song lanes (the riffs' cutoffs). After the
  tuning pass (§31.5) it uses all 16 channels and 14 instruments.
- The drum hits, snare levels, bass gaps and riff levels are written per bar in one table
  (`EVENTS`), read from the stems.
- Two macros: **Echo** and **Dark**.
- `masterGain` 2 with the default glue and limiter: -16.3 dBFS RMS over the song, against bcn's
  -11.8, so it sits with the other demos.

### 31.3 Comparison

`cmp2.py` on the full mixes, rendered at 44.1 kHz on M16 (`m16-e6f118d9.wasm`). Third octaves from
40 Hz to 10 kHz (25 bands).

| Bars | Third octaves within 5 dB | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bcn and ours (%) |
| --- | --- | --- |
| 9-22 | 23 | 0.3 / 48.8 / 14.3 / 4.3 and 0.1 / 52.5 / 17.3 / 2.4 |
| 37-48 | 23 | 3.7 / 36.5 / 45.4 / 5.0 and 4.3 / 30.8 / 39.7 / 9.3 |
| 53-60 | 20 | 1.2 / 35.6 / 32.0 / 9.2 and 1.5 / 41.3 / 35.7 / 1.6 |
| 61-68 | 22 | 11.4 / 37.5 / 36.4 / 4.5 and 11.3 / 29.2 / 33.1 / 7.8 |
| 69-76 | 24 | 2.6 / 25.9 / 41.4 / 11.9 and 3.7 / 25.6 / 34.1 / 11.4 |
| 93-104 | 23 | 2.6 / 37.3 / 43.8 / 4.8 and 3.3 / 34.0 / 39.6 / 7.6 |
| 125-136 | 24 | 4.9 / 32.4 / 41.2 / 7.5 and 5.0 / 31.4 / 37.8 / 7.5 |
| 141-152 | 24 | 5.3 / 34.5 / 41.5 / 5.5 and 5.8 / 30.2 / 36.6 / 8.6 |

- `arrdiff.py` per 4 bars: nearly every block is within 5 dB in all six bands. The outliers are
  the intro's 30-90 Hz (bcn has almost nothing there), 4-11 kHz in bars 25-32, 81-84 and 89-92,
  and 600 Hz-1.5 kHz in bars 37-40 and 153-156.
- **Harmony** (`repet.py` on both other stems): riff 1, riff 2 and the intro chords read the same
  bar by bar. bcn's A#4 and F#5 on 3, 7, 11 and 15 are the snare's tone in the other stem, and
  were left out.
- **Sounds:** both kicks' pitch contours match. The clap falls 3, 6, 12 and 20 dB at 70, 100, 160
  and 240 ms (bcn 70, 100, 160 and 210). The bass stem's third octaves are within 3 dB up to
  250 Hz.

### 31.4 Gaps

The gaps that remain are in §25.4.6.

### 31.5 Tuning pass: low-end dynamics and the riffs (28 November 2026)

The user said that the low end misses bcn's dynamics and that the riffs sound strange. Five
points were measured. Each band is folded per 64th of a bar (43 ms): a 10 ms RMS envelope of an
FFT band-pass, averaged over the bars, in dB against the loudest 64th. bcn is read from its
Demucs stems. Ours is read from exact channel renders (`demo-stem.ts`): drums 0-5, bass 6, 7, 14
and 15, other 8-13. All renders are on M16 (`m16-e6f118d9.wasm`). The baseline matched the
recorded render (SHA-256 `bcf4d799…`). The final render at 44.1 kHz has SHA-256
`04befcc6…` and -16.1 dBFS RMS over the song (was -16.3).

#### What the points were

- **Kick B is too long:** real. bcn's kick holds about 160 Hz for 40 ms, falls through 90 Hz to
  about 70 Hz by 80 ms and is 20 dB down by 200 ms. Ours fell early, sat at 83 Hz, and its tail
  (`tailLevel` 0.25) kept it 6 to 10 dB too loud in the 40-90 Hz band after 130 ms.
- **The bass does not duck:** the dips are real, but they are not ducking. bcn's F#2 band dips at
  the same 64ths in bars 25-28, where no drums play, and it does not dip after the kicks on
  steps 9 and 14. The dips come only while the sub-octave plays (steps 1 to 7), and they repeat
  to within 1 dB in every bar. While they happen, the F#2 is about 4.5 dB under its level from
  step 8. The instantaneous frequency of the band swings from 89.6 to 95.9 Hz at the dips and is
  steady (91.9 to 92.2 Hz) from step 8. This is two tones near 92 Hz beating, not ducking and not
  a vibrato. The "15 to 20 cent wobble at about 5 Hz" in §31.1 is most likely this beating.
- **The sub-octave has no attack:** real. bcn's F#1 rises 8 dB in its first 100 ms, then creeps
  up the last 3 dB over the first four 16ths.
- **Riff 1 is too dry:** real. Between stabs, bcn's other stem holds the riff's chord tones (D#5,
  E5, F5, A5 and others, spread by up to 40 cents) 6 to 11 dB under the stabs. Each stab falls
  about 9 dB in 170 ms and then holds. Ours fell 22 to 36 dB.
- **Riff 2 has no first half:** real. In bars 69-84 and 109-114, where riff 1 is out, bcn's other
  stem holds an F# fifth (F#3 and C#4, with their upper partials, and the riff's noisy band at
  1.3 to 2.5 kHz) through steps 1 to 8. It does not fall over the half bar, so it is not a tail
  or an echo of the riff. At 300-1400 Hz the first half is 6 to 12 dB under the second in every
  one of these bars.

#### What changed

- **Kick B:** tuned 8 semitones up with a 4 semitone sweep, then a bounce of -10 semitones after
  30 ms over 10 ms (`pitchSettle`, `settleDelay`, `settleTime`), so it holds about 160 Hz and
  ends on D2. Decay 0.18 to 0.25 and no tail. A soft knock at 320 Hz (0.15) keeps the 317 Hz
  third octave that the tail gave. Fader 0.38 to 0.5, and the channel EQ cut moved from 130 Hz
  -6 dB to 150 Hz -9 dB.
- **Bass:** the F#2 is 2.2 dB under its old level on steps 1 to 7 and 2.3 dB over it on steps 8
  to 11, which keeps its power. F2 and E2 are unchanged. No ducking.
- **Beating tone:** a new channel (15, "sub harmonic") and instrument (14). A sine on F#2 that
  starts 12 cents flat of the bass and falls to 66 cents flat after 190 ms (time constant
  0.84 s), on steps 1 to 7 with the sub-octave. Both start at phase 0 on the same sample, so the
  dips fall at the same 64ths in every bar. Its level is half the sub-octave's level digit in dB,
  less 3 dB.
- **Sub-octave:** attack 0.01 to 0.1 s, fader steps of -3, -2, -1 and 0 dB on steps 1 to 4 for
  the creep, and the fader 1.5 dB up to keep its power. The bass fifth shares the instrument, so
  it gets the same attack.
- **Riff 1:** each stab is held to the next one, and the last to step 17. Sustain 0.8 to 0.35,
  decay 0.2 to 0.4 s, release 0.03 to 0.3 s. The oscillators are no longer detuned (6 cents to
  0): a detuned pair beat to a 5 dB dip about 300 ms into each held stab. The F7 on step 12 is 2
  dB over the F#7 (was level), and the soft F7 on step 10 is 5 dB under (was 9). The faders are
  7 dB lower (0.55 and 0.22 to 0.25 and 0.1), so the section's third octaves stay where they were.
- **Riff 2:** where riff 1 is out (bars 69-84 and 109-114), it also plays an F# fifth (F#3, C#4
  and F#4) on steps 1 to 8, 5 dB under the riff.

#### The five points

Each row gives the folded levels at the 64ths named, and the number of 64ths more than 3 dB from
bcn.

| Point | Band, bars, 64ths | bcn | Before | After |
| --- | --- | --- | --- | --- |
| 1 Kick B | drums 40-90 Hz, 93-104, 20-27 | -11 0 -4 -14 -18 -19 -24 -27 | -8 -4 0 0 -5 -10 -8 -11 (8 of 8 off) | -8 0 -5 -11 -18 -27 -26 -27 (3 of 8) |
| 2 F#2 dips | bass 85-100 Hz, 93-104, 0-31 | dips -8, -14 and -9 at 4, 12 and 23, -1 from 28 | flat -4 (7 of 32) | dips -3, -11 and -12 at 4, 11 and 23, -2 from 28 (3 of 32) |
| 2 F#2 dips | bass 85-100 Hz, 25-28 (no drums), 0-31 | dips -13, -17 and -14 at 4, 13 and 23 | flat -4 (11 of 32) | dips -3, -15 and -17 at 4, 11 and 23 (10 of 32) |
| 3 F#1 attack | bass 40-50 Hz, 93-104, 0-11 | -13 -8 -5 -4 -4 -3 -2 -2 -2 -1 -1 0 | -5 -1 0 -1 -1 -1 (4 of 12) | -16 -9 -5 -4 -3 -3 -3 -2 -2 -2 -2 -1 (1 of 12) |
| 4 Riff 1 | other 600-2600 Hz, 93-104, 0-63 | lowest -15, -4 to -11 between stabs | lowest -36, -22 to -36 between stabs (58 of 64) | lowest -18, -5 to -10 between stabs (16 of 64) |
| 5 Riff 2 | other 300-1400 Hz, 69-76, 0-31 | -9 to -14, mean -10.5 | -7 falling to -40, mean -18.0 (29 of 32) | -8 to -12, mean -9.8 (1 of 32) |

#### Regression checks

`cmp2.py` on the full mixes. RMS in dBFS and the number of third octaves (40 Hz to 10 kHz, 25
bands) within 5 dB of bcn, before and after. Power shares (%) and side/mid (dB) are given as
bcn, before and after.

| Bars | RMS bcn / before / after | Within 5 dB | Shares 20-50 / 50-90 / 90-150 / 150-300 | Side/mid <150 / 150-1k / 1-5k / >5k |
| --- | --- | --- | --- | --- |
| 9-22 | -15.8 / -20.3 / -20.3 | 23 / 23 | 0.3/48.8/14.3/4.3, 0.1/52.5/17.3/2.4, unchanged | -32.1/-23.1/-19.0/-25.9, -47.3/-27.4/-20.8/-24.9, unchanged |
| 37-48 | -9.8 / -14.5 / -14.4 | 22 / 25 | 3.7/36.5/45.4/5.0, 4.3/30.8/39.7/9.3, 4.9/29.5/41.1/9.0 | -33.3/-30.4/-23.7/-43.2, -34.1/-32.9/-29.0/-30.4, -34.4/-33.1/-29.1/-30.5 |
| 53-60 | -11.5 / -16.0 / -15.9 | 18 / 18 | 1.2/35.6/32.0/9.2, 1.5/41.3/35.7/1.6, 1.8/41.4/35.5/1.6 | -30.7/-17.8/-18.3/-31.2, -34.7/-18.9/-19.1/-22.7, -34.8/-19.5/-18.8/-22.7 |
| 61-68 | -9.6 / -13.9 / -13.7 | 22 / 24 | 11.4/37.5/36.4/4.5, 11.3/29.2/33.1/7.8, 12.4/27.6/35.2/7.5 | -34.3/-21.3/-24.4/-34.5, -34.6/-22.9/-24.8/-29.7, -35.0/-24.0/-24.1/-29.7 |
| 69-76 | -11.8 / -15.6 / -15.4 | 24 / 26 | 2.6/25.9/41.4/11.9, 3.7/25.6/34.1/11.4, 4.1/25.2/34.0/12.5 | -34.7/-20.8/-23.5/-42.5, -34.3/-27.2/-25.0/-29.7, -34.6/-27.0/-24.7/-29.7 |
| 93-104 | -9.6 / -14.4 / -14.3 | 23 / 25 | 2.6/37.3/43.8/4.8, 3.3/34.0/39.6/7.6, 3.9/32.5/40.7/7.7 | -34.3/-22.8/-23.5/-33.4, -34.0/-23.5/-25.3/-29.7, -34.3/-24.7/-24.4/-29.8 |
| 125-136 | -10.5 / -14.6 / -14.5 | 24 / 25 | 4.9/32.4/41.2/7.5, 5.0/31.4/37.8/7.5, 5.7/30.2/38.4/8.1 | -33.9/-30.4/-31.0/-31.2, -34.2/-32.9/-26.9/-29.8, -34.5/-33.2/-26.9/-29.8 |
| 141-152 | -10.5 / -14.7 / -14.5 | 23 / 25 | 5.3/34.5/41.5/5.5, 5.8/30.2/36.6/8.6, 6.5/29.0/37.8/8.6 | -33.7/-31.8/-31.9/-42.0, -34.2/-32.8/-26.9/-29.9, -34.6/-33.3/-26.9/-29.9 |

- **Third octaves:** the largest move in every kit B section is 63 Hz, 4.2 to 5.2 dB towards bcn
  (from 6 to 9 dB short to 2 to 4 dB short). 126 Hz moves 2.6 to 3.1 dB towards bcn, and 159 Hz
  and 317 Hz 1 to 1.5 dB towards it. In bars 77-84, 252 Hz goes from -6 to -2 dB against bcn and
  317 Hz from -20 to -14, from the riff 2 fifth.
- **Moved away by more than 1 dB:**
  - bars 53-60: 317 Hz -1.1 dB and 504 Hz -1.2 dB, from riff 1's lower faders. bcn is at -18.1
    and -12.3, ours now -22.1 and -13.4.
  - bars 61-68 and 93-104: side/mid at 150 Hz-1 kHz 1.1 and 1.2 dB narrower (-24.0 and -24.7
    against bcn -21.3 and -22.8), from riff 1 without detune.
  - The 50-90 Hz share drops 0.4 to 1.6 points in the kit B sections, where it was already short
    of bcn. The 63 Hz band rises at the same time: the share falls because 90-150 Hz rises more.
  - `arrdiff.py`: bars 33-36 at 30-90 Hz go from +2 to +4 dB (kick B is louder in the build).
    Bars 29-32 at 30-90 Hz go from -7 to -4 and bars 137-140 at 250-600 Hz from +3 to +1, both
    towards bcn. No other 4-bar block moves by more than 1 dB in any band.
- **Harmony:** `repet.py` (stab layer) on both other stems over bars 93-108 and 69-84 reads the
  same chords as before: F#7 on 2, 5 and 8 and F7 on 10 and 12 for riff 1, F#m7 on 9-13 and Am
  on 14-16 for riff 2. Steps 1 to 8 of riff 2 now read F#3 and C#4, as bcn, at -8 to -12 dB where
  bcn reads -12 to -20. The stab layer removes the part of a held note that does not change
  between bars, so this does not compare levels.

#### Tried and reverted

- **Kick B, tail and decay alone** (no tail, decay 0.08 to 0.18): the 40-90 Hz peak came a 64th
  early, because the old sweep fell below 90 Hz within 40 ms.
- **Kick B, a bounce to C#2** (`pitchSettle` -11, decay 0.3): the 63 Hz third octave went to 6 dB
  over bcn.
- **Kick B, louder without moving the EQ:** the 150-300 Hz share rose by 1.8 points, away from
  bcn.
- **Kick B, drive 0.5 for the 317 Hz band:** no change at 317 Hz. The knock did it.
- **Ducking the bass from kick B** (depth 0.7, attack 5 ms, release 150 ms, `duckAmount` 1):
  dips after every kick, including steps 9 and 14 where bcn has none, and none in bars 25-28.
  With the beating tone, 15 of 64 64ths were more than 3 dB off (7 without the duck).
- **Raising the F#2 by 3 dB from step 8 without lowering steps 1 to 7:** the 90-150 Hz share
  rose 2 to 7 points and every third octave fell about 1.5 dB against the 100 Hz band.
- **The sub-octave's attack without the fader creep** (0.13 s): 3 to 4 dB high at 64ths 3 to 5.
- **The sub-octave without the 1.5 dB fader rise:** the 20-50 Hz share and the 31 to 50 Hz
  third octaves fell 1.2 to 2.5 dB in bars 61-68, 125-136 and 141-152.
- **The beating tone at the sub-octave's full level:** in bars 25-28, where the sub-octave is at
  its loudest, the dips were 5 dB too deep.
- **A constant detune for the beating tone:** a numerical fit could not place dips at 4, 12 and 23
  together (2.6 dB RMS error, against 2.2 for the falling pitch).
- **Riff 1, more effects:** sends at 0.9 and 1, delay feedback 0.65, and the reverb at 5 s and
  return 1.5. The floor between stabs only rose to -9 to -13 dB, and the reverb is shared by
  every part.
- **Riff 1, a long release with the old gate** (1.2 s): the floor between stabs stayed at -14 to
  -17 dB.
- **Riff 1, detune 2, 3 or 14 cents, or `phaseVariation` 1:** the beat dip in the held stab
  stayed (3.4 to 5.2 dB RMS against bcn, 3.1 without detune).
- **Riff 1, a 1/8 echo** (as `delayDivision` or as tap 2): no better (3.7 to 3.9 dB RMS).
- **Riff 1, sustain 0.25 and decay 0.25 s:** the floor fell too low (4.1 dB RMS).
- **Riff 2, the fifth only in the bars where bcn's notegrid shows it** (58-59, 73-77 and 80-83):
  bcn's first half is 6 to 12 dB under the second in every bar from 69 to 84, so a level per bar
  was replaced by one rule.
- **Riff 2, attack 0.1 s:** a little closer at its step 9 onset, worse at the bar start. Not
  kept, since the onset was not one of the points.

#### Gaps that remain

- **F#2 dips:** the first dip (64th 4) is 5 dB too shallow, and the middle dip is 3 dB too
  shallow at 64ths 12-13. In bars 25-28 the middle dip comes 2 64ths early and the last is 3 dB
  too deep. The beating tone's pitch curve was fitted to bars 93-104.
- **Riff 1:** the bar start (64ths 0-3) is -16 to -18 dB where bcn rises from -14 to -7, and the
  F#7 on step 8 holds 3 to 5 dB too high over 64ths 32-34, where bcn falls.
- **Kick B:** 64th 25 is 8 dB under bcn, where bcn's drums stem has the snare's low end.
- **The bass fifth (C#3)** swells in bcn: it rises to a peak about 500 ms into the bar and falls
  15 dB by 700 ms. Ours is level from 86 ms. New, not one of the points.
- **The 50-90 Hz share** is still 2 to 10 points short of bcn in the kit B sections, except bars
  69-76 (within 1).
- The other gaps are in §25.4.6.

### 31.6 Tuning pass on M17 (28 November 2026)

This pass worked down §25.4.6 on M17 (`m17-915024cc.wasm`, SHA-256 `915024cc…`). The baseline
render matched the recorded one (SHA-256 `04befcc6…`). The final render at 44.1 kHz has SHA-256
`6b52bb97…` and -16.2 dBFS RMS (`render.ts`). bcn is read from its Demucs stems and its mix. Ours
is read from exact channel renders (`demo-stem.ts`): drums 0-5, bass 6, 7, 14 and 15, other
8-13. A 16th or 64th fold is a 10 ms RMS envelope of an FFT band-pass, averaged over the bars.
The "+5 dB" offset in the step folds is the mix's level difference (ours is quieter).

Two findings changed the plan:

- **bcn's snare is soft against a bed.** In a 16th-step fold of the mix, bcn's snare stands only 2
  to 4 dB over the steps between it, at 600 Hz to 10 kHz. Ours stood 8 to 19 dB over them. The
  steps between were 4 to 11 dB short of bcn, and the snare steps 3 to 6 dB loud. bcn's stems sum
  to 3 to 4 dB under its mix at 1.5 to 4 kHz. The mix minus the stems is a broadband bed at
  -30 to -36 dB in the kit B sections, about 10 dB lower with kit A, and almost nothing in bars
  1-4. So the bed is in no stem, and a drums-stem comparison cannot show it.
- **The "noise sweeps" are hits.** bcn's vocals stem holds noise hits at 1.2 to 2.6 kHz (peak
  near 1.85 kHz) on steps 14 and 16, ringing into the next bar's first step. Only a few bars hold
  a burst over the whole bar.

#### What changed

- **Snare:** `toneDecay` 0.1 s, `q` 28 (was 8), `tone1` 215 Hz (200), `bodyHp` 200 Hz (700),
  `decay` 0.4 (0.3) and `gain` 1.1 (2). The channel high-pass is 80 Hz (150), the bell is 560 Hz
  -7 dB at `eqQ` 1.2 (was 1.6 kHz +3 dB), the cutoff 3.5 kHz (5 kHz), and the width 0.03 above
  200 Hz. With `toneDecay` set, a rim's tone output scales with 1/q, so `q` sets the tones' level.
- **Noise bed:** the hiss instrument now covers 800 Hz to 12 kHz (was 2 to 9 kHz) with width
  0.025 (0.2). It plays from bar 5 to the end. Its fader is set per 4 bars (`HISS_DB`) from the
  level of bcn's mix minus its stems at 1.5 to 4 kHz. With kit A and in bars 5-8, a song lane
  high-passes it at 2 kHz, since there bcn's bed is a hiss above 2 kHz at about -40 dB in the
  drums stem. A second song lane gives it width 0.04 in bars 5-24. In bars 77-92, without drums,
  the blocks are set from bcn's 4-11 kHz level, since bcn's bed is dark there.
- **Riff 1:** the chord is `add9`, its 9th 6 dB under the other notes (`chordLevel4` -6). bcn's
  stabs carry G#5 on the F#7 and G5 on the F7, about 13 dB under the top note. The top note's
  channel has no 1.8 kHz boost and a fader of 0.14 (0.25). The chord's channel high-pass is 500 Hz
  (200). A soft F#9 (-5 dB) starts 3 ticks into step 1. Where the F9s play, the step 8 stab is
  held 1.25 steps (2), the soft F9 starts 2 ticks before step 10 at -2 dB (was on step 10 at
  -5 dB), and the F9 on step 12 is held to the middle of step 16 (17).
- **Kick B:** `pitchSettle` -10.5 (-10), so it ends near 71 Hz.
- **Kick A:** `pitchEnv` 18 (10), `pitchDecay` 0.015 (0.02) and `release` 0.12 (0.04). Width 0.04
  above 100 Hz.
- **Clap:** `gain` 1.8 (1.4), cutoff 2.5 kHz (4.5 kHz), width 0.04 above 300 Hz.
- **Bass:** `harmonic2` 0.18 (0.35), `drive` 0.06 and `driveBias` 0.4. Bars 53-60 and 69-80 use a
  new instrument 16, "bass, bright": `harmonics` 0.06, `harmonic2` 0.65, `drive` 0.12,
  `driveBias` 0.4.
- **Bass fifth:** its own instrument 15, with `attack` 0.55 s, `decay` 0.4 and `sustain` 0.03.
  The fader is 0.425 of the bass's (was 0.13).
- **Noise hits:** a new channel 16 plays the texture instrument from per-bar strings
  (`NOISE_HITS`), read from the vocals stem. Each hit rings (`E` 215). Fader 0.24, width 0.1,
  reverb send 0.1.
- The song now has 17 channels, 16 instruments and 5 song lanes.

#### The gaps

| Gap | Measure | bcn | Before | After |
| --- | --- | --- | --- | --- |
| Snare tone decay | snare channel alone, bars 93-104, steps 3 and 11: 400-600 Hz -12 dB at | 100 ms | 40 ms | 100 ms |
| | the same, 150-260 Hz | 120 ms | 50 ms | 100 ms |
| | the same, noise at 0.8-2.5 kHz | 120 ms | 110 ms | 120 ms |
| Snare against the bed | 16th fold of the mix, snare steps minus the rest, 1.5-4 kHz, bars 37-48 / 93-104 / 141-152 | 2.8 / 2.1 / 2.5 dB | 13.9 / 8.6 / 8.1 | 3.9 / 2.8 / 1.5 |
| | the same, 600-1500 Hz, bars 37-48 / 125-136 | 4.1 / 3.5 dB | 19.0 / 17.7 | 4.2 / 4.0 |
| | bed level, 600-1500 Hz, bars 37-48 (with the +5 dB offset) | -31 | -40 | -29 |
| Riff 1 tone | other stem, bars 93-104, largest third-octave gap at 300 Hz-8 kHz | | +9.9 dB (635 Hz) | +3.5 dB |
| | the same, bars 61-68 | | +10.2 dB | +3.7 dB |
| 635 Hz in riff 1 sections | mix third octave, bars 61-68 / 93-104 | -17.9 / -19.1 | -10.7 / -12.3 | -16.8 / -18.2 |
| Riff 1 fold | other 600-2600 Hz per 64th, bars 93-104: 64ths more than 3 dB off, RMS | | 16 of 64, 3.2 dB | 15 of 64, 2.4 dB |
| | 64ths 0-3 | -14 -12 -9 -7 | -16 -18 -18 -18 | -18 -18 -10 -7 |
| | 64ths 32-35 | -8 -11 -10 -6 | -5 -6 -6 -7 | -6 -10 -12 -5 |
| Bass fifth swell | bass 132-146 Hz per 32nd, bars 93-104 | peak at 6, -17 at 8, -27 to -33 from 13 | level to 20 | peak at 5-6, -16 at 8, -28 to -32 from 10 |
| | C#3 on steps 8-11, against the F#2 | -44 dB | -21 | -41 |
| Kit B low end | 63 Hz third octave, bars 61-68 / 93-104 / 141-152 | -18.4 / -20.2 / -17.2 | -21.9 / -21.9 / -21.4 | -19.3 / -19.2 / -18.6 |
| | 50-90 Hz share, bars 37-48 / 61-68 / 93-104 / 141-152 (%) | 37.0 / 37.2 / 37.6 / 34.1 | 30.2 / 27.5 / 32.8 / 28.4 | 33.1 / 31.1 / 36.3 / 31.6 |
| Kit A low mids, bars 9-22 | 150-300 Hz share (%), 159 and 200 Hz third octaves | 4.3, -12.9, -16.1 | 2.4, -19.3, -22.4 | 5.0, -12.7, -17.0 |
| Kit A low mids, bars 53-60 | the same | 8.9, -8.3, -10.8 | 1.6, -19.1, -19.5 | 3.9, -13.5, -14.4 |
| Low mids, bars 77-84 | 159, 200 and 317 Hz third octaves | -9.5, -11.6, -23.3 | -20.2, -18.0, -37.3 | -15.1, -14.1, -32.3 |
| Bass harmonics | F#2's 2nd and 4th, bars 53-60 / 69-76 / 93-104 | -16/-36, -17/-35, -26/-44 | -19/-52 in all | -15/-34, -14/-34, -25/-43 |
| Kick A | pitch at 0 and 20 ms, drums 40-250 Hz, steps 1 and 9 | 231, 137 Hz | 116, 102 Hz | 159, 118 Hz |
| | level at 140, 160 and 180 ms | -8, -18, -32 dB | -19, -49, -71 | -8, -18, -28 |
| Noise hits | 1-4 kHz on steps 14 and 16, bars 94-100 | -21, -19 | -27, -27 | -23, -22 |
| | 16-step RMS gap at 1-4 kHz, bars 94-100 / 116-122 / 123-124 | | 4.0 / 3.9 / 6.4 dB | 1.4 / 1.6 / 2.1 |
| Width | side/mid below 150 Hz, bars 9-22 | -32.1 | -47.3 | -32.5 |
| | side/mid above 5 kHz, bars 5-8 / 61-68 / 93-104 | -24.8 / -34.9 / -33.9 | -16.4 / -29.7 / -29.8 | -27.1 / -33.3 / -32.9 |

The F#2 dips (point 2 of §31.5) and the F#1 attack (point 3) did not change: 3 of 32 and 1 of 12
64ths more than 3 dB off. Riff 2's first half (point 5) is unchanged at 1 of 32.

#### Regression checks

`cmp2.py` on the full mixes (bars as given, `BAR1` one past the last). RMS in dBFS and the third
octaves (40 Hz to 10 kHz, 25 bands) within 5 dB of bcn, before and after. Power shares (%) and
side/mid (dB) as bcn, before and after.

| Bars | RMS bcn / before / after | Within 5 dB | Shares 20-50 / 50-90 / 90-150 / 150-300 | Side/mid <150 / 150-1k / 1-5k / >5k |
| --- | --- | --- | --- | --- |
| 9-22 | -15.8 / -20.3 / -20.2 | 22 / 22 | 0.3/48.9/14.2/4.3, 0.1/52.9/17.2/2.4, 0.0/54.6/14.7/5.0 | -32.1/-23.2/-19.0/-26.2, -47.3/-27.3/-20.7/-24.9, -32.5/-26.0/-20.4/-27.0 |
| 37-48 | -9.8 / -14.4 / -14.4 | 24 / 25 | 3.6/37.0/45.1/4.9, 4.8/30.2/40.8/8.9, 5.3/33.1/44.4/5.2 | -33.3/-26.3/-21.9/-42.0, -34.4/-31.8/-28.8/-30.4, -34.3/-30.6/-30.7/-33.9 |
| 53-60 | -12.0 / -16.4 / -16.3 | 18 / 21 | 1.2/34.3/30.8/8.9, 1.8/40.6/34.8/1.6, 1.7/43.7/36.3/3.9 | -30.6/-17.5/-18.0/-30.3, -34.8/-19.5/-18.7/-22.3, -33.4/-20.8/-19.8/-31.8 |
| 61-68 | -9.6 / -13.7 / -13.8 | 23 / 25 | 11.4/37.2/36.5/4.5, 12.5/27.5/35.6/7.4, 14.3/31.1/39.7/4.9 | -34.5/-21.7/-25.0/-34.9, -35.1/-24.1/-24.1/-29.7, -35.0/-25.0/-24.6/-33.3 |
| 69-76 | -12.2 / -15.9 / -16.1 | 25 / 25 | 2.5/24.9/40.0/11.6, 4.0/25.0/33.6/12.5, 4.7/28.4/38.0/9.5 | -34.1/-20.0/-19.0/-30.8, -34.7/-26.7/-24.4/-29.4, -34.6/-25.1/-23.2/-32.8 |
| 93-104 | -9.6 / -14.3 / -14.4 | 24 / 25 | 2.6/37.6/43.5/4.8, 3.9/32.8/40.4/7.8, 4.3/36.3/44.6/4.4 | -34.3/-23.2/-23.9/-33.9, -34.3/-24.7/-24.4/-29.8, -34.2/-25.5/-25.2/-32.9 |
| 125-136 | -10.6 / -14.5 / -14.6 | 25 / 25 | 5.7/32.2/40.1/7.5, 6.4/30.3/37.4/8.1, 7.1/33.2/40.5/5.0 | -33.9/-30.7/-31.6/-31.6, -34.6/-33.1/-26.9/-29.8, -34.5/-31.1/-27.0/-32.4 |
| 141-152 | -10.8 / -14.7 / -14.9 | 24 / 25 | 5.4/34.1/41.0/5.7, 6.6/28.4/36.8/9.0, 7.2/31.6/40.1/5.9 | -33.7/-31.9/-32.3/-42.4, -34.7/-33.2/-27.1/-30.0, -34.6/-31.0/-26.6/-32.0 |

- **Harmony:** `repet.py` (stab layer) on both other stems over bars 93-108 reads F#7 with G#5 on
  steps 2, 5 and 8, and F7 on 10 and 12, as bcn. Step 1 now reads C#5, E5 and C#6, where bcn reads
  C#5, G#5 and C#6. Riff 2 (bars 69-84) is unchanged.
- **Moved away by more than 1 dB:**
  - Bars 9-22: the 31, 40 and 50 Hz third octaves fall 6 to 7 dB, to 4 to 12 dB under bcn. Kick
    A's hard cut at the end of its gate made this splatter, and the longer release removes it.
    These bands are 24 to 41 dB under the main band. The 50-90 Hz share goes from 52.9 to 54.6%
    (bcn 48.9).
  - The kit B sections: the 159 and 252 Hz third octaves fall 1.1 to 2.6 dB, and 400 Hz 2.1 to
    3.1 dB in bars 61-68 and 93-104, from the softer snare. The 150-300 Hz share moves from 3 to 4
    points over bcn to within 0.5, except bars 69-76 (9.5% against 11.6%) and 125-136 (5.0%
    against 7.5%).
  - The riff and texture sections: the time-averaged third octaves at 1.2 to 3.2 kHz fall 1.5 to
    3 dB, to 1 to 3 dB under bcn, while the step fold matches. The snare's peaks had filled them.
  - Bars 53-60: 317 Hz to 2 kHz fall 1.9 to 3.2 dB (bcn is over both readings).
  - Side/mid: 1-5 kHz in bars 37-48 goes from -29.1 to -30.9 dB (bcn -23.7). 150 Hz-1 kHz in bars
    61-68 and 93-104 is 0.8 to 0.9 dB narrower.
  - `arrdiff.py`: bars 49-56 at 250-600 Hz and 1.5-4 kHz go 2 to 3 dB under bcn (were 0 to
    -2). Elsewhere every 4-bar block stays within 4 dB of bcn in every band, and most blocks move
    towards it.

#### Tried and reverted

- **Snare, `toneDecay` 0.08 at `q` 8:** the tones were 11 to 23 dB too loud in the 120 ms after a
  hit. The `noise` parameter hardly changes the tone level: the 0.3 click excites the tones.
- **Snare, longer `decay` (0.5 to 0.8):** the 150-260 Hz tone fell 12 dB at 120 to 150 ms, and
  the noise tail at 150 ms.
- **Snare, `tone2` 450 Hz:** it moved energy into the 400 Hz band and left 504 Hz as it was.
- **Snare, a narrow bell at 520 Hz (Q 4) with less drive:** 504 Hz fell only 1 dB, and 635 Hz to
  1.6 kHz rose 3 dB.
- **Kick A knock:** `knockHz` cannot go below 200 Hz, and a knock at 200 Hz took 2 to 3 dB off
  the 159 Hz band.
- **Kick A without the longer release:** 31-50 Hz stayed, but the tail fell 19 dB at 140 ms where
  bcn falls 8.
- **Riff 1, `noise` 0.6:** no change above 300 Hz. The noise is about 30 dB under the saws.
- **Riff 1, a lower cutoff by patch:** the song lane writes the cutoff, so it had no effect.
- **Riff 1, the chord 3 dB up and the top 3 dB down:** 317 to 504 Hz rose 3 dB away from bcn.
- **Riff 1, the soft F#9 on the beat:** it rose and fell the wrong way (-10 -8 -10 -13 over
  64ths 0-3, against -14 -12 -9 -7).
- **Riff 1, a shorter step 8 stab alone:** 64th 35 fell to -14 dB where bcn rises to -6.
- **Return widths:** reverb and delay width above 300 Hz at 0.4 and 0.6 narrowed 150 Hz to 5 kHz
  by 1.5 to 3.5 dB in every section. With the split at 4.5 kHz, nothing moved by more than 1.3 dB.
- **Bass fifth, `attack` 0.4 s:** the peak came 170 ms early.
- **Bright bass, `drive` 0.3 to 0.7:** the 3rd harmonic at -14 to -17 dB and the 4th at -14 to
  -25 dB (bcn -30 and -36).
- **Clap, high-pass 120 Hz and `bodyHp` 200 Hz:** the clap has almost nothing below 250 Hz, so the
  159-200 Hz gap in bars 53-60 did not move.
- **Noise bed from 600 Hz:** the 600-1500 Hz bed was 3 dB high in bars 37-48. From 1 kHz, 317 Hz
  fell 1.2 dB and the bed was 2 dB low in bars 125-152. 800 Hz is kept.
- **Noise hits at width 0.3 and reverb 0.3:** side/mid at 1-5 kHz in bars 93-104 went to -21.0 dB
  (bcn -23.5), and above 5 kHz to -26.5 (bcn -33.4).
- **The hiss width lane in bars 53-60 too:** above 5 kHz went to -26.7 dB (bcn -31.2).

#### Gaps that remain

- **Bars 53-60, 150-300 Hz:** 3.9% against 8.9%, with 159 and 200 Hz 4 to 5 dB short. bcn's bass
  stem holds sustained energy at 150 to 220 Hz here beyond the bass's 2nd harmonic. E2's 2nd is
  -10 dB in bcn and -14 dB here.
- **Bars 77-84, low mids:** 159, 200 and 317 Hz are 2.5 to 9 dB short. bcn's other stem holds F3,
  E3 and E4 here.
- **The F#2 dips, the riff 1 bar start (64ths 0-1, 4 to 6 dB low) and kit A's 31-50 Hz** remain as
  above.
- **Width:** 1-5 kHz in bars 37-48 is 7 dB narrow, and above 5 kHz the kit B sections are 6 to
  10 dB wide in bars 37-48, 69-76 and 141-152. The snare's reverb return gives most of the side
  above 5 kHz.
- **Time-averaged 1.2-3.2 kHz** in the riff and texture sections is 1 to 3 dB under bcn.
- The demo test `demos.test.ts` checks the blob length with 16 channels. With 17 it fails until
  the test passes `s.channels.length`.
- The gaps are listed in §25.4.6.

### 31.7 Tuning pass: riff 1's tuning and voicing, the low synth and the hiss (28 November 2026)

The user said that the high riffs (channels 10 and 11 in the app, riff 1's top and chord) need
refining, and that the low synth (channel 14) needs tuning. All renders are on M17
(`m17-915024cc.wasm`). The baseline render, with the hiss change below already in the module, has
SHA-256 `dc40a540…` and -16.3 dBFS RMS. It differs from §31.6's render only by the hiss. The final
render at 44.1 kHz has SHA-256 `0cce5cb8…` and -16.3 dBFS RMS (`render.ts`).

bcn is read from its Demucs stems and its mix. Ours is read from exact channel renders
(`demo-stem.ts`, channels counted from 0): riff 1 is channels 9, 10 and 13 (13 now carries riff
1's root), the low synth channel 13, other 8-13. Two readings are used:

- **Lines per hit step:** a Hann window of one 16th (172 ms) from the hit, power averaged over
  bars 93-104 (for the F9 hits, the 9 bars that have them), zero-padded to 131072 points. For each
  semitone, the strongest local maximum within 50 cents, with parabolic interpolation, in dB
  against the top note.
- **Notes per 16th:** the power within 40 cents of each note in a Hann window of one 16th,
  averaged over the bars given. bcn's other stem is read 4 dB down, its offset against our mix in
  these bars.

#### The hiss

The hiss is now one level per section (`HISS_SECTIONS`), matched to bcn's noise floor at 5 to 9
kHz: the 10th percentile of 10 ms frames per 4 bars, in dB against the block's RMS, in each mix.
bcn's floor is steady within a section. Before, ours varied by about 6 dB per 4 bars in bars
93-156 and sat 12 to 15 dB too loud with kit A.

| Bars | bcn | Before | After |
| --- | --- | --- | --- |
| 5-8 | -29.6 | -15.4 | -28.6 |
| 9-24 (kit A) | -36.3 to -38.7 | -22.1 to -25.3 | -35.0 to -37.7 |
| 25-28 | -43.1 | -32.7 | -44.3 |
| 37-52 | -23.4 to -26.9 | -18.0 to -23.6 | -25.7 to -25.9 |
| 53-56 (kit A) | -37.5 | -25.1 | -36.2 |
| 61-76 | -22.3 to -26.7 | -17.5 to -23.5 | -20.0 to -26.2 |
| 81-84 | -32.3 | -19.1 | -29.6 |
| 85-92 (breakdown) | -51.6, -53.4 | -32.3, -22.8 | -47.1, -45.9 |
| 97-152 | -21.8 to -24.0 | -20.1 to -26.1 | -22.6 to -24.2 |

Every block is now within 1 to 3 dB of bcn, except the breakdown (4 to 8 dB over, against 20 to
30 before).

#### What the points were

- **Riff 1's tuning:** real. bcn's top note (E5, or Eb5 in the F7) is 25 cents flat and its chord
  tones about 10 cents sharp (A#4 -6 to +1, C#5 +16 to +21, F#5 +4 to +12, F#4 +22 to +27, A4
  +2, C5 +19). Ours had every line 20 cents flat, so the chord sat 30 cents flat of bcn's.
- **Riff 1's extra lines:** real. The 9th (G#5, and G5 in the F9) was 5 to 9 dB over bcn's, and
  C#6 (C6 in the F9) 11 to 13 dB over: the root's 3rd harmonic and the 5th's 2nd meet there,
  through the chord's high-pass and bell. The 5th was 4 dB over. The A4 and G5 lines in the
  averaged reading are the F9's 3rd and 9th. bcn's root's octave (F#5, F5) was up to 3 dB louder
  than ours, and any cut of the root took ours further down.
- **The low synth:** real, but not by an octave everywhere. Some of the lines in bcn's other stem
  belong to other parts: F2 +44 and F#2 +37 in bars 69-76 are the bass's two beating tones (§31.5,
  89.6 to 95.9 Hz), and F#4 is riff 2's root. bcn's F#2 in bars 29-32 is the bass's tail in bar
  29 and the low synth's own F#2 after it. What is left:
  - Under riff 2 (bars 27-28, 57-59, 69-84 and 109-114), bcn's strongest low line is A2 on steps
    9 to 12, with F#3 and C#4, and C#3 about 10 dB under A2: an F#m with A2 in the bass. On steps
    14 to 16 it holds Am (A2 and C3, with E3) about 8 dB under. Ours played F#3, A3 and C#4, and
    nothing on 14 to 16.
  - In the build, bcn's low synth plays the bass line as F#2, F#3 and C#4 (F#2 within about 5 dB
    of F#3, C#4 4 to 10 dB under it), loud in bars 29 and 35-36 and 14 to 25 dB quieter in bars
    30-34. In bars 29-31 riff 2's layer (A2 on steps 9 to 12) takes over from step 9. Ours played
    F#3 alone at levels set from a 30-120 Hz band, 6 to 20 dB too loud in bars 30-34.
  - bcn's low synth is detuned: its lines split about 20 cents each side (a pitch track in bars
    35-36), as riff 2's sound does.

#### What changed

- **Instruments:** the low synth now plays riff 2's instrument through a channel low-pass at
  450 Hz (resonance 0.1), as its old instrument's filter was. Its fader is 0.24 (0.3) for riff 2's
  louder gain. That freed slot 13 for riff 1's top note, so the top and the chord each have their
  own tuning.
- **Riff 1 top (channel 9):** its own instrument, tuned -0.25 semitones (was -0.2). On the soft
  F9 before step 10 it is 14 dB under the chord, which there is 4 dB louder than before (+2 dB,
  was -2): in bcn's soft F9 the top is 8 dB under the 5th.
- **Riff 1 chord (channel 10):** tuned +0.1 (was -0.2). The add9 is in its first inversion (A#4,
  C#5, F#5 and G#5), with the root's octave at -10 dB, the 5th at -4 and the 9th at -13 (was
  -6), against the 3rd. Spread 0.3 (0.2). The channel's bell is 2.2 kHz +12 dB (1.8 kHz +6) and
  its fader 0.115 (0.1).
- **Riff 1 root:** F#4 (F4 in the F9) on the low synth's channel, 4 dB under the stab, with the
  chord's instrument and tuning. The channel's low-pass removes its harmonics. Where the low synth
  plays riff 2's layer, from step 9, the root is left out.
- **Low synth (channel 13):**
  - Bars 1-24: unchanged notes.
  - The build: the bass line as a spread fifth (F#2, F#3 and C#4, and F2 and E2 likewise), from
    step 2 of bar 29 (was step 5). Levels per bar from bcn's F#3: 29 -7, 30 -28, 31 -32, 32 -22,
    33 -31, 34 -25, 35 -9 and 36 -6 dB (were -3, -6, -12, -12, -20, -17, -11 and -8). The F2 and
    E2 notes are 4 dB louder. In bars 29-31 the bass line stops at step 8 and riff 2's layer
    plays from step 9.
  - Under riff 2: F#m first inversion, spread (A2, F#3 and C#4), on steps 9 to 13 at riff 2's
    level -8 dB (was F#3, A3 and C#4 at -16), then Am (A2, C3 and E3) 8 dB under to the next
    bar. In the breakdown (bars 85-91) the F#m keeps F#2, A2 and C#3, at riff 2's level -7 dB
    (was -6).

#### Riff 1's lines

dB against the top note, at steps 2 / 5 / 8 (the F#7) and step 12 (the F7, 9 bars). bcn's cents
are given per line. Before, every line of ours read -18 to -22 cents. After, the chord's lines
read +9 to +12 cents and the top -25.

| Line | bcn cents | bcn | Before | After |
| --- | --- | --- | --- | --- |
| F#4 (root) | +22 to +27 | -21.1 / -12.4 / -7.5 | -10.0 / -10.2 / -10.5 | -13.4 / -14.9 / -14.9 |
| A#4 (3rd) | -6 to +1 | -11.3 / -4.1 / -3.2 | -6.7 / -6.4 / -6.5 | -5.5 / -4.1 / -3.8 |
| C#5 (5th) | +16 to +21 | -12.8 / -8.1 / -8.9 | -4.3 / -4.1 / -4.1 | -6.6 / -6.4 / -6.2 |
| E5 (top) | -25 to -26 | 0 | 0 | 0 |
| F#5 (octave) | +4 to +12 | -11.8 / -13.6 / -10.5 | -13.2 / -13.7 / -13.7 | -11.0 / -10.4 / -10.3 |
| G#5 (9th) | -12 to -15 | -12.9 / -12.4 / -16.3 | -7.1 / -7.0 / -7.0 | -12.4 / -11.8 / -11.6 |
| A#5 | -14 to -23 | -11.8 / -12.9 / -10.4 | -13.1 / -12.6 / -12.9 | -9.8 / -9.9 / -9.9 |
| C#6 | -17 to +3 | -17.9 / -15.7 / -16.3 | -5.2 / -4.7 / -4.9 | -13.5 / -13.0 / -13.0 |
| F4 (root), step 12 | +24 | -12.5 | -9.5 | -13.1 |
| A4 (3rd), step 12 | +2 | -5.1 | -6.4 | -5.4 |
| C5 (5th), step 12 | +19 | -6.9 | -4.9 | -5.8 |
| F5 (octave), step 12 | +12 | -11.9 | -12.9 | -10.6 |
| G5 (9th), step 12 | +14 | -15.2 | -6.8 | -12.5 |
| A5, step 12 | -16 | -12.9 | -12.1 | -10.4 |
| C6, step 12 | +21 | -17.0 | -4.2 | -12.8 |

At step 10 (the soft F9), against the 5th (C5, bcn's loudest line there): the top (Eb5) bcn -7.9,
before +5.3, after -6.6. The root's octave (F5) bcn -3.9, before -8.4, after -4.6. The 3rd (A4)
bcn -8.3, before -1.6, after +1.1.

The averaged reading over bars 93-104 (a 65536-point Hann FFT, the 8 strongest lines at 300 Hz
to 1 kHz) now gives A4 +9 cents (-6.2 dB), A#4 +12 (-4.8), C5 +10 (-8.9), C#5 +12 (-6.8), D#5
-25 (-5.3), E5 -27 (0), F#5 +9 (-11.2) and A#5 +9 (-11.4). G5 and G#5 are no longer among them.
Bars 61-68 read the same.

- **Envelope:** the 600-2600 Hz fold per 64th in bars 93-104 has 8 of 64 64ths more than 3 dB from
  bcn (15 before), 2.0 dB RMS (2.4). 64ths 0-1 read -16 and -17 (bcn -14 and -12, before -18 and
  -18). The tail after riff 1's sections (bar 69, steps 1 to 8) is -7 to -8 dB against the riff's
  peak, as before (bcn -6 to -10).
- **The other stem's third octaves, 300 Hz to 8 kHz,** each against its own 300-5000 Hz power:
  2.1, 2.4, 4.5 and 2.5 dB RMS from bcn in bars 93-104, 61-68, 53-60 and 115-124 (2.0, 2.4, 4.5
  and 2.4 before). 2 to 4 kHz moved 1 to 3 dB towards bcn. 800 Hz and 1 kHz moved 2.5 to 3 dB
  further from it, where bcn's band is broadband rather than lines, and 317 Hz 1 to 2.4 dB.

#### The low synth

Notes per 16th, as levels (dB). bcn's other stem is read 4 dB down.

| Where | Measure | bcn | Before | After |
| --- | --- | --- | --- | --- |
| Build, F#3 on steps 2-8 | bars 29 / 30 / 31 / 32 | 36.4 / 18.1 / 11.1 / 21.9 | 38.8 / 37.3 / 31.5 / 31.4 | 37.8 / 18.2 / 10.2 / 22.1 |
| | bars 33 / 34 / 35 / 36 | 16.6 / 20.6 / 36.1 / 38.7 | 23.2 / 26.5 / 32.4 / 35.4 | 17.2 / 20.3 / 34.7 / 39.3 |
| Build, F#2 on steps 2-8 | bars 30 / 32 / 35 / 36 | 12.4 / 24.3 / 28.8 / 36.7 | none (under -50) | 13.0 / 18.6 / 31.7 / 34.6 |
| Build, C#4 on steps 2-8 | bars 29 / 32 / 35 / 36 | 28.3 / 15.9 / 36.3 / 32.4 | none (under -25) | 35.3 / 20.5 / 32.5 / 36.3 |
| Build, A2 on steps 9-12 | bars 29 / 30 / 31 | 34.0 / 32.9 / 26.0 | none (under -28) | 34.4 / 34.3 / 25.6 |
| Under riff 2, bars 77-84, mix | A2, F#3, C#4 on steps 9-13 | 37, 44, 34 | 11, 39, 27 | 33, 40, 34 |
| | A2, C3 on steps 14-16 | 28, 30 | 5, -6 | 25, 25 |
| Breakdown, bars 85-91, mix | F#2, A2, C#3, F#3 on steps 9-13 | 31, 37, 27, 34 | 34, 36, 37, 31 | 35, 35, 36, 29 |
| | A2, C3 on steps 14-16 | 28, 30 | 11, 5 | 27, 27 |
| Bars 1-8 | the low synth's notes, mean level | | | within about 1 dB of before |

In bars 1-8 the low synth's notes keep their level, but they now beat slowly (riff 2's detune),
so single 16ths move by up to 5 dB. With the pad, the mix is within 7 dB of bcn at every note but
F#2 (bcn's is 12 dB under the others, ours is absent), as before.

The averaged lines (60-400 Hz) of channel 13 in bars 29-32 now read F#2 (-5.1 dB), A2 (-2.0), F#3
(0), C#4 (-3.0) and A3 (-9.0), where bcn's other stem reads F#2 -3.0, A2 0, F#3 -0.5 and C#4 -5.5
(and F3 +29 cents, the lower of F#3's detuned pair). In bars 69-76 they read A2 (0), F#3 (-1.7),
C#4 (-1.5), A3 (-7.9), C3 (-10.7) and E3 (-11.1). The cents read 20 to 30 off the note, from riff
2's two oscillators 25 cents each side.

`repet.py` (stab layer) over bars 69-84 now reads A2 under riff 2's F#m7 on steps 10 and 12, as
bcn, with the same F#m7 on 9-13, Am on 14-16 and F#3 and C#4 on 1-8 as before.

#### Regression checks

`cmp2.py` on the full mixes. RMS in dBFS and the third octaves (40 Hz to 10 kHz) within 5 dB of
bcn, before and after. Shares (%) and side/mid (dB) as bcn, before and after.

| Bars | RMS bcn / before / after | Within 5 dB | Shares 20-50 / 50-90 / 90-150 / 150-300 | Side/mid <150 / 150-1k / 1-5k / >5k |
| --- | --- | --- | --- | --- |
| 9-22 | -15.8 / -20.2 / -20.2 | 21 / 21 | 0.3/48.8/14.3/4.3, 0.0/55.0/15.0/5.1, unchanged | -32.1/-23.1/-19.0/-25.9, -32.5/-26.0/-20.3/-26.8, unchanged |
| 29-36 | -19.3 / -24.4 / -24.3 | 24 / 26 | | |
| 37-48 | -9.8 / -14.6 / -14.6 | 26 / 26 | 3.7/36.5/45.4/5.0, 5.7/33.8/46.6/5.6, unchanged | -33.3/-30.4/-23.7/-43.2, -34.4/-31.0/-29.9/-33.4, unchanged |
| 53-60 | -11.5 / -15.9 / -15.8 | 19 / 20 | 1.2/35.6/32.0/9.2, 1.8/45.1/37.4/4.0, 1.7/44.6/37.2/4.1 | -30.7/-17.8/-18.3/-31.2, -33.4/-21.0/-19.1/-27.7, -33.3/-21.4/-18.5/-27.0 |
| 61-68 | -9.6 / -13.9 / -13.8 | 26 / 26 | 11.4/37.5/36.4/4.5, 14.5/32.0/40.1/5.1, 14.4/31.9/40.0/5.1 | -34.3/-21.3/-24.4/-34.5, -35.0/-24.9/-23.6/-32.7, -35.0/-25.5/-22.2/-32.3 |
| 69-76 | -11.8 / -15.7 / -15.7 | 26 / 26 | 2.6/25.9/41.4/11.9, 5.0/29.4/39.5/9.6, 4.9/29.3/39.5/9.7 | -34.7/-20.8/-23.5/-42.5, -34.5/-25.2/-22.8/-32.3, -34.3/-25.1/-22.8/-32.3 |
| 77-84 | -13.0 / -16.8 / -16.8 | 23 / 23 | | |
| 85-91 | -22.4 / -25.4 / -25.4 | 17 / 17 | | |
| 93-104 | -9.6 / -14.4 / -14.4 | 26 / 26 | 2.6/37.3/43.8/4.8, 4.4/36.2/45.4/4.5, 4.4/36.1/45.2/4.5 | -34.3/-22.8/-23.5/-33.4, -34.3/-25.5/-24.8/-32.6, -34.3/-25.8/-23.2/-32.4 |
| 125-136 | -10.5 / -14.6 / -14.6 | 25 / 25 | 4.9/32.4/41.2/7.5, 6.3/33.4/42.1/5.0, 6.3/33.3/42.1/5.0 | unchanged |
| 141-152 | -10.5 / -14.6 / -14.6 | 25 / 25 | 5.3/34.5/41.5/5.5, 7.2/32.3/41.3/5.6, unchanged | unchanged |

- **Third octaves:** in bars 53-68, 1.2 to 2.5 kHz rise 1.1 to 1.6 dB towards bcn. In bars 77-84,
  200, 252 and 317 Hz rise 0.9, 1.4 and 3.7 dB towards bcn (-13.3, -18.3 and -29.1 against
  -11.6, -17.3 and -23.4), from the low synth's A2 and Am. In the breakdown, 159 Hz rises from
  -22.4 to -16.9 (bcn -17.6). In the build, 252 Hz goes from -10.7 to -6.8 (bcn -6.9).
- **Moved away by more than 1 dB:**
  - 1 kHz in bars 53-60 and 61-68: -1.1 and -1.3 dB (to 5.0 and 1.7 dB under bcn). The C#6 and
    G#5 lines are now at bcn's level, and bcn's band there is broadband.
  - Side/mid at 1-5 kHz in bars 61-68: -22.2 dB (was -23.6, bcn -24.4), from the chord's spread.
    It moves towards bcn in bars 53-60, 93-104 and 115-124.
  - The breakdown: 200 and 252 Hz fall 1.5 and 2.6 dB (to 2.1 and 4.5 dB under bcn).
  - `arrdiff.py` (with the baseline's offset): bars 1-8 at 30-90 Hz go from -21 to -24 dB. Ours
    there is 20 to 35 dB under bcn's broadband rumble either way. No other 4-bar block moves by
    more than 1 dB in any band.
- **Harmony:** `repet.py` on both other stems over bars 93-108 reads F#7 on steps 2, 5 and 8 (with
  F#5 and A#5, as bcn) and F7 on 10 and 12. Bars 69-84 read as above.

#### Tried and reverted

- **The chord from its root** (add9 with the root at -4 dB and the octave left to the root's 2nd
  harmonic): the root's octave stayed 5 dB short of bcn and C#6 (C6) 8 to 10 dB over.
- **The same with saw only** (`oscMix` 0): the fundamentals fell about 2 dB against the harmonics.
- **The first inversion without a root:** the 317 Hz third octave of the other stem fell to 21 dB
  under bcn's, as F4 and F#4 were gone.
- **The root at -10 dB** on the low synth's channel: F#4 and F4 6 dB under bcn's.
- **The soft F9's top at -15 dB with the chord at -2 dB:** the 600-2600 Hz fold fell 3 dB under
  bcn at 64ths 36-39.
- **The top note's release at 0.15 s:** E5 at step 10 moved by 0.3 dB. It is the reverb.
- **Riff 1's `noise` at 1,** with and without a resonant 2 kHz filter on the chord: 1.2-3.2 kHz
  rose by 0 to 2 dB.
- **The chord's bell at 1.8 kHz +9 dB,** with a 400 Hz high-pass, and narrower bells (Q 1.5 and
  2.5 at 2-2.2 kHz +12), and a 3 kHz filter on the chord: no better in the third octaves, and the
  narrow bells put the root's octave and the 3rd's 2nd harmonic 3 to 5 dB under bcn.
- **Riff 1's sends for the root,** a song lane giving the low synth's channel delay 0.4 and reverb
  0.6 in riff 1 bars: side/mid did not move.
- **Chord spread 0.4:** side/mid at 1-5 kHz in bars 61-68 went 1.4 dB further from bcn. 0.25
  narrowed 150 Hz to 1 kHz again. 0.3 is kept.
- **The low synth under riff 2 at riff 2's level -20 dB:** A2 12 dB under bcn's.
- **The new F#m (A2, F#3 and C#4) in the breakdown as well:** the 30-90 Hz band of bars 85-92 fell
  24 to 29 dB, with F#2 gone.

#### Gaps that remain

- **Riff 1's upper band:** bcn's 1.2-3.2 kHz is dense and noisy at every semitone, ours is the
  riff's harmonics. The stab's `noise` hardly changes it.
- **Riff 1's soft F9 (step 10):** its 3rd (A4) is 9 dB over bcn's against the 5th, and E5 from
  the step 8 stab's reverb stays at the top's level, where bcn has none.
- **Riff 1's root at step 8** reads -15 dB against bcn's -7.5 (bcn's root varies from -7.5 to -21
  by step).
- **The low synth in the breakdown:** F#2 and C#3 at A2's level, where bcn has them 6 and 10 dB
  under. No chord type gives F#2, A2 and F#3 without C#3, and chord levels on riff 2's instrument
  would change riff 2.
- **The low synth in the build:** no C#3 (bcn 7 dB under F#3). F3 and E3 in bars 33-35 are 2 to 9
  dB under bcn, and E3 in bar 36 12 dB over.
- **Bars 53-68 at 1 kHz** and **the riff 1 bar start** remain as above.
- The other gaps are in §25.4.6.

### 31.8 Low synth's own instruments (29 November 2026)

M19 (§34) lifted the 16-instrument limit, so the low synth has its own instruments again (the user
asked for them back). Renders are on M19 (`m19-2d919050.wasm`). Slot 17 is the low synth, a copy of
riff 2's instrument, as the sound and tuning of §31.7 were measured. Slot 18 is the same sound for
the breakdown, with chord levels and song chord 0, "low F#m" (F#2, A2, C#3, F#3, A3 and C#4 at -4,
0, -9, -3, -4 and -2 dB). §31.7 left the breakdown's F#2 and C#3 at A2's level, because chord levels
on riff 2's instrument would change riff 2. M18's song chords give the F#2, A2, F#3 set.

Note levels (dB) in the mix, bars 85-91, steps 9 to 13:

| Note | bcn | Before | After |
| --- | --- | --- | --- |
| F#2 | 31 | 35 | 31 |
| A2 | 37 | 35 | 35 |
| C#3 | 27 | 36 | 27 |
| F#3 | 34 | 29 | 33 |
| A3 | 34 | 29 | 34 |
| C#4 | 34 | 31 | 34 |

- **Third octaves** in bars 85-91, bcn / before / after: 100 Hz -7.5 / -5.4 / -7.0, 126 Hz -12.9 /
  -7.6 / -13.4, 159 Hz -17.6 / -16.9 / -18.4, 200 Hz -9.9 / -12.0 / -7.3, 252 Hz -8.9 / -13.4 /
  -10.5, 317 Hz -11.6 / -18.2 / -18.4.
- **Regression:** the mixes' RMS and shares below 300 Hz in bars 9-22, 37-48, 53-76, 93-104, 125-136
  and 141-152 are within 0.1 dB and 0.1 points of §31.7. The low synth's random seed depends on its
  slot, so in the build F#3 on steps 2 to 8 moves by up to 5 dB in single bars. `arrdiff.py` (base
  offset) at 30-90 Hz: bar 85 block -1 to -5 dB (away), bar 89 block +5 to +1 dB (towards bcn).
- **Remaining:** the breakdown's 30-80 Hz rumble, A3 in the Am (steps 14-16) 9 dB under, and 317 Hz.

### 31.9 Low mids, step timing, the breakdown's Am and riff 1's noise (29 November 2026)

All renders are on M19 (`m19-2d919050.wasm`). The baseline at 44.1 kHz matches §31.8's render byte
for byte (SHA-256 `135a6416…`, -16.3 dBFS RMS). The final render has SHA-256 `d96786ed…`, -16.4 dBFS
RMS and a -2.2 dBFS peak. Readings are as in §31.7 (`cmp2.py`, `ncmp.py`, `arrdiff.py`, exact
channel renders). `t1b.py`, `t1c.py`, `t1h.py` and `t4a.py` in
`~/.cache/dub-techno-sep/work/m19-passes/salt-lantern/` are new.

#### The source of the low mids

The steady 150-220 Hz in bars 53-60 is the bass's own 2nd harmonic (F#3, F3 and E3), louder than in
the kit B sections.

- **One oscillator:** its phase is locked to twice the fundamental's (coherence 0.7 to 0.9 in the
  bass stem on the F#2 and the F2), at about -120 degrees in all three such sections, and -20 or +70
  degrees elsewhere.
- **Pitch and envelope:** F#3, F3 and E3, 5 to 18 cents flat as the bass is. The level moves in 8ths,
  by 5 to 9 dB, the same in every bar (within 2 dB over six sections).
- **Stereo:** mono (side 35 dB or more under mid in the bass stem).
- **Not a Demucs artefact:** the mix without the drums agrees with the bass stem within 2 to 3 dB in
  bars 53-57, with the same cents.
- **Filter sweeps:** in bars 49-50, 57-59, 73-74 and 81 the fundamental falls by 10 to 30 dB and the
  harmonic rises by 2 to 5 dB and goes on (bars 50 and 58) after the bass seems to stop. Demucs drops
  it there: in bar 58 the mix stands 6 to 10 dB over its stems. It was read from the mix without the
  drums.
- The same sound plays in bars 69-72, 77-80, 105-108 and 125-132, which also gives most of the bars
  77-84 gap. "F3 and E4 in the other stem" was the bass's 2nd harmonic in the sweep of bar 81, and
  its 4th harmonic (F4 and E4) with the Am's E4.

#### What changed

- **Bass octave** (channel 18 in the app, slot 19): a sine on F#3, F3 and E3 with one level per 16th,
  one row for the steady bars and one for each sweep bar, and the bass's 4th harmonic under it. With kit B its F#3 is 2.5 dB
  lower than bcn's stem, as our snare and kick fill 200 Hz more.
- **The bass falls to F2 on step 11, not step 12.** Both harmonics read F2 in the last three quarters
  of step 11 in 78 of 83 bars, in the bass stem and in the mix. The bass line, the fifth and the
  low synth in the build follow. The bass fader was then read again per 16th: the 16ths that start
  F2 and E2 are 2 dB lower, steps 6 and 7 are 1.8 dB higher, and the bright sections are 1 to 2 dB
  lower on every note.
- **The step 11 F2 starts a quarter of a 16th late** (`micro` 24, on the bass and its octave). A finer
  pitch track, per quarter of a 16th over bars 37-48 and 61-84, has bcn cross from F#2 to F2 between
  11.25 and 11.5, in its bass stem and its mix. On the step ours crossed before 11.25, and with
  `micro` 24 it crosses with bcn. The E2 on step 15 is on the grid in both. The mean third-octave
  error (40 Hz to 5 kHz) moves by 0.08 dB at most per section, both ways. It was added after the
  other results below were read on render `992be66a…`.
- **Riff 2's Am starts on step 13, not step 14** (F#m7 on 9 to 12). bcn's F#3 falls at the start
  of step 13 in three sections. The low synth's Am moves with it.
- **Low synth's Am:** song chord 1 (A2, C3, E3, A3, C4 and E4) on slot 20, with levels of its own.
- **Riff 1's noise** (channel 19, slot 21): an atmos voice struck with riff 1's hits, with the
  stab's envelope and sends, 800 Hz to 3.2 kHz and a 24 dB/oct low-pass at 3.5 kHz. The chord's bell
  is 7 dB (was 12) and its fader 0.127 (0.115).
- **Width and 200 Hz:** channel width at 250 Hz to 1 kHz on riff 1 (0.15) and riff 2 (0.18), a trace
  on kit B's kick, and the snare's 208 Hz tone 2 dB down. Riff 2 is 0.8 dB lower without riff 1.

#### Results

| Area | bcn | Before | After |
| --- | --- | --- | --- |
| Bars 53-60, 150-300 Hz share | 9.2% | 4.1% | 9.5% |
| Bars 53-60, 159 / 200 Hz | -8.3 / -10.8 | -13.5 / -14.2 | -9.0 / -10.3 |
| Bars 53-56, 150-300 Hz share | 6.0% | 4.1% | 5.4% |
| Bars 57-60, 150-300 Hz share | 16.4% | 4.1% | 21.2% |
| Bars 77-84, 159 / 200 / 317 Hz | -9.5 / -11.6 / -23.4 | -15.1 / -13.3 / -29.4 | -10.3 / -10.8 / -23.9 |
| Breakdown Am, A2 C3 E3 A3 C4 E4 | 28 30 24 27 29 31 | 27 27 28 19 22 22 | 29 31 27 28 30 31 |
| Breakdown, 252 / 317 Hz | -8.9 / -11.6 | -10.5 / -18.4 | -9.4 / -13.1 |
| F2 or lower on step 11 | 78 of 83 bars | 2 of 83 | 83 of 83 |
| Side/mid 150 Hz-1 kHz, bars 53-60 / 77-84 / 85-91 | -17.8 / -18.2 / -15.6 | -21.4 / -20.9 / -19.3 | -20.5 / -18.2 / -15.7 |

**Riff 1's upper band is real, and is in the mix.** At 1.2-3.2 kHz, Hann windows of one 16th give the
total and a noise floor (the 30th percentile of the bins, corrected for noise). With kit A (bars
53-56, steps 2 / 5 / 8 / 12) bcn's other stem reads 13 / 14 / 10 / 12 in total and 13 / 14 / 10 / 11 as
floor, and its mix 18 / 17 / 15 / 17 and 18 / 18 / 15 / 17. On step 9 the mix's floor falls to 9.
Ours read 14 / 14 / 14 / 13 and -5 / -3 / 0 / -1, so the level was right and all of it was lines.
Ours is now 13 / 13 / 14 / 12 and 10 / 11 / 11 / 10, and in bars 61-68 11 / 11 / 11 / 10 against a bcn
mix of 17 / 18 / 16 / 16 (our mix is about 4 dB under bcn's). The row closes without engine work.
Retriggers keep the envelope, but the gates let it fall enough between stabs (7 to 8 dB).

#### Regression checks

- **Riff 1:** cents within 3. The 3rd and the 5th within 0.2 dB on the F#7 hits. F#5 and A#5 move by up to
  1.3 dB, and C#6 from -12.1 / -13.3 / -12.2 to -14.5 / -12.7 / -14.1 (bcn -17.9 / -15.7 / -16.3). The
  600-2600 Hz fold has 10 of 64 64ths over 3 dB (8 before), both at 2.0 dB RMS.
- **Hiss floor:** bars 53-56 go from -36.1 to -35.1 (bcn -37.5). The blocks at bars 69, 105, 125
  and 129 rise 0.8 to 1.0 dB, towards bcn (the bass is lower there). The rest move by 0.7 dB or less.
- **Third octaves within 5 dB of bcn:** the same or more in every section but 29-36 (25 to 24). 53-60
  go from 20 to 22, 77-84 from 23 to 25.
- **Shares below 300 Hz in bars 37-48, 69-76 and 125-136:** 5.6/36.4/45.1/4.5 (bcn 3.7/36.5/45.4/5.0),
  5.2/26.1/38.9/11.8 (2.6/25.9/41.4/11.9) and 6.6/30.3/40.5/7.6 (4.9/32.4/41.2/7.5).
- **`arrdiff.py`, base offset:** no block moves away by more than 1 dB.
- **Moved away by 1 dB or more, recorded:** the 150-300 Hz share in bars 61-68 (5.1 to 3.9%, bcn 4.5)
  and 141-152 (5.6 to 4.3%, bcn 5.5), from the snare cut. 50-90 Hz in bars 93-104 (36.1 to 38.5%, bcn
  37.3) and 125-136 (33.3 to 30.3%, bcn 32.4). 504 Hz in the build (-4.4 to -3.0, bcn -5.9). 63 Hz in
  bars 77-84 (-25.6 to -26.7, bcn -24.2). 252 Hz in bars 153-157 (-12.0 to -13.4, bcn -11.3). In
  bars 105-108, 635 Hz, 2 kHz and 4-6 kHz rise 1.1 to 1.4 dB, because the bass there is 1.2 dB
  lower (now at the same distance from bcn's stem as in the other sections).

#### Tried and reverted

- **F2 on step 11 with the old bass fader steps:** 50-90 Hz rose 3 to 6 points in every section.
- **The snare's 208 Hz cut at -4 dB:** 200 Hz fell 1.2 dB under bcn in bars 93-104.
- **Riff 2 1.2 dB lower:** 1.5-4 kHz fell 2 dB under in the bar 81 block.
- **Riff 1's noise from 1.2 kHz with a 12 dB/oct low-pass:** the hiss floor in bars 53-56 rose 3 dB
  and side/mid above 5 kHz 1.6 to 3.3 dB.

#### Gaps that remain

- **Bars 57-60:** the harmonic matches bcn's level (bars 57-58 average -3.9 dB against bcn, as the
  rest of the mix), but the share reads high because ours has 4 to 5 dB less at 1-5 kHz there. The
  bass's fundamental sweep (bars 49, 57, 73 and 81) is still the old note gates.
- **317 Hz** in bars 53-60 (-21.8 against -18.1) and the E3 from step 15 (bcn's restarts on step 16).
- **Breakdown:** D4 at 291 Hz on step 15 in bcn (a transient, source not identified), E3 3 dB over, and
  the 30-80 Hz rumble. **400 Hz** in bars 77-84 is 3.7 dB over, from riff 2's F#4 on steps 1 to 8.
- **Riff 1's noise** at 1.6-2 kHz is 4.4 dB short with kit A.

### 31.10 Bars 53 to 60: clap, noise hits and riff 1's root (29 November 2026)

On M19 (`m19-2d919050.wasm`). The baseline is §31.9's final render (SHA-256 `d96786ed…`). The final
render has SHA-256 `610c5bf0…`, -16.4 dBFS RMS and a -1.7 dBFS peak (was -2.2). Scratch files are in
`~/.cache/dub-techno-sep/work/sl-53/` (`bb.py`, `steps.py`, `clap.py`, `root.py`, `hiss.py`). Levels
below are in dB, ours with one gain for the whole song.

- **Read per 16th,** bcn's shortfalls in bars 53-60 had three sources:
  - the clap was 5 to 8 dB short at 1.2-2.3 kHz in its mix, on steps 3, 7, 11 and 15 (also 2 to 4 in
    bars 9-22)
  - noise hits on steps 14 and 16 at 1.2-2.3 kHz, which other sections already had, were missing
  - in bars 57-60 bcn's other stem has a dense noise at 0.7-2.3 kHz through steps 1 to 8 (its floor
    4 to 6 dB over ours, about 10 in bar 60), and a noise on every step of bar 60
- **The 206 Hz "gap" was an artefact:** a band edge at 185 Hz on F#3.
- **Riff 1's root, all sections:** bcn's F#4 is about 5 dB softer than ours on step 2 and 4 to 6 dB louder
  on step 8. It is now set per hit (-5, +1 and +5 dB on steps 2, 5 and 8, +3 on the soft F9). This is
  the "root at step 8" gap of §31.7.
- **What changed:** clap bell at 1650 Hz +4 dB (Q 1), clap +2 dB in bars 53-60, noise hits in bars
  53-60, riff 1's noise +5.4 dB on steps 1 to 8 of bars 57-60 (a song lane), and the root per hit.

| Measure | bcn | Before | After |
| --- | --- | --- | --- |
| Mean third-octave error 40 Hz-5 kHz, bars 53-60 / 53-56 / 57-60 | | 2.32 / 2.15 / 3.40 | 1.43 / 1.29 / 2.46 |
| Same, bars 9-22 | | 1.86 | 1.62 |
| Bars 53-60, 1008 / 1270 / 1600 / 2016 Hz | 0 | -4.3 / -2.8 / -4.8 / -5.1 | -2.2 / -0.9 / -2.0 / -1.5 |
| Bars 57-60, 150-300 Hz share | 16.4% | 20.6% | 17.5% |
| Clap, 1150-1800 Hz, steps 3 / 7, bars 53-56 | -25 / -25 | -31 / -31 | -26 / -26 |
| F#4 on step 2 / 8, bars 61-68 | -49 / -38 | -44 / -44 | -47 / -41 |
| RMS, bars 53-60 (bcn -12.0) | | -16.8 | -16.5 |

- **Regressions:** the other sections (riff 1's root changed in 61-68 and 93-124) move by 0.02 in the
  mean error at most. The noise changes nothing outside bars 53-60.
- **Moved away, recorded:** bars 9-22 at 2540 and 3200 Hz (+0.5 and +0.2 to +1.6 and +1.3), side/mid
  above 5 kHz in bars 53-60 (-27.4 to -24.2, bcn -30.3), side/mid 1-5 kHz in 53-56 (-18.3 to -20.1,
  bcn -17.3), and the hiss floor in 53-56 (-35.2 to -34.5, bcn -37.3).
- **Tried and reverted:** a 640 Hz cut and a 3 kHz top shelf on the clap (bars 9-22's error rose from 1.86
  to 2.15).
- **Remaining:** bar 60's rising noise (ours is flat, 5 to 8 dB under at 1150-1800 Hz on steps 10 to 16),
  317 Hz in bars 57-60 (-5.1), and steps 1 and 14 to 16 at 1.2-1.8 kHz in bars 53-56.
- **Riffs:** the user then listened and said both riffs are still wrong. Spectrograms of bars 85 to 91, where
  they play alone, agree. bcn's riff 1 is a short burst of evenly spaced harmonics of about 92 Hz, and its
  riff 2 a filter that opens over steps 9 to 12. Ours are held chords. This is open (§25.4).

### 31.11 Riffs rebuilt on M20 (29 November 2026)

The user listened after §31.10 and said that the riffs still sound quite wrong. Four passes had matched
third octaves and partials averaged over a section. Spectrograms of bars 85 to 91, where the riffs play
alone, showed that the sounds were wrong in kind. This pass replaces the readings of riff 1 in §31.1,
§31.5, §31.7 and §31.10. It needs M20 (§35).

- **Riff 1 is one mono saw line, not a chord.** Its partials are at 4, 5, 6, 7 ... times 93 Hz (F#2). The
  "E5 25 cents flat" is the 7th harmonic, and the "F#9" is harmonics 4 to 9. A resonant low-pass sits at
  651 Hz for about 50 ms, then steps down to 466, 371 and 277 Hz by 150 ms, while the pitch falls 50 cents.
  On step 2 it opens instead. F#2 on steps 2, 5 and 8, a soft F2 on 7 and 10, F2 on 12, and G2 on 12 in each
  phrase's 4th bar (the table had no hit there).
- **The "noise hits" on steps 14 and 16** are the same line with its filter open (F2, or G2 in the
  breakdown and the 4th bars).
- **The line's upper harmonics** (500 Hz to 2.4 kHz) run from step 7 in every section with the bass line, also
  where its fundamental is filtered out (bars 29-36, 69-76, 82-84). We played none.
- **Riff 2 and the pad** are wide unison saws (each partial smeared about 25 cents each way). Riff 2 has as
  much noise as tone, and its low-pass opens from about 430 Hz to 1.3 kHz over steps 9 to 12.
- **1 to 4 kHz is a steady noise bed** in every section. The old demo filled it with bright saw lines of the
  pad and both riffs. The "texture on every 16th but the snare steps" was an artefact: Demucs puts
  the bed's snare steps in the drums stem. It is gone.
- **The snare's tone was a wrong note:** 520 Hz (C5), where bcn rings at 465 Hz (A#4). §31.1 had measured
  466 Hz. It is 465 Hz now.

What changed: riff 1 (3 channels and a bright layer), the open hits, the line's harmonics, riff 2 and its Am,
the pad (unison 7), a second noise bed with a level per section, a 3 kHz bell on the hiss, and the
snare's tones. 21 channels and 25 instruments.

**The contour per half step** (32 points, mix against mix, correlation of the dB contours, before and after):

| Band | Bars 93-103 | Bars 61-67 | Bars 87-90 |
| --- | --- | --- | --- |
| 340 to 400 Hz | 0.64 to 0.74 | 0.63 to 0.80 | 0.83 to 0.85 |
| 430 to 500 Hz | 0.07 to 0.60 | 0.12 to 0.59 | 0.67 to 0.71 |
| 590 to 720 Hz | 0.55 to 0.83 | 0.54 to 0.84 | 0.55 to 0.81 |
| 700 to 1000 Hz | 0.62 to 0.81 | 0.62 to 0.73 | 0.53 to 0.78 |
| 1000 to 1300 Hz | 0.55 to 0.74 | 0.60 to 0.66 | 0.36 to 0.71 |
| 1300 to 2500 Hz | 0.76 to 0.87 | 0.61 to 0.76 | 0.41 to 0.80 |

The spread of the error about its mean falls in the first two, but not in bars 87-90 (340-700 Hz:
4.7-5.8 to 6.0-6.6 dB), where bcn's level between hits differs from ours by 6 dB or more in places. Over all bands together,
the plain RMS of the error was no better at first (5.0 to 5.1 dB in bars 93-103): that found the 430-500 Hz
gap, and so the snare's note and the bed's hump at 430 Hz.

Mean third-octave error, before and after (40 Hz to 5 kHz): bars 25-28 3.8 to 2.3, 37-47 1.2 to 1.0, 48-51
1.6 to 1.0, 53-56 1.2 to 1.0, 57-60 1.4 to 1.0, 61-68 1.3 to 0.8, 69-76 1.2 to 1.3, 86-91 2.6 to 2.2, 93-104
1.4 to 1.0, 105-108 1.8 to 1.2, 109-113 1.3 to 1.4, 117-124 1.8 to 1.1, 125-136 1.7 to 0.9, 141-152 1.6 to 1.2.

- **Tests:** 208 of 208 on M20 (`m20-905f9e4e.wasm`). The final render has SHA-256 `2fa5d3ee…`, -16.3 dBFS RMS
  and a -1.7 dBFS peak. Scratch files are in `~/.cache/dub-techno-sep/work/sl-riffs/` (`con.py`, `chk.sh`, `harm.py`).
  Pushed before the user had reported on this version.
- **Remaining:** riff 1 in the breakdown has less between its hits than bcn (steps 6 and 7 hold a chopped tail),
  the bed is steady where bcn's moves with the line, riff 2's soft low notes, and 197 Hz is 2 to 4 dB under with kit B.
