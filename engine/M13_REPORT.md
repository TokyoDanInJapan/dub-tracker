# M13 engine report

Implements frozen §26.3: kick tail and sub drive. All source changes and deliverables are inside
`engine/`; no commit, stash or branch switch. The supplied contract and generated
Rust contract remain unedited. ABI 5, status 6, public exports, record sizes and
parameter IDs are unchanged.

The kick has parallel body and independent tail envelopes, sharing linear attack
and release. `E` scales both decays, with the required 0.0625 minimum. The tail
coefficient is cached by decay, scale and sample rate. The weighted amplitude is
applied once after the kick filter. Zero level retains the original amplitude
arithmetic and lifetime, while tracking the tail for live enable. Effective
sustain controls natural exhaustion and chase eligibility. Fresh hits reset
state; steals copy it into the existing 2 ms fade.

Sub drive follows the complete oscillator sum before the existing low-pass.
It uses the specified asymmetric tanh, fundamental normalization, wet-only 5 Hz
blocker and frequency-dependent wet mix. A sample-counted 20 ms linear ramp
retargets from its current value and lands exactly on the requested target.
The ramp uses the target minus the remaining linear distance, avoiding cumulative
f32 addition drift. Creation initializes directly at the requested drive.
Settled zero returns the original sample exactly and clears the blocker. Glide
and `N` preserve state; steals copy it; clear and fresh creation reset it.
The blocker continues running above the frequency fade so downward pitch moves
do not encounter stale state.

`g_norm` uses a generated 257-entry table, with linear interpolation. The offline
generator uses 32,768-point periodic quadrature. An independent 8,192-point
quadrature at 2,049 drives measures worst interpolation error **0.000738978 dB**.
Fixed-drive gain/bias/normalization are cached. Ramps interpolate an additional
bias table (absolute error <0.00001), as recommended in the accepted review;
settled bias uses the exact tanh formula. The signal path uses one tanh per
enabled sample. There is no runtime quadrature or allocation.

There is one integration accommodation: the supplied generated contract says
`BLOB_VERSION = 12`, but its `ACCEPTED_VERSIONS` still ends at 11. The decoder
accepts the current `BLOB_VERSION` as well as the listed historical versions.
This implements §26.3 without modifying the contract. Versions 0, 13 and 65535
are tested as rejected. No DSP behavior or cost gate was changed from §26.3.

## Measurements

The rounded frozen kick preset (`decay` 0.234, `tailLevel` 0.144, `tailDecay` 0.4,
1 ms attack, 48 kHz) measures **−20.022486 dB at 200 ms** and **−25.023737 dB at
380 ms** as envelope ratios from trigger. These are not isolated-audio peak
measurements; the default body decay remains 0.45.

The following table comes from actual engine output, not the analytic shaper.
48 kHz, seed 1, MIDI 33 (55 Hz), gain/sustain 1, LP 2000 Hz, both harmonic
controls and pitch stages zero, linear dry channel/master routing. After a
2-second warm-up, a 4-second Hann-windowed complex projection measures H1–H16.
All values are dB relative to the same render's H1.

| Harmonic | Drive 0.25 | Drive 0.5 | Drive 1 |
| ---: | ---: | ---: | ---: |
| 2 | -21.150 | -14.304 | -14.058 |
| 3 | -20.163 | -12.274 | -11.436 |
| 4 | -26.364 | -16.863 | -15.377 |
| 5 | -32.858 | -22.619 | -20.417 |
| 6 | -33.303 | -20.790 | -17.604 |
| 7 | -49.264 | -38.229 | -34.970 |
| 8 | -41.504 | -25.925 | -20.797 |
| 9 | -65.138 | -42.335 | -34.985 |
| 10 | -50.824 | -32.290 | -25.135 |
| 11 | -61.905 | -39.396 | -30.422 |
| 12 | -61.383 | -40.213 | -31.117 |
| 13 | -66.660 | -41.613 | -30.559 |
| 14 | -73.775 | -51.011 | -40.606 |
| 15 | -73.656 | -45.818 | -32.631 |
| 16 | -90.793 | -84.305 | -58.132 |

H1 changes against the undriven engine render: **−0.026780, −0.035743,
−0.035742 dB**, respectively. The accepted harmonic notches remain.

Frequency-fade tests cover 8–192 kHz at the DSP level and engine voice renders
at 22.05/48/96 kHz. Driven and dry output are bit-identical at/above the cutoff.
Tests also follow instantaneous glide, `N`, tune, pitch envelope, bounce and
channel pitch ratio. This verifies the specified fade, not a strict bandlimit.

## Compatibility and test coverage

The untouched M12 source at `effa1023aefea697be1a1b901146bebc6e6e6ac8` was copied
inside `engine/target/m13-baseline` and built for native capture. All 24 source
files match the commit's git objects. Wasm capture used the supplied
`m12-effa102.wasm`, SHA-256
`d5e79e2899d4ae85b59aec95c37a1f7044594cc1de2b063df8f2c805b1dc369b`.

Versions 1–11 and four full demos were captured on both backends before voice
edits. A subsequent provenance audit found local edits in the external web
working tree's Undertow and Halflight sources. The original immutable captures
are retained. Two supplemental `*-effa102` fixtures were encoded from archived
git objects and captured using the same untouched M12 native/wasm binaries.
They were added after that discovery, not substituted for earlier goldens.
Deep Station and Low Drift reproduce the archived sources byte for byte.

Each fixture records a SHA-256 over all interleaved f32le samples, following M12's
compact fixture convention. Versions render 393,216 frames each; demos render
the full arrangement plus two seconds. V9–V11 additionally exercise live
channel edits, previews, steals/releases, edit load, restart, chase, preroll and
stop. Native neutral-v12 migration and irregular audio blocks preserve each
source song's note-chase setting. Preparation retains its original callback
schedule because it deliberately determines asynchronous launch timing.

New tests cover the formulas and zero bypasses, corrected kick target, attacks,
independent fast/slow decays, E scaling, weighted lifetime, effective sustain,
release during attack/decay, live enable/edits, fresh creation and steal fades;
sub oscillator-sum placement, finite ramps/retargets, DC rejection and recurrence,
normalization, continuity at zero, frequency fade and pitch sources, glide/N,
state copying/reset; version migration with junk/NaN/infinity in every new slot;
metadata/version boundaries; exact enabled audio across block partitions; and
an edit during hidden preroll that changes eligibility/drive, restarts fresh,
matches a newly loaded engine exactly, and clears all state on cancellation.

The M12 independent metadata/sample-clock oracle is extended for effective kick
sustain. New chased/preroll cases enable both features, including tailLevel 1
and zero sustain, at 22.05/48/96 kHz. Restoration must match fresh state at the
window start, sample for sample, including pending gates/ratchets and N reuse.

## Validation and CPU gates

Raw figures and all measured gate failures are retained in
`M13_BENCHMARKS.txt`. The machine was loaded with
other audio-rendering agents; these measurements do not establish quiet-machine
acceptance. Claude will rerun the gates on a quiet machine.

The final release suite passes **342 tests** (166 library and 176 integration),
with none failed or ignored. All **17 native and 17 wasm reference streams**
match, covering **117,019,430 reference frames per backend**. Native neutral-v12
comparisons cover all 11 source versions with irregular partitions. Wasm also
checks all 11 source versions with irregular partitions and 11 neutral-v12
streams (v7–v11 plus the six demo snapshots; v1–v6 use the older layout and are
promoted by the native decoder test). No original golden was replaced.

Production wasm: **364,833 bytes**, no imports, unchanged 22 `dt_*` exports,
SHA-256 `6fe6326658513d727892313480cc9429c2a7727ccfb912086ff3a4515026c20c`.
Path: `target/wasm32-unknown-unknown/release/dubtracker_engine.wasm`.

Timing uses Ryzen 7 9800X3D, Rust 1.99.1 and Node 26.12.0. The M11, M12 and M13
benchmarks use `taskset -c 7 node --no-liftoff`; standalone preroll uses
`node --no-liftoff`. Existing warm-ups, loads, callback budgets and all gates
are retained. The M13 audio workloads use a one-hit-per-sample preview train as the sole
note source, retaining the full 16-strip/control/lane/FX workload. Thus pure
kick/sub cases have 32 voices and 32 steal tails of the requested enabled kind.
The ramp cases edit drive between 0.25 and 1 each block; blob-upload/parse cost
is reported separately from the audio mean. Mixed cases include kick, sub, stab
and atmos. Occupancy is asserted on every warm-up sample and every timed block.
M13 hidden preroll additionally asserts 32+32 occupancy at 48/96 kHz.

The unoptimized `cargo test --offline` run also passed: 338 tests in its initial
snapshot, followed by four additional debug-tested cases (two sub pitch/fade
tests, metadata boundaries, and preroll edit/restart). All 342 ran together in
the final release suite. Clippy with all targets/features and warnings denied,
`cargo fmt --check`, and `git diff --check -- .` pass.

**Cost acceptance is not established on this loaded machine.** All ten new M13
audio means pass, as do all ten preparation cases and all four standalone
preroll cases. M11 fails its audio mean and two preroll deadlines; M12 fails six
audio means and three preroll deadlines; the corrected supplemental M13 preroll
fixture fails six of eight deadlines. No engine design, workload budget or gate
was changed in response. Quiet-machine confirmation remains with Claude.

The 1-minute host load during timing ranges from 5.50 to 8.19 (16 logical CPUs).
Our builds, tests and golden renders had ended before timing. Raw logs retain
1/5/15-minute loads, all callback peaks, phase peaks, warm-up counts, scheduled
preparation latency, and every exit/error. All legacy preroll PCM/status hash
checks in the timing harnesses pass.

All preparation cases use 8,191 rows and the unchanged 256-row-per-callback
budget. Maxima: **852.61 µs preparation**, **770.59 µs public launch**, **18.09 ms
tight-loop total**, **88.77 ms scheduled launch bound**. All required bounds pass.

| Chase | Preparation fixture | Peak µs | Total ms | Launch bound ms | Launch µs |
| ---: | --- | ---: | ---: | ---: | ---: |
| 0 | dense | 350.36 | 3.49 | 88.39 | 392.68 |
| 0 | conditions | 114.26 | 3.23 | 88.39 | 390.89 |
| 0 | transitions | 130.88 | 3.22 | 88.41 | 408.97 |
| 0 | unique | 447.92 | 9.46 | 88.77 | 770.59 |
| 0 | restore96 | 141.30 | 3.46 | 88.61 | 612.67 |
| 1 | dense | 445.06 | 12.69 | 88.33 | 331.43 |
| 1 | conditions | 454.27 | 12.71 | 88.31 | 312.48 |
| 1 | transitions | 607.64 | 14.79 | 88.63 | 632.15 |
| 1 | unique | 811.34 | 18.09 | 88.29 | 290.78 |
| 1 | restore96 | 852.61 | 4.57 | 88.64 | 642.79 |

Audio means are µs per 128 frames at 48 kHz; the gate is <950 µs. All workloads
assert 32 voices plus 32 steal tails.

| Suite | Chase | Workload | Mean µs | Result |
| --- | ---: | --- | ---: | --- |
| M11 | legacy | Membrane | 1023.44 | FAIL |
| M12 | 0 | Stab slope 0 | 986.16 | FAIL |
| M12 | 0 | Stab slope 1 | 1019.40 | FAIL |
| M12 | 0 | mixed | 961.28 | FAIL |
| M12 | 0 | Sampler | 888.95 | PASS |
| M12 | 0 | Membrane | 973.19 | FAIL |
| M12 | 1 | Stab slope 0 | 908.98 | PASS |
| M12 | 1 | Stab slope 1 | 1257.00 | FAIL |
| M12 | 1 | mixed | 822.31 | PASS |
| M12 | 1 | Sampler | 861.23 | PASS |
| M12 | 1 | Membrane | 1012.58 | FAIL |
| M13 | 0 | kick | 839.24 | PASS |
| M13 | 0 | sub | 895.93 | PASS |
| M13 | 0 | ramp | 904.05 | PASS |
| M13 | 0 | mixed | 910.36 | PASS |
| M13 | 0 | mixed-ramp | 874.04 | PASS |
| M13 | 1 | kick | 875.44 | PASS |
| M13 | 1 | sub | 905.70 | PASS |
| M13 | 1 | ramp | 940.90 | PASS |
| M13 | 1 | mixed | 940.30 | PASS |
| M13 | 1 | mixed-ramp | 921.25 | PASS |

The ramp cases separately measure full-blob upload/parse between audio blocks;
that control-edit work is not counted as audio processing. Its mean costs and
combined edit+audio means are reported here rather than hidden:

| Chase | Ramp case | Edit mean µs | Edit + audio mean µs |
| ---: | --- | ---: | ---: |
| 0 | ramp | 420.41 | 1324.45 |
| 0 | mixed-ramp | 421.56 | 1295.60 |
| 1 | ramp | 444.17 | 1385.07 |
| 1 | mixed-ramp | 457.49 | 1378.74 |

Preroll peak includes request, edit/sample restart, initialization, hidden
render, cancellation and public launch. Gates: <2000 µs at 48 kHz, <1000 µs at
96 kHz. All rows retain the M12 preparation schedules: 419/821 callbacks at
48 kHz and 1609/3216 at 96 kHz for 16/32 rows (1117.333/2189.333 and
2145.333/4288.000 ms scheduled preparation latency).

| Suite | Chase | Hz | Rows | Peak µs | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| M11 | legacy | 48000 | 16 | 1773.69 | PASS |
| M11 | legacy | 48000 | 32 | 1533.81 | PASS |
| M11 | legacy | 96000 | 16 | 13029.90 | FAIL |
| M11 | legacy | 96000 | 32 | 1709.07 | FAIL |
| Standalone | legacy | 48000 | 16 | 1828.90 | PASS |
| Standalone | legacy | 48000 | 32 | 1026.99 | PASS |
| Standalone | legacy | 96000 | 16 | 644.74 | PASS |
| Standalone | legacy | 96000 | 32 | 892.88 | PASS |
| M12 | 0 | 48000 | 16 | 1486.46 | PASS |
| M12 | 0 | 48000 | 32 | 2078.41 | FAIL |
| M12 | 0 | 96000 | 16 | 1017.92 | FAIL |
| M12 | 0 | 96000 | 32 | 1342.65 | FAIL |
| M12 | 1 | 48000 | 16 | 1631.79 | PASS |
| M12 | 1 | 48000 | 32 | 1860.22 | PASS |
| M12 | 1 | 96000 | 16 | 801.63 | PASS |
| M12 | 1 | 96000 | 32 | 839.18 | PASS |
| M13 | 0 | 48000 | 16 | 2178.44 | FAIL |
| M13 | 0 | 48000 | 32 | 2947.23 | FAIL |
| M13 | 0 | 96000 | 16 | 1198.30 | FAIL |
| M13 | 0 | 96000 | 32 | 1281.05 | FAIL |
| M13 | 1 | 48000 | 16 | 1590.11 | PASS |
| M13 | 1 | 48000 | 32 | 1644.73 | PASS |
| M13 | 1 | 96000 | 16 | 1127.57 | FAIL |
| M13 | 1 | 96000 | 32 | 1172.36 | FAIL |

M13 harness setup corrections are preserved in the raw log. Two initial attempts
failed occupancy during warm-up, before timing: unrendered monophonic previews
had zero envelopes on replacement, and scheduled same-frame hits could release
a new preview before its first render. Priming now renders each of 96 hits;
the new audio workload uses only the preview train for notes. It retains 100
warm-up blocks, 1000 timed blocks, and all exact occupancy assertions.

After all ten audio timings completed, the chase-on supplemental preroll probe
found a separate fixture error: stab sustain was zero, excluding historical
chords. Setting sustain to 1, as M12 does, fixes the requested restoration load.
Only preroll was rerun; audio fixtures and figures were unchanged. Both rates
and both chase modes then passed the 32+32 occupancy assertions. Earlier
chase-off preroll peaks were **1632.81, 1903.51, 1090.29, 1102.85 µs** in
48k/16, 48k/32, 96k/16, 96k/32 order; the last two failed. These measurements
remain in the raw record and were not replaced by the corrected-fixture rows.

Reproduction commands are in `README.md`. `scripts/m13-run-gates.py` runs the
four suites sequentially and appends every result to the raw report, including
failures. `tests/m13-wasm.mjs --preroll-only` was used to finish the corrected
preroll matrix while retaining the already-completed audio measurements.
