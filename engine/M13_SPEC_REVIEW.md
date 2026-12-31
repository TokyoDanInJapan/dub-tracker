# M13 spec review

Reviewed §26 against §25.4, M12, the contract and voice/chase/parameter code.
Computed with inline Python/NumPy; no scratch artifacts retained or code changed.
**The kick calibration and sub harmonic acceptance need correction before freeze.**

## 1. Kick form and voice lifetime — change to explicit parallel-envelope rules

The weighted sum fits, but it is two parallel envelopes, not sequential stages.
Both start at **zero**, share the current linear attack, and reach one together.
After attack, with `s=max(hit.scale,0.0625)`, the existing envelope approaches
`sustain` with coefficient `1-exp(-5/(decay*s*sr))`; the tail multiplies by
`exp(-1/(tailDecay*s*sr))`. Thus `tailDecay` is a time constant, unlike `decay`.
Apply `E` to both decays. Note-off, gate and replacement release both from their
current values using the existing coefficient. Replace the common amplitude
envelope once, after the kick filter; do not multiply it into the tail again.

Change early deactivation to wait until **both weighted contributions** are below
`1e-5`, after attack with no effective sustain, or during release. Clear `held`
on natural exhaustion. Effective sustain is `(1-tailLevel)*sustain`: testing
unweighted envelopes would keep `tailLevel=1, sustain>0` alive silently forever.

Specify ordinary instrument refresh, without resetting envelope state. Track
the tail while an otherwise-active kick has level zero so a live enable does
not restart it; cache its coefficient by decay, scale and sample rate. At zero,
retain the original audible arithmetic and deactivation exactly. Fresh hits
reset state; stolen voices copy it into the existing 2 ms fade.

## 2. Kick target — change decay and tailLevel

For sustain zero, scale one and time measured after attack,
`A(t)=(1-L)*exp(-5*t/decay)+L*exp(-t/tailDecay)`.
The draft gives **−16.58 dB at 200 ms and −27.05 dB at 380 ms**, not −20/−25.
With the default 1 ms attack, an f32 recurrence gives −16.51/−27.00 dB.

Use **decay 0.23418 s, tailLevel 0.14437, tailDecay 0.4 s** for times measured
from trigger with that attack: the f32 calculation gives −20.00/−25.00 dB,
and −16.71 dB at 140 ms. Ignoring attack gives decay 0.23541 and level 0.14471.
Keeping decay 0.45 cannot reach both targets with a positive slower tail:
the body alone is already above −20 dB at 200 ms, and adding that tail raises it.
These are envelope ratios. Specify the demo's isolated-audio window/reference
level separately because pitch, filtering and click affect its measured peak.
Keep the existing default decay 0.45; change the target preset.

## 3. Sub form and smoothing — change the zero transition

Placement after the complete oscillator sum and before `lp` fits. Keep the
existing envelope and trims afterward. However, `g=1+8*d` at arbitrarily small
positive drive is already nonlinear; an exact-zero bypass alone creates a jump.
Propose `b=0.2`, retain `g=1+8*d`, and use
`u=(tanh(g*(x+b))-tanh(g*b))/g_norm`,
`v=x+w*(HP5(u)-x)`, with `w=min(2*d,1)` before the frequency fade below.
This preserves the draft at drive 0.5 and 1 and approaches the dry signal
continuously at zero. Process only the wet branch through the blocker.

Use `h[n]=r*h[n-1]+(1+r)/2*(u[n]-u[n-1])`, `r=exp(-2*pi*5/sr)`,
initially zero, with denormal cleanup. Subtracting `tanh(g*b)` does **not** remove
the waveform's mean. Copy new state on steals, preserve it on glide/`N`, reset
on creation/clear. Sub deactivation remains sufficient: its envelope follows HP.

`smoothMs:20` alone does nothing for instruments: `prepare()` copies raw values.
Add a per-voice 20 ms finite ramp for live changes; initialize at the requested
value, retarget from the current value, and reach exact zero. At settled zero
use the original path and clear the blocker. Leave legacy smoothers unchanged.

## 4. Calibration and harmonic target — change acceptance before freezing

For a unit sine, choose `g_norm=C1(g,b)`, where
`C1=(1/pi)*integral[0,2*pi](tanh(g*(sin(t)+b))*sin(t) dt)`.
This normalizes the wet fundamental, not the peak or small-signal slope.
At drives **0.25 / 0.5 / 1**, `g_norm` is
**1.176639 / 1.223970 / 1.240543**. A precomputed 257-entry table over drive,
linearly interpolated, had at most 0.00074 dB normalization error on a 2,049-point
check. Cache fixed-drive constants; use tables during ramps, not quadrature or
an extra bias `tanh` per sample.

Table: section 3's revised form, 55 Hz sine, 48 kHz, both harmonic controls zero,
steady state, HP 5 Hz, engine LP 2 kHz, linear routing; dB against H1. Numerical
Fourier analysis used 131,072 phase samples and discrete filter responses;
65,536 samples gave identical rounded results. This is not an engine render.

| Harmonic | Drive 0.25 | Drive 0.5 | Drive 1 |
| --- | ---: | ---: | ---: |
| 2 | −21.2 | −14.3 | −14.1 |
| 3 | −20.2 | −12.3 | −11.4 |
| 4 | −26.4 | −16.9 | −15.4 |
| 5 | −32.9 | −22.6 | −20.4 |
| 6 | −33.3 | −20.8 | −17.6 |
| 7 | −49.3 | −38.2 | −35.0 |
| 8 | −41.5 | −25.9 | −20.8 |
| 9 | −65.1 | −42.3 | −35.0 |
| 10 | −50.8 | −32.3 | −25.1 |
| 11 | −61.9 | −39.4 | −30.4 |
| 12 | −61.4 | −40.2 | −31.1 |
| 13 | −66.7 | −41.6 | −30.6 |
| 14 | −73.8 | −51.0 | −40.6 |
| 15 | −73.7 | −45.8 | −32.6 |
| 16 | −90.8 | −84.3 | −58.1 |

H1 changes by −0.027/−0.036/−0.036 dB against the undriven filtered sine.
A sampled sweep of 41 drives, nine settings of each existing harmonic control,
and fundamentals 20/55/120 Hz gave −0.586 to +0.222 dB. Scope the ±1 dB promise
to this bass range and steady state: a 5 Hz blocker alone loses over 1 dB near
MIDI 1, and attack transients are not steady harmonic measurements.

**H2 passes at 0.5; H7 and especially H16 fail.** The original draft gives the
same 0.5 column. Scalar normalization cannot repair these notches. Accept this
uneven series explicitly, or redesign before freezing if filling p1's H7–H16
series remains mandatory. This form is not a validated solution to that gap.

## 5. Aliasing — change the unspecified fade to a bounded rule

Use instantaneous frequency including glide, `N`, tune, pitch stages and channel
pitch modulation, before increment limiting. Propose `f_off=min(1000,sr/32)`,
`f_on=f_off/2`; multiply wet mix by one below `f_on`, zero above `f_off`, and
`1-smoothstep((f-f_on)/(f_off-f_on))` between. This gives 500–1000 Hz at 48 kHz
and 125–250 Hz at the supported 8 kHz minimum. Fade the **wet mix**, so it reaches
the original signal continuously. Specify blocker-state handling across that
fade without abrupt resets while wet output is audible.

Harmonics continue past the 16th. Measure aliasing across sample rates and pitch
sweeps; the fade is not a bandlimit. Channel/master oversampling does not cover
this voice operation.

## 6. Parameter metadata and range — agree, with explicit implementation

| Parameter | Range / curve | Default | Legacy | smoothMs |
| --- | --- | ---: | ---: | ---: |
| Kick 16 `tailLevel` | 0–1 / lin | 0 | 0 | 0 |
| Kick 17 `tailDecay` | 0.02–4 s / exp | 0.4 | 0.4 | 0 |
| Sub 19 `drive` | 0–1 / lin | 0 | 0 | 20 |

All slots are free; use `since:12`. Keep instrument automation unavailable.
No wider tail range is needed. Four seconds already takes about 46 s to reach
`1e-5` at level one, or about 721 s at maximum `E` scale; note-off and subsequent
hits still release it normally. The range may also make the tail faster than
the body: describe it as an independent decay, not an invariably slower stage.
The drive metadata requires the explicit smoother above.

## 7. Note chase and preroll — agree with M12's limited promise

Keep zero-sustain kick tails ineligible. Use kick **effective sustain**
`(1-L)*sustain>0`, excluding level-one tails too; sub eligibility is unchanged.
Restore fresh state once at window start, without historical DSP simulation.
Preroll warms the new state through normal rendering; kicks preceding its window
remain absent. Keep M12 gates, pending events and cancellation semantics. Test
level one, live edits, releases/steals, sub reuse and block partitions.

## 8. CPU gates — agree with limits; change the cost claim

The kick adds a recurrence and weighted sum, with exponentials cached. The sub
adds **one signal tanh per enabled voice-sample**, a blocker and mixing, plus
normalization lookup during ramps. At 32 voices plus 32 steal tails this can
mean 8,192 additional tanh evaluations per 128 frames; it is not merely a few
arithmetic operations. Longer kick occupancy also matters.

Control replay should cost almost the same: it adds no DSP (M12 peak 569 µs
versus 900 µs). Audio headroom is tight: M12's worst mean was 919–926 µs versus
950 µs; larger Voice copies may also affect other workloads. Retain the gates
and benchmark enabled kick/sub, ramps and mixed cases with asserted 32+32
occupancy, alongside existing workloads. Retain <100 ms for 8191-row preparation
and preroll peaks <2/1 ms at 48/96 kHz. Use warmed WASM on a quiet machine.
**No new-feature timing measured here; a gate pass requires implementation.**

## 9. Compatibility — agree, require exact bypass and migration evidence

Accept versions 1–12; retain ABI 5, status 6, record sizes, offsets and ID strides.
The existing decoder's `since`/`legacy` handling must install zero tail level and
drive for every version ≤11 regardless of reserved-slot contents, including NaNs.
Preserve prior migrations and each source song's note-chase setting.

Preserve neutral arithmetic order, lifetime, allocation, refresh and RNG exactly.
Freeze pre-change native/WASM goldens for versions 1–11 and demos; compare exact
PCM on the same backend and decoded neutral v12 equivalents, preserving source
defaults. Cover chase/preroll, edits, gates, ratchets, release/steal tails and
block partitions. Include contract generation, version acceptance and web
song/preset migration in the implementation checklist.
