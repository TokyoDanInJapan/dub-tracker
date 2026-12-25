# M11 slice 1 engine report

Implemented PLAN §22.2 in `engine/`, based on HEAD
`2a7b1b874bc7eaf4b354ddae1173c46acfd02657`. No contract change was needed.
The generated `src/contract.rs` supplied at the start was consumed unchanged;
its existing diff belongs to contract generation. No writes were made outside
`engine/`. The song-lane limit remains eight, with unchanged masks, record
sizes, production ABI and status layout.

The engine now supports type-8 membrane synthesis, original-member chord
levels 1–6, latched pitch bounce on kick/sub/stab/membrane, and step-automated
synced LFO phase. Membrane `N` reuse preserves phases, ages, latched parameters,
strike state and both pitch stages. Chord member gain has its own 20 ms ramp,
independent of tracker-volume ramps, including release and steal tails.

Modal decay, strike and pitch-stage coefficients are computed at trigger.
A per-instrument cache also reuses the initial membrane state across unchanged
patches; each voice receives its own copy. Cache invalidation is tested against
uncached construction for every parameter. A fallibly allocated voice bank at
initialization avoids stack overflow from the larger state; rendering, edits,
triggers, stealing and preroll remain allocation-free.

## Files

- DSP/engine: `src/membrane.rs`, `src/voice.rs`, `src/scheduler.rs`,
  `src/shaping.rs`, `src/song.rs`, `src/engine.rs`, `src/lib.rs`.
- Native coverage: `src/voice_m11_tests.rs`, `src/voice_shaping_tests.rs`,
  `src/engine_shaping_tests.rs`, `tests/m11.rs`, `tests/realtime.rs`.
- Harnesses: `tests/m11-goldens.mjs`, `tests/m11-wasm.mjs`,
  `tests/song-lanes-wasm.mjs`, and immutable `tests/fixtures/m11/`.
- Build/documentation: `Cargo.toml`, `README.md`, this report, and
  `M11_BENCHMARKS.txt`.

`bench-internals` adds a diagnostic export only to a separate benchmark build.
The benchmark checks actual 32-voice/32-steal-tail occupancy on every warm-up
sample and at every timed block boundary, matching M10's placement of timed
status checks. All six modes are nonzero and below cutoff; strike is on and
both pitch stages move from sample one. The existing full lane/effect stress
and synced pitch/volume LFOs remain enabled.

## Calibration and formula error

The frozen 48 kHz, MIDI-48, seed-1, four-second unity-routing fixture measures
**0.316227138 peak, −10.0000 dBFS**, with fixed trim **0.17638**.

- Pitch recurrence and range-reduced ratio: maximum measured error
  **0.00035153 cents**, including fractional holds/delays and rates through
  192 kHz. Actual oscillator contours also pass the five-cent bound with the
  old sweep, bounce and channel pitch modulation combined.
- Modal decay: maximum measured error **0.0000000004 dB** above −60 dB;
  isolated modal partials are within **0.1 cent** at all tested rates.
- Membrane-only degree-11 sine: maximum absolute error **0.0000002067** over
  1,000,001 phase samples. Legacy oscillators retain their original sine.
- f64 underflows are flushed only after their values already round to zero in
  the f32 signal; the decaying recurrences cannot subsequently grow.

## Compatibility and interpretation

HEAD sources were archived under `target/m11-baseline` and the baseline
renders captured before changing engine behavior. The three demos were
encoded from archived HEAD web sources, never the parallel worktree edits.
`tests/fixtures/m11/PROVENANCE.txt` and the SHA-256 manifests record provenance.

The twelve frozen WASM inputs cover versions 1–9 and all three full demos:
**66,573,568 reference frames**. Native tests compare every legacy version
with its migrated neutral version 10 equivalent; WASM tests also compare
16-channel fixtures and all demos with neutral version 10. Existing native
v1–v8 PCM fixtures and the new native v9 PCM fixture are retained.

The callback partition test keeps asynchronous chase/preroll preparation at
128 frames: preparation is bounded by callback count, so changing that host
schedule intentionally changes its launch time even on HEAD. Ordinary audio
uses both 128 and 1/37/79/11 partitions. Separate native tests compare the raw
synced waveform and phase-lane chase/preroll state at translated song positions.

The membrane's envelope and bounce offsets are added in semitones before one
ratio conversion; this is algebraically the specified product, with the error
bound above. Legacy instrument envelope calculations and zero-bounce bypasses
are untouched. There were no scope cuts or gate increases.

## CPU measurements

Host: AMD Ryzen 7 9800X3D, 16 logical CPUs; Rust 1.99.1, Node 26.8.1.
Means are microseconds per 128 frames at 48 kHz. Loads below are the recorded
1/5/15-minute averages. `uptime` was recorded around each final benchmark.
All final gates passed. Every individual figure, including all older stress
variants and failed attempts, is retained in [M11_BENCHMARKS.txt](M11_BENCHMARKS.txt).

The unchanged HEAD song-lane debt was rerun after the host became quiet.
The final full WASM harness was then run separately from functional test and
golden-render workloads. Its `uptime` readings were:

```text
13:55:08 up 11 days, 14:13, 1 user, load average: 0.48, 3.60, 5.25
13:56:17 up 11 days, 14:14, 1 user, load average: 0.91, 3.12, 4.97
```

| Song-lane variant | HEAD quiet rerun, µs | Final full M11, µs |
| --- | ---: | ---: |
| Exponential / legacy | 836.67 | 852.14 |
| Exponential / modern | 839.87 | 856.93 |
| Exponential / reversals | 862.41 | 878.86 |
| Exponential / warm copies | 846.20 | 859.49 |
| Mixed / legacy | 827.98 | 839.45 |
| Mixed / modern | 827.33 | 841.05 |
| Mixed / reversals | 852.06 | 867.88 |
| Mixed / warm copies | 834.00 | 847.23 |
| **Worst; gate 900** | **862.41** | **878.86** |

HEAD loads ranged from **2.07/5.43/6.02** to **1.91/5.28/5.96**;
final M11 loads ranged from **0.83/3.38/5.13** to **0.86/3.30/5.08**.
An adjacent isolated M11 rerun measured 862.48 µs worst at load
1.92/5.23/5.94. The final maximum-blob benchmark measured copy **13.10 µs**,
decode **258.24 µs**, combined **273.76 µs**, at load 0.83/3.38/5.13.

| Voice stress | Mean, µs | Gate, µs | Load |
| --- | ---: | ---: | --- |
| M11 membrane, 32 voices + 32 tails | **872.72** | 900 | 0.97/4.35/5.59 |
| M10 stab pitch envelopes | 803.99 | 900 | 0.89/3.19/5.02 |
| M10 sampler varying rate | 828.16 | 900 | 0.90/3.15/5.00 |

Membrane benchmark `uptime`:

```text
13:54:11 up 11 days, 14:12, 1 user, load average: 0.97, 4.35, 5.59
13:54:20 up 11 days, 14:12, 1 user, load average: 0.97, 4.24, 5.54
```

| Chase fixture | Preparation peak, µs | Launch, µs | CPU total, ms | Callback launch bound, ms |
| --- | ---: | ---: | ---: | ---: |
| Dense | 263.47 | 280.67 | 4.28 | 88.28 |
| Sparse | 161.61 | 233.33 | 4.62 | 88.23 |
| Slides | 183.28 | 166.93 | 5.82 | 88.17 |
| Unique | 295.39 | 228.56 | 8.98 | 88.23 |

All chase rows were measured at load **0.88/3.23/5.04**. The unchanged
900 µs preparation-peak and 100 ms launch gates passed.

| Preroll fixture | Rate | Bars | Peak callback, µs | Gate, µs | Load |
| --- | ---: | ---: | ---: | ---: | --- |
| Membrane | 48000 | 1 | **1179.07** | 2000 | 0.97/4.35/5.59 |
| Membrane | 48000 | 2 | **1170.64** | 2000 | 0.97/4.30/5.57 |
| Membrane | 96000 | 1 | **934.89** | 1000 | 0.97/4.30/5.57 |
| Membrane | 96000 | 2 | **743.02** | 1000 | 0.97/4.24/5.54 |
| Existing audio | 48000 | 1 | 923.57 | 2000 | 0.88/3.23/5.04 |
| Existing audio | 48000 | 2 | 928.77 | 2000 | 0.88/3.23/5.04 |
| Existing audio | 96000 | 1 | 533.56 | 1000 | 0.88/3.23/5.04 |
| Existing audio | 96000 | 2 | 541.12 | 1000 | 0.88/3.23/5.04 |
| M10 modulation | 48000 | 1 | 1104.70 | 2000 | 0.90/3.15/5.00 |
| M10 modulation | 48000 | 2 | 1108.05 | 2000 | 0.90/3.15/5.00 |
| M10 modulation | 96000 | 1 | 675.22 | 1000 | 0.90/3.15/5.00 |
| M10 modulation | 96000 | 2 | 672.62 | 1000 | 0.91/3.12/4.97 |

For each fixture, preparation callback counts were **419/821** at 48 kHz and
**1609/3216** at 96 kHz; corresponding wall-clock preparation times were
**1117.333/2189.333 ms** and **2145.333/4288.000 ms**. Prefix, initialization,
render and launch sub-peaks, and all warm-up counts, are in the full log.
Each preroll harness invocation also passed 24 frozen PCM/status comparisons.

Earlier failures are preserved rather than treated as passes: the initial HEAD
song-lane run reached **1306.28 µs** at load **6.79/5.64/3.58** while capture
was running; another HEAD full-harness run failed the 16-channel gate at
**924.69 µs**, load **10.63/8.45/5.15**. The isolated HEAD song-lane run later
reached **905.91 µs** at load **8.19/7.55/6.67**, before its quiet passing run.
Membrane means before the final optimization were **1071.56**, **978.75** and
**910.58 µs**, at loads **9.09/8.36/5.59**, **7.33/7.40/6.63** and
**2.17/5.51/6.04** respectively. These were actual gate failures; caching and
one combined pitch conversion brought the final result below 900 µs.
One earlier full-harness chase run had a **1588.90 µs** dense preparation peak
at load **3.46/6.26/6.30** while optimization work was ongoing. Both the
isolated chase run and the final quiet full-harness run passed unchanged gates.

## Final validation

- `cargo test`: **303 passed**, comprising **140 library/unit tests** and
  **163 native integration tests**; zero failures or ignored tests.
- `cargo clippy --all-targets --all-features -- -D warnings`: passed, no warnings.
- `cargo build --release --target wasm32-unknown-unknown`: passed.
  Production artifact: **331,063 bytes**, no imports, unchanged 22 `dt_*`
  exports. SHA-256:
  `9aa3bce12788c19c7d304839646e5f2d537526664bb4f42fc83f823afe6094de`.
- `node ../tools/integration.test.ts`: **26 passed**, zero failures/skips.
- `node tests/wasm.mjs`: passed in the final quiet run, including all existing
  CPU gates, 12 song-lane PCM/status partition cases, and the frozen preroll
  PCM/status comparisons.
- `node tests/m11-wasm.mjs`: passed in the final optimized run, including
  actual occupancy assertions, the 900 µs mean gate and all four preroll gates.
- Native frozen compatibility, neutral v10 equivalence for every v1–v9 input,
  formula, calibration, latching, cache invalidation, phase chase and
  allocation checks are included in the 303-test count.
- All frozen input/render checksums pass `sha256sum -c tests/fixtures/m11/SHA256SUMS`.
- `node tests/m11-goldens.mjs`: **all 12 frozen WASM hashes passed on the final
  artifact**, including the full three-demo renders, neutral-v10 comparisons
  and ordinary-audio block partitions. The final binary is the SHA-256 above.
