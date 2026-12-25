# M8: mix control

§19. This is a record of implemented work. Section numbers are those of the original single
`PLAN.md`, so references such as §21.2 in code comments still apply. Gap lists here are as
measured on the date given. The current open items are in `../pending/open-items.md`.

## 19. M8: mix control (slice 1 frozen, 14 November 2026)

Codex scoped M8 from §17.3 and ranked ten features by impact per unit of effort. Slice 1 is
the three that address the measured presence and width gaps. The rest follow in later slices
in this order:

1. stab articulation
2. plate reverb controls (with a new `Bxx` command for decay in seconds)
3. a lookahead safety limiter (status word 31 for latency)
4. the shaped noise bed
5. extra delay taps and crossfeed
6. glue compression
7. 2× oversampling for drive stages

### 19.1 Slice 1 (contract updated and regenerated)

- **Return EQ and split-band width** (globals 26 to 34): a broad bell (Q 0.707) on each return,
  then M/S with the side split at `returnWidthSplitHz` into low and high parts, each with its
  own gain. Mid is unchanged. Unity widths and 0 dB reconstruct exactly. The stage sits after
  the effect output, outside the feedback loop. Delay-to-reverb takes the processed signal,
  before the return fader and return ducking.
- **Channel high-pass and EQ** (channel 17 to 19): a 12 dB/oct Butterworth high-pass (0
  bypasses, with a crossfade on bypass changes), then the existing low-pass and drive, then a
  bell before fader and pan. Effective frequencies clamp below 0.45 × the sample rate.
- **Independent ducking** (globals 23 to 25, channel 14 to 16): with `duckRouting` 1, the dry
  signal uses `duckAmount`, each send and throws have their own amount, and each return has
  its own amount. The detector settings are unchanged. Feedback is never ducked. With 0, the
  routing is as before, using `duckReturns`.
- **Migration:** `blobVersion` 3, with all offsets and layouts unchanged and versions 1 to 3
  accepted. A param with `since: 3` takes its `legacy` value when an older blob or song loads,
  so old songs sound the same (`duckRouting` 0, neutral EQ and width). New songs use the
  defaults. Lane checks accept version 3. `abiVersion` stays 2.
- **Acceptance:** with a retuned demo, presence within about 3 dB of the references, a mid L/R
  correlation of 0.65 to 0.75, and a hat drop of 17 to 20 dB in the breakdown, with the wash and
  crest factor kept in range. Below 35 Hz needs real fundamentals (sub notes around MIDI 28 to
  31), not EQ.

### 19.2 Status: slice 1 done (14 November 2026)

- **Engine (Codex):**
  - Return EQ and split-band width, channel high-pass and bell, and independent ducking.
  - Blob version 3, with `since` and `legacy` migration. Legacy v2 renders are bit-identical
    to the captured pre-M8 reference.
  - 95 Rust tests pass. With M7 and M8 at full load, a block costs 796 µs in wasm, under the
    1 ms gate.
- **Web (Claude):**
  - Song version 3, with the same migration.
  - Tone and send-ducking controls in the Mixer, and EQ, width, routing and trim in the Dub bus.
  - A demo retune. 48 TypeScript tests and the smoke test pass.
- **Diagnosis:** the returns measured 22 dB below the dry mix. Codex found no hidden loss: the
  full-band mix is dominated by kick and sub below 90 Hz, and the stab's short envelope feeds
  little energy to the effects. A calibrated return trim (+3 dB plate, up to +6 dB tape) stays
  available if the mix runs out of headroom.
- **Acceptance**, demo against the references:

| Target | Result |
| --- | --- |
| Presence within about 3 dB | 1 to 2.5 kHz within 3.3 dB of the reference mean. 3.2 to 5 kHz 3 to 4.5 dB below it, inside the reference range |
| Mid L/R correlation 0.65 to 0.75 | 0.65 |
| Hat drop in the breakdown, 17 to 20 dB | 17.5 dB |
| Crest factor 14 to 17 dB | 15.2 dB |
| Wash between hits, −9.7 to −15.1 dB | −8.4 dB, slightly too continuous |
| Below 35 Hz | still about 14 to 20 dB low. Needs real fundamentals. A kick on D1 did not help |

- **Cross-review:** Claude found no engine issues. Codex found one web issue: a panel did not
  rebuild while a select kept focus. Enum selects now blur after a change.

### 19.3 Slice 2 frozen: stab articulation and plate controls (14 November 2026)

- **Stab articulation** (stab params 18 to 21, all neutral at 0):
  - `phaseVariation` seeds the start phase of the two main oscillators at trigger, and the sub
    oscillator keeps its phase.
  - `velocityToFilter` adds up to 48 semitones of cutoff at full velocity, with velocity =
    volume/64, unsquared.
  - `driftCents` and `driftRateHz` give a smooth, seeded pitch drift.
  - The random streams are separate and deterministic. Phase latches at trigger, and the other
    params follow the usual instrument refresh.
- **Plate controls** (globals 35 to 40):
  - `reverbModel` 0 keeps the legacy plate. Older songs, including v3 songs saved before this
    slice, hold 0 there.
  - Model 1 derives the damping coefficients from `reverbDampingHz`, and the decay gains from the
    tank traversal time and `reverbDecaySeconds` (RT60). It scales the diffusers by
    `reverbDiffusion`, kept safely below unity, and exposes the modulation depth and rate.
  - A model change crossfades over 20 ms.
  - The new command `Bxx` sets `reverbDecaySeconds` through the exponential byte curve. `Kxx` stays
    on the legacy decay.
- **Tests:** v2 and pre-slice v3 renders unchanged, RT60 and damping calibration from impulse
  responses, a model crossfade without clicks, deterministic articulation, partition
  invariance, no allocation, and CPU.

### 19.4 Status: slice 2 done (14 November 2026)

- **Engine (Codex):**
  - Stab articulation: seeded phase variation, velocity to filter and a smooth pitch drift.
  - The calibrated plate (model 1): RT60 within 10% of `reverbDecaySeconds`, damping in Hz, and
    diffusion and modulation controls, plus the `Bxx` command. Model 0 is bit-identical to the
    legacy plate.
  - 111 Rust tests pass.
- **Web (Claude):**
  - Model-dependent reverb controls in the Dub bus tab.
  - The demo uses the calibrated plate (4.5 s, 8 kHz) and articulation on its stab, answer and
    pad chords. Return level and width are retuned for the quieter, narrower plate.
- **Acceptance**, demo against the references:

| | References | Demo |
| --- | --- | --- |
| Wash between hits | −9.7 to −15.1 dB | −11.8 dB (now in range) |
| Mid L/R correlation | 0.65 to 0.75 | 0.68 |
| Hat drop in the breakdown | 17 to 20 dB | 17.3 dB |
| Crest factor | 14 to 17 dB | 14.6 dB |
| Presence, 1 to 5 kHz | | within 3.8 dB of the reference mean |
| Below 35 Hz | | still low (open) |

- **Cross-review:**
  - Claude found that both plate tanks ran on every sample. The inactive tank now runs only
    during a model crossfade, from a warm copy of the active tank. Pitch drift updates on the
    16-frame grid.
  - The wasm stress case fell from 903 to 669 µs per block.
  - Codex found only two inert legacy reverb values in the demo. They stay, commented, for a
    switch back to model 0.

### 19.5 Slice 3 frozen: lookahead safety limiter (14 November 2026)

- **Params** (globals 46 to 48; 41 to 45 stay reserved for the delay taps):
  - `limiterEnabled` (toggle, off by default).
  - `limiterCeilingDb` (−6 to 0 dB, default −1).
  - `limiterReleaseMs` (20 to 500 ms, default 100).
  - All are `since: 3`, and older songs hold 0 there, which means off.
- **DSP:** the final stage, after `outputTrim`. A fixed 5 ms lookahead, stereo-linked peak
  tracking, an anticipatory gain ramp, and an enforced sample-peak ceiling. Buffers are
  preallocated, processing is bounded, and off is an exact bypass. Enable changes apply on a
  replace load only, so latency never moves during playback.
- **Status:** word 31 `outputLatencyFrames` (`ceil(sr × 0.005)` when enabled, else 0). It
  survives `dt_status_ack`. `statusVersion` 3.
- **Web:** the heard-position maths adds `outputLatencyFrames`, so recorded moves still land on
  the row you hear. A limiter section goes in the Dub bus tab, and the demo enables the limiter
  as a safety net.
- **Tests:** an exact bypass when off, no sample above the ceiling for any input (including
  full-scale square waves and feedback runaway), the reported latency matching the actual delay,
  partition invariance, no allocation, unchanged legacy renders, and CPU.

### 19.6 Status: slice 3 done (14 November 2026)

- **Engine (Codex):** a lookahead safety limiter. It has a fixed 5 ms delay and a stereo-linked
  max-tree over the window, so each sample costs constant time. A linear attack meets each peak's
  deadline, a release follows, and a last-chance bound holds the ceiling. It is preallocated for
  192 kHz. Off is an exact bypass with zero latency. Status word 31 reports the active latency.
  124 Rust tests pass, and the worst stress case costs 724 µs per block in wasm.
- **Web (Claude):**
  - The heard-position maths subtracts the engine's latency.
  - The Dub bus tab has a Safety limiter section.
  - The demo runs the limiter at −1 dB as a safety net. It does not engage at the demo's own
    level.
  - An integration test drives the demo 6 dB too hot. Every sample stays under the ceiling, and
    the limiter works at it.
- **Cross-review:** Claude found no engine issues. Codex found that the web cached the limiter
  state it had queued, not the state the engine applied, which an undo before a flush or a
  rejected load could make stale. The web now reads the applied state from the latency word.

### 19.7 Slice 4 frozen: shaped noise bed (14 November 2026)

- **Params** (atmos 13 to 20, all `since: 3`, none automatable):

| Index | Key | Range, default | Legacy | Curve |
| --- | --- | --- | --- | --- |
| 13 | `noiseModel` | 0 or 1, default 1 | 0 | enum |
| 14 | `noiseColor` | −1 to 1, default 0 (brown, pink, white) | default | lin |
| 15 | `noiseHpHz` | 20 to 2000 Hz, default 150 | default | exp |
| 16 | `noiseLpHz` | 500 to 18000 Hz, default 8000 | default | exp |
| 17 | `noiseMotionHz` | 0.005 to 1 Hz, default 0.05 | default | exp |
| 18 | `noiseMotionOctaves` | 0 to 2, default 0.5 | default | lin |
| 19 | `crackleRateHz` | 0 to 100 Hz, default 35 | default | lin |
| 20 | `crackleDecayMs` | 0.1 to 20 ms, default 1 | default | exp |

- **Compatibility:**
  - Blob version and layout are unchanged. In the engine, a complete all-zero group at atmos 13
    to 20 is the reserved sentinel and takes the legacy values, like the existing groups. Every
    other group is validated normally.
  - The web does the same for JSON songs: a group that is all zero or missing takes the legacy
    values, so a missing index 13 means model 0. An explicit model 1 is kept. The web applies this
    rule to every M8 group (globals 35 to 40 and 46 to 48, stab 18 to 21, atmos 13 to 20).
  - Old engines reject blobs with these slots filled. Songs that use model 1 need the new reader.
- **Model 0** is the current atmos, bit-identical: arithmetic, the order of the three shared RNG
  draws per sample (including steal tails), trim, envelope and volume ramp. Params 14 to 20 are
  ignored.
- **Model selection:** the model latches when the voice is created. Legato reuse requires a
  matching model. A trigger with a different model starts a new voice, and the old one releases
  as normal. A same-model retrigger keeps all noise, motion and crackle state. Params 14 to 20
  follow the usual instrument refresh.
- **Model 1, randomness:** it uses the same three shared draws per sample: white `a`, white `b`
  and the crackle trial. Motion targets come from a private per-voice generator, seeded
  deterministically at voice creation, which consumes no shared draws.
- **Model 1, colour:** each stream feeds a brown, a pink and a white path.
  - Brown is a leaky integrator with a 10 Hz corner, not an unbounded one.
  - Pink is a fixed set of first-order sections, designed at init for the sample rate, within
    ±1 dB of −3 dB/oct from 20 Hz to 0.4 × sr.
  - Each endpoint has a fixed gain for unit full-band RMS. The morph interpolates linearly between
    adjacent endpoints (brown to pink from −1 to 0, pink to white from 0 to 1), normalised by the
    endpoints' covariance, computed at init. There is no runtime RMS estimator, so the level
    after the filters can still vary with colour.
- **Model 1, shaping:** a Butterworth high-pass then low-pass (Q 1/√2) on each stream. Effective
  corners clamp to 5 Hz to 0.45 × sr. An HP corner above the LP corner just attenuates.
- **Model 1, motion:** smoothstep interpolation between independent uniform targets in [−1, 1],
  one every 1/`noiseMotionHz` seconds. LP = clamp(`noiseLpHz` × 2^(motion × `noiseMotionOctaves`)).
  Both streams share the motion. It starts at its first target. Coefficients refresh at voice
  creation, on a param refresh and on the engine's absolute 16-frame grid. Filter state is
  preserved, and denormals are flushed.
- **Model 1, mix:** mid = 0.3 × `rain` × T × a and side = 0.16 × `rain` × `width` × T × (b − a), as in
  model 0, with a fixed bed trim T. Hiss is unchanged.
- **Model 1, crackle:** one Bernoulli trial per sample with probability `crackleRateHz`/sr, so at
  most one event per sample. An event sets the crackle state to the white sample `a`. Then the
  state is multiplied by exp(−1/(sr × `crackleDecayMs` × 0.001)), then output, in model 0's order.
  A rate of 0 stops arrivals and lets the tail decay. There are no catch-up loops.
- **Calibration:** T is set so that model 1 at default params measures within 1.5 dB of model 0
  at default params. Measurement: 48 kHz, fixed seed, held note, dry routing, 2 s warm-up, then
  10 s of stereo RMS.
- **Tests:**
  - Model 0 goldens captured before the change, with mixed instruments, retriggers, releases and
    steals.
  - Pre-filter RMS across colours (including intermediate ones), the spectral slope of each
    endpoint, isolated HP and LP responses, and a bounded motion range.
  - Crackle event counts within statistical bounds, and an isolated decay.
  - 22.05, 44.1, 48 and 192 kHz. Irregular block partitions, live edits, model switches,
    determinism and no allocation.
  - CPU: the worst wasm stress case, with every voice on model 1, stays under 800 µs per block.
- **Web:** model-dependent controls in the instrument panel, the migration above, and a demo
  atmos on model 1 tuned against the reference noise floor.

### 19.8 Status: slice 4 done (14 November 2026)

- **Engine (Codex):** the shaped noise bed (atmos model 1).
  - The colour bank is designed at init: a leaky brown integrator, an eight-section pink bank and
    white. Endpoint gains and covariances are analytic, so no RMS is estimated while rendering.
  - Butterworth HP and LP in TPT form, smoothstep motion from a private per-voice generator, and
    Bernoulli crackle with an exponential decay.
  - Model 0 goldens are bit-identical, and both models use the same three shared draws.
  - The bed trim T is 0.365. Model 1 at defaults is within 0.0002 dB of model 0 at defaults.
  - 137 Rust tests pass. The worst wasm stress case costs 663 µs per block.
- **Web (Claude):**
  - Reserved-group migration for JSON songs, matching the engine, for every M8 group.
  - Model-dependent atmos controls.
  - The demo atmos is on model 1. The demo continuity test measures the bed with crackle off,
    because random crackle varies by design. The bed alone varies by 0.6 dB over the first 10
    orders.
- **Noise floor** (10th percentile of 46 ms frames, relative to the file's RMS; S is side
  against mid):

| Band | References | Demo before | Demo after |
| --- | --- | --- | --- |
| 2 to 4 kHz | −38.8 to −50.1 dB, S −0.6 to −5.7 | −39.4, S −6.1 | −42.7, S −2.4 |
| 4 to 8 kHz | −42.5 to −56.7 dB, S +0.1 to −1.9 | −42.7, S −8.7 | −49.6, S −1.8 |
| 8 to 11 kHz | −51.4 to −64.9 dB, S −0.1 to −0.8 | −48.1, S −10.7 | −60.9, S −0.8 |

- The other metrics hold: wash −12.2 dB, mid correlation 0.68 and crest 14.6 dB. The 4 kHz
  band is about 1 dB lower than before, because the old floor there came partly from mono hiss.
- **Cross-review:** Claude found no engine issues. Codex found no web issues.

### 19.9 Slice 5 frozen: delay taps and crossfeed (14 November 2026)

- **Params** (globals 41 to 45, all `since: 4`):

| Index | Key | Range, default | Legacy | Curve, lanes |
| --- | --- | --- | --- | --- |
| 41 | `delayTap2Division` | 0 to 7, default 1 (1/8) | 1 | enum (`delayDivisions`), step lanes |
| 42 | `delayTap2Gain` | 0 to 1, default 0 | 0 | lin, smoothing 20 ms, linear lanes |
| 43 | `delayTap3Division` | 0 to 7, default 3 (1/4) | 3 | enum (`delayDivisions`), step lanes |
| 44 | `delayTap3Gain` | 0 to 1, default 0 | 0 | lin, smoothing 20 ms, linear lanes |
| 45 | `delayCrossfeed` | 0 to 1, default 0.15 | 0.15 | lin, smoothing 30 ms, linear lanes |

- **Versioning:**
  - The all-zero sentinel cannot work here, because all zero is a valid setting. So
    `blobVersion` and the song version become 4. Versions 1 to 4 are accepted. Layout, offsets
    and `abiVersion` are unchanged.
  - An older blob or song takes the legacy values above. In v4, all zero at 41 to 45 is kept
    as written, through decode and JSON round trips.
  - The reserved-group fallbacks of slices 2 to 4 apply to versions 3 and below only, in both
    the engine and the web. v1 and v2 behaviour, including the stab migration, is unchanged.
  - Lanes whose target has `since` above the file's version are rejected by the engine
    (`badLane`) and dropped by the web before it upgrades the version.
  - Old readers reject v4. This is an intentional forward-compatibility break.
  - The stale "Version 2 only" lane wording in the contract is corrected.
- **Feedback crossfeed:** the feedback write becomes `(1 − c) × own + c × opposite`, keeping
  today's operation order, with no fused arithmetic. 1 − 0.15 in f32 equals 0.85 exactly, so
  c = 0.15 is bit-identical to today. The mid (mono) loop gain is 1 for any c, and the side gain
  is 1 − 2c, so side feedback cancels at c = 0.5. The swap at c = 1 alternates the channels.
- **Taps:**
  - All heads (main, tap 2 and tap 3) read before either line is written. Feedback uses only the
    processed main head.
  - Each tap reads both lines at its own division of the song tempo. Taps share the main head's
    wow and flutter (one RNG draw and one modulation update per sample, as today) and the
    shared HP and LP coefficients. Each tap has its own HP and LP history. Saturation is
    stateless, with the main head's drive.
  - Return = main + g2 × tap2 + g3 × tap3, not normalised. Because taps read history that
    contains feedback, each tap repeats with the main echoes.
  - Taps advance their state all the time, including at gain 0, so turning a tap up never
    starts from stale state. A tap with gain exactly 0 adds nothing to the output.
  - The sum then follows today's routing: return EQ and width, then the reverb send, then the
    audible-return ducking and fader.
- **Tap time changes:** in `delayTimeMode` 0, a tap crossfades over 60 ms from its old position
  to the new one. A change during a fade is queued: the fade finishes, then the next fade goes
  to the latest target, and older queued targets are dropped. In mode 1 the tap glides with
  today's 400 ms time constant. A mode change applies to new changes. Clear and reset settle
  every tap at its target. The main head keeps its current behaviour.
- **Web:** tap and crossfeed controls in the Delay section of the Dub bus tab, lanes, song
  version 4, the lane rule above, and a demo with a quiet tap for rhythmic depth, measured
  against the wash and crest targets.
- **Tests:**
  - Frozen pre-change render references. v1 to v3 renders unchanged, and v4 with zero gains and
    c = 0.15 identical to v3. v4 all-zero round trips, malformed v4 rejection, and lane rejection
    by `since`.
  - Tap timing exact to the sample with settled heads, no wow or flutter, transparent filters and
    integer delays, at several tempos and rates. Fractional delays match a cubic reference.
  - Feedback isolation: the line and main-head state with taps on equals that with taps off.
  - Crossfeed: identity at c = 0, swap at c = 1, and mid and side gains of 1 and 1 − 2c between.
  - Time changes: a sine through a tap with feedback 0, retargeted several times in both modes.
    The largest step between samples during the change stays below twice its steady value.
  - Partition invariance and no allocation. CPU: the warmed mean per 128 frames at 48 kHz in
    `engine/tests/wasm.mjs` on this machine stays under 800 µs, with both taps active and
    changing time, plus mute changes and mode changes, on top of the existing stress load.

### 19.10 Status: slice 5 done (14 November 2026)

- **Engine (Codex):**
  - Two extra tap heads with their own HP and LP histories and shared modulation. Taps queue
    retargets and fade over 60 ms, or glide with the 400 ms time constant.
  - Adjustable feedback crossfeed. c = 0.15 is bit-identical to the old fixed matrix.
  - Blob version 4. Reserved-group fallbacks apply to versions 3 and below only, and lanes on
    params newer than the blob are rejected.
  - 151 Rust tests pass, and all 12 frozen render references are unchanged. The worst warmed
    wasm case costs 713 µs per block.
- **Web (Claude):**
  - Song version 4, with the same migration and lane rule.
  - Crossfeed and Delay taps controls in the Dub bus tab.
  - The demo adds a quarter-note tap at 0.25 against its dotted-eighth echo. Wash −11.9 dB,
    mid correlation 0.68 and crest 14.7 dB, all in range. A higher crossfeed narrows the echoes,
    because side feedback scales by 1 − 2c, so the demo keeps 0.15.
- **Cross-review:** Claude found no engine issues. Codex found that the web applied the
  reserved groups to v3 files only, while the engine applies them to every file before v4. A v1
  or v2 song with zeroed stab slots got a drift rate of 0.02 Hz in place of 0.2 Hz. Fixed, with
  a test.

### 19.11 Slice 6 frozen: glue compression (14 November 2026)

- **Params** (globals 49 to 53 and 55, all `since: 5`; index 54 stays reserved for drive
  oversampling):

| Index | Key | Range, default | Legacy | Curve, lanes |
| --- | --- | --- | --- | --- |
| 49 | `glueEnabled` | 0 or 1, default 0 | 0 | toggle, no lanes |
| 50 | `glueThresholdDb` | −30 to 0 dB, default −12 | −12 | lin, smoothing 20 ms |
| 51 | `glueRatio` | 1 to 4, default 2 | 2 | lin, smoothing 20 ms |
| 52 | `glueAttackMs` | 5 to 100 ms, default 30 | 30 | exp, smoothing 20 ms |
| 53 | `glueReleaseMs` | 50 to 1000 ms, default 200 | 200 | exp, smoothing 20 ms |
| 55 | `glueDetectorHpHz` | 20 to 300 Hz, default 90 | 90 | exp, smoothing 20 ms |

- **Versioning:** `blobVersion` and the song version become 5, and versions 1 to 5 are
  accepted. Files before version 5 take the legacy values (glue off) through `since`, so no
  sentinel is needed. An older build rejects a v5 file cleanly by version. The v3 reserved
  groups keep their rule (versions 3 and below). Lanes on these params in older files are
  rejected, as in slice 5. Layout and `abiVersion` are unchanged.
- **Position:** after the master gain, before master drive, output trim and the limiter. Both
  channels are assembled first, keeping today's evaluation order of the sum. A settled bypass
  passes the input through unchanged.
- **Detector:**
  - Independent L and R Butterworth high-pass histories at `glueDetectorHpHz` (12 dB/oct, Q
    1/√2, shared coefficients), in the detector only.
  - Power p = (hL² + hR²)/2, averaged by P = a·P + (1 − a)·p with a fixed 10 ms time constant,
    a = exp(−1/(fs × 0.010)). Level = 10·log10(max(P, 1e−12)).
  - In the passband, after settling, a full-scale sine on both channels reads −3.01 dB, and on
    one channel −6.02 dB. At the high-pass corner, the level is 3.01 dB lower again.
- **Gain computer:** with d = level − threshold and k = 1 − 1/ratio, the target reduction is 0
  below d = −3, k(d + 3)²/12 for −3 ≤ d ≤ 3 (a 6 dB knee), and k·d above. There is no automatic
  makeup gain.
- **Ballistics:** r = a·r + (1 − a)·target in dB, with the attack coefficient when the target is
  above r and the release coefficient otherwise. Attack and release are 63.2% time constants,
  a = exp(−1/(fs × ms × 0.001)). Gain = 10^(−r/20), the same on both channels.
- **Lifecycle and realtime:**
  - The detector, envelope and wet ramp run every sample. Only coefficients refresh on the
    absolute 16-frame grid.
  - The detector and envelope stay warm while bypassed. Enable changes move a linear wet ramp
    over ceil(0.010 × fs) samples, retargeted from its current value. The output is
    x + w·(x·gain − x).
  - Panic and replace loads reset the glue state, with the ramp starting at the new enable value.
    Edit loads keep the state.
  - A non-finite input or detector value never enters the glue history. The existing recovery
    clears the glue state.
  - Denormals are flushed. No allocation after init.
- **Web:** a Glue section in the Dub bus tab, before Master, plus song version 5, the migration
  and the lane rule. The demo enables glue. Measured reduction: over the middle 40% of the song,
  the median difference between 400 ms RMS levels of the output with glue off and on is 1 to
  2 dB, and the crest factor over the same window stays within 14 to 17 dB.
- **Tests:**
  - Frozen pre-slice renders of v1 to v4 files. Default and all-zero round trips in v5, binary
    rejection of NaN and out-of-range values, lane rejection by version, and lanes on
    `glueEnabled` rejected.
  - The static curve against the formula with steady passband sines, within 0.25 dB, including
    the knee boundaries and ratios 1 and 4. The detector high-pass against its digital reference
    within 0.1 dB. Asymmetric and antiphase stereo inputs.
  - Ballistics with injected reduction steps: time constants within 10%.
  - The enable ramp: length within 1 sample, steps bounded by 1/ceil(0.010 × fs), rapid
    reversals, and an exact settled bypass.
  - Partition equality with edits at the same absolute frames, at 8, 48 and 192 kHz.
  - CPU: the existing warmed 128-frame, 48 kHz wasm stress benchmark with glue on and every
    glue control moving stays under 800 µs.

### 19.12 Status: slice 6 done (15 November 2026)

- **Engine (Codex):**
  - A stereo-linked glue compressor after the master gain. It has a detector high-pass, a 10 ms
    power average, a 6 dB quadratic knee, ballistics in dB, and a retargetable 10 ms wet ramp.
    The detector stays warm in bypass, and a settled bypass is exact.
  - Blob version 5. All 16 frozen v1 to v4 renders are unchanged.
  - 170 Rust tests pass. The worst warmed wasm case costs 673 µs per block.
- **Web (Claude):**
  - Song version 5, now taken from the contract's blob version, so later bumps need no edits.
  - A Glue section in the Dub bus tab.
  - The demo enables gentle glue (−24 dB, ratio 1.3, 10 ms attack, 400 ms release, detector
    high-pass at 40 Hz). It reduces by a median of 1.35 dB, and the trim (1.87) restores the
    level.
- **Measured** (middle 40% of the song for the reduction, the whole song for the rest):

| | Glue off | Glue on |
| --- | --- | --- |
| RMS / peak | −16.7 / −1.8 dBFS | −16.7 / −1.2 dBFS |
| Crest factor | 14.8 dB | 15.2 dB |
| Mid correlation, wash | 0.68, −11.9 dB | 0.67, −12.2 dB |
| 1.6 and 4 kHz against the reference mean | −3.6, −4.7 dB | −3.9, −5.1 dB |
| Breakdown level | | 1.1 dB higher, hat drop 0.5 dB smaller |

  - Slower attacks and higher ratios cost more presence. A 90 Hz detector with ratio 1.6
    reduced by 1.7 dB but lowered the mids by 0.7 dB against the kick.
- **Cross-review:**
  - Claude found that the engine had widened its accepted host rate to 8 kHz, following a spec
    error by Claude (the 8 kHz limit is for sample uploads). Codex restored 22.05 to 192 kHz, with
    a test.
  - Codex found no web issues.
  - The limiter test assumed the demo's old trim. It now drives the mix 6 dB hot through master
    gain.

### 19.13 Slice 7 frozen: 2× drive oversampling (15 November 2026)

- **Why:** the drive stages use `tanh` at the host rate. The table gives the inharmonic energy
  between 20 Hz and 16 kHz, relative to the harmonics, for a −6 dBFS tone near 6 kHz. It uses the
  measurement method of the aliasing test below, on a model of the engine formulas and the
  frozen filter.

| Stage, drive | 1× at 48 kHz | 2× at 48 kHz | 1× at 44.1 kHz | 2× at 44.1 kHz |
| --- | --- | --- | --- | --- |
| Channel, 0.5 | −50.3 dB | −109.7 dB | −34.4 dB | −97.8 dB |
| Channel, 1 | −34.4 dB | −75.6 dB | −24.0 dB | −65.3 dB |
| Master, 1 | −50.3 dB | −109.7 dB | −34.4 dB | −97.8 dB |

- **Scope:** the channel drive (channel param 13, both sides of all 8 channels) and the master
  drive (global 20). Each keeps its own formula: `tanh(x(1 + 4d))/(1 + 2d)` on channels and
  `dsp::saturate(x, 1 + 2d)` on the master. Both 2× samples of a host frame use that frame's
  smoothed drive value. Out of scope:
  - The delay feedback saturation. It sits inside the loop after the loop's low-pass, and
    oversampling would add latency to the loop time.
  - The kick's internal drive. It shapes a low sine plus a short noise click.
- **Param:** global 54, `driveOversampling`, a toggle (0 off, 1 on), default 0, legacy 0,
  `since: 6`, no lanes. Off by default because it costs CPU and about 1 ms of latency, and it
  only matters for high drive on bright material.
- **Versioning:** `blobVersion` and the song version become 6, and versions 1 to 6 are accepted.
  Files before version 6 take the legacy value (off). An older build rejects a v6 file by version,
  which is intended. The binary decoder rejects G54 lanes in every version, and lanes on G54 in
  older files. The web drops lanes newer than the file version when it parses JSON, as it does
  today. Layout, `abiVersion` and `statusVersion` are unchanged.
- **Filter:** one fixed, linear-phase half-band FIR h of 47 taps, used by the interpolator and
  the decimator at 2 × fs.
  - Generation, with n = k − 23 for k = 0 to 46: h[23] = 0.5 exactly. h = 0 for every other even
    n. For odd n, w(n) = sinc(n/2)/2 × kaiser(47, β = 6.0) at k, then scale the odd taps so that
    they sum to 0.5. Round to f32 and store the 12 distinct odd taps as constants.
  - The odd taps start −2.0585758e−4, 7.1246928e−4, −1.6644865e−3 and end −1.0126598e−1,
    3.1669283e−1, next to the centre. Every value is in the scratchpad script `os/spec2.py`.
  - Measured at 2 × fs: passband ripple −0.0062 to +0.0072 dB up to 0.4167 × fs (base rate), and
    61.6 dB stopband attenuation from 0.5833 × fs. The frozen limits are ±0.01 dB and at least
    60 dB.
  - The interpolator inserts a zero after each input sample, multiplies by 2 and filters. Because
    h[23] is 0.5, every second output is an exact copy of an input sample. Polyphase cost per host
    frame, with the symmetric pairs added first: 12 multiplies for the interpolator, and 12 plus 1
    for the decimator.
  - The decimator filters and keeps every second output, the phase that makes the stage delay
    exactly 46 samples at 2 × fs, which is 23 host frames.
- **Signal path when on:**
  - Channel: high-pass, filter, then interpolate, saturate both 2× samples (skipped when drive
    is 0, as today), decimate, then the channel EQ.
  - Master: glue, then interpolate, saturate (skipped when drive is 0), decimate, then trim and
    the limiter.
  - The filters run on every channel and the master whenever oversampling is applied, even with
    drive 0 or silence. Latency is constant, and automation that moves drive through 0 never
    changes the timing.
  - The dry path gains 46 frames of latency (two stages), about 0.96 ms at 48 kHz. Throws skip
    the channel chain, so they pass only the master stage and reach the delay 23 frames earlier
    than the channel's send. Ducking leads the delayed audio by the same small amount. Both stay
    as they are.
- **Lifecycle:**
  - The applied state latches from G54 only on a successful replace load. Edit loads and live
    parameter changes never change it. A rejected load changes neither the applied state nor the
    latency.
  - Status word 31 reports the limiter's latency plus 46 when oversampling is applied. A new
    contract limit, `driveOversamplingLatencyFrames` (46), lets the web check the applied state.
    Word 31's documentation is updated.
  - Panic and the non-finite recovery clear the FIR histories but keep the applied state and the
    latency. Edit loads keep the histories. The status acknowledgement does not touch word 31.
  - Values written into the FIR histories pass through `dsp::zap`, so no denormal stays in them.
  - Preallocated, with no allocation in `process`.
- **Web:**
  - A "2× drive oversampling" toggle in the Master section, with a hint that it applies when
    playback next starts.
  - Before play, the app compares `outputLatencyFrames` with the expected latency:
    `(limiterEnabled ? ceil(sr × 0.005) : 0) + (driveOversampling ? 46 : 0)`, where sr is the
    audio context's rate. The four totals differ at every supported rate. If the values differ,
    or no status has arrived yet, it does a replace load before play.
  - Song version 6, the migration and the lane rule. The demo uses no channel or master drive,
    so it keeps oversampling off.
- **Tests:**
  - Frozen renders of v1 to v5 files are unchanged. A song with G54 = 0 is bit-identical to the
    slice 6 engine. A v6 round trip with G54 at 0 and at 1. G54 lanes are rejected.
  - The f32 coefficients are symmetric, the even-offset zeros are exact, h[23] is 0.5, and the
    response meets the ripple and stopband limits.
  - With drive 0, one stage and two stages in series: the response is linear phase, with a group
    delay of exactly 23 frames per stage. The magnitude stays within ±0.03 dB up to 0.4167 × fs
    for two stages. For sines between 1 kHz and 0.25 × fs at 48 kHz, the residual against the
    input delayed by 23 frames per stage is below −70 dB for one stage and −65 dB for two. The
    passband ripple sets these bounds: two stages measure −66.5 dB near 9.2 kHz. (Amended after
    the build. The frozen draft said −70 dB for both, which no filter within the ripple limit
    can guarantee.)
  - Aliasing, on the isolated channel and master stages. The tone is a −6 dBFS sine at an odd
    FFT bin k near 6 kHz, chosen so that folded harmonics up to order 60 stay at least 10 bins
    from any harmonic bin (k = 4099 at 48 kHz and k = 4459 at 44.1 kHz). After 4096 frames of
    settling, take a 32768-point Hann-windowed FFT. Mask ±4 bins around each harmonic. The
    measure is the masked energy between 20 Hz and 16 kHz over the harmonic energy in the same
    band.
    - Channel drive 1: at least 35 dB lower with oversampling than without, and below −60 dB,
      at both rates.
    - Master drive 1: at least 50 dB lower, and below −90 dB, at both rates.
  - The small-signal gain of each drive stage is unchanged by oversampling, within 0.01 dB at
    1 kHz.
  - Latency: through the whole engine, the response to an impulse on a channel has its centre 46
    frames later with oversampling applied, and word 31 matches, for all four limiter and
    oversampling combinations. An edit load that changes G54 changes neither. Panic, the
    non-finite recovery and the status acknowledgement keep word 31.
  - Partition equality with edits at the same absolute frames, at 22.05, 48 and 192 kHz.
  - Long silence and tiny inputs with oversampling on leave no denormals in the FIR histories.
  - CPU, as a regression budget on the reference machine. It is not a proof of realtime safety.
    The existing warmed 128-frame, 48 kHz wasm stress benchmark (the mean over 1000 warmed
    groups) keeps its cases. With oversampling off it stays under 800 µs. With oversampling on
    and every channel and master drive above 0 and moving, it stays under 900 µs. New cases cover
    oversampling on with every drive at 0, and silence. At 192 kHz a 128-frame block allows only
    667 µs, which the engine already exceeds in the stress case. This slice does not change that
    limit.

### 19.14 Status: slice 7 done, M8 complete (15 November 2026)

- **Engine (Codex):**
  - The frozen 47-tap half-band in a polyphase 2× stage, with mirrored history rings and
    `dsp::zap` on every history write. It is checked against a direct zero-stuff, filter and
    decimate reference with moving drive. It runs on both sides of every channel (between the
    channel filter and the EQ) and on the master (between glue and trim).
  - The applied state latches on a successful replace load only. Word 31 adds 46 frames. Panic
    and the non-finite recovery clear the histories and keep the latency.
  - Blob version 6. The v1 to v5 frozen renders are unchanged, and the demo render is
    byte-identical with oversampling off. 184 Rust tests pass.
- **Measured** (engine, the method of §19.13):

| Stage | 48 kHz, off → on | 44.1 kHz, off → on |
| --- | --- | --- |
| Channel drive 1 | −34.4 → −75.5 dB | −24.0 → −65.2 dB |
| Master drive 1 | −50.2 → −109.6 dB | −34.3 → −97.6 dB |

  - Residuals with drive 0: −72.6 dB worst for one stage and −66.5 dB for two, between 1 and
    12 kHz. The two-stage bound was amended to −65 dB (§19.13).
  - CPU (warmed wasm, 48 kHz, 128 frames): 704 µs off, 747 µs on with every drive moving,
    725 µs on with every drive at 0, 193 µs on in silence.
  - The demo pattern with every channel and master drive at 1: the oversampled render, aligned by
    46 frames, differs from the 1× render by −53.7 dB. That difference is the removed aliasing and
    the filter. The level is unchanged.
- **Web (Claude):**
  - Song version 6, a toggle with a hint in the Master section, and `expectedLatencyFrames`.
    Before play, the app does a replace load when the latency word differs from the expected
    value, or when the status has not yet caught up with the last replace sent.
  - Tests cover the v1 to v6 migration, G54 lanes dropped, all four latency combinations at five
    rates, and the 46-frame alignment. They also check that an edit load of G54 during playback
    changes neither the audio nor the latency.
- **Cross-review:**
  - Claude amended the residual bound, which the frozen filter's ripple could not meet. Codex had
    measured and reported the conflict, not hidden it.
  - Codex found that a status older than the last replace could make the play check trust a stale
    latency word, a race that the limiter check already had. The web now tracks the revision of
    the last replace sent (`ReplaceTracker`). Codex also asked for the latch test to run during
    playback and for fuller migration coverage. Both were added.
