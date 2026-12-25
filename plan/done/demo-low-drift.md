# Demo: Low Drift, from ld1

§20.20 and §21.4 to §21.7. This is a record of implemented work. Section numbers are those of the
original single `PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists
here are as measured on the date given. The current open items are in `../pending/open-items.md`.

### 20.20 Third demo: Low Drift (15 November 2026)

- **Source:** the user asked for another demo based on their track ld1 (in `input/songs`, not in
  git).
- **What ld1 measures:**
  - 99.98 BPM and 6.1 minutes, with straight timing, in D# minor.
  - **Kick:** long and driven, around 58 to 67 Hz with almost no sweep, and still only 12 dB
    down after 260 ms. About 68% of the power is between 50 and 90 Hz.
  - **Kick harmonics:** they land on F3, B3, C4 and E4 at each beat. They read as an
    arpeggio until they are separated from the notes.
  - **Bass:** a short note on the "and" of beats 1 and 3, at about 90.5 Hz (F#2, about 40 cents
    flat), unchanged all song.
  - **Snare:** on beats 2 and 4, with a body near 240 Hz and presence at 1.5 to 5 kHz.
  - **Stab:** a D#m7/9 chord (D#4 F#4 A#4 C#5, with F) on the second, seventh and fourteenth
    16ths, echoing at 3/16.
  - **Top:** high notes in F# major pentatonic (C#5 F#5 G#5 A#5, D#6) that grow and widen in
    two peaks.
  - **Arrangement in bars:**
    - Kick, snare and stab from bar 1, and the bass from 9 (full at 13).
    - More hats at 41 to 48, and the top widening from 61.
    - Peaks at 77 to 92 and 109 to 136, with a breakdown between them that removes the top above
      about 1.5 kHz but keeps the kick and bass.
    - The low end fades from 137, and the song ends at about bar 150.
- **The demo** (`model/demoLowDrift.ts`) follows that plan with original patterns and sounds:
  - **Bass:** it doubles an octave up for the measured second harmonic.
  - **Stab:** its cutoff drifts on a slow smooth-random LFO, and its reverb send widens the song
    section by section.
  - **Hats:** they alternate left and right, more widely in the peaks.
  - **Macros:** "Echo" and "Open".
  - **Length:** 152 bars, 6:05.
- **Measured against ld1, bars 17 to 92:**

| | ld1 | Low Drift |
| --- | --- | --- |
| RMS / peak / crest | −10.9 / 0.2 dBFS / 11.1 dB | −15.6 / −0.3 dBFS / 16.5 dB |
| Power 20-50 / 50-90 / 90-150 / 150-300 Hz | 4 / 68 / 16 / 7% | 2 / 60 / 24 / 9% |
| Centroid | 153 Hz | 158 Hz |
| Third-octave bands, 31 Hz to 10 kHz | | within 5 dB, except 126 Hz and 1.27 kHz (9 dB short) |
| Side/mid 150 Hz-1 kHz, bars 1-60 then 109-136 | −21 to −17, then −10 dB | −18 to −17, then −12 dB |

  - **Loudness:** ld1 is mastered about 5 dB louder, with a lower crest factor. The demo stays near
    the other demos' level, so switching demos does not jump in level.
  - **Width:** the top is narrower than ld1's in the peaks (−12 against −5 dB above 5 kHz).
- **After the user listened** ("similar beat structure, but the wobble, duration and sound of
  each instrument need work"), the envelopes were measured against ld1 and the settings fixed:
  - **Kick:** a 7-semitone sweep in about 20 ms and a shorter body. It is now 12 dB down at
    115 ms (ld1: 120 ms).
  - **Hats:** they ring longer (12 dB down at 130 ms; ld1: 170 ms).
  - **Bass:** it is plucky (6 dB down 35 ms after its peak).
  - **Stab:** the delay's second tap, one 16th behind, echoes each stab at once, as in ld1's
    pairs of stabs.
  - **Result:** third-octave bands within 3 dB from 31 Hz to 10 kHz, except 79 Hz, 126 Hz and
    1.27 kHz. RMS −16.6 dBFS.
  - **What the engine cannot do yet** is in §21: ld1's wobble is a pitch slide on every bass
    note, its snare has a noise body, and its stab pulses in 16ths.
- **Tests:** the demo is valid and survives a save and load. An integration test renders six of
  its sections, each with sound and under the limiter's ceiling. Its instruments join the
  factory presets.


### 21.4 Low Drift from separated stems (16 November 2026)

- **Source:** ld1 separated with Demucs (drums, bass, other, vocals; the vocals stem is empty),
  measured per stem at 100 BPM with the downbeat at 0.232 s. The measurements are in the demo's
  header and in the session's findings.
- **What changed in the demo** (`model/demoLowDrift.ts`, rewritten on 16 channels and 16
  instrument slots):
  - **Build:** each 4-bar pattern is written from its absolute bar numbers, so the 6-bar blip
    cycle, the 12-bar phrase hits and the drum phrase that restarts at C in bar 109 fall where
    ld1 has them. Identical blocks share a pattern (37 patterns for 38 order entries).
  - **Harmony:** one chord all song, D# minor, as ld1 measures. The old F# major pentatonic
    motif and the 3/16 stab were readings of other parts, and are gone.
  - **Drums:** the A B C D phrase (kicks on steps 1, 5, 9, 10 and 13, plus step 8 in B and D
    bars), a G#1 kick with a fast sweep, an F2 low tom in the fills, a two-channel clap with
    ratchets (bursts at 0, 12.5, 25 and 37.5 ms), hats from bar 21 with peak hats in bars
    41-48, 77-92 and 109-136, a syncopated rim and a 500 Hz percussion.
  - **Bass:** three sub slots for N1 (F#2, slide −5), N2 (E2, slide −6, 34 ms late) and N3 (A#1
    on step 7 of even bars, gliding up to F#2 with `N`), a quarter tone flat (tune −0.47).
  - **Other stem:** the 1432 Hz blip (sub at F6 +0.43, its third harmonic for the 4.2 kHz
    partial), the chord bed (min11 on D#3 over sev4 on D#2, on step 7 of odd bars), the phrase
    hits, the D#m9 stab with moving voicings in the peaks, detuned toms and clicks, the peak-2
    noise top and two held min7 pads from bar 93.
  - **Mix:** mostly dry. The stab echoes one 16th later with wow. From bar 137 the delay moves
    to half notes with feedback 0.55 for the tail. Eight song lanes carry the bass fades and
    filter, the pad swells, the high pad's filter, the delay and the reverb time. A lighter glue
    stops the kick pumping the chords, which ld1 does not do.
- **Measured against ld1** (render at 44.1 kHz, compared with `cmp2.py` and `arr.py`):

| | ld1 | Low Drift before | Low Drift now |
| --- | --- | --- | --- |
| RMS / crest, bars 17-92 | −10.9 dBFS / 11.1 dB | −16.1 / 15.9 | −13.0 / 13.0 |
| Power 20-50 / 50-90 / 90-150 / 150-300 / 300-600 Hz, bars 17-92 | 3.7 / 68.1 / 16.3 / 6.7 / 2.1% | 1.8 / 71.0 / 13.2 / 8.8 / 2.5% | 4.5 / 70.6 / 13.6 / 6.6 / 0.7% |
| Third octaves, bars 17-92 | | within 5 dB except 79 Hz (−5), 126 Hz (−6), 1.27 kHz (−8) and 2.54 kHz (−5) | within 5 dB except 317 Hz (−5) and 400 Hz (−6) |
| Third octaves, bars 109-136 | | within 5 dB except 79 Hz (−5), 126 Hz (−6) and 1.27 kHz (−8) | within 3 dB from 31 Hz to 10 kHz |
| Side/mid 150-1k / 1-5k / >5k, bars 109-136 | −10.2 / −6.5 / −5.4 dB | −12.7 / −7.7 / −10.3 | −12.6 / −8.2 / −14.6 |
| Bass 30-90 Hz, bars 9 / 13 / 17 | 45.1 / 52.7 / 54.5 dB | | 42.4 / 49.8 / 51.8 (the same steps) |
| Stab on D#5, bars 77-92 | −11 dB at 100 ms, echo at 160-200 ms | | −13 dB at 100 ms, echo at 160-200 ms |
| Blip pitch | F6 +40 to +46 cents | | F6 +43 cents |

  - **Harmony check:** `repet.py` on both other stems, bars 77-92, reads D#m tones on every stab
    step, and the clicks at D4 and G4 on step 7 and 8 of the second bar in both.
  - **Level:** the demo stays about 2 dB under ld1, nearer the other demos.
- **Gaps that remain:**
  - **Width:** the mix is narrower than ld1 above 5 kHz (−19 against −13 dB in bars 17-92) and in
    the lift and first peak (side −12.5 against −7.5 dB at bar 77). Voices pan only as mono
    sources, so width comes from alternating pans and the returns.
  - **Low mids:** 300 to 500 Hz is 5 to 6 dB short in bars 17-92.
  - **Pad dips:** ld1's pads dip 15 to 22 dB on beats 2 and 4. The duck has one source (the
    kick), and a synced LFO has no phase offset, so the demo leaves them out.
  - **Engine gaps** (for Codex to consider): no whole-tone cluster or per-note level in a chord;
    rim resonators ring too briefly for the blip; no second pitch-envelope stage for the bass
    overshoot or the kick bounce; one duck source; 4-bar patterns, so 3-bar and 12-bar cycles
    cost pattern slots.
- **Tests:** the Low Drift integration test renders seven sections with their song lanes, and
  the demo blob check counts song lanes. 125 TypeScript tests pass.

### 21.5 Low Drift, second measured pass (16 November 2026)

- **Method:** each change was rendered in full, separated with Demucs and measured against ld1's
  stems with the same scripts (`arr.py` per bar, `cmp2.py`, `contour.py`, `envfold.py`,
  `mprobe.py`), one change at a time. Changes that measured worse were reverted: a sustained or
  atmos-type noise top (it still landed in the drums stem), and a kick EQ at 1.5 kHz (it cost the
  sub and the mix's 50-90 Hz share).
- **What changed in the demo:**
  - **Toms:** a tonal stab voice (a saw a semitone sharp at the onset, settling over about 60 ms,
    gated to about 400 ms, high-passed at 140 Hz and lifted at 360 Hz), so Demucs puts it in the
    other stem. It is loud from bar 65 and also plays in bars 93-108 and 137-147. The D4 to C#4
    hit on step 7.5 of even bars uses the same voice.
  - **Stab:** a lower octave (A#3 D#4 F#4) on the bed-low channel in bars 67-92, about 15 dB under
    the toms. A scoop from about -80 cents, decay 0.6 s and filter decay 0.2 s, a 3.5 kHz lift,
    a darker filter in peak 1 and the breakdown, and an open filter (12 kHz) in bars 105-118.
  - **Bed:** min11 on D#4 with its top dropped (D#4 F#4 G#4 A#4 C#5 F5) over D# minor in first
    inversion (F#2 A#2 D#3), 6 to 12 dB louder, filter at 2 kHz. In peak 2 the high part is 3 dB
    up and the low part 3 dB down. The bed-low channel restates its fader with `V`.
  - **Bass:** instrument gain 1.7, less drive (0.25) and an EQ at 130 Hz (+10 dB) in place of
    400 Hz, sustain 0.18 (N2 0.1), so the level after the slide falls as in ld1.
  - **Kick:** full click at 8 kHz, drive 1, decay 0.25 s, a 5 dB lift at 45 Hz, fader 1.5. The
    bright-kick slot became the 500 Hz percussion (a short kick-type knock at C5).
  - **Snare:** body high-pass 200 Hz, body decay 0.3 s, decay 0.5 s; the snare and clap channels
    pan -0.3 and +0.3. The faint breakdown snare is at -17 dB.
  - **Breakdown:** the rim is 10 dB louder in bars 98, 100, 103 and 105, alternating ±0.6, with a
    lower Q (6) and more noise (0.7). The breakdown hats are 4 dB louder.
  - **Width:** hat A alternates ±0.6 (±0.8 in peak 2), hat B ±0.7, the hat sends are 0.5, the
    500 Hz percussion pans ±0.7.
  - **Top:** the blip has a 4.3 kHz lift (+9 dB), the phrase hits are 7 dB louder, the outro pad
    opens to 3 kHz and the high pad stays at 0 dB with its filter at 1.2 kHz or more.
- **Measured against ld1** (per-bar `arr.py` means in dB, ld1 / before / now):

| | ld1 | before | now |
| --- | --- | --- | --- |
| Other 90-250 / 250-600 Hz, bars 65-76 | 33.1 / 42.0 | 3.0 / 13.5 | 33.0 / 39.4 |
| Other 90-250 Hz, bars 93-108 / 137-147 | 25.1 / 29.5 | 5.5 / 5.1 | 27.9 / 29.5 |
| Other RMS, bars 65-76 / 33-64 / 109-136 (dBFS) | -25.5 / -28.3 / -23.8 | -33.8 / -34.8 / -28.6 | -26.7 / -28.7 / -25.7 |
| Other 30-90 / 90-250 Hz, bars 33-64 | 21.9 / 35.7 | 10.0 / 30.6 | 21.5 / 34.1 |
| Bass RMS (dBFS), 30-90 / 90-250 Hz, bars 17-136 | -14.8, 55.3 / 51.3 | -19.5, 50.6 / 45.2 | -15.0, 54.9 / 50.9 |
| Bass N1 / N2 level at 160-240 ms | -7 / -5 to -7 dB | -4 / 0 | -8 / -7 to -11 |
| Kick 300-1000 / 1-2.5k / 2.5-6k Hz (relative) | -4 / -12 / -24 | -13 / -40 / -44 | -13 / -31 / -29 |
| Kick contour at 120 / 140 ms | -12 / -19 dB | -11 / -15 | -12 / -16 |
| Snare 1.5-4 kHz after the hit (`envfold.py`) | -12, -17/-20, -20/-26 | -29, -29/-31, -36/-39 | -10, -17/-24, -30/-36 |
| Drums 250-600 Hz, bars 5-36 / 37-64 | 38.4 / 41.3 | 34.8 / 35.4 | 38.9 / 41.7 |
| Breakdown rim bars: drums 600-1500 / 1.5-4k Hz, side | 38.3 / 33.9, -20.0 | 26.5 / 28.6, -35.6 | 35.6 / 34.7, -21.4 |
| Drums side/mid >5 kHz, bars 33-64 / 109-136 | -13.8 / -11.0 | -20.5 / -17.6 | -13.9 / -12.5 |
| Other 4-11 kHz, bars 5-24 (blip) | 20.0 | 12.0 | 19.4 |
| Mix RMS / crest, bars 17-93 | -10.9 / 11.1 | -13.0 / 13.0 | -10.9 / 11.1 |

  - **Harmony check:** `repet.py` on the other stems, bars 33-64, now reads the held bed as D#4
    F#4 G#4 A#4 with C#5 and F5 (ld1: D#4 F#4 G#4 A#4 D#5 over G#3). Before, it read A#3 C#4 F4
    G#4.
- **Gaps that remain:**
  - **Bed voicing:** two chord channels cannot hold ld1's G#3 under D#4 F#4 G#4 A#4 D#5 as well as
    the low F#2 A#2. No chord type gives that set.
  - **Peak-2 top:** the other stem's 4-11 kHz is still about 5 dB short in bars 109-116, and its
    RMS 2 dB short. The demo's noise top is a hat-type voice, and Demucs puts it in the drums
    stem whatever its envelope.
  - **Kick click:** the kick voice at full click and drive reaches -31 dB at 1-2.5 kHz (ld1 -12).
  - **Stab hold:** isolated, the D#5 holds -4 to -12 dB to 240 ms as in ld1, but `mprobe.py` on
    the separated other stem still loses it after about 40 ms.
- **Tests:** 125 TypeScript tests pass.

### 21.6 Low Drift, third measured pass (16 November 2026)

- **Method:** as in §21.5. Each change was rendered in full, separated with Demucs and measured
  against ld1's stems, one change at a time. These changes measured worse or had no effect and
  were reverted: tom spread 1 (no change), pan alternation on the outro stab (side/mid -9.0 dB
  against -6.2), a darker phrase-hit instrument (filter 3500 Hz, no change), soft hits at
  1.1 kHz (250-600 Hz too loud), and a stab EQ at 7 kHz in peak 2 (other 1.5-4 kHz 3 dB down, and
  4-11 kHz unchanged).
- **A limit found:** a song has at most 8 song lanes, and the encoder drops the rest without a
  word. The section settings (the stab's send, EQ and high-pass, the snare and clap pans, and the
  pad channel's send) are now pattern lanes, set at row 0 of each 4 bars, so the 8 song lanes keep
  the ramps and per-bar levels. The demo test now checks the song-lane count.
- **What changed in the demo:**
  - **Outro stab (bars 137-147):** A#4 C#5 D#5 F#5 (min7 on D#4, second inversion) on the stab
    steps, gated after 5 ticks, through a 700 Hz cutoff and a 750 Hz lift (+8 dB), with less echo
    (send 0.1). The pads drop 12 dB in bars 137-144 and 10 dB in 145-147, the pad's outro cutoff
    is 1.2 kHz, and the tail starts at -2 dB from bar 148.
  - **Breakdown (bars 93-104):** toms 10 dB lower, pad 5 dB louder, the stab on C#5 D#5 G#5
    (sus2 on C#5) at 0 dB with a 450 Hz high-pass.
  - **Tom 3:** its own instrument in slot 6 (the noise top now plays on the hat instrument, with
    `E` 0.34 and a 2 kHz high-pass), in tune, held a semitone up for 100 ms, then falling to C#4.
    It is 4 dB lower in bars 65-108 and plays at -8 dB in peak 2.
  - **Toms' width:** toms 2 and 3 pan ±0.8 per hit (tom 1 keeps tom 3's pan), and the reverb send
    is 0.3. In bars 85-88 the toms drop 4 dB, the stab's lower octave sits at -13 dB, and the stab
    plays at -3 dB with a 6.5 kHz cutoff.
  - **Bed:** filter 1000 Hz, resonance 0.35, filter envelope 6. In bars 33-63 the high part is
    F#4 A#4 D#5 over a G#3 D#4 G#4 fifth on the pad channel (-1.5 dB), so the bed holds G#3 D#4
    F#4 G#4 A#4 D#5. Peak 2 keeps min11 on D#4, as no channel is free there.
  - **Phrase hits:** the soft step-7 hits close the stab channel to 700 Hz, at -10, -3, -14 and
    -8 dB in bars 24, 26, 28 and 30.
  - **Snare:** decay 0.2 s and body decay 0.15 s. The later clap channel is 4 dB louder than the
    snare channel. The cutoff is 6 kHz. The reverb send is 0.45, 0.25 before bar 21 and 0.1 in
    the outro. The pans are ±0.1 before bar 21 and from bar 137, and ±0.3 elsewhere. The outro
    snare is 3 dB lower, and the outro rim is 5 dB lower.
  - **Peak 2:** the stab is 1.5 dB louder in bars 109-116 (-5.5 dB).
  - **Bass entry:** -10.8 dB with a 250 Hz cutoff in bars 9-12. **Bars 133-136:** the pad swells
    to +2 dB behind a 1.5 kHz cutoff.
- **Measured against ld1** (per-bar `arr.py` means in dB, ld1 / before / now):

| | ld1 | before | now |
| --- | --- | --- | --- |
| Other 1.5-4 kHz, bars 137-140 / 145-147 | 13.3 / 16.8 | 22.0 / 24.9 | 16.7 / 21.4 |
| Outro stab, other 500-700 Hz dips between hits (`envfold.py`) | -20 to -38 | -3 to -17 | -17 to -36 |
| Breakdown other `ltas`: C#5 / A#4 / D#5 / tom D4 | 0 / -1 / -1 / not in the top 12 | -11 / -9 / -8 / 0 | 0 / 0 / -3 / not in the top 12 |
| Tom 3 pitch from C#4 at 80-140 ms, at 240 ms (`mprobe.py`, step 7 of bar 66) | +98 to +102, -8 cents | +145 to +191, +50 | +90 to +98, +34 (+13 at 280 ms; the demo's hit is on step 7.5) |
| Other side/mid, bars 65-76 / 77-84 / 85-88 / 89-92 | -5.7 / -3.5 / -3.2 / -3.1 | -9.8 / -7.0 / -15.3 / -6.8 | -5.9 / -5.2 / -4.6 / -4.9 |
| Mix side/mid, bars 65-76 / 77-84 / 85-88 / 89-92 | -12.1 / -8.8 / -13.3 / -7.9 | -15.7 / -12.3 / -17.3 / -12.0 | -12.3 / -10.5 / -13.0 / -10.2 |
| Other 90-250 / 250-600 / 4-11k Hz, bars 85-88 | 29.9 / 35.2 / 22.4 | 36.2 / 41.9 / 16.9 | 30.9 / 35.8 / 25.0 |
| Other 1.5-4 kHz / 600-1500 Hz, odd bars 33-59 | 19.8 / 37.2 | 27.8 / 37.1 | 21.3 / 37.2 |
| Other 1.5-4 kHz, bars 25-32 / 26 / 28 / 30 | 17.0 / 9.9 / 13.2 / 14.1 | 25.0 / 33.7 / 26.4 / 30.1 | 15.8 / 15.7 / 1.9 / 1.0 |
| Other 250-600 Hz, bars 24 / 28 / 30 | 14.0 / 15.2 / 11.2 | 5.7 / 26.5 / 28.9 | 16.9 / 9.8 / 11.6 |
| Snare (drums, bars 1-4): peak, -12 dB, -20 dB (`env.py`) | 55 / 35 / 90 ms | -5 / 115 / 200 ms | 10 / 45 / 80 ms |
| Drums 8 / 10 kHz third octaves, bars 1-4 (against ld1) | 0 / 0 | +6 / +12 | +2 / +8 |
| Drums side/mid, bars 1-24 / 137-140 / 141-144 | -21.2 / -21.1 / -21.9 | -16.8 / -15.2 / -13.9 | -20.5 / -20.4 / -19.8 |
| Drums 1.5-4 kHz, bars 141-144 / 145-147 | 38.3 / 28.6 | 42.8 / 33.2 | 39.6 / 28.6 |
| Other 4-11 kHz, bars 105-108 / 109-116 / 125-132 | 31.1 / 31.6 / 27.0 | 27.6 / 26.5 / 23.9 | 27.9 / 28.2 / 24.0 |
| Bass 30-90 / 90-250 Hz, bars 9-12 | 43.1 / 38.9 | 46.2 / 43.5 | 43.0 / 40.2 |
| Other 250-600 / 1.5-4k Hz, bars 133-136 | 43.4 / 20.9 | 39.6 / 27.0 | 42.3 / 22.3 |
| Mix level per bar, bars 148-151 (dBFS) | -30 / -36 / -42 / -50 | not measured | -31 / -36 / -43 / -49 |

  - **Harmony check:** `repet.py` on the other stem, bars 33-64, steps 8-12, now reads G#3 D#4
    F#4 G#4 A#4 D#5 (ld1: D#4 F#4 G#4 A#4 D#5, with G#3 at -1 to -7 dB). In peak 2, tom 3 reads
    D4 0 and C#4 -2 dB on bar 2 steps 7 and 8 (ld1: D4 -5, C#4 -1).
- **Gaps that remain:**
  - **Peak-2 top:** the other stem's 4-11 kHz is still 3 to 3.5 dB short. Demucs puts the noise
    top and most of the stab's top in the drums stem.
  - **Bed top:** the other stem's 4-11 kHz in the bed's odd bars is 24.0 dB (ld1 19.4). It is not
    the bed, which reads near 0 dB there on its own.
  - **Soft phrase hits:** bars 28 and 30 are too dark at 1.5-4 kHz (1 to 2 dB, ld1 13 to 14). Demucs
    keeps these quiet hits in the other stem only above a threshold, so their levels move by 5 to
    10 dB for 4 dB changes.
  - **Snare room:** ld1's snare sits on a room plateau at -13 to -20 dB to about 130 ms. The demo's
    snare decays smoothly to -35 dB. More reverb gives a plateau, but it widens the drums.
  - **Stab tuning:** the stab still reads 8 to 40 cents flat after separation (its scoop, -10 cents
    of tune and the flat echo). ld1's stab is in tune to about 8 cents.
- **Level:** the passes matched ld1's loudness (-11.4 dBFS RMS). The output trim is now 1 (was 2),
  so the demo plays at -16.2 dBFS RMS with peaks at -2.3 dBFS, beside Deep Station (-16.7) and
  Undertow (-17.6). The balance is unchanged, as the trim comes after the master saturation.
- **Tests:** 125 TypeScript tests pass.

### 21.7 Low Drift, arrangement pass (16 November 2026)

- **Method:** the largest gaps from the workflow's last comparison that need no engine change,
  fixed by hand and measured as in §21.5. The measurement render uses output trim 2, which
  matches ld1's loudness (-11.4 dBFS RMS). The demo itself plays at trim 1.
- **What changed:**
  - **Peak 2 bed:** it starts at bar 111, not 109. It plays the bars 33-63 voicing (F#4 A#4 D#5
    over a G#3 D#4 G#4 fifth, the fifth now on bed low, both 3 dB up) without the F#2 A#2 D#3
    low part, and without min11's C#5 and F5.
  - **Bass entry:** a song-lane fade over bars 9 to 16 (-23.5, -12, -7, -5.3, -2.8 and -0.2 dB,
    then 0), with the filter opening from 250 Hz at bar 9 to 600 Hz at bar 12.
  - **Peak accents:** the stab has 4 dB more headroom (its fader up 4 dB, its cells down 4 dB).
    Bars 77 and 78 play 4 dB up with a 5 kHz cutoff. Bars 117 to 120 rise -3.5, -1.5, +0.5 and
    +4 dB, and bar 120 keeps every stab step.
  - **Peak 1 dip:** bars 85 to 87 drop the stab to -10 dB, its lower octave to -17 dB and the toms
    by 8 dB. Bar 88 comes back to -3 dB.
  - **Toms before the lift:** toms 1 and 2 at -12 dB in bars 33 to 64 (were -20). Tom 3 plays at
    -14 dB in bars 33 to 64 and -20 dB in bars 25 to 32, in place of the click pair.
  - **Snare:** body 0.8, body decay 0.4 s, decay 0.32 s. The snare and clap pans are ±0.15 (were
    ±0.3).
  - **Hats:** high-pass 4 kHz, band-pass 5.5 kHz, decay 0.6 s, gain 1.2. Peak 2's hat pans are
    ±0.6 (were ±0.8), and the noise top's ±0.7 (were ±1). The 500 Hz percussion pans ±0.35 and
    the breakdown rim ±0.3.
  - **Bass:** drive 0.4 (was 0.25).
  - **Reverted:** a louder, darker breakdown snare on the clap channel (-11 dB, 1.8 kHz). The
    drums' 600-1500 Hz did not move (25.0 dB, ld1 31.2) and 1.5-4 kHz rose 2.5 dB.
- **Measured against ld1** (per-bar `arr.py` means in dB, ld1 / before / now):

| | ld1 | before | now |
| --- | --- | --- | --- |
| Other 30-90 / 90-250 Hz, bars 109-110 | 0.2 / 8.6 | 18.1 / 31.4 | 4.7 / 11.4 |
| Other 30-90 Hz, bars 112, 116 and 120 | 6.8 | 14.8 | 5.4 |
| Other 90-250 Hz, bars 111-136 | 33.2 | 31.0 | 30.9 |
| Bass 30-90 Hz, bars 9 / 10 / 13 / 16 | 34.4 / 42.1 / 50.4 / 54.5 | 43.3 / 43.2 / 53.0 / 53.3 | 37.3 / 44.5 / 52.2 / 53.6 |
| Bass 250-600 Hz, bars 11-12 | 34.4 | 27.2 | 34.5 |
| Other 600-1500 Hz, bars 77-78 | 46.9 | 41.6 | 45.2 |
| Other 600-1500 Hz, bars 117 / 118 / 119 / 120 | 43.3 / 44.6 / 46.1 / 48.4 | 43.8 / 42.9 / 43.6 / 41.2 | 43.8 / 44.0 / 45.0 / 47.1 |
| Other 600-1500 Hz, bars 85-87 / 88 | 29.5 / 36.5 | 36.4 / 36.5 | 29.1 / 36.6 |
| Drums side/mid, bars 33-48 / 125-136 | -17.6 / -19.3 | -14.3 / -14.7 | -17.0 / -16.7 |
| Drums 4-11 kHz, bars 41-48 / 125-136 | 37.7 / 37.7 | 35.0 / 35.0 | 38.2 / 38.2 |
| Snare 1.5-5 kHz, bars 41-48: -12 dB, then the level at 100 and 200 ms (`env.py`) | 35 ms, -19, -17 | 40 ms, -27, -40 | 35 ms, -19, -26 |
| Hats 6-11 kHz, bars 41-48: -12 and -20 dB (`env.py`) | 150 ms, none | 60 / 95 ms | 95 / 239 ms |
| Mix 4-11 kHz, bars 33-92 / 109-136 | 36.5 / 38.3 | 34.5 / 36.1 | 36.9 / 39.1 |

  - **Toms (`repet.py`, bars 33-64):** tom 2 now shows at bar 2 step 2 (D4 at -3 dB, ld1 A#3 at
    0 dB), and tom 3's C#4 at bar 2 step 8 reads -8 dB (ld1 -9). The pitches differ because the
    saw toms have whole-number harmonics. The membrane instrument (§22) is for this.
- **Gaps that remain:**
  - **Toms:** other 250-600 Hz in bars 33-64 is 36.8 dB (ld1 33.9), as the louder toms add it.
  - **Breakdown drums:** 600-1500 Hz is 6 dB short (25.1 against 31.2).
  - **Peak 1 entry:** ld1's 30-90 Hz swell in bars 77 and 78 (27 dB) is missing (10 dB). No
    channel is free there for a low hit.

### 21.8 Tuning pass on M13 (25 November 2026)

A tuning pass against the gaps measured in §25.4.2, on the M13 engine. Only `demoLowDrift.ts`
changed. Scratch files and renders are in `~/.cache/dub-techno-sep/work/tune-lowdrift/` (the
final mix is `final.f32`, the exact stems are in `fin/`). The base render is bit-identical to the
M12 render, so the "before" figures share its baseline.

- **What changed:**
  - **Tom 3:** D4 hold 0.05 s and attack 0.12 s, so the hit swells into C#4. Its level is -34,
    -26 and -12 dB in bars 25-32, 33-64 and 109-136 (was -14, -11 and -2).
  - **Outro:** the toms stop at bar 137. The stab is 4 dB louder and its hits lean ±0.9,
    balanced over the bar. This fixes an older fault: the outro stab inherited the peak's last
    pan and sat on one side. A pattern lane now sets the outro stab's cutoff.
  - **Width:** stab pans ±1 (was ±0.8), bed spread 1 (was 0.5), peak-2 hats ±0.9, and the
    peak-2 stab 1.5 dB louder.
  - **Breakdown, bars 93-104:** the pads are 6 dB lower, the stab's later hits shorter (E 0.5)
    and the stab 4 dB louder.
  - **Snare and clap:** 2.5 dB down, a 7 dB lift at 3.5 kHz (was 4), the rim's tone2 1500 Hz. Before
    bar 21 the hits ring longer (E 1.8), with the room send in a pattern lane.
  - **Stab pitch:** tune -0.05, `pitchHold` 0, `pitchTime` 0.006.
  - **Kick:** `decay` 0.2, `tailLevel` 0.2, `tailDecay` 0.12 (the M13 tail), and the channel's
    +5 dB lift moved from 45 to 62 Hz.
  - **Bass bounce:** `pitchEnd` -5.9, `pitchSettle` 1.55, `settleDelay` 0.17, `settleTime` 0.025.
  - Several patterns now use all 8 pattern lanes.
- **Results** (ld1, before, after):

  | Gap | Measure | ld1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Width, bars 109-136 | side/mid, 150 Hz-1 kHz / 1-5 kHz / above 5 kHz | -10.1 / -6.5 / -5.3 | -13.1 / -8.7 / -9.8 | -11.9 / -6.5 / -6.7 |
  | Tom 3, bars 33-64 | `repet.py`, D4 / C#4 | -19 / -9 | 0 / -5 | -20 / -9 |
  | Outro toms, bars 137-144 | | none | in | none |
  | Breakdown floor, bars 95-104 | 250-1000 Hz between hits, mean | -16.3 | -12.8 | -19.9 |
  | Snare room, bars 5-20 | 1.5-5 kHz mean error, 80-440 ms | | 8.4 dB | 4.2 dB |
  | Stab pitch, bars 77-92 | cents at 33 / 73 / 112 ms | -4 / -5 / -3 | -70 / -21 / -12 | -6 / -4 / -5 |
  | Kick tail, bars 17-92 | 30-90 Hz at 200 / 240 / 280 ms | -18 / -24 / -34 | -28 / -35 / -42 | -22 / -25 / -28 |
  | Presence | 1.6 / 2 kHz third octaves | 0 | +2 to +3 | 0 to +2 / -1 to 0 |
  | 40 Hz, bars 17-92 | third octave | 0 | +2 | 0 |
  | Bass bounce | cents from C#2 at 206 / 246 ms | -54 / +16 | -79 / -27 | -33 / +9 |

- **The kick-tail target in §25.4.2 was too long.** From 300 ms, ld1's drums stem carries bleed
  from the bass on step 3, so -25 dB at 380 ms is not the kick. The §26 starting point (`decay`
  0.234, `tailLevel` 0.144, `tailDecay` 0.4) measured -15 dB at 200 ms on an isolated render,
  far longer than ld1. A short tail (0.12 s) fitted best.
- **The breakdown drums' 600-1500 Hz shortfall is the kick.** At kick-only steps, ld1's
  600-1500 Hz sits 27 dB under its 30-90 Hz and ours 35 dB under, in every section. Elsewhere
  the snare and hats hide it. Kick channel drive 0.15 closes it but drops the 90-150 Hz share
  from 16.5 to 12.6% (ld1 16.3), so it was reverted.
- **Tried and reverted:** reverb damping 10 kHz (widened sections already wider than ld1), a
  centred outro stab (much too narrow), several snare EQs, a larger room send (too wide), a
  longer snare decay, six other kick tails (mean errors 3.1 to 4.5 dB), other kick EQs (cost
  3-4 points of the 50-90 Hz share) and five other bass bounces.
- **The remaining gaps are in §25.4.2.**

### 21.9 Tuning pass on M14 (27 November 2026)

A tuning pass against the gaps in §25.4.2, with the M14 features (§27). Only `demoLowDrift.ts`
changed. Renders are on the M14 engine `m14-2518889b.wasm` (SHA-256 `2518889b…`). Scratch files
are in `~/.cache/dub-techno-sep/work/tune-lowdrift-m14/`. The final mix is `fin/mix.f32`, and
the exact channel renders are in `fin/`.

- **Baseline:** the module before this pass, rendered with the pre-M14 tree (commit `9b18dc8`,
  blob v12) on the M13 engine, is byte-identical to the current tree's render on M14 (blob v13).
  The v12 blob on M14 is also byte-identical. Both match the §21.8 final render over the song.
  Only the last 63 bytes differ, where §21.8's render had a longer tail.
- **What changed:**
  - **Kick knock:** `knock` 0.75, `knockHz` 1300, `knockDecay` 0.004. ld1's knock peaks about
    10 ms after the hit and is 20 dB down by 19 ms. The knock matches that shape.
  - **Stab width:** channel width 1.5 above 6 kHz (`widthHz` 6000, `widthMs` 12) in bars 93 to
    147. It is 0 in bars 33 to 92, which were already as wide as ld1 above 5 kHz. It is 0.5 for
    the phrase hits before bar 33. A step song lane sets it per 4 bars.
  - **Lane workaround removed:** the per-section settings (stab high-pass, delay send, EQ,
    outro cutoff and width, the snare and clap pans and room, and the pad's cutoff, send and LFO
    depth) were pattern lanes because a song had only 8 song lanes (§21.6). They are now step
    song lanes with a point at each order entry that sets them. With the same settings, the
    render is byte-identical to the pattern-lane version. The song has 20 song lanes, 1566
    points and 37 patterns.
  - **Snare room before bar 21:** the room send is 0.35 on the snare and the clap (was 0.25 on
    the snare and 0.2 on the clap). ld1's snare attack is narrow there and its tail is wide.
- **Results** (ld1, before, after). Knock figures are 600-1500 Hz against 30-90 Hz at the
  kick-only steps 1 and 9. The centred window is a 60 ms Hann window from 20 ms before the step.
  The start window is a 50 ms Hann window from the step. Side/mid and third octaves are
  `cmp2.py` figures on the mix.

  | Gap | Measure | ld1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Kick knock, every section | centred window, drums stem against our kick | -15.0 to -15.6 | -25.1 to -25.6 | -15.3 to -15.9 |
  | Kick knock, every section | start window, the same | -26.4 to -28.4 | -35.8 to -36.8 | -28.9 to -29.2 |
  | Kick knock in the mix | centred window, bars 5-16 / 65-92 / 137-144 | -15.2 / -13.7 / -13.2 | -25.1 / -20.4 / -18.4 | -15.9 / -14.5 / -13.8 |
  | Width, bars 109-136 | side/mid, 150 Hz-1 kHz / 1-5 kHz / above 5 kHz | -10.4 / -6.4 / -5.3 | -11.8 / -6.5 / -6.7 | -11.8 / -6.6 / -5.1 |
  | Stab top, bars 109-136 | other stem above 5 kHz, side/mid | 1.9 | -1.5 | 3.4 |
  | Stab top per hit, bars 109-136 | `stepbands.py ... sm`, 5-8 kHz | 0 to +6 on every step | -7 to +6 | 0 to +11 on every step |
  | Breakdown 1-1.3 kHz, bars 93-108 | 1008 / 1270 Hz third octaves | 0 | -4 / -6 | -3 / +1 |
  | Intro width, bars 5-20 | side/mid, 150 Hz-1 kHz / 1-5 kHz / above 5 kHz | -26.4 / -17.5 / -13.1 | -33.3 / -18.5 / -23.4 | -30.0 / -16.2 / -20.9 |
  | Intro width, bars 25-32 | other stem above 5 kHz | -9.1 | -12.9 | -7.1 |
  | Snare room, bars 5-20 | 1.5-5 kHz mean error, 80-440 ms | | 3.9 dB | 3.5 dB |

- **Regression checks** (full renders, before and after):
  - RMS is unchanged in every section (within 0.1 dB).
  - The power shares below 300 Hz move by 0.2 points at most. The 90-150 Hz share is 16.6 / 16.4
    in bars 5-32 and 16.5 / 16.4 in bars 109-136 (ld1 14.6 and 16.4).
  - Third octaves: 1270 Hz rises 2 to 7 dB, towards ld1, and now reads -0 to +1 in every section.
    1008 Hz rises 1 dB. No other third octave moves by more than 1 dB.
  - Side/mid at 1-5 kHz is 0.6 to 0.7 dB narrower in bars 33-92 and 137-144, as the knock is
    centred.
- **Peak 1 low swell (bars 77-78) is a Demucs artefact.** Five channels are free in bars 77
  and 78 (noise top, perc, bed, high pad and blip), so the arrangement no longer blocks it. But
  ld1's other-stem 30-90 Hz rises only at the kick and bass steps, its peaks are at 48.7 and
  53.6 Hz (the kick's body) and ld1's mix 30-90 Hz does not rise in bars 77 and 78. Demucs moved
  kick energy into the other stem when the stab accent entered. Nothing was added.
- **Tried and reverted:**
  - Knock 0.8 at 1150 Hz with a 4.5 ms decay. It matched the knock, but the long-term 1008 Hz
    third octave rose 3 dB over ld1 in bars 5-64. At 1300 Hz the knock lands mostly in the 1270 Hz
    band, which was short.
  - Knock 1 at 1200 Hz with a 3 ms decay, and other settings from 0.3 to 1 and 1000 to 1350 Hz.
  - Stab width song-wide. Bars 33-92 above 5 kHz became 1.2 to 2.1 dB wider than ld1, as they
    were already wider.
  - Stab width 1 to 2 at 800 to 2000 Hz. The 1-5 kHz side/mid in peak 2 went 1.6 to 4.4 dB over
    ld1.
  - Stab width 1.5 on the phrase hits. The other stem above 5 kHz read +1.6 dB against ld1's
    -9.1.
  - Snare and clap channel width 0.5 and 1 before bar 21. The width also widens the attack: step
    5 read -9 dB side/mid against ld1's -25 to -31, and above 5 kHz the mix went 6 dB over ld1.
  - Snare and clap room 0.45 before bar 21. The 1-5 kHz side/mid went 3 dB over ld1.
- **The remaining gaps are in §25.4.2.** The width at 150 Hz-1 kHz in peak 2 is not a stab gap.
  The other stem matches ld1 there (-4.3 against -4.4 dB), so the mix reads narrower because
  its low mids (300-600 Hz) are short.

### 21.10 Second tuning pass on M14 (27 November 2026)

A second pass against the gaps in §25.4.2, on the M14 engine `m14-2518889b.wasm` (SHA-256
`2518889b…`). Only `demoLowDrift.ts` changed. Scratch files are in
`~/.cache/dub-techno-sep/work/tune-lowdrift-m14b/`. The final mix is `final.f32` (SHA-256
`9be3ebe1…`), and the exact channel renders are in `fin/`.

- **Baseline:** the module as §21.9 left it renders byte for byte as §21.9's final render (SHA-256
  `83d3d0f6…`).
- **What changed:**
  - **Bass:** sub `drive` 0.6 on the three bass instruments, and the bass channel's low-pass at
    500 Hz with resonance 0.5 in bars 17 to 136 (the lane held 18 kHz). The low-pass sits before
    the channel drive. In bars 17 to 32, ld1's bass stem carries most of ld1's 300-500 Hz, and
    ours was 3.5 to 5 dB short there.
  - **Low-mid percussion:** ld1's "500 Hz percussion" starts about 40 ms after the step, near C5,
    falls to G4 within 15 ms and reaches E4 by 100 ms. Its energy is at 300 to 500 Hz, and it has
    nothing at 1.2 to 1.6 kHz. Ours was a steady C5, 3 to 10 dB too loud at 504 Hz and 20 dB
    short at 317 to 400 Hz. It now plays G4 (odd bars) and A4 (even bars, 8 dB down), 40 ms late.
    The knock falls 6 semitones in 15 ms, then 5 more from 40 ms, with a tail, no drive and little
    click. Each hit is about 4 dB louder than ld1's drums stem reads, as ld1's mix holds about
    1.7 dB more at 400 Hz than its separated stems add up to. At the drums stem's level the mix
    stayed 2 to 3 dB short.
  - **C#5 hits:** ld1 has single, centred C#5 notes (the octave 12 dB down), held about four 16ths,
    at bars 102, 103, 107, 110, 111 (twice), 118, 121 and 122. They are ld1's loudest C#5, as
    loud as its D#5 in bars 105 to 112. Ours had almost no C#5 there. They play the chord-hit
    instrument on the percussion channel, which is free on steps 8, 13 and 16 in those bars. The
    instrument's gain is 2 (was 1.4), and the phrase hits' cells are 3.1 dB lower to keep them.
  - **Bed width:** channel width above 250 Hz on the bed and bed-low channels, set per section by
    a step song lane: 0.25 in bars 33-64, 0.7 in bars 65-92 (the stab's lower octave) and 0.64
    in bars 109-136.
  - **Snare-tail layer:** in bars 5 to 32 a hat hit 18 dB down plays 75 ms after each snare, on
    the noise-top channel (silent until bar 105), with channel width 2 above 4 kHz. ld1's snare
    attack is narrow and its tail above 5 kHz is wide. The layer leaves the attack narrow.
  - **Outro pads:** +6 dB in bars 137-144 and +4 dB in bars 145-147 (were -12 and -10), and the
    fade starts from 0 dB at bar 148. ld1's D#4 and F#4 sit only 6 to 11 dB under its D#5 there.
- **Results** (ld1, before, after). Low-mid figures are third octaves of the mix, relative to its
  total power (Hann 8192, 50% overlap). Side/mid figures are `cmp2.py` on the mix.

  | Gap | Measure | ld1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Low mids, bars 17-32 | 317 / 400 / 504 Hz | 0 | -2.2 / -3.4 / -2.6 | -0.2 / -1.4 / -0.2 |
  | Low mids, bars 33-64 | 317 / 400 / 504 / 635 Hz | 0 | -3.3 / -3.7 / -1.1 / +2.7 | -1.2 / -1.2 / +0.3 / -0.2 |
  | Low mids, bars 65-92 | 317 / 400 / 504 Hz | 0 | -1.4 / -3.3 / -4.5 | -0.0 / -1.7 / -2.4 |
  | Low mids, bars 93-108 | 317 / 400 / 504 Hz | 0 | -3.3 / -4.8 / -2.8 | -1.5 / -3.0 / -1.8 |
  | Low mids, bars 109-136 | 317 / 400 / 504 Hz | 0 | -1.4 / -1.4 / -4.0 | +0.2 / -0.5 / -2.5 |
  | Outro low mids, bars 137-144 | 317 / 400 / 504 Hz | 0 | -2.3 / -5.2 / -0.4 | +0.6 / -1.6 / +0.2 |
  | Outro low mids, bars 137-144 | 300-600 Hz power share | 2.9% | 2.2% | 2.8% |
  | Percussion, bars 37-64, odd-bar hit | 317 / 400 / 504 Hz, 100 ms from its onset, re the mix's 30-90 Hz | -12.6 / -10.5 / -14.8 | -61 / -58 / -8.2 | -14.5 / -4.9 / -11.6 |
  | C#5, bars 105-112 | long-term C#5 against D#5 (`notelvl.py`, mix) | +2 | -6 | +1 |
  | Width in peak 2, bars 109-136 | side/mid, 150 Hz-1 kHz | -10.4 | -11.8 | -10.4 |
  | Width in peak 2, bars 109-136 | side/mid, 300-600 Hz | -7.0 | -11.5 | -7.9 |
  | Width, bars 33-64 / 65-92 | side/mid, 150 Hz-1 kHz | -17.9 / -10.6 | -19.0 / -11.5 | -17.9 / -11.5 |
  | Intro width, bars 5-20 | side/mid, 150 Hz-1 kHz / 1-5 kHz / above 5 kHz | -27.4 / -17.5 / -13.2 | -30.2 / -16.2 / -21.0 | -30.3 / -16.0 / -13.2 |
  | Intro width, bars 21-24 / 25-32 | side/mid above 5 kHz | -10.8 / -11.5 | -17.4 / -14.2 | -11.5 / -11.0 |
  | Snare tail, bars 9-20 | side/mid above 5 kHz at step 6 / step 5 (the attack) | -1 / -25 | -13 / -26 | -5 / -25 |
  | Snare room, bars 5-20 | 1.5-5 kHz mean error, 80-440 ms | | 3.5 dB | 3.4 dB |

- **Regression checks** (full renders, before and after):
  - RMS moves by 0.1 dB at most in every section.
  - The power shares below 300 Hz move by 0.6 points at most. The 50-90 Hz share falls 0.3 to 0.6
    points and the 90-150 Hz share 0.3 to 0.5 points, as the bass now has more harmonics. The
    150-300 Hz share rises 0.3 to 0.6 points, towards ld1 except in bars 65-92 and 109-136, where
    it ends 0.2 points over.
  - Third octaves: only 252 to 635 Hz move by more than 1 dB, all towards ld1. In the outro, 2 to
    4 kHz falls 0.4 to 0.7 dB relative to the total, as its low mids rose.
  - The first pass's closed gaps hold. The kick knock (centred window, our kick) reads -15.6 to
    -15.9 (was -15.3 to -15.9), and -15.8 / -14.5 / -14.0 in the mix (was -15.9 / -14.5 / -13.8).
    Peak 2 at 1-5 kHz and above 5 kHz reads -6.5 / -5.1 (ld1 -6.4 / -5.3). The other stem above
    5 kHz reads 3.4 in peak 2 and -7.2 in bars 25-32, as before.
  - The older closed gaps hold. The bass bounce reads C#2 +0 at 240 ms (was the same). The
    breakdown floor (other stem, 250-1000 Hz between hits) is -19.9, as before.
- **Peak 2 has free channel time.** The percussion channel is free on steps 8, 13 and 16 from bar
  98, and the noise-top channel is free until bar 105. The low-tom channel plays only its fills,
  and toms 1 and 2 are 28 dB down in peak 2. No part needs a 17th channel.
- **The width of the other stem now reads wider than ld1's.** In peak 2 our other stem reads
  -2.5 dB at 150 Hz-1 kHz (ld1 -4.4), and in bars 33-64 -8.2 (ld1 -14.3). Our mix matches ld1's,
  so the separated other stem misses some of ld1's wide low mids. The mix is the direct reading.
- **The breakdown's 1 kHz gap is mostly relative.** In bars 93-108 the drums and other stems match
  ld1 at 1008 Hz (0.0 and -0.1 dB). The mix dip comes from 1270 Hz, which is 2 dB over from the
  kick knock.
- **Tried and reverted:**
  - Bass channel drive 0.65 and sub `harmonic2` 0.4. Drive added little, and the 2nd harmonic
    lands under 200 Hz.
  - A lower bass low-pass (300 and 380 Hz) from bar 33. Our bass stem is 2 to 3.5 dB over ld1's at
    317-400 Hz from bar 33, but the channel drive after the filter makes the harmonics above
    500 Hz. The mix and its width moved by 0.4 dB at most.
  - Stab voicings with A#4 and C#5: A#4 C#5 D#5 F#5 on steps 1, 9 and 16 in peak 2, and A#4 D#5
    F5 on steps 14 and 3 in bars 67-76. The 504 Hz third moved 0.5 dB at most, and peak 2 at
    1-5 kHz went 0.6 dB narrower.
  - The pads' C# at 0 dB (was -10). The pads are too quiet in peak 2 for it to matter (504 Hz
    moved 0.2 dB).
  - A chord-hit detune of 2 (was 14), to stop the C#5 hits beating. It made the phrase hits
    narrower: bars 5-32 at 150 Hz-1 kHz went 0.5 dB further from ld1. Beating does not change the
    mean power.
  - A brighter room before bar 21 (reverb damping 10 to 12 kHz, the snare cutoff 9 kHz). Above
    5 kHz reached only -18.3 dB, and 1-5 kHz went wider than ld1.
  - Snare E 0.8 to 1.2 before bar 21, with room send 0.35 to 0.5. Room 0.5 made 1-5 kHz 4 dB wider
    than ld1. With room 0.35 the room error rose to 5.2 dB.
  - The snare and clap EQ at 3 kHz +7 dB and 3.2 kHz +8 dB. 2.5-3.2 kHz rose 1 dB, but so did
    1.6 kHz, away from ld1.
- **The remaining gaps are in §25.4.2.**

### 21.11 Tuning pass on M17 (28 November 2026)

A pass against the gaps in §25.4.2, on the M17 engine `m17-915024cc.wasm` (SHA-256 `915024cc…`).
Only `demoLowDrift.ts` changed. Scratch files are in
`~/.cache/dub-techno-sep/work/tune-lowdrift-m17/`. The final mix is `fin/mix.f32` (SHA-256
`38f20469…`), the exact channel renders are in `fin/`, and `battery.sh` reruns every check below.

- **Baseline:** `render.ts --demo=low-drift --rate 44100` gives SHA-256 `38bf1f0a…`, as expected. The
  full `demo-stem.ts` render is byte for byte §21.10's `final.f32` (`9be3ebe1…`).
- **§21.10's figures hold on the exact render.** §21.10 measured its low mids and peak-2 width on
  cut renders made with the old `--chase`. On the full render they read the same to 0.1 dB: 504 Hz
  -2.4 in bars 65-92 and -2.5 in bars 109-136, 400 Hz -3.0 in bars 93-108, and side/mid -10.4 at
  150 Hz-1 kHz in peak 2.
- **What the gaps were:**
  - **Peak 1's low mids are a missing accent.** ld1's hits on step 14, and on step 3 in peak 1,
    are 10 to 16 dB over its other stab hits at 400 to 800 Hz. At 1 to 2 kHz they are level with
    them. They are short (12 to 20 dB down by 120 ms). Ours were level with the other hits.
  - **The stab's lower octave was too low.** ld1's peak-1 hits hold D#4, F#4, A#4 and C#5, with
    A#3 12 to 29 dB down. Ours was A#3 D#4 F#4.
  - **Peak 2 lacks the held body.** Between the stab's hits ld1 holds D#4 F#4 A#4 C#5 D#5. Our
    C#5 there was 3 to 4 dB short in the mix and 7 to 12 dB short in the other stem.
  - **The breakdown lacks a low triad.** ld1's breakdown hits hold D#4, F#4 and A#4 under the
    high notes. Ours held C#5 D#5 G#5 only.
  - **The intro is narrow because the bass is mono.** ld1's bass stem has side 24 to 40 dB under
    its mid at 150 Hz-1 kHz before bar 33. Our bass had no side at all.
- **What changed:**
  - **Lower octave:** D#4 F#4 A#4 C#5 (min7 on D#4, the C# 4 dB down) in bars 67 to 92, in place of
    A#3 D#4 F#4.
  - **Peak-1 accents:** on the pad channel, which is free in bars 65 to 92, at fader 1.5. Step 14
    in bars 67 to 92 and step 3 (3 dB down) in bars 77 to 92, gated to 100 ms. The lift plays
    F#4 A#4 C#5 D#5, as ld1's lift accent peaks near 500 Hz. Peak 1 plays C#5 D#5 F#5 A#5, as
    ld1's peaks near 630 to 800 Hz. Step song lanes set the pad channel's width (0.6 above 300 Hz)
    and cutoff (2.5 kHz) in bars 65 to 92, and its cutoff back to 18 kHz at bar 93.
  - **Peak-2 accents:** C#5 D#5 F#5 A#5 on steps 3 and 14 in bars 109 to 132, 2 dB under the
    stab's level, on the toms channel (toms 1 and 2 are 28 dB down there). They lean ±0.4,
    changing side each bar.
  - **Pads:** their C# is level with the other notes (was 10 dB down). The low pad is 6 dB up in
    bars 109 to 132.
  - **Breakdown triad:** a D#4 minor triad under each stab hit in bars 93 to 104, on bed low, at
    fader 1.0. It decays at E 1.5 and its channel closes to 2.5 kHz.
  - **Bass width:** channel width above 150 Hz, set by a step song lane: 0.03 in bars 9-12, 0.035
    in bars 13-16, 0.09 in bars 17-32 and 0 from bar 33. The mono sum does not change.
- **Results** (ld1, before, after). Low-mid figures are third octaves of the mix relative to its
  total power (`lm.py`, Hann 8192, 50% overlap). Per-step figures are third-octave levels in the
  80 ms after the step on the other stems (`stepbands.py abs`). ld1's mix is 4.6 dB louder than
  ours (RMS -10.9 against -15.5 dBFS), so its absolute per-step levels read about 4.6 dB high.
  Side/mid figures are `cmp2.py` on the mix.

  | Gap | Measure | ld1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Low mids, bars 65-76 | 400 / 504 / 635 Hz | 0 | -1.7 / -2.9 / -1.3 | -1.4 / -1.4 / -0.1 |
  | Low mids, bars 77-92 | 400 / 504 / 635 / 800 Hz | 0 | -1.7 / -1.8 / -1.2 / -3.9 | -1.6 / -0.3 / +0.0 / -2.3 |
  | Low mids, bars 65-92 | 400 / 504 / 635 / 800 Hz | 0 | -1.7 / -2.4 / -1.2 / -3.2 | -1.5 / -0.9 / -0.0 / -1.9 |
  | Low mids, bars 93-108 | 317 / 400 / 504 / 1008 Hz | 0 | -1.5 / -3.0 / -1.8 / -1.3 | -0.2 / -0.8 / -0.2 / -0.1 |
  | Low mids, bars 109-136 | 400 / 504 / 635 / 800 Hz | 0 | -0.5 / -2.5 / -0.9 / -2.3 | -0.3 / -1.1 / +0.9 / -0.7 |
  | Lift accent, bars 67-76 | step 14 at 500 / 630 Hz | 51 / 46 | 42 / 35 | 47 / 43 |
  | Peak-1 accents, bars 77-92 | steps 1 / 3 / 14 at 794 Hz | 41 / 48 / 53 | 40 / 37 / 38 | 40 / 44 / 45 |
  | Peak-2 accents, bars 109-132 | steps 1 / 3 / 14 at 794 Hz | 45 / 45 / 49 | 42 / 37 / 39 | 41 / 45 / 46 |
  | Accent width, bars 77-92 | step 14 side/mid at 630 Hz | +2 | -9 | -4 |
  | Peak-2 C#5, bars 113-132 | mix, per 4 bars (`notelvl.py`) | 28 to 33 | 20 to 24 | 25 to 30 |
  | Breakdown floor, bars 95-104 | other stem, 250-1000 Hz between hits / peak | -16.3 / 29.8 | -19.3 / 28.1 | -16.1 / 30.0 |
  | Intro width, bars 5-20 | side/mid, 150 Hz-1 kHz / below 150 Hz | -26.4 / -40.3 | -30.5 / -54.3 | -26.3 / -41.5 |
  | Groove width, bars 21-24 / 25-32 | side/mid, 150 Hz-1 kHz | -23.3 / -22.8 | -32.4 / -27.2 | -23.7 / -22.6 |

- **Harmony** (`repet.py ... stab` on both other stems). Every note read is in D# minor. The
  changed steps read closer to ld1:

  | Bars, step | ld1 | Before | After |
  | --- | --- | --- | --- |
  | 77-92, step 3 (bar 1) | A#4 D#5 F#5 | A#3 D#4 | D#4 C#5 D#5 F#5 A#5 |
  | 77-92, step 14 (bar 2) | D#4 A#4 D#5 F#5 A#5 | D#5 A#5 | C#5 D#5 F#5 A#5 D#6 |
  | 109-132, step 14 (bar 2) | D#4 F#4 A#4 D#5 A#5 | D#5 F#5 A#5 D#6 F6 | C#5 D#5 F#5 A#5 D#6 |
  | 93-108, step 1 (bar 2) | D#4 F#4 A#4 D#5 A#5 | C#5 D#5 G#5 C#6 D#6 | D#4 F#4 A#4 C#5 D#5 |
  | 69-76, step 14 (bar 2) | D#4 F#4 A#4 | none | F#4 A#4 C#5 D#5 A#5 |

- **Regression checks** (full renders, before and after):
  - RMS moves by 0.1 dB at most in every section.
  - The power shares below 300 Hz move by 0.7 points at most. The 50-90 Hz share falls 0.3, 0.6 and
    0.5 points in bars 65-92, 93-108 and 109-136, away from ld1 in the last two (ld1 70.8 and
    67.0, now 68.9 and 66.2). The 90-150 Hz share moves 0.2 points at most.
  - Side/mid: bars 5-32 at 150 Hz-1 kHz -29.9 to -24.6 (ld1 -24.7), and below 150 Hz -53.0 to
    -38.9 (ld1 -40.0). Bars 65-92 at 150 Hz-1 kHz -11.5 to -10.8 (ld1 -10.6) and at 1-5 kHz -9.0 to
    -8.7 (ld1 -7.2). Bars 93-108 at 150 Hz-1 kHz -12.0 to -11.6 (ld1 -12.2, 0.4 dB away). Bars
    109-136 at 150 Hz-1 kHz -10.4 to -10.0 (ld1 -10.4, 0.4 dB away).
  - Third octaves (`cmp2.py --fine`): outside 317 Hz to 1 kHz, no third moves by more than 0.7 dB.
    The largest move away from ld1 is the outro's 2 kHz (-0.5 to -1.2). In bars 65-92, 1 kHz goes
    from +0.9 to +1.3.
  - `arrdiff.py` keeps its offset (-6.6 dB). In the peaks 250-600 Hz and 600 Hz-1.5 kHz move from 0
    or +1 to +1 or +2, towards the other bands' +2. Bars 145-148 read 1 dB lower at 1.5-4 kHz.
  - The closed gaps hold. Before bar 67 the mid of the mix is unchanged (it differs by -84 dB), so
    every gap measured there stands. The kick knock in the mix reads as before in every section
    (-14.5 in bars 65-92). The C#5 hits in bars 105-112 read 0 dB against D#5 (ld1 +2, before +1).
    The other stem above 5 kHz in peak 2 reads 2.3 (ld1 1.9, before 3.4). The outro's 300-600 Hz
    share is 2.8% (ld1 2.8%).
  - Voices: peak 2 reaches the 32-voice limit for 1 to 3% of the time in each 4 bars, as before
    this pass. Bars 65 to 104 peak at 26 to 28 voices (were 21 to 26).
- **Tried and reverted:**
  - The accent on bed low at the lower octave's fader. Even at the top of the cell range it moved
    800 Hz only 0.4 dB. The pad channel gave the headroom.
  - The chord-hit instrument with min11 for the accent. It put 635 Hz 2.7 dB and 1 kHz 1.5 dB over
    ld1 in peak 1.
  - min11 in third inversion (C#5 D#5 F5 F#5 G#5 A#5) for the peak accents. It matched the bands
    within 0.6 dB of the final voicing but added F5 and G#5, which ld1's step 14 does not hold.
    min7Open and a spread min7 lost 0.5 to 1.7 dB at 800 Hz, and the spread min7 put peak 2's
    317 Hz 1.2 dB over.
  - Accent width 1 (and 1.5) in bars 65-92 without the low-pass. Above 5 kHz went 2 dB wider, away
    from ld1. With the 2.5 kHz low-pass, width 1 made 150 Hz-1 kHz 0.9 dB too wide.
  - The peak-2 accent on the perc channel. It also lowered the outro's 2 kHz by 1.1 dB, at any
    level and even when it stopped at bar 120. No single channel group showed the change, only the
    full mix. The cause was not found. On the toms channel the outro moves 0.5 dB at most.
  - Both pads 9 dB up in peak 2. D#5 and F#5 went 3 to 6 dB over ld1. The low pad 9 dB up gave
    504 Hz -0.5, but C#5 2 to 4 dB over ld1.
  - A peak-2 accent at the stab's level or louder. Step 14 stood 6 to 8 dB over step 1 at 630 to
    794 Hz, against ld1's 1 to 4 dB.
  - The breakdown triad at the stab's short decay (E 0.5) and fader 1.5. 400 Hz reached -1.3, but
    the dips between hits deepened to -22.2 dB (ld1 -16.3). At E 2 the floor rose to -13.6.
  - The bass width crossover at 220 Hz. 150 Hz-1 kHz lost 1 to 2 dB of side and below 150 Hz went
    3 to 7 dB narrower than ld1.
- **The breakdown's chords may change bar by bar.** Per-step readings of ld1's other stem in bars
  93 to 108 suggest C# F# G# (bar 99), F# major (bars 102 and 104) and a G# fifth (bar 108) among
  the D# minor hits. The readings are noisy, as the tom partials smear them. This pass kept one
  chord.
- **The remaining gaps are in §25.4.2.**

### 21.12 Tuning pass on M19 (29 November 2026)

A pass against the first two rows of §25.4.2, on the M19 engine `m19-2d919050.wasm`. Only
`demoLowDrift.ts` changed. Scratch files are in `~/.cache/dub-techno-sep/work/m19-passes/low-drift/`.
The final mix is `fin/mix.f32` (SHA-256 `031608f8…`) and `final.wav` (`93163d0f…`, peak -2.3 dBFS,
RMS -16.0). The exact channel renders are in `fin/`. `ev.py`, `env3.py`, `notes.py`, `acc.py` and
`bk2.py` rerun the readings, and `regfine.sh`, `cmp.sh` and `voices2.ts` the checks.

- **Baseline:** the renders match §21.11's byte for byte (`62b50469…` and `38f20469…`).
- **What the gaps were:**
  - **Peak 1's 800 Hz accent is not an accent on every bar.** ld1's steps 14 and 3 carry about 20
    single hits in bars 69 to 92. Each is one or two almost pure notes, 10 to 20 dB over the same
    step in the bars around it, and no two bars are alike. Ours had the same chord on every bar.
  - **The low mids are a swept percussion that never stops.** In ld1's mix, even bars 18 to 134
    have a hit on step 7 (falling from 750 Hz to D4 in 75 ms) and step 8 (to C#4). Bars 37 to 92
    add a fall on step 2 of even bars (to A#3) and on step 14 of odd bars (to C#4). Each keeps
    its level within 2 dB from its first bar to its last, though Demucs moves it between the drums,
    bass and other stems. Ours played only step 7 (bars 36 to 66, 86 to 88 and 98 to 134) and
    step 14 (bars 37 to 65, and three bars later), 3 dB too loud and from the wrong pitch.
  - **The breakdown is not one chord.** 30 hits in bars 93 to 108 hold their own notes.
- **What changed:**
  - **Swept percussion:** two kick-type instruments (a sine falling 18 or 15 semitones) on the
    percussion channel, in the bars above. They replace the low-mid percussion, tom 3 and the soft
    clicks of bars 17 to 24, which were this part read from separate stems. Tom 1 sets its own pan.
  - **Accents of the lift and peak 1:** 20 hits on an own sine instrument. The first note plays on
    the pad channel (fader 1.5, width 0.7 above 300 Hz) and the second on the bed channel. They
    replace §21.11's chord accents in bars 67 to 92. The lower octave loses its step 3.
  - **Breakdown notes:** 30 hits on the bed channel, at fader 1.5 and duck 0.1 from a step song
    lane. Single notes, and pairs and triads from nine song chords. They replace the D#4 triad on
    those hits. The other triads are 5 dB lower. The C#5 hits in bars 102 and 103 are 4 dB louder.
- **How the breakdown notes were accepted.** Each note reads -22 dB or more (150 ms, re the
  section's RMS) at its step in ld1's mix, with no Demucs, and is in `repet.py` (8-bar layer minus
  the 2-bar layer) on the other stem. The mix and the other stem agree within 1 dB on 56 of 58 notes
  (bar 104's D#4 and bar 108's G#4, on step 8, differ by 2 and 3 dB, where the percussion overlaps).
  The line rises 8 dB or more at its step in the mix on 55 of 58. The two readings are not wholly
  independent, as the stem is made from the mix, but a note that Demucs invented would not be in the
  mix, and a tom partial would recur in every bar. `lagcorr.py` was read after the notes were chosen.
  Confirmed readings: bar 99 step 1 C#4 F#4 G#4 C#5, bar 102 step 8 F#4 A#4 C#5 (F# major), bars 99
  and 103 step 16 F#4 A#4 (the F# readings of bars 100 and 104 are their tails), bar 108 G#4 G#5 on
  step 8, and D#5 over F#4 G#4 on step 16.
  Bar 100 has no hit of its own, and bars 93 to 96 and 101 only step 14. The D#4 triad stays on all
  other hits. Weak readings (bar 98 step 14, bar 107 step 14) were left alone.
- **Results** (ld1, before, after). Low-mid figures are third octaves of the mix relative to its
  total power (`lm.py`, Hann 8192, 50% overlap). Per-note figures are Hann 110 ms and 150 ms windows
  of the mix re its own RMS over the section. Per-step figures are `stepbands.py abs` in 80 ms.

  | Gap | Measure | ld1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Low mids, bars 65-76 | 400 / 504 Hz | 0 | -1.4 / -1.4 | -0.9 / +0.2 |
  | Low mids, bars 77-92 | 400 / 504 / 635 / 800 Hz | 0 | -1.6 / -0.3 / +0.0 / -2.3 | -0.4 / +0.3 / +0.9 / +0.6 |
  | Low mids, bars 33-64 | 317 / 400 / 504 Hz | 0 | -1.2 / -1.2 / +0.3 | -0.5 / -0.9 / -0.5 |
  | Peak-1 accents, bars 77-92 | steps 1 / 3 / 14 at 794 Hz, mix | 41 / 49 / 53 | 36 / 42 / 42 | 36 / 45 / 48 |
  | Same, over step 1 | mix, steps 3 / 14 | 8 / 12 | 6 / 6 | 9 / 12 |
  | Same, other stem | steps 1 / 3 / 14 at 794 Hz | 41 / 48 / 53 | 40 / 44 / 45 | 40 / 47 / 50 |
  | Accent notes, bars 69-92 | mean error of 32 notes, 110 ms, mix | 0 | 13.0 | 1.1 |
  | Breakdown notes, bars 93-108 | mean error of 58 notes, 150 ms, mix | 0 | 14.3 | 1.6 |
  | Breakdown, `lagcorr.py` at lag 0, 290-1200 Hz, mix, 8 bars | bars 93-100 / 101-107 | | 0.44 / 0.61 | 0.51 / 0.72 |
  | Step-7 percussion, 450-900 Hz, even bars | 18-64 / 66-92 / 94-134, 100 ms, median | -9 / -9 / -9 | -11 / -20 / -14 | -10 / -10 / -10 |
  | Step-2 percussion, 355-449 Hz, even bars | 37-64 / 66-92 | -7 / -8 | -25 / -15 | -12 / -10 |
  | Step-8 percussion, 355-449 Hz, even bars | 18-64 / 66-92 / 94-134 | -12 / -12 / -12 | -26 / -21 / -26 | -16 / -16 / -15 |
  | Step-14 percussion, 355-566 Hz, odd bars | 37-64 / 65-92 | -7 / -7 | -4 / -14 | -8 / -8 |

- **Regression checks** (full renders, before and after):
  - RMS moves by 0.1 dB at most. Power shares below 300 Hz move by 0.5 points at most (50-90 Hz in
    bars 65-92: 66.9 to 66.4, ld1 67.1).
  - Side/mid: 150 Hz-1 kHz in bars 33-64 -17.9 to -18.4 (ld1 -17.9), bars 65-92 -10.8 to -10.5
    (ld1 -10.6), bars 93-108 -11.6 to -12.1 (ld1 -12.2). Elsewhere 0.4 dB at most.
  - Third octaves (`cmp2.py --fine`) in bars 5-144: no band outside the target moves 1 dB or more.
    Bars 17-32 at 635 Hz -0.4 to +0.4 and at 504 Hz -0.5 to +0.3, bars 93-108 at 635 Hz -1.5 to
    +0.6. On `lm.py` the largest move away is 635 Hz in bars 77-92, 0.0 to +0.9.
  - Recorded exception: bars 145-148 at 1600, 2016 and 2540 Hz fall 1.1 to 1.3 dB. No note there
    changed. See the next point.
  - The kick knock reads -14.6 in bars 93-108 (was -15.0) and within 0.1 elsewhere. C#5 in bars
    105-112 is level with D#5 (was the same). The other stem above 5 kHz and bars 25-32 are
    unchanged. The breakdown floor is -17.1 (ld1 -16.3, was -16.1).
  - Voices: bars 101-104 peak at 30 (were 28), bars 105-136 are at 32 as before, for the same 1
    to 3% of the time. Bars 41-44 peak at 31 (were 32).
- **The outro row is random-stream use.** The unchanged module with seeds 1778 to 1780 moves
  137-144 at 1008 Hz by up to 0.7 dB and 1600 Hz by 0.9 dB, and bars 145-148 at 2540 Hz by 2.4 dB. The
  tuning pass moves the outro by 0.6 dB, within that spread.
- **Tried and reverted:** the accent as a saw chord (§21.11's) and as a stab-type single note, which
  is 17 dB too quiet. A stab-type note with two detuned voices beats to a null at 200 ms. An accent
  width of 1 made 150 Hz-1 kHz 1.4 dB too wide. Sweeps held at one level with a 20 ms attack, at
  -9.5 and -10.5 dB, put 317 Hz 2 dB over in bars 17-32. At -11.5 and -13 dB it was 1.2 over. The
  sweeps at -8 dB with a decay put 504 Hz 1.7 dB over there.
- **Tests:** two in `instruments.test.ts` fail. "every demo has 16 instrument slots, but Salt Lantern
  has 18" and "with 16 slots the blob is the version 17 blob" hold a 16-slot Low Drift, and Undertow
  is changed by another pass. Low Drift now has 19 slots. The rest pass (206 of 208).
- **Remaining:** the step-8 hit is 4 dB and the step-2 hit 2 to 5 dB short at 355-449 Hz, and
  504/635 Hz of step 8 about 6 dB. The step-14 and step-3 accents are 6 and 9 dB narrower than ld1's
  at 630 Hz (side/mid -4 and -7, ld1 +2). Wider put the section's 150 Hz-1 kHz over. See §25.4.2 for
  the rest.
