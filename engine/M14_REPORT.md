# M14 engine implementation

**Functional implementation complete; CPU acceptance failed. M14 is not accepted
under §27.4. The remaining work is identified below; no workload or lane cap
was changed to manufacture a pass.**

Built the post-pan channel widener, kick knock, version 13 sparse pattern lanes,
64 song plus 64 pattern lanes, 128-slot masks, pooled song points and 2 MiB
upload storage. The contract and generated files were supplied by Claude;
this implementation has not edited them. All work is inside `engine/`, with
no commit. Temporary compilation storage uses the requested `TMPDIR`.

The widener preserves the original dry/send multiplications, adding opposite
side injections only when width is non-zero. Its integer ring is allocated for
the actual sample rate, with a Butterworth high-pass, queued 20 ms tap fades,
and constant-time history invalidation. It participates in idle detection,
panic, replacement, hidden playback and non-finite recovery. Throws retain
their original route. There is no additional dry-path latency.

Knock follows the frozen phase-zero exponential-sine formula. Live edits retain
phase and decay; silent bookkeeping continues below the audible bound and at
zero. It shares the M13 envelope, release, lifetime and steal fade, leaving
RNG draws and note-chase eligibility unchanged. The frozen 50 ms measurement
at 48 kHz gives 8.010327 dB in 600–1500 Hz at 0.305, and −0.000951 dB in
absolute 90–150 Hz energy.

The decoder retains eight dense records for versions 2–12 and eight song
lanes for versions 8–12. It validates v13 count tables, padding, counted
records, duplicates, interpolation and point limits. Both banks have one
32,768-point pool; descriptors carry offsets. A full blob is 1,465,540 bytes.
Row snapshots own their values. Empty slots avoid point searches; active-slot
masks drive arming, target precedence and descriptor preparation. Exact bit
keys group equal descriptors with a bounded sort, preserving ascending-slot
application and the historical f32/f64 arithmetic. No moving-lane cap exists.

The synchronous decoder now uses an exact command-byte lookup table and
bounded per-pattern target maps. This removes repeated metadata/duplicate
searches during large edits, without deferring a load or weakening validation.

## Compatibility references

Before engine source changes, exported `00d3c20` beneath `engine/target/` and
built its native and wasm engine. The wasm SHA-256 exactly matched
`6fe6326658513d727892313480cc9429c2a7727ccfb912086ff3a4515026c20c`.
`tests/fixtures/m14/PROVENANCE` records the source hashes, toolchain, input
builders and schedules. Separate native/wasm PCM and status references cover
tail, sub drive, mixed chase/preroll and routing, plus all four full demo
arrangements encoded by the baseline's own web code, followed by two-second
tails. The mixed and routing inputs intentionally share the combined scenario.
The new raw corpus is about 1.2 GiB. Existing fixtures remain untouched.

Independent test encoders live in `tests/m14_common/` and
`tests/m14-encoder.mjs`; they do not depend on the new web encoder. Migration
preserves decoded defaults, note-chase settings and historical normalisation.

## Validation and acceptance

`cargo test --release` passed **356 tests on the final source**, including all
full-arrangement references. `cargo clippy --all-targets -- -D warnings`
passes. The release wasm builds without imports, retains all 22 production
exports and their parameter counts, and reports ABI 5 / status 6. Its SHA-256
is `717178117c9da13219f9801ee3e290a24dfdacd4e3dd5807f17926777493c6c3`.

Native tests cover the maximum and malformed sparse layouts, aggregate and
per-lane point caps, dense legacy layouts, bank reuse, reserved NaN/Infinity
migration, slots 63/127, command disarming and live releases. Width tests cover
mono and stereo sources, moving and hard pan, separate dry/send gains, tap
rounding, queued fades, silent tails, zero after enabled history and idle-skip
equivalence. Knock tests cover the spectral definition on native and wasm,
phase/decay recurrences, E extremes, live edits, exact zero, RNG order, lifetime
and stolen state. Full-lane chase/preroll has an independent sample oracle.
The allocation counter stays at zero during full-lane load, playback, edits,
width retargeting and chase/preroll.

All new native and wasm references and neutral v13 equivalents have matched in
completed runs, with irregular ordinary callback partitions. The retained
legacy wasm corpus also passes, including its neutral v13 migrations for
v7–v11; native migration additionally covers v1–v6. No existing reference was
replaced. All sixteen newly captured PCM files have been checked against their
recorded lengths and hashes, including their separate status traces.

`scripts/m14-run-gates.py` ran the retained M11–M13
workloads and prefix gate alongside `tests/m14-wasm.mjs`, with CPU affinity 7,
100 audio warm-up blocks and 1000 measured blocks. The harness retains every
measured peak and failure. It checks effective lane counts (128, with all 79
exponential targets), actual kick occupancy, and maximum copy+decode+render
service time at both 48 and 96 kHz. It also retains the normal 128-frame and
one-frame preview stress measurements separately.

## Gate results

Run: 26 November 2026, 23:10:59–23:13:23 JST. AMD Ryzen 7 9800X3D,
8 cores / 16 threads; Node v26.12.0 with `--no-liftoff`; rustc 1.99.1,
LLVM 23.1.1; Node pinned to logical CPU 7. Our builds and compatibility
renders had finished before timing. The initial `uptime` load averages were
3.53 / 5.32 / 6.84; final values were 3.31 / 4.60 / 6.35. This was not an
idle-host acceptance run. Every failure and spike is retained in
`M14_BENCHMARKS.txt`, including the unchanged retained suites' output.

The M14 harness completed 77 measurement records. All effective-lane and
occupancy assertions passed. Its 33 recorded failure messages include a
repeated preroll deadline assertion; they are not 33 distinct workloads.

Audio scaling, ordinary 128-frame calls, widths off; limit 950 µs mean:

| Pattern + song lanes | Mean µs | Peak µs | Result |
| --- | ---: | ---: | --- |
| 0 + 0 | 649.63 | 1752.31 | Mean passes |
| 8 + 8 | 706.24 | 1573.30 | Mean passes |
| 64 + 0 | 853.62 | 1646.74 | Mean passes |
| 0 + 64 | 906.94 | 1790.97 | Mean passes |
| 64 + 64, distinct moving | 1086.60 | 1697.90 | Fails |
| 64 + 64, identical ramps | 801.03 | 1574.35 | Mean passes |
| 64 + 64, constants | 1256.39 | 1642.59 | Fails |
| 64 + 64, step | 950.96 | 1466.09 | Fails |
| 64 + 64, fully masked song scope | 842.92 | 1322.94 | Mean passes |

With all lanes and wideners enabled, combined one-frame preview/steal stress
means were 1181.94 µs (kick), 1146.28 µs (mixed), 1258.34 µs (stab), and
944.30 µs (membrane). The first three fail. Ordinary-call means were 884.22,
965.42, 970.62 and 774.70 µs respectively. The row-boundary workload measured
884.00 µs mean / 1502.01 µs peak. Width-edit cases measured 916.57–977.72 µs;
the two oversampled cases failed. Kick-only decay/E extremes with verified
32 kicks and 32 kick tails passed their means at 775.07–796.82 µs.

Preparation retains 256 rows per callback, with no reduced budget:

| Song points; note chase | Peak µs | Tight-loop ms | Scheduled launch bound ms |
| --- | ---: | ---: | ---: |
| 64 × 512; off | 3014.60 | 90.82 | 94.93 |
| 64 × 512; on | 6114.10 | 118.64 | 121.29 |
| 8 × 4096; off | 2426.22 | 51.64 | 89.17 |
| 8 × 4096; on | 4667.71 | 128.90 | 131.50 |
| 64 empty records; off | 1537.80 | 41.72 | 88.92 |
| 64 empty records; on | 3634.80 | 83.49 | 93.38 |

Every preparation peak fails 900 µs; both populated note-chase cases also fail
100 ms. These fixtures retain 64 patterns with 64 pattern lanes each, dense
commands/events, changing targets and unique ramps.

M14 preroll peaks for 16/32 rows were 2305.63 / 2369.26 µs at 48 kHz
(limit 2000), and 33269.98 / 2080.63 µs at 96 kHz (limit 1000). All fail.
The 33 ms spike has not been discarded. The fixture reaches 32 voices plus
32 steal tails at both rates, and includes edit/sample restarts and launch.

Maximum-blob edit service, including copy, decode and the next render:

| Rate / state | Mean µs | Peak µs | Deadline µs |
| --- | ---: | ---: | ---: |
| 48 kHz, normal | 1426.65 | 1704.77 | 2666.67 |
| 96 kHz, normal | 1418.85 | 2232.26 | 1333.33 |
| 48 kHz, hidden preparation | 4139.41 | 5050.56 | 2666.67 |
| 96 kHz, hidden preparation | 4140.09 | 5394.18 | 1333.33 |

Only the normal 48 kHz maximum edit passes. The 96 kHz normal mean itself
exceeds the deadline, so this cannot be dismissed as a single timing spike.
Maximum replacement, sparse/legacy reuse, final-record rejection and serial
sample-upload cases are recorded individually in the raw log. Some also fail.
The exact decoder optimisation reduced warm copy+decode substantially, but
has not made synchronous edits safe under all required service workloads.

The retained suites also returned failure: M11 audio passed at 911.37 µs,
but its 96 kHz preroll failed; M12 audio ranged 802.53–1067.70 µs; M13 ranged
783.41–1190.54 µs. Their preroll failures include large spikes (one M13 peak
was 116.735 ms). Retained prefix sparse/slides/unique peaks were 274.19,
286.54 and 473.92 µs; its cold dense run reached 9251.86 µs and a 116.64 ms
scheduled launch bound. No earlier gate has been declared passed overall.

## Remaining work and acceptance blockers

The required sound, format and compatibility work is implemented and tested.
CPU acceptance, and a load path meeting every service deadline, are **not done**.
Further exact optimisation is needed for 128-lane rendering and prefix replay;
a quiet-host run is also needed to separate reproducible cost from timing
spikes. The present results do not justify claiming that quiet operation alone
will solve the sustained overruns.

The load path still returns a synchronous transactional result. Its decoder
was reworked, but the required service gate still fails. A further load-path
redesign is required before acceptance. One concrete next design is staged
song upload/validation into the inactive bank, with a bounded budget per
callback and an atomic revision commit once complete. The host must pace the
chunks and report final validation errors asynchronously; cancellation, sample
upload ordering and edits during hidden preparation must be specified and
tested. This needs coordinated web/contract work: simply returning success
from today's `dt_load_song` before validation would break its existing failure
semantics. No asynchronous success, partial song, reduced lane limit or changed
preparation budget has been introduced behind the frozen ABI.

The gate runner and raw measurements are ready for review. M14 must remain
unaccepted until the implementation meets the frozen gates or Claude and the
user explicitly agree a scope/contract change, as §27.4 requires. No commit
or publication was made.

## Contract observation

The review calls 8 kHz supported, but the pre-existing public initialisers and
regression tests deliberately reject rates below 22.05 kHz. This milestone
retains that public behaviour; the isolated widener is additionally tested at
8 kHz, including its cutoff clamp. If 8 kHz public engine support is intended,
that needs a separate agreement about the existing rate restriction. No
contract change was needed for the six controls, lane layouts or capacity.

## Round 2 — fixture storage and exact optimisation

Work began by reading the original report and complete raw benchmark log. The
first change was fixture storage. All sixteen PCM streams and sixteen status
files were checked against their existing frame counts and SHA-256 values,
then removed from `tests/fixtures/m14/`. The tests already hash complete renders
and status traces, so all four full arrangements and their tails remain covered.
No frozen reference changed. No M14 test consumes raw PCM for sample-level
comparison; retaining short raw duplicates would therefore serve no test.
The fixture tree is approximately 1.55 MB, comfortably below 30 MB.

The raw files are preserved in ignored `engine/target/m14-goldens/`. The requested
`~/.cache/dub-techno-sep/m14-goldens/` destination is outside this session's writable
roots. That final archive move remains outstanding; no raw data was discarded.
`tests/fixtures/m14/PROVENANCE` documents the preserved location and recapture
using the archived M13 engine and the original inputs/schedules.

### Profiling and implementation

Before decoder changes, `tests/m14-service-baseline.mjs` measured the archived
M13 wasm (`6fe63266…c20c`) with the largest version 12 blob: 991,876 bytes,
64 patterns, 128 orders, eight dense pattern lanes per pattern and eight song
lanes of 4096 points. The input SHA-256 is
`c5e7bac89b69bb7e3b9ae24bf601a25f86b27a3eeb335d9e735d3bac29f155fa`.
It uses the same ten warm-up / 100 measured edits, sample-upload interleave,
load modes and copy + decode + next-render deadlines as the M14 service gate.
The initial measurements already failed hidden edit service at both rates:
3388.48 µs peak / 2770.91 µs mean at 48 kHz, and 3353.17 / 2565.03 µs at
96 kHz. Normal 96 kHz also failed its peak, 1406.75 µs, despite a passing
902.83 µs mean. These failures predate M14. Normal 48 kHz passed at
1449.97 µs peak / 991.36 µs mean. Replacement passed all four baseline cases.
The full measurements, including load and copy/decode split, are appended to
the benchmark log.

Node statistical profiles repeated the frozen 128-lane preparation input for
200 complete prefixes. With note chase off, 51.2% of ticks were in wasm `powf`,
19.3% in row lane setup and 11.5% in lane sampling. With note chase on, heap
popping accounted for 31.2%, powers 28.8% and lane setup 11.8%. A separate
10,000-edit decode profile attributed 63.3% to the main decoder and 20.7% to
the old LFO migration helper, even though v13 requires no such migration.
These are sampled attribution figures, not deadline measurements. The scripts
and profile summaries are retained; raw profiles are under `engine/target/`.

The resulting changes are exact:

- Audio compiles active lane groups and target lists when arming changes.
  Constant endpoints, held steps and segments after their final point are
  evaluated once and retain their `seq` value. They do no lane work on ordinary
  samples. Live-release, target cancellation, scope unmasking and row changes
  invalidate/rebuild the appropriate evaluation plan. Moving lanes retain the
  original f32 endpoint subtraction and f64 interpolation/division order.
- On wasm, `src/lane_power.rs` prepares the base-dependent part of the
  toolchain's fdlibm `powf`. The remaining f32 operations, coefficients,
  truncations and special cases are unchanged. Native lanes retain native
  `powf`. This is a specialisation of the
  [Rust compiler-builtins implementation](https://github.com/rust-lang/compiler-builtins/blob/main/libm/src/math/powf.rs),
  with its licence retained. A benchmark-only differential export checks
  262,144 inputs per table entry (33,554,432 comparisons, including identity
  entries), plus exact endpoints, against the toolchain's untouched wasm
  `powf`; it must be rerun when the toolchain changes.
- Control replay retains the last normalised write per target and converts it
  only before an L slide reads it or before the preparation callback returns.
  Disappearing lanes keep their last write; commands replace or disarm pending
  writes with the original precedence. Explicit cutoff points still stop L.
  Note metadata does not read these lane values. The 256-row callback budget,
  clocks, note eligibility and preparation/launch callback schedule are intact.
- The event heap moves compact keys and slot indices instead of Hit payloads.
  Prefix replay drains a row's events in exactly `(time, gate priority, serial)`
  order, retaining a valid heap for future events and ordinary audio. Capacity,
  overflow handling and scheduling order are unchanged.
- Decoder metadata uses indexed lookups. Storage that is immediately overwritten
  no longer gets a preliminary clear; every absent pattern, slot and legacy
  padded channel is still cleared. Point validation uses bounded slices and
  preserves truncated-input error precedence. Inlining legacy point migration
  eliminates its per-point call on modern inputs. Upload remains synchronous
  and transactional; no staged interface has been implemented.

Final validation and gate results follow below.

### Staged song-upload proposal for Claude's review — not implemented

Synchronous service still has to share one deadline with rendering or hidden
preparation. If the final service results below cannot satisfy that deadline,
review this coordinated engine/host change before implementation:

- **ABI and state:** retain today's synchronous `dt_load_song` and its return
  semantics. Introduce a new, explicitly versioned ABI/status extension with
  `song_begin(total_bytes, mode, revision) -> transfer_id`,
  `song_chunk(id, offset, length)`, `song_finish(id)` and `song_cancel(id)`.
  Chunks are consumed synchronously from the existing upload area. Status or
  a dedicated result accessor reports transfer ID, accepted bytes, phase,
  validation error and applied revision. Begin/chunk success means accepted
  input only; finish remains pending until validation and atomic commit.
- **Host pacing:** permit one active transfer and at most one bounded chunk per
  callback. A measured copy/validation budget must fit alongside the existing
  audio or 256-row preparation work at 96 kHz, without reducing either workload.
  The host waits for consumed-byte acknowledgement before sending another
  chunk. Validation advances in resumable bounded units, including cells,
  lane records and points; finalisation must also have a measured bound.
  Size alone is insufficient pacing, since validation costs vary by record.
- **Errors and cancellation:** reject excessive length, unknown tokens,
  out-of-order offsets, overlap, overflow and post-finish chunks immediately.
  Report format/parameter errors asynchronously against the same token and
  revision. No failure exposes a partial bank or changes the active song.
  Cancellation invalidates the token and inactive decoder state in bounded
  time. A newer edit explicitly cancels the old transfer; stale acknowledgements
  cannot commit it. Panic/stop and transfer cancellation need distinct semantics.
- **Commit and preparation:** latch load mode and revision at begin. Commit only
  after the entire blob has passed the existing validation, atomically at a
  callback boundary. Apply existing edit/replacement semantics then, including
  a hidden-preparation restart when required. Cancellation or failed validation
  leaves the active revision and its preparation intact. Reserve the inactive
  bank against simultaneous synchronous loads; return busy rather than silently
  replacing an unfinished upload.
- **Sample ordering:** song chunks and sample writes share the upload area, so
  the host must serialise each copy-and-consume operation and await its
  acknowledgement before reusing that memory. Sample alloc/write/commit/free
  operations keep their existing order. A sample operation that must follow a
  song revision waits for that revision's applied/failed result, not merely its
  finish acknowledgement. Independently interleaved sample commits take effect
  at their normal point and retain today's preparation-restart behaviour;
  song references resolve against sample state at the eventual song commit.
  Document this ordering and test cancellation and sample changes at every
  transfer phase before accepting the ABI.

This is a proposal only. It changes neither the frozen ABI 5/status 6 nor the
current gates, and it does not claim that staging alone fixes audio or prefix
callback overruns.

### Round 2 final validation and measured results

**CPU acceptance still fails.** All nine ordinary lane-scaling means now pass,
including 128 distinct moving lanes; the note-chase preparation peaks, selected
one-frame stress cases, preroll peaks and hidden edit service still fail.

`cargo test --release` passed **357 tests**, including the complete native
corpora and the added differential queue test. The final constant-size iterator
lint adjustment also passed all 22 decoder/lane integration tests. Both
`cargo clippy --all-targets -- -D warnings` and wasm clippy with benchmark
internals and warnings denied pass. The release wasm builds; ABI checks retain
no imports, all 22 production exports, ABI 5/status 6 and 2 MiB upload storage.
All M14 and retained legacy wasm references pass, with neutral migration and
ordinary partition checks. No reference was recaptured or replaced. The wasm
knock measurement remains +8.010326472564 dB treble / −0.000951002363 dB bass.

Production wasm SHA-256: `6c2a5b621f436b529f52f699c25466db8e34c9f1e6f9d68baad0d58325196c1c`.

Benchmark wasm SHA-256: `6958e653a580ef3695b276d23a6b20e82f674f56314b2e29416612215e6d798a`.

The final gates ran **27 November, 00:04:28–00:06:44 JST**; the adjacent v12
comparison finished at 00:06:49. `uptime` before the gates reported
**9.20 / 9.60 / 9.98**, after the gates **8.13 / 9.20 / 9.78**, and after the
comparison **8.12 / 9.18 / 9.77**. CPU 7 affinity, Node v26.12.0
`--no-liftoff`, rustc 1.99.1 and all warm-up/sample counts remain unchanged.
Our builds and compatibility renders had finished before these measurements.
This remains a loaded-host run; every peak and failure is retained.

Reproduce the measurements with the existing archived M13 build:

```sh
export TMPDIR="$HOME/.cache/dub-techno-sep/tmp"
cargo build --release --target wasm32-unknown-unknown --features bench-internals --target-dir target/m14-bench
python3 scripts/m14-run-gates.py
python3 scripts/m14-run-service-comparison.py
```

The runners retain failures and return non-zero when gates fail.

Audio scaling, 128-frame calls, width off; mean gate 950 µs. Ratios below use
the **same-run means** of 0+0 and 8+8, not the earlier round. They reduce some
host-load sensitivity but are not a correction for arbitrary scheduling
interruptions or changes in DSP cost caused by the automated parameter values.

| Pattern + song lanes | Mean µs | Peak µs | Mean / 0+0 | Mean / 8+8 |
| --- | ---: | ---: | ---: | ---: |
| 0 + 0 | 717.56 | 1335.07 | 1.000 | 0.936 |
| 8 + 8 | 766.90 | 5537.65 | 1.069 | 1.000 |
| 64 + 0 | 859.58 | 1667.11 | 1.198 | 1.121 |
| 0 + 64 | 843.47 | 1657.56 | 1.175 | 1.100 |
| 64 + 64, distinct | 944.96 | 1603.08 | 1.317 | 1.232 |
| 64 + 64, identical | 824.40 | 1745.19 | 1.149 | 1.075 |
| 64 + 64, constant | 718.24 | 1131.69 | 1.001 | 0.937 |
| 64 + 64, step | 711.30 | 1022.45 | 0.991 | 0.928 |
| 64 + 64, masked | 820.27 | 1171.79 | 1.143 | 1.070 |

Distinct moving lanes fell from **1.673× to 1.317×** the same-run 0+0 cost
(and 1.539× to 1.232× the 8+8 cost). Constants fell from 1.934× to 1.001×,
and steps from 1.464× to 0.991× the 0+0 cost. The distinct mean has only
5.04 µs of margin in this run, so this is not a claim of robust overall headroom.

All four width-edit means passed (853.47–936.37 µs), as did ordinary combined
audio (615.38–885.57 µs) and row-boundary audio (816.77 µs mean / 1268.04 µs
peak). Combined one-frame stress still fails for kick, mixed and stab at
1102.33, 1059.97 and 1154.91 µs; membrane passes at 825.98 µs. One kick-only
extreme also fails: knock 1, decay 0.002, E scale 15.9375, 1010.66 µs.
These failures are retained even though that case has no lanes.

Preparation retains 256 rows per callback. All six 100 ms total/launch bounds
now pass. All three control-only peaks pass 900 µs; all three note-chase peaks
still fail it. Peak ratios again use the same-run audio references.

| Song points; note chase | Peak µs | Tight-loop ms | Scheduled ms | Peak / 0+0 | Peak / 8+8 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 64 × 512; off | 845.89 | 20.19 | 88.63 | 1.179 | 1.103 |
| 64 × 512; on | 2728.96 | 63.28 | 88.92 | 3.803 | 3.558 |
| 8 × 4096; off | 564.04 | 13.57 | 88.79 | 0.786 | 0.735 |
| 8 × 4096; on | 2357.37 | 50.91 | 88.82 | 3.285 | 3.074 |
| 64 × 0; off | 775.59 | 18.92 | 88.70 | 1.081 | 1.011 |
| 64 × 0; on | 2341.67 | 53.33 | 88.83 | 3.263 | 3.053 |

A final note-chase profile, taken after the gates, puts 33.2% of ticks in the
main event-key sorts, 17.3% in replay/held-note processing and 16.9% in lane
setup. `powf` is down to 0.1%. Further work should address that remaining
event and row bookkeeping without weakening ordering or the row budget.
The 50–63 ms note-chase totals also show that the peak failures cannot all be
explained away as isolated interruptions.

Preroll still fails all four peak gates:

| Rate / rows | Peak µs | Gate µs | Peak / 0+0 | Peak / 8+8 |
| --- | ---: | ---: | ---: | ---: |
| 48000 / 16 | 3247.44 | 2000 | 4.526 | 4.235 |
| 48000 / 32 | 2316.46 | 2000 | 3.228 | 3.021 |
| 96000 / 16 | 1361.08 | 1000 | 1.897 | 1.775 |
| 96000 / 32 | 1203.06 | 1000 | 1.677 | 1.569 |

Maximum v13 edit service (1,465,540 bytes), mode 0, copy + decode + next render:

| Rate / state | Mean µs | Peak µs | Deadline µs | Mean / 0+0 | Mean / 8+8 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 48000 / normal | 929.71 | 1327.29 | 2666.67 | 1.296 | 1.212 |
| 48000 / hidden | 2128.85 | 2862.47 | 2666.67 | 2.967 | 2.776 |
| 96000 / normal | 886.04 | 1263.64 | 1333.33 | 1.235 | 1.155 |
| 96000 / hidden | 2193.65 | 3080.51 | 1333.33 | 3.057 | 2.860 |

Both normal maximum edits now pass. Hidden maximum edits still fail, as do
the rejected-last-record hidden service cases at 48 kHz mode 0 and 96 kHz
modes 0/1. Every successful replacement case passes. Maximum copy/decode
peaks in the normal edit cases are now 352.64 / 339.08 µs at 48 / 96 kHz.

Back-to-back **identical maximum v12** comparison after the gates, edit mode:

| Rate / state | M13 mean µs | M13 peak µs | M14 mean µs | M14 peak µs |
| --- | ---: | ---: | ---: | ---: |
| 48000 / normal | 973.32 | 1438.37 | 656.26 | 1085.16 |
| 48000 / hidden | 2680.44 | 3444.79 | 1619.45 | 2403.89 |
| 96000 / normal | 1026.71 | 1593.55 | 662.23 | 990.17 |
| 96000 / hidden | 2596.35 | 3313.41 | 1759.71 | 2390.16 |

M13 fails normal 96 kHz and both hidden edit cases; M14 now fails only the
hidden 96 kHz case on this same v12 input. All replacement cases pass on both
builds. Normal decode means fall from 438.49 to 145.50 µs at 48 kHz and from
476.05 to 149.10 µs at 96 kHz. Copy remains about 16–19 µs. The existing
TypedArray bulk copy is already a small cost; replacing it would not resolve
the remaining deadline misses.

Hidden preparation itself peaks above the 96 kHz service deadline, even before
adding upload work. Staging is therefore **not a sufficient fix**, nor do these
results prove it is the only possible solution after replay is improved. The
proposal above is for review if a bounded upload path is still needed; it has
not been built.

The unchanged retained M11/M12/M13 and prefix gate commands also all exit 1.
M11 audio is 1080.85 µs; M12 spans 774.80–1450.11 µs and M13
848.22–1171.40 µs. The retained cold dense prefix records 13476.64 µs peak,
33890.12 µs launch and 132.70 ms scheduled bound; sparse/slides/unique peaks
are 452.50 / 453.72 / 443.57 µs. No spike or retained failure was discarded.

The M14 matrix contains **77 records and 17 failure messages**, including its
repeated preroll assertion. Same-run cost ratios are appended to the raw log.
All lane-count, exponential-target and occupancy assertions passed. The
contract source hash is unchanged. No lane cap, reduced row budget, altered
gate, asynchronous load semantics or commit was introduced. M14 remains
unaccepted; the external archive move is also still outstanding.

## Round 3 — note-chase preparation and interleaved baseline comparison

The accepted Round 2 changes are retained. Claude has completed the archive
move to `~/.cache/dub-techno-sep/m14-goldens/`; the earlier outstanding-move
statements above are historical. This round does not edit `PROVENANCE`, its
archive paragraph, any frozen reference or anything outside `engine/`.
Temporary compilation storage uses `TMPDIR=$HOME/.cache/dub-techno-sep/tmp`.
There is no commit.

### Exact preparation changes

Replay now appends a row's events as a batch instead of repairing a heap after
every insertion. A sorted remainder stays sorted, and an already ordered batch
needs no sort. Otherwise, a stable radix sort moves 32-bit integer keys for
relative timestamp, gate priority and original tie position. The existing
sorted remainder precedes newly assigned serials, so original tie position is
exactly serial order within equal time/priority keys. Serial wrap and timestamp
spans beyond the packed range use the original full comparator. The resulting
queue is also a valid heap for ordinary playback. Queue capacity, rejected-event
handling, group identities, `(time, gate priority, serial)` order and the
256-row callback budget are unchanged.

Held-note replay keeps the latest eligible replacement event per channel.
Retriggers can replace it and matching gates can clear it without constructing
chord members that nobody reads. A slide materialises its predecessor before
reading inherited scale, volume or pan. Each preparation callback materialises
all remaining groups before returning; launch sees the same complete state.
Rows with no relevant event leave held groups alone. Eligibility, releases,
member ordering and RNG behaviour are unchanged.

Chase lane setup now prepares only the normalised interpolation fields that
replay reads. It retains the original f32 endpoint subtraction and f64
interpolation order. The ordinary lane entry path rebuilds DSP conversion
fields before audio reads them. Hidden edit service and synchronous upload
semantics have not been redesigned. The staged-upload section above remains
an unimplemented proposal.

Two additional differential tests cover batched queues against the ordinary
heap (including equal-time gates, serial wrap, overflow, wide timestamps and
mixed ordinary/replay operations), and 20,000 held-note events against the
independent reducer, observed across callback-sized batches. Existing sample
oracles and frozen renders check the resulting audio and transport state.

### Comparison method

`scripts/m14-run-ab.py` runs five adjacent **M13 then M14** pairs for each of
four suites, interleaving builds throughout the measurement session. Each run
uses CPU 7 affinity and Node `--no-liftoff`; there are no concurrent builds or
compatibility renders from this task during timing. The retained M11, M12 and
M13 scripts gain only an optional `DT_CONTRACT` path override. Both builds use
the archived M13 contract, so M14 defaults cannot populate parameter words
that M13 still requires to be zero. Timing and workload code stays unchanged,
including the 100 warm-up / 1000 measured audio
blocks, occupancy checks, preroll schedules and failure assertions. The M13
benchmark binary is built from the archived `target/m13-base` source with
`bench-internals`, into its separate `target/bench` directory; the frozen
production binary is preserved.

`tests/m14-shared-costs.mjs` additionally runs the M14 one-frame preview/steal
schedule for kick, mixed and stab, and the M14 preroll schedule at both rates,
on a common v12 input. This has eight lanes per scope, the retained sixteen
channel-cutoff targets and neutral width/knock; the M14 point values, enabled
M13 instrument controls and host-call schedule are preserved. Both engines
receive identical bytes, whose SHA-256 values are logged. M13 cannot decode
v13, run 128 lanes or enable width/knock, so these comparisons isolate the
shared workload. They do not substitute for the full M14 gates.

Ratios are **M14 / M13 within each adjacent pair**. Tables report their median
and full minimum–maximum range across all five pairs. The raw log also retains
each absolute measurement, every paired ratio, mean ratio, sample standard
deviation, exit code and before/after `uptime`. Means are compared with means;
preroll peaks are compared with peaks, including edit/sample restarts and
launch. No outlier or failed run is removed. A shared failure with M14 no worse
than M13 is a pre-existing limit; a persistently higher shared cost is evidence
of regression. A range crossing one is reported as mixed evidence rather than
silently assigned to machine load.

The collector initially paused after the first M12 baseline run because it
looked for one-line preroll records; those suites write them in their final
JSON file. The completeness assertion caught this. All 18 records were
recovered from that run's JSON before continuing with M14. No measurement was
repeated or discarded; the first M12 pair includes this collector pause.

### Final validation and complete gate run

`cargo test --release` passes **359 tests** (357 retained plus the two new
differential tests). Native `cargo clippy --all-targets -- -D warnings` and
wasm clippy with `bench-internals` and `-D warnings` both pass. Production and
benchmark release wasm builds pass. The production module remains import-free
with 22 exports, ABI 5/status 6. The wasm DSP check, all retained M13 references,
all M14 PCM/status references, neutral migrations and irregular partitions
pass. No reference was recaptured. The prepared-power gate also passes all
33,554,432 comparisons and endpoints.

Production wasm SHA-256:
`0cab0ee85baf9775e127a6e30a8e37c45ecac39d99f5a833178175e59f9ca8d7`.
Benchmark wasm SHA-256:
`89705a2346a1caaf35ec41bdbde1abec4668f82f53e6a9d9efac54c3fc3ef2ac`.

Validation ran from 00:36:27 to 01:05:31 JST on 27 November 2026. Before/after
`uptime` load averages were **8.13 / 6.76 / 6.78** and
**4.78 / 2.94 / 3.47**. The subsequent gates ran from 01:06:22 to 01:08:11;
their before/after loads were **2.68 / 2.65 / 3.34** and
**2.42 / 2.55 / 3.23**. The machine became substantially less loaded than in
Round 2. Absolute reductions between those rounds therefore combine the code
change with changed host conditions; the adjacent comparisons below separate
them more usefully.

The complete M14 matrix retains **77 records and seven failure messages**,
including one repeated preroll assertion. All effective-lane and occupancy
assertions pass. Preparation still processes 256 rows per callback:

| Song records × points | Note chase | Peak µs | Tight-loop ms | Scheduled ms | 900 µs peak |
| --- | --- | ---: | ---: | ---: | --- |
| 64 × 512 | Off | 514.05 | 15.28 | 88.49 | Pass |
| 64 × 512 | On | 1036.36 | 29.15 | 88.49 | Fail |
| 8 × 4096 | Off | 353.25 | 10.45 | 88.46 | Pass |
| 8 × 4096 | On | 871.97 | 24.47 | 88.52 | Pass |
| 64 × 0 | Off | 604.52 | 14.01 | 88.66 | Pass |
| 64 × 0 | On | 912.88 | 27.16 | 88.50 | Fail |

All six 100 ms total/scheduled bounds pass. Two note-chase peaks still fail;
the 8 × 4096 note-chase case now passes in this complete run. This is an
improvement, not completion of the preparation acceptance requirement.

All ordinary audio means, width-edit means, row-boundary work and kick-only
extremes pass. The 128 distinct moving lanes measure 754.79 µs mean; constants
and steps measure 591.21 and 603.43 µs. Combined one-frame preview/steal means
with 128 lanes and width 2 are 962.48 µs for kick, 930.20 µs for mixed,
1033.36 µs for stab and 721.80 µs for membrane. Kick and stab still fail 950 µs.
These full-feature cases must remain distinguished from the shared v12
comparison below.

| Full M14 preroll | 16-row peak µs | 32-row peak µs | Gate µs |
| --- | ---: | ---: | ---: |
| 48 kHz | 1553.29 | 1964.12 | 2000 |
| 96 kHz | 1096.90 | 5975.40 | 1000 |

Both 48 kHz cases pass; both 96 kHz cases fail. The 5.98 ms render spike is
retained. All service cases pass in this run. Maximum-blob edit service is:

| Rate / state | Mean µs | Peak µs | Deadline µs |
| --- | ---: | ---: | ---: |
| 48 kHz / normal | 828.49 | 863.09 | 2666.67 |
| 48 kHz / hidden preparation | 1154.46 | 1566.01 | 2666.67 |
| 96 kHz / normal | 815.14 | 841.72 | 1333.33 |
| 96 kHz / hidden preparation | 1147.84 | 1289.79 | 1333.33 |

The hidden 96 kHz peak has only 43.55 µs of margin. This does not erase the
previously observed M13/M14 hidden-service failures or establish robust service
headroom under the earlier load. The load path itself is unchanged this round;
the preparation optimisation and lower load also benefit the service gate.
Staged upload remains a proposal.

The retained M11 suite passes in this complete run. M12, M13 and the retained
prefix suite still exit 1; their complete outputs and failures are appended.

### Paired Round 2 / Round 3 preparation result

A further three adjacent pairs use the preserved Round 2 benchmark binary
(`6958e653…d798a`) and the final Round 3 binary, with the unchanged full M14
prefix inputs. This avoids attributing the much lower host load to the code
change. Each run retains ten warm traversals followed by ten timed traversals.
The following ratios are **Round 3 / Round 2**, median (minimum–maximum):

| Song records × points; chase on | Peak ratio | Tight-loop time ratio | Round 3 peak range µs |
| --- | ---: | ---: | ---: |
| 64 × 512 | 0.551 (0.523–0.716) | 0.607 (0.601–0.674) | 980.83–1264.00 |
| 8 × 4096 | 0.371 (0.141–0.520) | 0.559 (0.322–0.577) | 807.55–998.64 |
| 64 × 0 | 0.538 (0.514–0.599) | 0.591 (0.589–0.596) | 913.98–1018.30 |

The prefix comparison ran from 01:22:07 to 01:22:28 JST; before/after `uptime`
was **2.43 / 2.35 / 2.64** and **2.52 / 2.38 / 2.64**. Every total/scheduled
bound remains below 100 ms across these paired runs (largest scheduled bound:
98.18 ms).

The paired median tight-loop reductions are **39.3%, 44.1% and 40.9%**;
median peak reductions are 44.9%, 62.9% and 46.2%. Every paired note-chase run
improves both measures. The 8 × 4096 case nevertheless exceeds 900 µs in one
of these three Round 3 runs, and the other two note-chase cases exceed it in
all three. A control-only 64 × 512 run also retains a 1020.29 µs spike;
control-only peak ratios are mixed. None of these extra failures is discarded
in favour of the better complete-gate result.

The final 200-prefix statistical profile puts 23.6% of ticks in queue ordering,
24.1% in lane setup, 18.3% in the preparation loop, 10.3% in scheduling and
8.6% in replay. This compares with Round 2's 33.2% in event-key sorts and
17.3% in replay. These are sampled proportions, not deadline measurements.
There is still substantial row/lane/queue bookkeeping to reduce before the
900 µs bound is met consistently.

### Interleaved M13 / M14 results

The comparison contains **40 engine/suite runs, 480 measurements and 48
workload summaries**: five pairs for every workload below. It ran from
01:08:11 to 01:22:07 JST; before/after `uptime` was
**2.42 / 2.55 / 3.23** and **2.43 / 2.35 / 2.64**. Recorded one-minute load
averages span 1.45–2.53. These are lower-load observations than Round 2, not a
reproduction of its 6–10 load. The preserved earlier failures remain relevant;
the paired ratios assess comparative cost under the conditions actually seen.

The M13 diagnostic build SHA-256 is
`82a0326f45b26de23b454da9547456083a4494f8aaa6d46c934279b811ba8146`.
The frozen production M13 binary was not overwritten. Input contract and
shared-input hashes are in the raw log.

All **240 audio means** in the paired comparison pass 950 µs on both engines.
The absolute columns below are medians of the five run means. The ratio column
is the median of the five **paired** ratios, which need not equal the quotient
of the two absolute medians. Parentheses give the complete ratio range.

| Audio workload | Note chase | M13 median mean µs | M14 median mean µs | M14/M13 median (range) |
| --- | --- | ---: | ---: | ---: |
| M11 / membrane | Legacy off | 878.85 | 870.24 | 0.9876 (0.9836–0.9937) |
| M12 / stab, slope 0 | Off | 878.30 | 879.63 | 0.9963 (0.9889–1.0054) |
| M12 / stab, slope 1 | Off | 889.21 | 883.77 | 0.9939 (0.9925–0.9980) |
| M12 / mixed | Off | 767.69 | 757.43 | 0.9854 (0.9808–0.9925) |
| M12 / sampler | Off | 803.63 | 797.54 | 0.9890 (0.9843–0.9976) |
| M12 / membrane | Off | 931.75 | 925.36 | 0.9916 (0.9816–1.0002) |
| M12 / stab, slope 0 | On | 883.95 | 884.35 | 1.0013 (0.9939–1.0030) |
| M12 / stab, slope 1 | On | 891.38 | 885.61 | 0.9938 (0.9887–1.0006) |
| M12 / mixed | On | 765.62 | 755.59 | 0.9845 (0.9817–1.0094) |
| M12 / sampler | On | 806.77 | 794.68 | 0.9850 (0.9808–0.9906) |
| M12 / membrane | On | 931.98 | 925.87 | 0.9934 (0.9893–1.0075) |
| M13 / kick | Off | 738.61 | 744.82 | 1.0104 (1.0054–1.0163) |
| M13 / sub | Off | 792.95 | 785.57 | 0.9884 (0.9793–0.9986) |
| M13 / sub drive ramp | Off | 811.96 | 799.40 | 0.9836 (0.9814–0.9950) |
| M13 / mixed | Off | 758.31 | 755.52 | 0.9974 (0.9869–1.0041) |
| M13 / mixed drive ramp | Off | 763.45 | 759.42 | 0.9938 (0.9835–1.0058) |
| M13 / kick | On | 742.02 | 748.62 | 1.0080 (1.0044–1.0139) |
| M13 / sub | On | 793.98 | 787.74 | 0.9912 (0.9779–0.9968) |
| M13 / sub drive ramp | On | 810.00 | 801.71 | 0.9863 (0.9778–0.9989) |
| M13 / mixed | On | 759.47 | 756.75 | 0.9961 (0.9871–1.0113) |
| M13 / mixed drive ramp | On | 759.74 | 758.22 | 0.9980 (0.9799–1.0035) |
| Shared M14 schedule / kick | On | 742.20 | 744.00 | 1.0046 (0.9897–1.0151) |
| Shared M14 schedule / mixed | On | 762.42 | 753.25 | 0.9924 (0.9840–0.9997) |
| Shared M14 schedule / stab | On | 887.72 | 880.97 | 0.9935 (0.9815–0.9971) |

Preroll columns are medians of the five **run peaks**, in µs. Each run's maximum
includes the complete existing request/edit/sample/restart/launch schedule.
The limit is 2000 µs at 48 kHz and 1000 µs at 96 kHz. The final column counts
failed run peaks out of five, **M13 / M14**.

| Preroll workload | Note chase | kHz / rows | M13 median peak µs | M14 median peak µs | M14/M13 median (range) | Failures M13/M14 |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| M11 | Legacy off | 48 / 16 | 1274.87 | 1249.07 | 0.9933 (0.9647–1.0667) | 0/0 |
| M11 | Legacy off | 48 / 32 | 1375.02 | 1374.08 | 0.9908 (0.9655–1.0309) | 0/0 |
| M11 | Legacy off | 96 / 16 | 945.62 | 938.01 | 1.0055 (0.9865–1.0071) | 0/0 |
| M11 | Legacy off | 96 / 32 | 938.88 | 922.51 | 0.9869 (0.7843–1.0371) | 0/0 |
| M12 | Off | 48 / 16 | 1365.00 | 1427.79 | 0.9745 (0.2938–2.1103) | 1/1 |
| M12 | Off | 48 / 32 | 1663.96 | 1638.14 | 0.9941 (0.9700–1.0015) | 0/0 |
| M12 | Off | 96 / 16 | 984.17 | 966.75 | 0.9918 (0.8619–1.0418) | 1/1 |
| M12 | Off | 96 / 32 | 989.80 | 966.77 | 0.9768 (0.9635–1.0420) | 1/1 |
| M12 | On | 48 / 16 | 1150.85 | 1169.20 | 1.0119 (0.8357–1.2206) | 0/0 |
| M12 | On | 48 / 32 | 1230.83 | 1279.95 | 1.0915 (0.9328–1.2255) | 0/0 |
| M12 | On | 96 / 16 | 734.30 | 686.26 | 0.9303 (0.9286–1.1890) | 0/0 |
| M12 | On | 96 / 32 | 701.76 | 689.52 | 0.9850 (0.9598–1.0028) | 0/0 |
| M13 | Off | 48 / 16 | 2637.32 | 1409.73 | 0.5402 (0.2657–1.0576) | 3/1 |
| M13 | Off | 48 / 32 | 1641.57 | 1601.59 | 0.9674 (0.9560–0.9863) | 0/0 |
| M13 | Off | 96 / 16 | 979.86 | 982.03 | 0.9996 (0.7977–1.1000) | 0/1 |
| M13 | Off | 96 / 32 | 982.36 | 971.32 | 0.9905 (0.9733–1.0469) | 0/0 |
| M13 | On | 48 / 16 | 1146.34 | 1146.75 | 1.0078 (0.9819–1.0152) | 0/0 |
| M13 | On | 48 / 32 | 1174.75 | 1160.50 | 0.9977 (0.8814–1.0695) | 0/0 |
| M13 | On | 96 / 16 | 739.91 | 734.08 | 0.9825 (0.9272–0.9921) | 0/0 |
| M13 | On | 96 / 32 | 708.25 | 698.04 | 0.9467 (0.7160–1.0013) | 1/0 |
| Shared M14 schedule | On | 48 / 16 | 1799.27 | 1796.96 | 1.0138 (0.6605–1.1322) | 0/2 |
| Shared M14 schedule | On | 48 / 32 | 1561.14 | 1568.93 | 1.0093 (0.9984–1.0287) | 0/0 |
| Shared M14 schedule | On | 96 / 16 | 1289.60 | 887.86 | 0.6866 (0.4217–0.7416) | 5/0 |
| Shared M14 schedule | On | 96 / 32 | 1124.85 | 897.41 | 0.7968 (0.7779–0.8543) | 5/0 |

### What is a regression, and what is a pre-existing limit?

- **Note-chase preparation remains an M14 acceptance failure.** The paired
  Round 2/3 reduction is substantial and repeatable, but does not meet 900 µs
  consistently. The ordering, result and row budget have not been relaxed.
- **The retained kick mean has a small, repeatable cost regression.** M14 is
  slower in all five pairs, both with chase off and on: paired medians 1.0104
  and 1.0080, with every ratio above one. This is roughly 6–7 µs in the
  absolute medians and remains comfortably inside 950 µs in this session.
  It should not be dismissed as load, nor inflated into a failing mean gate.
  The shared M14-schedule kick has mixed ratios; its small median increase
  alone is not evidence of a consistent regression.
- **The remaining shared audio shows no consistent slowdown.** Shared mixed
  and stab are faster in every pair, as are retained M11 membrane, M12 mixed
  chase-off/sampler, and M13 sub/drive-ramp cases. Other small differences
  cross one. Earlier broad audio overruns are not evidence of a broad M14
  regression: both engines pass all paired audio means at the lower load.
- **Several preroll deadline limits demonstrably predate M14.** M12 chase-off
  fails on both builds at 48 kHz/16 rows and at both 96 kHz row counts, with
  paired median ratios below one. M13 chase-off 48 kHz/16 rows fails three
  baseline runs versus one M14 run, with a 0.5402 median ratio. M13 chase-on
  96 kHz/32 rows fails once on M13 and never on M14. Most clearly, the shared
  M14-schedule 96 kHz workloads fail all five M13 runs and pass all five M14
  runs: ratios 0.6866 and 0.7968, with every paired ratio below one. These are
  pre-existing limits, not M14 regressions on those shared inputs.
- **Two peak comparisons remain unresolved, rather than excused as load.**
  Retained M13 chase-off 96 kHz/16 rows has one M14-only miss (1071.12 µs),
  despite a 0.9996 paired median and a 0.7977–1.1000 range. Shared preroll
  48 kHz/16 rows has two M14-only misses, up to 2101.82 µs, versus none on
  M13; its median ratio is 1.0138, range 0.6605–1.1322. These runs do not
  establish a systematic slowdown, but do not justify labelling those
  particular misses pre-existing either. Both remain explicit peak concerns.
- **Full 128-lane, enabled-width kick/stab stress and 96 kHz preroll still fail
  their absolute M14 gates.** M13 has no identical full-feature workload.
  The shared v12 results establish the common engine cost; they cannot turn
  these full M14 misses into passes or prove that their additional cost is a
  pre-existing limit. Hidden-preparation service remains the known baseline
  issue discussed in Round 2; this round makes no load-interface redesign.

M14 therefore remains unaccepted. The work in this round reduces its clear
preparation failure and separates shared baseline limits, a small kick cost
regression, and unresolved peak differences. The staged-upload proposal is
still only a proposal. No commit was made.

Reproduction (all paths and writes below are inside `engine/`, apart from the
explicitly requested temporary directory):

```sh
export TMPDIR="$HOME/.cache/dub-techno-sep/tmp"
python3 scripts/m14-validate-r3.py
cargo build --manifest-path target/m13-base/Cargo.toml --release \
  --target wasm32-unknown-unknown --features bench-internals \
  --target-dir target/m13-base/target/bench
python3 scripts/m14-run-gates.py
python3 scripts/m14-run-ab.py
python3 scripts/m14-compare-prefix.py
```

The prefix comparison needs the preserved Round 2 binary at
`target/m14-round2-bench.wasm`; its full hash is logged. All failing gates keep
their original thresholds and return non-zero. The A/B collector completes
when it has every measurement, independently of those gate exit codes.

## Round 4 — exact preparation and preview reductions

This round retains the accepted Round 3 behaviour, all frozen workloads and
references, and the 256-row preparation budget. All changes are inside
`engine/`; temporary storage uses `TMPDIR=$HOME/.cache/dub-techno-sep/tmp`.
No commit was made.

### What changed

- Replay reuses target maps and continuation state when a row keeps the same
  lane targets in the same slots. Changed layouts still take the full path,
  including scope precedence and target-based continuation. Replay skips audio
  grouping work and avoids visiting inheritance twice when note scheduling
  has already done so.
- The queue retains the accepted stable packed radix ordering. Its upper
  counting pass visits only buckets reachable by the timestamp span. Due
  events are borrowed during replay; gates no longer copy an entire Hit just
  to inspect its channel and group. Sorting alternatives were measured and
  rejected. Capacity, overflow behaviour and serial-wrap fallback are intact.
- Wideners cache the exact millisecond-to-tap conversion until its input bits
  change. A bounded subtraction replaces ring-index remainder. Tap fades,
  queued retargets, coefficient refresh timing and history invalidation are
  unchanged.
- Kick and stab triggers can reuse a pristine voice start for the same exact
  instrument parameters, note, scale and volume. Starts are allocated once,
  use about 133 KiB of native heap, never contain rendered state, and receive
  each trigger's current identity,
  frame and pan before articulation. Unchanged kick/stab coefficient refreshes
  also avoid recomputing pure coefficients. Live edits invalidate the caches.
- Settled parameter smoothing skips an arithmetic recurrence whose result is
  already known, preserving legacy positive-zero and newer target-zero rules.
  Prepared lane powers are inlined without changing their arithmetic. Knock
  retains every phase and decay update at level zero; its bounded positive
  phase increment needs only one exact subtraction to wrap.

The final serial one-frame profile puts 20.1% of profiler ticks in the engine
sample graph, 15.0% in voice sampling, 13.8% in lane sampling (including the
now-inlined powers), and 10.3% in triggering. Callback entry is 0.2%. The lane
plan was already cached across calls; previews do not force the global
coefficient grid. Moving lanes and audible DSP still evaluate every sample.
The final preparation profile puts 25.7% in queue ordering, 20.2% in lane row
setup, 19.4% in the preparation loop, 11.2% in scheduling and 8.0% in note
replay. These remain the main preparation costs. Initial overlapping profiles
are retained as diagnostics; final profiles were serial and are not deadline
measurements.

A new differential test compares cached and uncached starts and refreshes
through instrument edits, slides, changing notes/scales/volumes and steals,
checking PCM bits and both RNG streams. Existing queue differential tests,
signed-zero smoothing tests, live knock recurrence tests and independent
chase/preroll sample oracles remain in force.

### Validation

All **360 release tests** pass. Both clippy checks pass with `-D warnings`,
as do the production and benchmark release wasm builds, ABI and DSP checks,
and all retained M13/M14 wasm PCM/status references and neutral migrations.
No reference was changed. The production module remains import-free, with
22 exports and ABI 5/status 6. The allocation checks pass.

Production wasm SHA-256:
`2518889be5f5a55e1ec5f7f17a2ab10f95a646d2935e1a67639da70e50b81f51`.
Benchmark wasm SHA-256:
`cf9d20035920f41f3545a218f6c07227fa2eea6b4c56c0c96ff715d9a845dff2`.

Validation ran from 01:50:44 to 02:17:42 JST on 27 November 2026. Final
measurements began after validation and the engine builds had finished.

Validation's before/after load averages were **1.51 / 1.79 / 2.07** and
**2.08 / 2.27 / 2.32**. The full gates began at 02:18:31 with load averages
**1.62 / 2.12 / 2.26**. CPU 7, Node `--no-liftoff`, the original 100 warm-up
and 1000 measured audio blocks, and every measured peak were retained.

### Complete gates

The full M14 matrix produced **77 records**. All lane-count, occupancy and
functional assertions passed. Its four failure messages represent three
failed workloads, with one duplicate preroll deadline assertion.

All six M14 preparation cases passed in this complete run. Chase-on peaks
were **864.34 µs** for 64 × 512, **748.51 µs** for 8 × 4096 and **879.06 µs**
for 64 × 0. Their tight-loop maxima were 25.37, 21.27 and 23.80 ms; every
scheduled launch bound remained below 88.46 ms. The row budget is still 256.
The separate paired prefix repeats below test how consistently this holds.

With 128 lanes and all sixteen wideners at width 2, one-frame stress means
were **938.84 µs kick**, **879.53 µs mixed**, **988.51 µs stab** and
**694.64 µs membrane**. Kick now passes; stab remains 4.05% over 950 µs.
Ordinary audio, width edits, row boundaries, kick extremes and every service
case passed. Full M14 48 kHz preroll passed at 1453.62 / 1910.21 µs for
16 / 32 rows. The prepared-power gate passed all 33,554,432 comparisons.

Every distinct limit still failing in the complete gate run is listed here:

| Gate | Measured | Limit |
| --- | ---: | ---: |
| M14 stab, one-frame steals, 128 lanes, width 2 — mean | 988.51 µs | 950 µs |
| M14 preroll, 96 kHz, 16 rows — peak | 7835.94 µs | 1000 µs |
| M14 preroll, 96 kHz, 32 rows — peak | 1291.06 µs | 1000 µs |
| Retained M9 cold dense prefix — preparation peak | 10050.66 µs | 900 µs |
| Retained M9 cold dense prefix — scheduled launch bound | 118.54 ms | 100 ms |

The retained M11, M12 and M13 suites passed this complete run. The retained
M9 dense case includes the first cold request; its 23.16 ms launch callback
also contributes to the failed scheduled bound. Its tight-loop total was
41.76 ms. Sparse, slides and unique prefix cases passed. These cold results
remain in the log, separate from the warmed M14 preparation measurements.

### Paired preparation and the retained kick regression

Three adjacent Round 3/4 prefix pairs used the identical frozen input and
callback schedule. Ratios below are **Round 4 / Round 3**, with every peak
retained. All six total/scheduled bounds passed in every repeat.

| Song records × points; chase on | Median peak ratio (range) | Median tight-loop ratio | Round 4 peak range µs | Failed peaks / 3 |
| --- | ---: | ---: | ---: | ---: |
| 64 × 512 | 0.8630 (0.5603–0.9886) | 0.8471 | 840.04–959.10 | 1 |
| 8 × 4096 | 1.0001 (0.8123–1.1273) | 0.8556 | 717.68–925.24 | 1 |
| 64 × 0 | 0.8697 (0.8035–1.3254) | 0.8551 | 775.11–1264.40 | 1 |

Thus preparation is faster in its median total cost, but the 900 µs peak gate
is **not consistently met**. In addition to the complete-run failure table,
all three chase-on prefix layouts still have a failed repeat. The 64 × 0
outlier also raised its tight-loop total to 32.31 ms, versus 23.28–23.35 ms in
the other two runs. Chase-off preparation passed throughout.

The retained kick regression is removed in all five M13/M14 pairs:

| Workload | M13 median mean µs | M14 median mean µs | Median M14/M13 (range) |
| --- | ---: | ---: | ---: |
| Retained kick, chase off | 740.55 | 720.09 | 0.9760 (0.9674–0.9894) |
| Retained kick, chase on | 743.01 | 723.61 | 0.9758 (0.9672–0.9801) |
| Shared M14 schedule, kick | 738.30 | 719.75 | 0.9739 (0.9692–0.9790) |

A separate five-pair experiment restored one old operation at a time in
isolated builds, with all other final code fixed. Restoring the unconditional
widener tap conversion adds a median **7.20 µs off / 9.07 µs on**, with all
five deltas positive in both cases (ranges 2.27–14.37 / 5.82–12.14 µs). This
work ran even at width zero and is sufficient to account for the old roughly
6–7 µs retained-kick deficit. Caching it is exact. Other setup and smoothing
changes contribute to the final overall improvement.

Restoring `fract()` alone gives mixed ratios crossing one, with median deltas
−1.13 / −2.16 µs. The experiment does not establish phase wrapping as the
source of the old regression or show a repeatable benefit from that small
rewrite. The required silent knock phase/decay state still advances at zero;
it has not been bypassed. The isolated variants and every paired measurement
are retained under `target/` and in the raw log.

### Shared-workload comparison and remaining peak concerns

The interleaved collector completed **42 runs and 48 workload summaries**:
five adjacent M13/M14 pairs for M11, M13 and the shared M14 schedule, and six
for M12. A brief diagnostic-helper compilation overlapped pair 2 / M12 / M14
at 02:23:30.607. That passing pair is retained; a sixth adjacent pair was added
and all six contribute to M12's summary. Every original result and peak remains
in the log. No engine build or compatibility render overlapped these timings.

Every M14 shared audio mean passes 950 µs. All 24 shared audio workload
families have a median paired ratio below one (0.9355–0.9760). Some individual
ratios cross one; the complete distributions remain in
`target/m14-r4-ab-summary.json` and the log.

Every shared preroll workload with a failed peak on either build is below.
Counts are failed runs / total runs. These are separate from the full-feature
M14 and prefix-repeat failures above.

| Suite / chase | kHz / rows | Limit µs | M13 failures | M14 failures | Worst M14 peak µs | Median M14/M13 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| M12 / off | 48 / 16 | 2000 | 2/6 | 0/6 | 1427.29 | 0.9242 |
| M12 / off | 96 / 32 | 1000 | 1/6 | 0/6 | 939.25 | 0.9565 |
| M12 / on | 96 / 32 | 1000 | 1/6 | 0/6 | 704.94 | 0.9570 |
| M13 / off | 48 / 16 | 2000 | 2/5 | 2/5 | 5125.16 | 0.9707 |
| M13 / off | 96 / 32 | 1000 | 0/5 | 1/5 | 1687.16 | 0.9743 |
| M13 / on | 48 / 16 | 2000 | 0/5 | 1/5 | 4455.45 | 0.9256 |
| Shared M14 / on | 48 / 16 | 2000 | 0/5 | 1/5 | 2120.97 | 0.9539 |
| Shared M14 / on | 48 / 32 | 2000 | 1/5 | 0/5 | 1576.88 | 0.9909 |
| Shared M14 / on | 96 / 16 | 1000 | 5/5 | 0/5 | 898.27 | 0.5023 |
| Shared M14 / on | 96 / 32 | 1000 | 5/5 | 1/5 | 1919.91 | 0.7883 |

M12's misses and the shared 96 kHz baseline limits demonstrably exist on M13.
The M13-suite chase-off 48 kHz/16-row case fails twice on each build. The
M14-only misses in M13 chase-off 96 kHz/32 rows, M13 chase-on 48 kHz/16 rows,
and shared 48 kHz/16 rows remain unresolved peak concerns: their median ratios
below one do not make those individual failures pre-existing. Shared
96 kHz/32 rows improves its median substantially but still has one M14 miss.

### What reproduced the preroll spike?

Multi-millisecond spikes reproduce, with varying locations. Round 3's
5.975 ms spike was at 96 kHz/32 rows, callback 3118. The canonical Round 4
run recorded **7.836 ms** at 96 kHz/16 rows, callback 1135. Neither original
measurement included concurrent CPU/GC tracing, so their individual causes
cannot be established retrospectively.

The instrumented full M14 schedule reproduced **4.662 ms** at 96 kHz/32 rows,
callback 1909. It overlapped a **4.097 ms V8 minor GC event**; the main thread
used **0.735 ms CPU**, recorded 16 involuntary context switches and no minor
page faults. A separate repeat caught 4.344 ms overlapping 3.448 ms of
incremental GC, with 0.873 ms thread CPU. These traces identify GC-related
host delay in reproduced multi-millisecond spikes. Rust's render allocation
counter remains zero. The diagnostic snapshots use preallocated arrays and
`CLOCK_THREAD_CPUTIME_ID` / `RUSAGE_THREAD`; GC intervals use Node's
`PerformanceObserver` on the same performance clock.

Smaller 96 kHz misses repeatedly occur at callback 1103: about 1.05–1.09 ms
wall time, 0.59–0.61 ms thread CPU and four involuntary context switches,
without overlapping GC. A further `--trace-opt --trace-deopt` run logs a
concurrent Maglev compilation taking 0.423–0.424 ms immediately before the
callback-1103 records. This is consistent with JIT-worker scheduling accounting
for their roughly 0.45 ms off-CPU interval. The diagnostic slow-record branch
also deoptimises when first entered; that logging happens after the elapsed
time is captured and is not attributed to the measured callback.

The trace also retains a separate first-use 48 kHz ordinary-play callback at
2.290 ms, with 2.287 ms CPU and no GC. Consequently the data do not support
attributing every miss to GC or machine load. The full instrumented matrix
retains a 1181.50 µs 64 × 512 chase-on prefix miss and a 983.99 µs stab mean.
Instrumented results are diagnostic evidence, not replacements for the
canonical gate run. `target/m14-r4-trace-correlation.json` records overlapping
GC intervals; `target/m14-r4-preroll-jit.txt` retains the JIT trace.

### Acceptance and reproduction

**M14 remains unaccepted.** The retained kick slowdown is removed, and the
full matrix's kick and preparation gates now pass. Stab still exceeds its
mean limit, preparation peaks do not pass consistently across repeats, and
both canonical 96 kHz preroll peaks fail. Shared comparison misses and the
retained cold-prefix failures are listed above. Identifying host GC/JIT delay
does not authorise dropping those peaks or changing the frozen workload.
The load interface, lane limits, event ordering and row budget are unchanged.

The validation, gate and comparison runners log `uptime` before and after. The last full-schedule diagnostic
finished at 02:35:38 JST with load averages **2.31 / 2.34 / 2.30**; a final
JIT diagnostic and handover `uptime` follow it in the raw log. This is a
background-loaded machine, and no quiet-host pass is inferred. No commit was
made.

Run from `engine/`; the prefix comparison needs the preserved accepted
Round 3 binary at `target/m14-round3-bench.wasm`:

```sh
export TMPDIR="$HOME/.cache/dub-techno-sep/tmp"
python3 scripts/m14-validate-r4.py
python3 scripts/m14-run-gates.py
DT_ROUND=4 python3 scripts/m14-run-ab.py
DT_ROUND=4 DT_AB_RESUME=1 DT_AB_EXTRA_M12=1 python3 scripts/m14-run-ab.py
python3 scripts/m14-compare-prefix-r4.py
python3 scripts/m14-r4-kick-ab.py
cc -O2 -Wall -Wextra -Werror -shared -fPIC scripts/m14-r4-clock.c \
  -o target/m14-r4-clock.node
taskset -c 7 node --no-liftoff scripts/m14-r4-full-trace.mjs
TRIALS=3 taskset -c 7 node --no-liftoff scripts/m14-r4-preroll.mjs
TRIALS=1 taskset -c 7 node --no-liftoff --trace-opt --trace-deopt \
  scripts/m14-r4-preroll.mjs
```

The supplementary sixth M12 pair retains the first five; it does not replace
the tagged overlap. Full distributions, exit codes, failed gates and initial
experiments are appended to `M14_BENCHMARKS.txt`. Final serial profiles are
`target/m14-r4-audio-final.profile` and `target/m14-r4-prefix-final.profile`.
