# Demo: Undertow, from ps1

§20.5, §20.12, §20.14, §20.21, §20.22 and §20.24. This is a record of implemented work. Section
numbers are those of the original single `PLAN.md`, so references such as §21.2 in code comments
still apply. Gap lists here are as measured on the date given. The current open items are in
`../pending/open-items.md`.

### 20.5 Second demo: Undertow (15 November 2026)

- **Source:** the user asked for a new demo with their track ps1 (in `input/songs`, not in git)
  as its base, kept close to it. The other three of their tracks (p1, p2, ld1) were analysed for
  context: 112, 105 and 100 BPM, all with a dark, sub-heavy balance.
- **What ps1 measures:**
  - 112 BPM and 7.6 minutes. One chord, E minor 9 voiced B3 D4 E4 F#4 G4, for the whole song.
  - A four-on-the-floor kick that sweeps from about 186 Hz to about 50 Hz with a 45 ms time
    constant. An E1 sub with clear second and third harmonics, which plays the "and" of beat 1
    and the last 16th of beat 2 in each half bar.
  - Short offbeat hats, and a soft presence hit on beats 1 and 3.
  - A continuous chord bed that pumps slightly, very little delay, and a level within 2.5 dB of
    peak from 40 to 160 Hz.
  - Arrangement in bars: 1 to 8 chord intro, 9 kick and sub, 33 hats, 57 to 64 breakdown (lows
    14 dB down), 65 to 168 a 6 dB build of the chord, 169 to 192 the hats fade, 193 to 212 outro.
  - The kick's phase drifts after about 4 minutes, so the recording was probably played live.
- **The demo** (`model/demoUndertow.ts`) follows that plan with original patterns and sounds.
  The sub doubles an octave up on a spare channel, because the engine's saturation adds only odd
  harmonics. The hats alternate left and right through a step lane on pan. At the user's request,
  soft vinyl crackle runs underneath (1.5 ms pops at about 12 a second, peaking near −28 dBFS).
  It has two macros, "Deep" and "Drop".
- **Measured against ps1:**

| | ps1 | Undertow |
| --- | --- | --- |
| RMS / peak / crest | −17.0 / −1.4 dBFS / 15.1 dB | −16.6 / −0.8 dBFS / 15.7 dB |
| Power 20-50 / 50-90 / 90-150 / 150-300 Hz | 24 / 33 / 31 / 11% | 21 / 41 / 26 / 9% |
| Centroid, 85% and 95% roll-off | 102, 145, 194 Hz | 101, 140, 188 Hz |
| Third-octave bands, 40 Hz to 10 kHz | | all within 5 dB, most within 2 dB |
| Side/mid above 5 kHz | −1.9 dB | −8.7 dB |
| Mid-band floor between hits | −14.0 dB | −11.8 dB |

  The highs are narrower and the bed is steadier than in ps1. Both can move further once the
  user has listened.
- **App:** a demo registry (`model/demos.ts`) and a "load demo" picker in the Song panel. The
  render tool takes `--demo=KEY`.

### 20.12 Undertow's melody (15 November 2026)

- The user noted that Undertow lacked ps1's melody. ps1's spectrum was folded over 8-bar periods
  across its main section, and the static chord bed's median was subtracted per semitone. That
  showed an 8-bar phrase in E natural minor, F#4 to E5 around A4 and C5, repeating in 16ths.
  Odd bars rest on F#4 and climb, even bars move between A4 and C5, and bars 4 and 8 turn
  through G4, E4 and E5.
- Correlating each 8-bar block with that phrase puts it from about bar 77 to bar 176. Its
  255 to 760 Hz band rises by about 2 dB when it enters.
- The kick's 9th harmonic shows as an A4 on every beat in both songs. That confirms ps1's kick
  is tuned near G1, as Undertow's is.
- Undertow now plays the phrase on a melody channel (12), with a soft mono pluck into the delay
  and reverb. It enters at bar 77 and stays to bar 176, a little louder at each build stage.
  The bed steps down after it, as ps1's mids fall from bar 177. From bar 89 the band level is
  within about 0.6 dB of ps1's. The entry step is gentler (0.7 dB), so the melody sits inside
  the mix rather than on top of it.

### 20.14 Undertow's top layer (15 November 2026)

- The user heard that ps1's top layer was still missing: subtle clicks and chords over the top.
  The earlier analyses had stopped at 1.5 kHz. A spectrogram from 500 Hz to 11 kHz and three
  measurements found three parts:
  - **A sustained high chord**, F#5 B5 C#6 E6 (exactly F#7sus4) alternating with F#5 B5 D6 E6.
    Beat by beat, its tones stand 12 to 20 dB above their neighbours in the intro and early
    sections, and 4 to 5 dB later.
  - **A bright hit on beats 1 and 3:** a noise body from 1.3 to 2.6 kHz (every semitone there
    rises about equally against beats 2 and 4) with a pitched ring at G#7, 3.3 kHz. It plays from
    about bar 37 with the hats, and pauses around bars 109 to 124.
  - **Ticks** on the second and fourth 16th of every beat, softer than the offbeat hat, centred
    around 4.2 kHz, decaying about 16 dB in 50 ms.
- **Undertow now has:**
  - The high pad plays F#7sus4 on F#5, alternating every two bars with B minor on B5. It is
    darker and fuller in the intro, and quieter later.
  - The "bright hit" (rim, ringing at 3322 Hz with a noise body) arrives with the hats.
  - A ticks channel (13) plays with the hats.
  - The air bed starts with the kick, not in the intro.
- **Measured against ps1:**

| | ps1 | Undertow |
| --- | --- | --- |
| Peak / crest | −1.4 dBFS / 15.1 dB | −1.3 dBFS / 15.3 dB |
| Mid correlation, side/mid 1 to 5 kHz | 0.85, −7.6 dB | 0.86, −6.3 dB |

  - The tick rhythm matches ps1's: light, the offbeat hat, then firmer.
  - The 3.3 kHz energy in the intro fell from about 6 dB above to 8.5 dB below the later level.
  - The 1 kHz and 2.5 kHz bands remain 4.7 and 5.8 dB short.

### 20.21 Undertow's melody against ps1: findings, to act on after M10 (15 November 2026)

- **Method:** ps1 and Undertow were measured over eight repeats of the 8-bar phrase from bar 85
  (ps1 at 181.245 s and 112.005 BPM), with each song's median spectrum (the static bed)
  subtracted before picking peaks.
- **Tone:**
  - ps1's low melody notes are soft and round: harmonics 2 and 3 are 14 to 23 dB below the
    fundamental. Undertow's pluck has them only 10 to 12 dB down.
  - ps1's F#4 rises over about 60 ms, then holds within 5 dB for 450 ms. Undertow's notes are
    11 to 13 dB down by 150 ms.
- **Pitch:**
  - ps1's held notes waver by about ±20 cents, roughly 4 to 6 times a second. Undertow's are
    steady.
  - Some ps1 notes bend between neighbours. Bar 2's "C5" drops to B4 within about 40 ms, and
    bar 3's C#5 moves between C5 and D5.
- **Notes:** these differ from §20.12's transcription and must be confirmed one by one, because
  the kick's and the bass's harmonics pollute some readings:
  - **Bar 2:** a C5 that falls to B4.
  - **Bar 3:** C#5 (E Dorian).
  - **Bar 4:** a long G4 over most of beats 1 and 2.
  - **Bar 6:** F#5 on its fourteenth 16th.
- **Plan, after M10:**
  - **Voice:** a soft, sustained lead (slower attack, lower cutoff, no filter sweep, high
    sustain), with notes held for their full length.
  - **Pitch:** vibrato from a small pitch LFO on the melody channel (about 0.02 depth, 4 to
    6 Hz), and bends with `N` and the pitch envelope.
  - **Notes:** the corrected notes.
  - **Check:** each note's pitch contour, decay and harmonics measured against ps1 as above.
- **Done after M10** (same measurements):
  - **Phrase:** re-transcribed in E Dorian, skipping the D4 readings on 16ths 8 and 16 (the
    bass's harmonics). Bar 2's C5 slides to B4 with `N01`. The note before a slide is gated two
    ticks long, so it is still held when the slide arrives. Notes are held for their full length.
  - **Voice:** a soft, sustained lead (cutoff 550 Hz, filter envelope 4 semitones, attack
    0.05 s, sustain 0.75, release 0.3 s).
  - **Vibrato:** the melody channel's pitch LFO, at 5 Hz and depth 0.02 (±24 cents).
  - **Results against ps1:**
    - **Harmonics:** 2 and 3 are 12 to 15 and 18 to 23 dB down (ps1: 14 to 15 and 16 to 23).
    - **F#4 envelope:** 7 dB down at 40 ms, 2 dB down at 60 ms, then held within a few dB for
      400 ms (ps1: 7 and 5 dB, then held).
    - **Vibrato:** −15 to +25 cents (ps1: −18 to +25).
    - **Slide:** the C5 to B4 drop lands 100 to 110 cents down within 40 ms, as in ps1.
    - **Pitch:** every probed note is within about ±15 cents of its target.
  - **Level:** the sustained voice carried more energy, so the melody's rise per build stage was
    flattened. A muted render showed the bed itself running about 1 dB loud late in the build,
    so its last two stages and the start of the fade were trimmed. The 255 to 760 Hz band now
    tracks ps1 within 1 dB from bar 77 to bar 176.

### 20.22 Undertow's harmony and melody from separated stems (16 November 2026)

- **Why:** the user heard that ps1's melody "samples" and chord stab still differed. Analysing
  the full mix could not tell the stab, melody and bed apart from the kick's and bass's
  harmonics. One hypothesis read that way (Cmaj7 against G#m7) scored worse than the
  committed version, and was reverted.
- **Separation:**
  - With the user's agreement, Demucs (`htdemucs_ft` and `htdemucs_6s`) was installed in an
    environment outside the repository (`~/.cache/dub-techno-sep`, 6.6 GB with PyTorch and
    CUDA 12.8) and run on the GPU, in about 80 s per track.
  - A small script reads and writes audio with ffmpeg and soundfile, avoiding torchaudio's file
    I/O. Its "other" stem holds ps1's chords and melody without the kick or bass.
  - The 6-stem model's piano stem was empty.
- **Separating by repetition** on that stem: the 8-bar fold minus its 2-bar median gives the
  melody layer, and the 2-bar median minus its overall median gives the chord layer.
  - **Chords:** a vamp of **Gmaj7 (G3 B3 D4 F#4) and Am9 (A3 C4 E4 G4 B4)** alternating by bar,
    each struck on the fourteenth 16th of the bar before. It runs through the song. The "static
    E minor 9 bed" of §20.5 was these two chords averaged.
  - **Melody:** held chords, not a single line: B minor (bars 1 and 2), a short E major 7, A
    minor anticipating C major 7 (bars 3 and 4), B minor (bars 5 to 7), and C major 7 into bar 8,
    turning back to B minor. The single notes of §20.12 and §20.21 were the tops of these chords.
  - **Not reproduced:** ps1 adds a D#5 colour to the B chords, and ends bar 4 on B7 (B D# F# A),
    which the chord types cannot voice.
- **Undertow now:**
  - **Bed:** the vamp, with a faster attack (0.2 s) and a shorter release (0.8 s), so the
    changes are clear.
  - **Echo chord:** it follows the vamp.
  - **Melody channel:** the chord progression as held chords (B minor as D4 F#4 B4, Emaj7,
    A minor as C4 E4 A4, Cmaj7), pumped harder by the kick (duck 0.8).
  - **Check:** separated the same way, Undertow's vamp and melody layer read as ps1's do, bar by
    bar and on the same 16ths.
- **Kick:** on the separated drum stems, Undertow's kick had 9 dB more energy than ps1's at 120
  to 1000 Hz, from its drive.
  - **Fix:** drive 0.15, tone 280 Hz, click 0.03, and a pitch decay of 0.035 s.
  - **Result:** 300 to 1000 Hz now matches ps1's, and 120 to 300 Hz is 5 dB above it.
  - **Balance, bars 89 to 168:** the shares of 20 to 50, 50 to 90, 90 to 150 and 150 to 300 Hz
    are 25, 34, 33 and 6% (ps1: 24, 33, 33 and 8%), with third-octave bands within 6 dB.

### 20.24 Undertow's whines (16 November 2026)

- **Why:** the user pointed at the "long protracted whine noises" in ps1's separated other stem
  (`htdemucs_6s`) as poorly replicated.
- **What they are:** a new `tools/analysis/longtones.py` follows held spectral peaks. Traced
  across the song, the whines are:
  - **Pitch:** nearly pure tones (harmonic 2 about 20 dB down) on E5, F#5, G5, A5, B5, C#6, D6
    and E6, steady within about ±10 cents.
  - **Timing:** held for 6 to 20 s (median 7.8 s), entering at staggered points, and swelling to
    a peak about 3 s in, about once every two bars.
  - **Space:** wide in the stereo field. D6 and B5 lean right, and C#6 and E5 lean left.
  - **Clashes:** in the builds ps1 adds semitone neighbours (F5, A#5 and C6, each about −24 to
    −30 dB of the stem) that clash with the held notes. There are two to three times as many
    whines there.
  - Undertow had none of this: its high layer was a slow saw pad, retriggered every two bars.
- **Undertow now:**
  - **Voice:** the high pad's slot is a `whine` voice, a sub played high: a pure sine with a 1.2 s
    attack, a 0.4 s glide into each new note and a 3 s release.
  - **Channels:** three whine channels (right, left and near centre), each swelling on a volume
    LFO synced to two bars (triangle, or smooth random for one), with heavy reverb.
  - **Calm score:** D6 then B5, C#6, and F#5.
  - **Busy score (builds and fades):** these also move through G5, E6 and C6, and play A#5 and F5
    about 7.5 dB louder than the other notes, as the clashes.
- **A mistake caught on the way:** the first version wrote MIDI 74 for D6, which is D5 (60 is
  C4), so the whines sounded an octave low. Rendering the whine channels alone showed it.
- **Measured against ps1's other stem:**
  - **Count:** 218 whines (ps1: 296), and 36 to 52 per 32 bars in the builds (ps1: 46 to 74).
  - **Shape:** a median length of 7.0 s (ps1: 7.8 s), peaking after 2.8 s (ps1: 3.0 s), on the
    same set of pitches.
  - **Builds:** the clash notes are within about 1 to 4 dB of ps1 per pitch.
  - **Remaining gaps:** about half as many whines as ps1 in the intro, and F#5, B5, C#6 and D6
    read 4 to 7 dB high (mostly from the chord layers).
- **Tracks:** at the user's request the skill and workflow now make a *track* by default:
  - **Builder:** `tracks/<key>.ts`, exporting `make(): Song`.
  - **Writer:** `tools/write-track.ts` writes it to `tracks/out/<key>.dubtracker.json`, which git
    ignores. The app opens that file with Load JSON, and `render.ts` renders it.
  - **Demo:** a built-in demo is now an option (`output: "demo"`).
  - **Tools:** `demo-stem.ts` accepts a track module or a song file, and `web/tsconfig.json`
    type-checks `tracks/`.

### 20.25 Tuning pass on M12 (25 November 2026)

A tuning pass against the 16 gaps measured in §25.4.1, on the M12 engine (`effa102`). Only
`demoUndertow.ts` changed, plus Undertow's order line in `tools/integration.test.ts`. Scratch
files and renders are in `~/.cache/dub-techno-sep/work/tune-undertow/` (`base.f32` before,
`fin3.f32` after).

- **Arrangement:** the order is now 208 bars.
  - **Intro and entries:** intro 1-8, then a new "kick in" pattern for bars 9-12. The kick,
    bass and air enter on beat 3 of bar 12, and the hats at bar 37.
  - **Breakdown, bars 57-68,** in three patterns, with no bass (a note-off stops its
    release). Bars 57-60 have quiet hats, bars 61-64 no top, and the hit returns at bar 66.
  - **Fade and end:** build 69-168, fade 169-192, outro 193-208. A `masterGain` song lane
    fades the end from bar 202, and bar 208 is silent. The `end` pattern is gone.
  - **New finding:** in ps1's fade the kick stops after beat 2 of bar 184 and the bass plays on
    alone. Undertow now does the same.
- **Fade and outro top:** the hit, ticks and air have volume lanes in every pattern and fall
  with the hats. The outro has a tick on the last 16th of each beat only, as ps1 has from bar
  189.
- **Top rhythm:** a new shaker (slot 13) on the ticks channel plays beats 1 and 3 with the hats,
  then every 16th through the build and fade, thrown left and right by a pan LFO synced to an
  8th. The hat decays to a sustain of 0.13 with a 5-tick gate and a release of 0.3, its filters
  move to 4000 and 5000 Hz, and it pans ±1.
- **Bass length:** sub release 0.04 to 1.2 s and pulse release 0.08 to 0.6 s, so each note
  decays over three 16ths after its gate. The sub channel is at 0.53, up from 0.45.
- **Whines:** the clash gain falls from 2.4 to 0.8, A#5 and F5 stop after 10 rows, and each
  section sets its own whine levels.
- **Bed pump:** duck amount 0.4 (was 1), a sine volume LFO synced to a quarter note (depth 0.5),
  and bed attack 0.08 s.
- **Kick:** `pitchEnv` 23 to 27, `pitchDecay` 0.035 to 0.042, channel volume 1.45, tone 220 Hz.
- **Chord low octave:** a new channel 15, "low bed", plays G2 B2 D3 under the Gmaj7 and E2 A2
  C3 under the Am9 (measured on ps1's other stem), at 0.55 of the bed with a 400 Hz cutoff.
- **2.5 kHz:** the bright hit's tone2 2250 Hz, q 3, body 1, and its level 0.7 (was 1.3).
- **B7 colour:** bar 4 of the melody phrase ends on B major (`maj`), F#4 B4 D#5.
- **Results** (ps1, before, after):

  | Gap | Measure | ps1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Kick / hats entry | `arr.py` per bar | bar 12 beat 3 / bar 37 | bar 9 / bar 33 | bar 12 beat 3 / bar 37 |
  | Breakdown 30-90 Hz, bars 57-60 / 61-64 / 65-67 | dB | 22.8 / 27.2 / 28.8 | 37.9 / 36.7 / 51.9 | 29.0 / 22.4 / 21.4 |
  | Breakdown 4-11 kHz, same bars | dB | 15.4 / 11.9 / 13.7 | 26.5 / 26.5 / 25.2 | 19.4 / 12.0 / 18.2 |
  | Breakdown end | | bar 68 beat 4 | bar 64 | bar 68 beat 4 |
  | Fade, 30-90 Hz, bars 202-207 | dB per bar | 28.7 to 1.5 | plays to 212 | 32.0 to -0.1 |
  | Fade 4-11 kHz, per 4 bars from 169 | dB | 21.5 to 16.3 | 24.9 to 22.4 | 23.9 to 17.8 |
  | Top rhythm 6-11 kHz, build | dB per 16th | all within -6, beats loudest | offbeats only | 0 to -8, beats loudest |
  | Hat decay | -20 dB time | about 75 ms | 30 ms | about 65 ms |
  | E1 over 16ths 5-7 | `narrow.py` | -7 / -12 / -17 | -43 / -48 / -57 | -7 / -13 / -18 |
  | F5 / A#5 level | `longtones.py` | -11.6 / -18.0 | -3.4 / -7.5 | -10.9 / -17.5 |
  | Bed pump, 180-760 Hz | `envfold.py` | high on 16ths 1-2 | ducked at 16th 1 | high on 16ths 1-2 |
  | Kick sweep | `contour.py` | 191 to 51 Hz by 140 ms | 148 to 51 by 120 ms | 186 to 51 by 140 ms |
  | Chord low octave, 79-159 Hz, intro | third octaves against ps1 | 0 | -16 to -10 | -3 to +3 |
  | Mix 200 / 252 Hz / 2.5 kHz | third octaves against ps1 | 0 | -6 / -5 / -6 | -1 / -3 / -2 |
  | Width above 5 kHz | side/mid | -1.2 | -5.6 | -4.1 |
  | Chord strike | | 16th 14 | 16th 15 | second half of 16th 14 |

- **Tried and reverted:** a kick decay of 0.5 (the 50-90 Hz share fell from 33 to 24.5%), more
  click (no effect), kick tone 800 Hz (400-635 Hz went 5-6 dB over), other hat gates and
  sustains, tone2 2500 Hz (overshot 2.5 kHz), louder air for width (little gain), and bed LFO
  depths 0.3 and 0.8 (too little, or a 9-10 dB swing against ps1's 5-6 dB).
- **The remaining gaps are in §25.4.1.** Two are new: 600-1500 Hz in the build fell 2 to 4 dB
  short once the loud clash whines came down, and the 90-150 Hz share is 2 points low.

### 20.26 Tuning pass on M14 (27 November 2026)

A tuning pass against the gaps in §25.4.1 and the "regressed in Undertow" line in §25.4.4, on
the M14 engine (`m14-2518889b.wasm`, SHA-256 `2518889b…`). Only `demoUndertow.ts` changed.
Scratch files and renders are in `~/.cache/dub-techno-sep/work/tune-undertow-m14/` (`base14.f32`
before, `final.f32` and `final.wav` after). The reference is ps1's `htdemucs_ft` separation
(`stems/ps1-ft`), as in §20.25. Our side was measured on exact channel renders (`demo-stem.ts`),
and no render of ours was separated.

- **Baseline:** the module at `9b18dc8` (before M14) rendered on `m13.wasm` and the current
  module rendered on M14 are byte-identical (SHA-256 `883f081f…`). Its figures over bars 89 to
  168 are those recorded as "after" in §20.25.
- **The §25.4.4 regression is not real.** Its figures (200 to 250 Hz and 2.5 kHz 5 to 6 dB off,
  width above 5 kHz -5.6 dB) are those of §20.25's "before" column, measured on M12 before that
  pass. The baseline here has 200, 252 and 2540 Hz at -1, -3 and -2 dB against ps1, and a width
  of -4.1 dB.
- **Width above 5 kHz:**
  - The hats' pan steps now land a 16th before each hat. Pan is smoothed over 20 ms, so a step
    on the hit swept the hat's attack through the centre. The hats alone went from -4.5 to
    0.0 dB side/mid at 5 to 8 kHz.
  - The air channel has channel width 1.5 above 8 kHz, set by a new width lane in every pattern.
    Before the hats, where the air is the only top, the width is 0.4, and in the outro 0.8.
    The hats patterns now have 9 lanes, which the old limit of 8 did not allow.
- **1 kHz knock:** ps1's drum stem has a knock at 0.8 to 1.3 kHz on every even 16th from bar 69
  to bar 108, peaking 15 to 20 ms after the step and about 14 dB down by 30 ms. The mix shows
  it too: its even 16ths are 3 dB above the odd off-beats at 1 kHz. It falls about 12 dB from
  bar 109. ps1's kick has little energy there, so it is not a kick knock.
  - Undertow now plays a knock (a rim at 960 and 1180 Hz, q 40, gain 2) on the even 16ths of
    the bright hit's channel, in build stages 1 and 2 (bars 69 to 104).
  - The bright hit now names its instrument in every cell. Without that, the hits after a knock
    played the knock's instrument.
- **A darker top before the hats and in the fade:** the air channel has a high-pass at 2 kHz and
  a 12 dB bell cut at 2 kHz, with the air's gain up from 1.0 to 1.3 to keep 5 to 10 kHz. The bed's
  channel low-pass is 2000 Hz (was 3500), and the "Deep" macro now closes it to 1400 Hz. In the
  last fade entry (bars 189 to 192) the echo chord plays at half level, and in the outro at 0.45
  (was 0.7).
- **Levels:** the bright hit's level `PERC_VOL` is 0.8 (was 0.7), and the pulse channel 0.69
  (was 0.63).
- **Bar 12 air:** the air's attack is 0.3 s (was 1.5 s), so the top is in full within a beat of
  the kick's entry.
- **Outro bass:** ps1's outro bass sounds E2, G2 and B2, with nothing below 50 Hz (0.0% of the
  power). The outro now drops the sub's E1 and G1 and keeps the sub octave and the pulse.
- **Results** (ps1, before, after). `arrdiff.py` figures are ours minus ps1 per 4 bars. Third
  octaves are from `cmp2.py`. The 1 kHz step levels are from `stepbands.py` (60 ms after each
  step, `abs`) on the mixes. The kick envelope is from `bandenv.py` at 40 to 90 Hz (N 1024, 10 ms
  hop, bars 14 to 36).

  | Gap | Measure | ps1 | Before | After |
  | --- | --- | --- | --- | --- |
  | 1 kHz knock, bars 93-104 | mix level per even 16th at 1 kHz | 26 to 31 | 20 to 22 | 24 to 29 |
  | 600-1500 Hz, bars 69-104 | `arrdiff.py` | 0 | -3 to -5 | -1 to +0 |
  | 1008 / 1270 Hz, bars 69-88 | third octaves against ps1 | 0 | -6 / -4 | -0 / +3 |
  | Fade bars 189-192, 1.5-4 kHz | `arrdiff.py` | 4.1 dB | +9 | +4 |
  | Breakdown bars 61-64, 1.5-4 kHz | `arrdiff.py` | 5.6 dB | +4 | +2 |
  | Bars 13-36, 1.5-4 kHz | `arrdiff.py` | 5.5 to 5.9 dB | +5 | -1 to 0 |
  | Width above 5 kHz, bars 89-168 | side/mid | -1.2 | -4.1 | -1.1 |
  | Width above 5 kHz, bars 13-36 / 37-56 / 69-88 / 169-192 / 193-204 | side/mid | -1.9 / -1.8 / -1.4 / -1.3 / -1.4 | -2.4 / -4.4 / -3.9 / -3.7 / -2.6 | -1.9 / -0.9 / -1.0 / -0.9 / -1.3 |
  | 90-150 Hz share, bars 89-168 | `cmp2.py` | 33.0% | 30.9% | 33.0% |
  | Build 1.5-4 kHz, bars 69-104 | `arrdiff.py` | 0 | -2 to -4 | -1 to -3 |
  | Bar 12 air, 4-11 kHz | `arrdiff.py` per bar | 7.5 dB | -6 | +1 |
  | Outro below 50 Hz, bars 193-204 | 20-50 Hz share | 0.0% | 15.0% | 7.0% |
  | Kick tail | -12 dB point | 190 ms | 280 ms | 280 ms |

  The outro's remaining 7% is the sub's release in bar 193, after the fade's last notes.

- **Regression checks** (ps1, before, after):

  | Check | ps1 | Before | After |
  | --- | --- | --- | --- |
  | RMS, bars 13-36 / 89-168 / 169-192 / 193-204 | -15.7 / -15.8 / -16.7 / -30.2 | -16.3 / -16.2 / -16.6 / -30.2 | -16.1 / -16.1 / -16.5 / -30.5 |
  | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bars 89-168 | 24.3 / 32.7 / 33.0 / 8.2 | 23.9 / 33.7 / 30.9 / 9.6 | 23.0 / 32.7 / 33.0 / 9.4 |
  | Same, bars 13-36 | 22.2 / 35.1 / 33.9 / 8.1 | 24.6 / 34.4 / 31.6 / 9.1 | 23.7 / 33.3 / 33.7 / 8.9 |
  | Same, bars 169-192 | 27.1 / 29.3 / 34.3 / 7.8 | 30.6 / 26.9 / 33.2 / 7.8 | 29.3 / 26.0 / 35.7 / 7.7 |
  | Third octaves, bars 37-56 and 89-168 | | | no band moved by more than 1 dB |
  | Third octaves, bars 13-36 | | 1.6-4 kHz +3 to +5 | 1.6-4 kHz -3 to +0 |
  | Third octaves, bars 69-88 | | 1-1.3 kHz -6 / -4 | -0 / +3 |
  | Third octaves, bars 169-192 | | 1.6 kHz +2 | 1.6 kHz 0 |

  The 90-150 Hz share in the fade moved 2.5 points, past ps1's figure, while the 20-50 Hz share
  moved 1.3 points towards it. The total error of the four shares there is unchanged.

- **Tried and reverted:**
  - A hat voice for the knock (hp 1000 Hz, bp 1050 Hz). Its energy landed at 1.6 to 2.5 kHz.
  - A rim knock at q 4 to 25. It rang for only 10 to 15 ms against ps1's 30 ms: the rim's
    excitation is a 1.5 ms burst, so its length comes from q, not from `decay` or `attack`. An
    attack of 6 ms lowered its level by about 8 dB.
  - Channel width on the bright hit (width 1 above 4 kHz): 2.5 to 5 kHz went to -3.1 dB
    side/mid against ps1's -6.4 dB. On the ticks channel: 5 to 8 kHz went to -0.8 dB against
    -2.9 dB.
  - Air width 1.5 in every section: bars 13-36 went to +2.1 dB side/mid against -1.9 dB, hence
    the width lane.
  - The air's own high-pass above 2 kHz, and a channel high-pass above 2 kHz. Both stop at
    2000 Hz, so a bell cut does the rest.
  - Bed `filterCutoff` 900 Hz: 1 kHz fell 1.6 dB in bars 14-36, darker than ps1.
  - Late ticks in the outro at volume 16 (was 26): 4 to 11 kHz in bars 193-204 fell 4 to 5 dB
    below ps1.
  - Pulse 0.72: the 90-150 Hz share overshot (34.2% against 33.6% in a cut of bars 93-124), and
    20-50 Hz fell 1.3 points.
  - Kick `decay` 0.5, alone or with `gain` 1.2 to 1.25: the tail matched (-12 dB at 210 ms), but
    the 50-90 Hz share fell to 28 to 30% (ps1 33%) and 150-300 Hz rose to 12% (ps1 8%).
  - Kick `decay` 0.45 with `tailLevel` 0.2 and `tailDecay` 0.9: the -12 dB point moved past
    400 ms.
- **The remaining gaps are in §25.4.1.** Two were found in this pass:
  - **The intro, bars 1-8,** is 5 dB quieter than ps1 (RMS -38.6 against -33.4 dBFS), and its
    power sits lower: 150-300 Hz has 35% (ps1 16%) and 300-600 Hz 31% (ps1 69%).
  - **The outro, bars 193-204,** has 48% of its power at 90-150 Hz (ps1 37%) and 18% at 150 to
    300 Hz (ps1 35%). ps1's outro has E3, G3, A3 and B3 as strong peaks.
- **Also re-read:**
  - **Mid bed colour:** on our exact render of the chord channels against ps1's other stem
    (bars 89-168, per semitone, levels set against the mean of B3, E4, F#4, G4 and B4), A3,
    C4 and A4 are within 2 dB of ps1. The "8 to 14 dB stronger" figure does not hold. B3 is 5 dB
    weak and D4 3 dB strong.
  - **B7's D#5:** the same reading puts ps1's D#5 5 dB under B4 but only 3 dB above its
    neighbours, and ours 14 dB under B4. The two readings of this gap disagree. Nothing changed.

### 20.27 Second tuning pass on M14 (27 November 2026)

A second pass against the gaps left in §25.4.1, on the same engine (`m14-2518889b.wasm`, SHA-256
`2518889b…`). Only `demoUndertow.ts` changed. Scratch files are in
`~/.cache/dub-techno-sep/work/tune-undertow-m14b/` (`base.f32` before, `final.f32` and `final.wav`
after). The reference is ps1's `htdemucs_ft` separation. Our side was measured on exact channel
renders, and no render of ours was separated.

- **Baseline:** the module from §20.26 rendered on M14 is byte-identical to that pass's final
  render (SHA-256 `1feae9f4…`). The final render of this pass
  (`node tools/render.ts --demo=undertow --rate 44100`) has SHA-256 `8d56276a…`.
- **The intro's RMS gap was mostly not audible.** ps1 has a steady rumble below 20 Hz at about
  -39 dBFS. In its bars 1 and 2 that rumble is nearly all the signal. Above 20 Hz, bars 1 to 7
  were already level with ps1 (-38.6 against -38.8 dBFS). The real gaps were the shape of the
  intro and its colour.
- **The vamp is a 4-bar cycle, not a per-bar alternation.** Read per beat on ps1's other stem
  (D4 and F#4 against A3, C4 and E4), every four bars hold a G chord for three bars and A minor 9
  in the fourth. The A minor is struck on the 14th 16th of bar 3 and the G chord on the 14th
  16th of bar 4. This holds from the intro to the outro. The 2-bar median of §20.22 averaged it
  into Gmaj7 and Am9 by turns. Undertow now plays this cycle. The bed, the low bed and the echo
  chord all follow it.
- **From bar 77 the G chord is G3 B3 D4 E4 F#4** (E minor 9 over G). There the melody covers the
  bed, and the G bars read as one chord, with E4 about 8 dB under D4 and F#4. With Gmaj7 the
  per-beat reading was 10 to 20 dB off. With this voicing it matches (+5 to +13 dB against ps1's
  +1 to +11 in bars 89 to 96).
- **No roots before bar 77.** In bars 1 to 76, ps1's G3, A3 and C4 sit 10 to 21 dB under the upper
  notes. Ours sat within 3 dB of them. The low bed's G chord is G2 B2 E3 everywhere (it was G2 B2
  D3, and ps1 has no D3), and it is softer before bar 77.
- **Before bar 77 the three G bars are two chords.** Read per beat by place in the cycle (bars
  1-12, 13-32, 33-56 and 57-68 all agree):
  - Bar 1 and the first half of bar 2: D4 and F#4 lead. E4 is 15 to 20 dB down, and B3 and G4 7
    to 20 dB down.
  - From beat 3 of bar 2, and through bar 3: E4, F#4, B3 and B4 lead. D4 is 20 to 35 dB down and
    G4 10 to 25 dB down. In bars 33-56 this change is struck on the 9th 16th of bar 2.
  - Bar 4 (the A minor bar): B3, E4 and G4 lead, with F#4 13 to 25 dB down.
  - The rootless bed now plays B minor (D4 F#4 B4, `min` in its first inversion) for bar 1, E
    sus2 (E4 F#4 B4) from a new strike on the 9th 16th of bar 2, and E minor (B3 E4 G4, `min`
    with drop) for bar 4. These have three notes, not five, so the rootless strikes are at volume
    56 (was 52), the intro strikes at 55, and the breakdown bed at 0.36 with its low bed held where
    it was.
- **The intro, bars 1 to 12:**
  - ps1 is nearly silent in bars 1 and 2. From bar 3 its chord is struck twice in every four
    bars, on the 13th 16th of bars 3 and 4 (the E minor, then the B minor). Each strike holds for a beat,
    falls about 15 dB in half a beat and fades into a wash about 20 dB down. Bars 3 and 4 are
    about 6 dB softer than bars 7 and 8. Bar 10 has one more strike, on its 11th 16th.
  - Undertow now plays these strikes on the echo chord's channel, which is silent until bar 13,
    with a new "intro strike" instrument. The strike in bar 10 is the E sus2. The pad under them
    is a new "intro pad" instrument, struck with the strikes and on the E sus2 change. Its decay is about 5 dB per bar (sustain 0, decay 8 s and an E
    command). A new first intro pattern starts the chord in bar 3 and the whines in bar 2 at 60%.
  - Both voices are darker than the bed: pulse mix 0.7 and a 700 Hz cutoff. The bed's second
    harmonics had been 8 to 14 dB over ps1's (G5 -8 against -22 dB under the notes).
  - The low bed is louder in the intro (1.25 of the pad, and 2.4 in bars 9 to 12, where ps1's
    low octave rises by about 6 dB). It has channel width 0.6 from
    100 Hz, set by a lane in every pattern (0.3 in the breakdown and 0.12 in the outro).
- **The melody's D#5:** ps1's B minor chords carry a D#5 (`hitpeaks.py`, 8-bar fold from bar 77:
  5 to 11 dB under the chord's top). No chord type voices a minor triad with a major tenth, and
  no channel is silent from bar 77. The D#5 is now a single note on the echo chord's channel at
  each B minor chord, with an E command for a longer decay. The echo chord's own hits on the
  10th 16th are unchanged.
- **Outro:** the last E1 and G1 before bar 193 have a short gate and a release of about 0.15 s
  (an E command). The outro's pulse no longer plays D3, its E2 is louder (volume 25), and its bed
  is at 0.42 (was 0.35).
- **Top:**
  - The bright hit stops at bar 189. The last fade entry plays the late ticks in place of the
    shaker, and its echo chord is at 0.3.
  - The hit returns in bar 66 at 0.72 (was 0.85).
  - The hit channel is at 0.92 (was 0.8) in build stages 1 and 2. The knock's volume is 47 (was
    50), so the knock stays where §20.26 put it.
- **Results** (ps1, before, after). `cmp2.py` figures use bars 1 to 8 (`1 9`). §25.4.1's intro
  figures used bars 1 to 7. Semitone levels are against the mean of B3, E4, F#4, G4 and B4, from
  a Hann window of 8192 points.

  | Gap | Measure | ps1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Intro RMS, bars 1-8 | dBFS, all / above 20 Hz | -33.1 / -37.4 | -38.5 / -38.5 | -37.3 / -37.3 |
  | Intro shares, bars 1-8 | 90-150 / 150-300 / 300-600 / 600-1200 Hz | 5.8 / 17.1 / 66.4 / 5.7 | 15.6 / 34.1 / 32.0 / 13.1 | 6.9 / 22.4 / 61.5 / 5.5 |
  | Intro, bars 1-4 | `arrdiff.py` 90-250 Hz / 600-1500 Hz | 0 | +7 / +5 | +5 / -2 |
  | Intro shares, bars 9-11 | 50-90 / 90-150 / 150-300 / 300-600 Hz | 6.0 / 12.2 / 20.3 / 57.3 | 2.7 / 15.9 / 39.8 / 31.7 | 0.5 / 9.0 / 14.8 / 69.9 |
  | Intro width below 150 Hz, bars 1-8 | side/mid | -6.5 | -19.1 | -6.8 |
  | Intro third octaves, bars 1-8 | worst band | 0 | 200 Hz +18 | 50 Hz +5 and 635 Hz -7 |
  | Vamp rhythm | per-beat chord reading | 3 bars G, 1 bar Am | alternating by bar | 3 bars G, 1 bar Am |
  | Bed notes per beat, bars 33-56 | mean difference from ps1, B3 to B4, levels below -20 dB read as -20 | 0 | 7.4 dB (with Em9 over G, one chord for the three G bars) | 5.8 dB |
  | Intro colour, bars 3-12 | B3 / D4 / E4 / F#4 / G4 / B4, semitone level | -1 / -3 / +1 / +1 / +1 / -2 | +0 / +1 / -0 / +1 / -1 / -1 (with G3, A3 and C4 at +0, -1 and -1) | -2 / -3 / +1 / +1 / -2 / +0 |
  | G3 / A3 / C4, bars 13-36 | semitone level | -10 / -17 / -12 | +2 / -3 / -3 | -18 / -19 / -19 |
  | G3 / A3 / C4, bars 37-56 | semitone level | -21 / -17 / -18 | +2 / -4 / -3 | -16 / -17 / -18 |
  | Mid bed colour, bars 89-168 | B3 / D4 / E4 / F#4, semitone level | +3 / -3 / -1 / -0 | -3 / +1 / -1 / +2 | -2 / +1 / +1 / +2 |
  | D#5, bars 89-168 | semitone level / against B4 | -7 / -5 | -12 / -13 | -7 / -7 |
  | 635 Hz, bars 89-168 | third octave against ps1 | 0 | -4 | -1 |
  | Outro shares, bars 193-204 | 50-90 / 90-150 / 150-300 / 300-600 Hz | 12.1 / 37.4 / 35.3 / 11.3 | 8.5 / 48.4 / 17.8 / 12.1 | 7.5 / 39.3 / 30.9 / 16.1 |
  | Outro below 50 Hz | 20-50 Hz share | 0.0% | 7.0% | 0.1% |
  | Outro RMS | dBFS | -30.5 | -30.9 | -30.5 |
  | Fade bars 189-192, 1.5-4 kHz | `arrdiff.py` | 4.1 dB | +4 | +3 |
  | Breakdown bars 61-64 / 65-68, 1.5-4 kHz | `arrdiff.py` | 5.6 / 14.4 dB | +2 / +5 | +2 / +0 |
  | Build 1.5-4 kHz, bars 69-104 | `arrdiff.py` per 4 bars | 0 | -3 to -1 | -2 to +0 |
  | Low width below 150 Hz, bars 13-36 / 89-168 / 57-68 / 193-204 | side/mid | -22.8 / -23.6 / -20.6 / -21.0 | -47.8 / -43.4 / -26.1 / -20.7 | -40.4 / -32.5 / -19.7 / -17.1 |

- **Gaps closed in §20.26, measured again** (ps1, §20.26 after, now):

  | Gap | ps1 | §20.26 | Now |
  | --- | --- | --- | --- |
  | 1 kHz knock, bars 93-104, per even 16th | 26 to 31 | 26 to 29 | 26 to 29 |
  | 600-1500 Hz, bars 69-104 (`arrdiff.py`) | 0 | -1 to +2 | -0 to +2 |
  | 1008 / 1270 Hz, bars 69-88 | 0 | -0 / +2 | +0 / +3 |
  | Bars 13-36, 1.5-4 kHz | 0 | -4 to +0 | -3 to +0 |
  | Width above 5 kHz, bars 13-36 / 37-56 / 69-88 / 89-168 / 169-192 / 193-204 | -1.9 / -1.8 / -1.4 / -1.2 / -1.3 / -1.4 | -1.9 / -0.8 / -1.0 / -1.1 / -0.9 / -1.3 | -1.9 / -0.9 / -1.2 / -1.2 / -0.7 / -1.2 |
  | 90-150 Hz share, bars 89-168 | 32.9% | 33.0% | 32.9% |
  | Bar 12 air, 4-11 kHz | 13.8 dB | 13.7 | 13.9 |
  | Kick tail, -12 dB point | 190 ms | 280 ms | 280 ms (kick unchanged) |

- **Regression checks** (ps1, before, after):

  | Check | ps1 | Before | After |
  | --- | --- | --- | --- |
  | RMS, bars 13-36 / 57-68 / 89-168 / 169-192 | -15.7 / -29.9 / -15.8 / -16.8 | -16.1 / -30.9 / -16.1 / -16.5 | -16.1 / -31.6 / -16.0 / -16.5 |
  | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bars 89-168 | 24.3 / 32.7 / 32.9 / 8.2 | 23.0 / 32.8 / 33.0 / 9.4 | 23.0 / 32.6 / 32.9 / 9.5 |
  | Same, bars 13-36 | 22.1 / 35.2 / 33.8 / 8.1 | 23.6 / 33.5 / 33.6 / 8.9 | 23.6 / 33.5 / 33.7 / 8.8 |
  | Same, bars 169-192 | 27.5 / 28.8 / 34.4 / 7.7 | 29.9 / 25.4 / 35.9 / 7.5 | 29.7 / 25.4 / 35.8 / 7.6 |
  | Same, bars 57-68 | 5.9 / 41.4 / 18.2 / 11.7 | 3.4 / 26.0 / 18.4 / 26.8 | 4.0 / 30.1 / 18.8 / 16.9 |
  | Third octaves, bars 89-168 | | | no band moved away from ps1 by more than 1 dB |
  | Third octaves, bars 13-36 | | 504 Hz -4, 1270 Hz -2 | 504 Hz -2, 1270 Hz -4 |
  | Third octaves, bars 37-56 / 169-192 | | 504 Hz +0 / +0 | 504 Hz +2 / -2 |
  | Third octaves, bars 193-204 | | 317 Hz +1 | 317 Hz +3 |

  These four moves pass the 1 dB limit. They are kept as recorded exceptions:
  - **504 Hz:** the 4-bar cycle has B4 in different bars from before. In bars 169-192 (full
    voicing) B4 is in one bar of four, not two. Before bar 77 the B minor and E sus2 carry it in
    bars 1 to 3. The harmony is the measured one, so the cycle stays.
  - **1270 Hz, bars 13-36:** the three-note rootless chords have less energy around their 4th and
    5th harmonics than the five-note Em9 had.
  - **317 Hz, outro:** the E4 in the G chord from bar 77.

- **Tried and reverted:**
  - The two-chord split from bar 77 as well (Gmaj7 for bar 1, G3 B3 E4 F#4 from beat 3 of bar 2):
    in bars 89-168 the per-beat error rose (summed over 16 beats, D4 109 to 122 dB and E4 59 to
    123 dB), as the melody covers the bed there.
  - B minor in root position (B3 D4 F#4): B3 read 0 dB in bar 1 against ps1's -7 to -18. E minor
    as E4 G4 B4: B3 read -25 to -30 dB in bar 4 against -1 to -5.
  - Rootless strikes at volume 60 and intro strikes at 58: the intro went 1 dB over ps1, and 504
    Hz went to +3 dB in bars 37-56 and +6 dB in the breakdown.
  - Gmaj7 in its first inversion (B3 D4 F#4 G4) for the rootless G chord, and Gmaj7 for the full
    one: the G bars read 15 to 20 dB off ps1 per beat, as E4 was missing.
  - A darker bed by cutoff alone (800 Hz and 550 Hz with the saw): the second harmonics stayed 6
    to 11 dB high, and 550 Hz left 1.2 to 2.5 kHz 5 dB dark. Pulse mix 1: the second harmonics
    fell 15 dB below ps1's and the voice got louder.
  - The intro pad held at sustain 0.6 and struck every bar: bars 5, 6 and 9 stayed 5 to 7 dB above
    ps1's decaying wash.
  - The last fade entry without hats: 4 to 11 kHz fell to -4 dB against ps1, while 1.5 to 4 kHz
    stayed at +2.
  - The bar 66 hit at 0.6: 1.5 to 4 kHz and 4 to 11 kHz went to -3 dB.
  - The build hit channel at 1.0: 3.2 kHz went to +2 dB in bars 69 to 88 and, with the knock
    unchanged, 600 to 1500 Hz to +4 dB in bars 73 to 76.
  - Low bed width 0.6 in every section: the outro went to -7 dB side/mid below 150 Hz (ps1 -21)
    and the breakdown to -15 (ps1 -21), hence the lane.
- **The remaining gaps are in §25.4.1.** One was found in the refinement: in bars 33-68 ps1 strikes
  the B minor on the 5th or 6th 16th of bar 1, so the E minor holds through beat 1. Undertow
  strikes it on the 14th 16th of the bar before, as ps1 does in bars 1-32.

### 20.28 Tuning pass on M17 (28 November 2026)

A pass against the gaps in §25.4.1, on the M17 engine (`m17-915024cc.wasm`, SHA-256 `915024cc…`).
Only `demoUndertow.ts` changed. Scratch files are in
`~/.cache/dub-techno-sep/work/tune-undertow-m17/` (`base.f32` before, `final.f32` and `final.wav`
after, with the measuring scripts `cyc.py`, `amg.py`, `lagcorr.py`, `beatdiff.py` and `strike.py`).
The reference is ps1's `htdemucs_ft` separation. Our side was measured on exact channel renders,
and no render of ours was separated.

- **Baseline:** `node tools/render.ts --demo=undertow --rate 44100` gave SHA-256 `8d56276a…`, the
  final render of §20.27. The final render of this pass has SHA-256 `8b5ab8cf…`.
- **New: from bar 137 to bar 180, ps1's chord cycle runs two bars ahead of the bar grid.**
  - Read per bar and per beat on ps1's other stem (A3 and C4 against D4 and F#4), the A minor is in
    the fourth bar of each four until bar 135. In bar 136 ps1 cuts it short: the G chord returns
    on the 5th 16th. The next A minor is struck on beat 4 of bar 137 and sounds in bar 138, two
    bars early. This holds to bar 178. The melody's C5 moves with it.
  - A 2-bar fold (`repet.py`) cannot see a 2-bar shift of a 4-bar cycle, so earlier passes read
    the harmony there as right.
  - Undertow now turns its chord channels (bed, low bed, echo chord and melody) by two bars in the
    patterns from bar 137 to bar 180. The melody takes its first two bars from the other half of
    the phrase, so it runs on without a repeat. Bar 136 strikes the G chord on its 5th 16th.
- **New: ps1 jumps about 0.6 beat at bars 178 to 180.** Its kick stutters in bar 178. From bar 180
  its kick and hats land 0.58 beat early (or 0.42 beat late) against the bar grid, to the end.
  Undertow keeps the grid. Per-16th readings of ps1 after bar 179 are offset by this. The 4-bar
  level checks are not.
- **The 504 Hz row was not a B4 gap.** A G voicing with B4 (chord type 15, G3 B3 D4 E4 F#4 B4) put
  B4 4 dB over ps1's per beat, and the mix's 504 Hz third 2 dB over in bars 89 to 192. Per stem,
  our other stem's 504 Hz was already 2 to 7 dB over ps1's in every section. The mix gap came from
  ps1's bass stem, which has 13 dB more at 504 Hz than ours. It was reverted.
- **The bed's G chord doubles B3** (type 15 in its first inversion with the top note dropped:
  G3 B3 B3 D4 E4 F#4). From bar 77 ps1's G bars have B3 4 to 10 dB over the other notes. The echo
  chord keeps the 5-note voicing.
- **Strike rhythm, bars 33 to 77:** the cycle's first chord is struck on the 5th 16th of the bar
  (row 4), with no strike on the 14th 16th of the bar before. ps1 does this to bar 77, not to
  bar 68 as §25.4.1 said. Bars 29 to 36 have their own "low end" patterns for it, and the build's
  first patterns take it too.
- **A low E under the rootless E sus2:** from bar 9, the low bed plays E2 B2 E3 on the E sus2
  change (9th 16th of bar 2) and in bar 3. ps1's E2 rises by about 20 dB there in the intro and
  the breakdown. The breakdown plays E2 E2 B2 (the fifth type with its top note dropped), softer,
  as its E3 put 150 to 300 Hz too high. Bars 1 to 8 have none.
- **The breakdown's edges:** ps1's kick and bass stop after beat 3 of bar 56, so a new last "hats"
  pattern ends there, with the last E1 cut short (an E command). Bar 68 has the bass's G1 pickup
  on its last 16th, with the kick.
- **The outro bass is a held tone:** ps1's outro bass stem holds one tone from bar 194, E2 under
  the G chord and F2 under the A minor, gliding between them. Undertow holds E2 on the sub octave
  from bar 194 and slides it (N commands) to F2 with the A minor and back. The pulse keeps B2.
- **Outro top:** ps1's tick fills in bars 198 to 200 and 202 to 204 are encoded from its 1.5 to
  4 kHz levels per 16th (two new outro patterns). The late ticks play the shaker voice, which is
  brighter, as ps1's outro has less at 1.5 to 4 kHz and the same at 4 to 11 kHz. The whines are
  at 0.32 from bar 181 and 0.25 in the outro (was 0.5).
- **Low-end width:** the kick has channel width 0.1, and the sub and sub octave 0.15, from
  100 Hz. ps1's drums and bass stems are each about 24 dB side/mid below 150 Hz. Ours were mono.

- **Results** (ps1, before, after). Shares and third octaves are from `cmp2.py --fine`, and per-4-bar
  levels from `arrdiff.py`. Per-beat semitone levels use a Hann window of 8192 points, against the
  mean of B3, E4, F#4, G4 and B4, floored at -20 dB, on the other stems.

  | Gap | Measure | ps1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Chord cycle, bars 137-176 | chroma correlation with ps1 per 8 bars, 180-1600 Hz, no lag | | 0.47 to 0.55 | 0.76 to 0.82 |
  | Same | per-beat semitone error, G3 to E5, per 8 bars | 0 | 6.5 to 7.1 dB | 4.2 to 4.8 dB |
  | Harmony, bars 89-168 | per-beat semitone error, G3 to E5 | 0 | 5.5 dB | 4.4 dB |
  | Mid bed colour, bars 89-168 | B3 / D4 / E4 / F#4, per beat, ours minus ps1 | 0 | -5.2 / +3.1 / +3.0 / +1.6 | -1.7 / +1.7 / +1.5 / +0.2 |
  | 252 Hz, bars 89-168 / 169-192 | third octave | 0 | -2.8 / -4.4 | -0.7 / -1.6 |
  | 504 Hz, bars 37-56 / 89-168 / 169-192 | third octave | 0 | +1.8 / +0.4 / -2.1 | +1.7 / +1.1 / -0.4 |
  | Strike rhythm, bars 33-76 | where D4 and F#4 enter | 4th to 6th 16th of bar 1 | 14th 16th of the bar before | 5th 16th of bar 1 |
  | Intro, bars 9-11 | shares 50-90 / 90-150 / 150-300 / 300-600 Hz | 6.0 / 12.2 / 20.3 / 57.3 | 0.5 / 9.0 / 14.8 / 69.9 | 7.9 / 11.3 / 18.4 / 57.7 |
  | Breakdown, bars 57-68 | RMS dBFS | -29.9 | -31.6 | -31.0 |
  | Same | shares 20-50 / 50-90 / 90-150 / 150-300 Hz | 5.9 / 41.4 / 18.2 / 11.7 | 4.0 / 30.1 / 18.8 / 16.9 | 3.0 / 33.1 / 18.3 / 16.4 |
  | Bars 57-60 | RMS dBFS / 20-50 Hz share | -34.9 / 0.1 | -32.9 / 6.2 | -34.8 / 0.2 |
  | Bars 61-64 | 50-90 Hz share | 10.3 | 4.3 | 12.9 |
  | Outro, bars 193-204 | shares 50-90 / 90-150 / 150-300 / 300-600 / 600-1200 Hz | 12.1 / 37.4 / 35.3 / 11.3 / 2.9 | 7.6 / 39.3 / 30.9 / 16.0 / 5.1 | 12.6 / 33.1 / 35.2 / 14.5 / 3.5 |
  | Same | 1008 / 1270 Hz third octaves | 0 | +5.9 / +7.1 | +3.5 / +4.6 |
  | Outro 1.5-4 kHz per entry, bars 193 / 197 / 201 | `arrdiff.py` | 3.6 / 13.1 / 7.3 dB | +6 / -3 / -0 | +3 / -2 / -0 |
  | Fade, bars 189-192, 1.5-4 kHz | `arrdiff.py` | 4.1 dB | +3 | +3 |
  | Low width below 150 Hz, bars 13-36 / 37-56 / 69-88 / 89-168 / 169-192 | side/mid | -22.8 / -23.7 / -23.6 / -23.6 / -23.6 | -40.4 / -40.1 / -37.8 / -32.5 / -30.9 | -26.7 / -26.6 / -26.6 / -25.9 / -25.9 |

- **Gaps closed earlier, measured again** (ps1, before, after):

  | Gap | ps1 | Before | After |
  | --- | --- | --- | --- |
  | 1 kHz knock, bars 93-104, per even 16th (`stepbands.py`, 60 ms) | 27 to 31 | 26 to 29 | 27 to 29 |
  | 600-1500 Hz, bars 69-104 (`arrdiff.py`) | 0 | -0 to +3 | +0 to +2 |
  | 1008 / 1270 Hz, bars 69-88 | 0 | +0.2 / +2.7 | +0.3 / +2.9 |
  | Bars 13-36, 1.5-4 kHz (`arrdiff.py`) | 0 | -4 to +0 | -4 to +0 |
  | Width above 5 kHz, bars 13-36 / 37-56 / 69-88 / 89-168 / 169-192 / 193-204 | -1.9 / -1.8 / -1.4 / -1.2 / -1.3 / -1.4 | -1.9 / -0.8 / -1.2 / -1.2 / -0.8 / -1.3 | -1.9 / -0.9 / -1.2 / -1.2 / -0.8 / -1.2 |
  | 90-150 Hz share, bars 89-168 | 32.9% | 32.9% | 32.6% |
  | Bar 12 air, 4-11 kHz level | 7.5 dB | 8.3 | 8.2 |
  | Intro, bars 1-8 (RMS, shares, width below 150 Hz) | | | unchanged |
  | Outro below 50 Hz | 0.0% | 0.1% | 0.1% |
  | Kick tail, -12 dB point | 190 ms | 280 ms | 280 ms (kick unchanged) |

- **Regression checks** (ps1, before, after):

  | Check | ps1 | Before | After |
  | --- | --- | --- | --- |
  | RMS, bars 13-36 / 37-56 / 69-88 / 89-168 / 169-192 / 193-204 | -15.7 / -15.8 / -15.8 / -15.8 / -16.8 / -30.5 | -16.1 / -16.1 / -16.1 / -16.0 / -16.5 / -30.5 | -16.1 / -16.2 / -16.1 / -16.0 / -16.5 / -30.7 |
  | Shares 20-50 / 50-90 / 90-150 / 150-300 Hz, bars 89-168 | 24.3 / 32.7 / 32.9 / 8.2 | 23.0 / 32.6 / 32.9 / 9.5 | 22.8 / 32.5 / 32.6 / 9.9 |
  | Same, bars 13-36 | 22.1 / 35.2 / 33.8 / 8.1 | 23.6 / 33.4 / 33.7 / 8.7 | 23.6 / 33.5 / 33.7 / 8.7 |
  | Same, bars 169-192 | 27.5 / 28.8 / 34.4 / 7.7 | 29.7 / 25.4 / 35.8 / 7.6 | 29.4 / 25.2 / 35.5 / 8.2 |
  | Side/mid 150 Hz-1 kHz, bars 13-36 / 89-168 / 169-192 | -17.8 / -16.4 / -16.8 | -23.1 / -16.7 / -15.5 | -19.1 / -15.4 / -14.6 |
  | Third octaves, bars 13-56 and 69-88 | | | no band moved by 1 dB or more, but 3.2 and 4 kHz in bars 37-56, 1.2 to 1.5 dB towards ps1 |
  | Third octaves, bars 89-192 | | | 252 and 504 Hz towards ps1, 800 Hz -1.2 to +0.3 and -1.1 to +0.4, 2016 Hz in 169-192 +0.1 to -1.0 |
  | `arrdiff.py` per 4 bars, bars 1-192 | | | no band moved by 2 dB or more but the gaps above |

  These moves pass the 1 dB limit. They are kept as recorded exceptions:
  - **159 Hz, bars 9-11:** +3.1 to +8.9 dB, the E3 of the low E. The four low shares there now
    match ps1 within 2 points. E2 B2 E3 at volume 44 left them further off (4.9 / 8.9 / 16.3 / 64.7)
    for 159 Hz at +6.7.
  - **Breakdown:** the 20-50 Hz share fell from 4.0 to 3.0% (ps1 5.9) and side/mid below 150 Hz
    moved from -19.7 to -18.1 dB (ps1 -20.6). The sub no longer rings into bar 57. ps1's 20-50 Hz
    there is its kick and bass in bar 68.
  - **Outro:** the 90-150 Hz share fell from 39.3 to 33.1% (ps1 37.4), as the held tone has no
    harmonics where the struck line had, and ps1's tone wanders through F#2, G#2 and A#2. 504 Hz
    went from -0.5 to +2.0 and 1600 Hz from +1.7 to +3.1 dB, with the doubled B3.
  - **Side/mid at 150 Hz to 1 kHz, bars 89-192:** 0.9 to 1.3 dB wider, from the kick's width.
  - **D#5, bars 89-168:** -3.5 to -5.0 dB per beat against ps1. The doubled B3 raised the
    reference mean. The D#5 itself is unchanged.
- **Harmony check:** `repet.py ... stab` on both other stems from bar 137 reads the same 2-bar
  layer (the G chord, then A minor struck on the 14th 16th of bar 1, then the G chord struck on the
  14th 16th of bar 2). From bar 33 both read D4 and F#4 entering on the 5th to 7th 16th of bar 1.
  The per-bar reading (`amg.py`) shows the A minor in the same bar as ps1's in every bar from 137
  to 180.
- **Tried and reverted:**
  - The G voicing with B4 (type 15 in its first inversion) on the bed and echo chord: see the
    504 Hz finding above. It also moved 2 to 4 kHz in bars 13 to 68 through the echo chord.
  - The doubled B3 on the echo chord as well: 2 to 2.5 kHz went 2 to 3 dB further over ps1 in the
    breakdown.
  - E2 E2 B2 for the low E everywhere, at volume 52: the 50-90 Hz share went to 25% in bars 9-11
    (ps1 6.0) and 23% in bars 61-64 (ps1 10.3). At 40 everywhere, bars 9-11 read 11.9 / 7.2 / 13.1 /
    62.7.
  - The low E in bars 1-8 as well: the 50-90 Hz share in bars 1-4 went from 5.5 to 9.3% (ps1 3.8)
    and 300-600 Hz from 58.7 to 49.9% (ps1 65.3).
  - The bar 68 pickup with ps1's E1 on the 13th 16th as well: the breakdown's RMS matched (-30.0),
    but its shares moved away: 20-50 Hz 11.0% (ps1 5.9), 50-90 Hz 26.0% (41.4), 90-150 Hz 26.1%
    (18.2).
  - The outro tone at volume 26 with a G2 after each A minor: the 50-90 Hz share went to 15.0%
    (ps1 12.1).
  - The outro bed on the darker, decaying intro pad voice: 800 to 1270 Hz matched, but 504 and
    635 Hz went to -3 and -5 dB and 2 to 2.5 kHz to -5 dB, and 600 to 1500 Hz per 4 bars fell from
    0 to -3 dB.
  - The outro echo chord at 0.25 (was 0.45): no measurable change. The outro's 1.5 to 4 kHz is the
    ticks and the bed.
  - The tick fills at the usual ticks' volume: 1.5 to 4 kHz went to +4 and 4 to 11 kHz to +6 dB in
    bars 197-200.
  - The late whines at 0.22 and 0.12: no change past 0.32 and 0.25. The F#5, B5, C#6 and D6 left
    there are mostly the bed's harmonics.
  - Width 0.15 on the kick, sub, sub octave and pulse: -21 dB side/mid below 150 Hz (ps1 -23.6),
    but 150 Hz to 1 kHz 2 to 3 dB wider than ps1. 0.13 on the kick: 150 Hz to 1 kHz 1.6 dB wider in
    bars 89-168.
  - The late strike on row 3: in the 2-bar fold ours entered a 16th before ps1's.
- **The remaining gaps are in §25.4.1.**

### 20.29 Tuning pass on M19 (29 November 2026)

A pass against four gaps in §25.4.1, on the M19 engine (`m19-2d919050.wasm`, SHA-256 `2d919050…`).
Only `demoUndertow.ts` changed. Scratch files are in
`~/.cache/dub-techno-sep/work/m19-passes/undertow/` (`base.wav` before, `final.wav` after, with
`reg-*.txt`, `multi.py`, `sm3.py`, `coh.py`, `hit.py` and `ab.py`). The reference is ps1's
`htdemucs_ft` separation. Our side was measured on exact renders, and no render of ours was
separated.

- **Baseline:** `node tools/render.ts --demo=undertow --rate 44100` gave SHA-256 `8b5ab8cf…`, the
  final render of §20.28. The final render of this pass has SHA-256 `c3e623c7…`, RMS -17.1 dBFS and
  peak -1.0 dBFS.
- **Short windows depend on the seed.** A new note can shift the engine's random sequence (an inference from the next figures). With the
  seed alone changed (2611 to 2612), bars 9-11 moved by 5 points in the 150-300 Hz share, 2.5 and
  3.2 kHz in bars 37-56 by 1.3 to 1.6 dB, and 1.5-4 kHz per 4 bars by up to 3 dB. The intro and the
  outro were therefore tuned on means over 6 and 4 seeds. The song keeps seed 2611.
- **Low-end width. The agreed target is met in two ways:**
  - `widthTopHz` (120 Hz, with width 0.18 on the kick and 0.2 on the sub and sub octave, from 100 Hz,
    and 0.2 on the low bed) gives -24.1 dB side/mid below 150 Hz and -16.1 at 150 Hz-1 kHz in bars
    89-168. The M18 acceptance (§33.1.3) passes.
  - It cannot have ps1's shape. Its side is 7 dB under ps1's at 40 Hz and 3 to 5 dB over at 79 and
    100 Hz, as the width's high-pass starts at 100 Hz.
  - **New: ps1's low end is a level difference.** From 40 to 200 Hz its side is a copy of the mid
    (coherence 0.84 to 0.97 to 159 Hz, phase about 150 degrees), -23 to -25 dB in every third octave,
    in its drums and bass stems alike. The right channel is about 1 dB louder. A pan of 0.13 on
    the kick, the sub, the sub octave and the pulse gives -23.0 to -23.7 dB from 40 to 159 Hz.
  - The song uses the pan, and does not use `widthTopHz`. `b-wtop.ts` in the scratch folder holds the
    other variant. The low bed's width is 0.2 from bar 13 (was 0.6), 0.33 in bars 9-12, 0.25
    in the breakdown and 0.02 in the outro.
- **Intro E minor strike:** a song chord with B3 E4 G4 B4. The five-note chord [0, 5, 8, 12, 17] was
  tried and put E5 3 to 5 dB under E4, as a chord's voices are all level, so E5 is a note of its own on the
  pulse's channel at volume 30. The bass cells now name their instruments, because a cell without
  one keeps the channel's last instrument.
  - B4 also raised 504 Hz, so the intro's B minor strikes and pad play D4 and F#4 only (a song chord).
    ps1's B4 is 11 to 16 dB under them, and ours was 1 to 2 dB over them in bar 8.
- **Intro bars 9-11:** the low bed plays G2 B2 in bars 9-10 and E2 B2 from the E sus2, as song chords.
  ps1 has no E3 there (-73 to -79 dBFS until the E sus2, ours -44 to -45). The E sus2 strike of bar 10 has B3, as ps1 does.
- **Outro colour:** the song has 18 instruments. "Outro bed" is the bed voice with its cutoff at 720 Hz
  (was 1200) and resonance 0.3, which holds 635 Hz. "Outro tick" is a broader tick for the fills (high-pass 1500, band
  3200, Q 0.8), as the darker bed left 2 to 2.5 kHz to the ticks, and ps1's drums stem falls only 3 to
  4 dB from 4 to 2 kHz. The outro bed is at 0.355 (was 0.37), the low bed at 1.65 of it (1.4) and the
  pulse's B2 at 0.3 (0.26). The first outro chord is struck in bar 192 on the new voice.

- **Results** (ps1, before, after). Shares, side/mid and third octaves are from `cmp2.py --fine` on the full
  render. "Mean" is the mean over the seeds (a plain cut). Semitone levels use a Hann window of 8192 points
  in the beat after the strike, against the mean of B3, E4 and G4.

  | Gap | Measure | ps1 | Before | After |
  | --- | --- | --- | --- | --- |
  | Low-end width, bars 89-168 | side/mid below 150 Hz / 150 Hz-1 kHz | -23.6 / -16.4 | -25.9 / -15.4 | -23.6 / -16.1 |
  | Same, bars 13-36 / 37-56 / 69-88 / 169-192 | below 150 Hz | -22.8 / -23.7 / -23.6 / -23.6 | -26.7 / -26.6 / -26.6 / -25.9 | -23.7 / -23.7 / -23.6 / -23.5 |
  | Same, bars 9-11 / 57-68 / 193-204 | below 150 Hz | -11.8 / -20.6 / -21.0 | -7.7 / -18.1 / -17.3 | -11.5 / -18.8 / -20.2 |
  | Same, bars 89-168 | side/mid at 40 / 63 / 100 / 126 / 159 Hz | -22.8 / -23.5 / -24.2 / -24.5 / -25.0 | -32.1 / -28.7 / -20.3 / -24.3 / -24.1 | -23.7 / -23.7 / -23.0 / -23.4 / -23.6 |
  | Intro E minor, bars 3 / 7 / 11 | B4, semitone level | -1 / -6 / -4 | -15 / -16 / -18 | -2 / -1 / -0 |
  | Same | E5, semitone level | -6 / -9 / -10 | -22 / -22 / -22 | -10 / -11 / -11 |
  | 635 Hz, bars 1-8 / 9-11 | third octave | 0 | -7.3 / -8.4 | +0.4 / -3.7 |
  | 159 Hz, bars 9-11 | third octave, render / mean | 0 | +8.9 / +8.6 | -2.4 / -1.6 |
  | Bars 9-11, render | shares 50-90 / 90-150 / 150-300 / 300-600 Hz | 6.0 / 12.2 / 20.3 / 57.3 | 7.9 / 11.3 / 18.4 / 57.7 | 5.9 / 10.4 / 21.9 / 56.0 |
  | Same, mean | same | same | 7.6 / 10.8 / 15.7 / 60.9 | 5.7 / 10.1 / 19.5 / 58.7 |
  | Outro | 90-150 Hz share, render / mean | 37.4 | 33.1 / 32.0 | 37.3 / 36.8 |
  | Same | shares 50-90 / 150-300 / 300-600 Hz | 12.1 / 35.3 / 11.3 | 12.6 / 35.2 / 14.5 | 11.9 / 33.9 / 13.5 |
  | Same | 1008 / 1270 Hz, render | 0 | +3.5 / +4.6 | +0.6 / +1.0 |
  | Same | 504 / 800 / 1600 Hz, render | 0 | +2.0 / +3.5 / +3.1 | +0.6 / +2.0 / -1.9 |
  | Outro 1.5-4 kHz, bars 193-196 | `arrdiff.py` | 3.6 dB | +3 | -1 |

- **Regression checks:** RMS per section moved by 0.1 dB at most, but the outro, from -30.7 to -30.3 (ps1 -30.5).
  The power shares below 300 Hz moved by 0.1 point at most in bars 13-192 and 0.2 in the breakdown. No third
  octave below 1.2 kHz moved by 0.9 dB in bars 13-192. `arrdiff.py` per 4 bars: no band moved by 2 dB
  or more but 1.5-4 kHz in bars 105, 125, 193 and 205. The first two are within the seed's spread.
  The per-beat harmony error in bars 89-168 is 4.4 dB (4.4 before), the chord cycle's best lag
  is a whole cycle (0 or 4 bars) in every block of `lagcorr.py`, with 0.70 to 0.81 at lag 0. The 1 kHz knock is at 26 to 30 dB.

  These moves pass the 1 dB limit, away from ps1. They are kept as recorded exceptions:
  - **Side/mid at 150 Hz-1 kHz:** bars 13-36 from -19.1 to -20.6 (ps1 -17.8), bars 9-11 from -8.2 to
    -9.8 (ps1 -8.2). The kick had a width from 100 Hz up that the pan does not have. ps1's side there is above 250 Hz, in its chords.
  - **800 Hz, bars 9-11:** -0.6 to +3.0 (mean +1.1 to +3.8), the third harmonic of the E sus2's B3.
  - **252 Hz, bars 9-11:** -2.7 to +1.6, which is closer. **504 Hz, bars 1-8:** +2.5 to +3.1 (mean +2.1 to +3.0).
  - **Outro:** 200 Hz -1.2 to -2.2, 2016 Hz -0.9 to -2.5, 63 Hz -9.7 to -10.6, and 150-300 Hz from
    35.2 to 33.9%. 4 kHz moved from +0.7 to -0.4.
  - **Seed spread, not a change of sound:** 1.6, 3.2 and 4 kHz in bars 37-56 (-1.7 to -2.7, -0.2 to +1.3, +1.2 to
    +2.2), 2 kHz in bars 57-68 and 5 to 10 kHz in bars 9-11 (our noise floor).
- **Tried and reverted:**
  - `widthTopHz` at 150 and 100 Hz: 150 Hz left 150 Hz-1 kHz at -15.1 for -21.9 below 150 Hz. At width
    0.25 to 0.3, below 150 Hz was -20.8. The low bed's `widthTopHz` at 120 Hz changed nothing.
  - The kick, sub and sub octave at pan 0.08: -26.6 dB below 150 Hz. At 0.07 with width 0.06, the side
    cancelled at 79 Hz.
  - The outro bed at 800 and 900 Hz without resonance: 635 Hz went to -2.3 and -2.0. The resonance
    brought it back to -1.5.
  - The low bed at 1.8 of the bed: 90-150 Hz 38.6%. That run played the pulse on the strike voice.
  - Bars 1-8 without E3 in the low bed: 159 Hz in bars 5-8 went from +1.9 to -4.0. The low bed there is unchanged.
  - The E sus2 strike without B4: 300-600 Hz went to 52.5% (ps1 57.3).
- **The remaining gaps are in §25.4.1.** `instruments.test.ts` needs a change, as this song has 18 slots.
