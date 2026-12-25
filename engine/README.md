# Dubtracker Rust engine

Dependency-free Rust 2021 engine for milestones M1–M4, PLAN §15.1 automation
lanes, §17.2 Phase 1 engine DSP, the frozen §18.4 sampler, §19.1–19.13 M8
slices 1–7, §20.6 M9 sixteen channels, §20.10 song automation, §20.13 fast chase, §20.16 audio preroll, §21.2 M10 sound shaping, and §22.2 M11 membrane, chord levels, pitch bounce and synced LFO phase. All writes and build artifacts stay under `engine/`; `src/contract.rs` is consumed unchanged.

```sh
cargo test
cargo clippy --all-targets -- -D warnings
cargo test --release -- --nocapture
cargo build --release --target wasm32-unknown-unknown
node tests/wasm.mjs
node --test ../tools/integration.test.ts
```

The artifact is `target/wasm32-unknown-unknown/release/dubtracker_engine.wasm`.
Copy/serve it as `engine.wasm` from the web build. There are no wasm imports;
instantiate with `{}`. Call `dt_init(sampleRate, samplePoolFloats)` once before
constructing views. The 22 `dt_*` exports follow PLAN §3 and §18.4. The upload
buffer is 1048576 bytes; outputs are two fixed 128-element float buffers. Read only the first `frames` samples.
All pointer exports are unsigned 32-bit linear-memory offsets. `dt_process`
accepts 1..128; the host must split larger blocks. Calls must be serialized.

For status, require ABI 5 and status version 6. Use a 48-word `Uint32Array`,
a `Float32Array` over the same bytes for peak words 12..29, and signed interpretation for word 30 (`lastLoadError`). Copy
the snapshot before calling `dt_status_ack`. Combine frame halves without signed
32-bit truncation (`hi * 4294967296 + lo`, or BigInt). The same applies to
`rowStartFrame`. All accumulated flags/peaks survive until acknowledgment.
`appliedRevision` changes only after successful loads. Replace stops playback;
call `dt_play` separately. Edit keeps queued snapshots intact.

The decoder accepts blob versions 1–10 with exact version-specific lengths.
V1–v6 retain eight-channel rows and header channel byte 8; v7 uses sixteen
channels and byte 16, as do v8–v10. A version/channel mismatch returns `badHeader` (-12).

| Layout | v1–v6 | v7–v10 prefix |
| --- | ---: | ---: |
| Channel params | 320, 8 × 128 bytes | 320, 16 × 128 bytes |
| Instruments | 1344 | 2368 |
| Orders | 5440 | 6464 |
| Cells | align4(orders + 2 × order count), 8 per row | align4(orders + 2 × order count), 16 per row |
| Maximum length | 466496 (v2–v6) | 860736 (v7); 991876 (v8–v10 with full song lanes) |

V2–v10 append eight 132-byte lane records per pattern after the cells. V1 has
no lanes. Unused records must be canonical (`target = 65535`, zero interpolation
and reserved bytes, all points 65535). Targets newer than the blob version,
invalid targets/interpolation, duplicate targets within a pattern, or
noncanonical records return `badLane` (-13). An active lane with no points is valid.
Channel lane/live IDs are `256 + channel * 32 + parameter`, through channel 15;
reserved IDs remain invalid. Legacy lane targets must be below 512, and v7–v10
lane targets below 768 (apart from the unused-record sentinel).

Each legacy load resets channels 8–15 to defaults and clears their cells in
all patterns, including reused banks. `duckSource` remains since v1: old values
are validated against 0–8 and 8 (none) becomes 16. Its legacy lane points decode
using the old enum range, map none, then re-encode against 0–16; empty points
stay empty. In v7, `duckSource` is 0–16, with **16 = none** and 8 = channel 9.

Status v6 retains words 0–46 from v5. Words 40–47 describe chase (below);
word 47 is now `chasePrerollRemaining`.
Words 0–11 retain their original meanings; words 12–27 are the sixteen channel peaks,
28–29 master peaks, 30 last load error, 31 pass count, 32–33 row start frame,
34–38 sampler fields and 39 output latency. `trigBits` uses bits 0–15.
Acknowledgement clears accumulated flags, trigger bits and peaks 12–29;
persistent fields survive. Hosts must reject mismatched ABI/status versions
and status lengths before decoding.

For every parameter with `spec.since > blobVersion`, decoding uses `spec.legacy`
without reading the old reserved bytes. This applies to both load modes and
reused banks. Old songs therefore select `duckRouting = 0`, bypass HP/EQ and
unity width. New songs use the generated defaults (`duckRouting = 1`).

M8 slice 7 adds optional **2× drive oversampling**, global 54 (toggle,
default/legacy 0, since v6, never a lane target). V1–v5 decode it as off
without reading the former reserved bytes. The current ABI/status versions are 5/6;
the regenerated contract is consumed unchanged.

Only a successful replace load latches the applied state. Edits and live changes
to G54 retain the current state and FIR histories; rejected loads retain both.
Status word 39 is the limiter latency plus **46 frames** when oversampling is
applied, using `DRIVE_OVERSAMPLING_LATENCY_FRAMES`. Panic, non-finite recovery
and status acknowledgement retain that latency; panic and recovery clear the
FIR histories. Hosts should compare the reported total with their requested
limiter/oversampling configuration before play and replace-load if needed.

Every stereo channel runs its stage between the channel filter and EQ; the
master runs its stage between glue and output trim. Each stage interpolates,
saturates both 2× samples with the host frame's smoothed drive, and decimates.
The existing channel and master saturation formulas are retained. Drive zero
skips only saturation: both FIR histories and their clocks are preserved, so each
stage always delays by 23 host frames. Exactly idle strips may skip zero arithmetic
under the M9 rule described below. The dry path gains 46 frames (0.958 ms at
48 kHz). Throws skip the channel stage and enter the delay 23 frames earlier
than normal channel sends; ducking retains its existing timing. Delay feedback
and kick saturation are unchanged.

The frozen 47-tap half-band has centre 0.5 exactly, exact even-offset zeros,
and twelve distinct f32 odd taps from the normalized Kaiser beta-6 design.
Symmetric polyphase sums cost 12 interpolation and 13 decimation multiplies
per side per host frame. All 34 mono stages use fixed-size mirrored rings;
history writes use `dsp::zap`. Processing, edits, replacements and resets
allocate nothing. Oversampling off retains the original arithmetic path.

Tests capture pre-slice v1–v5 render hashes at 22.05, 44.1, 48 and 192 kHz
before DSP changes and verify exact v6-off equivalence. They also cover v6
round trips, forbidden lanes, direct convolution with moving drive, impulse
centres, linear phase, response, aliasing, edit/partition equality, recovery,
denormals, allocation counts and wasm memory stability.

Measured from the actual f32 stages with a −6 dBFS sine, 4096 settling frames,
32768-point Hann FFT and the §19.13 harmonic masks:

| Stage at drive 1 | Rate | Off aliasing | On aliasing | Improvement |
| --- | --- | --- | --- | --- |
| Channel | 48 kHz | −34.353 dB | −75.475 dB | 41.122 dB |
| Channel | 44.1 kHz | −23.969 dB | −65.171 dB | 41.202 dB |
| Master | 48 kHz | −50.182 dB | −109.635 dB | 59.454 dB |
| Master | 44.1 kHz | −34.295 dB | −97.583 dB | 63.288 dB |

The FIR measures −0.00618..+0.00723 dB passband ripple and 61.596 dB stopband
attenuation. Two zero-drive stages stay within ±0.03 dB up to 0.4167 × fs;
small-signal gain changes by approximately +0.00083 dB at 1 kHz.
At 48 kHz, delayed-input residuals at 1/12 kHz are −80.387/−79.525 dB for one
stage and −74.365/−73.505 dB for two.

At 48 kHz, a 100 Hz-step sweep from 1–12 kHz (0.25 × fs) measures a worst
residual near 9.2 kHz of −72.550 dB for one stage and −66.528 dB for two,
passing §19.13's amended ripple-limited bounds of −70 dB and −65 dB,
respectively. The tests assert those sweep bounds and retain the −70 dB
checks at both reference endpoints.

The wasm regression benchmark retains the previous stress cases and adds all
nine drives moving above zero, all drives zero, and silence with oversampling
applied. Each result is the mean of 1000 warmed 128-frame groups at 48 kHz.
The off gate remains 800 µs and the added on cases use 900 µs. These are
reference-machine regression budgets, not a realtime guarantee: the 192 kHz
128-frame deadline is only 667 µs and is already exceeded by the stress case.

Slice-7 validation: **184 native tests passed** (14 added), Clippy with
`-D warnings` passed, release wasm build passed, and the complete wasm suite
passed, including all 31 CPU cases. The import-free wasm is 232,389 bytes.
On this machine, the final warmed means were:

| Case | Worst mean per 128 frames | Budget |
| --- | --- | --- |
| Existing shaped-atmos stress, oversampling off | 704.37 µs | 800 µs |
| Oversampling on, every channel/master drive moving above zero | 747.24 µs | 900 µs |
| Oversampling on, every drive zero | 724.58 µs | 900 µs |
| Oversampling on, silence | 193.05 µs | 900 µs |

The retained sampler and articulated-stab cases peaked at 708.27 and 758.68 µs,
respectively. A first run under concurrent native-test load failed an existing
off-case timing gate; the final complete wasm run followed native tests and
passed every gate without changing its limit.

M8 slice 5 consumes the regenerated v4 contract; ABI version remains 2.
The slice 2–4 reserved-group fallbacks (global 35–40 and 46–48, stab 18–21,
atmos 13–20) apply only to versions ≤3. V4 validates those groups normally.
Globals 41–45 are all `since = 4`:

| Index | Parameter | Range | Default / legacy | Automation / smoothing |
| --- | --- | --- | --- | --- |
| 41 | `delayTap2Division` | 0–7 | 1 (1/8) | Step |
| 42 | `delayTap2Gain` | 0–1 | 0 | Linear / 20 ms |
| 43 | `delayTap3Division` | 0–7 | 3 (1/4) | Step |
| 44 | `delayTap3Gain` | 0–1 | 0 | Linear / 20 ms |
| 45 | `delayCrossfeed` | 0–1 | 0.15 | Linear / 30 ms |

Older blobs use these legacy values without inspecting their reserved bytes.
V4 preserves an all-zero group exactly. Readers predating v4 reject new blobs;
layout, offsets, maximum size and ABI exports remain unchanged. Lanes targeting
parameters with `since > blobVersion` fail transactionally with `badLane`.

All three stereo delay heads read before either line is written. Only the
processed main head enters feedback, mixed as `(1-c)*own + c*opposite` in the
legacy multiply/add order. At `c = 0.15`, old renders remain bit-identical.
At zero the loops are independent; at one the feedback swaps channels. Mid gain
is always one and side gain is `1-2c`, cancelling side feedback at 0.5.

Each tap reads its own tempo division and has independent HP/LP history, sharing
the main head's coefficients, drive and single wow/flutter update and RNG draw.
Both taps always advance, including at zero gain. The unnormalised return is
`main + g2*tap2 + g3*tap3`; an exactly zero gain skips its addition. The sum
passes through the existing return EQ/width, delay-to-reverb send, then audible
return ducking/fader. Taps repeat with main echoes because they read the same
feedback history, but never change that history.

In mode 0, each tap crossfades over `ceil(sampleRate * 0.060)` frames. Requests
during a fade replace its queued destination; the current fade finishes before
the latest request begins. Mode 1 uses the existing 400 ms exponential time
constant. A transition retains the mode of its request, so a mode-only change
affects future requests. Clear/panic/replace settle taps at their targets,
including the new song's targets on the first coefficient refresh. The main
head retains its existing time-change behavior. All state is fixed-size;
processing, transitions, edits and resets allocate nothing.

Lanes target eligible global/channel parameters and write the sequenced layer.
Points use `q / 65534`, with 65535 empty; ramps interpolate in that normalized
domain and then apply the parameter curve, including rounded step-only enums.
Each row freezes its targets and segment endpoints when scheduled. Fractional
row position comes from absolute frames and ceil-rounded row boundaries, so
swing, tempo edits and arbitrary process block partitions remain deterministic.
Both song banks and snapshots are preallocated; pattern automation uses no note events
and updates at most eight pattern lanes per sample without changing the DSP's absolute
16-frame coefficient refresh grid.

At row start lanes run before channel/fx commands and tick-zero slides. Set
commands cancel the target's ramp until another explicit point; cutoff points
stop existing slides, and a later `L` cancels the ramp. Play has no chase and
clears sequence/ramp state. Stop, panic and pattern boundaries cancel ramps while
holding the last sequenced value. Live overrides mask continuing ramps; base
edits clear the affected sequence/ramp immediately. Lane removal/retargeting
takes effect at the first unscheduled row. Replace also clears live overrides.

`dt_preview_on(channel, note, instrument, chord, volume)` takes five integers.
Volume is 0..64 (squared gain), or 255 for full volume. Use an explicit instrument
slot in editor previews. `dt_set_live` accepts **physical parameter values**,
not effect bytes or normalised positions; NaN clears an override. Instrument
parameters are edited through blobs. See [CONTRACT_ISSUES.md](CONTRACT_ISSUES.md)
for all edge-case interpretations.

Atmos retriggers reuse a held, active atmos voice on the same channel with the
same preview flag and latched noise model, preserving its envelope and noise state while applying the
new hit and instrument parameters. Tracker volume changes ramp the squared gain
over 50 ms. Retriggers keep the voice count unchanged; note-off releases normally,
and switching instrument kinds releases the previous voice. A released atmos
voice is never reused. Sub notes with glide enabled also reuse held voices.

M8 slice 4 adds the shaped atmos bed in instrument slots 13–20. All eight
parameters are `since = 3` and are not automation-lane targets:

| Slot | Parameter | Default | Range |
| --- | --- | --- | --- |
| 13 | `noiseModel` | 1 | 0 legacy, 1 shaped |
| 14 | `noiseColor` | 0 | −1 brown, 0 pink, 1 white |
| 15 | `noiseHpHz` | 150 Hz | 20–2,000 Hz |
| 16 | `noiseLpHz` | 8,000 Hz | 500–18,000 Hz |
| 17 | `noiseMotionHz` | 0.05 Hz | 0.005–1 Hz |
| 18 | `noiseMotionOctaves` | 0.5 | 0–2 octaves |
| 19 | `crackleRateHz` | 35 Hz | 0–100 Hz |
| 20 | `crackleDecayMs` | 1 ms | 0.1–20 ms |

Raw v1/v2 atmos slots migrate through `since`/`legacy`. A complete all-zero
v3 group 13–20 is the old reserved sentinel and installs legacy values,
including model 0. Every other group validates normally, transactionally.
Blob version/layout and ABI remain unchanged; older engines reject populated
new slots. V3 writers may encode the new values or the complete reserved sentinel;
v4 writers must encode valid parameter values.

Model 0 preserves the previous arithmetic, trim, envelope, volume ramp and
three shared RNG draws per sample, including steal tails. Slots 14–20 have
no effect on it. The model latches at voice creation: edits cannot switch an
existing voice, and a retrigger with a different model releases the old voice
and starts a new one. Same-model legato retains colour filters, motion,
crackle and envelope state. Other parameters follow instrument refreshes.

Model 1 feeds each white stream into a 10 Hz leaky brown integrator, eight
parallel first-order pink sections plus a first-order FIR correction, and a
white path. Section coefficients, endpoint unit-RMS gains and adjacent-colour
covariances are computed once at engine initialization for the sample rate.
Linear endpoint morphs use that fixed covariance normalization; there is no
runtime RMS estimator. Pink stays within ±1 dB of a −3 dB/oct line from
20 Hz to 0.4 × sample rate. A Butterworth HP then LP shapes each stream;
the TPT state-variable implementation keeps low corners numerically stable.
Both effective corners clamp to 5 Hz–0.45 × sample rate. Crossed corners
attenuate normally, and filter states persist through coefficient changes.

Both streams share smoothstep motion between private uniform targets in
[−1, 1], starting at the first target. The private RNG is seeded from song
seed, absolute trigger frame, channel, instrument, note and preview flag;
it never advances the shared RNG or depends on voice allocation order.
The LP corner is `noiseLpHz × 2^(motion × noiseMotionOctaves)` before clamping.
Coefficients refresh at creation, parameter refresh and the engine's absolute
16-frame grid. Model 1 retains exactly the same three shared draws as model 0:
white a, white b, then the crackle trial. Crackle arrivals are Bernoulli with
probability `crackleRateHz / sampleRate`; an arrival sets state to white a,
then exponential decay is applied before output. Zero rate lets the tail decay.
Hiss and the existing stereo mid/side mix are retained; denormals are flushed.

The fixed bed trim is **T = 0.365**. With seed 1, 48 kHz, a held default note,
dry routing, unity channel/master gain, centre pan, two seconds of warm-up
and ten seconds of stereo RMS, model 0 measures **0.018997959 (−34.4259 dBFS)**
and model 1 **0.018998472 (−34.4256 dBFS)**, a **0.0002 dB** difference.
This trims only the rain bed; filter and colour choices can still change its
level. Hiss and crackle gains retain their established relationships.

Saw and pulse now have reinforcing fundamental polarity at every pulse width;
the cancelling blend is removed. At 50% duty, the fundamental rises monotonically
from saw to pulse. The stab's internal output trim is now 0.757 (previously 2.27,
about −9.54 dB), restoring the default MIDI 48 m9 reference to −8 dBFS after the
polarity fix and clean master bypass. Existing patches will sound different;
retune their oscillator mix, cutoff and gain by ear rather than retaining the
old cancellation compensation.

`masterDrive = 0` bypasses saturation bit-for-bit at the pre-drive signal.
Master drive uses a finite 20 ms full-scale linear ramp so live changes to zero
reach that exact bypass instead of approaching it asymptotically.
Positive drive uses `tanh(x * (1 + 2*d)) / (1 + 2*d)`, preserving unity
small-signal gain. `outputTrim` (global index 22, default 1, range 0..2,
20 ms smoothing) multiplies the result **after** saturation. Hosts must populate
this field in blobs; zero silences output. NaN/Inf output is still silenced and
flagged. With the limiter off, clean bypass and post-saturation trim can produce peaks
above 1; use the master peak meters and output trim to manage headroom.
At the default drive 0.2, gain compensation removes the former 2.92 dB
small-signal boost.

M8 slice 3 adds a stereo-linked sample-peak limiter as the final stage after
`outputTrim`. Globals 46–48 are `limiterEnabled` (default off),
`limiterCeilingDb` (−6..0 dB, default −1), and `limiterReleaseMs`
(20..500 ms, default 100). Slice 5 assigns slots 41–45 to delay taps and crossfeed. A successful replace
load latches enable from the decoded song; edit loads and live enable overrides
never alter the active state, buffered audio, or latency. Ceiling and release
remain live/edit/lane eligible. Downward ceiling changes constrain buffered
audio immediately; upward changes and release controls use 20 ms parameter
smoothing. The release is exponential, with the selected milliseconds as its
time constant, and is held below the required gain of buffered peaks.

Enabled latency is exactly `ceil(sampleRate × 0.005)` frames: 111 at 22,050 Hz,
221 at 44,100 Hz, 240 at 48 kHz, and 960 at 192 kHz. Off returns the incoming
samples bit-for-bit with zero latency. A fixed peak tree tracks both channels
across the complete lookahead window, with exactly ten update levels per sample.
An anticipatory linear gain ramp reaches each peak by its deadline; a shared
final gain bound enforces the ceiling even on abrupt changes, full-scale squares,
DC steps and extreme finite input. Ceiling conversion rounds down to avoid
floating-point overshoot. Both channels receive the same gain. Nonfinite input
retains the engine's silence/error recovery. This is a sample-peak ceiling, not
an intersample true-peak specification.

Initialization fallibly preallocates 960 stereo frames plus a 2,048-float peak
tree (15,872 bytes total) at every supported rate. Processing, parameter changes,
loads, panic and resets allocate nothing. Panic and replace clear the buffer,
peak history and gain envelope; panic keeps the latched enable state. Master
peak meters measure the final delayed/limited output. Render determinism and
block partition invariance are preserved.

Web integration for the limiter: require `statusVersion = 4` and read word 39,
`outputLatencyFrames`, which survives `dt_status_ack` and panic. Use that active
value rather than the song's enable field. Add it to the existing heard-position
latency compensation so recorded moves follow the audible row. Apply enable
changes with a replace load (which stops playback), then explicitly resume if
wanted. Encode all three fields in new v3 blobs. Raw v1/v2 blobs migrate via
`since`/`legacy`; a complete all-zero v3 group 46–48 migrates to `[0, -1, 100]`.
A partially populated group must satisfy all ranges. Old renders remain unchanged.

Mute alone uses a linear 5 ms full-scale ramp, including dry audio, normal sends
and pre-fader throws. Mid-ramp changes preserve the maximum slope; other toggle
and enum parameters still switch immediately. Delay saturation is now
`tanh(x * (1 + 3*d)) / (1 + 3*d)`: unity small-signal gain at every drive,
with bounded saturation retained even at zero drive for feedback up to 1.1.
Delay drive no longer adds loop gain (previously up to 4.08 dB at drive 1), so
existing driven-delay patches have quieter returns and shorter tails. Feedback
above unity can sustain oscillation, but cannot cause unbounded loop growth.

M8 slice 2 adds stab articulation in instrument slots 18–21. `phaseVariation`
scales two seeded start phases from zero to a full cycle; the sub oscillator
retains its legacy start phase. Phase latches at trigger. `velocityToFilter`
adds `amount × volume/64` semitones to the filter envelope (255 means full
velocity), before the existing frequency clamp. `driftCents` bounds a smooth
pitch drift; `driftRateHz` is the rate of its cubic smoothstep segments. Drift
moves both main oscillators and the sub together. A cubic exponential
approximation over ±10 cents keeps the per-sample curve within `1.2e-7` of the
exact pitch ratio without a per-sample `powf`. These three controls follow
instrument refreshes, including edits to sounding notes. Phase and drift use
separate per-hit streams derived from song seed, absolute trigger frame,
channel, instrument, note and preview flag. They never advance the shared
noise/LFO/tape stream or depend on voice allocation order.

Globals 35–40 select and control the plate. Model 0 retains the legacy signal
path and `reverbDecay`/`reverbDamping` controls bit-for-bit. Model 1 uses an
exact digital one-pole −3 dB corner for `reverbDampingHz`, clamped at 0.45 ×
sample rate, on both the input bandwidth and tank damping filters. Its decay
losses are distributed across every tank delay, diffuser recirculation and
output tap: `exp(-ln(1000) × delaySeconds / calibratedSeconds)`, with
`calibratedSeconds = 1.08 × reverbDecaySeconds - 0.02`. Distributing the loss
prevents the diffusers from ringing beyond short requested decays. The factor
and offset calibrate broadband Schroeder T30 (−5 to −35 dB, extrapolated to
−60 dB) against the requested seconds. At 48 kHz / 6 kHz damping, requests
0.2, 0.5, 1, 3, 6 and 12 seconds measure 0.214, 0.474, 1.000, 2.932, 5.809
and 11.550 seconds. High frequencies decay faster through the damping filters.

`reverbDiffusion` scales input and tank allpass coefficients, whose maximum
magnitude remains 0.75. Zero diffusion and full diffusion remain stable.
`reverbModDepthMs` is the peak delay excursion and `reverbModRateHz` its sine
rate; stereo modulation retains the quarter-cycle offset. Only the active tank
advances at steady state. A model change copies its delay buffers, ring positions,
filter history, feedback and modulation phase into the inactive tank without
allocating. Both tanks then advance for the `ceil(sampleRate × 0.020)` frame
crossfade. Mid-fade reversals retain both histories and the same slope. Unused
output taps are skipped; endpoint output bypasses mix arithmetic.
All coefficient updates retain the absolute 16-frame refresh grid.

`Bxx` sets `reverbDecaySeconds = 0.2 × 60^(xx/255)` through the existing
sequenced parameter layer, including lane cancellation and live override
precedence. `Kxx` still targets only legacy `reverbDecay`. Model selection is
not lane eligible; the five model-1 controls are.

Slice 2 retained blob/ABI versions 3/2. A complete all-zero global group 35–40 is the
pre-slice v3 reserved sentinel: decoding installs legacy values, including
model 0. A complete all-zero stab group 18–21 similarly keeps neutral
articulation and supplies a valid drift rate. Partially populated groups must
satisfy all generated ranges; invalid loads remain transactional. Raw v1/v2
globals still use `since`/`legacy` migration. No contract file was changed by
this engine implementation.

At 48 kHz, legacy defaults (`reverbDecay = 0.8`, `reverbDamping = 0.5`) have
a damping corner of **5,877.73 Hz** and measured RT60 **5.153 s**, with the
legacy default predelay/HP. Model 1 at **5.5 s / 5,877.73 Hz**, diffusion 1,
modulation 0.5 ms / 0.19 Hz, measures **5.249 s**. This matches decay and corner
closely; only model 0 promises legacy waveform identity.

M8 channel audio runs through a 12 dB/oct Butterworth high-pass, the existing
low-pass and drive, then a broad Q 0.707 bell before fader and pan. `hpHz = 0`
is an exact bypass; bypass changes crossfade over 5 ms while retaining the last
active cutoff on fade-out. Positive frequencies use normal parameter smoothing.
Effective filter frequencies clamp to 0.45 × sample rate. Throws retain their
pre-filter, pre-EQ, pre-fader path and share the channel mute.

Each effect return passes through its own Q 0.707 bell, then split-band side
width. The side signal is `(L - R) / 2`; a complementary bilinear one-pole split
(6 dB/oct) produces low and high bands. Their independent 0..2 gains change only
the side; mid is unchanged by width. Both widths at 1 and EQ at 0 dB bypass
bit-for-bit, including after nonneutral filter history. New smoothed controls
snap to their target at numerical convergence so neutral settings reach exact
bypass. Coefficients follow the existing absolute 16-frame refresh grid.
Return processing is outside both feedback loops. Delay-to-reverb uses the
processed delay signal **before** its return fader and return ducking.

With `duckRouting = 1`, dry uses channel `duckAmount`; the post-fader/pan delay
and reverb sends use `delaySendDuckAmount` and `reverbSendDuckAmount`; pre-fader
throws use `throwDuckAmount`. Returns use global `delayDuckAmount` and
`reverbDuckAmount`. Each gain is `1 - duckDepth * amount * detector`. The
detector remains pre-channel-processing, so muting its source does not disable
it. With routing 0, sends inherit dry ducking, throws remain unducked, and
`duckReturns` ducks both returns with the original arithmetic. Neither mode
ducks feedback. `duckRouting` accepts live/base edits but is not a lane target.

Web integration: encode blob 7 with all parameter fields populated, and
apply the same `since`/`legacy` migration when importing old JSON songs before
encoding them as v7. Drop lanes whose target is newer than the source version. Do not copy old reserved zeros into new frequency/width
fields. Raw legacy blobs migrate in the engine. ABI 3 retains the export names
and sample upload protocol; status v4 moves output latency to word 39. Demo retuning and the
reference-track presence/correlation/hat-drop targets belong to the web/song
side; this engine slice does not change demo assets.

| Module | Responsibility |
| --- | --- |
| `lib.rs` | Singleton and C ABI; allocation is confined to initialization |
| `song.rs` | Strict v1/v2/v3/v4 little-endian blob validation and maximum-size cell/lane banks |
| `scheduler.rs` | Probability hash, conditions, frozen cell/lane snapshots, fixed event heap, chord voicing |
| `params.rs` | Base/sequenced/live layers, lane ramps, effect-byte curves, smoothing and tick slides |
| `engine.rs` | Lookahead, passes/inheritance, transport, LFOs, mixing, ducking, status and recovery |
| `sample.rs` | Fixed first-fit pool, bounded uploads, latched regions/rates, stereo Hermite playback |
| `memory.rs` | Fallible initialization helpers, including the singleton allocation |
| `voice.rs` | Kick, hat, rim, gliding sub, PolyBLEP/SVF stab, stereo atmos and voice stealing |
| `noise.rs` | Init-time colour design/covariance, shaped atmos filters and private motion |
| `dsp.rs` | PRNG, filters, cubic delay, tape modulation and Dattorro plate |
| `limiter.rs` | Fixed lookahead, stereo-linked peak tree, gain ramp and sample-peak bound |

The plate follows the topology, delay lengths and signed taps in Jon Dattorro's
[Effect Design, Part 1 (1997), Figure 1 and Table 2](https://nagasm.org/ASL/Sketch14/fig5/EffectDesignPart1.pdf),
scaled from 29,761 Hz. It adds the contract's predelay and high-pass controls.

Tests use an independent test-only byte-layout builder in `tests/common/`.
They cover malformed/maximum blobs, timing and event traces, pass reservations,
parameter lifetimes, edits, overflow, voice behavior, four-second partition
invariance, 60-second feedback at 1.1, and a counting allocator. Calibration tests
measure a single default hit over four seconds at 48 kHz with seed 1, volume 64,
unity channel/master gain, centre pan, zero master drive and zero effects returns.
Targets (within 2 dB) are kick/sub -6 dBFS at MIDI 36, stab -8 at MIDI 48 with an
m9 chord, rim -10, hat -12 and atmos -18 at MIDI 60. The rim's band-pass has
unity resonant gain across Q; the stab's filter envelope updates every sample.
DSP regressions measure oscillator fundamentals across mix and pulse width,
bit-exact master bypass, post-saturation output trim, mute slope across sample
rates, drive-independent delay loop gain and internal delay bounds at feedback
1.1. Dynamic partition and allocator checks exercise mute, drive and output trim.
The Node test
checks the **built wasm**, empty imports, exports, memory/pointer stability,
maximum-pattern uploads, the same peak calibration, partition invariance
(including 5 ms stab filter decay) and sample-rate endpoints.
Native and wasm outputs are each deterministic; native-to-wasm bit equality is
not promised because platform math libraries differ. Browser and Node running
the same wasm use the same implementation.

`tests/automation.rs` covers lane validation, v1 bank clearing, normalized point
conversion, swung fractional-row timing, no chase, command/slide conflicts,
transport lifetimes, repeated bank swaps and endpoint/base/target edits, failed
load transactionality, and bit-identical stereo output with eight ramps and
interleaved edits. The allocator test includes eight exponential lanes and
v1/v2/v3 bank reuse. The TypeScript integration suite uses the web encoder directly
against the built engine artifact; no copy into `web/` is needed.

`cargo test --release hash_vectors -- --nocapture` prints the TypeScript hash
vectors. `cargo test --release dense_timing_benchmark -- --nocapture` measures
native wall-clock CPU time; this is not a browser AudioWorklet deadline test.
`cargo test --release eight_exponential_ramps_cpu -- --nocapture` measures the
dense fixture with all eight channel cutoff ramps active.


The sampler ABI uses error returns, **never pool pointers**:

```rust
dt_init(sample_rate: f32, sample_pool_floats: u32) -> i32
dt_sample_alloc(slot: u32, frames: u32, channels: u32, rate: f32) -> i32
dt_sample_write(slot: u32, offset_floats: u32, count_floats: u32) -> i32
dt_sample_commit(slot: u32) -> i32
dt_sample_free(slot: u32) -> i32
```

Pass 16,777,216 floats for the default 64 MiB pool, at most 67,108,864 floats
(256 MiB), or 0 to disable samples. Output rates are 8,000–192,000 Hz;
source PCM rates may be 8,000–192,000 Hz, mono or interleaved stereo. Every init
allocation is fallible, including song banks, effects and the singleton.
A failed init leaves the instance uninitialized and retryable. Native callers
can use `Engine::try_new(rate, pool_floats)`; the existing `Engine::new(rate)`
convenience constructor disables samples and panics if initialization fails.

The host must serialize calls between renders. Message handlers enqueue work;
the audio callback performs it within one callback-wide upload budget. Reserve
a slot with `alloc`, copy up to 4096 floats into the **beginning** of the shared
upload buffer, call `write` with the sequential offset, and repeat. Offsets and
counts are floats, not bytes or frames. Every chunk is checked for NaN/Inf before
any copying; failure advances nothing. `commit` only checks metadata and updates
ready bits, in constant time. Never interleave a pending song-blob copy with a
sample chunk in this shared buffer. Cancel older queued uploads for a slot before
freeing/replacing it: the ABI has no upload-generation token and cannot detect an
old chunk whose offset happens to match the new reservation.

The allocator uses a fixed sorted offset index, never compacts, and can reuse a
replacement's own range. Failed allocations preserve the previous slot, PCM and
voices; sufficient total free space can still be fragmented. Freeing an empty
slot succeeds. Both freeing and replacing detach musical voices and steal tails
before range reuse. Their last stereo outputs decay over exactly
`ceil(outputRate * 0.002)` frames, preserving channel and throw routing. A fixed
future-sample ring keeps overlapping residual fades bounded and preserves each
fade's deadline. Stop releases envelopes; panic clears voices, residuals and
FX. Both operations and both song-load modes retain sample reservations/data.

Sampler geometry and rate latch when a hit actually plays, using the then-current
instrument and ready sample generation. An empty/loading slot produces no voice;
commit never revives it. Queued hits can play replacement audio. Gain, envelope
and independent left/right SVFs update live. Instrument parameters cannot be
automation-lane targets. The sampler's default sustain is 1.

Regions are half-open integer frames, with normalized endpoints multiplied by
source frame count and floored. Invalid/empty regions, out-of-range slice notes
and loops shorter than two frames produce no voice. Loop markers use the same
absolute normalized coordinates and clamp inside the region. Reverse begins at
the last region frame. Interpolation clamps one-shot taps, wraps forward-loop
taps, and mirrors ping-pong taps without reading neighbouring allocations.
Unsynced loops play any intro; synced loops start at the post-overlap phase.
The forward overlap is `round(loopCrossfade * sourceRate)`, capped at
`floor(loopFrames / 2)`, and its period is `loopFrames - overlapFrames`.
Ping-pong has period `2 * (loopFrames - 1)` and no overlap. One-shots have 1 ms
linear endpoint fades, shortened to half the duration for tiny regions (with a
one-output-frame minimum). The normal ADSR also applies.

Unsynced playback uses source/output rate, tune, and optionally note/root pitch.
Slices select `note - rootNote` with exact integer boundaries, suppressing note
transposition; tune still applies. Sync ignores track/tune and uses the launching
row's straight beat length, frozen even for delayed/microtimed/ratcheted hits.
Swing only moves triggers. A synced slice lasts `syncBeats / slices`; a synced
loop's effective period lasts `syncBeats`. Running voices never follow later
tempo edits. Combining slices with a loop rejects the song transactionally with
`badSample` (-14).

Sample status is updated after each sample call and survives acknowledgment:

| Word | Value |
| --- | --- |
| 34 | Reserved pool floats, including loading slots |
| 35 | Ready bits for slots 0–31 (unsigned) |
| 36 | Ready bits for slots 32–63 (unsigned) |
| 37 | Pool capacity in floats |
| 38 | Last sample-call error, interpreted as signed; success clears it |

`sampleRejected` (bit 16 in word 9) accumulates until `dt_status_ack`. Sample
errors are `badSample` -14, `samplePoolFull` -15, `nonFiniteSample` -16,
`badSampleState` -17, `badSampleRange` -18, `badSamplePoolSize` -19, and
`outOfMemory` -20. See [CONTRACT_ISSUES.md](CONTRACT_ISSUES.md) for validation
precedence and the stale-upload limitation.

Sampler tests generate all PCM in memory. They cover allocation, fragmentation,
integer overflow, every ABI success/failure path without allocations, injected
init allocation failures, atomic/partial/stale/non-finite chunks, high slot bits,
transactional song errors, freed voices and tails, queued replacements, stereo
separation, reference Hermite interpolation, tiny regions, reverse, slices,
large loop steps, crossfade periods, frozen swung/edited/microtimed/ratcheted
launch clocks, and bit-identical partitions with ABI actions at fixed frames.
The wasm suite checks actual chunked uploads, buffer identity **and byte length**
after init, including the default pool size.

Run `cargo test --release --test sampler sampler_cpu_benchmark -- --nocapture`
for the sampler CPU fixture; `node tests/wasm.mjs` also times the built wasm.
The fixture keeps 32 stereo sampler voices and 32 reading steal tails active at
every measured frame, with eight cutoff lanes, effects and one 4096-float upload
per 128 frames. It includes 128 preview retriggers and one-frame process calls
per block to replenish all tails continuously, plus residual fading. All eight
channel HP/bell stages, both return bells/split widths and independent ducking
are active. Native release and wasm tests assert the **1000 µs** budget. These are
wall-clock stress measurements, not browser AudioWorklet deadline guarantees.

Measured on 14 November 2026, AMD Ryzen 7 9800X3D (x86_64), Rust 1.99.1,
Node 26.8.1, release builds, 48 kHz, 1000 measured blocks:

| Runtime / stress fixture | µs per 128 frames | Share of 2666.67 µs deadline |
| --- | ---: | ---: |
| Native / M7 sampler + M8 | 457.35 | 17.15% |
| Wasm / M7 sampler + M8 | 668.59 | 25.07% |
| Native / M8 stabs, legacy | 452.62 | 16.97% |
| Wasm / M8 stabs, legacy | 492.60 | 18.47% |
| Native / M8 stabs, modern | 451.18 | 16.92% |
| Wasm / M8 stabs, modern | 495.49 | 18.58% |
| Native / M8 stabs, reversals | 478.84 | 17.96% |
| Wasm / M8 stabs, reversals | 539.91 | 20.25% |
| Native / M8 stabs, warm copies | 458.34 | 17.19% |
| Wasm / M8 stabs, warm copies | 500.28 | 18.76% |

M8 regressions include a four-second pre-M8 native reference-render hash,
v2 versus explicit v3 legacy settings on native and wasm, exact bypass after
filter history, analytic complex bell/HP and complementary width responses,
5 ms HP bypass retargeting, independent send/throw ducking, return processing
outside feedback, pre-fader/pre-duck processed delay-to-reverb, every new
eligible lane with arbitrary partitions/live changes/failed loads, versioned
migration and transactionality, and the allocation and CPU gates.

Slice-2 regressions add a pre-slice v3 native reference hash captured before
implementation, canonical reserved-group migration, all-byte B mapping and
lane/live precedence, articulation stream independence and bounds, measured
RT60 and damping corners, independently cloned warm-tail crossfades and
reversals, frozen inactive tanks, exact steady-model output, diffusion
extremes, exact partitions with edits/mid-fade reversals, bounded drift
approximation error, and allocation checks through warm copies at three sample rates.
The wasm suite also checks pre-slice v3 zeros and slice-2 partitions/memory.
`cargo test --release --test slice2 articulated_stab_stress_cpu -- --nocapture`
adds a 32-voice articulated-stab stress case with steal tails, eight lanes and
steady models, continuous model reversals and warm copies every 32 blocks;
both native and wasm assert the 1000 µs budget for each case.
The sampler preserves its Hermite arithmetic and boundary mapping while
skipping wrap/mirror remainders for taps already inside the loop. Rendered
voices borrow instrument records instead of copying them every sample.

Slice-3 regressions add strict peak bounds for squares, DC steps, random float
bit patterns and extreme values, conservative dB rounding, stereo-ratio checks,
anticipatory attack and measured release time constants, exact bypass/delay,
latency latching and acknowledgment, panic/replace clearing, v3 reserved-group
migration and transactional rejection, 60-second feedback runaway, and every
block size 1..128 with interleaved edits/live changes. The counting allocator
covers limiter controls, lanes, loads and panic at 22.05/48/192 kHz. The built
wasm checks latency at four rates, the square-wave ceiling, edit latching,
partition invariance and memory stability.

Run `cargo test --release limiter_ -- --test-threads=1 --nocapture` for limiter
sampler and articulated-stab CPU gates, and `node tests/wasm.mjs` for their wasm
counterparts. These include rapidly changing ceiling/release controls, 32 voices,
steal tails, eight lanes, all mix stages, both plate models, model reversals and
warm copies; the sampler also includes one 4096-float upload per 128 frames.
Each asserts less than 1,000 µs per 128 frames. Measurements are wall-clock
averages over 1,000 groups, not maximum callback times or a browser deadline test.

Limiter enabled, 48 kHz, Ryzen 7 9800X3D, native release / Node 26.8.1 wasm
(14 November 2026, serial run):

| Stress case | Native µs / 128 frames | Wasm µs / 128 frames |
| --- | ---: | ---: |
| Stereo sampler + uploads + retriggers | 525.51 | 724.20 |
| Articulated stabs, legacy plate | 488.73 | 548.09 |
| Articulated stabs, modern plate | 483.59 | 552.98 |
| Articulated stabs, continuous plate reversals | 520.79 | 575.72 |
| Articulated stabs, plate warm copies | 488.55 | 553.94 |

Slice-3 validation: all 124 native tests passed in debug and serial release;
`cargo clippy --all-targets -- -D warnings`, the wasm release build, and
`node tests/wasm.mjs` pass. The import-free wasm artifact is 199,495 bytes.
`src/contract.rs` was consumed unchanged.


No §18.4 deviations were introduced; the tokenless-upload limitation and
unspecified rounding/error cases are recorded in `CONTRACT_ISSUES.md`.

Slice-4 regressions add four model-0 golden hashes captured before the DSP
change, with mixed instruments, retriggers, releases and steals. They check
shared RNG draw counts through steal tails, ignored legacy controls, latched
models and legato state, endpoint spectra, pre-filter RMS at nine colours,
isolated Butterworth responses and crossed corners, bounded smooth motion,
Bernoulli arrival counts and isolated exponential decay. Migration, rejected
loads, edits, model switches, deterministic irregular partitions and zero
allocations are exercised at 22.05, 44.1, 48 and 192 kHz. Existing historical
fixtures now explicitly request legacy atmos where v3 defaults previously
implied it; their reference hashes remain unchanged.

Run `cargo test --release --test noise -- --test-threads=1 --nocapture` for
calibration and the shaped-atmos CPU cases. The built-wasm suite adds the same
four-rate partition/migration checks and memory stability. Its stress fixture
keeps all 32 voices and 32 steal tails on model 1, with maximum motion and
crackle controls, eight cutoff lanes, all mix stages, an enabled limiter with
changing controls, 128 release/retrigger pairs per block, and both plate models,
continuous reversals and warm copies. Each case asserts **under 800 µs per
128 frames**. Worst measured wasm case: **662.56 µs/block** (modern plate),
24.85% of the 48 kHz deadline, Node 26.8.1 on Ryzen 7 9800X3D, 14 November 2026.
This is an average over 1,000 blocks following 100 warm-up blocks, not a maximum
callback-time measurement. The corresponding worst native release case measured
**445.84 µs/block** (continuous plate reversals).

Slice-4 validation: **137 native tests pass in debug and serial release**,
plus Clippy with warnings denied, the release wasm build and `node tests/wasm.mjs`. The regenerated `src/contract.rs` was
consumed unchanged; implementation writes stay within `engine/`.


Slice-5 validation adds **14 native tests**: twelve frozen pre-change hashes
(v1/v2/v3 at 22.05/44.1/48/192 kHz), v3/v4 neutral render identity, v4 zero-group
encode/decode round trips, malformed and reserved-group rejection, all lane
version/interpolation combinations, exact integer impulse timing, independent
cubic interpolation, feedback isolation, continuously warm zero-gain taps,
one shared RNG draw, crossfeed endpoints and mid/side gains, queued targets and
mode latching, the 400 ms glide, sine-retarget step bounds, four-rate partitions
and allocation checks. Existing return-routing tests continue to pass.

The wasm suite adds audible v3/v4 render equality, v4 validation and lane-version
rejection, four-rate automation/edit/mute/mode partitions and memory stability.
Its slice-5 stress run adds two active taps with changing divisions, crossfeed,
mute and time-mode changes to the shaped-atmos fixture: 32 voices plus 32 steal
tails, eight lanes, 128 release/retrigger pairs per block, all mix stages and an
enabled limiter with changing controls. All four plate cases remain below the
**800 µs / 128 frames** gate at 48 kHz:

| Plate case | Wasm warmed mean, µs / 128 frames |
| --- | ---: |
| Legacy | 684.46 |
| Modern | 664.97 |
| Continuous reversals | **713.33** |
| Warm copies | 649.24 |

Measured 14 November 2026 on AMD Ryzen 7 9800X3D, Rust 1.99.1 release wasm,
Node 26.8.1: 100 warm-up blocks followed by 1,000 measured blocks per case.
The worst mean is 26.75% of the 48 kHz callback deadline; this measures a mean,
not a maximum callback time. The import-free wasm artifact is 224,681 bytes.

Slice-5 validation: **151 native tests pass** in debug and serial release
(**14 added**, all 137 existing tests retained), plus Clippy with warnings denied,
the release wasm build and `node tests/wasm.mjs`. All twelve newly frozen
pre-change hashes remain unchanged. The regenerated `src/contract.rs` was
consumed without edits; ABI version remains 2.


M8 slice 6 adds stereo-linked glue compression after master gain and before
master drive, output trim and the limiter. The stereo bus retains the previous
sum evaluation order. Settled bypass returns the incoming samples bit-for-bit;
all sixteen pre-slice v1–v4 reference hashes at 22.05/44.1/48/192 kHz are frozen
in `tests/glue.rs` and remain unchanged.

| Global index | Parameter | Range | Default / legacy |
| --- | --- | --- | --- |
| 49 | `glueEnabled` | 0 or 1 | 0 |
| 50 | `glueThresholdDb` | −30–0 dB | −12 |
| 51 | `glueRatio` | 1–4 | 2 |
| 52 | `glueAttackMs` | 5–100 ms | 30 |
| 53 | `glueReleaseMs` | 50–1000 ms | 200 |
| 55 | `glueDetectorHpHz` | 20–300 Hz | 90 |

All six glue parameters are `since = 5`; slice 7 assigns slot 54 to
`driveOversampling` (`since = 6`). M8 accepted blob versions 1–6 without changing ABI 2/status 3; M9 adds the layout and ABI changes documented above. Older files ignore
the glue slots and receive legacy values, including glue off. The existing
reserved-zero group migrations still apply only through v3. V5 validates every
actual parameter: zero enable/threshold and an all-zero tap group round-trip,
but an all-zero glue group is invalid because ratio/times/HP have positive
minima. Enabled has no lanes. The other five controls support linear lanes and
20 ms parameter smoothing; attack/release/HP use exponential normalized curves.
Older-version lanes targeting glue are rejected transactionally.

The detector has independent L/R Butterworth HP histories with shared
coefficients and Q = 1/√2. Its stereo mean-square power is averaged with a
10 ms time constant, then converted to dB with a 1e−12 floor. A settled
full-scale passband sine reads −3.01 dB on both channels or −6.02 dB on one;
the HP corner lowers either reading another 3.01 dB. The 6 dB quadratic knee
computes reduction without makeup gain. Attack and release smooth reduction
in dB using the specified 63.2% time constants, with a shared stereo gain.

Detector, envelope and wet ramp advance every sample, even while bypassed.
Coefficient refreshes occur only on the absolute 16-frame grid, including
when edits mark other stages dirty. Enable changes use a linear
`ceil(0.010 * sampleRate)`-frame ramp from the current wet value to the new
endpoint. Panic and replace clear histories and settle wet at the current/new
enable value; edits retain state. Non-finite input/detector arithmetic is rejected
before history writes and invokes output recovery, which also clears glue.
Detector power and histories use f64 to keep extreme finite f32 inputs safe;
denormals are flushed and all storage is fixed-size. Both initialization entry
points accept host rates of 22.05–192 kHz; the contract's 8 kHz minimum applies
only to sample uploads.

Slice-6 regression coverage includes frozen renders, v5 round-trips and binary
validation, lane eligibility/version rules, digital HP response (0.1 dB), static
curves including knee boundaries and ratios 1/4 (0.25 dB), mono/asymmetric/
antiphase linking, injected reduction time constants, exact ramp lengths and
rapid reversals, warm exact bypass, master-chain placement, recovery, lifecycle,
zero allocations and bit-identical edits/lanes/resets across partitions at
22.05/48/192 kHz. The wasm suite checks v5 validation, legacy bypass, those three
partition rates and unchanged memory identity/size.

The slice-6 CPU fixture extends the existing warmed wasm stress test with glue
and moving enable, threshold, ratio, attack, release and detector HP controls.
It retains 32 shaped-atmos voices plus 32 steal tails, eight lanes, 128
release/retrigger pairs per block, all mix stages, active delay taps and limiter
controls, and all four plate cases. The gate is **under 800 µs per 128 frames**
at 48 kHz, measured over 1,000 blocks after 100 warm-up blocks per case.

Slice-6 native validation: **169 tests pass** (**18 added**, all 151 existing
tests retained), including zero-allocation checks and the sixteen frozen
pre-change hashes. Clippy passes with warnings denied. The regenerated
`src/contract.rs` is consumed unchanged; implementation changes stay in `engine/`.

Slice-6 release wasm build and `node tests/wasm.mjs` pass. Measured on
14 November 2026, AMD Ryzen 7 9800X3D, Rust 1.99.1, Node 26.8.1:

| Plate case, glue and all controls moving | Wasm warmed mean, µs / 128 frames |
| --- | ---: |
| Legacy | 638.21 |
| Modern | 638.93 |
| Continuous reversals | **673.09** |
| Warm copies | 650.20 |

The worst mean is 25.24% of the 48 kHz callback deadline and passes the
**800 µs** gate. These are warmed wall-clock means, not maximum callback times.
The import-free wasm artifact is 231,134 bytes. An earlier run hit an existing
articulated-stab timing gate during high host load; the complete final run
passes every existing and new CPU gate without changing their limits.

M9 slice 2 expands every channel path to sixteen while retaining 32 musical
voices, the 256-event queue, eight lanes per pattern and sixteen instrument
slots. Commands run in ascending channel order, fx1 then fx2; later global
commands win. Queue overflow still drops the newly submitted event and sets
its accumulated flag. Playback keeps the existing no-chase behavior.

Channels 0–7 retain the original shared RNG draw order. Channels 8–15 use a
separate stream seeded with `song.seed ^ 0xa511e9b3`, for their LFO endpoints,
voice noise and steal tails. Both streams reset at the existing transport and
replace boundaries. The six genuine pre-change blobs and three-second PCM
renders in [tests/fixtures/m9](tests/fixtures/m9/PROVENANCE.txt) remain
bit-identical, as do the older multi-rate golden hashes. Migrating each frozen
song to v7 with empty upper channels also reproduces every PCM bit.

An idle strip skips audio arithmetic only with zero dry and throw inputs and
zero HP, filter, EQ and drive histories. A full ring of zero writes proves that
the oversampler histories are zero; its ring position still advances when
skipped. Parameter smoothing, LFO phases, both RNG streams, HP crossfades and
coefficient updates retain their normal timing. Neither mute nor voice count
qualifies a strip for skipping. The equality test disables skipping in a
reference engine and compares sample bits, status, RNG state and FIR state
through silence, lanes, live moves, reactivation, mute, oversampling and detached
sampler tails at 22.05/48/192 kHz.

All additional storage is reserved during init. The enlarged sampler residual
ring uses a fixed 384-frame allocation to avoid large native stack temporaries;
allocation failure follows the existing fallible-init path. No render, load,
preview, reset or sample operation allocates or grows wasm memory. Tests cover
v7 → legacy → v7 bank reuse, every legacy duck-source lane quantization value,
upper-channel binary round trips and inherited instruments, invalid headers and
lane bounds, the maximum v7 blob, capacity + 1 without a buffer write, all sixteen
meters/trigger bits and acknowledgement, partitions, overflow and allocation counts.

M9 wasm validation on 15 November 2026, Ryzen 7 9800X3D, Rust 1.99.1,
Node 26.8.1, 48 kHz: each CPU case uses 100 warm-up groups followed by 1,000
measured groups of 128 one-frame calls. The sixteen-channel case keeps 32 voices
and 32 steal tails, eight upper-channel cutoff lanes, notes on all channels,
moving channel/master drives, glue, taps and limiter controls, and 128 preview
release/retrigger pairs per group.

| Sixteen-channel plate case | Warmed mean, µs / 128 frames |
| --- | ---: |
| Legacy | 850.68 |
| Modern | 875.96 |
| Continuous reversals | **886.17** |
| Warm copies | 869.72 |

All cases pass the **900 µs** gate; the worst mean uses 33.23% of the 48 kHz
callback duration. Existing warmed 800 µs gates also pass: shaped noise 662.12,
taps 756.09, glue 734.39 µs. Existing oversampling cases pass their 900 µs gate:
moving drives 803.58, zero drives 753.55, silence 201.81 µs. These are wall-clock
means, not maximum callback times. The import-free wasm artifact is 239,885 bytes.

At 48 kHz, initialized wasm memory is **6,225,920 bytes** without a sample pool
(previously 4,915,200), or **73,334,784 bytes** with the default 16,777,216-float
pool (previously 72,024,064). Both increase by **1,310,720 bytes / 1.25 MiB**.
The two maximum cell banks account for 786,432 additional bytes and the upload
buffer for 524,288. The wasm suite verifies unchanged memory identity, length
and exported pointers after loads, rendering and sample operations.

The engine has no JSON, macro-end, MIDI or grid representation. The §20.6 web
migration, macro/MIDI/UI tests and browser smoke changes belong to the web/tools
owner and are outside this engine implementation. No engine requirement was
relaxed and no CPU gate was changed. The regenerated contract is consumed
unchanged.

M9 validation: **197 native tests pass** (184 retained, 13 added), plus
`cargo clippy --all-targets -- -D warnings`, the release wasm build, and the
complete `node tests/wasm.mjs` suite including every CPU case. Frozen fixture
checksums and all legacy render comparisons pass.

M9 slice 4 implements the frozen §20.10 song lanes. V8 requires a four-byte
suffix after the pattern lanes (`u16 count`, zero `u16 reserved`), followed by
up to eight variable-length records. Each record contains `u16 target`,
`u8 interpolation`, zero `u8 reserved`, `u16 pointCount`, zero `u16 reserved`,
then up to 4096 packed `(u16 position, u16 value)` pairs. There is no padding.
Positions are strictly increasing and less than `orderLength * 64`; values are
0–65534. Song targets must be unique, automatable global/channel IDs; the unused
sentinel is forbidden. Enum lanes accept only step interpolation. Empty lanes
are valid. All counts, reserved fields, targets, interpolation, positions and
values are checked; invalid lane data returns `badLane`. Truncation, mismatched
header length and trailing bytes return `badLength`. Rejected loads preserve the
active bank, transport and automation. Every legacy load clears song-lane metadata
in the reused bank. ABI 3, status 4, exports and upload capacity are unchanged.

Each scheduled row freezes its arrangement position and eight value-only song
segments. One bounded upper-bound binary search per lane finds its predecessor
and successor; there is no point-table search during rendering. Both banks reserve
131072 bytes of packed points at initialization (262144 bytes total), through the
existing fallible allocation path. `Row` is borrowed on ordinary samples; full
snapshot moves happen at row transitions, not per sample. Lane evaluation does
not set `dirty`; the absolute 16-frame coefficient grid stays intact.

Song values apply before pattern values every sample. An armed pattern lane masks
the song lane, whose absolute position continues advancing and resumes when that
pattern lane disarms. Each scope maintains its own target-based arming through slot compaction.
Set commands and cutoff `L` disarm both scopes; only each scope's next explicit
point can re-arm it. An explicit cutoff point in either scope stops a slide.
At row start, song lanes precede pattern lanes, then channels 0–15 in fx1/fx2
order, then tick-zero slides. Live overrides mask continuing automation; base
edits cancel both scopes immediately. Removal, retargeting and emptying take
effect at the first unscheduled row, preserving held values.

`dt_play` never chases points; `dt_play_chased` implements the opt-in behavior
documented below. Ordinary forward pattern transitions preserve
song arming. Arrangement wrap and every Loop-pattern row-63-to-0 transition
cancel it before destination-row points, holding the last values. Loop decisions
are frozen when a destination row is scheduled, so toggles affect only unscheduled
rows. Segments never interpolate cyclically. Stop/panic hold sequenced values;
play clears sequence state; replace also clears live overrides.

The pre-change capture in [tests/fixtures/song-lanes](tests/fixtures/song-lanes/PROVENANCE.txt)
re-rendered v1–v6 and verified exact equality with the existing immutable PCM
fixtures, then captured a v7 sixteen-channel render. All seven remain bit-identical,
as do their migrations to v8 without song lanes. New regressions cover every
suffix rejection, all target/interpolation combinations, the maximum blob, both
banks' reuse, exact per-sample values through forward/repeated pattern boundaries,
PCM partitions 1/37/128 at 22.05/48/192 kHz, precedence, slides, no chase, loops,
edits, lifecycle, allocations and the coefficient grid.

The CPU follow-up prepares parameter curve constants, rounded row boundaries and
segment offsets/spans once at row start, preserving the original f32 endpoint
subtraction and f64 interpolation/division order. An active-lane bit mask skips unarmed lanes
and song lanes hidden by a pattern lane. Masking needs no hidden mutable ramp
state: unmasking evaluates the original segment at the current absolute frame.
Live-masked sequence values still update, so clearing a live override between
process calls immediately reveals the correct value.

At row start, the engine also groups lanes with bit-identical interpolation
inputs and curve constants. Each shared value is calculated once per sample
and applied independently to its active targets. This removes
duplicate exponential curve evaluations in linked channel ramps; it does not
approximate curves, accumulate ramp increments or share parameter smoothing.
Distinct ramps retain their own evaluations. The existing borrowed `Row` path
already avoided per-sample snapshot copies. Row transitions now use a separate
cold function so their temporary snapshots do not enlarge the ordinary process
stack frame. The clock caches row/tick deadlines using the same absolute,
ceil-rounded formulas, recomputing only when the row or tick changes.

The wasm CPU fixture now uses **16 distinct ramps**: eight moving pattern
ramps and eight song ramps, with all eight song tables filled to 4096 points.
One variant keeps all sixteen exponential cutoff curves; another combines
exponential, linear and bipolar curves on different targets. Every lane has
its own disjoint normalized endpoint band and slope. The suite decodes and
asserts the targets, curves, endpoints, interpolation modes and full tables
before timing, so these cases cannot collapse through `same_value_masks`.
The prior linked fixture's 845.76 µs result represented only two exponential
value evaluations per sample and did not establish the distinct-ramp budget.

Both variants retain the complete sixteen-channel DSP stress: 32 voices plus
32 steal tails, moving LFOs and oversampled drives, limiter, glue, delay taps,
plate switching and 128 retriggers per measured group. Each plate case uses
100 warm-up groups followed by 1000 measured groups of 128 one-frame calls.
The gate remains **900 µs**; the optimization target remains **850 µs**.
These wall-clock means are sensitive to host load and are not maximum callback
times. No frozen PCM fixtures or CPU thresholds were changed.

The additional optimizations preserve the original arithmetic:

- The atmos colour bank interleaves independent left/right calculations, loading
  their shared coefficients together while retaining each channel's sum order.
- EQ and voice pitch/envelope coefficients reuse results only when all their
  input bits match. Instrument parameters still refresh on the original grid,
  and all oscillator, envelope, filter and random state continues to advance.
- Exponential LFO normalization caches only the fixed parameter-range logarithm;
  sample-dependent logarithms, divisions and exponentials retain their order.
- Parameter smoothing skips clamps whose bounds are infinite. Finite ramps and
  settling behavior are unchanged, including signed-zero results.
- Steal-tail fade factors use the original f32 divisions, calculated once at
  initialization for the sample rate instead of for every detached tail.

Distinct-ramp measurements on 15 November 2026, Ryzen 7 9800X3D, Rust 1.99.1,
Node 26.8.1 (µs per 128 frames):

| Ramps / plate case | Before further optimization | Optimized |
| --- | ---: | ---: |
| Exponential / legacy | 862.06 | 815.96 |
| Exponential / modern | 869.94 | 819.92 |
| Exponential / continuous reversals | **891.16** | **841.33** |
| Exponential / warm copies | 872.86 | 821.17 |
| Mixed curves / legacy | 849.13 | 802.14 |
| Mixed curves / modern | 849.93 | 804.26 |
| Mixed curves / continuous reversals | 874.91 | 830.91 |
| Mixed curves / warm copies | 857.35 | 809.08 |

The before run uses the new distinct fixtures with the saved engine from before
these further optimizations. Optimized figures are the higher per-case means
from two complete wasm runs, whose worst cases were **841.33** and **841.21 µs**.
Both ran without concurrent native validation. The worst mean improves by
**49.83 µs**, meets the **850 µs target**, and leaves **58.67 µs** below the
unchanged **900 µs gate**. The retained sixteen-channel case peaks at 761.90 µs;
all 43 wasm CPU cases pass their existing 800/900/1000 µs gates.

Validation: **221 native tests pass** (217 retained, four added),
`cargo clippy --all-targets -- -D warnings` passes, the release wasm build passes,
and both complete `node tests/wasm.mjs` runs pass. An additional release run of
the library, sixteen-channel and song-lane suites passes all **109 tests**.
All frozen renders and partition checks remain bit-identical. The first complete
wasm run also verifies all twelve before/after PCM/status cases against the
saved pre-optimization build. The import-free wasm is **263218 bytes**
(previously 248788).

The four new native differential tests compare stereo colour processing with
the original independent channels, cached coefficients with unconditional
recalculation, and prepared LFO normalization/smoothing with the original
arithmetic. Existing frozen v1–v7 renders, empty-v8 migrations and partition
checks remain the output oracles.

The wasm suite also runs twelve PCM/status partition comparisons covering
shared, distinct, mixed and masked ramps at 22.05/48/192 kHz, with retriggers,
LFO changes, live overrides, edits, pattern/order transitions and transport
resets. A saved pre-optimization wasm can be supplied as an additional oracle:

```sh
DT_REFERENCE_WASM=target/distinct-ramp-validation/before.wasm node tests/wasm.mjs
```

That path is a local validation artifact, not a regenerated frozen fixture.
Each render set covers **1179504 frames**; both PCM bytes and every captured
status word must match. The contract is unchanged, and this follow-up is
confined to `engine/`.

Maximum-blob upload copy, decode and combined load times remain separately
measured over 1000 iterations after 50 warm loads. Memory identity, size and
exported pointers are checked through maximum loads and rendering; sampler
operations also retain memory identity. Higher warmed means from the two final
runs are **13.55 µs copy**, **208.01 µs decode**, and **221.94 µs combined** for
the **991876-byte maximum blob**. At that validation the native `Row` was 776 bytes; slice 5 adds an eight-byte
frame translation, making it 784 bytes.

Initialized wasm memory at 48 kHz is **6553600 bytes without a sample pool**,
**6619136 bytes with a 4096-float pool**, and **73662464 bytes with the default
16777216-float pool**. The caches and fade factors increase rounded memory by
one 65536-byte page versus the previous build. Both banks' packed song points
still account for 256 KiB. Loads, edits, processing, transport resets and sample
operations allocate nothing after init and do not grow wasm memory.


M9 slice 5 implements PLAN §20.13 through
`dt_play_chased(order_index: u32, row: u32, generation: u32) -> i32`.
Slice 5 introduced ABI **4**, status **5**, **48 words**, blob **8**; slice 6
uses ABI **5** / status **6** with the same blob version and status length.
The following control-only behavior describes `preroll_rows = 0`. `dt_play` retains its unchased behavior and existing rendering path.
The new entry point returns 0 on success, `notInitialised` before init,
`badOrderRef` for an invalid order, or `badCell` for a row outside 0–63.
Invalid requests set the persistent chase error and leave the current request
or transport intact. Generations are opaque u32 tokens; each successful request
replaces the previous request, including across token wrap.

| Status word | Meaning |
| --- | --- |
| 40 | Chase state: 0 idle, 1 preparing, 2 launched |
| 41 | Request generation |
| 42–43 | Destination order index and row |
| 44–45 | Actual launch frame low/high halves; valid in state 2 |
| 46 | Last chase error, signed i32; successful requests clear it |
| 47 | Preroll rows remaining (status 6); zero for control-only chase |

All eight words survive acknowledgement. During preparation `playing` is zero.
Each valid `process(1..128)` call replays at most 256 prefix rows, advances the
host frame counter, writes silence, and skips the entire DSP graph. Even an
empty prefix has a silent preparation call. The call after completion launches;
8191 skipped rows require exactly 32 preparation calls plus one launch call.
At 128 frames and 48 kHz, preparation spans 85.33 ms; the launch bound is
100 ms, including request-arrival jitter and launch execution.
A successful edit restarts from the latest bank, retaining generation and row and
clamping the order to the new list. It preserves the inheritance defaults captured
at the original request. Replace, Stop, Panic and a valid ordinary Play cancel
preparation; rejected loads and invalid process calls do not advance or restart it.
Loop toggles during preparation affect launch lookahead only.

The replay applies boundary cancellation, begins song then pattern lanes, samples
lanes at the first sample, executes channels 0–15 with fx1 before fx2, applies
tick-zero and later slides, and samples surviving lanes at the last rendered
sample. Failed probabilities and conditions still apply commands and inheritance.
Slides repeat the original f32 multiplication for every tick. Cumulative f64 row
starts stay on the reference song clock after launch: an integer translation is
applied **after** ceil rounding, including row/tick deadlines and note events.
This preserves boundary rounding even when the host frame is far from the
virtual prefix clock.

Prefix reservation counts and instrument inheritance are retained; prefix voices
and events are discarded. Destination and lookahead reservations run once, with
the current Loop setting. Negative-micro destination notes clamp at launch.
Both RNG streams, LFOs, voices, seeds and all filter, EQ, oversampler, delay,
reverb, duck, glue and limiter histories reset at launch. Preparation never
advances them. After destination lanes, commands and tick-zero slides, each
smoother takes its resolved target before the first audio sample. The main delay
head also settles at the resolved division, discarding any previous glide or
crossfade; cleared tap heads settle on their first configuration. The live layer
is never copied back from a snapshot, so writes during preparation survive;
clearing an override reveals the chased sequence immediately.

Preparation uses monotone lane cursors, immutable command-byte/slide tables,
and direct target cancellation masks. It omits cross-lane value grouping during
the prefix and rebuilds ordinary groups at launch. An additional fallibly allocated
64 KiB table memoizes exponential powers using both complete f32 input bit patterns.
Cache collisions compute the original `powf`; no quantization or approximation is
used. The cache contains pure arithmetic results and can safely survive requests
and loads. All preparation, restart, cancellation and launch storage is reserved
at init; these operations allocate nothing and do not grow wasm memory.

The added tests compare every parameter's base, sequenced and resolved values,
all channel instruments, both scopes' arming and segments, slides, and reservation
counts at 48 reference points across 22.05/48/192 kHz and ticks 1/16. Additional
cases cover failed conditions/probabilities, all sixteen channels, `[A, B, A]`,
Loop-on requests, wrapping lookahead, fractional BPM/swing, masked ramps,
command cancellation, live release, captured inheritance defaults, long-prefix
rounding, negative microtiming, edit/cancel races, status persistence and zero
allocations. A deterministic full-audio retrigger oracle resets the excluded
histories at the reference point and compares every launched sample bit.

The separate wasm peak test uses maximum-size v8 blobs, full song tables,
sixteen exponential lanes, sixteen ticks and commands/inheritance on every channel.
It checks dense points, sparse pattern ramps, slides, and unique point values.
Ten requests per fixture contribute all 32 individual preparation times to
the measured maximum. It also measures total computation and a conservative
48 kHz callback launch bound, including up to one callback of request-arrival
jitter. No outliers are discarded and the 900 µs peak gate is distinct from
all existing warmed-mean render gates.

```sh
node tests/chase-wasm.mjs
# Reference CPU measurement with wasm compilation completed before callbacks:
node --no-liftoff --no-wasm-lazy-compilation tests/chase-wasm.mjs
```

The complete `tests/wasm.mjs` suite also runs these checks after its existing
render tests. For an additional unchased v8 oracle, its existing
`DT_REFERENCE_WASM` option can point at the pre-change engine rebuilt with the
regenerated contract; the twelve PCM/status comparisons include 1179504 frames
per render set. Frozen PCM artifacts are never regenerated.

Initial slice-5 validation on 15 November 2026: **238 native tests pass (17 added)**,
including frozen renders, bit-exact controls, retrigger audio through delay echoes,
and allocation checks. `cargo fmt --check`, Clippy with `-D warnings`, and the
release wasm build pass. All twelve independently run unchased v8 PCM/status
comparisons against the pre-change engine pass, as do their block partitions.
The import-free artifact is **270553 bytes**. Initialized wasm memory is
**6619136 bytes** with no sample pool, **6684672 bytes** with 4096 floats,
and **73728000 bytes** with the default pool: one additional 65536-byte page.

The 256-row follow-up on 15 November 2026 passes all **238 native tests**,
`cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and
`cargo build --release --target wasm32-unknown-unknown`. The wasm remains
**270553 bytes**. The only runtime change is the prefix budget literal;
`src/contract.rs` is untouched. Tests assert each 256-row advance, completion
at 8191 rows after exactly 32 preparation calls, and next-call launch. Existing
bit-exact control, audio, frozen-render and allocation checks pass.

On the Ryzen 7 9800X3D, Rust 1.99.1 and Node 26.8.1, the standalone reference
run completed wasm compilation before callbacks using the flags above.
All **1280 individual preparation calls** (four fixtures × ten requests ×
32 calls), including the first request and cache misses, contribute to these
maxima. Host load averages sampled during validation were about 8–11 on
16 cores; timings are noisy and no outliers are discarded.

| Prefix fixture | Preparation peak (µs) | Launch peak (µs) | Tight-loop total (ms) | Conservative launch bound (ms) |
| --- | ---: | ---: | ---: | ---: |
| Dense | 192.70 | 379.70 | 4.52 | 88.38 |
| Sparse | 248.04 | 391.15 | 6.48 | 88.39 |
| Slides | 327.04 | 269.74 | 7.93 | 88.27 |
| Unique values | **443.31** | **425.81** | **10.49** | **88.43** |

The launch bound includes 33 128-frame callback periods at 48 kHz
(request-arrival jitter, 32 preparation calls and the next-call launch),
any measured preparation overruns, and launch-call execution. The base is
88 ms. This compiled run passes both the **100 ms** latency and **900 µs**
preparation peak gates, as well as ABI/status, races, silence and memory identity.

A fresh default Node runtime on the same binary measured:

| Prefix fixture | Preparation peak (µs) | Launch peak (µs) | Tight-loop total (ms) | Conservative launch bound (ms) |
| --- | ---: | ---: | ---: | ---: |
| Dense | **990.77** | **818.24** | 6.74 | **88.82** |
| Sparse | 270.70 | 371.90 | 5.96 | 88.37 |
| Slides | 320.40 | 235.14 | 7.68 | 88.24 |
| Unique values | 464.45 | 401.82 | **11.82** | 88.40 |

The default run fails the unchanged 900 µs preparation gate on the dense fixture;
all four latency bounds remain below 100 ms. These loaded-host measurements
are reported without retries or filtering. The acceptance basis for this
follow-up is the exact halving of maximum per-call prefix work from 512 to
256 rows, with row arithmetic and replay order unchanged. The earlier compiled
peak was 854.43 µs; the new compiled peak is 443.31 µs, but this is not a
controlled timing comparison.

The full render wasm suite and the separate before/after wasm PCM/status oracle
were not rerun for this budget-only follow-up. The earlier full-suite attempts
failed unchanged render timing gates under load; that limitation remains.


M9 slice 6 implements the frozen PLAN §20.16 through
`dt_play_chased_preroll(order_index: u32, row: u32, generation: u32, preroll_rows: u32) -> i32`.
It consumes the regenerated ABI **5** / status **6** contract without modifying
`src/contract.rs`. Blob version remains **8**. The error and generation rules
match `dt_play_chased`. The latter delegates to `preroll_rows = 0`, retaining
slice 5's silent preparation callback and host-frame-based seeds. Browser
preferences pass 0, 16 or 32 rows; the engine accepts any u32 row count and
saturates the window at the song start.

With `D = order_index * 64 + row`, the window begins at
`S = D.saturating_sub(preroll_rows)`. Control replay covers `[0, S)` in batches
of at most 256 rows. Full audio rendering covers `[S, D)`. At S, initialization
clears all audio histories and both RNG streams/LFOs, reserves and schedules S
and its lookahead once, clocks lanes/commands/ticks, and settles parameters and
the main tape time. Every preroll sample then traverses the ordinary graph,
including voices, automation, dynamics, both oversamplers and the limiter.
Only the final output is discarded. Loop pattern is ignored throughout
preparation; it applies when D clocks and schedules its successor. Destination
notes with negative microtiming therefore already sound during preroll.

A private clock starts at `ceil(S.start)` on the original cumulative f64 song
clock. Song frame zero is its seed and 16-frame coefficient-grid origin;
callback count, host frame origin and callback partition never change it.
At launch, an integer mapping converts source row-start timestamps to host
frames. Scheduling, voice seeds and coefficient updates keep using the private
clock after launch. The queue, reservations, fractional timing, RNGs, filters,
voices, delay, reverb and dynamics carry through D without another reset,
settle, seed or scheduling pass. Ordinary D clock processing still applies its
commands and schedules its next row.

Rendering stops before D's first sample, including when D falls inside a
128-frame block. The rest of that callback is silent; the next callback opens
the output gate. `playing = 0` and `chaseState = 1` persist until that launch.
Hidden triggers, channel/master peaks and voice counts are suppressed.
Status word **47**, `status::CHASE_PREROLL_REMAINING`, counts rows still to
render, including a partly rendered row; it is zero during control replay,
when ready for launch, after launch and on cancellation. All chase words
survive acknowledgment. With a nonzero preroll request at D=0, initialization
and launch happen in the first process callback because the window is empty.

`chaseLaunchFrame` remains the host frame at which source row D enters the
engine. A warmed limiter/oversampler can output pre-D material immediately.
A host must keep `heardPosition()`/recording null during preparation and until
`hostFrame - outputLatencyFrames >= chaseLaunchFrame`; adding latency to the
launch status would subtract it twice. Opening onto a nonzero waveform may
still click: the exact-sample oracle verifies that launch adds no DSP reset or
extra transition to the continuous reference waveform.

The first **32 audio-preparation callbacks** render at most **1 × 128** frames
to allow wasm tier-up. Subsequent callbacks render at most **2 × 128** frames
at 48 kHz and below; above 48 kHz the budget stays **1 × 128**. Every new
preparation or edit/sample restart resets the warm-up count. Control-prefix
callbacks do not warm the DSP or consume that count. This limit is per call,
including calls requesting fewer than 128 output frames. Prefix work and audio
work use separate callbacks, so a prefix completion cannot add a full replay
batch to a full DSP batch. At 112 BPM, 48 kHz and 128-frame host callbacks,
16/32 rows take about **1.11/2.19 seconds** plus control replay and the launch
callback. The 32 warm-up callbacks occupy **85.333 ms**, replacing 16 K=2
callbacks for a net increase of **42.667 ms**. At 96 kHz, K=1 still means about
2.14/4.29 seconds. The callback CPU gate remains **75%** of its 128-frame
quantum: **2 ms at 48 kHz, 1 ms at 96 kHz**, measured with warmed code on an idle
machine. External load and unfinished compilation can cause a silent quantum
to overrun; the private render clock and resulting audio are unchanged.

A successful edit during either preparation phase discards old audio,
clamps the destination, recomputes S and replays the new bank, retaining the
request generation, preroll row count, captured inheritance defaults and live
overrides. Live writes and releases during audio preroll follow normal
smoothing and lane behavior. Successful sample allocation/replacement, commit
or free restarts preparation; rejected operations do not. Stop, Panic,
replace, a newer valid chase request and a valid ordinary Play cancel and
clear hidden audio, including delay, reverb and dynamics. Panic avoids clearing
the same hidden histories twice. All storage is reserved at initialization.

Slice-6 validation adds a sample-clock control reference independent of the
row-skipping chase, followed by one-sample DSP rendering through S and D.
It checks sample-for-sample equality across both K values, partitions 1/37/128,
fractional BPM/swing, clamped windows, pattern/repeated-pattern boundaries,
Loop-on requests, negative microtiming, seeded voices, both output-latency
stages, a large unrelated host origin, and live writes/releases. A one-sample
sampler impulse thrown into delay checks the echo's analytically derived frame
and level after D, with exact silence for P=0. Other tests cover the mid-block
stop, source/listener timing, remaining rows, every cancellation both running
and ready, edit clamping/restarts, sample restarts, invalid requests and zero
allocations including loads and sample uploads. Pre-existing frozen renders
are unchanged. Twelve new SHA-256 fixtures captured from the untouched ABI-4
wasm binary compare PCM and all unchanged status words against both entry
points with P=0 (24 comparisons); see `tests/fixtures/preroll/PROVENANCE.txt`.

`node tests/preroll-wasm.mjs` runs those frozen comparisons and the new callback
peak/per-bar gates. It is also called by `tests/wasm.mjs`. The timing fixture
uses 16 audible strips, full song-lane tables, delay/reverb, glue, limiter and
oversampling, and includes request, reset, upload, edit, cancellation, status
and launch costs. Each rate/window case first completes an untimed preroll
through launch in the **same wasm instance**, then stops and reloads the fixture
before measuring. This follows the other CPU benchmarks' warm-up policy; the
engine still starts each measured request at K=1. It reports all measured peaks
without discarding outliers, plus load averages and logical CPU count. The
thresholds are unchanged and remain assertions even on a loaded host.

Validation of the warm-up follow-up on 15 November 2026 (Node 26.8.1):
**251 native tests pass**, including **13 preroll tests** and the allocation
counter. The independent sample oracle still matches PCM bit for bit and now
checks the exact K schedule. A new regression covers the first 32 audio calls,
the 33rd-call transition, restart behavior, host partitions 1/37/128, and sample
rates 22050/48000/48001/96000 Hz. `cargo fmt --check`,
`cargo clippy --all-targets -- -D warnings` and
`cargo build --release --target wasm32-unknown-unknown` pass.

The three wasm suites were run serially after native tests and compilation:

| Suite | Result |
| --- | --- |
| `node tests/wasm.mjs` | Fails the existing song-lane warmed-mean CPU gate: **920.84 µs**, limit **900 µs**; stops before its chase/preroll checks. |
| `node tests/chase-wasm.mjs` | Passes; worst control-preparation peak **743.41 µs**, worst launch **1137.11 µs**, maximum callback launch bound **89.14 ms**. |
| `node tests/preroll-wasm.mjs` | Passes all four warmed peak gates, preparation counts, and **24 frozen P=0 PCM/status SHA-256 comparisons**. |

The full wasm suite started at load averages **9.40 / 8.75 / 7.12** and ended
at **8.88 / 8.72 / 7.19**. Standalone preroll measurements started at
**8.88 / 8.72 / 7.19** and ended at **9.05 / 8.76 / 7.21**, on **16 logical
CPUs** (1/5/15-minute averages). This host was not idle; these results do not
establish an idle-machine peak guarantee or isolate the cause of the full
suite's failure. No thresholds were relaxed or measured outliers discarded.

| Sample rate | Bars | Preparation callbacks | Preparation time | Warmed callback peak | Peak gate |
| --- | ---: | ---: | ---: | ---: | ---: |
| 48 kHz | 1 | 419 | 1117.333 ms | 1406.66 µs | 2000 µs |
| 48 kHz | 2 | 821 | 2189.333 ms | 1344.20 µs | 2000 µs |
| 96 kHz | 1 | 1609 | 2145.333 ms | 984.09 µs | 1000 µs |
| 96 kHz | 2 | 3216 | 4288.000 ms | 720.67 µs | 1000 µs |

Preparation durations use the host callback clock at 112 BPM, including one
control-prefix callback, with launch on the following callback. At 48 kHz,
the previous 403 / 805 callbacks become 419 / 821: 32 K=1 warm-up callbacks
replace 16 K=2 callbacks, adding **16 callbacks / 42.667 ms** overall. The
warm-up phase itself occupies **32 × 2.667 ms = 85.333 ms**. At 96 kHz the
callback counts and durations are unchanged. These are not tight-loop CPU
times; host scheduling can add wall-clock delay. Logs are under
`target/preroll-followup/`.

M10 slice 1 implements PLAN §21.1 with the frozen §21.2 amendments. Blob v9
uses the existing record sizes and ABI/status. Versions 1–9 are accepted.
Pattern `lfoTarget` lanes in v1–v8 and song lanes in v8 decode their old 0–3
quantization and re-encode it for 0–5; empty points remain empty. Both lane
scopes reject targets newer than their blob version.

Sub parameters 11–14 and stab parameters 22–25 are `pitchStart`, `pitchEnd`,
`pitchHold` and `pitchTime`. They latch at trigger. At sample age n, the
semitone offset is start through hold, then
`end + (start − end) * exp(−(n/sr − hold)/time)`. E scales neither hold nor
time. Ordinary sub legato and N retain the envelope; fresh triggers and
ratchets restart it. The offset follows base glide, and modulation uses the
uncapped base pitch before the final oscillator-increment cap of 0.45.
Neutral modulation retains the legacy oscillator arithmetic.

Nxx maps active held voices with the same channel, instrument slot and preview
domain. Sub slides override its ordinary glide. Stab voices map by current
unmodulated pitch, then allocation order; unmatched old voices release and
extra notes start fresh. Slides are linear in semitones over max(xx,1) launching
row ticks, frozen after swing, with an exact endpoint and continuous retargeting.
Mapped voices retain oscillator, filter, envelope, pitch-envelope and pan state,
plus their envelope scale. They adopt the new hit group and throw. An explicit
volume targets squared tracker gain through a 20 ms one-pole; empty volume
retains the current target. Probability, conditions, microtiming, D, X and G
retain their normal scheduling; the second N wins. Empty cells ignore N,
note-off releases, and unsupported instrument types play normally.

Rim parameters 12–14 add body level, exponential decay and a fixed-Hz
12 dB/oct Butterworth high-pass capped at 0.45 of sample rate. The body reuses
the existing white-noise draw, joins the resonators before the common envelope,
and caches HP coefficients. Its isolated unity-gain calibration is tested by
subtracting an otherwise identical body-off render, preserving the resonator
branch and random stream. Seed 1, MIDI 60 and 48 kHz measure **−9.994 dBFS**.

Channel parameter 20 selects sync off or beat lengths 0.25/0.5/0.75/1/2/4/8/16.
Synced phase uses `(order*64 + row + swung_fraction)/4/division`, including
fractional scheduled boundaries. Wraps return to the addressed position;
stopping holds the last position, initially zero. Chase preserves raw synced
waveforms/hash endpoints, not voice or smoother history. Preroll uses its
private source clock, including translated row boundaries. The original LFO
phase and random wrap draws advance in shadow in both shared RNG domains.
Synced random endpoints cache the frozen probability hash of seed, channel and
64-bit cycle and interpolate with smoothstep, without shared RNG draws.

Target 4 multiplies dry audio, ordinary sends and throws by
`1 − smoothedDepth * (1 − wave)/2`, before duck gains and outside the detector.
Target 5 shifts kick, sub, stab and sampler pitch by `wave * depth * 12`
semitones, computing one ratio per channel/sample. Release and steal tails
follow it. Sampler modulation scales the latched increment in every mode,
including sync, slices and reverse. Once a one-shot's rate varies, position
accumulates increments and termination follows source position; returning to
unity never snaps back to age-times-increment. Unmodulated playback keeps the
original position and fade arithmetic.

M10 verification commands, in addition to the existing suites:

```sh
cargo test --test m10
cargo test --lib shaping_tests
node tests/m10-goldens.ts
node tests/m10-wasm.mjs
```

`tests/fixtures/m10/` contains pre-change v8 blobs for all three full demos and
a fixture with pattern/song LFO-target lanes, full-render WASM SHA-256 values,
and native v8 PCM. Existing v1–v7 PCM references remain in their original
fixture directories. See its provenance and baseline source checksums. The
neutral-v9 test re-encodes decoded legacy parameters and lanes before comparing
PCM across block partitions. Other tests cover the measured oscillator contour,
N mapping/timing/ownership, rim decay, volume routing/detector isolation, pitch
depth/tails, variable sampler rates, raw synced chase/preroll equality, swing,
wraps, both random streams and allocation-free processing.

The M10 WASM benchmark enables modulation with 32 voices plus steal tails,
16 strips, full automation tables and effects, with separate stab and sampler
runs. It retains the 900 µs warmed mean gate per 128 frames and uses the existing
preroll harness with enabled modulation and its unchanged 75%-of-quantum peak
gate. The harness reports all peaks and host load averages.

Continuation verification (15 November 2026) preserves the earlier uncommitted
M10 implementation and frozen fixtures. The additional DSP changes fix the
first sample of a stab's N slide after a tune edit (the slide now starts from
the current tuned base frequency), and cache the 20 ms slide-volume one-pole
coefficient once per voice pool instead of evaluating an exponential on every
voice trigger. A new oscillator-increment regression fails before the tune fix
and passes afterward. The previously cached pitch-envelope hold ratio and
finished-slide frequency optimization remain in place.

The WASM harnesses print 1/5/15-minute load averages beside each timing and accept
`DT_WASM` and `DT_CONTRACT` overrides for baseline comparisons. A pre-M10 binary
must be paired with the v8 contract: the v9 contract writes nonzero defaults
into words that the old decoder requires to be reserved zeros. No gate thresholds
or frozen hashes were changed. Comparison builds use the preserved
`target/m10-baseline/` source copy, verified byte for byte against HEAD
`956d3df220723a81fd259fafa1b01691332ab164`; no stash or working-tree restoration
is needed. Detailed logs and diagnostic runners are in `target/m10-resume/`.


The follow-up spike investigation isolated the repeatable 48 kHz / one-bar
outlier to the benchmark's **Node global `performance` accessor tier-up**.
The affected call is hidden audio preparation, callback **184** (zero-based
index 183), with ten rows remaining. It is not the launch callback. Adding
inner timer reads moved the outlier to index 92; binding `performance` from
`node:perf_hooks` eliminated it with the **identical release wasm**. V8's
`--trace-opt --trace-file-names` output showed the `node:internal/util` getter
compiling with the global clock, and no such getter compilation with the
imported clock. Thus the measured interval was contaminated by JS runtime
work even when an inner timer appeared to attribute it to `dt_process`.

The controlled A/B used the same blob, warm-up, callbacks, assertions and
binary. The global-clock run peaked at **3476.32 µs**, index 183, load
**13.99 / 15.46 / 11.32**. The imported-clock runs peaked at **1181.69 µs**
(load **19.99 / 16.67 / 11.51**) and **1563.53 µs** (load
**9.58 / 14.25 / 11.04**). The earlier global-clock trace also put the peak
at index 183: **3309.92 µs**, load **5.09 / 6.70 / 7.81**. These are
1/5/15-minute load averages, not an estimate of CPU availability.

`tests/preroll-wasm.mjs` now imports the clock directly and reports separate
prefix, initialization/render, hidden-render and launch maxima, with callback
number and remaining rows for the overall preparation/launch peak. All
operations and assertions remain inside their original timed intervals; no
peaks are discarded and no gate or warm-up count is changed. There is no DSP
change in this follow-up: voice setup, N sorting, sampler rate latching, LFO
hashes, coefficients, song lanes and the K=2 render budget are unchanged.
The original wasm and the A/B runners, traces and check logs are retained in
`target/m10-spike/`.

Follow-up verification ran one command at a time, with `CARGO_BUILD_JOBS=1`
and `RUST_TEST_THREADS=1`. The requested seven commands ran in the requested
order; the failed standalone preroll peak was then repeated, followed by the
full golden renders and an integration rerun to obtain explicit case counts.
The ordinary Node test runner reports only a file result in this environment;
`--test-isolation=none` reports all 26 individual passing tests.

| Check | Result | Wall time (s) | Load before → after (1/5/15 min) |
| --- | --- | ---: | --- |
| `node tests/m10-wasm.mjs` | Pass: 2 mean gates, 4 preroll peak gates, 24 frozen PCM/status comparisons | 10.147 | 6.32 / 12.75 / 10.69 → 5.65 / 12.40 / 10.59 |
| `node tests/preroll-wasm.mjs` (first run) | 24 frozen comparisons pass; 96 kHz / two-bar peak fails (see below) | 7.423 | 5.36 / 12.22 / 10.55 → 5.80 / 12.09 / 10.52 |
| `node tests/chase-wasm.mjs` | Pass: 4 variants × 10 trials, ABI/races/memory checks | 0.283 | 4.66 / 11.20 / 10.27 → 4.66 / 11.20 / 10.27 |
| `cargo test` | Pass: **280 tests**, 0 failed/ignored | 397.322 | 4.45 / 11.05 / 10.23 → 6.18 / 6.91 / 8.51 |
| `cargo clippy --all-targets -- -D warnings` | Pass (cached) | 0.043 | 6.24 / 6.91 / 8.50 → 6.24 / 6.91 / 8.50 |
| `cargo build --release --target wasm32-unknown-unknown` | Pass (up to date) | 0.039 | 5.98 / 6.85 / 8.47 → 5.98 / 6.85 / 8.47 |
| `node --test ../tools/integration.test.ts` | Pass (Node reports one passing file) | 44.040 | 5.67 / 6.77 / 8.44 → 5.96 / 6.66 / 8.33 |
| `node tests/preroll-wasm.mjs` (repeat) | Pass: all 4 peaks and 24 frozen comparisons | 8.338 | 5.89 / 6.62 / 8.30 → 5.89 / 6.61 / 8.29 |
| `node tests/m10-goldens.ts` | Pass: all 4 complete PCM SHA-256 goldens | 161.434 | 4.84 / 6.22 / 8.07 → 11.09 / 8.12 / 8.47 |
| Integration with `--test-isolation=none` | Pass: **26 tests**, 0 failed/skipped | 47.973 | 10.84 / 8.12 / 8.47 → 10.65 / 8.48 / 8.57 |

Final CPU measurements (µs; 128-frame means or full-callback peaks as labelled):

| Case | Measurement | Gate | Load (1/5/15 min) |
| --- | ---: | ---: | --- |
| M10 stab mean | 797.36 | 900 | 6.32 / 12.75 / 10.69 |
| M10 sampler mean | 812.35 | 900 | 5.97 / 12.57 / 10.64 |
| M10 preroll 48 kHz, 1 bar | 1694.46 | 2000 | 5.97 / 12.57 / 10.64 |
| M10 preroll 48 kHz, 2 bars | 1792.50 | 2000 | 5.97 / 12.57 / 10.64 |
| M10 preroll 96 kHz, 1 bar | 653.13 | 1000 | 5.97 / 12.57 / 10.64 |
| M10 preroll 96 kHz, 2 bars | 660.62 | 1000 | 5.65 / 12.40 / 10.59 |
| Plain preroll 48 kHz, 1 bar (repeat) | 1053.82 | 2000 | 5.89 / 6.62 / 8.30 |
| Plain preroll 48 kHz, 2 bars (repeat) | 1414.33 | 2000 | 5.89 / 6.62 / 8.30 |
| Plain preroll 96 kHz, 1 bar (repeat) | 737.85 | 1000 | 5.89 / 6.62 / 8.30 |
| Plain preroll 96 kHz, 2 bars (repeat) | 840.90 | 1000 | 5.89 / 6.61 / 8.29 |
| Chase maximum prefix peak (40 trials) | 416.41 | 900 | 4.66 / 11.20 / 10.27 |
| Chase maximum launch peak (40 trials) | 1379.17 | Part of 100 ms launch bound | 4.66 / 11.20 / 10.27 |

The maximum chase callback launch bound was **89.38 ms**, load
**4.66 / 11.20 / 10.27**. In the final M10 run, the one-bar 48 kHz prefix,
initialization/render and launch took **113.77**, **587.39** and **592.25 µs**
respectively (load **5.97 / 12.57 / 10.64**); the peak was ordinary hidden
rendering. Preparation counts remain **419/821** callbacks at 48 kHz and
**1609/3216** at 96 kHz for one/two bars, respectively.

The first standalone preroll run is retained as a failure: its 96 kHz,
two-bar hidden-render peak was **1041.18 µs** against **1000 µs**, load
**5.80 / 12.09 / 10.52**. Its other peaks passed. The later full repeat above
passed without changing the binary, fixture, timer, warm-up or gates. Diagnostic
runs also recorded scheduler preemption under changing host load; none of
those measurements were used to discard an outlier or relax a gate.

Peak resident memory was **296 MiB** for M10, **98 MiB** for native tests,
**104 MiB** for streaming golden verification and **953 MiB** for TypeScript
integration. The final import-free wasm is **308127 bytes**, byte-identical to
the starting artifact (SHA-256
`0b47b37137a0e77f0df943ca0caef5e3628a57fc1839702a90d0cd50e093bf40`).
Deep Station, Undertow, Low Drift and the v8 LFO-lane full-render hashes all
match their existing manifest. The native v8 PCM and the 24 preroll PCM/status
hashes also pass. `src/contract.rs` and every M10 fixture retain their initial
checksums. No files outside `engine/` were edited.


M11 keeps the production ABI, record sizes and eight-song-lane limit unchanged.
Type 8 is available only in blob version 10. Instrument controls latch as in
PLAN §22.2; channel `lfoPhase` is step automated and only affects synced LFOs.
The six-mode membrane uses fixed output trim 0.17638, cached f64 decay
recurrences, and measured polynomial approximations for its sine and pitch
ratios. Existing instruments retain their original neutral arithmetic.

M11 verification uses frozen HEAD inputs, not the mutable web demos:

```sh
node tests/m11-goldens.mjs
node tests/song-lanes-wasm.mjs
node tests/chase-wasm.mjs
node tests/preroll-wasm.mjs
node tests/m10-wasm.mjs
cargo build --release --target wasm32-unknown-unknown --features bench-internals --target-dir target/m11-bench
node tests/m11-wasm.mjs
```

The separate benchmark build adds one diagnostic export to assert 32 active
membrane voices and 32 active steal tails on every timed sample. The default
build has no additional ABI export. Fixture provenance is recorded in
`tests/fixtures/m11/PROVENANCE.txt`; measured results are in `M11_REPORT.md`.

M12 slice 1 accepts blobs through version 11, with unchanged ABI 5/status 6.
It adds model-1 atmos `bedGain`, sub `harmonic2`, the latched stab one-pole
`filterSlope`, and major/add9 chords (13/14). Versions 1–10 still reject
chord types 13–15 and decode all four new controls to their legacy zero values.

`noteChase` restores logical held groups only on chased starts. A separate
fixed-capacity metadata replay retains prefix events and their original gates
and ratchet deadlines. Restoration starts fresh envelopes at the preroll window
start (or destination), after boundary controls and before due note/gate events.
It does not reconstruct historical DSP state or voice stealing. Samplers,
membranes, rims and zero-sustain instruments are excluded. Ordinary play,
previews and exports do not restore notes.

```sh
cargo test
cargo clippy --all-targets --all-features -- -D warnings
cargo build --release --target wasm32-unknown-unknown
cargo test --test m12 -- --nocapture
node tests/m12-goldens.mjs
cargo build --release --target wasm32-unknown-unknown --features bench-internals --target-dir target/m12-bench
node tests/m12-wasm.mjs
```

Run timing separately from tests and golden rendering. The M12 benchmark
retains every measured peak and reports each gate with note chase off and on;
it also asserts 32 voices plus 32 steal tails during launch and hidden preroll.
The production build has no benchmark exports. Frozen fixtures come from
commit `8778928`, including its pre-M12 Halflight demo. Native and WASM PCM
are represented by SHA-256 hashes to keep the fixture directory compact.
Performance acceptance still has audio/preroll gate failures; see
`M12_REPORT.md` for every measurement, load and interpretation.

M13 adds kick `tailLevel`/`tailDecay` and sub `drive`, accepting blobs through
version 12 with ABI 5/status 6 unchanged. The kick tail is an independent
exponential decay, sharing attack and release with the body. Its time constant
is scaled by `E`; it may decay faster or slower than the body. Zero level keeps
the original audible path. Note chase requires positive effective sustain:
`(1 - tailLevel) * sustain`.

Sub drive applies an asymmetric clip to the full oscillator sum before its
low-pass, with fundamental normalization, a wet-only 5 Hz blocker, a 20 ms
linear live ramp, and a smooth frequency fade to dry. It reaches exact bypass
at zero. Glide, `N`, and steal tails carry its state.

```sh
cargo test
cargo clippy --all-targets --all-features -- -D warnings
cargo build --release --target wasm32-unknown-unknown
cargo test --test m13 -- --nocapture
node --no-liftoff tests/m13-goldens.mjs
cargo build --release --target wasm32-unknown-unknown --features bench-internals --target-dir target/m13-bench
DT_WASM=target/m13-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm taskset -c 7 node --no-liftoff tests/m11-wasm.mjs
DT_WASM=target/m13-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm taskset -c 7 node --no-liftoff tests/m12-wasm.mjs
node --no-liftoff tests/preroll-wasm.mjs
taskset -c 7 node --no-liftoff tests/m13-wasm.mjs
```

Run timings separately from other validation. M13 adds enabled kick, driven
sub, live ramps and mixed workloads with asserted 32 voices plus 32 steal tails.
Version 1–11 and full-demo goldens were frozen from `effa102` before voice edits;
see `tests/fixtures/m13/PROVENANCE.txt`, `M13_REPORT.md`, and `M13_BENCHMARKS.txt`.

## M18 inserts and song-chord previews (blob 17, ABI 6/status 7)

The current decoder accepts versions 1–17. Upload capacity is 4 MiB and status
has 98 words. See [M18_REPORT.md](M18_REPORT.md) for the complete v17 layout,
validation rules, migration and measured acceptance.

`dt_preview_on(channel, note, instrument, chord, volume)` retains its five u32
arguments. Pack `chord` as `(chordByte & 255) | (songChord ? 256 : 0)`:
bits 0–3 select the built-in chord or song-chord index; bits 4–5 are inversion,
bit 6 spread, bit 7 drop, and **bit 8 selects the song table**. Bits 9–31 must
be zero. Values 0–255 preserve their old meaning. Values 256–511 are accepted
only after a v17 song has loaded successfully; invalid preview arguments are
ignored. The engine freezes the selected intervals into the preview hit.
The cell flag is separately `flags & 2`; do not put that flag in the chord byte.

Four positional insert slots follow each channel's fixed strip bell and precede
its volume LFO. IDs are `8192 + 64*channel + 16*slot + parameter`, parameter
0–14; nibble 15 is reserved. Resolve metadata against the slot type before
accepting live writes, lanes, macros or MIDI bindings. Slot edits (including
adding/removing/retyping/reordering) may use edit mode: clear histories and live
overrides on changed types; retain histories for unchanged types. Remap all
host address consumers and both lane scopes in the same validated song edit.

Old normalized `lfoShape` lane points must be migrated in both scopes. Decode
the old 0–2 enum using its f32 normalized evaluation, then re-encode enum 0/1/2
as 0/13107/26214 in the new 0–5 range. Preserve 65535 empty points. Raw blobs
1–16 are migrated by the engine; a JSON loader writing v17 must migrate its
stored normalized points itself, exactly once. Physical enum values stay 0/1/2.

## M20 stab unison, filter sweep and noise gain (blob 19)

The decoder accepts versions 1–19; ABI 6/status 7 and the v18 layout are
unchanged. Stab slots 36–40 are `unison` (2–8, default 2), `filterSweep`
(−72..72 semitones, default 0), `filterSweepDelay` (0–2 seconds, default 0),
`filterSweepTime` (0.005–4 seconds, default 0.3), and `noiseGain`
(0–48 dB, default 0). Versions 1–18 ignore these reserved bytes, including
non-finite bytes, and install those legacy values.

Unison counts above two use fixed unequal detune offsets, independent seeded
start phases, and sqrt(2/n) power scaling. The count latches on fresh voices;
slides retain it and `phaseVariation` has no effect above two. The sweep adds
`(1-exp(-(age-delay)/time))*filterSweep` semitones after its delay to the
existing filter envelope and velocity offset. Delay/time use seconds and do
not scale with E. Edits use the voice's existing age; note chase starts fresh
sweep/envelope ages and phases seeded at the restoration frame. Noise gain
boosts the existing `noise` amount before either filter slope.

The wasm build uses a 2 MiB stack via `.cargo/config.toml`, because the enlarged
voice state exceeds the linker's former 1 MiB initialization stack. Processing
and triggers retain fixed allocation. See [M20_REPORT.md](M20_REPORT.md) for
compatibility, spectral measurements, paired CPU results and artifact hashes.

On a busy machine, omit the existing absolute CPU gates and use paired timings
as recorded in the report. Keep build output in the dedicated target directory.

```sh
export CARGO_TARGET_DIR="$HOME/.cache/dub-techno-sep/tmp/m20/target"
export DT_WASM="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/dubtracker_engine.wasm"
cargo test --release -- --skip shaped_atmos_stress_cpu --skip sampler_cpu_benchmark --skip articulated_stab_stress_cpu
cargo clippy --all-targets --all-features --release -- -D warnings
cargo build --release --target wasm32-unknown-unknown
node --no-liftoff tests/m20-wasm.mjs
M20_MEASURE_DIR="$HOME/.cache/dub-techno-sep/tmp/m20" cargo test --release --lib m20_tests
python3 tests/m20-spectrum.py "$HOME/.cache/dub-techno-sep/tmp/m20"
```
