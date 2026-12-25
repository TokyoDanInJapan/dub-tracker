---
name: track-from-reference
description: Create a Dubtracker track modelled on a reference recording (an audio file such as input/songs/*.m4a), or make an existing track or demo closer to its reference. The result is a song file the app opens (a tracks/<key>.ts builder written out with tools/write-track.ts), or, when asked, a built-in demo. Separates the reference into stems with Demucs, measures tempo, arrangement, harmony, melody and each instrument's sound with tools/analysis, builds the track, and checks renders against the reference with the same measurements. Use when the user asks for a track or song "based on", "modelled on" or "like" one of their recordings, or says a track's sounds, riffs, chords or melody sound wrong or differ from the original.
---

# Track from reference

Create a Dubtracker track from a reference recording, by measurement. No audio from the
reference goes into the track or into git. The patterns and sounds are written for the engine.

The tools are in `tools/analysis/`, and their README lists every script with its arguments.
Earlier runs are recorded in `plan/done/`: Undertow from ps1 (`demo-undertow.md`), Low Drift
from ld1 (`demo-low-drift.md`), Halflight from p1 (`demo-halflight.md`), and Salt Lantern from bcn
(`demo-salt-lantern.md`, whose §31.11 shows the method of step 4). The current gaps of
each demo are in `plan/pending/open-items.md` (§25.4).

## What to make

- **A track (the default):** a builder module `tracks/<key>.ts` that exports `make(): Song`.
  Write it out with `node tools/write-track.ts tracks/<key>.ts`, which gives
  `tracks/out/<key>.dubtracker.json` (ignored by git). The user opens that file in the app (Song
  tab, Load song), edits it there and saves it like any song. Ask the user whether the builder
  module itself should be committed: it is their music.
- **A built-in demo (only when asked):** a module `tracks/<key>.ts`, registered in `web/src/model/demos.ts` with a Japanese
  description in `web/src/ui/i18n/ja-panels.ts`. `node tools/build-demos.ts <key>` writes its set to `web/public/demos/`. The demo
  picker, the demo tests and the render tool then find it. Commit the module, its hashes and its set.
- **Other finished songs** go in the dub-tracker-songs repository, usually checked out beside this one.
- **Making an existing one closer:** revise its module and keep what already matches. Follow
  "Tuning pass" below.

## Plan the passes

One pass gives the right notes in the right places, but often with sounds that are plain, static or wrong in kind.
**Suggest at least two passes when you start**, and say what each gives the user. If they want only a quick sketch, do pass 1 and say what it leaves out.

1. **Pass 1, structure:** steps 1 to 6. Get the tempo, arrangement, harmony, parts and rough sounds right, and keep the
   patterns readable and editable, not a dump of detected notes. Keep a copy of the module and its full render.
2. **Review:** have a fresh agent compare the render with the reference, one that did not build the track. Give it the module,
   the render, the stems and the least certain parts, but not your conclusions. Ask for a list ranked by
   what a listener would notice, with a measurement, a proposed change and how sure it is for each item. It edits nothing.
   If you cannot start an agent, do the review yourself from new pictures and measurements.
3. **Pass 2, sounds:** work down the list with the "Tuning pass" below. The review's settings are proposals: test each one
   on a cut render, and keep it only if it helps.
4. **Compare the passes** section by section over the whole song, on the finished file (`sectionscore.py`). If a section got worse, find out why
   and fix it, or put the old sound back. One track's second pass made 10 of its 16 sections worse by darkening
   600-2000 Hz, and only this check showed it.
5. **Ask the user to listen** after pass 2, and say what still differs. Their ear decides whether a third pass is needed, and on what.
   Suggest one yourself only for a gap you can name. Stop when a pass no longer improves the figures or the sound.

For several recordings, give each its own builder, and limit how many renders run at once (`slot.sh`).
Ask for feedback on the first finished track, so that it can improve the others.

## Before you start

- Run `scripts/init.sh --analysis` once. It installs the Demucs environment (about 7 GB) and
  checks ffmpeg and numpy. If it is missing, ask the user before installing: it is a large
  download.
- Reference recordings live in `input/songs/`, which must never be committed.
- `engine/` belongs to Codex. This work changes only the track or demo module, the demo registry
  for a demo, tests, and the plan for a demo. If the engine cannot make a sound, say so and propose
  an engine slice. Do not change the engine unless the user asks for it. When they do, write the
  spec in `plan/pending/`, change `spec/contract.json` and run `npm run gen` in a new worktree, and
  have Codex build it, as in `plan/done/m20-stab-unison-sweep.md`. Ask for a preview wasm early, so you can
  start on the sound. Then verify it yourself: other demos must render byte for byte as before, and build it with
  `npm run build:engine`, as the app does (M20 built well from `engine/`, as Codex builds it, and crashed when built the app's way).
- Write scratch files (renders, `.f32` copies, PNGs) in `~/.cache/dub-techno-sep/work/<key>/`,
  and stems in `~/.cache/dub-techno-sep/stems/`, not in the repository. On this machine `/tmp`
  (and so the session scratchpad) is held in RAM, and a 7-minute float render is over 100 MB.
  Set `TMPDIR=$HOME/.cache/dub-techno-sep/tmp` for heavy jobs.
- Pin the engine when it may be rebuilt while you work: copy the wasm to
  `~/.cache/dub-techno-sep/wasm/` and set `DUB_WASM` to it for every render. Record its SHA-256
  with your figures.
- Check the limits in `spec/contract.json` (`limits`) before you plan the arrangement: the
  channels, the patterns, the pattern lanes per pattern and the song lanes. Every level that
  automation sets at row 0 costs a lane, so budget lanes per pattern early.

## Method

### 1. Separate first

```sh
tools/analysis/separate.sh input/songs/REF.m4a ~/.cache/dub-techno-sep/stems/REF
```

This gives `mix.f32`, `drums`, `bass`, `other` (the chords, melody, pads and high tones) and
`vocals`. The 6-stem model (`htdemucs_6s` as a third argument) rarely helps. On mf it moved
about 4 dB of the other stem into "guitar" and gave no cleaner chords. Analyse each part on its
own stem. A full mix misleads pitch analysis badly:

- A distorted kick's harmonics (its 3rd to 9th) land on chord and melody notes every beat, and
  its pitch sweep smears them into nearby 16ths.
- A pumping bed reads as hits between the kicks.
- Notes shared by the bed, stab and melody cannot be assigned to one part.

A steady part can change stem. mf's hiss sat in the drums stem until the drums entered at bar
11, and in the other stem after that. Before you call a part stopped, check its band in the mix
across the boundary.

### 2. Tempo, downbeat and arrangement (mix and drums)

- `bpmguess.py mix.f32 T0 T1` gives a first tempo, and `fold.py mix.f32 BPM0 T0 T1` refines it.
  Expect values such as 99.98 or 112.005.
- `down.py` gives the beat phase. To choose which beat is "1", read the kick per beat with
  `hitgrid.py drums.f32 BPM DOWN BAR0 BAR1 40 90 4 db 60 2048` around several breaks and fills.
  Pick the phase that puts entries, breaks and fills on phrase edges. In mf, bars with a kick on
  beat 1 only and a pickup on beat 4 decided it, though the kick came back on "beat 2" after two
  breaks.
- Re-check the downbeat against the entries, bar by bar. With ps1's real downbeat its kick
  enters at bar 12 and its hats at bar 37, not at bars 9 and 33 as first written.
- `arr.py mix.f32 BPM DOWN 4` gives band levels and width per 4 bars. Read the sections from it:
  entries, breakdowns, builds and fades.
- `stepbands.py drums.f32 BPM DOWN BAR0 BAR1` tells the drum parts apart per 16th (kick, snare,
  ghost notes, open hats, ticks, bleed) and gives each a per-step target. `grid16.py` gives five
  bands per 16th, and `hitgrid.py` one band bar by bar.
- Measure a step's level as the peak in a short window just after the step, as these tools do.
  A frame at a fixed offset read mf's ticks 10 to 15 dB low, and they were dropped at first.

### 3. Harmony, melody and sustained tones (the other stem)

- `repet.py other.f32 BPM DOWN REPS 180 1600 stab` gives the 2-bar layer (vamps and stabs)
  minus the steady bed. `... melody` gives the 8-bar layer minus the 2-bar layer.
- Read chords from the notes that recur at the 16ths clear of the kick (2, 6, 10 and 14 in 4/4).
  Look for changes struck early (anticipations, for example on the 14th sixteenth).
- Read the notes of each hit step separately (`peaks.py ... STEPS`, once per step) before you
  decide that every hit is the same chord. mf's stab played E3 G3 B3 on steps 3 and 11, and
  D4 E4 F#4 G4 B4 on 7, 8 and 15. A filter that kept only hits louder than the step a dotted
  8th earlier dropped 7 and 15, which are dry hits.
- Check weak extra notes against the harmonics of the strong low notes (`partials.py`). mf's
  G#4 and D#5 at -14 to -17 dB were the 5th harmonics of the stab's own E2 and B2.
- A "melody" is often a chord sample moving in parallel: check whether each hit holds several
  pitches before writing a single line. `notegrid.py` shows bar by bar where a line varies.
- `longtones.py other.f32 BPM DOWN T0 T1 600 3200 3 20 -22` finds long tones (drones, whines),
  which can define a track. It also reports dub-delay echoes. Confirm each one with
  `hitgrid.py` on a narrow band around its pitch before you write a held note. mf's "D#5 tone"
  was struck with the stabs.
- Fold finer than a 16th before you call a note held. Halflight's "pad notes" D#3 and F#3 were
  a struck riff, about a 16th long, once folded per 64th of a bar.
- For each held tone, check its pan, whether it clashes a semitone against a neighbour, and its
  level per section (`notelvl.py`).
- `hitpeaks.py`, `mprobe.py` and `contour.py` give a part's notes, its pitch movement (vibrato,
  bends, slides) and its decay.

### 4. Sounds (each stem)

**First find out what kind of sound each part is,** before you measure levels. Do this for every melodic part,
in bars where it plays alone (a breakdown, an intro, or a bar without drums), on the mix where you can:

1. **Look.** `specpair.py` draws the reference. Read it with N 1024 for attacks and 3072 for pitch.
   Evenly spaced lines suggest one voice, and uneven ones a chord. Look for the edge of a moving filter,
   smeared lines (unison), texture (noise), pitch glides, and silence between hits.
2. **Is each hit the same every bar?** `repeathit.py`. If it is, average over bars.
3. **One voice or a chord?** `combscan.py` gives the low note per 16th, also where its
   fundamental is filtered out, and `hittrack.py` the test. Suspect one voice when a "chord's" 7th reads about 30
   cents flat or its 3rd flat, which are harmonics 7 and 5. The ratios do not prove it. A resonance
   that steps through the harmonics, and strong 11th and 13th harmonics, are better evidence (calibrated on bcn only). A line may play several roles:
   bcn's riff, its bass's upper harmonics and its "noise hits" were one line through different filters.
4. **How does the filter move?** In `hittrack.py`, follow the peak harmonic over the offsets. For a chord,
   read third octaves per 16th (`stepbands.py ... abs`) and the edge in `specpair.py`. Note the direction: some filters open.
5. **Two oscillators or many?** In a held note, measure the width of the lines at 100 Hz, 500 Hz and 1.5 kHz. A
   width that grows with frequency is unison detune. Lines that beat regularly are a pair.
6. **What is noise, and whose?** `noisefloor.py` per section. A band that stays level whether the part plays or not
   is a bed of its own. Do not fill it with a part's harmonics.

Write the answer in the module's header (for example "one mono saw line, resonant low-pass closing 650 to 280 Hz in
150 ms"). If the engine cannot make that kind of sound, say so now, and propose a slice (see "Before you start").

- **Kick:** `kickbright.py drums.f32 ...` gives its spectrum shape, and `contour.py` on 35 to
  90 Hz gives its pitch sweep. Drive adds 120 to 1000 Hz energy.
- **Bass:** `contour.py` on 45 to 130 Hz gives its pitch movement (for example a slide down a
  fourth after 90 ms). `env.py` gives its length. `partials.py` at a note's steps gives its
  sub-octave and fifth. mf's bass carried both, about 13 dB under the note, except on B1. Use it
  too when `notegrid.py` reads a note in two octaves by turns.
- **Snare and hats:** `env.py`, or `bandenv.py` for any band and steps, gives attack and decay.
  A rim needs its `body` parameters for a noise tail. Measure in bars where the part plays alone:
  over bars with drum rolls, `env.py` averaged the rolls into p1's clap and gave a short tail.
- **Check the envelope, not only the spectrum.** mf's first rim had the right band shape but fell
  20 dB in 15 ms against 70 ms, and a 60 ms level table showed that as a level gap.
- **Width and level:** `arr.py` and `cmp2.py` give the side/mid per band, and
  `stepbands.py ... sm` or `lr` gives the width and pan per step.

### 5. Build

- Follow `src/demos/undertow.ts` and `low-drift.ts` in dub-tracker-songs for the shape, or `tracks/cold-relay.ts` here:
  - **Header:** a comment listing what was measured.
  - **Parts:** one function per part.
  - **Automation:** lanes set every level at row 0, so playback can start anywhere.
  - **Song:** a `make()` per section and an `order` that follows the measured arrangement.
- When the bars do not repeat, encode the measured events. `hitgrid.py ... json` gives one string
  per bar for a band (a digit per 16th, in 3 dB steps). Build each pattern from its bars'
  strings, and share identical patterns. This kept mf's 57 patterns exact without hand-writing
  them.
- Take the helpers (`put`, `fx`, `dbv`, `db`, `inRange`, `barLanes`) from `web/src/model/songKit.ts`. Do not copy them.
- A track module imports from `../web/src/model/song.ts`, `music.ts`, `params.ts` and
  `../web/src/contract.gen.ts`. `npx tsc -p web` type-checks `tracks/` too.
- Use what the engine offers:
  - **Stab:** `unison` (2 to 8 oscillators over ±`detune`), `filterSweep` with its delay and time (opens or closes
    the filter), `filterRes`, and `noise` with `noiseGain` through the same filter (from M20).
  - **Pitch:** the pitch envelope (`pitchStart`, `pitchEnd`, `pitchHold`, `pitchTime`) and `Nxx`
    slides.
  - **Snare:** the rim `body`.
  - **LFOs:** synced LFOs with volume and pitch targets.
  - **Delay:** extra delay taps.
  - **Pure tones:** the sub instrument played high.
  - **Chords:** chord types (see `CHORDS` in `contract.gen.ts`). There is no dominant 7th type.
    For any other voicing, add a song chord (`song.chords[i] = { name, intervals }`) and select it
    with cell flag bit 1 (`FLAG_SONG_CHORD` in `model/songChords.ts`).
  - **Effects:** up to four insert effects a channel (`channel.inserts[slot] = newInsert(type,
    {...})` from `model/inserts.ts`). The `eq` type gives extra bells, shelves, high-pass,
    low-pass and notch bands, for example to cut one harmonic of a sub.
  - **Width:** channel `width` with `widthHz` and `widthTopHz` limits the added side to a band.
  - **LFO shapes:** `sawDown`, `sawUp` and `square` as well as the smooth ones. A synced
    `sawDown` on volume gives a pulse that falls and resets every cycle.
- Mind the units:
  - MIDI 60 is C4, so C5 is 72 and D6 is 86. Check octaves against your comments.
  - A cell volume `v` has gain `(v/64)²`, so halving it costs 12 dB.
- **For a demo:** register it and build its set. The integration tests cover every registered demo.

### 6. Compare, adjust, repeat

1. Write a track with `node tools/write-track.ts tracks/KEY.ts`, then render it for analysis with
   `node tools/analysis/demo-stem.ts tracks/out/KEY.dubtracker.json x.f32 all` (a demo: `KEY` in
   place of the file). Give a channel list in place of `all` for our exact stems. To test one
   change in seconds, render a cut of order entries with `--patch`. The README gives its `DOWN`
   (`0@BAR`). Add `--chase` when notes, decays or tails sound across the cut: it renders from the
   song's start and keeps the audio from the cut. Until 28 November 2026 `--chase` copied held
   notes without their gates, which made cut renders of Low Drift and Salt Lantern ring on.
2. **Look before you score.** Draw the reference and our render with `specpair.py`, for every melodic part where it
   plays alone and in one main section, and look at them. If a part differs in kind (held against
   short, steady against moving, lines against noise), rebuild it. Do not tune it. Then score `contourcmp.py`, old
   against new: the correlation should rise in the part's bands. Read the spread and bias too.
3. Check the overall balance: `cmp2.py REF DEMO ...` over the main section. Aim for third-octave
   bands within about 5 dB, and matching power shares below 300 Hz.
4. Check the level over time: `arrdiff.py` per 4 bars, mix against mix, finds missing sections,
   fades and parts at a glance. `stemcmp.py` then says which part a gap belongs to.
5. Judge a stem only in its own range. mf's bass stem held stab mids, snare and hiss above
   500 Hz, so those bands go to the mix check. Stems bleed in time too. From about 300 ms after
   a kick, ld1's drums stem carried the bass.
6. Check the harmony: run `repet.py` on both **other** stems. The chords and changes should read
   the same, bar by bar. Then run `lagcorr.py` over the song: Undertow's 4-bar cycle had turned
   by 2 bars from bar 137, which a 2-bar fold cannot see. `chordcorr.py` is only a coarse score. Never accept a harmony change
   because a full-mix score rose.
7. Check each sound: `env.py`, `bandenv.py`, `contour.py` and `mprobe.py` on our exact stems
   against the reference stems.
8. Change one thing at a time and measure again. Revert anything that measures worse. When a
   change has no effect, check that the part actually plays: render it alone.
9. Check for overload before the limiter. The final peak hides it, because the limiter always holds that down. `headroom.ts` compares the
   level per 16th with and without it. One track's drums ran 14 dB over full scale while its peak looked normal.
10. Check that the kick and sub do not cancel: `lowend.py` compares the low end after each downbeat with the reference. If it
    drops on some bars, render the kick and sub alone and together. If the fault is on the same step of every loop, try a
    bass note-on a few milliseconds later (cell `micro`). If only some loops are weak, the sub's phase drifts against the
    kick: a small `tune` that gives a whole number of cycles per loop fixes it, and a later note-on only moves the fault.
11. Check the voices: `checksong.ts` per order entry, and `voices.ts` per channel and step. The engine has 32,
    so aim for about 24 and leave the user room to add notes. Gate chords before the next strike and shorten releases
    before you drop notes.

### 7. Finish

- **A track:**
  - Run `npx tsc -p web --noEmit`, write it out, and run `checksong.ts`: the song file must
    round-trip, play to its end and never run out of voices.
  - Report the file path and how to open it.
- **A demo:** run `npx tsc -p web --noEmit` and
  `node --test 'web/src/**/*.test.ts' 'tools/**/*.test.ts'`, and add a section to the demo's file
  in `plan/done/`, and update its gaps in `plan/pending/open-items.md`.
  - **Section contents:** what the reference measures, what the demo does, a comparison table and
    the gaps that remain.
- **Either way:** report the measured results, the render path and which passes are done. After pass 1, suggest the
  review and second pass. After pass 2, ask the user to listen. Ask before committing.

## Tuning pass

Use this to make an existing track or demo closer, against a list of gaps (for a demo, its table
in `plan/pending/open-items.md` §25.4).

1. **Kind first:** if the user says that a part sounds wrong, or for the first pass on a demo, do the
   "what kind of sound" steps of step 4 on it and draw both with `specpair.py`. Do not start from the gap table:
   its gaps assume that the part is the right kind of sound.
2. **Baseline:** render the current module with the pinned engine, and check that it matches
   the last recorded render byte for byte (`cmp`). If it does not, find out why before you
   change anything: the "before" figures depend on it.
3. **Check each gap is real** on both readings, the reference's separated stem and our exact
   channel render. Re-read the target first: several recorded targets were artefacts (see
   Lessons).
4. **Change one thing, then measure** the gap and the regression checks: the power shares
   below 300 Hz, the loudness (RMS) and every third octave of the main sections. Keep a change
   only if the gap improves and nothing else moves by more than about 1 dB. Do not fill a gap in a band with a
   part that does not play there in the reference. A cut render (step
   6) is enough to test a gap in one section. Run the regression checks on a full render.
5. **Record** a table of reference, before and after for each gap and each regression check,
   a "tried and reverted" list with the reason for each, and the gaps that remain. For a demo
   this goes in its file in `plan/done/`, and `plan/pending/open-items.md` keeps only what
   remains.

## Lessons

- For a mono copy of a stem, use `-af "pan=mono|c0=0.5*c0+0.5*c1"` in ffmpeg. `-ac 1` came out 3 dB louder than the
  average of left and right on our float stems, and every level fitted to it was 3 dB too high.
- `fitsound.ts` finds good starting params for a drum or a struck sound. Judge the result in the mix, not by its own score.
- A snare fits better as two or three `hat` layers (ring, body and noise) than as one `rim`, which is a short spike by design.
- The engine cannot sing. A soft tone on the sung notes is a stand-in, so say so, and ask whether the user has the vocal as a separate file.
- Measure, do not assume. For example, a "static E minor 9 bed" was really two chords (Gmaj7
  and Am9) averaged, and a "single-note melody" was the top of moving chords.
- Separate before transcribing. The full mix produced plausible chord readings (Cmaj7 against
  G#m7) that were kick and bass harmonics. They scored worse when tried.
- A sound's character is usually its envelope, pitch and filter movement, not its notes. Measure
  attack, hold, decay, slides and vibrato.
- When the user says something differs, ask what and where, then measure that spot.
- Measure our own side from exact channel renders (`demo-stem.ts`), and separate only the
  reference. Demucs misreads our renders: it puts noise tops and swells in the drums stem and
  drops quiet hits. In November 2026 four of Low Drift's recorded gaps and Halflight's "intro low
  notes" gap were such artefacts. Report a gap only when the separated and exact readings agree.
- Isolated renders change the bus. `demo-stem.ts` mutes the other channels, and the ducker
  reads its source channel before the mute, so ducking still happens. The glue compressor sees
  a different mix, though, so judge levels that the glue moves on full renders.
- The stems may not sum to the mix. bcn's four stems sat 3 to 4 dB under its mix at 1.5-4 kHz,
  and the mix minus the stems was a broadband noise bed under the drums. Against the drums stem
  alone, our snare looked right, while in the mix it stood 8 to 19 dB over the steps between
  (bcn 2 to 4). Check a part's level against the steps around it in the mix as well.
- A dip in a held part is not always ducking. Salt Lantern's bass dipped at the same 64ths with
  no drums, and not after every kick: two tones near 92 Hz were beating. Check a dip in bars
  without the supposed source before you reach for the duck.
- A third-octave gap may be broadband. Compare the strongest lines in the band with the band's
  total before you blame one part. Halflight's 400 Hz gap was mostly broadband, though the sub's
  10th harmonic sat on that line.
- A power share is relative. Added treble lowers a low band's share even when the low band is
  unchanged, so check the absolute band level as well.
- A song lane that sets a level at row 0 wins over the fader. To change that level, change the
  value the lane writes.
- Channel drive is a symmetric clip, so it adds odd harmonics and squashes the 2nd. For even
  harmonics on the sub, use the instrument's own `drive`.
- Window choice changes spectral figures by a dB or more (a rectangular 50 ms window and a Hann
  window differed by 1.1 dB on the same kick). State the window and the bins with every figure
  you record.
- Averages can match while a sound is wrong in kind. Salt Lantern's riffs passed four tuning passes on
  third octaves and partials averaged over a section, and the user still heard them as wrong. They were a mono
  line through a moving filter and a swept unison chord, and ours were held chords (§31.11). Each pass
  had then filled the missing band with the wrong part.
- A pattern seen only in a separated stem may be the separator's. bcn's "texture on every 16th but the snare
  steps" was a steady noise bed, whose snare steps Demucs put in the drums stem. Look for it in the mix.
- Use a control for a new test. Whole-number ratios, cents from them and comb clarity all looked like proof of one
  voice, until the same test on our own chord scored as high.
- Check pitched drums against the key. Salt Lantern's snare rang at 520 Hz (C) against an F# riff, where
  bcn's rings at 465 Hz (A#). It was measured right at first and set wrong in the build.
- Do not judge an improvement from a table by eye. Compute the figure for the old and the new render,
  over the same bars. A figure that does not improve shows what is still missing: the 430-500 Hz band led to the snare.
