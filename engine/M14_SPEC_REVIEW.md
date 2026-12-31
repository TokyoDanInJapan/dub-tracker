# M14 spec review

Reviewed §27 against the current working tree, §26, `M13_REPORT.md`,
`M13_SPEC_REVIEW.md`, and `../spec/contract.json`. This is a design review, not
an implementation or a CPU acceptance run. Only this file was written.

## Required changes before freezing

1. **Correct the mono guarantee and the pan placement.** The proposed injection
   cancels before pan, but the present unequal left/right pan gains break that
   cancellation. Put the injection after pan, on both ordinary dry and send
   branches. Limit the guarantee to the linear strip outputs, within floating
   point tolerance; nonlinear downstream processing can change the fold-down.
2. **Specify the widener's filter, delay editing, bypass and lifetime.** Use a
   Butterworth HP, an integer feed-forward delay, and a crossfade for live delay
   edits. Clear both delay validity and HP state at settled zero. Include these
   histories in idle skipping, panic, replacement, preroll and error recovery.
3. **Specify knock timing and state, and separate spectral acceptance from demo
   tuning.** Keep the additive sine after the kick's drive and tone filter,
   before the M13 weighted envelope. A defined default-kick measurement gives
   `knock ≈ 0.305` for +8 dB. The proposed bass percentage-share guarantee does
   not follow from leaving the bass waveform alone.
4. **Freeze version-specific binary layouts.** Versions 2–12 always have eight
   pattern records per pattern; versions 8–12 allow at most eight song lanes.
   Version 13 gets the count table and 64-lane limits. Specify validation,
   compaction, pooled point offsets and the aggregate point cap in both engine
   and web code.
5. **Replace quadratic lane bookkeeping before claiming active-lane scaling.**
   Widen all three mask families, carry actual counts through scheduling, and
   remove full-capacity scans of unused lanes. Simply changing the constants
   creates substantial row-boundary and preparation costs.
6. **Require measured gates for 128 distinct moving lanes, widened strips and
   enabled knock together.** Existing M13 timings do not establish headroom.
   Include synchronous song upload/decode costs and retained M12/M13 workloads.
   Do not silently cap, decimate or drop moving lanes to obtain a pass.
7. **Freeze M13-enabled native and wasm goldens before changing anything.**
   Retain all existing legacy references, capture the current demos separately,
   and verify neutral v13 migration with the original chase settings.

## 1. What §27.1 establishes, and what it does not

The proposed channel slots 22–24 and kick slots 18–20 are free. They fit the
existing 32-float channel and 63-float instrument payloads, without changing
parameter ID strides or fixed record sizes. All six need `since: 13` and explicit
legacy values equal to their defaults. Instrument automation remains unavailable.

| Parameter | Range / curve | Default and legacy | Automation | smoothMs |
| --- | --- | ---: | --- | ---: |
| Channel 22 `width` | 0–2 / lin | 0 | linear | 20 |
| Channel 23 `widthHz` | 100–8000 Hz / exp | 1000 | linear | 20 |
| Channel 24 `widthMs` | 1–30 ms / lin | 12 | none | 0 |
| Kick 18 `knock` | 0–1 / lin | 0 | none | 0 |
| Kick 19 `knockHz` | 200–4000 Hz / exp | 1000 | none | 0 |
| Kick 20 `knockDecay` | 0.002–0.1 s / exp | 0.015 | none | 0 |

“Every voice is mono apart from atmos” is too broad. In `voice.rs`, atmos has an
explicit side component, sampler playback can be stereo, and stab chord members
are individually panned using the instrument's spread. Their summed channel can
already be stereo. The useful narrower claim is that an isolated ordinary
oscillator voice does not acquire independent left/right oscillator signals.
The widener must accept existing stereo input without replacing its side signal.

Two equally powerful, uncorrelated signals panned left and right have equal
expected mid and side power. That supports the unison argument as an expectation,
not a universal ceiling: negatively correlated signals can have more side than
mid. A second stab voice would also repeat more work than just its oscillators.

The kick code confirms an exponential noise click with a **2 ms time constant**,
not a burst that ends at 2 ms. Its internal drive is a symmetric `tanh` applied
to sine plus click, followed by a one-pole tone LP. A steady pure sine therefore
gets odd harmonics; a pitch-swept sine plus noise is not an odd-only steady
spectrum. The current Low Drift source does use a 62 Hz channel bell, at +5 dB.

The quoted ld1/p1/reference widths, spectral deficits and percentage shares are
external measurements, not facts established by engine code. I have not
remeasured those recordings. Keep their original analysis references, windows
and render provenance. Likewise, the demo lane shortages motivate the expansion
but do not prove a particular width or knock setting will close the gaps.

The claim of bit-identical legacy playback is a requirement, not an automatic
consequence of defaults being zero. It needs the explicit branches and regression
evidence below. M13 is correctly described as built with CPU acceptance pending.

## 2. Widener placement, pan, duck, sends and throws

`Engine::sample` currently has this strip order:

`voice bus → HP → LP → channel drive → EQ → volume LFO → fader/mute/duck/pan`.

The drive is optionally oversampled. The new stage should follow its downsampled
output, the EQ and the volume LFO, and run at the engine sample rate. Do not
oversample the widener or move it inside the drive. The duck detector reads the
voice bus before the strip, so widening should not alter its input.

The draft's “volume gain” needs to distinguish the **volume LFO** from the
channel fader. At present the dry gain includes fader, mute and dry duck;
independent sends have their own duck factors. Moving those together would
change existing routing.

Let `xL,xR` be the samples after EQ and the volume LFO. Let

`pL = sqrt((1-pan)/2)`, `pR = sqrt((1+pan)/2)`.

Adding `+A,-A` before these gains changes the downstream mono sum by
`(pL-pR)*A`, even before any nonlinear effects. At hard pan one half of the
cancellation disappears. This directly disproves the draft's unconditional
mono claim at its proposed location.

**Recommended placement and formula:** generate the delayed side from the
post-pan mid, then add it symmetrically to each ordinary routing branch:

```
m = (xL*pL + xR*pR)/2
a = width * HP(delay(m))

gDry  = volume * (1-mute) * (1-duckDepth*duckAmount*duck)
gSend = volume * (1-mute)

dL = xL*gDry*pL;    dR = xR*gDry*pR
sL = xL*gSend*pL;   sR = xR*gSend*pR

dL += gDry*a;       dR -= gDry*a
sL += gSend*a;      sR -= gSend*a
```

Keep the original multiplications in the base expressions. Use the `d` pair for
dry and for legacy sends. With independent routing, use the `s` pair, then apply
the existing delay/reverb send levels and their respective duck factors. Thus
the ordinary sends receive widening, as requested, without applying dry duck
to independent sends. Channel metering should include the widened dry pair.

This preserves each branch's original mono sum in real arithmetic, including
off-centre pan and changing duck gains. It retains the existing side instead of
reconstructing the whole signal through M/S. It also means enabled width can
put sound in both outputs even at hard pan; document that behaviour. Do not
claim that the pan still silences the opposite output when width is enabled.

Throws are separate: `render_samples_split` supplies a pre-strip throw bus;
the engine applies volume LFO, mute and the appropriate throw duck before
feeding delay. **Leave throws on that route.** They should not acquire width,
pan, channel EQ or channel drive incidentally during this refactor. A separate
widener for throws is outside this slice.

Neither `(m+s)+(m-s)` nor the additive version guarantees an exactly identical
f32 sum. Require an error tolerance, for example
`8*f32::EPSILON*max(1,abs(baseL)+abs(baseR)+2*abs(injection))`, at the strip
comparison point. Test centred/off-centre/hard pan, mono and stereo inputs,
ramps and both duck routing modes. Reserve **bit exact** for width-zero bypass.

Nor is the final processed mix guaranteed mono-invariant: the widened sends
enter effects, master drive acts on the two sides separately, and glue/limiter
detectors can respond differently. Even `tanh(m+a)+tanh(m-a)` need not equal
`2*tanh(m)`. Freeze the promise as “preserves the dry and ordinary send mono
sums before downstream effects/nonlinear processing, to rounding accuracy”.

For an initially mono, centred, steady input, the added-side/mid amplitude ratio
is `width*abs(H_HP(f))`. Far above cutoff it approaches `width`: 0 dB at one,
+6.02 dB at two. At the Butterworth cutoff it is 3.01 dB lower. This is not a
universal side/mid target for stereo sources, finite hit windows, pan or delay
crossfades. Existing side can reinforce or cancel the added side.

## 3. Delay, HP, smoothing, idle state and memory

Use a **plain feed-forward delay**, not a feedback all-pass, for this slice.
It makes `widthMs` meaningful and gives a bounded history. The dry signal stays
undelayed. An all-pass would need an additional topology/coefficient and decay
definition; it is not necessary for mono cancellation. A plain delay can give
comb-like colour in each individual output, even though its injected side
cancels on linear fold-down. Audition that trade-off on the intended stabs and
hats. Keep 1–30 ms, default 12 ms; the top of the range can sound like a separate
transient rather than diffuse width.

For an unambiguous inexpensive implementation, choose
`D = clamp(round(widthMs*sr/1000), 1, ceil(0.030*sr))` frames. Read the ring
before writing the current mid. With `N=ceil(0.030*sr)` samples, delay `N` reads
the oldest value at the write position. Quantisation is at most half a sample;
the tap has unity magnitude response. A fractional interpolator is unnecessary
here and would change the high-frequency side/mid response.

The HP should be the existing `BodyHighPass` design from `dsp.rs`, or equivalent
state with the same recurrence: a two-pole TPT Butterworth, `Q=1/sqrt(2)`,
`fc=min(widthHz,0.45*sr)`. In explicit form:

```
g = tan(pi*fc/sr); k = sqrt(2)
a1 = 1/(1+g*(g+k)); a2 = g*a1; a3 = g*a2
v3 = delayedMid - s2
band = a1*s1 + a2*v3
low  = s2 + a2*s1 + a3*v3
s1 = zap(2*band-s1); s2 = zap(2*low-s2)
hp = delayedMid - k*band - low
```

Retain 100–8000 Hz, default 1000. The effective cutoff clamp matters at the
supported 8 kHz minimum sample rate. Cache coefficients and refresh on the
existing dirty/16-sample grid, using the smoothed cutoff; do not call `tan`
per strip-sample. Filter the selected/crossfaded delayed mid with one HP state.

For `width` and `widthHz`, freeze the existing `Param` semantics: a 20 ms
one-pole time constant, with the existing since-3-or-later exact-settle rule.
“Linear automation” describes interpolation in normalised lane space, not
the smoothing law. `smoothMs:20` does **not** mean a finite 20 ms ramp: the
current finite ramps are special-cased for mute/master drive. If a precisely
20 ms width fade is desired instead, specify a new finite smoother explicitly
before implementation; it is not obtained from the metadata alone.

Keep `widthMs` non-automatable and `smoothMs:0`, but handle live/edit changes
with a **20 ms linear crossfade between two integer read taps**. Start from the
current settled tap, complete the fade, then process the latest queued request;
do not teleport a tap halfway through a fade. Initialisation and a cleared
widener can adopt the latest tap directly. An unautomatable parameter is still
editable while audio is running.

At settled width zero, return the original strip samples without M/S arithmetic
or adding signed zero. Stop the delay/HP work and invalidate both histories
once on entering the settled bypass.
The bypass must also work after a previous non-zero width, not just at startup.
On re-enable, begin with zero history; side arrives after the selected delay.
Changing widthHz/widthMs while bypassed must not affect dry PCM.

Avoid a one-callback clear of all sixteen rings. An O(1) validity reset can make
old samples unreadable, with reads beyond the valid history returning zero;
reset the small HP state as well. This is an exact logical clear, not a slowly
fading stale buffer. No allocation or memory growth belongs in rendering,
loading, chasing or live retargeting.

An idle test must include delayed non-zero history, the HP's residual state and
an unfinished tap/width transition. Merely checking whether any ring slot has
ever been written would make a strip permanently non-idle. Track a bounded
history horizon, include both taps during a crossfade, and use the existing
denormal cleanup convention. Compare idle skipping enabled/disabled exactly
through impulses, tails, zero transitions and reactivation. Controls must keep
advancing, as they do before the current strip idle check.

At 192 kHz the proposed integer ring is exactly **5760 f32 samples = 23,040
bytes = 22.5 KiB per channel**, or **368,640 bytes = 360 KiB for 16 channels**,
plus small filter/tap metadata. At 48 kHz it is 1440 samples/channel, 92,160
bytes overall, if allocated to the actual rate. If fractional reads are chosen
instead, budget their guard samples explicitly; “5760” is not automatically
the correct allocation for every interpolator.

Add this state to `clear_audio` and non-finite recovery. Panic, replacement,
chase restart/cancellation of hidden audio and preroll initialisation must
clear it consistently. Ordinary stop/play currently allow release/effect
tails; preserve that policy rather than making width an accidental exception.
An ordinary edit should retain audible history, with the tap transition above.
The feed-forward side delay adds no dry-path output latency: status word 39
continues to report limiter plus applied drive-oversampling latency.

## 4. Knock formula, placement and lifecycle

The proposed ranges are usable: knock 0–1/default 0; frequency 200–4000 Hz/default
1000; decay 0.002–0.1 s/default 0.015. All have `smoothMs:0`, no automation,
`since:13`; legacy values are 0, 1000 and 0.015 respectively. Describe decay
as an exponential **time constant**, not a time until silence.

Keep the sine **after the kick's internal drive and tone LP**, before the
existing weighted amplitude and all final gain/velocity factors. Putting it
before drive changes the body's distortion through intermodulation; putting
it before tone darkens the component this feature is meant to introduce.
Neither placement has the draft's independent additive calibration. Channel
filter/EQ/drive still process the result normally.

For a fresh trigger, at sample `n=0`, define

```
s = max(hit.scale, 0.0625)
f = min(knockHz, 0.45*sr)
phase[0] = 0
q[0] = 1
r = exp(-1/(knockDecay*s*sr))
k[n] = 0.9*knock*q[n]*sin(2*pi*phase[n])
phase[n+1] = fract(phase[n] + f/sr)
q[n+1] = zap(q[n]*r)

raw = oldFilteredKick + k[n]
amplitude = existing M13 body/tail weighted envelope
output = raw * existing gain chain
```

Evaluate the sine before advancing its phase, so its first sample is genuinely
zero. The existing kick increments `age` before generating its body: use
`age-1` if expressing the new oscillator in absolute time. Do not silently
reuse the body's increment-first phase convention. Apply the envelope once;
with non-zero tailLevel it is the M13 weighted envelope, not a second body-only
envelope. The knock does not extend voice lifetime independently.

Its frequency should ignore note, tune, pitch envelope, bounce and channel pitch
LFO. `E` scales its decay, not its frequency or the existing attack. Kick `N`
does not take the sub/stab reuse path, so a newly triggered kick resets knock
even if the command is present. Gates, note-off and replacement release the
shared envelope; steals carry knock into the existing 2 ms fade. Clear and
fresh creation reset all new state. Preserve the number and order of existing
RNG draws, including when knock is zero.

Define live-edit semantics as well. Recommend refreshing level/frequency/decay
on the ordinary instrument refresh grid, retaining phase and `q`; cache the
coefficient by decay, scale and sample rate. Frequency edits change subsequent
increments and decay edits change subsequent attenuation; neither retriggers.
Since `smoothMs:0` permits abrupt level changes, do not promise click-free live
knock edits without adding a separate smoother.

The threshold must test the amplitude bound `0.9*knock*q`, **not** the signed
sine sample, which crosses zero every cycle. When that bound is below `1e-5`,
skip the sine/output addition. Retain enough phase/decay state to make a later
live level increase resume the aged oscillator, not a fresh attack. A cheap
phase/decay update without `sin` is one option. At knock zero, execute the exact
old audible path, with no `+0`; silent bookkeeping must not change its lifetime
or RNG. Specify that “stops computing” means skipping the audible oscillator,
not discarding all state needed by live edits.

A 15 ms damped sine is sufficient to test the stated **band-energy** target.
It does not establish that the sound will be perceived as a knock rather than
a ping. Keep this simple form for the first audition; do not add a pitch drop
without a listening requirement and a new calibration. At 0.1 s and large E,
it is deliberately capable of a ringing tone. A separate sweep would need its
own explicit start ratio, time constant and phase integration, not an informal
“short pitch drop”.

## 5. Knock calibration and the bass-share target

I used the existing M13 production wasm, SHA-256
`6fe6326658513d727892313480cc9429c2a7727ccfb912086ff3a4515026c20c`, for the
unmodified kick. An inline NumPy calculation supplied the proposed additive
knock and passed it through the same linear channel LP and centre-pan gain.
This is an actual M13 baseline plus a calculated new component, **not a render
of an implemented M14 oscillator**. No calibration scripts or PCM files were
written.

Measurement definition:

- 48 kHz, seed 1, a fresh preview of MIDI 36/C2, velocity 64, E scale one;
  default kick parameters, including attack 1 ms, decay 0.45 s, pitchEnv 30,
  pitchDecay 35 ms, click 0.15, drive 0.25, tone 900 Hz and tailLevel zero.
- Knock 1000 Hz, decay 15 ms, phase zero at the first sample; the actual f32
  common-envelope recurrence multiplies its exponential sine.
- Channel volume one, pan centre, LP 18 kHz/resonance zero, no sends, HP, EQ,
  drive or LFO modulation; master gain/output trim one, drive/glue/limiter and
  oversampling off. The instrument itself remains at its defaults.
- Samples 0–2399: a 50 ms rectangular window, unnormalised 2400-point real FFT,
  sum of squared magnitudes of bins **600 through 1500 Hz inclusive**. Ratios
  are unchanged by the common FFT normalisation or stereo factor.

If `X` is the baseline spectrum and `K` the unit-knock spectrum in those bins,
write `C=sum(abs(X)^2)`, `A=sum(abs(K)^2)` and
`B=2*Re(sum(conj(X)*K))`. Then

`energy(d) = C + B*d + A*d²`,

`d = (-B + sqrt(B² + 4*A*C*(10^(8/10)-1)))/(2*A)`.

The cross term matters: adding powers as though the deterministic signals were
uncorrelated gives a different answer. For this fixture, approximately
`A=68974.48`, `B=6035.32`, `C=1550.77`, giving **knock 0.30452**. At **0.3**,
the calculated lift is **7.903 dB**. Freeze a practical default-kick acceptance
of `0.305`, **8.0 ± 0.2 dB**, using this exact measurement definition; recheck
on the implemented engine.

Window choice is material. The same baseline with a symmetric Hann window
(`0.5-0.5*cos(2*pi*n/(N-1))`) needs **0.35480**; knock 0.3 then gives **6.827
dB**. The default-kick figure cannot substitute for a Low Drift kick-only-step
measurement. Low Drift has substantially different gain, tuning, pitch sweep,
click, drive, tone, decay and the 62 Hz channel bell.

The percentage-share condition needs separate acceptance. In the rectangular
default-kick calculation, at the +8 dB setting, the **absolute** 90–150 Hz band
energy changes only **−0.00095 dB**, but its share of 20 Hz–11 kHz energy changes
from **35.470% to 34.665%**, a **−0.805 percentage-point** change. Here share
bands use lower-inclusive/upper-exclusive FFT bins. With Hann it changes
37.635% to 37.329%, about −0.306 points. Added treble increases the denominator
even when the bass is unchanged.

Keep “under 0.5 points” as a separately measured **demo** goal if desired, not
a property of this DSP form. Define its denominator and window. For the engine
test, a useful additional gate is absolute 90–150 Hz energy within **0.1 dB**
under the specified linear route. Do not compensate by reducing the entire
kick: that would alter the body this proposal is intended to preserve.

## 6. Sparse layout, exact upload sizes and storage

The sparse layout is sensible. It saves upload bytes for sparse songs, but
does not by itself save decoded storage or row processing. Freeze these rules:

- Version 1 has no pattern lane section. Versions 2–12 have **exactly eight**
  132-byte records per pattern, independent of the new maximum. Versions 1–6
  retain their eight-channel prefix and cell layout.
- For v13, after cells, read `P` little-endian u16 counts, each 0–64, then zero
  padding to four-byte alignment. Read exactly `sum(counts)` active 132-byte
  records, in pattern-major order. Record `i` of pattern `p` starts at
  `recordsStart + 132*(sum(counts[0..p])+i)`.
- Counted records must have a real, version-valid automatable target; reject
  `laneUnused`. An active record may have all-empty points and still counts.
  Retain reserved-zero, interpolation, target and duplicate validation. Preserve
  surviving lane order when compacting; internal continuation remains keyed by
  scope and target, not by the old slot number.
- The song suffix remains mandatory from v8 onwards, including an empty
  four-byte suffix. Keep the eight-lane bound for v8–v12; v13 allows 64. For all
  accepted files the per-lane point limit remains 4096; v13 additionally states
  the aggregate limit of 32768. Every old valid file already fits that pool.
- Sum counts and lengths with checked arithmetic; validate the table before
  reading records. Reject non-zero padding/reserved bytes, duplicates, illegal
  interpolation, invalid/newer targets, empty-value song points, non-increasing
  or out-of-arrangement positions, over-limit totals, truncation and trailing
  bytes. Keep the existing error families: bad length for bounds/length failures,
  bad lane for malformed lane contents and count/point-limit violations.

For `P` patterns, `O` orders, `A` active pattern records, `S` song lanes and `Q`
song points, the v13 byte count is exactly

`align4(6464+2*O) + 12288*P + align4(2*P) + 132*A + 4 + 8*S + 4*Q`.

The corresponding v12 maximum uses `132*8*P` and no count table.

| Component at maximum | v12 bytes | v13 bytes |
| --- | ---: | ---: |
| Prefix plus 128 orders | 6,720 | 6,720 |
| 64 × 64 × 16 cells, 12 bytes each | 786,432 | 786,432 |
| Pattern count table | 0 | 128 |
| Pattern records | 67,584 | 540,672 |
| Song suffix and lane headers | 68 | 516 |
| 32,768 song points | 131,072 | 131,072 |
| **Total** | **991,876** | **1,465,540** |

Thus the draft's approximate decimal KB/MB figures are right. In binary units
these are 968.63 KiB and 1.398 MiB. Set upload capacity to **2,097,152 bytes**;
the maximum v13 blob leaves **631,612 bytes** spare. The song point pool is
128 KiB, rather than 128,000 bytes. Sixty-four lanes with 4096 points each are
not legal under the aggregate cap: use, for example, 64 × 512 points.

`Song` currently owns `8*4096` points with `lane*4096` addressing. Add an offset
to each song-lane descriptor and use a single 32,768-point pool per bank;
`song_points(i)` becomes the descriptor's `[offset..offset+count]` slice.
Validate the cumulative bound before writing each lane. Clear descriptors and
counts on reused banks so stale points cannot be reached. Zeroing the entire
point pool on every edit is unnecessary. The two-bank transactional load must
still leave the active song and its audio state intact on failure.

Keeping the current dense decoded pattern arrays is acceptable, but state the
cost: 540,672 bytes per bank, **1,081,344 bytes for both**, up from 135,168
bytes combined. Both song-point pools together remain 262,144 bytes. Upload
growth adds 1,048,576 bytes; pattern storage adds 946,176 bytes; maximum-rate
width rings add 368,640 bytes. Those three changes alone add **2,363,392 bytes**,
before larger lane descriptors, masks, rows and voice state. Do not describe
the sparse wire format as making this decoded memory sparse.

Allocate maximum-capacity storage fallibly at initialisation, using the existing
memory helpers. Do not place large bank arrays or reset temporaries on the wasm
stack. Check initialisation, stack use and no post-init memory growth at the
largest sample rate and supported sample-pool configurations.

## 7. Lane masks, precedence and active-lane costs

In `params.rs`, all of these must represent **128 combined lane slots**:

- `target_masks: [u16; 768]`;
- `same_value_masks: [u16; MAX_SONG_LANES+MAX_AUTOMATION_LANES]`;
- `playing_mask: u16`, and every local mask/shift derived from these fields.

Use `u128` or two explicit `u64`s. With `u128`, make bit construction explicitly
128-bit; avoid a `1 << 128` full-mask expression. With two words, preserve the
current ascending iteration order. Song lanes occupy bits 0–63 and pattern
lanes 64–127. Test boundaries 7/8, 15/16, 31/32, 63/64 and 127, including
cancellation and simultaneous masking. Target IDs remain u16; point values,
positions and cell fields do not need widening. The 768-entry target address
space does not increase.

Grow `song_targets`, `song_armed`, `lane_targets`, `lane_armed`, `playing`,
`Row::song_lanes`, `Row::lanes` and the three `ReplayLanes` cursor arrays.
Account for `Row` copies in current/lookahead scheduling and control replay.
The mask storage alone changes the target map from 1536 to 12,288 bytes and
same-value masks from 32 to 2048 bytes if using u128.

Keep the current semantic rules: uniqueness within each scope, armed pattern
precedence over the same song target, explicit points rearming after commands,
both scopes disarmed by a conflicting command/base edit, and absolute song
position catching up when an overriding pattern segment releases it. Continuation
belongs to `(scope,target)` through slot compaction. A live override does not
stop sequence evaluation: `set_live` hides the sequence value until NaN releases
the override. There is no separate public “arm lane n” ABI to widen.

The current audio sample loop already iterates a mask, but the row path is not
active-count-scaled:

- `begin_scope` searches the previous target array for every lane: quadratic.
- `update_playing_mask` scans pattern targets for each armed song lane:
  potentially 64 × 64 comparisons.
- `begin_row_lanes` groups equal values with an all-pairs comparison: 120 pairs
  at 16 slots become **8128 pairs at 128**. It currently includes empty slots.
- `Row::new` searches pattern points backwards/forwards for every allocated
  lane, and performs song-point lookups for every descriptor. Empty pattern
  slots still cost scans. `Row::chase` has useful monotone cursors, but builds
  full lane arrays and feeds the same precedence/continuation machinery.

Carry actual counts or compact lists of present records, and iterate them.
Use bounded target-indexed maps to recover previous arming and detect pattern
precedence in O(active lanes). Group identical playback descriptors using exact
bit keys with full equality verification, or another bounded scheme that avoids
the 8128-pair scan. Do not approximate values or change the f32 endpoint
subtraction/f64 interpolation order to optimise this. Preserve deterministic
group evaluation and arithmetic for legacy goldens. Pool offsets must not leak
borrowed bank references into saved row snapshots.

## 8. Preparation, 128 moving lanes and gate workloads

There is **no measured 128-lane CPU cost yet**: the checked engine supports only
8+8. Increasing the limit can change cost even on legacy songs through larger
scans, copies and clears. Sparse uploads alone do not solve any of these costs.

For 128 unmasked distinct lanes, a 128-frame block requires up to **16,384 lane
target applications**, versus 2048 at sixteen lanes. Current linear evaluation
includes f64 interpolation/division; exponential targets additionally call
`powf`. Do not quote 128 distinct exponential targets: the proposed contract
has **79** automatable exponential targets (15 global and four per channel,
including widthHz). A legal adversarial workload can therefore perform **10,112
lane powfs per block**, plus 49 distinct linear ramps, smoothing, LFOs and DSP.
Equal ramps can share a value, but a worst-case fixture must defeat that sharing.

M13's reported audio means range from 839 to 941 µs for its new workloads,
against 950 µs, and older workloads also failed on the loaded machine. Its
largest reported preparation peak was 852.61 µs against 900 µs. These figures
are reasons to demand a quiet-machine baseline, not evidence of capacity for
another 112 moving lanes. As an illustration, 9 µs of headroom divided among
14,336 additional target applications leaves less than 1 ns each, before
additional powers, width or knock. This is not a timing prediction.

Control replay skips audio value grouping, but its continuation and precedence
searches can still approach **12,288 comparisons per row** before optimisation.
At 8191 rows that is about 101 million comparisons. It also evaluates up to
128 lanes twice per row: 65,536 lane evaluations in a 256-row callback. The
existing 4096-entry direct-mapped power cache helps repeated values but is not
a guarantee for unique ramps or colliding keys. Keep monotone point cursors
and avoid introducing repeated full-pool scans.

Preserve the existing **256 rows per preparation callback**, **<900 µs peak**,
and **<100 ms for an 8191-row preparation**. Report both tight-loop work and
scheduled time to public launch. At 48 kHz/128 frames, 32 preparation callbacks
plus a launch callback take about 88 ms in the current schedule. Reducing the
row budget to conceal expensive lanes can therefore break the scheduled bound.
Keep the separate preroll deadlines **<2 ms at 48 kHz, <1 ms at 96 kHz**, and
retain their established callback budgets and launch semantics.

Freeze at least these workloads, alongside the existing M11/M12/M13 gates:

| Gate family | Required workload |
| --- | --- |
| Audio scaling | 0, 8+8, 64+0, 0+64 and 64+64 lanes; assert effective unmasked counts. For 128, use disjoint targets, all moving, distinct normalised endpoints; include all 79 exponential targets. Also test identical ramps, constant/step lanes and fully masked song lanes separately. |
| Row-boundary cost | Maximum legal tempo, 16 strips, changing targets at pattern boundaries, explicit points on every row, song/pattern wraps, command disarming and rearming. Measure callback peaks as well as means. |
| Width | All 16 strips enabled at widths 1/2, cutoff ramps, minimum/maximum delay, simultaneous delay edits, enable/settled-zero transitions, silent delayed/HP tails, centred and moving pan; drive oversampling both off/on. |
| Knock | Assert 32 active kicks plus 32 kick steal tails, not silent/other-kind occupancy; default/max knock, decay extremes, E extremes, live edits, releases, and M13 tail enabled. Include sub-drive and mixed heavy voices in combined cases. |
| Combined audio | 128 effective distinct moving lanes, 16 enabled wideners, full FX, 32 voices plus 32 steal tails; existing heavy stab/membrane/sub cases as well as kicks. Retain the <950 µs mean per 128 frames at 48 kHz. |
| Prefix preparation | 64 patterns × 64 pattern lanes; 64 song lanes × 512 points, totalling 32,768; 128 orders, destination row 8191. Chase off/on, dense events, unique exponential ramps/cache pressure, conditions/probability, target turnover and command conflicts. Also test eight 4096-point song lanes and many empty-point records. |
| Preroll and launch | The existing 16/32-row 48/96 kHz matrix with full lanes and enabled DSP; restored sustained groups, pending microtimed/gated/ratcheted events; edit/sample restart, cancellation and public launch included in peak timing. |
| Load/edit | Maximum blob and sparse blob, replace/edit, successful and rejected final-record loads, bank reuse from maximum to tiny/legacy; measure copy+decode, audio alone and combined service time. Repeat during hidden preparation and sample uploads. |

Use the existing warmed wasm harness conditions (100 warm-up blocks and 1000
timed blocks for audio), same Node/compiler/backend, pinned core and quiet host.
Retain both the established one-frame preview/steal stress accounting and a
normal 128-frame worklet-call test. Verify occupancy and effective lane counts,
not just source file counts. Keep raw failures; do not average them away by
changing workloads or schedules.

**Do not introduce a moving-lane cap now.** The requested contract is 64+64,
and a silent cap would change musical output. Optimise exact control handling,
then measure. If the unchanged gates still fail, the slice remains unaccepted
until its implementation or explicitly agreed scope changes. A cap would need
a new deterministic validation/UI rule and a revised promise; it cannot be a
hidden runtime fallback.

## 9. Status, ABI, worklet, web model and note chase

ABI **5**, status **6**, the **48 status words**, the 22 production `dt_*`
exports and parameter ID strides can stay unchanged. Retain an import-free
production wasm module and verify its export signatures. No public status field
counts automation lanes. `trigBits` is a channel mask, `samplesReadyLo/Hi` are
sample-slot masks, and voice/event masks are not lane masks: do not widen them
indiscriminately. Blob/song version becomes 13; update `acceptedVersions` to
include 13 explicitly, despite the decoder's current-version fallback.

The upload path needs more than a new Rust allocation:

- `audio/engine.ts` encodes a whole song and transfers its ArrayBuffer in the
  existing `{type:"load", blob, mode, revision}` message. No lane-count field
  or message-format change is required.
- `audio/wasm.ts::load` checks generated `LIMITS.uploadCapacity`, copies the
  whole blob to `dt_upload_ptr()`, then calls `dt_load_song` synchronously.
  Rust also checks both upload storage and decoder capacity. Regenerate both
  contracts and ship matching web/wasm assets. The ABI handshake alone cannot
  distinguish an old 1 MiB allocation from the new one; a new host must not
  copy a 1.46 MB blob into an old engine merely because ABI 5 matches.
- `audio/processor.ts` calls this from its message handler. The 16,384-float
  callback upload budget applies **only to sample uploads**; it does not slice
  song copying or decoding. The larger full-bank clears and validation can
  block the audio thread outside `dt_process` timing. Report that cost openly.
  In a real-time service check, include one maximum-size edit plus rendering
  against the 128-frame deadlines of 2.667 ms/1.333 ms at 48/96 kHz. If it
  fails, redesign/schedule the load path explicitly; do not call the process-only
  950 µs result sufficient evidence for glitch-free edits.
- Sample upload chunk size and sample readiness words do not change. Song and
  sample operations are serial and reuse the upload area; preserve that ordering
  and memory-view refresh behaviour. The larger buffer does not authorise
  larger per-callback sample transfers.

Web `model/encode.ts::blobLength` currently assumes dense lanes and cannot
compute v13 length from pattern count alone. It needs the sanitised active
counts (or actual patterns), shared with the writer. Avoid sizing with one
filtering rule and writing with another. The current encoder can silently
truncate extra pattern lanes; reject an over-limit valid set for the new format
rather than silently losing automation.

The saved-song loader is JSON migration in `model/song.ts`; it is not a binary
v2–v12 decoder. Keep its version/since migrations, while the engine retains old
binary layouts. Add the aggregate point limit to song validation/encoding,
song-lane editing, order repeat/duplicate/remapping and import handling.
`songLanes.ts` currently checks only a per-lane cap in `remapSongLanes`; a repeat
can exceed the new aggregate cap while every individual lane remains legal.
Refuse such an edit atomically and explain the total-point limit. Define import
handling explicitly rather than silently trimming valuable points.

Audit `../tools/legacy.ts`, whose old-layout byte arithmetic currently uses
the generated `maxAutomationLanes`, and all fixed-eight fixture builders.
Historical writers must retain an explicit eight-record width; current-version
writers must emit the sparse table. Otherwise contract regeneration can corrupt
legacy conversion and invalidate compatibility tests themselves. Update
`npm run gen`, encoder/decoder tests, saved-song/preset migration, parameter
descriptions and Japanese labels. The UI needs both the 64-lane list and a
way to report the 32,768-point aggregate constraint.

`note_chase.rs` stores held groups by channel, not by lane, so its masks do not
need expansion. It does depend on the controls replayed through `Params` and
`Row::chase`, including new targets and pooled points. Preserve the M13 effective
kick sustain eligibility: `(1-tailLevel)*sustain > 0`. Knock alone must not
make a zero-sustain kick eligible. Restored held kicks get fresh knock state at
the preroll window start, as they get fresh body/tail state; this is not a
historical reconstruction of a knock's old phase.

Control-only prefix replay must not render the new DSP or allocate its storage.
Hidden preroll warms width history and knock through ordinary samples. Compare
full-lane chase against the independent control/note oracle, and verify edited
bank offsets/cursors are restarted correctly. Include lanes 63 and 127 in
replayed control sequences alongside eligibility-changing instrument edits,
boundary launches, pending events and irregular block partitions.

## 10. Goldens to freeze first and compatibility acceptance

Freeze the **actual current M13 working-tree source, contract and inputs**, with
hashes and toolchain provenance, before touching the contract or generated files.
There are existing uncommitted M13/demo changes; a commit name alone is not a
sufficient baseline identifier. Keep native and wasm references separate.

First retain, without replacement, all seventeen existing
`tests/fixtures/m13` streams: **v1–v11**, **deep-station**, **undertow**,
**low-drift**, **halflight**, **undertow-effa102** and **halflight-effa102**.
Their provenance says the original capture engine was M12, so they protect old
behaviour but do not cover audible M13 tail/drive features.

Before implementation, add separately named M13 captures such as:

- `v12-kick-tail`: enabled tail, corrected calibration preset, E, gates,
  note-off, replacement and steal tails, live edits and effective sustain.
- `v12-sub-drive`: enabled drive, ramps to/from exact zero, harmonics, high-note
  fade, glide/N and channel pitch modulation, release/steal behaviour.
- `v12-mixed-chase-preroll`: both M13 features, chase off/on, restored held
  groups, hidden edits/restarts/cancel, pending gates/ratchets and launch status.
- `v12-lanes-routing`: full eight-plus-eight lanes, all precedence/disarming/
  live-release rules, slot compaction, equal and unique ramps, pan, throws,
  both duck routes, oversampling on/off, silence/reactivation and edit loads.
- `v12-low-drift-2026-11-26`, `v12-halflight-2026-11-26`,
  `v12-undertow-2026-11-26` and the current Deep Station snapshot: freeze full
  arrangements plus tails, distinct from earlier demo snapshots.

These are requested **future capture names**, not files created in this review.
Capture exact PCM and relevant status/launch traces using the current M13 engine.
Preserve the established callback schedule for asynchronous preparation tests;
vary ordinary audio partitions without redefining launch timing.

Then require exact same-backend output for versions 1–12 and their neutral v13
equivalents, preserving each source's noteChase default/setting and all earlier
migrations. In particular, packing out unused legacy pattern slots must retain
arming by target. New metadata must install legacy values for the six newly
assigned slots in old blobs irrespective of reserved bytes, including NaN and
infinity, while v13 validates real values and automation eligibility.

Add focused bit-exact zero tests for width and knock after non-zero history;
for width, keep an untouched old-strip reference to catch reordered gain,
pan or send arithmetic. Freeze malformed/maximum-layout acceptance tests too:
old dense v12 at its maximum, sparse v13 empty/full/odd-pattern-count tables,
32768 points accepted and 32769 rejected, per-lane 4096/4097, lane 63 in each
scope, transactional failed loads, and maximum-to-empty bank reuse.

The new enabled DSP additionally needs tolerance-based spectral/mono tests,
state/partition tests and the cost gates above. A zero-bypass golden cannot
establish the new sound, and a passing functional suite cannot establish the
pending M13 or proposed M14 CPU acceptance.
