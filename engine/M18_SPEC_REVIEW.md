**M18 specification review — proposed freeze of §33.1, 28 November 2026**

The proposal is viable with the corrections below. Keep four slots, the 64-byte record, the proposed ID bank, and the 4 MiB upload buffer. Use a stereo-pair insert interface, the existing TPT bell implementation, a separate shelf-slope parameter, finite bypass fades, and explicit topology/edit rules. The largest version-17 blob is **3,847,492 bytes**. ABI 6 and status 7 can remain unchanged, with the preview argument extension documented below.

This is a review, not an implementation or a performance result. I read the engine, `spec/contract.json`, the contract generator, §27.4–27.5, §30 including its accepted exceptions, §32 including its final corrections, §25.1, and the M14/M16 reviews and M17 report. Only this file is written. No builds, benchmarks or state-changing git commands were run. Small in-memory Python calculations used `TMPDIR=$HOME/.cache/dub-techno-sep/tmp`.

**1. Findings that change the draft**

- `src/engine.rs::sample` processes HP, SVF low-pass, drive and bell separately for each side, then volume LFO, then the post-pan width injection and dry/send routing. The insert belongs after the bell and before **volume LFO**, not before a second independent “volume” fader. Keep the existing fader/pan multiplication order in `width::route`.
- An effect interface called independently on L and R is insufficient for stereo-linked compression and chorus. Gather the pair after the bell and call each insert once per stereo frame. This does not require changing the arithmetic of the existing stages.
- The existing bell is a TPT state-variable implementation of a constant-Q peaking response, not a direct-form RBJ biquad. Reuse it; do not rewrite the legacy bell for this milestone.
- Using Q up to 12 as an RBJ shelf slope is invalid: at +24 dB and S=12 the shelf square-root radicand is approximately **−1.879572**. Add a separate S parameter with a safe range.
- `dry + mix*(wet-dry)` does not guarantee bit-identical wet output at mix=1. Both endpoints need explicit branches. A one-pole “10 ms” smoother also does not finish in 10 ms.
- Increasing `lfoShape`'s enum maximum changes the meaning of old normalized lane points. Both pattern and song lanes need migration; merely accepting versions 1–16 is insufficient.
- “Effect costs nothing when off” must mean no effect DSP/coefficient work after shutdown. Address validation, automation and parameter resolution still exist. Similarly, empty slots need a chain-level fast path, not four full control scans per channel-sample.
- Song-chord selection must survive scheduled hits, ratchets, chase and previews. `Hit` currently carries only the chord byte; `dt_preview_on` has no cell-flags argument. Specify both paths now.
- A per-type hidden-control table is panel code. Replace it with declarative visibility metadata if adding a future type is truly to require no new panel code.

The following numbered parts are the proposed normative replacement for §33.1. The gate matrix also replaces the ambiguous parts of §33.4. Tuning goals remain separate from engine correctness.

**2. Slots, IDs and the generic interface**

Freeze `limits.insertSlots=4`, `insertParamSlots=15`, and `limits.songChords=16`. An insert is positional: `(channel, slot)`, zero-based, with no persistent instance ID. Slots process in increasing order. A hole does not terminate the chain.

Each wire record is exactly 64 little-endian bytes:

| Offset | Content |
| --- | --- |
| 0 | `u32 type`; 0 empty, 1 eq; other supported IDs allocated append-only |
| `4+4*i` | `f32 p[i]`, i=0…14 |

There is no parameter 15 and the type is not a parameter. Type 0 has 64 zero bytes, including positive-zero parameter encodings. For nonempty records, unused parameter words are canonical positive zero. Used parameters must be finite and in range; enums/toggles must be integral. Errors: unknown/unsupported type or nonintegral enum → `badEnum`; nonfinite used parameter → `nonFiniteParam`; out-of-range continuous parameter → `limitExceeded`; noncanonical reserved/empty data → `badHeader`. Validate the entire inactive bank before applying it. These stricter canonical-zero rules apply to the new sections only; do not tighten old layouts.

Common parameters:

| Index | Key | Domain/default | Curve and automation | Smoothing |
| --- | --- | --- | --- | --- |
| 0 | `on` | 0 or 1 / 1 | toggle, **explicit `automation:"step"`** | finite 10 ms fade, defined in part 4 |
| 1 | `mix` | [0,1] / 1 | lin, linear | existing 20 ms `Param` one-pole with finite settling rule |

All new entries have `since:17`. Common parameters belong to nonempty slots only. The generator must override its current default of `automation:none` for toggles in the `on` entry, and normalized toggle lane conversion must round just like an enum. Do not change old toggle automation policy globally.

Freeze:

```
insertId(ch,slot,i) = 8192 + 64*ch + 16*slot + i
0 <= ch < 64; 0 <= slot < 4; 0 <= i < 15
```

The reserved envelope is **8192…12287**. The largest valid parameter address is **12286**; every address whose low nibble is 15 is invalid/reserved. Examples: ch0/slot0/on=8192; ch0/slot3/p14=8254; ch63/slot3/p14=12286. Decode `d=id−8192`, `ch=d>>6`, `slot=(d>>4)&3`, `i=d&15`, then validate bounds and the current slot type. Check the original u32 before narrowing to u16.

Keep global IDs, channel banks 256…767 and 2048…3583, instrument IDs 1024…2047, and all previous reservations unchanged. Reserve 4096…8191 rather than silently using it for another purpose. Lane targets remain u16; `laneUnused=65535` is unchanged.

Generate a single Rust/TypeScript codec and **song-aware** metadata resolver: `resolveParam(song,id)`. `src/song.rs::lane_spec` currently knows only static global/channel metadata; an insert address's meaning depends on its slot type. Decode insert records before either lane scope is semantically validated. Update `Params`, `PlayingLane`, `LaneWrites`, chase caches, target masks, target pickers, macros and MIDI paths together. Never route an insert compact key through the current `(key−64)/32` channel calculation.

A convenient compact internal layout is existing keys 0…2111 unchanged, followed by `2112+64*ch+16*slot+i`, including the reserved holes. `TARGET_KEYS=6208`, bitset word count 97, highest usable key 6206. This internal layout is not part of the public ABI. Use separate insert dirty/moving masks and cached values; do not tick 3840 unused controls every sample.

The contract must supply common/type-specific params, enum `{id,key}` options, units, defaults, automation, smoothing, docs, and a generic predicate such as `visibleWhen:{param:"shape",in:[0,1,2]}`. No key-specific panel switch for hiding controls. Keys/IDs/index meanings are permanent. The generic renderer may derive widget type from curve, with a declarative selector source for channel references. EQ curve drawing is an optional visualization capability; an unrecognized response visualization must not prevent generic controls from rendering.

Freeze this internal processing interface now (implementation language/type names are illustrative):

```
prepare(params, context, coefficientRefresh)
processStereo([left,right], context) -> [left,right]
advanceControls(context)             // also on silent strips
audioIsIdle() -> bool
clear(reason)                       // bounded; no allocation
```

`context` includes sample rate, absolute/private audio frame, song beat position/BPM, channel and slot indices, and a read-only view of this frame's **pre-strip voice buses** for optional future sidechain selection. All voice buses already exist before the strip loop. A sidechain may not read a later channel's processed output: that would introduce channel-order dependence or cycles. No allocation, memory growth, resource acquisition or unbounded clear occurs in render/load callbacks. Effect-owned RNG must be independent of the legacy song/voice streams.

All M18 insert types have **zero dry-path latency**. A modulation delay inside a chorus is part of its wet response, not host delay compensation. The record holds settings, never filter histories, envelopes, delay lines or saved runtime state.

**3. Version-17 layout, validation and upload size**

All existing header fields and counts remain. Let N=channels (1…64), P=patterns (1…64), O=orders (1…128), A=total pattern-lane records (0…64P), S=song lanes (0…64), Q=total song-lane points (0…32768, each lane ≤4096), and `align4(x)=4*ceil(x/4)`. Use checked integer arithmetic before reads.

| Section, in this exact order | Offset | Bytes |
| --- | --- | ---: |
| Header | 0 | 64 |
| Global params | 64 | 256 |
| N channel records | 320 | 128N |
| Inserts, channel-major then slot-major | `F=320+128N` | 256N |
| 16 instruments, unchanged records | `I=320+384N` | 4096 |
| 16 song-chord records | `H=I+4096` | 128 |
| Orders, then zero padding | `D=H+128=4544+384N` | `align4(2O)` |
| Pattern cells, pattern/row/channel order | `C=align4(D+2O)` | 768NP |
| Pattern-lane u16 counts, zero-padded | `L=C+768NP` | `align4(2P)` |
| Active pattern-lane records | `R=L+align4(2P)` | 132A |
| Song-lane suffix, present even at S=0 | `U=R+132A` | 4 |
| Song-lane headers interleaved with their points | `U+4` | 8S+4Q |

```
totalLength = align4(4544 + 384N + 2O)
            + 768NP + align4(2P) + 132A + 4 + 8S + 4Q
```

The song-chord section is fixed-size and before the orders, not a second variable suffix. The existing final song-lane decoder can continue enforcing end-of-buffer after its last point. Validate inserts/chords before lane target lookup and event use, even if the physical validation pass chooses another order. Preserve sparse lane counts, exact final length, zero padding, duplicate-target checks, order references, point ordering and all existing bounds. Reject truncation and trailing bytes. A rejected bank must not change active audio, revision or chase, apart from existing error reporting.

At all maxima:

| Component | Bytes |
| --- | ---: |
| Header + globals | 320 |
| Channel records | 8192 |
| Inserts | 16384 |
| Instruments | 4096 |
| Song chords | 128 |
| Orders | 256 |
| Cells | 3145728 |
| Lane counts | 128 |
| Pattern lanes | 540672 |
| Song-lane suffix and headers | 516 |
| Song-lane points | 131072 |
| **Total** | **3847492** |
| **4 MiB capacity minus total** | **346812** |

Maximum offsets are F=8512, I=24896, H=28992, D=29120, C=29376, L=3175104, R=3175232, U=3715904. This is M16/M17's 3,830,980-byte maximum plus 16,384+128. No upload-capacity increase, sparse-pattern redesign or ABI buffer change is needed. Both 16-record and 4N-record sections are present even if all entries are empty.

Versions 1–16 use their original layout calculations, with no new physical sections. Do not overwrite fixed historical offsets in generated code. In memory they receive all-empty inserts, all-unused song chords, and `widthTopHz=20000`.

**4. Chain placement, on/mix and edits**

For each channel, retain the existing independent HP → SVF filter → drive → bell calculations and gather their two results. Drive oversampling still upsamples/downsamples only its existing nonlinear path; inserts run at the host rate after that output. Then process slots 0…3 on the pair, apply the existing volume LFO to each side, and enter the unchanged post-pan width/fader/send routing. Throws remain pre-strip/pre-fader, with their existing volume-LFO, mute and duck arithmetic. Inserts do not affect throws or the existing pre-strip duck detector.

For an empty chain, take the original loop/body directly. Avoid even arithmetic with identity gains on that path. The conceptual order is:

```
voice bus -> HP -> filter -> drive -> bell -> inserts -> volume LFO
          -> existing pan/width injection and dry/send gains -> sends
```

The actual `width::route` multiplication order, `x*gain*pan` and separately scaled injection, is normative for compatibility; the diagram is not permission to reassociate it.

Let `B=max(1,ceil(0.010*sr))`. The host owns an on-envelope `e∈[0,1]`, initialized to the stored on value at replace/init. For an on target change, capture the current envelope `e0`, target t∈{0,1}, and age k=0. Each subsequent rendered/control sample uses `k=min(k+1,B)` and `e=e0+(t−e0)*k/B`; when k=B assign **t exactly**. Retarget from current e. This is a fixed-duration linear fade, not the current generic `Param` toggle behavior. For silence, advance the same finite clock without effect DSP. The first changed sample is 1/B into the fade. The duration is at most 10 ms plus one sample rounding.

Mix uses the existing M17 one-pole recurrence in physical units:

```
alpha = 1 - exp(-1/(0.020*sr))
next = m + alpha*(targetMix-m)
m = targetMix if next==m or abs(targetMix-next)<1e-7*max(1,abs(targetMix))
    else next
w = e*m
y = dry                         if w==0
    wet                         if w==1
    dry + w*(wet-dry)            otherwise
```

Apply identical w to L/R; this is a linear, correlated-signal crossfade, not equal power. `on=1,mix=1` gives the type's output bit for bit, and settled on=0 gives the input bit for bit, including signed zero. The promise is about the local slot, not the entire downstream render. At mix=0 with on still enabled, output is exact dry but **DSP remains warm**. This deliberate policy prevents stale chorus/delay/compressor histories when mix returns. Do not advertise mix=0 as CPU bypass.

Continue processing the wet path during on fade-out. At e=0 and target on=0, clear/invalidate audio histories once and stop DSP and coefficient generation. Parameter/lane targets still resolve and smooth. Re-enabling prepares from the current controls, starts with cleared histories and fades in; it does not resurrect an old tail. This tail-cut policy is common to every type. A neutral bell/shelf at db=0 may return exact input, but still tracks its filter state while on, like the existing bell. No extra “neutral means clear state” optimization without an exactness proof.

For EQ `shape` and HP/LP `slope` changes while audible, use two preallocated complete EQ paths. Start the incoming topology from zero at current smoothed continuous controls; crossfade old to new with the same B-frame finite interpolation, with explicit endpoints. Process both from the same dry pair; apply host on/mix **after** this topology fade. While a topology fade runs, coalesce further shape/slope edits to the latest requested tuple, then start the next fade after completion. Do not allocate arbitrarily many overlapping paths. Continuous controls update both paths on the coefficient grid. An inaudible on=0 slot installs the latest topology immediately; mix=0 alone does not disable its DSP. Irrelevant slope edits on non-HP/LP shapes update the stored value without starting a fade.

For M18, adding/removing/retyping/reordering slots is a **structural edit requiring replace mode**, like a channel-count change. The UI performs it stopped, remaps references atomically and retains undo. An edit load changing the slot-type vector returns `badHeader` without application. A same-type reorder cannot be detected from the wire record; the host must use replace for all reorder operations, even when types match. Ordinary same-slot parameter edits retain histories and smooth as above. Copy/paste replaces the destination chain and its references consistently. This is a conscious first-release UX restriction: the existing record has no instance identity, so it cannot promise state-preserving drag/reorder while playing. Live structural editing later can be implemented with bounded whole-chain transitions without changing the wire record or parameter IDs, but is not free work in M18.

**5. EQ type 1: exact filters and tests**

Keep shape IDs 0 bell, 1 lowShelf, 2 highShelf, 3 highPass, 4 lowPass, 5 notch. Freeze:

| Index | Key | Min…max / default | Curve | Smoothing; visibility |
| --- | --- | --- | --- | --- |
| 2 | shape | 0…5 / 0 | enum | immediate target; topology fade |
| 3 | hz | 20…20000 / 1000 Hz | exp | 30 ms; all shapes |
| 4 | db | −24…24 / 0 dB | bipolar | 30 ms; bell and shelves |
| 5 | q | 0.3…12 / **0.707** | exp | 30 ms; bell, HP, LP, notch |
| 6 | slope | 0…1 / 0 | enum: 12,24 | topology fade; HP/LP |
| 7 | shelfSlope | 0.1…1 / **1** | lin | 30 ms; shelves |
| 8…14 | reserved | positive zero | — | invalid targets |

Every continuous parameter uses the existing physical-domain one-pole/settling rule with alpha `1−exp(−1/(0.030*sr))`. “exp” is the control/lane mapping, not log-domain smoothing. Hidden but defined parameters remain legal stored/automation targets; hiding does not destroy their values.

Use the engine's TPT state-variable primitive for all shapes. Coefficients refresh on the existing private audio-frame grid `(audio_frame & 15)==0` or its existing dirty refresh; coefficient caches avoid transcendental work when effective controls are unchanged. Newly enabled/topology paths must be configured before their first process call. No direct coefficient interpolation across incompatible topologies.

The following formulas specify the filter exactly. Per section, shared stereo coefficients and independent histories `(s1,s2)` per side:

```
f = min(smoothedHz, 0.45*sr)
g0 = tan(pi*f/sr)
a1 = 1/(1 + g*(g+k)); a2 = g*a1; a3 = g*a2
v3 = x-s2
band = a1*s1 + a2*v3
low = s2 + a2*s1 + a3*v3
s1 = zap(2*band-s1); s2 = zap(2*low-s2)
zap(v) = 0 if abs(v)<1e-20 else v
```

For HP, LP and notch, `g=g0`, `k=1/q`. Outputs are HP=`x−k*band−low`, LP=`low`, notch=`x−k*band`. The 24 setting applies only to HP/LP: cascade **two identical sections**, each with the displayed q and f. It is not a fourth-order Butterworth design with two unequal Qs. At q=0.707 the nominal corner is approximately −3.012 dB for one section and −6.023 dB for two. Label it “24 dB/oct, cascaded” rather than implying a −3 dB corner. At q=12 substantial resonance is intentional; finite-output/headroom tests must include it.

For bell, use `Bell::configure_q` and `Bell::process` unchanged, sharing the underlying implementation rather than duplicating a close equivalent:

```
A = 10^(db/40); g=g0; k=1/(q*A)
gain = (A*A-1)*k
out = x if gain==0 else x+gain*band
```

Preserve the legacy f32 calculation/expression order and neutral branch, including Q=0.707, on the built-in path. Equal control trajectories and initial histories should then produce identical isolated bell output; a 0.05 dB response tolerance remains useful for an independently measured whole-strip comparison. M17's accepted acceptance uses **Q=5**, not the earlier Q=4 proposal.

For shelves, define `A=10^(db/40)`, `k=sqrt((A+1/A)*(1/S−1)+2)` with S=`shelfSlope`:

```
lowShelf:  g=g0/sqrt(A)
           out=x + k*(A-1)*band + (A*A-1)*low
highShelf: g=g0*sqrt(A)
           out=A*A*x + k*(A-A*A)*band + (1-A*A)*low
```

Return x explicitly at db=0, while maintaining the section's histories. These are TPT realizations of the same shelf transfer functions as the [W3C Audio EQ Cookbook](https://www.w3.org/TR/audio-eq-cookbook/). Its S definition permits a monotonic shelf up to S=1; using the draft's Q range as S can make the coefficients non-real. I independently checked the above bilinear-domain shelf transfer functions against the cookbook coefficients at ±12/±24 dB, S=.1/.5/1, cutoffs 20/1000/20000 Hz and six response frequencies at 48 kHz: maximum double-precision magnitude discrepancy was below 1e-9 dB. This is an equation check, not a rendered f32 or CPU measurement.

Do not clamp the shelf's internal g to `tan(.45*pi)` after scaling by A: the **user frequency** is clamped; another clamp would change the shelf response. Refactor the primitive to accept g and k if needed, retaining the existing bell's configure arithmetic. Two stereo sections per path suffice for every topology.

Engine response acceptance at 48 kHz, settled controls, on=mix=1:

- Bell: 933 Hz, −9 dB, Q=5; compare isolated bell samples and 40 Hz…16 kHz response to the M17 bell, magnitude difference ≤0.05 dB.
- Shelves: hz=1000, S=1, db=±12; at 1000 Hz measure ±6±0.2 dB. Check DC/Nyquist limits and monotonicity for S=.1,.5,1 and both signs.
- HP/LP: hz=1000, q=.707; corner −3±.2 dB (one), −6±.3 dB (two). At 500 and 2000 Hz, require the two-section response in dB to equal twice the one-section response within .1 dB. Replace “twice the slope an octave beyond”: the local slope near the corner is not exactly the asymptotic 12/24 dB/oct, and bilinear warping matters.
- Notch: hz=1000, q=2, at least 30 dB attenuation at precisely the center. Use a settled sinusoid or analytic transfer/impulse measurement; a random-noise FFT bin need not fall exactly at the notch.
- Evaluate 8, 22.05, 44.1, 48, 96 and 192 kHz, extreme legal gains/Q/cutoffs, 16-sample-grid modulation, simultaneous on/mix and queued topology changes. Require finite output, cleared-state repeatability, and exact idle-on/off comparisons. Report resonant peak gain rather than falsely expecting unity output for q=12.

Use coherent sinusoidal/impulse tests with documented settling and frequency resolution for numerical acceptance; seeded white noise is supplementary. No PSD window, FFT length or bin-centering was specified in the draft, so its white-noise wording alone is not a reproducible test. Halflight's sixth/third harmonic targets remain a separate tuning acceptance and are not a consequence of choosing a biquad formula.

**6. Width upper edge**

Channel index 26 `widthTopHz`: min=100, max=20000, default=legacy=20000 Hz, curve exp, smoothMs=20, since=17, linear automation. Keep channel index 23 `widthHz` and all existing semantics.

Let m be the existing post-pan mid and D the existing feed-forward delay/tap fade. Set `h=HP(D(m))` using the existing high-pass. When enabled, apply a mono TPT Butterworth low-pass to h, using part 5's low output, `g=tan(pi*min(top,.45*sr)/sr)`, `k=sqrt(2)`. The injection is `width * selectedSide`; the original side of the source is untouched. No extra delay buffer or dry-path latency is added.

**20000 is an off sentinel, not an audible 20 kHz low-pass.** Decide bypass from the resolved target exactly equal to 20000, not from a frequency epsilon, Nyquist clamp, or a smoothed value passing near 20000. At initial/load bypass, execute the original `width * hp.process(delayed)` expression without calling the LP. This must hold at all supported rates, including 8 kHz.

Use a separate LP wet envelope b with `W=max(1,ceil(.020*sr))` and the finite retarget-from-current ramp of part 4, duration W. Target b=0 for the sentinel, b=1 otherwise. On entry from settled bypass, clear the LP, initialize its cutoff to the requested non-sentinel Hz, configure it immediately, then fade in. While enabled, smooth cutoff with the existing 20 ms physical-domain `Param` recurrence and refresh coefficients on the 16-sample grid. On transition to the sentinel, hold the current cutoff throughout fade-out: do not sweep it to 20 kHz. If reversed before completion, retain history and resume smoothing toward the new enabled cutoff.

```
selectedSide = h                     if b==0
             LP(h)                  if b==1
             h+b*(LP(h)-h)           otherwise
```

At settled b=0, invalidate the LP once and skip it. Width=0 uses the existing O(1) widener invalidation and also clears this LP/fade state; a later width activation installs the then-current target. After disabling the top LP and its finite fade finishing, the exact M17 widener path resumes even if the LP previously had history. This additional envelope is essential: smoothing a cutoff alone does not make a switch from filtered signal to bypass click-free.

Do not couple widthHz and widthTopHz by clamping one to the other. Equal/reversed edges are legal overlapping filters with more attenuation, not an ideal brick-wall band. The UI may explain this; moving one edge must not silently rewrite another lane.

For the draft's 48 kHz, width=1, HP=100, LP=150 centered-mono test, the added LP changes side magnitude by **−0.782816 dB at 100 Hz** and **−24.107674 dB at 600 Hz**. These are calculations using `r=tan(pi*f/sr)/tan(pi*150/sr)`, attenuation `−10*log10(1+r^4)`, not renders. They meet the proposed ≤3 dB/≥12 dB tests. Check ordinary-send and dry mono sums to existing rounding tolerance, hard pan, retained stereo side, and throws separately. Undertow's band-energy tuning goal cannot be guaranteed from two frequency samples.

**7. New LFO shapes and finite jump smoothing**

IDs 0…2 retain their exact implementations, random draws and phase arithmetic. Append 3 sawDown, 4 sawUp, 5 square. Raw phase p is:

```
synced: frac(synced_beats / DIVISIONS[lfoSync] + lfoPhase)
free:   existing running phase (lfoPhase remains ignored)
sawDown: 1-2*p
sawUp:   2*p-1
square:  +1 for p<.5, otherwise -1
```

Preserve `synced_beats=(order*64+row+fraction)/4` and the existing row/swing/private-clock calculation; do not introduce a second free-running oscillator for synced shapes. Phase offset 1 equals 0 for these periodic shapes. Existing smoothRandom's cycle/hash behavior at offset 1 stays as it is.

Freeze a **finite discontinuity correction**, not a 1 ms one-pole on the entire LFO. Let `J=max(1,ceil(.001*sr))`, raw waveform r, previous emitted waveform yPrev, stored correction c and age k. At a discontinuity sample, set `c=yPrev−r`, k=0. Emit `clamp(r+c*(1−k/J),−1,1)` for k<J, then increment k; at k=J emit r directly and clear c. No jump: emit r unless an earlier correction is still running. A second jump restarts from the last emitted value, so storage and work stay bounded. This follows the continuing ramp rather than holding a fixed new target. From the event sample to exact raw output is J samples, ≤1 ms plus sample rounding, comfortably below 1.5 ms.

Events are a wrap for either saw, a half-cycle/wrap for square, or a discontinuous phase relocation from song/order/pattern wrap, sync mode/division, lfoPhase or new-shape edits. Detect crossings using cycle/half-cycle indices and the clock/edit event, not by a heuristic threshold on the raw difference. Ordinary row boundaries with continuous phase are not events. A BPM change without a phase relocation changes the slope, not the value, so it does not trigger a correction. Entering a new shape from another shape also starts a correction from the last waveform if it was being evaluated. Returning to shapes 0…2 uses their existing immediate selection semantics; no claim of a new transition guarantee is made for the legacy path.

At reset or first activation after depth was settled zero, initialize yPrev to the current raw value and clear correction. This avoids a startup fade from an invented phase; depth already has its existing 50 ms smoothing. While modulation is active, advance corrections and clocks on silent channels too. Depth/target mapping is unchanged: for volume, `gain=1−depth*(1−wave)/2`; do not interpret raw bipolar wave values as dB. Cutoff/send/pan targets retain their existing additional parameter smoothing; pitch retains its existing ratio mapping.

The acceptance sentence mixes linear waveform values and dB and lacks a depth/tempo. Replace it with: at 48 kHz, 120 BPM, lfoSync=1 (one cycle per 1/16 note), phase=0, settled depth=.6 on volume, sample the gain at p=1/8,3/8,5/8,7/8, away from the correction. Require `20*log10(1−.6*p)` for sawDown within .2 dB. Also compare raw wave to `1−2p` within 1e-6 outside correction intervals. Test 40 and 240 BPM, all sync divisions, free rates .005 and 8 Hz, phase .25/.5/1, jumps and retargeting at every sample offset in a 128-frame block. Square plateaux and both edges must finish within J samples. The waveform is continuous between these observation points, not a four-step sequencer.

“Four 64ths per 16th” means note lengths; §25.1's complex-demodulation bins per 64th **of a beat** are a different analysis grid. Preserve the Halflight target as a separate measured tuning fixture with its stated window, source render and tempo. A saw is a useful degree of freedom; it is not proof of the requested sideband amplitudes.

Non-preroll note chase restores controls/held voices, not historic audio-filter or jump-correction state. Initialize the new correction as above at launch; do not promise sample identity within 1 ms of a jump against uninterrupted audio. Preroll evaluates it on the private audio clock; after at least J samples of matching history its result must match that oracle. This is the same distinction between control chase and full-DSP preroll already needed for the bell/width, now explicit for LFO correction.

**8. Song chords and event identity**

Each of the 16 records at H is exactly:

| Byte | Meaning |
| --- | --- |
| 0 | u8 count, 0 unused or 1…6 |
| 1…6 | six signed i8 semitone intervals |
| 7 | reserved zero |

Used intervals are **strictly ascending**, distinct, each −24…+48. Root interval 0 is optional. Unused interval bytes are zero; a count-0 record is eight zero bytes. Names are only in song JSON. Invalid count/range/order/padding → `badHeader`; truncation → `badLength`. Keep the range: signed i8 covers it, it supports the proposed voicing, and widening the field is unnecessary. The draft's two-octave keyboard cannot edit that entire six-octave span; provide octave paging/scrolling or numeric editing.

For v17, flags allow only bits 0 and 1. Bit 0 remains the UI lock. Bit 1 selects the song table; chord low nibble is a **zero-based index including 0**. With bit 1 clear, low nibble 0 remains no chord and 1…15 retain built-ins. Unknown bits → `badCell`. On empty/note-off cells the flag/chord is syntactically valid but has no triggering effect. A reference to an unused song slot yields the cell's root alone and ignores inversion/spread/drop, matching the built-in “none” fallback. A used one-interval chord still applies the normal voicing operations, including drop.

Share the existing voicing transformation over an input interval slice. Track `(pitch, originalMemberIndex)` and sort that pair exactly as `scheduler::chord_members` does:

1. Add intervals to root; preserve interval index as member identity.
2. Raise the first `min(inversion,count−1)` members by 12 and sort.
3. If spread, raise odd sorted indices by 12 and sort.
4. If drop, lower the highest member by 12 and sort.

Do not deduplicate after voicing. Member-level envelopes/levels and slide assignment depend on identity, even if two notes coincide. Do not clamp resulting pitches to MIDI 1…127: the existing implementation keeps i32 pitches then converts to oscillator pitch. Test both interval extremes with roots 1 and 127. Apply song chords only where built-ins apply: normal playback currently expands stab/atmos (types 5/8); non-chord instruments retain their single-note behavior. Note chase currently excludes atmos from held-note restoration by design; this feature must not silently broaden that policy.

The draft's example is **correct**, including drop: B3=59 plus `[0,5,8,12,17]` gives `[59,64,67,71,76]`; drop gives `[59,64,64,67,71]` = B3 E4 E4 G4 B4. The two E4s are separate members/voices, subject to the existing global 32-voice limit and stealing. Acceptance must name a chord-capable instrument and leave enough voices free.

Carry song/built-in selection through Cell → frozen Row → Hit → ratchets/events → voice expansion and chase. A robust implementation freezes the selected interval record into the scheduled hit (count plus six intervals plus a selection marker), then uses the same record for ratchets and deferred chase materialization. This avoids changing a queued negative-microtime note when a table edit is applied. Keep the existing built-in fast path and member identities; do not serialize runtime payloads into the blob. Existing voices retain their launched pitches across chord-table edits; newly scheduled row snapshots use the new table. Same-count chord-table edits may use edit mode and restart an in-progress chase as existing edits do. They do not retune held notes.

For previews, retain the exported u32 `chord` argument and freeze **bit 8 = songChord**, bits 0…7 = existing chord byte, all higher bits zero. Values 0…255 retain their exact meaning. Accept 256…511 only for an active v17 song, resolve the song table and freeze the same hit payload. Validate the u32 before narrowing. Update the web/worklet packing and generated ABI documentation; do not squeeze bit 1 into the chord byte itself. This is a backward-compatible extension of formerly invalid inputs, with no signature/buffer/status change. A new host must load the v17 song successfully before offering that preview mode; an M17 engine rejects that load. Export/signature compatibility alone is not feature negotiation.

Deleting a song chord clears its slot, not compacts the table. Moving/replacing indices requires rewriting all affected cells as one undo operation. Copying cells between songs must remap/copy the referenced intervals, not blindly copy an index whose destination meaning differs.

**9. Lane, override, state and idle rules**

Reject an insert lane at load with `badLane` if the blob is older than 17, ch≥N, slot invalid/empty, index=15, or the selected type has no such parameter. Do this for both lane scopes, including zero-point active records. Reject duplicate targets within a pattern or within song lanes; allow a pattern and song lane for the same target with existing precedence. `on`, `shape` and `slope` are step only. `mix`, hz, db, q and shelfSlope support step/linear normalized interpolation. Irrelevant-but-defined EQ controls are still valid. This avoids a shape automation change invalidating its own other lanes.

Keep existing normalized point mapping (`q/65534`, exponential/linear/bipolar mapping, rounded enums/toggles), song/pattern precedence, lane cancellation/rearming, transport resets and live-over-sequence-over-base behavior. Insert controls do not gain tracker command letters or a new channel-LFO target bank in M18. Macros and MIDI address the same resolver and live interface. Invalid live addresses are ignored as today; NaN releases an override only after validating its address, infinities are rejected, finite values clamp/round to the resolved type's spec. Do not interpret NaN as a persisted setting.

Removing/changing/moving slots must remove/remap **both lane scopes, macros, MIDI bindings, recorded targets and live overrides**, including host-side cached overrides that could otherwise be resent. A type change discards even numerically matching param indices: eq.hz is not chorus.rate. The UI's confirmation/undo policy is for the later implementation, not an action requested in this review. Replace loads reset engine overrides and histories; changes must reach the audio thread as one revision, not a succession of invalid intermediate songs.

Extend the M16 exact idle rule, rather than testing audible level against an epsilon. A strip may skip sample DSP only if its voice and throw inputs are exactly zero; HP, SVF, bell, drive and width histories satisfy their existing idle predicates; all enabled insert paths and topology fades have no possible future output on zero input; and the new width LP is also idle. Respect existing zap behavior; do not add an earlier tail cutoff. `on=0` after its completed clear is idle regardless of a type's former history. `mix=0,on=1` alone is not idle.

All necessary clocks keep advancing outside skipped DSP: parameter smoothing/lanes/overrides, LFO phase/RNG/correction, on/mix fades, topology selection clocks, width tap/top fades and any effect-local clock needed on wake. An optimization may advance a zero-output fade without executing its filters, but must match the no-skip reference exactly. A new nonzero voice/throw, sidechain activity, live edit or generated signal must wake the appropriate strip. Future effect `audioIsIdle` must account for delay-buffer valid horizons, envelopes, feedback, internal oscillators and sidechain dependencies; two zero filter registers are not a universal predicate. A chorus on silence can advance phase without reading/writing known-zero memory.

Ordinary stop releases voices/cancels lanes and permits insert/filter tails to drain, as the current bell does. Ordinary play retains applicable release/effect tails; do not introduce an unconditional insert clear there. Panic, replace, full audio clear, hidden-preroll initialization/cancel/restart and nonfinite recovery must cover all new histories and pending fades. Make `reset_strips`/touched tracking include insert-only activity, so a slot tail cannot evade clearing because fixed channel controls were untouched. Clearing restores current controls/topology without stale pending output. Nonfinite recovery reports the existing output-error flag and silences the bad path.

Control-only prefix chase resolves insert params and lane precedence without running EQ on imaginary audio. Preroll executes the real chain and all clocks at the private audio-frame grid. Neither path can allocate. Test skip enabled versus forced processing sample-for-sample through impulses, silence, extreme-Q tails, bypass, topology changes, sidechain wake, lane-only edits, stop/play, panic and chase/preroll restarts.

**10. Concrete future-type contract**

**Yes for bounded parametric effects such as the three named examples; no claim of unlimited arbitrary plug-ins.** Fifteen floats provide 13 type-specific controls in addition to on/mix. Runtime state size is independent of the record and may grow in a new engine build. No new slot field, parameter-bank rule, generic control component or export is required for these examples:

| Example future type | Concrete indices 2 onward fitting the record | State/interface requirement |
| --- | --- | --- |
| Compressor | 2 thresholdDb, 3 ratio, 4 attackMs, 5 releaseMs, 6 kneeDb, 7 makeupDb, 8 detectorMode enum, 9 stereoLink, 10 sidechainHpHz, 11 source enum (0…63 channel; 64 self), 12 autoMakeup toggle; 13–14 unused | Stereo pair detector/envelope and optional pre-strip sidechain bus; no lookahead; no output latency |
| Chorus | 2 rateHz, 3 depthMs, 4 delayMs, 5 feedback, 6 stereoPhase, 7 hpHz, 8 lpHz, 9 waveform enum, 10 sync enum; 11–14 unused | Two fractional delay lines, feedback/filter history and independent LFO phase; pair processing; buffers allocated at init |
| Bit crusher | 2 bits, 3 holdFrames, 4 dither, 5 quantizer enum, 6 jitter, 7 stereoLink; 8–14 unused | Two held samples, counter/phase and per-slot deterministic RNG; no changes to legacy random streams |

These are feasibility examples, not assignments of final ranges or promised M18 types. Assign each an immutable nonzero u32 type ID; leave common indices and semantics fixed. Implement DSP/prepare/idle/clear, add contract metadata, labels and optional presets, and regenerate. The generic panel builds them from data. An optional analyzer display or bespoke editor is not required for the effect to function. Add declarative visibility/channel-selector support now, rather than introducing a per-type React/TypeScript callback later.

For a concrete memory bound, a stereo chorus with maximum **50 ms** wet read delay and two interpolation guard samples needs `2*(ceil(.050*sr)+2)` f32 per instance. At 192 kHz this is 19,204 floats = **76,816 bytes per slot**, or **19,664,896 bytes for 256 slots**, before metadata. This is a sizing calculation, not M18 allocation. An engine adding that type must provision/check its memory in `dt_init`, including any simultaneous transition copies, and fail cleanly with `outOfMemory`; it cannot allocate its delay line on an audio-thread “Add Effect” action. A tagged state/handle into a preallocated pool is preferable to pretending a 64-byte serialized record also bounds DSP state. A future build can allocate a larger pool without changing the serialized format or calling interface.

To keep **wire version 17** usable for later types, define `since` as the minimum compatible wire layout, not the release date. A later new type can also have `since:17`; supported type IDs are determined by the host/engine's generated capability table. An older reader rejects its unknown type with `badEnum`, never treats it as empty. Bind web metadata to the shipped engine build and handle a rejected load explicitly. `acceptedVersions` alone does not promise support for every future type. If the project prefers semantic version bumps per milestone, the same record/layout can be reused under later version numbers, but that is not needed to encode a new type.

Freeze each type's complete schema when introduced. Do not later repurpose reserved parameter zeros as a new nonzero-default parameter on the same type ID: an old v17 record contains zeros and carries no per-type schema version. Use a new type ID for an incompatible schema/meaning/default change, with explicit host migration. Global/insert IDs remain positional, while resolving their param meaning always includes the selected type.

Limits of this promise: more than 13 type-specific scalars, arbitrary impulse responses/assets, arbitrary routing graphs, more than four slots, custom editors required for operation, and latency-compensated/lookahead processors need a separate extension design. A self-contained zero-latency compressor, stereo chorus and crusher do not. External sidechain references within the pre-strip bus view are already covered. The generic host crossfade assumes wet/dry timing compatibility and does not secretly perform latency compensation. Do not reserve an unimplemented “latencyFrames” scalar and imply that makes compensation work.

**11. Memory and CPU cost estimate**

Four slots are a reasonable explicit bound, not a claim that 256 active effects are inexpensive. The wire cost is exactly **16 KiB at N=64**, plus 128 bytes for chords; two decoded banks need 33,024 bytes of new settings payload. No DSP state is doubled merely because there are two song banks.

The following is a conservative **implementation allocation budget**, not `size_of` measurements of unwritten structs. It makes a maximum-memory proposal concrete and leaves alignment/slack. Freeze an M18 incremental allocation target of **≤512 KiB**, excluding existing engine buffers and including both song banks. Verify actual native/wasm layouts in implementation.

| New storage allowance at 64 channels | Bytes | Derivation |
| --- | ---: | --- |
| Two settings/chord banks | 33024 | 2*(256*64+128) |
| Full insert parameter state | 245760 | 256*15*64; 64-byte budget per layered Param |
| Cached resolved sample values | 15360 | 256*15*4 |
| Two EQ topology paths per slot | 65536 | 256*2*128; each allowance covers two stereo TPT sections, coefficients/cache |
| Common slot envelopes/metadata | 16384 | 256*64 |
| Extra dense target masks/chase pending data | 82432 | 4096*(16-byte target mask+4-byte pending value)+512-byte bitset |
| Width LP state/fade/cache | 8192 | 64*128 |
| LFO jump correction/cache | 4096 | 64*64 |
| Dirty masks/event payload additions/other small state | 8192 | explicit reserve; measure actual Hit/Queue/voice/chase growth |
| **Accounted allowance** | **478976** | **467.75 KiB**, leaving 45,312 bytes under 512 KiB |

This budget deliberately uses 64 bytes per Param rather than assuming Rust field layout. Current `Param` fields would typically occupy about 48 bytes, but that is not a wire or ABI guarantee. The two topology paths are needed even when most time only one is active. Any event-payload duplication larger than its allowance must use the remaining slack or be redesigned/reported; do not hide stack temporaries or a second control copy. The target table's 4096 new entries need not imply 4096 per-sample scans. The per-channel width delay allocation already exists and is not charged twice.

Worst steady EQ work at 64 channels, four slots each, HP slope=24, all histories active, on=mix=1:

```
64 channels * 4 slots * 2 sides * 2 sections = 1024 mono-section updates/frame
```

Counting part 5's scalar recurrence literally, one TPT section uses 6 multiplies and 6 adds/subtracts for band/low/state; HP output adds one multiply and two subtracts. Thus HP24 costs **7168 multiplies +8192 adds/subtracts per stereo engine frame**, or **917,504 multiplies +1,048,576 adds/subtracts per 128-frame block**, plus state loads/stores, zero/zap tests, dispatch and control work. LP24 costs 6144 of each per frame. At 48/96/192 kHz this is 49.152/98.304/196.608 million mono-section updates/second. Cascaded coefficients are shared between the two sections and sides.

Worst simultaneous topology fades can double that section work for up to B samples, plus pair crossfades (up to two subtracts, two multiplies, two adds per slot/frame). A non-endpoint on/mix adds w calculation and two similar lerps. A frozen steady workload is therefore not the worst callback workload. Shape/slope queues bound the multiplier at two active paths, rather than allowing repeated edits to grow it indefinitely.

If all 256 slots' frequency/Q targets are still smoothing after a bulk live edit, the 16-sample grid allows up to **2048 coefficient-set refreshes per 128-frame block**, or 768,000/1,536,000/3,072,000 sets per second at 48/96/192 kHz. HP/LP use a tan and divisions per changed set; bell adds pow, shelves add pow/sqrt; identical cascaded sections share the result. Stationary settings cache these calculations. Only 128 simultaneous pattern+song lanes exist, but bulk live/base edits can temporarily move more than 128 controls. Include that distinction in timing fixtures.

These are source-expression operation counts, not cycle counts. Compiler fusion, transcendental cost, memory traffic, branches and the existing 32 voices make a microsecond prediction unjustified without measurement. In particular, do not assert that this 256-effect maximum fits the retained 950 µs budget merely because 16 KiB of records fits. At most 32 primary voices exist, but all 64 strips can have histories/fade audio, so the cost scenario is reachable. Empty/off paths eliminate their DSP; modest bookkeeping still needs the ≤1% retained regression gate.

**12. Gate workloads to freeze before implementation**

These are requested future validations, **not runs performed in this review**. Retain the M13–M17 fixtures, six current demos and pre-change source/wasm/input hashes. `915024cc…` is the accepted M17 wasm SHA-256 prefix reported in `M17_REPORT.md`, not a git revision to check out. Preserve the matching bench artifact/toolchain. Capture before editing DSP.

Use the M16 review's instrument/global fixture settings, note 33, velocity 32, scale 1, rate matrix and actual 128-frame versus 128 one-frame-call distinction. Assert measured voice/fade/strip occupancy. A 64-channel file is not evidence of 64 simultaneously sounding primary voices. Use A16=0…15, B16=48…63, A32=0…31, B32=32…63; repeat high-bank functional variants.

For new EQ steady fixtures: bell=(933 Hz,−9 dB,Q5); HP/LP24=(1000 Hz,Q.707); stress=(20/20000 Hz,Q12). On=mix=1 unless stated. For 128 distinct moving lanes, one hz and one q target per channel, 64 per scope, slot0 EQ; normalized point k for lane i is `1000+((379*i+7919*k)%62000)`. For N16/32, distribute over multiple slots, never duplicate effective targets. Also test 128 moving mix/db/on/shape/slope cases and bulk all-slot live edits separately.

| Gate | Frozen cases and pass criterion |
| --- | --- |
| Compatibility/unused | Old v1…16 fixture bytes and new v17 equivalents with no inserts, top=20000, shapes 0…2, no songChord flags. Exact per-backend PCM/status/event results, old RNG consumption, no new allocation. Retained ordinary audio medians M18/M17 ≤1.01 in at least five alternating pairs. |
| Empty/off capacity | N=1,16,64; empty chains, then full EQ records with settled on=0; no lanes, then moving controls on off slots; silence and post-tail silence. No EQ process/coeff refresh on settled off slots. Empty extras keep M16 padding budget ≤min(25 µs,5% of matched N16 mean) per 128 frames. Off-slot automation still pays its real control cost and is reported separately. |
| Ordinary EQ | N16/A16 and N64/B16: one then four EQ slots per busy channel; N64/A32 and B32: one then four. Bell and HP/LP24 variants, drive oversampling off/on, 0 and 128 moving lanes, full retained FX and widths 0/2. Mean audio <950 µs per 128 frames at 48 kHz; report peaks and 96 kHz deadline behavior. No new feature workload inherits an old exception automatically. |
| 64 allocated insert chains | N64 with one EQ on all 64 channels, A16/A32 producing primary audio and extras silent; assert idle skips. Then rotate bursts so all 64 have tails, with one and four HP/LP24s each. The full four-per-64 active-history maximum is declared overload timing/finite-output stress; retain the actual result rather than claiming all-on realtime support. One-per-64 ordinary tail work retains <950 µs. |
| Transitions | All slots simultaneously change on, mix, shape/slope and continuous targets; queued retarget every row and every sample diagnostic; width sentinel crossings and tap edits. Verify B/W/J endpoints, finite output, two-path bound and no allocations. New ordinary A16/A32 transition fixtures must meet the same audio mean and callback budgets; maximum 256-effect dual-path case is reported as overload. |
| Width/LFO | width=1, widthHz=100, top=150, widthMs=1/30; A16/A32, top sweeps and sentinel fades. Shapes 3/4/5, sync1, depth=.6 volume and representative cutoff/pitch targets; free rates .005/8; max tempo/swing and phase edits. Numerical tests in parts 6/7, <950 µs ordinary audio mean. |
| Chords/events | Every song index including 0/15/unused, six-member extremes, drop duplicates, inversions/spread, stab/atmos and non-chord instruments, ratchets, gates, ±48 microtiming, preview packing, table edits with queued rows and chase. Preserve maxVoices=32, steal policy, and queue capacity max(256,16N) for modern songs. Intentional overflow remains deterministic and flagged. |
| Chase preparation | N64,P64,O128 destination (127,63), 64 lanes/pattern, song layouts 64*512, 8*4096 and 64*0 points; insert targets mixed with retained targets, chords, chase off/on. Preserve 256 prefix rows/callback, preparation peak <900 µs, total <100 ms, tight-loop and scheduled tests. Include target-table lookup/cache costs. |
| Preroll | 16/32 rows, 48/96 kHz, A16/A32, insert tails/top fades/jump corrections, chord gates, restart/cancel and edit service. Preserve hidden-frame budgets and the first-32-callback warmup. Peak <2 ms at 48 kHz / <1 ms at 96 kHz for new ordinary fixtures. Compare to the established fresh-state/preroll oracle, not an invented whole-song historical-state guarantee. |
| Upload/edit service | Maximum 3,847,492-byte v17 blob and invalid final records, N1/N16, both banks, maximum→small→maximum, same-topology edit and structural replace/rejection. At least 10 warmups+100 services, 48/96 kHz; copy+decode/apply+next process(128) <2666.667/1333.333 µs. Validate active revision/audio remain unchanged on failure, no memory growth. |

Use retained harness timing boundaries, pinned core/backend/toolchain, 100 warmup groups and 1000 timed 128-frame groups for ordinary audio. Keep cold results, raw distributions and peaks; do not discard scheduling/GC/JIT outliers without recording them. New types cannot be run in M17: report their absolute gate and the incremental cost against their matched no-insert M18 fixture; reserve the ≤1% comparison for identical retained inputs.

Carry precisely the five §27.5 exception fixtures (full-feature stab/one-frame steals; two named 96 kHz prerolls; cold M9 dense prefix; the specified note-chase preparation repeats) and the **actual** §30.4 expanded mid-song-start, 32-busy/128-exp-lane, maximum/count-change service and scheduled-chase-prefix exceptions. These remain failures against their original numeric targets, not larger replacement thresholds. §32.4 explicitly says M17's CPU check is pending, so it is not evidence that all retained cases already pass. Preserve the quiet-machine follow-up. An EQ-enabled variant is a new workload, not automatically the same exception. If it misses, report it and obtain a separate acceptance decision; this review grants none. Full quiet-machine benchmarking is outside this review and the draft's current slice.

**13. Compatibility rules and answers to §33.2**

Freeze blobVersion=17, acceptedVersions exactly 1…17, ABI=6, statusVersion=7, 98 status words, uploadCapacity=4194304, maxVoices=32. Preserve every historical decoder branch, queue/RNG rule, M17 rim behavior, built-in chord 15 and EQ Q=0.707 arithmetic. Legacy reserved channel slot 26 is ignored in v1…16 and replaced by 20000 even if its bytes are NaN; do not accidentally validate it as a new parameter. Old blobs have no insert/chord bytes to inspect. V1…16 reject cell flag bit 1 as `badCell` and insert lanes as `badLane`.

LFO enum migration is mandatory. For every nonempty v1…16 lfoShape lane point q, decode in the old domain:

```
k = floor(2*q/65534 + 0.5)          // old value 0,1,2
q17 = round(k*65534/5)             // 0,13107,26214
```

Use the existing old f32 lane evaluation order for threshold decisions, verify all 65,535 nonempty q values, and migrate both scopes. An in-memory review script emulating f32 normalization/rounding found zero value mismatches across all 65,535 points after this mapping; implementation still needs decoder tests. Preserve pointEmpty. Old base values must still validate against 0…2; do not newly accept 3…5 in a v16 record. Stored physical enum values in JSON/macros keep 0/1/2; any persisted normalized ranges/bindings require analogous old-domain conversion. Test old midpoint/max values expressly: without migration the previous smoothRandom maximum becomes square. Live controls on old songs must likewise remain limited to the old domain unless the host explicitly upgrades/reloads the song. Do not change the parameter's original `since` from 1 to 17 merely because its enum gained values; add per-value/version range metadata or explicit generated version-aware handling. Preserve earlier lfoTarget and duckSource migrations alongside this one.

Legacy PCM promises apply to identical backend/build-mode renders and frozen inputs, not Rust-versus-Wasm transcendental bit equality. Also test v17 neutral feature equivalents, signed-zero endpoint paths, bank reuse, invalid records at the last possible byte, historical version/flag gates, and generator/web target codec agreement. Ordinary edit/replace semantics and the M17 chase-tool correction remain intact. No demo is retuned merely to hide a compatibility failure.

Answers, indexed to the draft:

1. **Chain position:** yes, after the base-rate bell and before volume LFO, but use a stereo-pair call and preserve the old no-insert loop and routing arithmetic. Oversampled drive remains upstream. Idle/state integration is mandatory (parts 4/9).
2. **Slots/record:** keep 4×15. At 64 channels settings cost 16 KiB; the proposed total incremental M18 allocation budget is ≤512 KiB. All-HP24 steady work is 1024 mono-section updates/frame, approximately 917,504 multiplies and 1,048,576 adds per 128 frames before controls; topology fades can double section work. These are source-operation estimates, not measured CPU time (part 11).
3. **on/mix:** explicit w=0/w=1 branches guarantee the ends. On uses a finite ceil(10 ms*sr)-sample linear fade; mix keeps the existing 20 ms one-pole/settling behavior. Clear audio state after off completes; mix=0 keeps it warm (part 4).
4. **EQ:** retain all six shapes and the two-identical-section 24 dB definition, label its corner honestly, add shelfSlope .1…1, and use TPT implementations. Share the existing bell arithmetic; do not replace it with direct form. Queue bounded topology crossfades (part 5).
5. **LFO:** finite 1 ms jump correction on the output waveform, leaving song-derived phase/offset intact. Free mode still ignores lfoPhase; old shapes retain arithmetic/RNG. Specify initialization/chase and migrate old enum lanes (parts 7/13).
6. **Song chords:** fixed 128-byte section after instruments, before orders; −24…+48 is sufficient. The drop list is correct and its duplicate E4s remain distinct voices. Carry selection/intervals through queued hits and extend preview bit 8 (parts 3/8).
7. **Empty-slot lanes:** reject with badLane in either scope, including zero-point lanes. Keep defined-but-hidden parameters valid; remap/remove all address consumers in structural edits (part 9).
8. **Upload:** 3,847,492-byte maximum, 346,812 bytes spare in 4 MiB; no capacity/ABI change (part 3).
9. **widthTopHz:** 20000 is exact bypass at every sample rate, with a separate finite 20 ms LP wet fade and 20 ms cutoff smoothing while enabled. Hold cutoff on disable; preserve the original HP/delay/route (part 6).
10. **Future types:** the record suffices for a zero-lookahead stereo compressor, bounded stereo chorus and crusher with the concrete parameter allocations in part 10. Provide stereo processing, transport/pre-strip-sidechain context, independent runtime state/pools, lifecycle/idle hooks, schema-driven visibility/selectors, immutable type schemas and unknown-type rejection now. There is no promise of arbitrary assets, unlimited controls or latency compensation without another design. None of the three named effects needs another blob layout or generic panel/interface change within those bounds.
