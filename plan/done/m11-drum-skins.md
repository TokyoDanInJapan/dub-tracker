# M11: drum skins, chord balance and pitch bounce

§22. This is a record of implemented work. Section numbers are those of the original single
`PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists here are as
measured on the date given. The current open items are in `../pending/open-items.md`.

## 22. M11: drum skins, chord balance and pitch bounce (draft, 16 November 2026)

The Low Drift passes (§21.4 to §21.6) found sounds that ld1 has and the engine cannot make. This
milestone adds the five that matter most, in one slice. Claude drafts, Codex reviews, then the
spec is frozen. Codex builds the engine and Claude the web side, as in M10.

### 22.1 Slice 1 draft

- **Membrane instrument (new type 8, `membrane`, polyphonic):**
  - **Why:** ld1's toms have inharmonic drum-skin modes. Tom 2 has f0 142.6 Hz and partials at
    1.65, 2.31, 2.65 and 3.0 times f0. Tom 1 has partials at 1.59, 2.30 and 2.65. The demo's saw
    toms give 2x and 3x, which read as D4 and A4 where ld1 reads A#3 and E4. The same voice can
    make ld1's blip (ratio 2.955) and ping (2.93), which today need layered subs.
  - **Sound:** six sine modes. Mode 1 is at the note's frequency with level 1. Modes 2 to 6 have
    their own ratio and level. Each mode `k` decays as `exp(−t/τk)`, with `τk = ring / ratiok^damping`.
    Every mode starts at phase 0. A strike adds a short noise burst through a one-pole low-pass.
    The common envelope (gain, ADSR and tune) applies on top, as for the other types.
  - **Parameters:**

    | Index | Key | Range | Default | Curve | Notes |
    | --- | --- | --- | --- | --- | --- |
    | 8–12 | `ratio2` … `ratio6` | 1 to 8 | 1.593, 2.136, 2.296, 2.653, 2.918 | exp | Circular-membrane modes |
    | 13–17 | `level2` … `level6` | 0 to 1 | 0.6, 0.45, 0.4, 0.3, 0.2 | lin | Linear gains |
    | 18 | `ring` | 0.01 to 4 s | 0.4 | exp | Mode 1's time constant |
    | 19 | `damping` | 0 to 2 | 1 | lin | 0: every mode rings as long as mode 1 |
    | 20 | `strike` | 0 to 1 | 0.2 | lin | Noise burst level |
    | 21 | `strikeTone` | 200 to 12000 Hz | 3000 | exp | The burst's low-pass |
    | 22–25 | `pitchStart` … `pitchTime` | as the sub | as the sub | as the sub | The M10 pitch envelope |
    | 26–28 | `pitchSettle`, `settleDelay`, `settleTime` | see below | | | The bounce stage |

  - **Proposed details for Codex to settle:** the strike's decay (a fixed time constant of about
    3 ms is proposed), its noise stream (reuse the voice's existing noise draw if one exists),
    a peak calibration (about −10 dBFS for MIDI 48, volume 64, defaults, as the rim body), and
    oscillator limiting for modes that pass 0.45 · sr (silence that mode).
- **Chord note levels (stab 26–30, `chordLevel2` … `chordLevel6`):**
  - **Why:** ld1's bed and stab hold C# 6 to 15 dB below D#, F# and A#. Every chord note plays
    at the same level today.
  - **Form:** −48 to 0 dB, default 0, lin. Member `k` is the `k`th interval in the chord type's
    list, before inversion, spread and drop. The root (member 1) has no level. A single note is
    member 1. The gain multiplies that voice's level and latches at trigger.
  - **`N` slides:** a mapped voice takes its new note's member level, through the existing 20 ms
    one-pole that explicit volumes use.
- **LFO phase (channel 21, `lfoPhase`):**
  - **Why:** ld1's pad dips 15 to 22 dB on beats 2 and 4, after the snare. A synced half-note
    volume LFO can make the dip, but only on the grid lines.
  - **Form:** 0 to 1 cycle, default 0, lin, smoothMs 0, step automation only. While synced,
    the phase is `fract(beats/division + lfoPhase)` and the cycle is
    `floor(beats/division + lfoPhase)`, so smooth random stays continuous. A free-running LFO
    ignores it.
- **Pitch bounce (`pitchSettle`, `settleDelay`, `settleTime` on kick 13–15, sub 15–17, stab
  31–33 and membrane 26–28):**
  - **Why:** ld1's kick falls to about 48 Hz at 70 to 80 ms, then rises to 59 Hz by 100 to
    110 ms. Its bass slide overshoots to −5.9 semitones at 150 to 200 ms, then settles at −4.3.
    Both sweeps today are single exponentials.
  - **Form:** at time `t` from trigger, the offset gains
    `settle · (1 − exp(−max(0, t − settleDelay)/settleTime))` semitones, added to the existing
    sweep (the kick's `pitchEnv` sweep, or the M10 pitch envelope).
  - **Ranges:** `pitchSettle` −12 to 12 semitones, default 0, bipolar. `settleDelay` 0 to 2 s,
    default 0, lin. `settleTime` 0.001 to 2 s, default 0.05, exp.
  - **Rules as the M10 envelope:** the three latch at trigger, `E` does not scale them, and
    legato and `N` do not restart them. With `pitchSettle` 0, the original arithmetic is kept
    exactly.
- **Song lanes (`maxSongLanes` 8 to 16):**
  - **Why:** Low Drift needed more than 8 song lanes (the ramps, per-bar levels and section
    settings), and the third pass had to move section settings into pattern lanes. The song-lane
    suffix already has a count, so only the limit changes.
  - Codex should say if 16 lanes breaks the song-lane CPU gate.
- **Versions:** blob version 10 (accepting 1 to 10). Every new parameter has `since: 10`, legacy
  equal to its default and `smoothMs: 0`. A version 9 song must render bit for bit as before.
  The ABI, the status layout and the record sizes stay unchanged.
- **Web (Claude):**
  - **Contract:** `npm run gen`, acceptance of version 10, and type 8 in the instrument picker
    (the editor is generated from the contract).
  - **Mixer:** an LFO phase control beside sync, shown only while synced.
  - **Presets:** two membrane presets (low tom and blip), and the song-lane limit in the editor.
  - **Low Drift:** the toms on membrane, C# at about −10 dB in the bed and stab, the bass and kick
    bounces, the pad's dips on beats 2 and 4, and the section settings back in song lanes.
- **Acceptance** (measured on isolated stems, against ld1's):
  - **Toms:** tom 2's partials within 25 cents of 1.65, 2.31 and 2.65 times f0 (`hitpeaks.py`).
  - **Bed:** C# 6 to 15 dB below D# in bars 33 to 64 (`repet.py`).
  - **Kick:** about 48 Hz at 70 to 80 ms and 59 Hz at 100 to 110 ms (`contour.py`).
  - **Bass:** about −5.9 semitones at 150 to 200 ms, then −4.3 (`contour.py`).
  - **Pad:** dips of 15 to 22 dB on beats 2 and 4 (`envfold.py`).
- **Engine tests and cost (Codex):** goldens for versions up to 9 and the demos before any change;
  equivalence of a neutral version 10 song; the membrane's partials and decays; member levels
  with inversions and `N`; the phase with swing, wraps, chase and preroll; and a benchmark with
  32 membrane voices. Keep the existing CPU gates.

### 22.2 Slice 1 frozen (16 November 2026)

Frozen from Codex's review of §22.1. This section takes precedence over §22.1. `spec/contract.json`
holds the parameters (blob version 10).

- **Scope changes:**
  - **Deferred:** the 16 song lanes. They need wider lane masks (`u16` to `u32`), a larger upload
    buffer and a new CPU gate, and the demo has a pattern-lane workaround. `maxSongLanes` stays 8.
  - **Added:** `chordLevel1` (stab 34), a level for member 1, the root (and a single note).
  - **Membrane defaults:** decay 1.5 s and release 0.3 s, so the modes' ring is audible through
    the common envelope (its decay is about `exp(−5t/decay)` and compounds `ring`).
- **Allocation:**

  | Record | Indices | Parameters |
  | --- | --- | --- |
  | kick | 13–15 | `pitchSettle`, `settleDelay`, `settleTime` |
  | sub | 15–17 | the same |
  | stab | 26–30, 31–33, 34 | `chordLevel2` … `chordLevel6`, the bounce, `chordLevel1` |
  | membrane (type 8) | 8–28 | as §22.1 |
  | channel | 21 | `lfoPhase` (`automation: "step"`) |

  - Instrument records stay 256 bytes (63 parameters), and channel records 32 parameters, with
    22 to 31 reserved. Strides, the ABI and the status layout are unchanged.
  - Every new parameter has `since: 10`, legacy equal to its default and `smoothMs: 0`.
    Instrument parameters stay unavailable to lanes.
- **Versions:**
  - Accept blob versions 1 to 10. Reject instrument type 8 below version 10 with `badEnum`, as
    `since` checks do not gate types. Phase lanes before version 10 fail the existing `since`
    check. The version 8 `lfoTarget` migration is unchanged.
  - Every valid version 1 to 9 song keeps bit-exact PCM on the same backend, including songs
    that use the M10 features. Random-stream states, allocation order and event timing are kept.
- **Membrane, exact form:**
  - **Start:** for a fresh voice, sample age `n = 0`, `t = n/sr`, and every mode phase is zero.
    `r1 = 1` and `a1 = 1`. The others are the parameters.
  - **Modes:** before the common envelope, the signal is
    `Σ ak · exp(−t · rk^damping / ring) · sin(2πφk[n])`. The sine is evaluated at the current
    phase, then the phase advances by the instantaneous mode frequency over `sr`, modulo one.
  - **Latching:** parameters 8 to 28 latch at voice start. Gain, ADSR and tune keep the existing
    common refresh behaviour.
  - **Frequency:** the unbounded base frequency after tune and any `N` slide, times the mode
    ratio, the pitch-envelope ratio, the bounce ratio and the channel pitch-LFO ratio. The
    legacy 0.4 · sr base clamp does not apply. A mode at or above 0.45 · sr contributes zero, and
    its phase and decay continue while suppressed.
  - **Decay:** the time constants use the latched ratios, independent of note, tune and pitch
    modulation. `E` scales only the common decay and release.
  - **Strike:** `a = 1 − exp(−2π · min(strikeTone, 0.45 · sr)/sr)`,
    `z[n] = z[n−1] + a · (u[n] − z[n−1])` from `z = 0`, and
    `strikeSignal[n] = strike · exp(−n/(0.003 · sr)) · z[n]`, added before the common envelope.
    `u[n]` is the existing shared noise draw for the voice sample: exactly one draw per
    rendered voice sample, as today, even with strike 0 or a steal tail. Channels 0 to 7 use the
    legacy stream and 8 to 15 the upper stream. No trigger-time draws.
  - **Calibration:** one fixed output trim for every patch and rate, with no dynamic
    normalisation. Fixture: one fresh MIDI 48 note, no chord, volume 64, `E` 1, seed 1, 48 kHz,
    all parameters at their defaults. Channel 0, channel, master and output trim 1, centred, low-pass
    18 kHz with resonance 0. HP, EQ, drive, oversampling, LFO, ducking, sends, returns, glue and
    limiter are off. The peak over 4 s, without note-off, is −10 ± 1 dBFS. Codex reports the
    measured peak.
  - **Polyphony:** one voice per chord member, six modes each, through the existing 32-voice
    allocator, release behaviour and 2 ms steal tails. Fresh hits release earlier channel voices
    as stab hits do. Chord voices are centred before the channel pan, at unity member gain.
  - **`N`:** as the frozen M10 rules (eligibility and sorted-pitch mapping). Reused voices keep
    their modal phases, ages, strike filter, both pitch stages, common envelope and latched
    parameters. Extra notes start fresh, and excess old voices release. Each `X` event applies
    `N`. Ordinary membrane notes always retrigger. Probability, conditions, microtiming, `D`,
    `G`, throws, preview domains and duplicate-command precedence keep their M10 behaviour.
- **Chord member levels:**
  - Carry `(pitch, original member index)` through inversion, spread, drop and every sort.
    Equal pitches tie-break on the member index. With every level at 0 dB, pitch order,
    allocation order, pans and arithmetic are exactly as before.
  - Member `k` has gain `10^(chordLevelk/20)`, latched at a fresh trigger and applied at once. It
    multiplies the whole voice output, throws included. It does not change tracker velocity,
    velocity-to-filter, the envelope scale or allocation. There is no loudness normalisation.
  - **On `N` reuse:** the destination member's level comes from the current instrument, and the
    member gain moves `g ← g + α(target − g)` with `α = 1 − exp(−1/(0.020 · sr))`, updated before
    output on every sample, separately from tracker volume. An empty volume keeps the tracker
    volume and its ramp but still sets the member-gain target. Fresh extra voices start at their
    gain. Release and steal tails keep their gain state.
- **Bounce:**
  - Its own age from the first rendered sample after trigger:
    `B(n) = pitchSettle · (1 − exp(−max(0, n/sr − settleDelay)/settleTime))` semitones. The final
    offset is `pitchEnd + pitchSettle` for the M10 envelope, and `pitchSettle` above the kick's
    note once its sweep has decayed.
  - It adds in semitones to the existing sweep. Pitch LFO and stab drift apply as before, then
    oscillator limiting. The kick keeps its existing sweep recurrence and update order.
  - The three latch together at a fresh trigger. Sub legato keeps them and their age. A sub
    ratchet without `N` relatches and restarts both pitch stages, as in M10. Successful `N` reuse
    restarts neither. `E` does not scale the bounce, and tails continue it. With `pitchSettle` 0,
    the existing arithmetic and bypass decisions run exactly.
- **LFO phase:**
  - While synced, in f64: `position = beats/division + lfoPhase`, `cycle = floor(position)` and
    `phase = position − cycle`. `lfoPhase` is not reduced modulo one first, so 1 selects the next
    smooth-random cycle. Smooth random uses the existing hash and smoothstep on the shifted cycle.
  - The effective parameter target applies on the sample it changes. Phase edits and wraps may
    jump, without extra smoothing. M10's positioning, swing, wraps, stopped position and preroll
    clock are kept. A free-running LFO ignores the phase, and its shadow state and draws continue.
  - Chase rebuilds the phase control and the raw synced waveform and hash targets, not voice ages
    or smoothing. Phase 0 keeps the M10 arithmetic exactly.
- **Engine tests (Codex):**
  - **Fixtures first:** immutable pre-M11 fixtures and renders for versions 1 to 9 and the three
    demos. Each legacy fixture against its migrated neutral version 10 equivalent, covering `N`
    with empty and explicit volumes, legato, ratchets, tails, live edits, both random streams,
    swing, wraps, chase, preroll and block partitions. Demo revisions do not replace fixtures.
  - **Formulas:** pitch contours within 5 cents of the formulas, and modal decay within 0.1 dB of
    its isolated formula above −60 dB (with a unity common-envelope plateau).
- **Cost (Codex):**
  - First rerun the unchanged M10 song-lane benchmark on a quiet host (the debt in §21.3).
  - **Membrane stress:** 32 active voices plus 32 steal tails, six nonzero modes below the cutoff,
    strike on, both pitch stages moving, synced pitch and volume LFOs, with the existing lane and
    effects stress. Assert the actual voice occupancy.
  - **Gates:** a warmed wasm mean below 900 µs per 128 frames at 48 kHz, and the existing chase
    and preroll gates (callback peaks below 2 ms at 48 kHz and 1 ms at 96 kHz). Report the host
    load.
  - **Efficiency:** cache the latched modal decay and strike coefficients, with no per-sample
    exponentials or powers. Any approximation needs measured error bounds and leaves the legacy
    arithmetic untouched. If a gate fails, optimise or cut scope. Do not raise the gates.
- **Low Drift acceptance (Claude, isolated stems):**
  - **Toms:** tom 2's partials within 25 cents of 1.65, 2.31 and 2.65 times f0.
  - **Bed:** C# 6 to 15 dB below D# in bars 33 to 64.
  - **Kick:** median pitch 48 ± 2 Hz over 70 to 80 ms and 59 ± 2 Hz over 100 to 110 ms after the
    trigger.
  - **Bass:** median offset −5.9 ± 0.3 semitones over 150 to 200 ms, then −4.3 ± 0.3 over 300 to
    400 ms, against the unmodulated tuned note.
  - **Pad:** dips of 15 to 22 dB on beats 2 and 4.
  - Each measurement records its bars, hits, bands and baseline.
- **Web (Claude):** as §22.1, without the song-lane limit. The encoder reports a song with too
  many song lanes instead of dropping them without a word.

### 22.3 Status: slice 1 done (16 November 2026)

- **Engine (Codex):** §22.2 as frozen, with no contract change. Its report is
  `engine/M11_REPORT.md`, and every timing is in `engine/M11_BENCHMARKS.txt`.
  - **Features:** the membrane (type 8), chord member levels 1 to 6 with member identity through
    voicing, the pitch bounce on kick, sub, stab and membrane, and the synced LFO phase.
  - **Calibration:** the frozen fixture peaks at −10.0000 dBFS (fixed trim 0.17638).
  - **Approximations:** the membrane uses its own degree-11 sine (maximum error 2.1e-7) and a
    range-reduced exponential for the M11 pitch stages (maximum error 0.00035 cents). The legacy
    oscillators are unchanged.
  - **Compatibility:** 12 frozen wasm goldens (versions 1 to 9 and the three demos, 66.6 million
    frames) match bit for bit, and every legacy input matches its neutral version 10 equivalent.
  - **Tests:** 303 Rust tests, 26 integration tests, Clippy with warnings denied, and the release
    wasm build.
  - **CPU, final runs at load about 1:** song lanes 878.86 µs worst (the HEAD rerun, which closes
    the §21.3 debt, gave 862.41 µs), membrane stress with 32 voices and 32 tails 872.72 µs (gate
    900), and membrane preroll peaks of 1.18 ms at 48 kHz and 0.93 ms at 96 kHz (gates 2 and 1 ms).
    Earlier runs under load failed and are kept in the log. Caching the latched coefficients and
    one combined pitch conversion brought the membrane under its gate. No gate was raised.
- **Engine review (Claude):** no defects found. Checked: the parameter mapping, the modal and
  strike formulas against §22.2, the bounce as a second pitch stage from 0, chord member identity
  through the sorts, member levels on the stab only (a membrane's slots 26 to 34 are other
  parameters), membrane chord voices centred, and the shifted LFO cycle.
- **Web (Claude):**
  - **Contract:** blob and song version 10. Instrument type 8 is dropped from song files and
    presets older than version 10, as the engine rejects it there.
  - **Mixer:** an LFO phase control, shown while the LFO is synced.
  - **Presets:** membranes audition on MIDI 48. Low Drift's three membranes (tom, tom 3 and blip)
    become factory presets, and the preset test now requires membranes.
  - **Song lanes:** `encodeSong` and `tools/write-track.ts` report a song with more than 8 valid
    song lanes, where they used to drop the rest without a word. The app's editor and recorder
    already stop at 8.
  - **Tests:** 127 TypeScript tests, the production build and the smoke run, which now sets the
    LFO phase.
- **Low Drift on M11** (measured as in §21.7, ld1 / before M11 / now):

| | ld1 | before | now |
| --- | --- | --- | --- |
| Tom 2 at bar 2 step 2, bars 65-72 (`repet.py`) | A#3 -4, E4 -2, F#4 -13, G#4 -6 | D4 0, A4 -6, D#5 -14 | A#3 -8, E4 -4, F#4 -9, G#4 -9 |
| Tom 3's C#4 at bar 2 step 8, bars 65-72 | -2 | -6 | -7 |
| Other stem's C#4 and C#5 against D#4 and D#5 at the bed's step 8, bars 33-64 (`chordfold.py`) | 11 and 15 dB under | no C# | 7 and 18 dB under |
| Kick at 80 and 100 ms (`contour.py`, drums, bars 41-48) | 51.1, 56.5 Hz | 51.1, 56.5 Hz | 48.4, 56.5 Hz |
| Bass N1 at 160 / 200 / 240 ms, semitones from F#2 -44 cents | -5.2 / -5.2 / -4.7 | -5.4 / -5.6 / -5.6 | -5.2 / -5.4 / -5.1 |
| Pad dips at steps 5 and 13, bars 95-104 (`envfold.py`, 250-1000 Hz) | -21, -16 | -15, -14 | -25, -20 |
| Pad dips at steps 5 and 13, bars 109-116 (1-2.5 kHz) | -27, -21 | -20, -16 | -23, -15 |
| Blip, other 600-1500 Hz / 4-11 kHz, bars 5-16 | 32.7 / 20.4 | 29.8 / 19.7 | 30.2 / 21.2 |
| Other 250-600 Hz, bars 33-64 / 65-92 | 33.9 / 41.3 | 36.8 / 39.9 | 36.4 / 40.9 |

  - **What changed:**
    - **Toms:** toms 1 and 2 are membranes with partials at 1.64, 2.3, 2.65 and 2.98 times the
      note (2.14 weak), with no pitch envelope, because ld1's partials were measured at the
      onset. Tom 3 is a membrane at gain 2, mostly its fundamental, still a semitone up for
      100 ms. The toms' 360 Hz boost is 8 dB (was 12).
    - **Blip:** a membrane with one partial at 2.955 times, 16 dB down. Its gain is 2 and its
      channel 1.5.
    - **Chord levels:** member 4 (the minor 7th, C#) is -10 dB on the phrase hits and pads, and
      -4 dB on the stab (ld1's C#6 reads only 2 to 5 dB under D#6 in peak 1).
    - **Bounces:** the kick is tuned to 48 Hz with a faster sweep (pitchEnv 18.2, decay 16.8 ms)
      and bounces up 3.55 semitones from 78 ms. Bass N1 falls to -5.65 and settles 1.05 semitones
      back from 190 ms.
    - **Pads:** a half-note triangle on volume, depth 0.88 (-18.4 dB at its low point), phase
      0.4375, so the low point falls about 75 ms after beats 2 and 4. The pad channel's depth is a pattern lane, 0 before bar 93, when the channel carries
      the bed's fifth. The stab's high-pass lane now appears only where it moves, to make room.
  - **Balance (`cmp2.py`, bars 33-92):** every third octave from 40 Hz to 10 kHz is within 3 dB
    of ld1, and the power shares below 300 Hz within 2.5 points.
  - **Against §22.2's acceptance:** the tom and pad bounds pass. The bed bound passes on the
    other stem, but the C# there comes from the toms and phrase hits: the bed holds no C#, and
    ld1's held bed reads none either (G#3 D#4 F#4 G#4 A#4 D#5). The kick and bass bounds came
    from the workflow's analysts. Measured on ld1 the same way as the demo, ld1's kick reads
    56.5 Hz at 100 ms (not 59), and its bass reads -5.4 and then -4.6 semitones (not -5.9 and
    -4.3). The demo follows those like-for-like readings within 2.6 Hz and 0.4 semitones.
- **Web review (Codex):** no integration defects. It found the bed's C# claim above, a pad comment
  that said a 16th where the dip is a 32nd after the beat, and a mixer hint with the phase
  direction backwards (raising the phase moves the cycle earlier). All three are corrected.
- **Gaps that remain:** the breakdown drums' 600-1500 Hz (6 dB short), the peak 1 entry's low
  swell, the bass settling about 20 ms late, and the song-lane limit (deferred from this slice).
