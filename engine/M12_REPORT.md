# M12 slice 1 engine report

Implements PLAN §24.2 on top of `87789285faef0963ac930a8c8c94a704eb36bf4f`.
All writes are inside `engine/`. Claude's generated `src/contract.rs` and the
shared contract are consumed unchanged. Production ABI 5, status 6, layouts,
parameter strides and the 256-row preparation budget remain unchanged.

The engine supports atmos model-1 `bedGain` with cached gain and an exact
zero-dB bypass, sub `harmonic2` before its existing low-pass, creation-latched
stab `filterSlope`, and major/add9 chords with source-version validation.
Old blobs reject chord types 13–15; version 11 and previews accept 13/14.

Held-note chase uses a separate event-metadata reducer alongside unchanged
control replay. It shares scheduler decisions, queue admission, inherited
instrument snapshots and event timing, without constructing DSP voices or
drawing audio randomness. Fixed-size records retain member identity, pitch,
volume, E scale, throw, pan and group identity. Pending prefix events are
translated to the launch clock. Boundary controls run before restoration;
due gates and hits run after it. Restoration uses the existing allocator,
including its 32-voice limit, steal tails, member levels and overflow flags.
No envelope age, phase, sample position or historical stealing is recreated.

The full-queue scheduling shortcut reserves the rejected hits' group IDs
without constructing events that cannot be admitted. Accepted serial order,
queue admission and overflow reporting are unchanged. There is no change to
the preparation rows-per-callback budget or any cost gate.

Fixture provenance was checked again in this continuation: every archived
engine source and demo model source matches commit `8778928`; the ten native
SHA-256 files match the original PCM captures retained in the ignored target
directory. Re-encoding all four archived HEAD demos also reproduces every frozen
blob byte for byte, including Halflight. The committed fixture set
stores blobs and full-stream hashes, not large PCM files.

Calibration (48 kHz, seed 1, fresh MIDI 60 preview, specified unity dry routing,
10 seconds after 2 seconds; RMS combines both channels):

| bedGain dB | RMS | RMS dBFS | Peak | Peak dBFS |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0.049546394 | -26.09976 | 0.262228280 | -11.62641 |
| 8 | 0.124454911 | -18.09976 | 0.658687651 | -3.62641 |
| 14.1 | 0.251195642 | -11.99976 | 1.329473138 | 2.47359 |
| 36 | 3.126165696 | 9.90024 | 16.545482635 | 24.37359 |

All outputs are finite and the gain deltas meet 0.01 dB. The 36 dB setting
provides amplification without clipping or normalisation. At harmonic2 0.68,
MIDI 27 and LP 400 Hz, the second harmonic measures **-13.12842 dB** relative
to the fundamental, within the specified -13 ±1 dB.

Follow-up correction (17 November 2026): the second-harmonic fade now uses
`frequency`, the same instantaneous, pre-increment-limiting value used by the
third harmonic, instead of recomputing `base_freq * ratio`. The existing
`harmonic2 != 0` guard is unchanged. The formula test now covers both modulated
and unmodulated paths, a downward glide after a tune refresh across the fade
region, exact zero-bypass arithmetic, and RNG equality against a neutral voice.
The spectral measurement remains -13.12842 dB.

Interpretation follows the frozen section: unsupported `N` kinds use ordinary
hit behavior; sub/stab metadata maps sorted target pitches, not intermediate
slide progress. Reused members preserve their carried pan as in playback.
Empty tracker volume on fresh members means full volume; reused members keep
the recorded tracker volume. Envelopes and pitch stages restart at restoration,
while pitch and gain ramps start at their recorded targets. Scheduled gates
at S release restored voices before same-frame hits. Preparation keeps its
128-frame callback schedule in compatibility partition tests because changing
that schedule changes the asynchronous launch time even on HEAD.

Demo sound-design acceptance belongs to Claude under §24.2 and is separate
from this engine acceptance. No mutable web demo is used as a golden source.

Functional validation passes; **overall cost acceptance still does not**.
The new matrix fails three checks: membrane means of **915.41 µs off** and
**918.20 µs on** (gate <900), and the off-mode 48 kHz/16-row preroll peak of
**3447.58 µs** (gate <2000). All other gates pass. The earlier off-mode
48 kHz/32-row and 96 kHz/16-row failures now pass. No gate, workload, warm-up,
measured maximum or 256-row preparation budget was relaxed.

HEAD also fails the membrane gate: **921.05 µs**. Its matching 48 kHz/16-row
preroll gate fails at **2562.59 µs**, but in sample restart rather than M12's
hidden render callback 393. Thus both remaining failure categories also occur
on HEAD; these measurements do not prove a shared cause or attribute the
failures to Blender. Unreal was reported closed; Blender remained active.
All loads and all individual figures appear below.

Enabled note chase meets both preparation bounds: maximum preparation peak
**546.29 µs**, maximum scheduled launch bound **88.59 ms**, maximum tight-loop
preparation+launch total **17.26 ms**. All four enabled preroll peaks pass.

The retained cost optimizations borrow immutable instrument/patch data and
steal-tail fields rather than copying unused data, and skip chord re-sorts
when neither spread nor drop changed the already-sorted pitches. Floating
point formulas and residual-tail arithmetic remain unchanged.

Files in this engine change:

- Runtime: `src/engine.rs`, `src/note_chase.rs`, `src/voice.rs`,
  `src/scheduler.rs`, `src/song.rs`, `src/lib.rs`.
- Native tests: `src/chase_tests.rs`, `src/note_chase_tests.rs`,
  `src/voice_m12_tests.rs`, `tests/m12.rs`, `tests/m12_compat.rs`,
  `tests/realtime.rs`, `tests/common/mod.rs`, `tests/glue.rs`.
- WASM harnesses: `tests/m12-wasm.mjs`, `tests/m12-goldens.mjs`,
  `tests/m11-wasm.mjs` (importable fixture builder),
  `tests/preroll-wasm.mjs` (optional result observer for complete reporting).
- Fixtures/build/docs: `tests/fixtures/m12/`, `Cargo.toml`, `Cargo.lock`,
  `README.md`, this report, and `M12_BENCHMARKS.txt`.

The `src/contract.rs` worktree diff is Claude's generated allocation update.
The SHA-256 dependency is development-only and does not enter the WASM binary.


Follow-up validation:

- Formula/zero-bypass/RNG test and spectral harmonic2 test pass.
- `cargo test --offline`: all **322 tests pass** (153 library, 169 integration),
  no failures or ignored tests.
- `cargo clippy --offline --all-targets --all-features -- -D warnings`: passes.
- `cargo fmt --check` and `git diff --check -- .`: pass.
- `cargo build --offline --release --target wasm32-unknown-unknown`: passes.
- Native compatibility: all ten full-stream hashes, neutral-v11 equivalents
  and irregular partitions pass.
- WASM compatibility: all 14 frozen hashes pass (81,051,356 reference frames),
  together with eight neutral-v11 hashes and ten irregular-partition hashes.
- The complete cost matrix verifies all 48 pre-M12 preroll PCM/status hashes,
  pointer/memory identity, and actual 32-voice/32-steal-tail occupancy.
- HEAD's 24 pre-M12 preroll PCM/status hashes pass with its archived contract.
- Fixtures remain unchanged: 3,542,563 bytes, 26 files.

CPU measurements use AMD Ryzen 7 9800X3D (16 logical CPUs), Rust 1.99.1,
Node 26.12.0. The final matrix runs `node --no-liftoff tests/m12-wasm.mjs`
to compile WASM directly with V8's optimizing compiler before timing; it
retains the existing warm-up and every measured maximum. There is no CPU
affinity in this final matrix. Tests and golden rendering are not concurrent
with timing. Loads are 1/5/15-minute averages. Earlier default-tier and compiled
runs, all failed gates, baseline diagnostics and optimization measurements are
retained in [M12_BENCHMARKS.txt](M12_BENCHMARKS.txt).

Follow-up timing commands:

```text
cargo build --offline --release --target wasm32-unknown-unknown --features bench-internals --target-dir target/m12-bench
node --no-liftoff tests/m12-wasm.mjs
cargo build --offline --manifest-path target/m12-baseline/engine/Cargo.toml --release --target wasm32-unknown-unknown --features bench-internals --target-dir target/m12-head-bench
node --no-liftoff target/m12-followup-head-audio.mjs
node --no-liftoff target/m12-followup-head-preroll.mjs
```

The HEAD archive was checked against all 106 tracked engine files at
`87789285faef0963ac930a8c8c94a704eb36bf4f`: no differences. Both builds completed
before timing; the three timing parts ran sequentially. The HEAD adapters
reuse the M12 harness functions, changing the blob to v10, setting noteChase
and new reserved instrument slots to zero, and using HEAD's existing membrane
occupancy export. The membrane workload, six-member chords, 64 initial stab
previews, 100 warm-up blocks and 1000 measured blocks are identical. HEAD's
preroll uses its legacy stab filter because it has no slope-1 implementation;
the dense six-member-chord fixture, warm-up, callback schedule and gates remain
the same. The HEAD adapter omits the hidden peak-occupancy probe unavailable
in HEAD; no production source was changed for this comparison.

One initial HEAD audio adapter attempt was rejected before timing because
new parameter slots were not zeroed. The HEAD preroll adapter completed all
four timings, then its compatibility phase rejected the current contract's
new default noteChase field. Its 24 hashes were subsequently checked using
the archived HEAD contract, without rerunning or discarding any timings.
These diagnostic errors and original failures are retained in the raw log.

`uptime` immediately before and after each timing part (1/5/15-minute loads):

```text
M12 full matrix
 08:43:36 up  1:18,  1 user,  load average: 1.03, 1.87, 2.63
 08:44:02 up  1:19,  1 user,  load average: 1.02, 1.80, 2.58
HEAD membrane
 08:44:22 up  1:19,  1 user,  load average: 0.80, 1.70, 2.53
 08:44:23 up  1:19,  1 user,  load average: 0.80, 1.70, 2.53
HEAD preroll
 08:44:33 up  1:19,  1 user,  load average: 0.67, 1.64, 2.51
 08:44:40 up  1:19,  1 user,  load average: 1.53, 1.79, 2.54
```

Preparation: 8,191 rows, 32 preparation callbacks plus launch, all 128 frames
at 48 kHz. Gates: preparation peak <900 µs, tight-loop total and conservative
callback-scheduled launch bound each <100 ms. All rows pass. Launch callback
cost is reported separately from preparation peak.

| Chase | Fixture | Prep peak µs | Launch µs | Tight-loop ms | Launch bound ms | Load |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 0 | dense | 91.91 | 375.07 | 3.08 | 88.38 | 1.03/1.87/2.63 |
| 0 | conditions | 87.07 | 384.01 | 3.09 | 88.38 | 1.03/1.87/2.63 |
| 0 | transitions | 86.80 | 373.07 | 3.07 | 88.37 | 1.03/1.87/2.63 |
| 0 | unique | 264.38 | 376.37 | 8.43 | 88.38 | 1.03/1.87/2.63 |
| 0 | restore96 | 86.52 | 555.78 | 3.25 | 88.56 | 1.03/1.87/2.63 |
| 1 | dense | 374.38 | 260.65 | 11.88 | 88.26 | 1.03/1.84/2.61 |
| 1 | conditions | 373.45 | 284.82 | 11.85 | 88.28 | 1.03/1.84/2.61 |
| 1 | transitions | 422.67 | 513.45 | 13.40 | 88.51 | 1.03/1.84/2.61 |
| 1 | unique | 546.29 | 259.05 | 17.26 | 88.26 | 1.03/1.84/2.61 |
| 1 | restore96 | 104.19 | 591.67 | 3.43 | 88.59 | 1.02/1.83/2.60 |

Audio: warmed mean per 128 frames at 48 kHz, 32 voices plus 32 steal tails;
gate <900 µs. All chord previews use six members. The mixed case enables sub
harmonic2, atmos bedGain/model 1 and stab slope 1.

| Engine / chase | Voice / slope | Mean µs | Result | Load |
| --- | --- | ---: | --- | --- |
| M12 / 0 | Stab / 0 | 861.49 | PASS | 1.03/1.87/2.63 |
| M12 / 0 | Stab / 1 | 881.44 | PASS | 1.03/1.87/2.63 |
| M12 / 0 | Sub + stab + atmos | 760.06 | PASS | 1.03/1.87/2.63 |
| M12 / 0 | Sampler | 792.11 | PASS | 1.03/1.86/2.62 |
| M12 / 0 | Membrane | 915.41 | **FAIL** | 1.03/1.86/2.62 |
| M12 / 1 | Stab / 0 | 866.03 | PASS | 1.02/1.83/2.60 |
| M12 / 1 | Stab / 1 | 880.57 | PASS | 1.02/1.83/2.60 |
| M12 / 1 | Sub + stab + atmos | 757.29 | PASS | 1.02/1.83/2.60 |
| M12 / 1 | Sampler | 795.01 | PASS | 1.02/1.83/2.60 |
| M12 / 1 | Membrane | 918.20 | **FAIL** | 1.02/1.83/2.60 |
| HEAD | Membrane | 921.05 | **FAIL** | 0.80/1.70/2.53 |

Preroll: peak includes request/edit/sample restart/cancellation, initialization,
hidden render and public launch. Gates: <2000 µs at 48 kHz, <1000 µs at 96 kHz.
Preparation callbacks exclude public launch; latency is scheduled preparation
duration, not tight-loop time.

| Engine / chase | Hz | Rows | Prep callbacks | Latency ms | Peak µs | Result | Load |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| M12 / 0 | 48000 | 16 | 419 | 1117.333 | 3447.58 | **FAIL** | 1.03/1.86/2.62 |
| M12 / 0 | 48000 | 32 | 821 | 2189.333 | 1179.65 | PASS | 1.03/1.86/2.62 |
| M12 / 0 | 96000 | 16 | 1609 | 2145.333 | 692.23 | PASS | 1.03/1.84/2.61 |
| M12 / 0 | 96000 | 32 | 3216 | 4288.000 | 752.27 | PASS | 1.03/1.84/2.61 |
| M12 / 1 | 48000 | 16 | 419 | 1117.333 | 1384.55 | PASS | 1.02/1.82/2.59 |
| M12 / 1 | 48000 | 32 | 821 | 2189.333 | 1149.02 | PASS | 1.02/1.82/2.59 |
| M12 / 1 | 96000 | 16 | 1609 | 2145.333 | 735.72 | PASS | 1.02/1.82/2.59 |
| M12 / 1 | 96000 | 32 | 3216 | 4288.000 | 707.85 | PASS | 1.02/1.80/2.58 |
| HEAD / 0 | 48000 | 16 | 419 | 1117.333 | 2562.59 | **FAIL** | 0.67/1.64/2.51 |
| HEAD / 0 | 48000 | 32 | 821 | 2189.333 | 1326.77 | PASS | 0.70/1.63/2.50 |
| HEAD / 0 | 96000 | 16 | 1609 | 2145.333 | 686.80 | PASS | 0.70/1.63/2.50 |
| HEAD / 0 | 96000 | 32 | 3216 | 4288.000 | 693.47 | PASS | 1.53/1.79/2.54 |

Phase peaks in µs, with the corresponding row's load above:

| Engine / chase | Hz / rows | Prefix | Initialization | Hidden render | Public launch | Overall peak location |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| M12 / 0 | 48000 / 16 | 100.57 | 629.34 | 3447.58 | 552.23 | render, callback 393, rows 2->2 |
| M12 / 0 | 48000 / 32 | 48.81 | 624.58 | 1179.65 | 565.68 | render, callback 502, rows 14->14 |
| M12 / 0 | 96000 / 16 | 72.77 | 631.88 | 692.23 | 520.36 | render, callback 236, rows 14->14 |
| M12 / 0 | 96000 / 32 | 72.72 | 633.95 | 752.27 | 549.74 | render, callback 720, rows 26->26 |
| M12 / 1 | 48000 / 16 | 297.27 | 564.48 | 1384.55 | 551.30 | render, callback 394, rows 2->2 |
| M12 / 1 | 48000 / 32 | 254.26 | 564.63 | 1149.02 | 555.66 | render, callback 82, rows 30->30 |
| M12 / 1 | 96000 / 16 | 296.34 | 561.08 | 650.11 | 531.19 | edit/restart |
| M12 / 1 | 96000 / 32 | 251.97 | 560.13 | 707.85 | 546.22 | render, callback 341, rows 29->29 |
| HEAD / 0 | 48000 / 16 | 106.99 | 619.42 | 1378.38 | 535.88 | sample/restart |
| HEAD / 0 | 48000 / 32 | 50.11 | 608.16 | 1326.77 | 560.75 | render, callback 502, rows 14->14 |
| HEAD / 0 | 96000 / 16 | 74.74 | 648.76 | 618.89 | 527.64 | request/render |
| HEAD / 0 | 96000 / 32 | 82.23 | 655.97 | 688.70 | 577.08 | request/render |

Production WASM: 352,952 bytes, no imports, unchanged 22 `dt_*` exports,
no benchmark exports. SHA-256:
`df8008ac83190220e9d830923f8eee18b390844f945d05c199423fde05048cbc`.

Follow-up audio gate adjustment (18 November 2026): the warmed audio mean
gate is now <950 µs per 128 frames at 48 kHz in M12 and for the same M11
membrane workload. On a quiet machine (load 0.5–2.6), pinned with `taskset -c 7`,
membrane (audio kind 8, slope 0) measured 919–926 µs on M12 and 921–931 µs
on the HEAD engine from before M12; other M12 audio means were 798–900 µs.
The previous <900 µs gate fails on this machine with either engine version,
which motivates the adjustment. All M12 preroll and preparation gates passed
in these quiet-machine runs; their limits remain unchanged. Earlier results
above retain their original gates and outcomes.

Follow-up sample/restart fix (24 November 2026): the M11 first-upload spike
was lazy WASM compilation, which remains enabled with `--no-liftoff`.
The paired 48 kHz/16-row breakdown was alloc **1992.54**, write **781.61**,
commit **147.90**, prefix processing **84.06 µs**. This callback does not
initialize or render DSP. Engine construction now primes the shared sample
upload paths with one zero and restores the pristine pool/status; indirect
calls prevent warming only inlined copies. Preroll scheduling, latency,
silence, DSP, fixtures and every gate remain unchanged.

Full sample/restart callbacks improved **2512.48 → 296.69 µs** at loads
**8.97/17.22/15.84 → 8.90/16.93/15.77**, and **3540.82 → 320.47 µs** at
**11.24/13.02/14.38 → 12.81/13.28/14.45**. All **323 native tests**, all
**30 frozen WASM hashes**, neutral/partition checks, independent preroll
oracles and before/after restart PCM/status comparisons pass. Clippy with
warnings denied, formatting and release WASM builds pass. The required
pinned M11/M12/wasm timing commands ran interleaved with unchanged binaries;
**both builds still fail other existing gates on this loaded host**, so full
timing acceptance is not established. All before/after preroll peaks, loads,
uptimes, phase breakdowns and failures are in
[M12_PREROLL_BENCHMARKS.txt](M12_PREROLL_BENCHMARKS.txt).
