# M12: Halflight's engine changes

§24. This is a record of implemented work. Section numbers are those of the original single
`PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists here are as
measured on the date given. The current open items are in `../pending/open-items.md`.

## 24. M12: Halflight's engine changes (draft, 16 November 2026)

§23.1 lists five changes that Halflight worked around. The user asked for all five, in one slice.
Claude drafts, Codex reviews, then the spec is frozen. Codex builds the engine and Claude the web
side, as in M10 and M11.

### 24.1 Slice 1 draft

- **Atmos bed gain (atmos 21, `bedGain`):**
  - **Why:** at full settings the model-1 bed reaches only about -41 dBFS RMS through a 0.6
    fader, so p1's noise swell (about as loud as the pad, 1 to 1.5 kHz) had to use a hat voice
    held at sustain 1, whose filters cannot go below 1 kHz (high-pass) and 2 kHz (band-pass).
  - **Form:** 0 to 36 dB, default 0, lin, `since: 11`, legacy 0, `smoothMs: 0`. A gain of
    `10^(bedGain/20)` on the model-1 bed only (its mid `a` and its side term). Crackle, hiss and
    model 0 are unchanged. It latches at trigger, like the other bed parameters.
  - **For Codex:** whether 36 dB leaves the voice enough headroom, and a calibration point (a
    proposal: HP 300, LP 3000, colour 0, width 1, `bedGain` 30, volume 64 reads about -12 dBFS
    RMS at a channel fader of 1).
- **Chord types 13 `maj` (0, 4, 7) and 14 `add9` (0, 4, 7, 14):**
  - **Why:** p1's B major had to be maj7 in its first inversion with member 4 silenced. Major and
    added-ninth chords are common in this style, and the type field has room for three more.
  - **Labels:** `M` and `Ma` (as `minAdd9` is `ma`). Type 15 stays unused.
  - **Compatibility:** today a type above 12 plays the root alone. A blob of version 10 or older
    keeps that for 13 and 14. From version 11 they voice like any other type, with the existing
    inversion, spread, drop and member rules.
- **Sub 2nd harmonic (sub 18, `harmonic2`):**
  - **Why:** p1's sub (and ps1's, §20.5) has a 2nd harmonic about 13 dB down. The sub voice adds
    only its 3rd, so Undertow and Halflight double the sub an octave up on another channel.
  - **Form:** 0 to 1, default 0, lin, `since: 11`, legacy 0. The voice adds
    `0.33 · harmonic2 · (1 − 4f/sr) clamped to 0..1 · sine(2φ)` before its low-pass, the
    counterpart of the 3rd harmonic's term. At 1 the 2nd sits about 9.6 dB under the
    fundamental, as the 3rd does at `harmonics` 1. With 0, the original arithmetic is kept.
- **Held-note chase (global 56, `noteChase`):**
  - **Why:** held tones struck many bars earlier stay silent when playback starts after their
    note-on. Halflight's A#4, C#5 and A#5 tones, and Low Drift's pads, are struck once and held
    for 20 to 50 bars.
  - **Form:** an enum, 0 off and 1 on, default 1, legacy 0, `since: 11`, automation none.
  - **Behaviour:** on a chased start (`dt_play_chased`, with or without preroll), the existing
    control replay (§20.13) also keeps one held-note record per channel:
    - A cell whose note sounds (it passes its probability and condition, as the replay already
      decides) sets the record: its note, resolved instrument, volume, chord and per-hit commands.
      The record is kept only if that instrument's `sustain` is above 0, so one-shot drums never
      chase.
    - A note-off (254), a gate (`G`) on the hit, or the next sounding note clears or replaces it.
      An `N` slide moves the record to its target note, with no retrigger.
    - At launch, each channel with a record retriggers it on the window's first sample (the
      preroll's start when there is one), from the start of its envelope. Phases, elapsed
      envelope time and seeds are not reproduced, as for every other voice in §20.13.
  - **For Codex:** the sampler (proposal: never chased), `X` ratchets and `D` delays on the
    record (proposal: ignored at launch), and whether a record should also clear when its
    envelope would have faded through a long decay with no sustain (covered by the sustain rule
    above).
- **Stab filter slope (stab 35, `filterSlope`):**
  - **Why:** p1's held tone falls about 12 dB an octave from its fundamental: a saw (6 dB an
    octave) through a 6 dB an octave low-pass. The stab's 12 dB filter only approximates it,
    with a channel EQ cut near the 2nd harmonic.
  - **Form:** an enum, 0 the current 12 dB/oct low-pass and 1 a 6 dB/oct one-pole low-pass at the
    same modulated cutoff (envelope and velocity). Resonance is ignored in mode 1. Default 0,
    legacy 0, `since: 11`, automation none. With 0, the original arithmetic is kept.
- **Versions:** blob version 11 (accepting 1 to 11). Every new parameter has `since: 11`. A
  version 10 song must render bit for bit as before. The ABI, the status layout and the record
  sizes stay unchanged.
- **Web (Claude):**
  - **Contract:** `npm run gen`, acceptance of version 11, and the version gate for chord types
    13 and 14 in the song and preset sanitisers.
  - **Editor:** the new chord types in the chord picker, and `noteChase` in the song settings.
  - **Halflight:** B major as `maj`; the sub's 2nd from `harmonic2` (the octave channel goes);
    the swell back on the atmos bed with `bedGain`; the tones on `filterSlope` 1 without the EQ
    cut; and `noteChase` on.
- **Acceptance:**
  - **Bed:** Halflight's swell lifts p1's 600-1500 Hz band (mix) by about 2 dB over bars 52 to
    55, as p1's does, from the atmos voice.
  - **Sub:** at `harmonic2` 0.68, the isolated sub's 2nd harmonic reads 13 ±1 dB down.
  - **Tone:** on `filterSlope` 1, the A#4 tone's harmonics 2 to 12 read within 3 dB of p1's
    (§23: -13, -17, -20, -25, -26, -30, -31, -32, -32, -33, -36).
  - **Chase:** a chased start of Halflight at bar 100 sounds the A#4, C#5 and A#5 tones and the
    pad within the first bar, and an unchased start does not.
  - **Chords:** `maj` and `add9` voice as specified with every inversion, spread and drop, and a
    version 10 blob still plays 13 and 14 as the root alone.
- **Engine tests and cost (Codex):** goldens for versions up to 10 and the demos before any
  change; equivalence of a neutral version 11 song; each new term against its formula; the note
  chase against uninterrupted playback for held notes (note-off, gate, `N`, chords, inheritance,
  probability, preroll); and the existing CPU gates.

### 24.2 Slice 1 frozen (17 November 2026)

Frozen from Codex's review of §24.1, which it corrects in five places: chord types 13 to 15 are
rejected today (not played as a root), only `noiseModel` latches, the bed calibration was 16 dB
out, the swell is at bars 57 to 61, and the note chase needs its own event replay. This section
takes precedence over §24.1. `spec/contract.json` holds the allocations.

- **Allocations:** blob and song version 11, accepting 1 to 11. ABI 5, status 6, record sizes,
  offsets and parameter-ID strides are unchanged.
  - Atmos (type 6) parameter 21 `bedGain`, sub (type 4) parameter 18 `harmonic2`, stab (type 5)
    parameter 35 `filterSlope`, global 56 `noteChase`. Globals 57 to 63 stay reserved. An
    instrument record holds parameters 0 to 62 only.
  - All four have `since: 11`, `smoothMs: 0` and legacy 0. Defaults are 0, except `noteChase`,
    whose default is 1. `bedGain` is in dB. Instrument parameters stay unavailable to automation,
    and `noteChase` has `automation: "none"`.
- **Chord types:** type 13 `maj` (label `M`, 0 4 7) and type 14 `add9` (label `Ma`, 0 4 7 14) in
  bits 0 to 3. Inversion, spread and drop keep their bits.
  - Blobs of versions 1 to 10 keep rejecting types 13 to 15 with `badCell`. Version 11 accepts
    0 to 14 and rejects 15. The preview API accepts 13 and 14 and still ignores invalid requests.
  - The web migrates by source version: unsupported types in old songs, ghosts and preset
    audition data become chord byte 0, as before. They never gain a meaning by loading as
    version 11.
  - Voicing, member identity, tie-breaks, pan, member levels and allocation apply to both new
    types, membrane chords included. Monophonic instruments still ignore voicing.
- **Bed gain:** 0 to 36 dB. In model 1, `g = 10^(bedGain/20)` multiplies the bed's existing mid
  and side contributions, before hiss and crackle are added and before the common envelope and
  gain. `BED_TRIM` stays 0.365. Hiss and crackle are not scaled, and nothing is normalised or
  saturated.
  - It follows the ordinary instrument refresh, including same-model reuse, without resetting
    noise, filters, motion or the envelope. Its conversion is cached when the value changes.
    `noiseModel` keeps its creation-time latch. Model 0 ignores it, and 0 dB takes the original
    arithmetic exactly.
  - **Calibration fixture:** 48 kHz, seed 1, a fresh MIDI 60 preview on channel 0 from slot 1 at
    volume 64. Gain 1, attack 0.001 s, decay 0.3 s, sustain 1, release 0.1 s. Model 1, rain 1,
    hiss and crackle 0, colour 0, HP 300 Hz, LP 3000 Hz, width 1, motion depth 0, other settings
    at their defaults. Fader, master and trim 1, centred, channel LP 18 kHz with resonance 0, and
    HP, EQ, drive, oversampling, LFO, duck, sends, returns, glue and limiter off. Measure 10 s
    after the first 2 s, as `sqrt(mean((L² + R²)/2))`.
  - The 0 dB baseline is about -26.10 dBFS RMS. `bedGain` 8 gives about -18.10 within 0.5 dB, and
    gain differences follow the requested dB within 0.01 dB.
  - 36 dB is amplification, not guaranteed headroom: in this fixture about 14.1 dB reaches
    -12 dBFS RMS and already lets peaks pass full scale. Tests check finite output at the
    extremes and report RMS and peak separately. The existing bed is not recalibrated.
- **Sub 2nd harmonic:** 0 to 1, following the ordinary refresh like `harmonics` (no latch).
  - After the existing fundamental-plus-3rd signal, when `harmonic2 != 0`, add
    `0.33 · harmonic2 · clamp(1 - 4f/sr, 0, 1) · sine(fract(2·phase))`. `f` is the sub's
    instantaneous frequency (glide or `N`, tune, pitch envelope, bounce and channel pitch
    modulation), before increment limiting. `phase` is the phase after this sample's advance.
  - The term goes before the existing low-pass. Later trims and envelope arithmetic are unchanged.
    0 bypasses the added calculation exactly, with no random draws.
  - -9.6 dB is the low-frequency, pre-filter limit. Test: `harmonic2` 0.68 at MIDI 27, tune 0, LP
    400 Hz, sustain 1, pitch modulation and stages neutral, linear dry routing. The steady 2nd
    harmonic reads -13 ±1 dB against the fundamental.
- **Stab filter slope:** 0 is the existing SVF, 1 a one-pole low-pass. It latches on fresh voice
  creation. `N` reuse and release or steal tails keep their mode. Fresh ratchet voices latch the
  current setting.
  - Mode 0 keeps the existing configuration, state updates and arithmetic exactly.
  - Mode 1 advances the filter envelope in its existing order, then
    `fc = clamp(filterCutoff · 2^((filterEnv · envelope + velocityFilter)/12), 5, 0.45·sr)`,
    `a = 1 - exp(-2π·fc/sr)` and `z = zap(z + a·(x - z))`, where `x` is the existing oscillator,
    sub-oscillator and noise sum. `z` starts at 0 and `0.45·z` replaces the filtered output.
    Resonance has no effect.
  - The cutoff follows the envelope sample by sample, with coefficients cached only while their
    inputs are unchanged. The channel filter stays a separate stage. No gain compensation.
- **Held-note chase, what it promises:** it restores logical held notes with fresh voices. It
  does not rebuild uninterrupted audio, envelope ages, oscillator or filter state, sample
  positions or past voice stealing.
  - **Eligible:** kick, hat, sub, stab and atmos hits whose instrument's sustain is above 0. Rim,
    membrane, sampler (even looping) and empty slots never restore. A zero-sustain hit is never
    restored, even if still audible at the window start. Released notes and release tails are not
    restored. No decay simulation or elapsed-time expiry.
  - The effective `noteChase` is read at the play request and at each automatic preparation
    restart. A live change affects only the next request or restart. Other live overrides keep
    §20.13's rules.
  - With `noteChase` 0 the existing chase path runs unchanged. Unchased playback, previews and
    exports never restore notes.
- **Event replay:** §20.13's control replay is kept exactly (lane sampling, cancellation, command
  order, tick slides, inheritance and pass reservations). A separate, bounded note-metadata
  replay runs beside it, with no audio rendering and no audio RNG.
  - Instrument inheritance resolves in row reservation order, including instrument-only cells and
    cells whose note fails. Each scheduled hit stores its resolved instrument, and later lookahead
    inheritance does not change it.
  - Note-ons and note-offs use the scheduler's probability hash, condition and reserved pass. A
    failed decision changes no record, but commands and inheritance still apply.
  - Events run in scheduled-frame order, with the existing cumulative `f64` timing, `ceil`,
    swing, microtiming, `D`, `X`, gate-before-hit ordering and stable serial tie-breaks.
    Duplicate per-hit commands use the second column. Empty-note cells make no note events.
  - At window start `S`, records describe events strictly before its first sample. Pending events
    from prefix rows are kept, with their remaining timing and group, and run from `S` on. This is
    an explicit exception to §20.13's discarded-prefix-event rule while note chase is on.
  - Row `S` and its successor are reserved and scheduled once, through the launch path. Their
    negative microtiming keeps the clamp to `S`, and replay does not also play those attacks. The
    bounded queue's admission and overflow policy is unchanged.
- **Records and commands:** one logical held group per channel, up to six chord members, each with
  its member identity, resolved instrument, target pitch, effective tracker volume, envelope
  scale, throw and hit-group identity.
  - A note-off clears the group at its scheduled time. A valid hit replaces it. An ineligible or
    zero-sustain hit leaves no restorable group. A hit on an empty slot does nothing, as in
    playback. A sampler hit clears an earlier group even if the sample cannot start.
  - `G00` is ignored. A nonzero `G` releases its group at its deadline. A gate due after `S` keeps
    its remaining time and addresses the restored group. Gates of superseded groups do nothing.
  - `D` moves the historical event. Each `X` event applies the hit or `N` transition at its own
    time, with its own group and gate. Restoration does not reapply `D` or restart an `X` train;
    outstanding events continue at their original times.
  - `N` reuse needs a matching held group on the channel, with the same slot and an eligible kind.
    Sorted members map to sorted destination pitches with the existing tie-breaks. Extra old
    members release, and extra destination members are fresh. Without a matching group, the
    ordinary hit rules apply. Unsupported kinds treat `N` as playback does.
  - Reused members keep their envelope scale when `E` is present and their tracker volume when
    the volume is empty. An explicit volume replaces it. They take the new throw and group, so only
    the new gate addresses them. Fresh members use the new `E`, volume and throw, and an empty
    volume is full volume. Member gains follow M11.
  - On restoration, pitch and gain ramps start at their recorded targets. Past `N` and glide
    progress is not rebuilt. Pitch envelopes, bounce, filter and common envelopes restart.
- **Launch, preroll and polyphony:** `S` is the destination without preroll and the preroll's
  window start otherwise. At `S`: clear DSP and reset random state once; apply the first row's
  boundary operations, lanes, commands and tick-zero slides; restore held groups before the note
  and gate events due on that sample; then settle smoothers and render. A boundary note-off
  therefore releases restored voices, and a boundary `N` can reuse them.
  - Each group is restored once, with fresh envelopes and seeds from the launch audio clock, and
    not again at the public launch. From `S` on, ordinary DSP, scheduling, modulation and stealing
    apply. `S = 0` has no records.
  - A held note may be restored although uninterrupted playback stole its voice. Groups restore in
    ascending last-event time, then channel order, and members in sorted order. The 32-voice
    allocator, overflow reporting and steal tails are unchanged. No voices are reserved and chords
    are not normalised. Zero-level members still take voices.
  - Edit loads and sample changes keep the existing restart rules. Stop, panic, replace, a newer
    request and unchased play discard all metadata, pending events and hidden audio of the
    cancelled preparation. Preroll telemetry and the audible position stay as §20.16.
- **Compatibility:** every valid version 1 to 10 blob keeps bit-identical PCM on the same backend
  when no new feature is enabled, including scheduling, allocation order, both random streams,
  private seeds, refresh timing and bypasses. Older blobs decode each new parameter as its legacy
  value whatever its slot holds. Prior migrations and type version checks are kept.
  - Pre-M12 fixtures for versions 1 to 10 and all four demos are frozen before any change and
    compared with neutral version-11 equivalents with `noteChase` 0. They cover ordinary,
    chased and prerolled playback, live edits, ratchets, `N`, membranes, chord levels, release and
    steal tails, both random streams and irregular block partitions, and the rejection of invalid
    legacy chord types.
- **Chase tests:** control state against uninterrupted playback with the existing exact oracle.
  Held-note metadata against an independent scheduled-event reference that implements these
  rules. For audio, a reference engine started at `S` with the verified control state, the same
  fresh voices, pending events, clock origin and resets, rendered one sample at a time; chased and
  prerolled output must match it sample for sample from launch.
  - Cases: delayed note-offs, gates before, at and after `S`, `G00`, ratchets across `S`,
    negative microtiming, `N` with empty and explicit volumes, mixed reused and fresh members, `E`
    and `T`, inheritance through failed notes, repeated-pattern conditions, empty instruments,
    missing and looping samples, zero sustain, more than 32 requested voices, cancellation and
    edit restarts. Fresh retriggers need not match uninterrupted phases or envelope ages.
- **Cost gates:** the warmed WASM mean stays below 950 µs per 128 frames at 48 kHz (900 µs
  until 18 November 2026, see §24.3), the compiled control-preparation callback peak below
  900 µs, and non-preroll 8191-row preparation below 100 ms with 128-frame callbacks. Preroll callback peaks stay below 2 ms at 48 kHz and 1 ms at
  96 kHz, including restoration.
  - Benchmarks run with note chase on and off: dense 16-channel prefixes with maximum ratchets,
    long pending gates, repeated patterns, conditions, all lanes, chord changes and queue
    overflow; restoration requesting 96 chord members; and launches and prerolls with 32 active
    voices plus 32 steal tails, with occupancy asserted.
  - Preparation advances by events and boundaries, never by audio samples, with fixed storage
    allocated at initialisation. No unconditional new trigonometry or powers on neutral paths.
  - Report callback peaks, total latency, warmed means and host load separately. A gate is never
    met by slowing preparation or cutting the rows-per-callback budget. If the replay cannot meet
    both bounds, optimise or come back for a scope cut; do not raise the gates.
- **Demo acceptance (Claude, separate from engine acceptance):**
  - **Swell:** bars 57 to 61 by §23's downbeat, with the window, alignment and 600-1500 Hz band
    method recorded, and p1's rise re-measured before it becomes a bound.
  - **Tone:** the held tone retuned for the one-pole response, with harmonics 2 to 12 reported
    against the isolated fundamental by the same analysis on p1 and the demo.
  - **Chase:** Halflight from bar 100 on separate fresh engines. The chased start restores the
    tones and pad within the first bar; the unchased start has no earlier voices or tails.
- **Web (Claude):** `npm run gen`; version 11 acceptance and the chord-type version gate in the
  song, ghost and preset sanitisers; the new types in the chord picker; `noteChase` in the Song
  panel; enum labels for `filterSlope`; the sub's `harmonics` labelled "3rd harmonic" (its key
  unchanged); and Halflight on the new features.
- **Out of scope:** arbitrary chord tables, per-cell member levels, sampler-position chase and
  rebuilding past voice stealing. The swell's vocal formants remain sound design.

### 24.3 Status: slice 1 done (17 November 2026)

- **Engine (Codex):** all five features as §24.2, including the separate note-metadata replay
  (`engine/src/note_chase.rs`) and restoration through the existing allocator. Details, every
  benchmark figure and its interpretations are in `engine/M12_REPORT.md` and
  `engine/M12_BENCHMARKS.txt`.
  - **Tests:** 322 Rust tests, Clippy with warnings denied, `cargo fmt` and the release wasm
    build pass. Ten native and 14 wasm compatibility hashes (81 million frames) match HEAD,
    including all four demos as they were at `8778928`. Fixtures are 3.5 MB.
  - **Bed gain:** -26.10 dBFS RMS at 0 dB and -18.10 at 8 dB, as specified. At 36 dB the bed
    reaches +9.9 dBFS RMS: it amplifies, as §24.2 allows, and tests check the output stays finite.
  - **Sub:** `harmonic2` 0.68 at MIDI 27 reads -13.13 dB.
  - **Chase cost:** preparation peaks of 569 µs (gate 900) and a launch bound of 88.6 ms (gate
    100) with note chase on.
- **CPU gates:** met on 18 November 2026, after the audio mean gate was raised to 950 µs.
  - **Quiet machine** (load 0.5 to 2.6, pinned to one core, three runs): every preparation and
    preroll gate passes. Preroll peaks are 1108 to 1487 µs at 48 kHz (gate 2000) and 692 to
    990 µs at 96 kHz (gate 1000). The engine before M12 fails both preroll gates (2587 to
    2938 µs, and up to 1078 µs).
  - **Membrane workload:** 919 to 926 µs on M12 and 921 to 931 µs on the engine before M12. Both
    miss the old 900 µs gate on this machine, so the miss is not an M12 regression (M11 recorded
    873 µs at load 1). The user chose to raise the warmed audio mean gate to 950 µs, in
    `tests/m12-wasm.mjs` and in M11's membrane gate in `tests/m11-wasm.mjs`. The other audio
    means are 798 to 900 µs.
  - Earlier runs shared the machine with Unreal Editor and failed more checks, by the same margin
    on both versions.
  - **Sample restart in preroll (24 November 2026):** M11's preroll test failed at 48 kHz with
    16 rows, where the callback that uploads a sample and restarts preparation peaked at 2324 to
    2374 µs (gate 2000) at load under 1. The engine before M12 failed the same way. V8 compiles a
    wasm function lazily on its first call, even with `--no-liftoff`, and this was the first
    call to the sample-upload functions. Engine construction now calls them once and restores
    the pool and status, so the first real upload has nothing to compile. The callback fell to
    188 µs at load 8. Output is unchanged: 323 Rust tests and every compatibility hash pass. The
    other preroll gates still need a rerun on a quiet machine, as both builds failed ordinary
    render callbacks at loads of 8 to 17.
- **Engine review (Claude):** no defects that change sound. `bedGain` applies in `prepare`, so a
  voice's first sample has it. The chase's chord-member pan matches playback's formula, and its
  eligible kinds match §24.2. One nit: `harmonic2`'s Nyquist fade uses `base_freq · ratio` rather
  than the `frequency` already in scope that the 3rd harmonic uses, a small difference from
  §24.2's wording that only matters near a quarter of the sample rate. Codex has since changed it
  to `frequency`; harmonic2 still reads -13.13 dB and the compatibility checks pass.
- **Web (Claude):** the contract (version 11, with `since` on chord types in both generated
  files); chord types 13 and 14 dropped from cells and ghosts of older songs at load; the note
  chase switch in the Song panel; "12 dB/oct" and "6 dB/oct" for the stab's slope; and the sub's
  `harmonics` and `harmonic2` shown as "3rd harmonic" and "2nd harmonic". New tests: version 11
  migration, `maj` and `add9` voicing, and a note-chase integration test (Halflight from bar 101:
  the A#4 tone sounds chased, and is silent unchased or with note chase off). 132 TypeScript
  tests, the production build and the browser smoke test pass.
- **Halflight on M12:**
  - **B major** is `maj` in its first inversion, with one fewer silenced member.
  - **Sub:** `harmonic2` 1, `harmonics` 0.4 and a little channel drive (0.05) give the 2nd to 5th
    harmonics at -16, -15, -25 and -24 dB (p1: -13, -16, -25, -22). Heavier drive squashes the
    2nd harmonic: at the old 0.5 it read -32 dB, so the octave channel is gone and the drive is
    light. The bass stem's 250-600 Hz is now about 10 dB under p1's.
  - **Tones:** `filterSlope` 1 at 300 Hz, with the channel EQ lifting 5 kHz by 12 dB. Method:
    the A#4 channel rendered alone (bars 73 to 88, measured from 12 to 34 s), and p1's other stem
    over bars 90 to 120, each harmonic's peak within ±30 cents against the fundamental's, from
    averaged 32768-point spectra. The tone is 2 to 5 dB under p1's in the peak.

    | Harmonic | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
    | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
    | p1 (dB) | -13 | -17 | -20 | -25 | -26 | -30 | -31 | -32 | -32 | -33 | -36 |
    | Halflight (dB) | -12 | -18 | -24 | -28 | -29 | -30 | -33 | -32 | -34 | -36 | -37 |

  - **Swell:** the atmos bed (600 Hz to 1.5 kHz, `bedGain` 7) replaces the hat voice. Method:
    `arr.py` per bar on both mixes (p1 from its first full bar at 6.43 s, the demo rendered at
    p1's loudness, trim 1.71), each band's per-bar dB averaged over bars 57 to 61 against bars 52
    to 55. The mix rises 0.3, 2.8 and 1.5 dB at 250-600 Hz, 600-1500 Hz and 1.5-4 kHz (p1: 0.2,
    1.7 and -2.7), and its side/mid widens 1.8 dB (p1: 4.2). The demo's swell is a little bright
    and narrow; p1's is vocal, which a filtered bed does not copy.
  - **Note chase** is on (the default for new songs). The freed channel carries the intro air.
  - **Balance:** drums, sub and pads stay within about 2 dB of p1 per section, as in §23.
  - **Chase acceptance:** a test starts Halflight at bar 100 (entry 24, row 48) on fresh engines,
    one channel at a time. The pad and the A#4, A#5 and C#5 tones sound in the second half of the
    first bar when chased, and not at all unchased or with note chase off.
- **Web review (Codex):** one defect in the new code: the chord gate truncated a fractional byte
  before the sanitiser rounded it, so a version 10 value of 12.7 could become type 13 (now
  rounded first, with a test). It also found two older faults, both fixed: chord auditions and the
  chord browser treated only the stab as polyphonic (membranes play chords too; both now use the
  contract's `polyphonic`), and the chord walk accepted type 15 (it now keeps only contract types).
  Two comments were corrected, and the chase test now covers the pad and all three tones from
  bar 100, as §24.2 asks.
