# Demo: Night Ferry

§37. An original demo, not modelled on a recording.

## 37. Night Ferry (11 December 2026)

The user asked for "a new unique demo song given each demo track as inspiration". Night Ferry
(`web/src/model/demoNightFerry.ts`) is 104 BPM in G minor, 128 bars and a tail (about 5 minutes),
on 20 channels and 20 instrument slots. Its key and tempo are new to the demos, and its parts are
written for it. Each earlier demo lends one idea:

| Demo | Idea in Night Ferry |
| --- | --- |
| Deep Station | The main stab on the "and" of beat 3 into a dotted echo, a quiet wide pad, two dub macros |
| Undertow | A chord bed that swells on every beat (synced saw-up volume LFO), a melody in the middle of the song, vinyl crackle |
| Low Drift | A bass that slides down a fourth after each hit, tonal toms at phrase ends, a high blip in a 6-bar cycle panned right |
| Halflight | A held tone that wanders a few cents (random pitch LFO), a sub pulsing every 16th (synced saw-down volume LFO), a ratcheted clap, a noise swell into the breakdown |
| Pale Harbour | A booming kick with a long tail, a bright upper stab on steps 7 and 15 into the echo, a hiss that pumps with the kick |
| Salt Lantern | A mono riff of five unison saws and noise through a resonant filter that sweeps open after each hit (M20), with a chromatic fall G, F#, F every bar |

### 37.1 Form

- **Harmony:** an 8-bar cycle, Gm9 for three bars, Ebmaj7, Gm9 for two, Cm9 and D7sus4. The
  breakdown turns Cm9, Cm9, Ebmaj7, D7sus4. The stab plays the full chord, the bed a four-note
  form and the upper stab and pad a triad.
- **Bars:** 1-8 bed, crackle and hiss. 9-16 the kick at half time, the blip and the held tone.
  17-32 the groove (sub and stab, clap and hats from 25). 33-48 the upper stab, pad and toms, the
  bass from 41. 49-64 the melody, the riff from 57 and a swell into 65-80, the breakdown without
  drums. 81-112 the peak, the melody again from 97. 113-128 the outro thins to the bed, the tone
  and the echo.
- One pattern per 4 bars (32), built from absolute bar numbers as Halflight's are, and seven song
  lanes (bed and stab filters and levels, delay feedback swells, the riff's filter, hiss and kick
  levels).

### 37.2 Measured

- **Levels alone in the peak (bars 81-96):** kick −16, sub −15, bass −24, bed −29, stab −28,
  riff −28.5, pad −35, high −36, clap −33, hat −38, tick −44, hiss −48 dB. The low end leads,
  as in the other demos.
- **Mix:** peak −1.0 dBFS (limiter), −14.8 dBFS RMS. The mids rise through bars 33 to 64, open
  in the breakdown, and are fullest in bars 97 to 112.
- **Voices:** the engine has 32. The first version reached 32 from bar 29 and stole voices from
  bar 33. Triads on the upper stab and pad, a four-note bed struck only on chord changes,
  shorter releases, no stab push in the peak, the upper stab resting while the melody plays and
  on step 15 at phrase ends bring the most to 30, with no overflow flag in the whole song.
- **The user's note:** "The hiss is overpowering." It was −38 dB alone in the peak, at 1 to 9 kHz.
  It is now 10 dB lower (fader 0.16) with its top at 6 kHz.

### 37.3 Checks

The demo tests (valid as written, saves and loads), the instrument-slot test, the Japanese
description, and "Night Ferry renders with sound in every section, under the limiter's ceiling"
in `tools/integration.test.ts` pass. It plays in the browser with no errors.

### 37.4 Status

Built and pushed (`b4a1d43`). The melody was then rewritten (§37.5).

### 37.5 The melody (11 December 2026)

The user's note: "The tone is cheesy/light like an old nintendo game, the pattern of the melody
is predictable and uninteresting, and the tone of the notes is uninteresting." The first melody
was a stepwise 8-bar tune in G natural minor (D C Bb, A G, Bb C D and a run up into a held D),
nearly every note on a strong beat, on one saw with no detune and sustain 0.8.

- **Sound:** a dark, detuned pluck. Three saw and pulse oscillators (unison 3, detune 11), a
  little sub and noise, a resonant 12 dB low-pass at 320 Hz with a fast envelope (32 semitones,
  0.16 s) and velocity to filter (14 semitones), so accents are brighter. Drift 6 cents.
  Decay 0.45 s, sustain 0.12, gated notes. Delay send 0.45, reverb 0.5, high-pass 200 Hz.
- **Pattern:** a motif in a 12-step cell (3 beats), so it drifts against the bar and lines up
  again only every 3 bars. D5, a fifth down to G4, a fourth up to a changing note (C5, F5, C5,
  Bb4). D and G belong to every chord of the cycle, and the changing note colours the chords
  under it. Accents run in a 5-hit cycle against the cell's 3 hits. Every fourth cell throws its
  first note into the echo. The first time it plays only the first note for 4 bars. The second
  time adds A5 in every third cell, and the cycle of changing notes has A4 in place of the second C5.
- **Filter lane:** the melody channel's cutoff opens from 900 Hz to 2.5 kHz over bars 49-64, and
  from 1.4 to 4 kHz over 97-112 (an eighth song lane).
- **Measured:** the hits alone (90th percentile of 100 ms RMS, bars 53-64) are −28 dB with the
  fader at 1.2, under the stab's −25. Voices stay at 30 at most, with no overflow. The render
  test passes.
