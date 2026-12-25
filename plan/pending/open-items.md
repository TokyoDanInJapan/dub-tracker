# Open items

§25. This is the current list of work that is not yet done. When an item is done, record it in
the milestone or demo file under `../done/` and remove it from here. Each item names the section
it came from. Section numbers are those of the original single `PLAN.md` (see the index in
`../../PLAN.md`).

The songs named here (Undertow, Low Drift, Halflight and the others) moved to the dub-tracker-songs repository on 26 December 2026 (§41).

## 25. Open items (25 November 2026)

### 25.1 Engine

- **Kick tail and sub drive** are built in M13 (§26), and the drive's bias in M15 (§29).
  Halflight uses `driveBias` 0 (§23.6), which closed its sub's 4th harmonic and, with its
  channel drive gone, the DC offset. Its 6th stays 7 dB high.
- **M17 (§32)** is merged: channel `eqQ`, chord 15 `min9Fifth` and rim `toneDecay`, for the
  Halflight, Undertow and Salt Lantern gaps that needed them. The demos do not use them yet.
- **M18 (§33)** is merged and accepted with recorded exceptions (§33.6). It adds channel
  effects: four insert slots a channel, with an `eq` type (bell, shelves, high-pass, low-pass,
  notch), width's upper edge `widthTopHz`, the LFO shapes `sawDown`, `sawUp` and `square`, and
  up to 16 song chords. These cover the four ideas proposed after the M17 passes (§20.28,
  §23.7). The tuning acceptances of §33.1 are met: Halflight's sub 6th and sub pulse (§23.8) and
  Undertow's low-band width (§20.29). Undertow then keeps a pan instead of `widthTopHz`, as ps1's low
  end is louder on the right. Its B3 E4 G4 B4 E5 strike uses the song chord without its E5, since all
  chord voices are level. Low Drift and Salt Lantern use song chords too (§21.12, §31.9).
- **M19 (§34)** is merged and accepted with recorded exceptions (§34.4): up to 64 instrument
  slots a song. Undertow uses 18, Low Drift 19 and Salt Lantern 21.
- **Later effect types.** The insert record fits a zero-latency compressor, a stereo chorus and a
  bit crusher without a format change (§33.5, review part 10). Each needs its DSP, a contract
  entry and labels.
- **Salt Lantern's riff proposals (§31.7) need no engine work.** A per-channel fine tune and chord
  levels per cell were proposed because all 16 instrument slots were full. With M19's 64, a part has
  its own instrument, with its own `tune` and chord levels (§31.8). The louder stab noise is an atmos
  voice struck with the riff (§31.9).
- **DC after channel drive.** Channel drive on a sub leaves a small DC offset (0.004 in
  Halflight before §23.6). No demo needs a fix now. A DC blocker after channel drive would
  change every song that uses channel drive.
- **M16 (§30)** is merged and accepted with recorded exceptions (§30.4): up to 64 channels a
  song. No demo uses more than 16 yet.
- **M14 (§27)** is merged and accepted with recorded exceptions (§27.5). Its channel width, kick
  knock and 64 pattern and song lanes replace three earlier engine items: mono voices (§21.4),
  the missing kick knock (§21.8) and the 8-lane limits (§22.2). Whether they close the track
  gaps is measured per demo in §25.4.
- **Vocal formants.** Halflight's swell and bursts sound vocal. §24.2 left them to sound design.
  The M12 measurement suggests an atmos voice with `bedGain`, filtered to 300 to 1500 Hz, before
  any engine work.
- **Duck:** one duck source only (§21.4).
- **Pattern length:** patterns are 4 bars, so 3-bar and 12-bar cycles cost pattern slots
  (§21.4).
- **Sampler:**
  - continuous tempo-following (deferred in §18.4)
  - slices with a loop (rejected for M7 in §18.4)
  - sampler-position chase (out of scope in §24.2)
- **Note chase** does not rebuild voices lost to earlier voice stealing (out of scope in §24.2).

### 25.2 Web

- None open. Recording position, enum release and the top bar were done in M17 (§32.4).

### 25.3 Checks

- **Plain `cargo test` overflows its stack.** `control_reference_points_are_bit_exact` needs more
  than the default test thread stack in an unoptimised build, and did before §38. Use
  `RUST_MIN_STACK=16777216`.
- **M13 to M20 CPU gates.** Rerun `python3 scripts/m13-run-gates.py` and
  `python3 scripts/m14-run-gates.py` in `engine/` on a quiet machine (§26.4, §27.5), M15's A/B
  against M14 (`python3 scripts/m15-adjacent-ab.py`, §29.4), M16's gates and retained A/B
  (`engine/M16_REPORT.md`, "Evidence and reproduction", §30.4), M17's A/B against M16
  (`engine/M17_REPORT.md`, §32.4), M18's round 2 campaign against M17
  (`engine/M18_REPORT.md`, "Round 2 — CPU", §33.6), M19's campaign against M18
  (`engine/M19_REPORT.md`, §34.4) and M20's against M19 (`engine/M20_REPORT.md`, §35.3).
  Use the refactored engine (§38) as the current build. Codex's runs were on a loaded machine.
- **M11 preroll gate.** Rerun `taskset -c 7 node --no-liftoff tests/m11-wasm.mjs` in `engine/`
  on a quiet machine. After the first-upload fix (§24.3), its ordinary render callbacks still
  failed at loads of 8 to 17.
- **Low Drift's outro at 2 kHz** moves by 1.1 to 1.8 dB when unrelated notes are added. Other seeds on
  an unchanged module move 2016 Hz by up to 0.9 dB and 2540 Hz by up to 2.4 (§21.12). Added voices
  shifting the shared random draws is the likely cause, and no action is planned.
- **Listening tests** to tune the delay and reverb by ear were proposed in §14. There is no
  record that they were done.

### 25.4 Track gaps

Measured on 25 November 2026 at commit `effa102` (M12), against each reference's Demucs stems.
Every gap below was checked on the demo's own channels rendered alone, as well as on its
separated stems. Gaps where the two disagreed are listed as measurement artefacts. The class is
**tuning** (the track can fix it with existing features), **engine** or **arrangement limit**.
Renders, stems and scratch files are in `~/.cache/dub-techno-sep/work/gaps-*` and
`~/.cache/dub-techno-sep/stems/*-m12`.

Of the 41 gaps first measured, 38 were tuning. The tuning passes on Undertow (§20.25), Low
Drift (§21.8) and Halflight (§23.2) have since been recorded. A second pass on each demo, using
M14's width, knock and lanes (§20.26, §21.9, §23.4 and §28.5, 27 November 2026, engine
`2518889b…`), measured every remaining gap again. The tables list only what remains.

#### 25.4.1 Undertow against ps1

ps1 at 112.005 BPM with its downbeat at 1.253 s. The M17 pass (§20.28) found and closed a 2-bar
shift of the chord cycle in bars 137-180, and closed the strike rhythm, the intro bars 9-11
balance, most of the outro balance, the mid bed colour and most of the low-end width. The 504 Hz
row was a bass-stem effect. These remain:

| Area | ps1 | Undertow | Audibility | Class | What would close it |
| --- | --- | --- | --- | --- | --- |
| Beat jump, bars 178-180 (new) | The kick stutters in bar 178. From bar 180 the grid sits about 0.6 beat off the bar grid, to the end | straight on the grid | low | tuning | A fill pattern for bar 178. Moving the rest would need every later cell 2 to 3 rows late |
| Breakdown low end, bars 65-68 | RMS -29.9 dBFS for bars 57-68, 50-90 Hz 41.4%, a low tone wandering from E2 to B2 in bars 66-68 | -31.0, 33.1% | low | tuning | A held sub-octave tone with slow N slides in bars 66-68 |
| Intro bars 9-11, upper mids | 0 | 800 / 1008 / 1270 / 1600 Hz +3.0 / +5.3 / +3.6 / +7.5 | low | tuning | A darker strike voice for bar 10 (B3's third harmonic), or B3 as its own note |
| Intro 504 / 635 Hz | 0 | 504 Hz +3.1 in bars 1-8, 635 Hz -3.7 in bars 9-11 | low | tuning | B4 a little softer than its chord |
| Outro colour, bars 193-204 | 0 | 800 Hz +2.0, 1600 / 2016 / 2540 Hz -1.9 / -2.5 / -2.7, 3200 Hz +3.2, 63 Hz -10.6 | low | tuning | The ticks' spectrum |
| Fade 1.5-4 kHz, bars 189-192 | 4.1 dB | +3 | low | tuning | The bed's upper harmonics, and the fade's hats |
| 504 Hz, bars 37-56 | 0 | +1.7 | low | tuning | B4 in the rootless B minor and E sus2 |
| Side/mid 150 Hz-1 kHz, bars 13-36 / 193-204 | -17.8 / -15.7 | -20.6 / -12.7 | low | tuning | Width on the upper chord in bars 13-36. The outro bed is wide |
| Kick tail | -12 dB at 190 ms | at 280 ms | low | tuning | A shorter `decay` needs 50-90 Hz energy from elsewhere first |

#### 25.4.2 Low Drift against ld1

ld1 at 100 BPM with its downbeat at 0.232 s. The M17 pass (§21.11) closed the low mids at 400-504 Hz
in the peaks and the breakdown, the intro width and the breakdown's 1 kHz, with ld1's step-14 and
step-3 accents, a held C#5 in peak 2, a low breakdown triad and width on the bass. These remain:

| Area | ld1 | Low Drift | Audibility | Class | What would close it |
| --- | --- | --- | --- | --- | --- |
| Swept percussion, steps 8 and 2 | -12 dB on step 8, -7 / -8 on step 2 (355-449 Hz) | -15 to -16 on step 8, -12 / -10 on step 2 | low | tuning | A slower fall on step 8, a louder step 2 |
| Peak-1 accent width | side/mid +2 at 630 Hz on steps 3 / 14 | -7 / -4 | low | tuning | Width on the accents alone |
| Snare room shape | fast drop, then a plateau | 100-200 ms 3 to 7 dB high | low | tuning | A narrow, longer and quieter second layer |
| 2.5-3.2 kHz | | 2540 / 3200 Hz -1.2 to -2.6 dB | low | tuning | The snare and clap EQ, with a narrow `eqQ` |
| Peak-2 voices | | at the 32-voice limit 1-3% of the time in bars 109-136 (before §21.11 too) | unknown | tuning | Shorter stab tails in peak 2 |
| Outro at 1-2.5 kHz | | 1008 Hz -2.1, 1600 Hz +1.2, 2016 Hz -1.6. Seeds alone move it by up to 0.7-0.9 dB (§21.12) | very low | check | Probably random-stream use, no action |

#### 25.4.3 Halflight against p1

p1 at 112.00 BPM with its downbeat at 6.43 s. The M17 pass (§23.7) closed the 1 kHz line of bars
17-32 and the 90-150 Hz excess, added p1's 16th pulse to the sub with a channel LFO, and filled
the floor and the G4 from bar 81 (a 17th channel). These remain:

| Area | p1 | Halflight | Audibility | Class | What would close it |
| --- | --- | --- | --- | --- | --- |
| Sub attack and duck | a bright attack at 350 Hz-2 kHz per 16th, harmonics pulse deeper, 1st 16th -8.1 to -11.3 dB from the beat's peak, 31 Hz third octave 0 | no attack, 1st 16th -6.3 to -9.5, 31 Hz -2.2 | low | tuning | A deeper, faster duck on the sub, and a short noise or click layer per 16th |
| 1270 and 1600 Hz | 0 | 1270 Hz -1.4 and 1600 Hz -2.3 in bars 65-74, 1270 Hz -1.5 in 82-129, 1008 Hz +1.7 in 49-56 | low | tuning | p1's F6 and D#6 in 82-129, a bell per section |
| 400 Hz band | 0 | -1.1 / -2.0 / -0.4 dB in bars 82-129 / 33-81 / 17-32 | low | tuning | Bars 33-81: p1's other stem is 1.7 dB over ours at 400 Hz, plus the bass attack |
| 800 Hz band | 0 | -0.9 / -2.4 / -2.2 / -1.5 dB in bars 33-48 / 49-64 / 65-81 / 82-129 | low | tuning | Broadband pad or riff energy |
| F4, bars 35-44 (new) | F4 -15.9 dB in bars 35-38, -20.3 in 41-44 | -23.8, -24.4 | low | tuning | A second narrow note beside the D#4, and 400 Hz -2.6 |
| Bars 75-80 | thins out above 600 Hz | 1008 / 1270 Hz +1.8 / +1.3 dB, 4 kHz +4.5, 6.4 kHz -2.4, 317 Hz +1.9 | low | tuning | The narrow 4 kHz excess, and air at 6.4 kHz on its own |
| 100 Hz band | 0 | +2.2 dB (82-129), +0.8 to +2.5 elsewhere | low | tuning | The kick. An `eq` at 100 Hz, Q 2, -3 dB lowers 90-112 Hz by 2.6 dB |
| Pad width, bars 17-32 and 82-136 (new) | side/mid 1-5 kHz -6.5 in bars 17-32, 150 Hz-1 kHz -7.4 in 82-129 | -8.6, -6.7 | low | tuning | A spread per section needs its own pad instrument |
| Sub series, bars 17-32 | 2nd -12.6, 4th -21.8 dB | -20.2, -26.7 | unknown | check | Read from the bass stem only. May be stem bleed |
| Noise floor 1.1-4 kHz, bars 17-81 | median bin 7.0 / 12.5 / 13.1 dB in bars 17-32 / 33-48 / 62-81 | 4.0 / 5.7 / 5.9 | low | tuning | A narrower bed with the pad lines lowered. p1's stems sum to less than its mix floor |
| Kick attack, 800 Hz and the 93 ms top | -34 dB at 800 Hz (46 ms), -50 to -57 dB at 1.3-3.2 kHz (93 ms) | -40, and -54 to -61 | very low | tuning | One hole between the sweep and the knock |

#### 25.4.5 Pale Harbour against mf

mf at 125.00 BPM, with bar 1 at 0.15 s. The M17 pass (§28.7) closed the high voicing's brightness,
the bright events on the beats and G#4 and D#5 (a separate layer on channel 13, to judge by ear).
These remain:

| Area | mf | Pale Harbour | Audibility | Class | What would close it |
| --- | --- | --- | --- | --- | --- |
| 635 and 1270 Hz bands, bars 65-186 | | 635 Hz -1.7 to -2.0 dB, 1270 Hz -1.6 to -2.0, 1600 Hz +1.0 to +1.3 | low | tuning | The stab notes in the 635 Hz band now match mf, so the shortfall is probably broadband: the delay's or reverb's tone |
| High voicing, bars 25-44 | 2nd harmonics 10-15 dB under B4 (steps 7 and 15) | -1 to -10 dB (F#5 -1, B5 -3) | low | tuning | Find what carries F#5 and B5 on those steps (the upper voicing's tails or echoes) first |
| Bars 169-212 | 600-1200 Hz share 0.8% | 0.5%, and 600 Hz-1.5 kHz -5 dB in bars 169-172 | low | tuning | The upper voicing's level or its bright hits in these bars |
| Intro, bars 11-24 | | 504-1270 Hz +2 to +4 dB | low | tuning | A darker low voicing in the intro, and quieter bright hits on the throws in bars 17 and 21 |
| Kick attack, first 80 ms (drums stem) | 99-315 Hz -18 / -28 / -37 / -47 dB against 63 Hz, click -51 to -56 at 1-2 kHz | -12 / -19 / -25 / -36, click -42 to -48 | low | tuning | A lower sweep matches, but moves the low shares 1.4 to 6.5 points. Our 90-300 Hz needs another source first |
| Bright events at 2 kHz, steps 1 and 9 | | 2016 Hz -5 to -6 dB | low | tuning | More top on the upper voicing without raising 1600 Hz |
| Loudness | -10.5 dBFS RMS | -15 dBFS | low | by choice | Left as it is: Pale Harbour is already the loudest demo |

#### 25.4.6 Salt Lantern against bcn

bcn at 86.92 BPM, with bar 1 at 0.1216 s. The riff 1 pass (§31.7) closed riff 1's tuning, its 9th
and C#6 excess, the low synth's voicing and octave, and the hiss floor per section. These remain:

| Area | bcn | Salt Lantern | Audibility | Class | What would close it |
| --- | --- | --- | --- | --- | --- |
| Riffs, between hits | the line's tail on steps 6 and 7, and a bed that moves with it | silence between riff 1's hits in bars 86-91, a steady bed | medium, not listened to | tuning | A chopped tail on steps 6 and 7, bed levels per step |
| Bars 57-60 | bar 60 a noise rising from 0.7 to 2.5 kHz, no bass or kick floor | 317 Hz -5.1 dB, 1008 Hz -3.0, 1600 Hz -2.6 and, in bar 60, 1150-1800 Hz 5 to 8 dB under on steps 10 to 16 | low | tuning | A swept noise in bar 60, more low mids in 57-60 |
| Bass sweeps, bars 49, 57, 73, 81 | the fundamental falls 10-30 dB over the bar | old note gates | low | tuning | A fader fall per bar |
| Riff 2 F#4, bars 77-84, steps 1-8 | 24-31 dB, 400 Hz -16.6 | 35-40, -12.9 | low | tuning | Less of the fifth's 2nd harmonic |
| Bass dips while the sub-octave plays | F#2 band -8, -14 and -9 dB at 64ths 4, 12 and 23 | -3, -11 and -12 (before §31.9 raised steps 6 and 7, to be read again) | low | tuning | A pitch curve per section for the beating tone |
| Low synth, breakdown | rumble at 30-80 Hz, 159 / 200 Hz -17.6 / -9.9, D4 on step 15 | no rumble, -18.6 / -7.3, no D4 | low | tuning | A low layer. The D4's source is not identified |
| Low synth, build | C#3 7 dB under F#3, E3 in bar 36 12 dB under ours | no C#3, F3 0-4 dB under in bars 35-36 | low | tuning | Per-bar levels for the fall notes |
| Kit A sub, bars 9-22 | 31-50 Hz 24 to 29 dB under the main band | 32 to 41 dB under | low | tuning | A low thump or tail on kick A |
| Width | 1-5 kHz -23.7 in bars 37-48, above 5 kHz -42 to -43 | -29.9, -32 to -33 | low | tuning | Less snare reverb above 5 kHz |
| Hiss | floor 37.5 dB under RMS in bars 53-56, 52-53 in the breakdown | 35.1, 46-47 | low | tuning | Lower `HISS_SECTIONS` for bars 53, 85 and 89 |
| Loudness | -11.7 dBFS RMS | -16.3 dBFS | low | by choice | Left at the other demos' level |

#### 25.4.7 Salmon against the user's recording

salmon at 171.004 BPM. Measured on 25 December 2026 (§39).

| Area | Recording | Salmon | Audibility | Class | What would close it |
| --- | --- | --- | --- | --- | --- |
| Snare on step 9 | | peaks 6 dB over full scale before the limiter, which takes 4.4 dB off that step | medium | tuning | A lower snare with `masterDrive` about 0.04, checked with `headroom.ts` |
| Voices, bars 34-73 | real voices | two breath-noise lines that keep the rhythm | high | arrangement limit | The user's vocal file on a sampler channel |
| Breath voices' tone | noise | a pitched buzz 20-28 dB under the noise, as `stab` always adds its oscillators | low | tuning | Layered `hat` noise |

#### 25.4.4 Earlier gaps that are closed or were artefacts

- **Undertow:** the low-band power shares match within 1 point, the 1 kHz band is within 1 dB,
  and the intro has as many whines as ps1. The B7 colour is now a tuning item, since the `maj`
  chord type exists.
  - After the M14 pass (§20.26): the width above 5 kHz is -1.1 dB against ps1's -1.2, from hat
    pan steps placed a 16th early and channel width on the air. The build's 600-1500 Hz gap was
    a real 1 kHz knock on ps1's even 16ths, now played by a rim (bars 69-104 within 1 dB).
  - The bars 13-36 brightness, the 90-150 Hz share (33.0%, as ps1) and the bar 12 air are closed.
  - The "regression" recorded here after §20.25 was §20.25's own "before" column, measured on
    M12. It was not a regression.
  - After the second M14 pass (§20.27): the intro's "5 dB short" RMS was ps1's rumble below 20 Hz
    (above 20 Hz, -37.3 against -37.4 dBFS). The intro balance, the B7 D#5 (-7 dB, as ps1), the
    outro sub tail and the build's 1.5-4 kHz are closed.
  - After the M17 pass (§20.28): ps1's A minor moves to the 2nd bar of each four from bar 137,
    which a 2-bar fold cannot see. Undertow now follows it (chroma correlation 0.76-0.82, was
    0.47-0.55). The strike rhythm, the intro bars 9-11 shares, the outro shares and the mid bed
    colour are within about 2 points or dB. The 504 Hz gap was in ps1's bass stem.
- **Low Drift:** the kick click, the bed voicing, the pad dips, the low mids at 300 to 500 Hz and
  the width above 5 kHz in bars 17 to 92 are within range. The peak-2 top, the stab hold and
  the dark soft phrase hits were Demucs artefacts: the exact renders match ld1.
  - The kick knock is closed by M14's knock (§21.9): 600-1500 Hz reads -15.3 to -15.9 dB against
    30-90 Hz in every section (ld1 -15.0 to -15.6, was -25), with the 90-150 Hz share unchanged.
  - The peak-2 width above 1 kHz is closed by channel width on the stab: -6.6 / -5.1 dB at 1-5
    kHz / above 5 kHz (ld1 -6.4 / -5.3).
  - The peak-1 low swell in bars 77-78 was a Demucs artefact: ld1's mix shows no rise at 30-90 Hz
    there.
  - After the second M14 pass (§21.10): peak 2's width at 150 Hz-1 kHz is -10.4 dB, as ld1. The
    low mids in bars 17-64 are within 1.4 dB, the intro's width above 5 kHz matches (-13.2), and
    the outro's 300-600 Hz share is 2.8% (ld1 2.9%).
- **Halflight:** the intro's low notes were a Demucs artefact (the exact render is within 1.4 dB,
  though the notes differ). The A#4 tone, the sub's level and low harmonics, the loudness and the
  swell's level are within range.
  - After the M14 pass (§23.4): the width above 5 kHz is -5.5 dB in bars 82-129 (p1 -5.7), with
    channel width on the A#4 tone. The 400 Hz band is +2 dB (was -3): it was mostly a hole in
    the kick's attack, which the knock fills.
  - The sub's 11th to 16th are within 2 dB of p1, and its 2nd, 5th and 7th match.
  - The clap tail was wrongly classed as engine: a longer rim `bodyDecay` gives -20 dB at 120 ms
    (p1 130).
  - The intro's 2 kHz excess is closed, and the drums and sub now dip under the swell in bars
    57-60, as p1's do. The bursts' 600-1500 Hz excess shows only in the separated stem.
  - After the second M14 pass (§23.5): the kick attack's 46 ms third octaves are within 4 dB of
    p1 except 800 Hz. The swell in bars 57-58 is within 1 dB at 600 Hz-11 kHz. p1's G4 tone in
    bars 33-80 is -30.2 dB (p1 -28.0), and the chord B voicing matches per bar within 3 dB.
- **Low Drift** (§21.11): 504 Hz in the peaks is -0.9 / -1.1 dB (were -2.4 / -2.5), 400 Hz in the
  breakdown -0.8 (was -3.0), the intro width at 150 Hz-1 kHz -26.3 dB (ld1 -26.4, was -30.5), and
  the breakdown's 1 kHz and floor between hits within 0.2 dB. The §21.10 figures from the old
  `--chase` cuts held on the exact full render.
- **Halflight** (§23.7): the 1 kHz line of bars 17-32 is +0.2 dB (was +4.9) with a narrow pad
  bell (`eqQ` 5), the 90-150 Hz share is 4.3% (p1 4.0, was 6.0), the sub pulses on every 16th
  (the 31 Hz third octave -2.5 dB, was -6.2) and the floor at 1.1-4 kHz is filled from bar 81.
- **Pale Harbour** (§28.5): the width in bars 65-186 is within 1.6 dB of mf below 150 Hz and
  0.3 dB at 1-5 kHz. The 635 Hz band is -1 dB (was -5 to -6), 300-500 Hz is within 1 dB, and
  200 Hz is -1 to -2 dB. The 200 Hz shortfall came from the stabs, not the kick.
  - After the second M14 pass (§28.6): the 800 Hz band is within 0.7 dB from bar 25, the low
    voicing's even harmonics are within 2 dB of mf (it is now a saw), and the echoes sit 7.4-9.2
    dB under the high hits (mf 7.7-9.4). The "darker kick attack" was a window artefact: on the
    drums stems ours is brighter.
- **Salt Lantern** (§31.5): kick B's decay now follows bcn's within 3 dB at five of eight 64ths
  (none before). The sub-octave's attack, riff 1's floor between stabs and riff 2's first half
  are within about 3 dB. The "bass wobble" of §31.1 was two tones near 92 Hz beating, now
  played on its own channel. It was not ducking.
- **Pale Harbour** (§28.7): the stab is split by step as in mf (steps 7 and 15 dark, the rest
  bright, on a new "stab upper" channel). The high voicing's 2nd harmonics are -9 to -17 dB
  against B4 (mf -12 to -24, were -3 to -6), the high hits' 800 Hz tilt is -10.2 dB (mf -9.7),
  and G#4 and D#5 sit at -9 and -8 dB against B4, as in mf.
- **Salt Lantern** (§31.6): the snare's 400-600 Hz tone falls 12 dB in 100 ms (bcn 100, was 40)
  with rim `toneDecay`, and stands 3 to 4 dB over bcn's noise bed (was 9 to 14). Riff 1's largest
  other-stem gap falls from about +10 to +3.5 dB. The bass fifth swells as bcn's does, kit B's
  63 Hz is within 1.4 dB, and the "noise sweeps" were noise hits on steps 14 and 16, now played
  on a 17th channel.
- **After the M19 passes (29 November 2026):**
  - **Halflight** (§23.8): the sub pulse, its 6th harmonic, 1-1.6 kHz in bars 33-64 and the 50 Hz
    third octave. Bars 75-80 thin out as p1's do (§23.9).
    The low-end width and the D#4 in bars 35-44 match (§23.10).
  - **Undertow** (§20.29): the low-end width, the intro E minor strike, the outro's 90-150 Hz share and
    1 kHz, and 159 Hz in bars 9-11 (-2.4 dB, was +8.9).
  - **Low Drift** (§21.12): peak 1's accents and 800 Hz, the swept percussion, and the breakdown notes.
  - **Salt Lantern** (§31.9): the low mids in bars 53-60 and 77-84 (the bass's own 2nd harmonic), the
    breakdown's Am, and riff 1's noise. The bass falls to F2 on step 11, a quarter step late.
    Bars 53-60's mids and riff 1's root per hit followed (§31.10), then both riffs, rebuilt on M20 (§31.11).
