# M16 — up to 64 channels

**Implementation and correctness validation are complete; CPU acceptance is not
met.** Ordinary expanded workloads have
failed their frozen gates. No additional exception or relaxed limit is assumed.

The implementation follows `M16_SPEC_REVIEW.md` §§1–7 and the contract supplied by
Claude. No additional contract change was needed. Engine work is confined to
`engine/`; large inputs, source archives, native/wasm binaries, PCM and raw logs
are under `$HOME/.cache/dub-techno-sep/tmp/m16`. No commit or state-changing git
command was run. Concurrent changes outside `engine/` belong to the other worker.

## Implementation

- Source version, wire count and addressable count are distinct. V1–6 retain
  eight-column wire rows and sixteen runtime strips; v7–14 retain sixteen;
  v15 accepts N=1–64. Historical instrument offsets and instrument counts stay
  fixed. V15 offsets follow N. Invalid version/count pairs reject transactionally.
- Both maximum cell banks are allocated fallibly at init. Decoded cells retain
  their wire stride; `cell()` bounds checks declared dimensions, making stale
  capacity unreachable without clearing megabytes during small edits.
- All production public channel-ID handling uses the generated bank codec.
  Lane masks, duplicate checks, playback and chase use 2112 dense internal keys.
  Extension-bank/version/count validation applies at lane and live boundaries.
  Rejected live writes also leave the coefficient-refresh schedule untouched;
  a one-sample differential test exercises invalid IDs during a cutoff ramp.
  A pending-target bitset flushes chase writes in ascending key order.
- Voice and fade limits stay 32 each. Event storage is 1024, with capacity 256
  for old files and max(256,16N) for v15. Packed sorting has ten rank bits and
  gate priority bit ten; serial-wrap fallback and deterministic overflow remain.
- Channels 0–7/global FX retain the original RNG; 8–15 retain the upper RNG.
  Channels 16–63 have separately seeded streams shared by their LFO and voices.
  Absent slots below sixteen still advance their default clocks.
- Idle DSP skips only exact zero inputs and histories. Controls and random clock
  draws continue. True smoother fixed points include stalled legacy recurrences
  and signed zero. Cached snapshots, coefficients and silent strip eligibility
  avoid repeated work; the f64 LFO recurrence still adds once per sample.
  Residual frames avoid empty reads/clears while their ring position advances.
- ABI 6/status 7 expose 98 words, 64 meters, both trigger words and persistent
  channel count. Acknowledgment clears only the specified transient fields.
  Count-changing edit loads reject; replacement clears removed strips and their
  triggers/meters while preserving the historical treatment of retained meters.
- Duck selectors migrate from historical none=8/16 to none=64 in base values and
  both lane scopes. V15 validates against N. Old live callers retain the 0–16
  input domain. Saved JSON/macros/MIDI and UI compaction are web responsibilities.

Large parameter, queue and chase structures use fallible heap allocation. This
avoids the stack overflows exposed by the first expanded native test build.
There is no post-init allocation or wasm memory growth in the exercised paths.

## Frozen compatibility evidence

The accepted source was archived from
`e6393ac73f56f3dbb71ab0619704d1e5dbd55f51` before engine changes. Rebuilding its
production wasm reproduced the expected SHA-256 exactly:

`54e80ffe28ba76ac9045bb608333d4a220894e49d374193c93bdcaea95f5fe17`

The preserved benchmark wasm is:

`7fa81944a16bdba1867dd6ac92e4a20620af39331ec39de0c68857347b23fcda`

`tests/fixtures/m16/` records source/contract/artifact hashes, input hashes,
callback-schedule hashes, and separate native/wasm PCM expectations. All five
actual e6393ac demos were encoded from the archived web tree. Additional captures
cover bias 0/.1/.2/.3/.4, edit ramps, steals, width/knock and 128 lanes. Captures
finished before implementation scripts modified engine source. Existing golden
PCM files and expected hashes were not refreshed.

The final production wasm passes all twelve new captures, including the full demos.
All twelve native captures also match, within the passing 384-test release suite.
Retained older wasm suites are recorded in the validation table below. No native/wasm cross-backend equality is
claimed. Historical status readers remap fields semantically; they do not compare
98-word buffers with 48-word recordings.

## Tests and measurement method

Tests cover ID boundaries/reserved ranges, dynamic counts and maximum length,
transactional count edits, old→max→old bank reuse, high-channel commands/lanes/
chase/live/preview, bits 31/32/63 and acknowledgment, high duck sources and none,
all 65,535 nonempty historical duck codes, queue ties/wrap/overflow, allocation
failure and no-allocation operation. Existing suites retain probability,
conditions, microtiming, gates/ratchets, lane precedence/compaction and restart
coverage. The extended idle oracle compares skip-on with always-advance through
64-channel HP/EQ/drive/width transitions, free/synced random LFOs, mute, panic,
wake and sample detachment; RNG stream tests and padded PCM comparisons pass.

Timing uses CPU 7 on the AMD Ryzen 7 9800X3D (8 cores / 16 threads), Node v26.12.0 with `--no-liftoff`, rustc 1.99.1
(58cf8f9c3, LLVM 23.1.1). Uptime is captured before and after each timing run.
Audio retains 100 warmup groups and 1000 measured 128-frame groups, including
actual block calls and 128 one-frame calls for steals. The retained M15/M16
comparison uses five alternating workload-adjacent pairs and unchanged harness
bodies, except the documented status adapter and build selection. Prefix tests
retain 256 rows/callback and ten warmed traversals after ten warmups. Service
runs retain 10 warmups and 100 measured services, including serial sample uploads.
All peaks and failed runs are retained. Host load and scheduling/compilation
spikes are evidence, not automatic waivers.

Exact optimizations reduced preliminary empty-N64 means from roughly 194–213 µs
to 108–111 µs. The remaining N16→N64 padding delta still exceeds the 5% budget.
These probes are retained separately; final gate results are authoritative.

## Final artifacts

Production wasm SHA-256:

`2fb56ef308929cb8a032c10e984566e9b0192f7cfc133b8b3d3cff400342b67b`

Benchmark wasm SHA-256:

`67e6745a099bd9a2d4e66687b663cf6d1ddc5a38b40a20072b583f49f26fb3c5`

The production artifact is `target/wasm32-unknown-unknown/release/dubtracker_engine.wasm`.
Preserved final copies are `$TMPDIR/m16/final/production.wasm` and
`$TMPDIR/m16/final/benchmark.wasm`. The benchmark build uses `bench-internals`;
its strip-count/occupancy diagnostics are absent from the production ABI.

## Acceptance and deviations

No channel/voice limits, event policy, PCM expectations, ordinary CPU limits or
inherited exception scopes were relaxed. The synchronous ABI remains synchronous.
The implementation does **not** meet the frozen performance acceptance, so it
must not be described as an accepted M16. A later performance change or explicit
scope/acceptance decision is required before that claim.

Earlier candidate runs, including a 20-traversal preroll probe and five complete
retained A/B pairs, are preserved under `$TMPDIR/m16/` with their own binary
hashes. The final ignored-live-write fix changed the binary; only the separate
`$TMPDIR/m16/final/` timings below establish final-build results. Final expanded
row fixtures also exercise command-only cells and probability/conditions; tail
fixtures include sampler detachment. Final preroll uses the original callback
harness with request, edit, sample, cancellation, restore and launch operations,
plus negative microtiming and pending gates. The earlier custom preroll probe
is supplementary evidence, not substituted for that matrix.

Historical harness changes are semantic status remapping and observational
result callbacks/occupancy reads outside timed intervals. The original retained
workloads, thresholds, warmups and callback bodies remain. The independent v15
fixture encoder deliberately keeps legacy instrument/FX settings from the
archived M15 contract. Historical fixed-layout fixture writers remain explicit
about their old wire layouts.

Occupancy assertions rejected the first padding fixture: repeated mono sub hits
left sixteen, rather than thirty-two, primary voices. The corrected padding case
uses eight held stab triads plus eight held single notes, exactly 32 primary
voices on 16 strips, with no fades after warmup; both N16/A16 and N64/A16 are
PCM-bit equal, and N64/B16 is measured independently. Expanded 16-busy lane cases
use sixteen held single-note sub voices. All 32-busy cases assert 32 primary
voices, with 32 fades additionally asserted for continuous steals.

The invalid harness runs are preserved in `final/invalid-harness/`. Row fixture
corrections use the legal condition byte 0x12 and only demand all 64 trigger bits
for the no-overflow case: deliberate drop-newest overload is allowed to discard
high-channel events. These corrected families are rerun with the same final
wasm and all frozen timing limits. Their invalid first attempts are not counted
as measured passes or CPU failures.

An early prefix/preroll probe hashed its template before changing the chase flag.
The actual options and raw failures remain recorded. Final fixtures are hashed
**after** the flag change and before measurement. No preliminary result is used
in place of its final-build rerun.

## Validation

| Check | Result |
| --- | --- |
| `cargo test --offline --release --no-fail-fast` | **384 passed**, zero failures, 30 test/doc-test targets |
| `cargo clippy --offline --all-targets --release -- -D warnings` | Pass |
| `cargo build --offline --release --target wasm32-unknown-unknown` | Pass |
| Production wasm ABI/import/export checks | Pass; ABI 6, status 7, 22 unchanged signatures, no imports |
| New M15→M16 native / wasm PCM captures | 12 / 12 exact matches on each backend |
| New wasm counts, IDs, meters, ack, max layout, padding | Pass, including 32-primary N16/A16↔N64/A16 PCM equality |
| 64-busy mixed/stab/sub deterministic stress | Two instances agree sample by sample; finite output, 32 voices, steals reported |
| Retained M13 / M14 / M15 wasm captures | **17 / 8 / 6 exact matches**; M15 reserved-slot, bias validation and neutral-path checks pass |

At `dt_init(sr,4096)`, final production wasm memory sizes are 15,466,496 bytes
at 22,050 Hz, 16,777,216 at 48 kHz, 19,267,584 at 96 kHz, and 24,182,784 at
192 kHz. Post-init processing does not grow memory; the load/hidden-preparation
and allocation tests cover the other exercised realtime paths.

## CPU results

**Final result: performance gates fail.** Only 3 of 47 retained audio workloads
meet the ≤1% median paired regression limit; the worst median ratio is 1.0964.
All five padding-delta comparisons fail. Ordinary expanded audio, lane, tail,
row, preparation, preroll and service cases also have failures. This is not an
unqualified M16 acceptance.

A16=channels 0–15, B16=48–63, A32=0–31, B32=32–63. The tables use before/after
uptime ranges, in 1-/5-/15-minute order. Host load reached 25.30; lower-load
corrected runs and the paired legacy comparison also fail. All measured peaks,
including scheduling/JIT/GC candidates, remain in the evidence. There is no
blanket host-load or GC exception.

Per-case absolute gates are below; the additional five-pair padding budgets follow separately.

| Final-build family | Limit (µs unless noted) | Passed / measured | Largest mean / peak (µs) | Load ranges, 1 / 5 / 15 min |
| --- | --- | ---: | ---: | --- |
| busy | mean <950 | 26 / 80 | 3285.75 / 30526.52 | 19.67–25.30 / 14.45–17.03 / 12.66–13.70 |
| empty | mean <950 | 45 / 45 | 171.45 / 5666.60 | 14.63–17.94 / 15.92–16.61 / 13.67–13.81 |
| lanes | mean <950 | 15 / 36 | 2121.21 / 43421.09 | 7.87–10.63 / 8.45–8.96 / 10.15–10.37 |
| overload | diagnostic | diagnostic | 1904.94 / 2939.67 | 17.94–18.71 / 16.61–16.74 / 13.81–13.84 |
| padding | mean <950 | 25 / 30 | 1187.79 / 1377.65 | 8.40–8.93 / 8.57–8.67 / 10.12–10.19 |
| prefix | peak <900; totals <100 ms | 6 / 12 | 0.00 / 1186.44 | 18.87–20.08 / 16.53–16.72 / 13.69–13.74 |
| rows | mean <950 | 0 / 4 | 1193.78 / 1725.81 | 8.83–8.93 / 8.65–8.67 / 10.19–10.20 |
| service | peak <2666.667 / 1333.333 at 48 / 96 kHz | 70 / 96 | 4210.47 / 20004.40 | 18.71–20.64 / 16.53–16.95 / 13.69–13.88 |
| tails | mean <950 | 0 / 2 | 1209.62 / 2906.27 | 20.00–20.61 / 16.65–16.71 / 13.70–13.70 |
| scheduled-prefix | peak <900; launch <100 ms | 0 / 12 | 0.00 / 4477.98 | 12.41–14.63 / 15.29–15.92 / 13.52–13.67 |
| preroll-launch | peak <2000 / 1000 at 48 / 96 kHz | 0 / 16 | 0.00 / 18142.67 | 10.14–12.41 / 14.11–15.29 / 13.25–13.52 |

Padding cost is the median of five paired N64−N16 means; the budget is min(25 µs, 5% of the N16 median). B16 remains a separate absolute-gate case.

| Padding workload | N16 median µs | N64 median µs | Paired added µs | Budget µs | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| empty/stopped | 89.07 | 114.18 | 27.82 | 4.45 | FAIL |
| empty/steady | 89.04 | 121.12 | 28.20 | 4.45 | FAIL |
| empty/tails | 89.44 | 116.07 | 27.00 | 4.47 | FAIL |
| 16 busy, retained lanes=false | 598.77 | 647.04 | 48.27 | 25.00 | FAIL |
| 16 busy, retained lanes=true | 838.63 | 852.28 | 46.27 | 25.00 | FAIL |

| Preroll/launch case (busy / chase / Hz / rows) | Peak µs | Limit µs | Worst callback | Load ranges, 1 / 5 / 15 min |
| --- | ---: | ---: | --- | --- |
| 16 / 0 / 48000 / 16 | 3587.87 | 2000 | render, callback 363, rows 3->3 | 12.41–12.41 / 15.29–15.29 / 13.52–13.52 |
| 16 / 0 / 48000 / 32 | 18142.67 | 2000 | render, callback 226, rows 24->24 | 11.98–12.41 / 15.15–15.29 / 13.48–13.52 |
| 16 / 0 / 96000 / 16 | 1943.39 | 1000 | render, callback 1031, rows 6->6 | 11.58–11.98 / 15.01–15.15 / 13.45–13.48 |
| 16 / 0 / 96000 / 32 | 5821.40 | 1000 | render, callback 1103, rows 22->22 | 10.87–11.58 / 14.75–15.01 / 13.38–13.45 |
| 16 / 1 / 48000 / 16 | 3311.28 | 2000 | render, callback 234, rows 8->8 | 10.87–10.87 / 14.75–14.75 / 13.38–13.38 |
| 16 / 1 / 48000 / 32 | 3943.37 | 2000 | render, callback 63, rows 31->31 | 10.87–11.12 / 14.74–14.75 / 13.38–13.38 |
| 16 / 1 / 96000 / 16 | 2742.97 | 1000 | render, callback 974, rows 7->7 | 10.79–11.12 / 14.61–14.74 / 13.35–13.38 |
| 16 / 1 / 96000 / 32 | 5822.59 | 1000 | render, callback 13, rows 32->32 | 10.41–10.79 / 14.46–14.61 / 13.31–13.35 |
| 32 / 0 / 48000 / 16 | 7447.20 | 2000 | render, callback 330, rows 4->4 | 10.14–10.14 / 14.34–14.34 / 13.28–13.28 |
| 32 / 0 / 48000 / 32 | 4024.54 | 2000 | render, callback 388, rows 18->18 | 10.14–10.45 / 14.33–14.34 / 13.28–13.28 |
| 32 / 0 / 96000 / 16 | 2147.61 | 1000 | render, callback 1181, rows 5->5 | 10.45–11.77 / 14.33–14.54 / 13.28–13.35 |
| 32 / 0 / 96000 / 32 | 2629.82 | 1000 | render, callback 407, rows 28->28 | 11.47–11.77 / 14.39–14.54 / 13.32–13.35 |
| 32 / 1 / 48000 / 16 | 3486.37 | 2000 | render, callback 190, rows 10->10 | 11.47–11.47 / 14.39–14.39 / 13.32–13.32 |
| 32 / 1 / 48000 / 32 | 4030.68 | 2000 | render, callback 369, rows 19->18 | 11.04–11.47 / 14.25–14.39 / 13.28–13.32 |
| 32 / 1 / 96000 / 16 | 2111.50 | 1000 | edit/restart | 11.04–11.83 / 14.25–14.37 / 13.28–13.32 |
| 32 / 1 / 96000 / 32 | 5885.27 | 1000 | render, callback 1940, rows 14->14 | 11.02–11.83 / 14.11–14.37 / 13.25–13.32 |

Retained audio: **3/47** workloads meet the ≤1.01 median paired ratio. Five alternating pairs per workload were completed. All absolute gate failures remain in the raw run records. No new exception is inferred.

| Retained audio ratio failure | M15 median µs | M16 median µs | Median paired ratio | Load ranges, 1 / 5 / 15 min |
| --- | ---: | ---: | ---: | --- |
| m14-wasm #29: oversampling=0 | 219.90 | 246.74 | 1.0964 | 6.06–11.86 / 8.15–12.61 / 10.20–12.79 |
| m14-wasm #5: pattern=64, song=64, width=0, mode=identical, variant=normal | 733.13 | 798.73 | 1.0895 | 5.21–10.75 / 7.39–13.14 / 10.08–12.97 |
| m14-wasm #8: pattern=64, song=64, width=0, mode=masked, variant=normal | 744.24 | 841.29 | 1.0736 | 5.03–10.75 / 7.32–13.14 / 10.04–12.97 |
| m14-wasm #3: pattern=0, song=64, width=0, variant=normal | 754.35 | 856.09 | 1.0637 | 5.21–10.19 / 7.39–13.12 / 10.08–12.96 |
| m13-wasm #3: on=0, voice=mixed | 799.94 | 852.94 | 1.0629 | 5.48–10.41 / 7.96–13.87 / 10.44–13.18 |
| m14-wasm #24: voice=mixed, pattern=64, song=64, width=2, variant=steals | 1078.30 | 1068.43 | 1.0616 | 5.95–12.28 / 8.24–12.60 / 10.25–12.79 |
| m14-wasm #2: pattern=64, song=0, width=0, variant=normal | 741.68 | 815.17 | 1.0607 | 5.40–10.19 / 7.47–13.12 / 10.12–12.96 |
| m13-wasm #10: on=1, voice=sub | 859.37 | 880.86 | 1.0566 | 4.84–9.56 / 7.65–13.26 / 10.29–12.99 |
| m13-wasm #13: on=1, voice=mixed-ramp | 803.88 | 872.68 | 1.0538 | 5.52–10.76 / 7.71–13.50 / 10.28–13.07 |
| m13-wasm #4: on=0, voice=mixed-ramp | 819.66 | 831.90 | 1.0485 | 5.36–10.41 / 7.89–13.87 / 10.41–13.18 |
| m14-wasm #28: voice=membrane, pattern=64, song=64, width=2, variant=steals | 835.81 | 852.17 | 1.0471 | 5.72–11.86 / 8.15–12.61 / 10.20–12.79 |
| m14-wasm #6: pattern=64, song=64, width=0, mode=constant, variant=normal | 638.32 | 670.66 | 1.0465 | 5.03–10.75 / 7.32–13.14 / 10.04–12.97 |
| m14-wasm #32: pattern=64, song=64, width=2, variant=rows, dense=True, turnover=True | 793.07 | 832.51 | 1.0437 | 6.06–11.31 / 8.44–12.50 / 10.33–12.76 |
| m15-sub-wasm #1: variant=maximum | 844.26 | 871.16 | 1.0417 | 5.22–11.04 / 7.50–13.38 / 10.16–13.04 |
| m14-wasm #1: pattern=8, song=8, width=0, variant=normal | 614.68 | 685.55 | 1.0416 | 5.40–10.19 / 7.47–13.12 / 10.12–12.96 |
| m14-wasm #23: voice=mixed, pattern=64, song=64, width=2, variant=normal | 849.71 | 909.04 | 1.0414 | 5.95–11.52 / 8.25–12.60 / 10.26–12.79 |
| m14-wasm #12: pattern=64, song=64, width=2, variant=edits, oversampling=1 | 851.37 | 880.69 | 1.0407 | 6.23–12.21 / 7.71–12.90 / 10.14–12.89 |
| m14-wasm #26: voice=stab, pattern=64, song=64, width=2, variant=steals | 1143.51 | 1175.61 | 1.0401 | 5.72–12.28 / 8.20–12.43 / 10.23–12.74 |
| m14-wasm #20: voice=kick, pattern=0, song=0, width=0, variant=steals, knock=1, decay=0.1, scale=15.9375 | 854.61 | 915.45 | 1.0397 | 6.40–12.37 / 7.86–12.71 / 10.15–12.83 |
| m14-wasm #30: oversampling=1 | 279.64 | 286.90 | 1.0396 | 6.06–11.86 / 8.15–12.61 / 10.20–12.79 |
| m14-wasm #11: pattern=64, song=64, width=2, variant=edits, oversampling=0 | 805.14 | 824.04 | 1.0386 | 6.07–12.21 / 7.50–13.00 / 10.08–12.93 |
| m13-wasm #0: on=0, voice=kick | 792.38 | 814.25 | 1.0382 | 5.44–10.53 / 8.04–13.95 / 10.48–13.20 |
| m15-sub-wasm #0: variant=zero | 848.10 | 879.44 | 1.0370 | 5.22–11.04 / 7.50–13.38 / 10.16–13.04 |
| m14-wasm #25: voice=stab, pattern=64, song=64, width=2, variant=normal | 859.17 | 889.71 | 1.0355 | 5.95–12.28 / 8.24–12.56 / 10.25–12.78 |
| m14-wasm #22: voice=kick, pattern=64, song=64, width=2, variant=steals | 1076.45 | 1106.55 | 1.0349 | 6.12–12.18 / 8.25–12.60 / 10.26–12.79 |
| m14-wasm #16: voice=kick, pattern=0, song=0, width=0, variant=steals, knock=0.305, decay=0.1, scale=15.9375 | 832.36 | 863.67 | 1.0349 | 5.73–11.79 / 7.93–12.80 / 10.18–12.86 |
| m14-wasm #10: pattern=64, song=64, width=1, variant=edits, oversampling=1 | 866.44 | 885.30 | 1.0349 | 6.07–12.21 / 7.50–13.00 / 10.08–12.93 |
| m14-wasm #13: voice=kick, pattern=0, song=0, width=0, variant=steals, knock=0.305, decay=0.002, scale=0.0625 | 835.11 | 909.34 | 1.0345 | 5.97–12.21 / 7.71–12.90 / 10.14–12.89 |
| m13-wasm #9: on=1, voice=kick | 824.71 | 850.30 | 1.0343 | 4.84–9.56 / 7.65–13.26 / 10.29–12.99 |
| m14-wasm #31: voice=kick, pattern=64, song=64, width=1, variant=edits | 732.47 | 755.02 | 1.0333 | 6.06–11.86 / 8.15–12.61 / 10.20–12.79 |
| m14-wasm #0: pattern=0, song=0, width=0, variant=normal | 620.65 | 668.03 | 1.0328 | 5.40–10.55 / 7.47–13.24 / 10.12–13.00 |
| m14-wasm #18: voice=kick, pattern=0, song=0, width=0, variant=steals, knock=1, decay=0.002, scale=15.9375 | 840.17 | 861.47 | 1.0314 | 5.73–12.37 / 7.93–12.67 / 10.18–12.82 |
| m14-wasm #27: voice=membrane, pattern=64, song=64, width=2, variant=normal | 632.28 | 642.65 | 1.0303 | 5.72–11.86 / 8.20–12.61 / 10.23–12.79 |
| m14-wasm #14: voice=kick, pattern=0, song=0, width=0, variant=steals, knock=0.305, decay=0.002, scale=15.9375 | 872.65 | 876.93 | 1.0293 | 5.97–12.03 / 7.71–12.90 / 10.14–12.89 |
| m14-wasm #19: voice=kick, pattern=0, song=0, width=0, variant=steals, knock=1, decay=0.1, scale=0.0625 | 834.85 | 862.88 | 1.0286 | 6.40–12.37 / 7.86–12.71 / 10.15–12.83 |
| m15-sub-wasm #2: variant=bias-ramp | 863.73 | 889.03 | 1.0284 | 5.22–11.04 / 7.50–13.38 / 10.15–13.04 |
| m13-wasm #11: on=1, voice=ramp | 890.27 | 917.46 | 1.0280 | 5.65–9.87 / 7.77–13.37 / 10.32–13.03 |
| m13-wasm #1: on=0, voice=sub | 860.85 | 893.02 | 1.0254 | 5.44–10.53 / 8.04–13.95 / 10.48–13.20 |
| m13-wasm #12: on=1, voice=mixed | 889.26 | 863.17 | 1.0252 | 5.52–9.87 / 7.71–13.37 / 10.28–13.03 |
| m14-wasm #7: pattern=64, song=64, width=0, mode=step, variant=normal | 713.42 | 727.15 | 1.0246 | 5.03–10.75 / 7.32–13.14 / 10.04–12.97 |
| m15-sub-wasm #3: variant=both-ramp | 886.23 | 875.76 | 1.0242 | 5.53–10.55 / 7.53–13.24 / 10.15–13.00 |
| m14-wasm #21: voice=kick, pattern=64, song=64, width=2, variant=normal | 728.69 | 743.69 | 1.0234 | 6.12–12.18 / 7.86–12.71 / 10.15–12.83 |
| m14-wasm #15: voice=kick, pattern=0, song=0, width=0, variant=steals, knock=0.305, decay=0.1, scale=0.0625 | 846.76 | 857.82 | 1.0219 | 5.73–12.03 / 7.98–12.80 / 10.21–12.86 |
| m14-wasm #9: pattern=64, song=64, width=1, variant=edits, oversampling=0 | 874.96 | 827.05 | 1.0187 | 5.03–10.57 / 7.32–13.00 / 10.04–12.93 |

Retained preparation/preroll/service maxima across all five pairs (raw distributions and totals are preserved):

| Retained family | M15 maximum | M16 maximum | Load ranges, 1 / 5 / 15 min |
| --- | ---: | ---: | --- |
| prefix/peakUs | 1374.64 µs | 1861.62 µs | 6.62–12.12 / 8.49–12.50 / 10.33–12.76 |
| prefix/totalMs | 35.49 ms | 49.27 ms | 6.62–12.12 / 8.49–12.50 / 10.33–12.76 |
| prefix/scheduledMs | 88.80 ms | 88.87 ms | 6.62–12.12 / 8.49–12.50 / 10.33–12.76 |
| preroll/peakMs | 3779.63 µs | 20011.60 µs | 4.84–12.71 / 7.56–13.72 / 10.19–13.13 |
| service/servicePeakUs | 1744.93 µs | 3258.51 µs | 5.44–11.86 / 8.11–11.97 / 10.37–12.56 |
| M9 cold+repeated dense peak | 11724.45 µs | 11701.77 µs | 10.53–11.02 / 13.95–14.11 / 13.20–13.25 |
| M9 cold+repeated sparse peak | 267.85 µs | 733.07 µs | 10.53–11.02 / 13.95–14.11 / 13.20–13.25 |
| M9 cold+repeated slides peak | 397.82 µs | 838.65 µs | 10.53–11.02 / 13.95–14.11 / 13.20–13.25 |
| M9 cold+repeated unique peak | 1448.44 µs | 530.67 µs | 10.53–11.02 / 13.95–14.11 / 13.20–13.25 |

The `rows` pass count covers the four ordinary cases. Four additional deliberate
Xf1+Gff overflow cases retain flags 10 (voice and event overflow) and the
expected deterministic drop-newest trigger pattern. The three ALL-busy audio
cases are diagnostic only; their finite, deterministic output is separately
verified. Other failures have no new exception.

The retained M14 full-feature stab/steal and 96 kHz preroll exceptions, M9 cold
dense-prefix exception, and narrowly scoped note-chase peak exception remain
exactly those in the frozen review. Their failures are retained above and in
the raw records. They are not applied to N64 tests or to service/100 ms totals.
The final retained M16 preroll maximum is 20,011.60 µs against M15's 3,779.63 µs;
this additional stall remains unresolved, rather than being excused by the
historical preroll exceptions. Quiet-machine confirmation remains outstanding.

The repeated audio regression is systematic enough that load alone is not a
satisfactory explanation. A source audit identifies remaining capacity-sized
work in the render path: 64-entry pitch/gain initialization and 64-channel
bus/throw initialization even for legacy N16 songs, alongside larger state
traffic. These are concrete optimization candidates, not measured attribution
of the entire regression. The exact caches and idle skipping preserve PCM but
do not yet satisfy the padding or retained-workload budgets. Expanded moving
lanes and synchronous maximum-blob service also need further performance work.
No approximate tail cutoff, control-time freeze, dropped lane or deferred
successful-load protocol was introduced to make a benchmark pass.

## Evidence and reproduction

- [Expanded per-case table](tests/fixtures/m16/cpu-expanded.csv): every final
  case, full-precision means/peaks, service components, occupancy, flags and
  before/after uptime; failures remain rows in this table.
- [Retained five-pair distributions](tests/fixtures/m16/cpu-retained.json):
  workload identities, all five M15/M16 measurements and paired ratios.
- [Cold/repeated chase trials](tests/fixtures/m16/cpu-cold.csv): all 400 trial
  records, including the first request separately, peaks and launch totals.
- [CPU input hashes](tests/fixtures/m16/cpu-inputs.json) and
  [final source/artifact/log hashes](tests/fixtures/m16/final-sha256.json).
- [Baseline and reproduction notes](tests/fixtures/m16/README.md), including
  the archived M15 source and preserved production/benchmark wasm.

Raw inputs, binaries, PCM and complete timing logs remain on disk under
`$HOME/.cache/dub-techno-sep/tmp/m16`; final-build evidence is in `final/`.
The report and CSV/JSON metadata are small; no raw PCM or large fixtures were
added to tracked source. Nothing was committed.



## Round 2 — exact cost reduction

**Result: PCM and frozen behavior are preserved, and cost is lower, but M16 still fails performance acceptance.** The final corrected build is the `strict-final/` artifact; earlier candidates are excluded from its gate calculations. Several remaining misses occur at one-minute loads near 1, not just during the higher-load portion of the campaign.

| Target | Before | Corrected round 2 | Outcome |
| --- | --- | --- | --- |
| Retained audio, median of five adjacent ratios per workload | R1 3/47 pass; median across workloads 1.0355 | 40/47 pass; median 0.9765; seven misses, worst 1.0370 | Improved; gate still fails |
| N64 versus N16 padding | Empty +27.00–28.20 µs; 16 busy +46.27–48.27 µs | Empty paired medians −0.016 to +0.304 µs; busy −0.092 / +0.481 µs without/with lanes | All five cases pass; every individual measured pair is also within its own budget |
| Expanded lanes / ordinary rows / tails | In the new adjacent comparison, R1 passes all five runs for 20/36, 4/4, 1/2 | Final passes all five for 28/36, 4/4, 2/2 | Eight lane workloads remain above 950 µs |
| Synchronous service, all 96 cases | R1 passes all five runs in 89/96 cases | Final 92/96; N64 maximum at 48 kHz 20/20 runs pass, at 96 kHz 10/20 | Maximum-blob edits at 96 kHz remain over budget |
| Retained preroll maximum | R1 M16 20,011.60 µs versus M15 3,779.63 µs | Final M16 11,117.96 µs versus paired M15 4,591.59 µs | Large outlier remains; no blanket runtime or load waiver |

The seven retained relative failures are M14 cases 9–12 (128-lane live width edits), 24 (mixed steals), 25 (full-lane stab), and 26 (full-lane stab steals). Their full paired distributions remain in the evidence, including the consistently slower full-lane stab case. The overall median does not replace the per-workload 1.01 limit.

Among copy, decode and apply, decode was the largest component. Exact row-validation reuse reduces its paired mean ratios to 0.8441–0.8494, about 15%. The final N64 maximum-blob diagnostic has approximately 49–57 µs copy, 699–706 µs decode, and 3–48 µs apply. Actual processing after an edit remains substantial: at 96 kHz the combined component means are 1,487–1,784 µs, already beyond 1,333.333 µs before considering peaks. The ordinary combined-service gate, not this component diagnostic, determines acceptance.

Round 1 above is retained unchanged. No golden hash, PCM rule, voice limit,
callback budget, service success protocol, or acceptance threshold was changed.
The round-two production artifact and results below supersede round one's
artifacts for this optimization work; round-one timing evidence remains available.

### Changes and exactness

- Voice buses persist between samples. Only previously touched buses are cleared,
  and voices/fades accumulate in their original order. The render graph borrows
  those buses instead of returning/copying two 64-channel arrays. Detached
  residual frames are consumed and cleared only through the song's control
  extent. Test convenience wrappers still return complete arrays.
- Pitch ratios and volume gains are persistent cached values, updated with their
  controls. Per-parameter dirty and moving masks replace repeated scans of all
  25 parameters for a strip with one moving target. External writes, lane
  evaluation, commands, slides, load, reset and settle invalidate the appropriate
  masks. Coefficient refresh timing and smoother arithmetic are unchanged.
- The strip loop visits the union of unsettled/nonzero-history strips and buses
  touched by voices or detached tails, in ascending channel order. Silent
  oversampling histories retain their logical modulo-24 clock; its phase is
  materialized before the next write to an all-zero ring. No nonzero history is
  discarded.
- Extension LFOs with identical default-rate clocks share the same exact repeated
  f64 addition. Their separate `from`/`to` values and RNG streams advance at each
  wrap. A rate change materializes the prior phase before leaving that group;
  the first sixteen clocks keep their original independent progression and RNG
  order. This does not replace repeated additions with a multiplication or skip
  random draws. The reference path disables this grouping.
- Moving coefficient/gain targets no longer invalidate an already silent strip.
  Width preparation and HP wet ramps still invalidate it whenever their state
  needs to advance. Width and width-Hz smoothers must reach their exact fixed
  points before the DSP skip becomes eligible; equality with the target is not
  required when f32 smoothing has stalled. The final rule audit restored this
  conservative eligibility check before repeating the complete campaign. This removes full history checks on every moving cutoff
  sample of an otherwise idle expanded strip.
- Same-count parameter edits visit only the song control extent. Replacement
  additionally resets removed channels through the larger of the old/new counts;
  later expansion overwrites newly addressable slots. This removes the 64-strip
  parameter pass immediately before N16 edit/ramp audio.
- Slide and chase command scans use declared/control extent. As required by
  §5, v15 songs below N=16 retain absent default clock slots through slot 15
  for the shared RNG schedule; those slots remain unaddressable. Maximum-capacity
  initialization and replacement/reset clearing remain outside the ordinary
  per-sample work: removed-channel state must still be cleared. The 64-channel
  oversampling histories are allocated once, fallibly, behind a pointer. The
  native layout diagnostic measures `Engine` shrinking from 154,208 bytes in the
  first snapshot to 78,728 bytes after this layout change; `Params` grows slightly
  for compact dirty masks. This is a layout measurement, not a hardware cache-miss
  measurement. No post-init allocation is introduced.
- Decoder row reuse compares every wire byte with the preceding validated row
  within the same decode. Equal rows need copying only; changed rows retain the
  existing validation/error order. The cache cannot survive a version change or
  bypass validation of a changed final cell. Successful apply remains synchronous
  and atomic. Benchmark-only decode/apply exports expose component timing without
  adding production exports.
  An intermediate slice-equality version regressed service: wasm lowered it to
  bytewise `memcmp`. Disassembly confirmed the extra call. The final comparison
  folds exact 64-/32-bit differences over every 12-byte cell, and removes that
  call; the unsuccessful intermediate timings remain preserved.

A new oracle checks over six seconds of extension phase/RNG evolution, rate
changes and late wake against independent per-channel clocks. Another test corrupts
individual fields in a repeated final row and verifies rejection and unchanged
applied revision. Existing skip-on/off PCM/status/RNG comparisons, every native
and wasm golden, padding equality and deterministic overload are rerun for each
optimization snapshot. Full validation and artifact hashes are recorded below.

### Measurement method and attribution

All timing jobs run serially, pinned to CPU 7 with Node `--no-liftoff`. The
retained runner uses the unchanged workload bodies, warmups and timing boundaries,
with five adjacent M15/M16 pairs and alternating first build. Expanded lanes,
rows, tails and service use five adjacent round-one/round-two pairs with the same
alternation. Empty and busy padding retain five alternating N16/N64 pairs. Uptime
is logged before/after every workload. Correctness jobs also ran on this shared
host during part of the timing campaign; the load is reported rather than
attributed solely to other users. All failed runs and peaks remain in the raw
records. No loaded-host result is a quiet-machine acceptance claim.

The initial serial V8 CPU profiles repeat the same retained M14 0/128-lane audio
workloads eight times per build. Sampled self time in `Engine::sample` is 3.899 s
for M15 versus 4.272 s for round-one M16; voice-bus rendering is 0.719 versus
0.789 s, while lane evaluation is 1.391 versus 1.400 s. These sampled totals
locate the added work predominantly in the render graph and bus path; they do
not apportion every percent of regression or measure hardware cache misses.
Profiles and their complete samples are preserved under `round2/`.

Service component isolation compares the original decoder with the optimized
one while holding the final render/apply implementation fixed. That diagnostic
build is explicitly separate from the unchanged round-one benchmark used in the
whole-service paired table. Copy, decode, apply and process are timed separately;
the normal synchronous service gate still uses upload + `dt_load_song` +
`dt_process(128)`, without diagnostic calls or subtracting component overhead.

### Retained audio

40/47 pass; median paired ratio across workloads 0.9765.

| Workload | R1 ratio | M15 median µs | R2 median µs | R2 ratio | Gate | Load 1 / 5 / 15 |
| --- | --- | --- | --- | --- | --- | --- |
| m13-wasm/0/audio/meanUs | 1.0382 | 722.50 | 703.33 | 0.9710 | PASS | 1.41–5.49 / 2.85–6.99 / 5.56–8.28 |
| m13-wasm/1/audio/meanUs | 1.0254 | 766.84 | 745.16 | 0.9749 | PASS | 1.41–5.49 / 2.85–6.99 / 5.56–8.28 |
| m13-wasm/2/audio/meanUs | 0.9335 | 783.62 | 766.63 | 0.9752 | PASS | 1.41–5.29 / 2.83–6.92 / 5.54–8.25 |
| m13-wasm/3/audio/meanUs | 1.0629 | 723.26 | 712.07 | 0.9853 | PASS | 1.46–5.29 / 2.83–6.92 / 5.54–8.25 |
| m13-wasm/4/audio/meanUs | 1.0485 | 724.85 | 714.94 | 0.9878 | PASS | 1.46–5.19 / 2.83–6.87 / 5.54–8.23 |
| m13-wasm/9/audio/meanUs | 1.0343 | 723.61 | 704.68 | 0.9738 | PASS | 1.33–5.34 / 2.71–6.83 / 5.44–8.20 |
| m13-wasm/10/audio/meanUs | 1.0566 | 767.46 | 745.83 | 0.9701 | PASS | 1.33–5.15 / 2.71–6.77 / 5.44–8.17 |
| m13-wasm/11/audio/meanUs | 1.0280 | 782.60 | 765.94 | 0.9765 | PASS | 1.33–5.15 / 2.71–6.77 / 5.44–8.17 |
| m13-wasm/12/audio/meanUs | 1.0252 | 721.39 | 712.28 | 0.9863 | PASS | 1.33–5.15 / 2.70–6.77 / 5.42–8.17 |
| m13-wasm/13/audio/meanUs | 1.0538 | 723.02 | 714.60 | 0.9883 | PASS | 1.38–4.98 / 2.70–6.70 / 5.42–8.14 |
| m15-sub-wasm/0/audio/meanUs | 1.0370 | 767.18 | 731.84 | 0.9570 | PASS | 1.34–4.58 / 2.61–6.52 / 5.33–8.06 |
| m15-sub-wasm/1/audio/meanUs | 1.0417 | 761.63 | 726.88 | 0.9516 | PASS | 1.34–4.58 / 2.61–6.50 / 5.33–8.04 |
| m15-sub-wasm/2/audio/meanUs | 1.0284 | 774.77 | 743.32 | 0.9594 | PASS | 1.34–4.58 / 2.61–6.50 / 5.33–8.04 |
| m15-sub-wasm/3/audio/meanUs | 1.0242 | 760.23 | 728.52 | 0.9592 | PASS | 1.31–5.89 / 2.58–6.74 / 5.31–8.11 |
| m14-wasm/0/audio/meanUs | 1.0328 | 546.75 | 513.71 | 0.9453 | PASS | 1.31–5.89 / 2.58–6.74 / 5.31–8.11 |
| m14-wasm/1/audio/meanUs | 1.0416 | 575.71 | 542.69 | 0.9444 | PASS | 1.31–6.22 / 2.58–6.79 / 5.31–8.12 |
| m14-wasm/2/audio/meanUs | 1.0607 | 653.66 | 644.86 | 0.9856 | PASS | 1.29–6.22 / 2.55–6.79 / 5.28–8.12 |
| m14-wasm/3/audio/meanUs | 1.0637 | 647.51 | 638.99 | 0.9850 | PASS | 1.29–6.22 / 2.55–6.79 / 5.28–8.12 |
| m14-wasm/4/audio/meanUs | 1.0000 | 717.52 | 721.57 | 1.0038 | PASS | 1.29–6.45 / 2.55–6.83 / 5.28–8.12 |
| m14-wasm/5/audio/meanUs | 1.0895 | 635.30 | 641.40 | 1.0096 | PASS | 1.26–6.45 / 2.53–6.83 / 5.26–8.12 |
| m14-wasm/6/audio/meanUs | 1.0465 | 562.19 | 528.13 | 0.9389 | PASS | 1.26–6.45 / 2.53–6.83 / 5.26–8.12 |
| m14-wasm/7/audio/meanUs | 1.0246 | 576.92 | 550.85 | 0.9533 | PASS | 1.26–6.45 / 2.53–6.83 / 5.26–8.12 |
| m14-wasm/8/audio/meanUs | 1.0736 | 649.81 | 642.03 | 0.9873 | PASS | 1.26–6.45 / 2.53–6.83 / 5.26–8.12 |
| m14-wasm/9/audio/meanUs | 1.0187 | 670.53 | 682.76 | 1.0174 | FAIL | 1.24–6.09 / 2.50–6.75 / 5.24–8.09 |
| m14-wasm/10/audio/meanUs | 1.0349 | 732.71 | 743.64 | 1.0149 | FAIL | 1.24–6.09 / 2.50–6.75 / 5.24–8.09 |
| m14-wasm/11/audio/meanUs | 1.0386 | 672.04 | 682.56 | 1.0170 | FAIL | 1.24–6.09 / 2.50–6.75 / 5.24–8.09 |
| m14-wasm/12/audio/meanUs | 1.0407 | 734.99 | 742.59 | 1.0137 | FAIL | 1.24–5.84 / 2.49–6.69 / 5.22–8.06 |
| m14-wasm/13/audio/meanUs | 1.0345 | 748.90 | 715.38 | 0.9553 | PASS | 1.30–5.84 / 2.49–6.69 / 5.22–8.06 |
| m14-wasm/14/audio/meanUs | 1.0293 | 758.33 | 727.47 | 0.9572 | PASS | 1.30–5.84 / 2.49–6.69 / 5.22–8.06 |
| m14-wasm/15/audio/meanUs | 1.0219 | 755.95 | 722.85 | 0.9555 | PASS | 1.28–5.53 / 2.47–6.61 / 5.20–8.03 |
| m14-wasm/16/audio/meanUs | 1.0349 | 755.77 | 724.06 | 0.9580 | PASS | 1.28–5.53 / 2.47–6.61 / 5.20–8.03 |
| m14-wasm/17/audio/meanUs | 1.0084 | 748.09 | 718.07 | 0.9596 | PASS | 1.28–5.53 / 2.47–6.61 / 5.20–8.03 |
| m14-wasm/18/audio/meanUs | 1.0314 | 754.53 | 723.38 | 0.9590 | PASS | 1.26–5.33 / 2.45–6.55 / 5.17–8.00 |
| m14-wasm/19/audio/meanUs | 1.0286 | 749.70 | 720.91 | 0.9616 | PASS | 1.26–5.33 / 2.45–6.55 / 5.17–8.00 |
| m14-wasm/20/audio/meanUs | 1.0397 | 754.84 | 725.45 | 0.9611 | PASS | 1.26–5.33 / 2.45–6.55 / 5.17–8.00 |
| m14-wasm/21/audio/meanUs | 1.0234 | 641.65 | 633.34 | 0.9871 | PASS | 1.24–5.06 / 2.42–6.47 / 5.15–7.97 |
| m14-wasm/22/audio/meanUs | 1.0349 | 939.90 | 944.41 | 1.0067 | PASS | 1.24–5.06 / 2.42–6.47 / 5.15–7.97 |
| m14-wasm/23/audio/meanUs | 1.0414 | 730.40 | 732.37 | 1.0027 | PASS | 1.24–5.06 / 2.42–6.47 / 5.15–7.97 |
| m14-wasm/24/audio/meanUs | 1.0616 | 886.90 | 895.83 | 1.0116 | FAIL | 1.24–4.82 / 2.41–6.40 / 5.13–7.94 |
| m14-wasm/25/audio/meanUs | 1.0355 | 725.50 | 752.25 | 1.0370 | FAIL | 1.30–4.82 / 2.41–6.40 / 5.13–7.94 |
| m14-wasm/26/audio/meanUs | 1.0401 | 984.62 | 1001.23 | 1.0169 | FAIL | 1.27–4.59 / 2.39–6.33 / 5.11–7.91 |
| m14-wasm/27/audio/meanUs | 1.0303 | 538.73 | 530.40 | 0.9832 | PASS | 1.27–4.59 / 2.39–6.33 / 5.11–7.91 |
| m14-wasm/28/audio/meanUs | 1.0471 | 698.89 | 703.92 | 1.0042 | PASS | 1.27–4.79 / 2.39–6.34 / 5.11–7.91 |
| m14-wasm/29/width-release-tails-settled-zero/meanUs | 1.0964 | 186.46 | 140.07 | 0.7512 | PASS | 1.27–4.79 / 2.39–6.34 / 5.11–7.90 |
| m14-wasm/30/width-release-tails-settled-zero/meanUs | 1.0396 | 224.13 | 176.99 | 0.7897 | PASS | 1.27–4.79 / 2.39–6.34 / 5.11–7.90 |
| m14-wasm/31/audio/meanUs | 1.0333 | 644.98 | 648.87 | 1.0097 | PASS | 1.27–4.79 / 2.38–6.34 / 5.09–7.90 |
| m14-wasm/32/audio/meanUs | 1.0437 | 701.47 | 696.21 | 0.9925 | PASS | 1.33–4.79 / 2.38–6.34 / 5.09–7.90 |

### Padding

| Workload | R1 Δ µs | R2 N16 µs | R2 N64 µs | R2 paired Δ µs | Budget µs | Gate | Five paired Δ µs | Load |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| empty/stopped | 27.82 | 59.48 | 59.61 | 0.30 | 2.97 | PASS | 0.30, -0.03, 0.47, 0.34, 0.12 | 1.10–1.17 / 1.30–1.31 / 3.13–3.16 |
| empty/steady | 28.20 | 61.87 | 61.90 | -0.01 | 3.09 | PASS | 0.04, 0.22, -0.01, -0.21, -0.10 | 1.10–1.17 / 1.30–1.31 / 3.13–3.16 |
| empty/tails | 27.00 | 62.21 | 63.06 | -0.02 | 3.11 | PASS | 1.07, -0.12, -0.02, 1.12, -0.25 | 1.10–1.17 / 1.30–1.31 / 3.13–3.16 |
| padding/False | 48.27 | 467.15 | 467.34 | -0.09 | 23.36 | PASS | 11.60, -0.43, -0.09, -7.31, -0.08 | 1.14–1.20 / 1.30–1.31 / 3.09–3.13 |
| padding/True | 46.27 | 687.15 | 688.52 | 0.48 | 25.00 | PASS | 10.68, 0.34, 0.48, 0.29, 0.55 | 1.14–1.20 / 1.30–1.31 / 3.09–3.12 |

### Paired lanes

| Workload | Before median µs | After median µs | Paired ratio | Passing runs | Load |
| --- | --- | --- | --- | --- | --- |
| lanes/A16/0/0/0/distinct | 444.53 | 365.95 | 0.8222 | 5/5 | 1.03–1.31 / 1.63–2.24 / 3.99–4.93 |
| lanes/A16/0/8/8/distinct | 474.18 | 403.59 | 0.8505 | 5/5 | 1.08–1.31 / 1.63–2.24 / 3.99–4.93 |
| lanes/A16/0/64/0/distinct | 789.78 | 565.45 | 0.7122 | 5/5 | 1.08–1.31 / 1.63–2.24 / 3.99–4.93 |
| lanes/A16/0/0/64/distinct | 1096.75 | 819.59 | 0.7475 | 5/5 | 1.08–1.31 / 1.61–2.22 / 3.97–4.91 |
| lanes/A16/0/64/64/distinct | 1106.26 | 950.81 | 0.8598 | 1/5 | 1.08–1.28 / 1.61–2.22 / 3.97–4.91 |
| lanes/A16/0/64/64/identical | 928.26 | 775.77 | 0.8358 | 5/5 | 1.08–1.50 / 1.61–2.20 / 3.97–4.89 |
| lanes/A16/0/64/64/constant | 444.79 | 366.19 | 0.8227 | 5/5 | 1.08–1.50 / 1.65–2.20 / 3.97–4.89 |
| lanes/A16/0/64/64/step | 906.80 | 733.31 | 0.8077 | 5/5 | 1.07–1.50 / 1.65–2.20 / 3.97–4.89 |
| lanes/A16/0/64/64/masked | 790.52 | 560.96 | 0.7096 | 5/5 | 1.07–1.50 / 1.65–2.18 / 3.97–4.87 |
| lanes/A16/2/0/0/distinct | 459.35 | 376.99 | 0.8209 | 5/5 | 1.07–1.50 / 1.64–2.18 / 3.96–4.87 |
| lanes/A16/2/8/8/distinct | 488.37 | 414.91 | 0.8485 | 5/5 | 1.07–1.46 / 1.64–2.18 / 3.96–4.87 |
| lanes/A16/2/64/0/distinct | 805.00 | 570.96 | 0.7093 | 5/5 | 1.06–1.46 / 1.64–2.18 / 3.96–4.87 |
| lanes/A16/2/0/64/distinct | 1111.46 | 832.30 | 0.7479 | 5/5 | 1.06–1.46 / 1.63–2.16 / 3.94–4.85 |
| lanes/A16/2/64/64/distinct | 1120.40 | 962.01 | 0.8586 | 0/5 | 1.06–1.42 / 1.63–2.16 / 3.94–4.85 |
| lanes/A16/2/64/64/identical | 942.54 | 787.32 | 0.8351 | 5/5 | 1.06–1.42 / 1.63–2.16 / 3.94–4.85 |
| lanes/A16/2/64/64/constant | 457.89 | 374.09 | 0.8177 | 5/5 | 1.06–1.42 / 1.62–2.14 / 3.93–4.82 |
| lanes/A16/2/64/64/step | 920.35 | 745.67 | 0.8099 | 5/5 | 1.05–1.39 / 1.62–2.14 / 3.93–4.82 |
| lanes/A16/2/64/64/masked | 805.04 | 570.89 | 0.7095 | 5/5 | 1.05–1.39 / 1.62–2.14 / 3.93–4.82 |
| lanes/A32/0/0/0/distinct | 756.64 | 639.36 | 0.8443 | 5/5 | 1.05–1.39 / 1.61–2.12 / 3.91–4.80 |
| lanes/A32/0/8/8/distinct | 785.87 | 676.53 | 0.8606 | 5/5 | 1.05–1.36 / 1.61–2.12 / 3.91–4.80 |
| lanes/A32/0/64/0/distinct | 1027.88 | 823.08 | 0.8008 | 5/5 | 1.05–1.36 / 1.61–2.12 / 3.91–4.80 |
| lanes/A32/0/0/64/distinct | 1235.04 | 996.25 | 0.8073 | 0/5 | 1.05–1.36 / 1.60–2.10 / 3.89–4.78 |
| lanes/A32/0/64/64/distinct | 1275.00 | 1126.05 | 0.8841 | 0/5 | 1.04–1.33 / 1.60–2.10 / 3.89–4.78 |
| lanes/A32/0/64/64/identical | 1097.28 | 952.18 | 0.8692 | 0/5 | 1.04–1.47 / 1.59–2.08 / 3.88–4.76 |
| lanes/A32/0/64/64/constant | 757.10 | 639.60 | 0.8451 | 5/5 | 1.04–1.47 / 1.59–2.08 / 3.88–4.76 |
| lanes/A32/0/64/64/step | 1079.03 | 913.01 | 0.8456 | 5/5 | 1.04–1.47 / 1.59–2.06 / 3.87–4.74 |
| lanes/A32/0/64/64/masked | 1029.28 | 822.80 | 0.8008 | 5/5 | 1.04–1.47 / 1.61–2.06 / 3.87–4.74 |
| lanes/A32/2/0/0/distinct | 787.58 | 661.87 | 0.8412 | 5/5 | 1.04–1.44 / 1.61–2.06 / 3.87–4.74 |
| lanes/A32/2/8/8/distinct | 816.94 | 699.88 | 0.8566 | 5/5 | 1.04–1.44 / 1.60–2.04 / 3.86–4.72 |
| lanes/A32/2/64/0/distinct | 1055.89 | 841.47 | 0.7963 | 5/5 | 1.03–1.40 / 1.60–2.04 / 3.86–4.72 |
| lanes/A32/2/0/64/distinct | 1266.53 | 1019.64 | 0.8051 | 0/5 | 1.03–1.40 / 1.59–2.04 / 3.84–4.72 |
| lanes/A32/2/64/64/distinct | 1304.59 | 1151.84 | 0.8819 | 0/5 | 1.03–1.40 / 1.59–2.03 / 3.84–4.70 |
| lanes/A32/2/64/64/identical | 1127.13 | 974.12 | 0.8641 | 0/5 | 1.03–1.37 / 1.58–2.01 / 3.83–4.68 |
| lanes/A32/2/64/64/constant | 781.58 | 655.59 | 0.8388 | 5/5 | 1.03–1.36 / 1.58–2.01 / 3.83–4.68 |
| lanes/A32/2/64/64/step | 1106.72 | 934.77 | 0.8446 | 5/5 | 1.03–1.34 / 1.58–2.01 / 3.83–4.68 |
| lanes/A32/2/64/64/masked | 1055.98 | 840.89 | 0.7967 | 5/5 | 1.03–1.34 / 1.57–1.99 / 3.81–4.66 |

### Paired rows

Rows ending in `/true` are overload timing diagnostics, with no 950 µs acceptance gate.

| Workload | Before median µs | After median µs | Paired ratio | Passing runs | Load |
| --- | --- | --- | --- | --- | --- |
| rows/1/0/false | 888.05 | 640.41 | 0.7212 | 5/5 | 1.16–1.32 / 1.49–1.57 / 3.65–3.81 |
| rows/1/0/true | 908.43 | 659.65 | 0.7255 | 5/5 | 1.16–1.32 / 1.49–1.57 / 3.65–3.81 |
| rows/1/0.45/false | 885.36 | 637.94 | 0.7205 | 5/5 | 1.15–1.32 / 1.48–1.56 / 3.64–3.79 |
| rows/1/0.45/true | 898.36 | 647.57 | 0.7207 | 5/5 | 1.15–1.30 / 1.48–1.56 / 3.64–3.79 |
| rows/16/0/false | 888.66 | 640.07 | 0.7208 | 5/5 | 1.15–1.30 / 1.48–1.56 / 3.64–3.79 |
| rows/16/0/true | 815.57 | 554.34 | 0.6796 | 5/5 | 1.14–1.30 / 1.47–1.55 / 3.62–3.78 |
| rows/16/0.45/false | 884.60 | 638.16 | 0.7210 | 5/5 | 1.14–1.27 / 1.47–1.55 / 3.62–3.78 |
| rows/16/0.45/true | 859.00 | 601.18 | 0.7000 | 5/5 | 1.14–1.32 / 1.47–1.56 / 3.62–3.78 |

### Paired tails

| Workload | Before median µs | After median µs | Paired ratio | Passing runs | Load |
| --- | --- | --- | --- | --- | --- |
| tails/0 | 763.04 | 586.67 | 0.7703 | 5/5 | 1.11–1.14 / 1.45–1.47 / 3.58–3.62 |
| tails/1 | 956.48 | 777.99 | 0.8159 | 5/5 | 1.10–1.13 / 1.44–1.46 / 3.57–3.61 |

### Paired service

Mode 0 is edit and mode 1 replacement; hidden is the final boolean. This is the unmodified synchronous combined-service peak gate.

| Workload | Before median µs | After median µs | Paired ratio | Passing runs | Load |
| --- | --- | --- | --- | --- | --- |
| service/48000/1/maximum/0/false | 147.62 | 101.94 | 0.8337 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/maximum/0/true | 79.37 | 65.54 | 0.8258 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/maximum/1/false | 170.28 | 125.89 | 0.9160 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/maximum/1/true | 154.50 | 120.66 | 0.8415 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/small/0/false | 111.53 | 114.44 | 0.9063 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/small/0/true | 115.46 | 61.84 | 0.6032 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/small/1/false | 144.80 | 153.41 | 0.9457 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/small/1/true | 133.40 | 125.29 | 0.8912 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/invalid-final-record/0/false | 99.72 | 75.11 | 0.8756 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/invalid-final-record/0/true | 119.15 | 129.10 | 0.9680 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/invalid-final-record/1/false | 90.90 | 90.11 | 0.9954 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/invalid-final-record/1/true | 120.23 | 99.94 | 0.8422 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/count-change/0/false | 119.80 | 107.10 | 0.9113 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/count-change/0/true | 150.90 | 141.23 | 0.9255 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/count-change/1/false | 182.81 | 153.21 | 0.8055 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/1/count-change/1/true | 176.97 | 140.99 | 0.7659 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/16/maximum/0/false | 1269.42 | 1152.58 | 0.8848 | 5/5 | 1.08–1.14 / 1.32–1.44 / 3.24–3.57 |
| service/48000/16/maximum/0/true | 1343.88 | 1243.14 | 0.9266 | 5/5 | 1.08–1.17 / 1.32–1.44 / 3.23–3.57 |
| service/48000/16/maximum/1/false | 939.84 | 762.67 | 0.7965 | 5/5 | 1.08–1.17 / 1.33–1.44 / 3.23–3.57 |
| service/48000/16/maximum/1/true | 948.97 | 764.59 | 0.7956 | 5/5 | 1.08–1.17 / 1.33–1.44 / 3.23–3.57 |
| service/48000/16/small/0/false | 686.71 | 661.42 | 0.9568 | 5/5 | 1.08–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/small/0/true | 83.13 | 71.24 | 0.8570 | 5/5 | 1.08–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/small/1/false | 139.28 | 127.17 | 0.8830 | 5/5 | 1.08–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/small/1/true | 137.81 | 126.22 | 0.9102 | 5/5 | 1.08–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/invalid-final-record/0/false | 589.28 | 570.68 | 0.9482 | 5/5 | 1.08–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/invalid-final-record/0/true | 681.69 | 660.18 | 0.9684 | 5/5 | 1.09–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/invalid-final-record/1/false | 585.87 | 571.37 | 0.9597 | 5/5 | 1.09–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/invalid-final-record/1/true | 685.84 | 668.78 | 0.9746 | 5/5 | 1.09–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/count-change/0/false | 578.40 | 552.24 | 0.9480 | 5/5 | 1.09–1.17 / 1.33–1.43 / 3.23–3.55 |
| service/48000/16/count-change/0/true | 672.62 | 643.92 | 0.9595 | 5/5 | 1.09–1.17 / 1.33–1.43 / 3.22–3.55 |
| service/48000/16/count-change/1/false | 177.97 | 138.78 | 0.7830 | 5/5 | 1.09–1.16 / 1.33–1.43 / 3.22–3.55 |
| service/48000/16/count-change/1/true | 184.14 | 139.54 | 0.7578 | 5/5 | 1.09–1.16 / 1.33–1.43 / 3.22–3.55 |
| service/48000/64/maximum/0/false | 2096.83 | 1816.15 | 0.8657 | 5/5 | 1.08–1.16 / 1.33–1.43 / 3.22–3.55 |
| service/48000/64/maximum/0/true | 1616.77 | 1515.79 | 0.9342 | 5/5 | 1.08–1.16 / 1.33–1.43 / 3.22–3.54 |
| service/48000/64/maximum/1/false | 1239.97 | 940.96 | 0.7562 | 5/5 | 1.08–1.16 / 1.33–1.43 / 3.22–3.54 |
| service/48000/64/maximum/1/true | 1244.19 | 952.62 | 0.7695 | 5/5 | 1.08–1.16 / 1.33–1.43 / 3.22–3.54 |
| service/48000/64/small/0/false | 1426.15 | 1277.89 | 0.8960 | 5/5 | 1.08–1.16 / 1.33–1.43 / 3.22–3.54 |
| service/48000/64/small/0/true | 95.82 | 96.38 | 1.0088 | 5/5 | 1.08–1.16 / 1.33–1.43 / 3.22–3.54 |
| service/48000/64/small/1/false | 179.73 | 138.75 | 0.7605 | 5/5 | 1.08–1.16 / 1.33–1.43 / 3.22–3.54 |
| service/48000/64/small/1/true | 179.85 | 142.56 | 0.7925 | 5/5 | 1.08–1.16 / 1.32–1.43 / 3.21–3.54 |
| service/48000/64/invalid-final-record/0/false | 1275.74 | 1119.26 | 0.8709 | 5/5 | 1.08–1.14 / 1.32–1.43 / 3.21–3.54 |
| service/48000/64/invalid-final-record/0/true | 789.76 | 817.56 | 1.0493 | 5/5 | 1.08–1.14 / 1.32–1.43 / 3.21–3.54 |
| service/48000/64/invalid-final-record/1/false | 1259.50 | 1111.38 | 0.8794 | 5/5 | 1.08–1.14 / 1.32–1.42 / 3.21–3.52 |
| service/48000/64/invalid-final-record/1/true | 792.18 | 830.11 | 1.0456 | 5/5 | 1.08–1.14 / 1.32–1.42 / 3.21–3.52 |
| service/48000/64/count-change/0/false | 1205.08 | 1055.15 | 0.8721 | 5/5 | 1.08–1.14 / 1.32–1.42 / 3.21–3.52 |
| service/48000/64/count-change/0/true | 728.44 | 771.79 | 1.0640 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/48000/64/count-change/1/false | 135.71 | 126.62 | 0.9428 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/48000/64/count-change/1/true | 133.90 | 123.83 | 0.9147 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/maximum/0/false | 130.67 | 114.11 | 0.9554 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/maximum/0/true | 83.90 | 62.80 | 0.8056 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/maximum/1/false | 153.63 | 157.38 | 0.9254 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/maximum/1/true | 172.50 | 156.33 | 1.0071 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/small/0/false | 111.64 | 94.88 | 0.8853 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/small/0/true | 85.48 | 62.64 | 0.7271 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/small/1/false | 149.46 | 136.03 | 0.9013 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/small/1/true | 147.62 | 134.07 | 0.9115 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/invalid-final-record/0/false | 101.81 | 70.45 | 0.7899 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/invalid-final-record/0/true | 132.13 | 119.18 | 0.9116 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.21–3.52 |
| service/96000/1/invalid-final-record/1/false | 99.64 | 76.67 | 0.7150 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.20–3.52 |
| service/96000/1/invalid-final-record/1/true | 131.75 | 118.83 | 0.9100 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.20–3.52 |
| service/96000/1/count-change/0/false | 145.42 | 103.30 | 0.7091 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.20–3.52 |
| service/96000/1/count-change/0/true | 164.58 | 149.54 | 0.8968 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.20–3.52 |
| service/96000/1/count-change/1/false | 209.14 | 153.66 | 0.7472 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.20–3.52 |
| service/96000/1/count-change/1/true | 192.47 | 158.49 | 0.8237 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.20–3.52 |
| service/96000/16/maximum/0/false | 1260.43 | 1143.43 | 0.9090 | 5/5 | 1.08–1.18 / 1.32–1.42 / 3.20–3.52 |
| service/96000/16/maximum/0/true | 1350.30 | 1233.40 | 0.9176 | 5/5 | 1.07–1.18 / 1.32–1.42 / 3.20–3.52 |
| service/96000/16/maximum/1/false | 936.84 | 773.24 | 0.8233 | 5/5 | 1.07–1.18 / 1.32–1.41 / 3.20–3.51 |
| service/96000/16/maximum/1/true | 948.04 | 781.16 | 0.8240 | 5/5 | 1.07–1.18 / 1.32–1.41 / 3.20–3.51 |
| service/96000/16/small/0/false | 705.91 | 667.27 | 0.9453 | 5/5 | 1.07–1.18 / 1.32–1.41 / 3.20–3.51 |
| service/96000/16/small/0/true | 82.27 | 70.92 | 0.8572 | 5/5 | 1.07–1.18 / 1.32–1.41 / 3.20–3.51 |
| service/96000/16/small/1/false | 155.83 | 140.66 | 0.9117 | 5/5 | 1.07–1.18 / 1.32–1.41 / 3.20–3.51 |
| service/96000/16/small/1/true | 162.50 | 137.68 | 0.8656 | 5/5 | 1.07–1.16 / 1.32–1.41 / 3.20–3.51 |
| service/96000/16/invalid-final-record/0/false | 596.11 | 580.13 | 0.9698 | 5/5 | 1.07–1.16 / 1.32–1.41 / 3.20–3.51 |
| service/96000/16/invalid-final-record/0/true | 685.24 | 650.37 | 0.9454 | 5/5 | 1.07–1.16 / 1.32–1.41 / 3.20–3.51 |
| service/96000/16/invalid-final-record/1/false | 599.40 | 570.58 | 0.9497 | 5/5 | 1.07–1.16 / 1.31–1.41 / 3.18–3.51 |
| service/96000/16/invalid-final-record/1/true | 689.16 | 660.64 | 0.9637 | 5/5 | 1.07–1.16 / 1.31–1.41 / 3.18–3.51 |
| service/96000/16/count-change/0/false | 585.08 | 559.71 | 0.9620 | 5/5 | 1.07–1.16 / 1.31–1.41 / 3.18–3.51 |
| service/96000/16/count-change/0/true | 670.42 | 634.85 | 0.9437 | 5/5 | 1.06–1.16 / 1.31–1.41 / 3.18–3.51 |
| service/96000/16/count-change/1/false | 194.79 | 155.89 | 0.8041 | 5/5 | 1.06–1.16 / 1.31–1.40 / 3.18–3.50 |
| service/96000/16/count-change/1/true | 197.94 | 159.31 | 0.8056 | 5/5 | 1.06–1.16 / 1.31–1.40 / 3.18–3.50 |
| service/96000/64/maximum/0/false | 2161.44 | 1819.34 | 0.8643 | 0/5 | 1.06–1.16 / 1.31–1.40 / 3.18–3.50 |
| service/96000/64/maximum/0/true | 1749.39 | 1505.61 | 0.8699 | 0/5 | 1.06–1.16 / 1.31–1.40 / 3.18–3.50 |
| service/96000/64/maximum/1/false | 1236.03 | 964.71 | 0.7744 | 5/5 | 1.06–1.15 / 1.31–1.40 / 3.18–3.50 |
| service/96000/64/maximum/1/true | 1237.88 | 959.34 | 0.7669 | 5/5 | 1.06–1.15 / 1.31–1.40 / 3.18–3.50 |
| service/96000/64/small/0/false | 1457.78 | 1317.25 | 0.9037 | 3/5 | 1.06–1.15 / 1.31–1.40 / 3.17–3.50 |
| service/96000/64/small/0/true | 96.13 | 97.13 | 1.0045 | 5/5 | 1.06–1.15 / 1.31–1.40 / 3.17–3.50 |
| service/96000/64/small/1/false | 194.05 | 159.04 | 0.8070 | 5/5 | 1.06–1.15 / 1.31–1.41 / 3.17–3.50 |
| service/96000/64/small/1/true | 194.27 | 158.79 | 0.7917 | 5/5 | 1.08–1.15 / 1.31–1.41 / 3.17–3.49 |
| service/96000/64/invalid-final-record/0/false | 1289.39 | 1122.10 | 0.8770 | 5/5 | 1.08–1.15 / 1.31–1.41 / 3.17–3.49 |
| service/96000/64/invalid-final-record/0/true | 791.38 | 825.45 | 1.0423 | 5/5 | 1.08–1.15 / 1.31–1.41 / 3.17–3.49 |
| service/96000/64/invalid-final-record/1/false | 1277.66 | 1121.70 | 0.8779 | 4/5 | 1.08–1.15 / 1.31–1.41 / 3.17–3.49 |
| service/96000/64/invalid-final-record/1/true | 793.62 | 825.66 | 1.0479 | 5/5 | 1.08–1.15 / 1.31–1.41 / 3.17–3.49 |
| service/96000/64/count-change/0/false | 1224.37 | 1075.47 | 0.8785 | 5/5 | 1.08–1.14 / 1.31–1.41 / 3.17–3.49 |
| service/96000/64/count-change/0/true | 726.48 | 768.72 | 1.0568 | 5/5 | 1.08–1.14 / 1.30–1.41 / 3.16–3.49 |
| service/96000/64/count-change/1/false | 152.55 | 140.54 | 0.8841 | 5/5 | 1.08–1.14 / 1.30–1.41 / 3.16–3.49 |
| service/96000/64/count-change/1/true | 153.03 | 135.14 | 0.9170 | 5/5 | 1.08–1.14 / 1.30–1.41 / 3.16–3.49 |

### Every remaining failing gate

Peaks are not discarded. Retained inherited exceptions remain failures in this inventory; their scope is unchanged. Rows aggregate repeated measurements of the same gate, using the largest failing value and the load envelope of those failures.

| Gate | Limit | Worst failure | Load 1 / 5 / 15 |
| --- | --- | --- | --- |
| m14-wasm/9/audio/meanUs | paired ratio ≤1.01 | 1.0174 | 1.24–6.09 / 2.50–6.75 / 5.24–8.09 |
| m14-wasm/10/audio/meanUs | paired ratio ≤1.01 | 1.0149 | 1.24–6.09 / 2.50–6.75 / 5.24–8.09 |
| m14-wasm/11/audio/meanUs | paired ratio ≤1.01 | 1.0170 | 1.24–6.09 / 2.50–6.75 / 5.24–8.09 |
| m14-wasm/12/audio/meanUs | paired ratio ≤1.01 | 1.0137 | 1.24–5.84 / 2.49–6.69 / 5.22–8.06 |
| m14-wasm/24/audio/meanUs | paired ratio ≤1.01 | 1.0116 | 1.24–4.82 / 2.41–6.40 / 5.13–7.94 |
| m14-wasm/25/audio/meanUs | paired ratio ≤1.01 | 1.0370 | 1.30–4.82 / 2.41–6.40 / 5.13–7.94 |
| m14-wasm/26/audio/meanUs | paired ratio ≤1.01 | 1.0169 | 1.27–4.59 / 2.39–6.33 / 5.11–7.91 |
| lanes/A16/0/64/64/distinct/meanUs | <950.000 µs | 951.441 | 1.08–1.28 / 1.61–1.98 / 3.97–4.64 |
| lanes/A16/2/64/64/distinct/meanUs | <950.000 µs | 963.506 | 1.06–1.42 / 1.63–2.16 / 3.94–4.85 |
| lanes/A32/0/0/64/distinct/meanUs | <950.000 µs | 997.548 | 1.05–1.33 / 1.60–2.10 / 3.89–4.78 |
| lanes/A32/0/64/64/distinct/meanUs | <950.000 µs | 1128.579 | 1.04–1.33 / 1.60–2.10 / 3.89–4.78 |
| lanes/A32/0/64/64/identical/meanUs | <950.000 µs | 954.381 | 1.04–1.30 / 1.59–2.08 / 3.88–4.76 |
| lanes/A32/2/0/64/distinct/meanUs | <950.000 µs | 1026.393 | 1.03–1.40 / 1.59–2.03 / 3.84–4.70 |
| lanes/A32/2/64/64/distinct/meanUs | <950.000 µs | 1154.565 | 1.03–1.40 / 1.59–2.03 / 3.84–4.70 |
| lanes/A32/2/64/64/identical/meanUs | <950.000 µs | 975.349 | 1.03–1.37 / 1.58–2.01 / 3.83–4.68 |
| service/96000/64/maximum/0/false/peakUs | <1333.333 µs | 2082.555 | 1.06–1.16 / 1.31–1.40 / 3.18–3.50 |
| service/96000/64/maximum/0/true/peakUs | <1333.333 µs | 1535.446 | 1.06–1.16 / 1.31–1.40 / 3.18–3.50 |
| service/96000/64/small/0/false/peakUs | <1333.333 µs | 1478.797 | 1.06–1.15 / 1.39–1.40 / 3.41–3.50 |
| service/96000/64/invalid-final-record/1/false/peakUs | <1333.333 µs | 1360.247 | 1.14–1.14 / 1.41–1.41 / 3.49–3.49 |
| {'family': 'scheduled-prefix', 'busyCount': 16, 'song': 64, 'points': 512, 'chase': 0}/peakUs | <900.000 µs | 923.568 | 1.40–1.43 / 1.35–1.35 / 2.96–2.98 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 2661.014 | 1.14–1.14 / 1.29–1.29 / 2.91–2.91 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 2535.485 | 1.13–1.14 / 1.29–1.29 / 2.90–2.91 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1693.716 | 1.13–1.13 / 1.29–1.29 / 2.90–2.90 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 2436.575 | 1.11–1.13 / 1.28–1.29 / 2.88–2.90 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 2339.265 | 1.11–1.11 / 1.28–1.28 / 2.88–2.88 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 2760.444 | 1.10–1.11 / 1.27–1.28 / 2.87–2.88 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1608.247 | 1.09–1.10 / 1.27–1.27 / 2.86–2.87 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 1923.305 | 1.08–1.09 / 1.26–1.27 / 2.85–2.86 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 2438.075 | 1.08–1.08 / 1.26–1.26 / 2.84–2.85 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 2459.985 | 1.08–1.08 / 1.26–1.26 / 2.84–2.84 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1970.886 | 1.07–1.08 / 1.25–1.26 / 2.83–2.84 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 1780.077 | 1.06–1.07 / 1.25–1.25 / 2.82–2.83 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 11706.875 | 1.06–1.06 / 1.24–1.24 / 2.81–2.81 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 2445.384 | 1.05–1.06 / 1.24–1.24 / 2.80–2.81 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1626.447 | 1.05–1.05 / 1.24–1.24 / 2.80–2.80 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 5348.698 | 1.05–1.05 / 1.23–1.24 / 2.78–2.80 |
| retained-cold/dense/cold=True/peakUs | <900.000 µs | 10464.087 | 1.05–1.05 / 1.23–1.23 / 2.78–2.78 |
| retained-cold/dense/cold=True/latencyMs | <100.000 ms | 119.896 | 1.05–1.05 / 1.23–1.23 / 2.78–2.78 |
| retained-cold/dense/cold=False/peakUs | <900.000 µs | 954.408 | 1.04–1.05 / 1.23–1.23 / 2.77–2.78 |
| retained/m13-wasm/7/preroll/peakUs | <1000.000 µs | 1360.558 | 1.36–5.55 / 2.74–6.90 / 5.46–8.22 |
| retained/m14-wasm/22/audio/meanUs | <950.000 µs | 972.845 | 5.06–5.06 / 6.47–6.47 / 7.97–7.97 |
| retained/m14-wasm/24/audio/meanUs | <950.000 µs | 979.295 | 4.82–4.82 / 6.40–6.40 / 7.94–7.94 |
| retained/m14-wasm/26/audio/meanUs | <950.000 µs | 1018.284 | 1.27–4.59 / 2.39–6.33 / 5.11–7.91 |
| retained/m14-wasm/33/prefix/peakUs | <900.000 µs | 911.189 | 4.64–4.64 / 6.28–6.28 / 7.87–7.87 |
| retained/m14-wasm/34/prefix/peakUs | <900.000 µs | 1666.348 | 1.33–4.64 / 2.38–6.28 / 5.08–7.87 |
| retained/m14-wasm/36/prefix/peakUs | <900.000 µs | 1449.198 | 1.39–5.15 / 2.38–6.36 / 5.08–7.89 |
| retained/m14-wasm/38/prefix/peakUs | <900.000 µs | 1620.848 | 1.39–5.15 / 2.38–6.36 / 5.08–7.89 |
| retained/m14-wasm/41/preroll/peakUs | <2000.000 µs | 11117.955 | 4.66–4.66 / 6.19–6.19 / 7.81–7.81 |
| retained/m14-wasm/42/preroll/peakUs | <2000.000 µs | 4377.162 | 1.41–4.66 / 3.01–6.19 / 5.70–7.81 |
| retained/m14-wasm/43/preroll/peakUs | <1000.000 µs | 1856.833 | 1.35–4.66 / 2.30–6.19 / 4.99–7.81 |
| retained/m14-wasm/44/preroll/peakUs | <1000.000 µs | 1747.753 | 1.35–4.66 / 2.30–6.19 / 4.99–7.81 |
| retained/m14-wasm/61/service/servicePeakUs | <1333.333 µs | 1988.487 | 2.53–4.50 / 4.67–6.09 / 6.98–7.75 |
| retained/m14-wasm/65/service/servicePeakUs | <1333.333 µs | 1446.657 | 4.50–4.50 / 6.09–6.09 / 7.75–7.75 |
| retained/m14-wasm/69/service/servicePeakUs | <1333.333 µs | 2495.307 | 1.27–4.50 / 2.24–6.09 / 4.93–7.75 |
| retained/m14-wasm/72/service/servicePeakUs | <1333.333 µs | 2263.727 | 4.50–4.54 / 6.07–6.09 / 7.74–7.75 |
| retained/m13-wasm/5/preroll/peakUs | <2000.000 µs | 5598.032 | 2.92–4.15 / 3.85–5.93 / 6.28–7.67 |
| retained/m13-wasm/8/preroll/peakUs | <1000.000 µs | 1416.123 | 2.77–4.15 / 3.80–5.93 / 6.25–7.67 |
| retained/m13-wasm/17/preroll/peakUs | <1000.000 µs | 1057.996 | 2.16–2.26 / 3.57–3.62 / 6.11–6.13 |

### Retained preroll paired peaks

| Workload | R1 peak ratio | R1 M16 max µs | R2 M15 max µs | R2 M16 max µs | R2 peak ratio | Load |
| --- | --- | --- | --- | --- | --- | --- |
| m13-wasm/5/preroll/peakMs | 1.2201 | 6683.35 | 1583.54 | 5598.03 | 1.1135 | 1.39–5.55 / 2.77–6.90 / 5.49–8.23 |
| m13-wasm/6/preroll/peakMs | 0.9963 | 2360.05 | 1648.92 | 1527.17 | 0.6781 | 1.39–5.55 / 2.77–6.90 / 5.49–8.23 |
| m13-wasm/7/preroll/peakMs | 1.4745 | 1938.52 | 1022.00 | 1360.56 | 1.4112 | 1.36–5.55 / 2.74–6.90 / 5.46–8.23 |
| m13-wasm/8/preroll/peakMs | 0.8957 | 2053.16 | 989.85 | 1416.12 | 0.6486 | 1.36–5.55 / 2.74–6.90 / 5.46–8.23 |
| m13-wasm/14/preroll/peakMs | 1.0148 | 9504.16 | 1120.32 | 1022.37 | 0.9648 | 1.38–4.98 / 2.66–6.70 / 5.38–8.14 |
| m13-wasm/15/preroll/peakMs | 1.2517 | 1952.01 | 1143.18 | 1681.68 | 1.5226 | 1.35–4.98 / 2.66–6.70 / 5.38–8.14 |
| m13-wasm/16/preroll/peakMs | 1.1682 | 9759.37 | 962.76 | 900.38 | 0.9577 | 1.35–4.98 / 2.66–6.70 / 5.38–8.14 |
| m13-wasm/17/preroll/peakMs | 1.4605 | 1363.13 | 980.27 | 1058.00 | 0.9861 | 1.37–4.98 / 2.64–6.70 / 5.35–8.14 |
| m14-wasm/41/preroll/peakMs | 0.8800 | 2252.08 | 2134.62 | 11117.96 | 0.9863 | 1.35–5.14 / 2.32–6.34 / 5.02–7.88 |
| m14-wasm/42/preroll/peakMs | 1.0255 | 10211.19 | 1946.92 | 4377.16 | 1.1853 | 1.35–5.14 / 2.32–6.34 / 5.02–7.88 |
| m14-wasm/43/preroll/peakMs | 1.3641 | 20011.60 | 4591.59 | 1856.83 | 1.3449 | 1.33–5.14 / 2.30–6.34 / 4.99–7.88 |
| m14-wasm/44/preroll/peakMs | 1.5105 | 6825.29 | 1694.49 | 1747.75 | 1.0314 | 1.33–5.14 / 2.30–6.34 / 4.99–7.88 |

### Service component isolation

Values are medians of five per-run component means; the complete component peaks and samples remain in the raw JSON. The original-decoder column shares final apply/render code, so only the decoder comparison isolates a production change.

| Hz / mode / hidden | Component | Original decoder µs | Final µs | Paired ratio | Load |
| --- | --- | --- | --- | --- | --- |
| (48000, 0, False) | copy | 54.12 | 54.37 | 0.9882 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, False) | decode | 827.52 | 702.76 | 0.8490 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, False) | apply | 3.02 | 3.04 | 0.9987 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, False) | process | 1004.09 | 1011.84 | 1.0077 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, False) | total | 1892.81 | 1775.49 | 0.9380 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, True) | copy | 55.71 | 56.65 | 1.0024 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, True) | decode | 826.56 | 699.93 | 0.8485 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, True) | apply | 5.96 | 5.73 | 0.9848 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, True) | process | 732.61 | 732.74 | 1.0002 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 0, True) | total | 1618.48 | 1496.74 | 0.9236 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, False) | copy | 55.62 | 55.77 | 0.9999 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, False) | decode | 833.09 | 706.49 | 0.8494 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, False) | apply | 30.70 | 30.69 | 1.0075 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, False) | process | 130.05 | 130.17 | 0.9996 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, False) | total | 1048.48 | 916.70 | 0.8783 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, True) | copy | 57.92 | 48.91 | 0.9410 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, True) | decode | 829.97 | 702.82 | 0.8441 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, True) | apply | 31.11 | 27.75 | 0.9556 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, True) | process | 129.67 | 129.44 | 0.9985 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (48000, 1, True) | total | 1046.74 | 913.11 | 0.8719 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, False) | copy | 49.83 | 51.77 | 1.0390 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, False) | decode | 828.66 | 700.36 | 0.8457 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, False) | apply | 2.94 | 2.95 | 0.9965 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, False) | process | 1019.88 | 1028.05 | 1.0071 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, False) | total | 1902.08 | 1784.05 | 0.9349 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, True) | copy | 56.56 | 52.66 | 0.9518 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, True) | decode | 828.49 | 700.97 | 0.8455 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, True) | apply | 5.89 | 5.51 | 0.9493 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, True) | process | 730.77 | 729.66 | 0.9995 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 0, True) | total | 1620.37 | 1487.31 | 0.9196 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 1, False) | copy | 55.12 | 55.70 | 1.0106 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 1, False) | decode | 830.97 | 702.16 | 0.8462 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 1, False) | apply | 46.34 | 47.52 | 1.0049 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 1, False) | process | 129.77 | 129.83 | 0.9996 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 1, False) | total | 1062.78 | 935.16 | 0.8814 | 1.04–1.12 / 1.22–1.24 / 2.74–2.77 |
| (96000, 1, True) | copy | 55.97 | 53.73 | 0.9977 | 1.04–1.12 / 1.22–1.24 / 2.74–2.76 |
| (96000, 1, True) | decode | 826.73 | 699.12 | 0.8452 | 1.04–1.12 / 1.22–1.24 / 2.74–2.76 |
| (96000, 1, True) | apply | 47.71 | 44.93 | 1.0060 | 1.04–1.12 / 1.22–1.24 / 2.74–2.76 |
| (96000, 1, True) | process | 129.62 | 129.73 | 1.0006 | 1.04–1.12 / 1.22–1.24 / 2.74–2.76 |
| (96000, 1, True) | total | 1059.58 | 926.90 | 0.8740 | 1.04–1.12 / 1.22–1.24 / 2.74–2.76 |

### Remaining retained cost and stall attribution

The supplementary serial profiles repeat the exact retained full-lane stab
normal/steal workloads eight times each per build. Sampled self time is:

| Function/path | M15 seconds | Final M16 seconds |
| --- | --- | --- |
| `Engine::sample` | 3.4822 | 3.5533 |
| `Params::sample_lanes` | 2.4174 | 2.5914 |
| Voice-bus rendering | 0.6986 | 0.8177 |
| `Residuals::add` | 0.4494 | 0.5030 |

These profiles locate remaining cost in active lane/bus/tail work, rather than
showing an unbounded 64-strip idle pass. They do not resolve every cache effect:
the residual ring still has a 64-channel physical frame stride, even though its
consumption loop uses control extent. Capacity-dependent storage and the added
sparse-control bookkeeping remain relevant to the seven retained misses. No
hardware cache-miss attribution is claimed. The profile is diagnostic; the five
adjacent unprofiled pairs above determine the regression result.

The final edit profile also retains a substantial legacy decode cost: sampled
`Song::decode` self time is 3.8455 s versus M15's 1.3763 s, with a further 1.1176 s
in `migrate_point` in M16 across the eight repeated edit workloads. This is
separate from the improved v15 maximum-blob row-validation path. The decoder
optimization has not eliminated all legacy migration/validation overhead.

The original 20,011.60 µs M14 96 kHz render stall has no contemporaneous GC/JIT or
thread-CPU trace, so its cause cannot be established retrospectively. A complete
superseded candidate campaign reproduced the size of the problem in an M13
48 kHz/32-row callback at 24,308.85 µs. The corrected build's ordinary five-pair
retained maximum is 11,117.96 µs (M14 48 kHz/16 rows), against a paired M15 maximum
of 4,591.59 µs. Those ordinary outliers remain failures and are not replaced by
instrumented measurements.

The corrected build then received five alternating M15/M16 diagnostic pairs for
the four retained M14 preroll cases and another five pairs for the four M13
oversampling-off cases. The M14 round-four thread-clock addon records thread CPU,
context switches and minor faults. GC entries are drained even after a deadline
assertion; V8 compilation intervals are mapped onto the callback monotonic clock
with the recorded mapping uncertainty. The twenty traces contain 4,593 GC and
41,736 selected compilation/optimization intervals, retained in full.

No 11–24 ms callback reproduced in those final traces. The largest final M16
callback was 2,380.925 µs, an M14 48 kHz/16-row **edit/restart**, with 2,389.249 µs
thread CPU (the slight excess is snapshot-bracketing overhead), zero involuntary
switches, no overlapping GC, and 13 µs of main-thread JIT overlap. The same
edit/restart peak repeats at 2,304–2,381 µs in all five M16 traces. This is real
remaining engine/service work, not a GC explanation for the deadline miss.

A supplementary trace from the superseded campaign did catch a **M15** render
callback at 27,458.477 µs: only 842.806 µs thread CPU, 26,615.671 µs off CPU, one
involuntary switch, zero minor faults, and no overlapping GC or JIT interval
(`final-run/trace-3-m15.log`). That particular long stall is predominantly
scheduler descheduling. It demonstrates a host source of large wall-time stalls;
it does **not** identify the cause of the original M16 20 ms stall or the final
untraced 11 ms outlier. No new engine-specific 20 ms CPU path was established or
claimed fixed. Remaining callback, legacy-load and preparation failures still
need work; the quiet-machine follow-up and frozen acceptance requirements stand.

### Retained preroll diagnostics

Each row is the largest measured slow callback in one trace. Overlap durations are clipped unions, not sums of nested V8 events. Background compiler activity is retained in JSON but is not classified as main-thread blocking. Thread CPU spans include the snapshot bracketing overhead; small negative off-CPU differences are measurement noise. These instrumented runs do not replace the ordinary gates.

| Trace | Hz / rows / callback | Wall µs | Thread CPU µs | Off CPU µs | GC overlap µs | Main JIT overlap µs | Involuntary switches | Load before; after (1/5/15) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| trace-0-after.log | 48000/16/edit/restart | 2380.92 | 2389.25 | -8.32 | 0.00 | 13.00 | 0 | 1.20/1.24/2.70; 1.17/1.23/2.68 |
| trace-0-m15.log | 48000/16/ordinary play | 2250.07 | 2246.26 | 3.81 | 0.00 | 5.00 | 0 | 1.14/1.23/2.71; 1.20/1.24/2.70 |
| trace-1-after.log | 48000/16/edit/restart | 2303.80 | 2299.53 | 4.28 | 0.00 | 13.00 | 0 | 1.17/1.23/2.68; 1.14/1.22/2.66 |
| trace-1-m15.log | 48000/16/ordinary play | 2291.08 | 2277.39 | 13.69 | 0.00 | 9.00 | 0 | 1.14/1.22/2.66; 1.12/1.22/2.64 |
| trace-2-after.log | 48000/16/edit/restart | 2361.12 | 2365.61 | -4.49 | 0.00 | 11.00 | 0 | 1.18/1.23/2.63; 1.15/1.22/2.61 |
| trace-2-m15.log | 48000/16/ordinary play | 2303.49 | 2298.09 | 5.40 | 0.00 | 6.00 | 0 | 1.12/1.22/2.64; 1.18/1.23/2.63 |
| trace-3-after.log | 48000/16/edit/restart | 2319.85 | 2325.10 | -5.25 | 0.00 | 14.00 | 0 | 1.15/1.22/2.61; 1.13/1.21/2.59 |
| trace-3-m15.log | 48000/16/ordinary play | 2280.99 | 2275.12 | 5.88 | 0.00 | 6.00 | 0 | 1.13/1.21/2.59; 1.26/1.24/2.59 |
| trace-4-after.log | 48000/16/edit/restart | 2350.63 | 2345.28 | 5.35 | 0.00 | 24.00 | 0 | 1.22/1.23/2.57; 1.26/1.24/2.56 |
| trace-4-m15.log | 48000/16/ordinary play | 2280.10 | 2276.73 | 3.37 | 0.00 | 6.00 | 0 | 1.26/1.24/2.59; 1.22/1.23/2.57 |
| trace-m13-0-after.log | 96000/32/preparation/launch | 1358.47 | 490.45 | 868.02 | 0.00 | 925.00 | 2 | 1.32/1.25/2.55; 1.35/1.26/2.54 |
| trace-m13-0-m15.log | 48000/16/ordinary play | 2191.55 | 2178.13 | 13.42 | 0.00 | 6.00 | 0 | 1.26/1.24/2.56; 1.32/1.25/2.55 |
| trace-m13-1-after.log | 96000/32/preparation/launch | 1398.98 | 490.75 | 908.23 | 0.00 | 972.00 | 2 | 1.35/1.26/2.54; 1.32/1.25/2.53 |
| trace-m13-1-m15.log | 48000/16/ordinary play | 2267.30 | 2255.21 | 12.10 | 0.00 | 19.00 | 0 | 1.32/1.25/2.53; 1.27/1.25/2.52 |
| trace-m13-2-after.log | 96000/32/preparation/launch | 1421.64 | 487.20 | 934.44 | 0.00 | 994.91 | 2 | 1.23/1.24/2.50; 1.21/1.23/2.49 |
| trace-m13-2-m15.log | 48000/16/ordinary play | 2179.95 | 2176.73 | 3.22 | 0.00 | 6.00 | 0 | 1.27/1.25/2.52; 1.25/1.24/2.51 |
| trace-m13-3-after.log | 96000/32/preparation/launch | 1444.84 | 498.63 | 946.21 | 0.00 | 1019.42 | 2 | 1.21/1.23/2.49; 1.33/1.26/2.49 |
| trace-m13-3-m15.log | 48000/16/ordinary play | 2219.60 | 2215.40 | 4.20 | 0.00 | 6.00 | 0 | 1.33/1.26/2.49; 1.30/1.25/2.48 |
| trace-m13-4-after.log | 96000/32/preparation/launch | 1481.16 | 517.89 | 963.27 | 0.00 | 1049.00 | 2 | 1.25/1.24/2.46; 1.23/1.24/2.45 |
| trace-m13-4-m15.log | 48000/16/ordinary play | 2220.57 | 2216.32 | 4.25 | 0.00 | 6.00 | 0 | 1.30/1.25/2.48; 1.25/1.24/2.46 |

### Final correctness, artifacts and reproducibility

| Check on the corrected production source | Result |
| --- | --- |
| `cargo test --release` | 386 passed; zero failed; 30 test/doc-test targets |
| Idle-skip differential, padding PCM equality and shared/extension RNG tests | Passed in the full native suite |
| M10–M16 wasm golden suites, M16 wire/ABI tests and deterministic overload | All nine suites passed against the exact production artifact; no captures regenerated |
| `cargo clippy --all-targets --release -- -D warnings` | Passed |
| `cargo build --release --target wasm32-unknown-unknown` | Passed; rebuilt artifact byte-equal to the validated production wasm |
| Production ABI/import audit | 22 function exports with unchanged arities; no imports; ABI 6/status 7; writable 4 MiB upload |
| M15 version/bias validation | Reserved v13 bytes ignored; v14 bias validated; default v14 PCM equals v13 |

Production: `target/wasm32-unknown-unknown/release/dubtracker_engine.wasm`
(503,010 bytes), SHA-256:

`fe6f105058cac844dcc673857f9b04e4c6cac7475646265dcde718c06a950dd2`

The measured benchmark wasm (508,566 bytes, including diagnostic exports) is
`3e3b84f8b238f905201ec165555da1bc3da0e2ecb58d8fb6f81be657644e69b2`.
The isolated original-decoder diagnostic is
`ec527ef125693cd7a8312771cdac2dd237c7771df2f6c9b9bfa1f178ed617b21`.
The unchanged round-one benchmark is
`67e6745a099bd9a2d4e66687b663cf6d1ddc5a38b40a20072b583f49f26fb3c5`;
M15 is `7fa81944a16bdba1867dd6ac92e4a20620af39331ec39de0c68857347b23fcda`.

Final raw evidence is under
`$HOME/.cache/dub-techno-sep/tmp/m16/round2/strict-final/`, including adjacent
runs, input blobs, all callback peaks, uptime, component samples, GC/JIT trace
correlations, profiles, release logs and the preserved pre-append report.
Earlier experiments, including the complete superseded `final-run/` campaign,
remain in the parent `round2/` directory. They are not pooled into final gate
results. The supplementary scheduler-stall observation from that campaign is
explicitly identified above.

[The round-two evidence directory](tests/fixtures/m16/round2/README.md) documents
reproduction and the small review artifacts. Its `sha256.json` records final
source, artifact, input and evidence hashes. `retained.json` keeps all five-pair
distributions and totals; the raw `expanded.json` includes successful and failed ordinary
cases and diagnostic overload records; `failed-gates.csv` inventories the
remaining failures. No threshold, named historical exception, fixture hash or
synchronous load protocol was changed. A quiet-machine confirmation remains
outstanding; the failures above do not acquire a new exception from host load,
GC/JIT overlap, or this optimization round.


## Round 3 — exact optimisation continued

**Result: PCM checks pass and all 47 retained relative audio gates now pass, including the seven round-two misses. M16 still fails performance acceptance because ordinary deadline gates remain.** Every measured failure and its load is retained below; no new exception is claimed.

Round 1 and Round 2 above are preserved byte for byte. This round changes cost
only; it retains every frozen PCM capture, voice/event limit, acceptance gate,
coefficient grid, chase budget, synchronous load protocol and idle-strip rule.

| Target | Round 2 / paired baseline | Round 3 | Outcome |
| --- | --- | --- | --- |
| Legacy repeated-edit decode profile | `Song::decode` 3.8639 s + migration 1.1432 s; M15 decode 1.3802 s | Decode 1.4261 s + migration 0.0189 s | The large per-point migration cost is removed; combined sampled self time is about 1.05× M15 |
| Legacy v14, 128 lanes, no duck; production load mean | 614.45 µs | 195.83 µs; paired R3/R2 ratio 0.3189; separate R3/M15 ratio 1.0866 | Improved; not complete M15 parity |
| First retained M14 48 kHz/16-row edit/restart; five diagnostic pairs | Median ABI-call thread CPU 2,364.49 µs | 1,568.61 µs; `Params::set_live` compilation 1,022 → 721 µs | Initial callback cost reduced; ordinary peak failures still retained |
| Expanded launch service | 0/16 cases pass all five runs | 0/16; edit/restart medians lower in all sixteen cases, but render/launch still fails | The chase-on 96 kHz/32-row cases with 16 and 32 busy channels have worse paired peak ratios, 1.9445 and 1.4347; no waiver |
| Maximum blob, 96 kHz visible edit; component means | Decode 705.89 µs; first process 1,029.88 µs; total 1,786.19 µs | Decode 327.01 µs; first process 937.10 µs; total 1,315.84 µs | Combined-service peak 1,469.337 µs still exceeds 1,333.333 µs |
| All 96 expanded synchronous-service cases | 92/96 pass all five runs in the round-two report | 94/96 | Two maximum-blob cases remain failing |
| Retained relative audio against M15 | 40/47 pass | 47/47; worst median paired ratio 1.0078 | All seven targeted relative misses close |
| Expanded lanes | 28/36 pass all five runs | 34/36 | Six of eight prior misses close; the two remaining worst run means are 1,041.588 and 1,065.887 µs |
| Retained prefix targets 33 / 34 / 36 / 38 | Worst peaks 911 / 1,666 / 1,449 / 1,621 µs | 737 / 1,430 / 1,302 / 1,290 µs across both five-pair campaigns | Case 33 closes; 34, 36 and 38 still fail |
| N64 versus N16 padding | All five cases pass | All five cases pass | Frozen overhead gate retained |

The production load comparison includes load application as well as decoding.
The v11 and duck-both-scopes fixtures remain 1.2753× and 1.3720× M15,
respectively; the full table includes them. At 96 kHz, hidden maximum-blob
edit processing falls from 733.12 to 662.56 µs and its total component mean
from 1,495.10 to 1,043.26 µs. Component means do not replace peak gates.
The final inventory contains **39 distinct failing gate rows**, including
inherited exceptions, cold-prefix latency, absolute audio/service limits and
all sixteen expanded launch-service cases. Their measured loads remain in the
table; low load does not excuse these failures.

### Changes and exactness

- Dispatch enum migration once per lane. Ordinary pattern and song lanes copy
  and validate points without calling migration per point. Only duck-source
  lanes traverse the duck conversion/validation; only v1–8 LFO-target lanes
  traverse their historical conversion. Historical f32 duck selection and f64
  LFO arithmetic are unchanged. A truncated sparse lane still validates the
  available points, including duck selection, before BAD_LENGTH. The native
  exhaustive duck oracle now compares the production lane migration directly
  to the former point implementation for every 16-bit code.
- Live parameter lookup uses the already-indexed immutable metadata. The
  former linear searches generated a large wasm function with substantial
  first-call compilation cost. Validation, clamping, live release, ID/version
  rejection and dirty scheduling are unchanged.
- Identically configured stereo strip filters share their coefficient
  calculation. Their histories remain independent and the dirty/16-sample
  refresh grid is unchanged.
- Detached residual frames are banked in groups of sixteen channels. Storage
  capacity is still 384×64 residuals, allocated only at init; per-tail frame
  stride is now 256 bytes rather than 1,024. High channel banks have the same
  stride as the first bank. Reads, clears, additions and fade arithmetic retain
  ascending channel order and each tail's original deadline. A new reference
  test compares every bit against the old full-frame layout at four rates,
  overlapping tails across all bank boundaries and wrapping the ring.
- Lane evaluation plans prepare the union of dirty channels, parameter bits and
  LFO-rate bits. Sampling applies this union once per channel, preserving lane
  value computation and write order. Prefix replay reuses dense target keys
  when its lane layout is unchanged; slot/target changes still rebuild them.
- With the engine’s bounded drive controls, a zero input to an already-zero
  oversampler has exactly positive-zero output.
  The FIR shortcut advances the actual modulo-24 ring position and preserves
  all ring contents and zero-write count. It applies inside executing strips,
  including strips whose width-Hz ramps prevent whole-strip skipping. The
  frozen whole-strip eligibility test is unchanged. A differential compares
  output bits and full state with the original recurrence over silence, signed
  zero, wake, decay and moving drive for both channel and master formulas.

### Callback attribution

The first diagnostic reproduced the round-two M14 48 kHz/16-row edit/restart
at 2,427.216 µs: dt_load_song 645.679 µs, dt_set_live 1,205.338 µs and process
519.259 µs. V8's wasm compilation trace records 1,046 µs compiling the 1,699-byte
Params::set_live body during that call. Later set_live calls cost 1–2 µs.
The earlier round-two generic JIT trace did not establish this wasm compilation
interval. This is real callback/thread CPU cost and remains within the ordinary
gate; it is not waived or removed by warming the harness differently.

Across the final five diagnostic pairs, median ABI-call thread CPU falls from
2,364.49 to 1,568.61 µs. The median load call falls from 714.87 to 239.44 µs,
live-call thread CPU from 1,154.48 to 837.98 µs, and process wall time from
507.81 to 481.54 µs. The Params::set_live wasm body shrinks from 1,699 to
934 bytes, with median first-use compilation falling from 1,022 to 721 µs.
These component measurements include the original first use, and do not replace
the ordinary callback peaks or excuse the larger peaks elsewhere in the run.

The expanded callback breakdown separately retains edit/restart and
preparation/launch peaks. After the fixed 32-callback warmup, hidden preroll
still executes up to 256 audio frames per callback at 48 kHz and 128 at
96 kHz. `prepare_preroll` still calls the normal clock and sample path for
each frame. Reducing the initial edit does not remove that active lane/voice
render cost; neither this budget nor the launch work was rescheduled.

Round two's 1,487–1,784 µs maximum-blob figures were combined service component
means. The process component itself was 730–1,028 µs, with about 700 µs decode.
The final component table below keeps copy, decode, apply, process and total
separate; the original combined-service peak still determines acceptance.

### Validation and measurement method

Each implementation snapshot received native goldens, idle-skip differentials,
padding PCM equality, RNG checks and all nine wasm suites. Intermediate
parallel golden runners exposed a temporary adapter filename cleanup collision;
the affected wasm checks were rerun using unique filenames. No expected PCM
hash was regenerated. Intermediate runs and the cleanup errors remain in the
raw directory, separate from the final results.

Final timing jobs are serial, pinned to CPU 7 with Node --no-liftoff. M15 and
round-two retained comparisons each use five workload-adjacent pairs, reversing
which build runs first on alternating pairs. Expanded lanes, rows, tails and
service compare the preserved round-two benchmark with the final benchmark in
five pairs. Production decode and launch-service comparisons use the preserved
fe6f1050… production wasm directly; production decode also compares M15's
54e80ffe… artifact. Empty/busy padding retain their original five alternating
N16/N64 pairs. Original warmups, sample counts, callback bodies and thresholds
are unchanged. All runs log uptime, and all failed peaks remain in the inventory.
CPU profiles and ABI-component/thread-clock diagnostics run serially after the
ordinary measurements. Instrumented results do not replace gate measurements.

The final native release suite is pinned to CPUs 0–5. Any overlap with timing is
reported through the recorded host load, rather than discarded or used as an
exception. Validation-heavy exploratory profiles are separate from final data.


### Seven retained relative targets

The frozen limit is a median paired ratio ≤1.01 against M15.

| M14 case | Round 2 / M15 | Round 3 / M15 | Gate |
| --- | --- | --- | --- |
| 9 | 1.0174 | 1.0067 | PASS |
| 10 | 1.0149 | 1.0065 | PASS |
| 11 | 1.0170 | 1.0078 | PASS |
| 12 | 1.0137 | 1.0054 | PASS |
| 24 | 1.0116 | 1.0051 | PASS |
| 25 | 1.0370 | 1.0066 | PASS |
| 26 | 1.0169 | 1.0004 | PASS |

### Eight expanded lane targets

These are the eight labels in the round-two failure inventory; all five final runs count. Means must remain below 950 µs.

| Workload | Round 2 worst µs | Round 3 worst µs | Passing runs | Load 1 / 5 / 15 |
| --- | --- | --- | --- | --- |
| lanes/A16/0/64/64/distinct | 951.441 | 836.390 | 5/5 | 1.05–1.54 / 1.27–1.45 / 3.11–3.67 |
| lanes/A16/2/64/64/distinct | 963.506 | 851.270 | 5/5 | 1.04–1.50 / 1.26–1.45 / 3.07–3.64 |
| lanes/A32/0/0/64/distinct | 997.548 | 928.146 | 5/5 | 1.09–1.51 / 1.26–1.45 / 3.05–3.61 |
| lanes/A32/0/64/64/distinct | 1128.579 | 1041.588 | 0/5 | 1.08–1.51 / 1.26–1.45 / 3.05–3.61 |
| lanes/A32/0/64/64/identical | 954.381 | 869.424 | 5/5 | 1.08–1.47 / 1.28–1.44 / 3.05–3.59 |
| lanes/A32/2/0/64/distinct | 1026.393 | 940.066 | 5/5 | 1.06–1.39 / 1.27–1.43 / 3.03–3.57 |
| lanes/A32/2/64/64/distinct | 1154.565 | 1065.887 | 0/5 | 1.06–1.36 / 1.26–1.42 / 3.01–3.55 |
| lanes/A32/2/64/64/identical | 975.349 | 889.869 | 5/5 | 1.06–1.36 / 1.26–1.42 / 3.01–3.55 |

### Four retained prefix targets

The original <900 µs limit applies to every peak. Final maxima include all ten candidate runs from the two baseline comparisons.

| M14 case | Round 2 worst µs | Round 3 worst µs | Passing peaks | Load 1 / 5 / 15 |
| --- | --- | --- | --- | --- |
| 33 | 911.189 | 737.219 | 10/10 | 1.15–3.33 / 1.41–6.06 / 3.77–10.81 |
| 34 | 1666.348 | 1429.669 | 0/10 | 1.15–3.38 / 1.41–6.03 / 3.77–10.77 |
| 36 | 1449.198 | 1302.400 | 0/10 | 1.15–3.38 / 1.40–6.03 / 3.75–10.77 |
| 38 | 1620.848 | 1289.899 | 0/10 | 1.14–3.38 / 1.40–6.03 / 3.75–10.77 |

### Expanded launch service outcome

A case passes here only when all five ordinary production runs pass its deadline. Median peak ranges describe the eight cases at each rate; the worst peak remains visible.

| Hz | Build | Cases passing all runs | Case median peaks µs | Worst peak µs | Load |
| --- | --- | --- | --- | --- | --- |
| 48000 | round2 | 0/8 | 2343.97–3160.36 | 7215.66 | 1.04–1.54 / 1.18–1.32 / 1.85–2.41 |
| 48000 | round3 | 0/8 | 2068.57–2783.83 | 7281.65 | 1.10–1.39 / 1.20–1.30 / 1.80–2.33 |
| 96000 | round2 | 0/8 | 1393.58–2069.61 | 5865.58 | 1.04–1.54 / 1.18–1.32 / 1.84–2.41 |
| 96000 | round3 | 0/8 | 1334.94–3007.76 | 6805.89 | 1.08–1.35 / 1.19–1.30 / 1.79–2.33 |

### Expanded launch callback attribution

Medians of the original per-kind callback peaks across five runs, in µs. These are timed by the unmodified gate harness; per-kind costs do not replace its overall peak.

| Busy / chase / Hz / rows | R2 edit/restart | R2 preparation/launch | R3 edit/restart | R3 preparation/launch | R3 overall peak kinds |
| --- | --- | --- | --- | --- | --- |
| (16, 0, 48000, 16) | 1381.95 | 2343.97 | 948.53 | 2079.98 | render |
| (16, 0, 48000, 32) | 1328.91 | 2972.71 | 919.92 | 2723.43 | render |
| (16, 0, 96000, 16) | 1375.57 | 1660.51 | 967.53 | 1762.24 | render |
| (16, 0, 96000, 32) | 1333.58 | 1916.22 | 925.78 | 2048.98 | render |
| (16, 1, 48000, 16) | 1528.46 | 2443.91 | 1106.56 | 2068.57 | render |
| (16, 1, 48000, 32) | 1470.41 | 3160.36 | 1053.62 | 2721.48 | render |
| (16, 1, 96000, 16) | 1538.78 | 1734.19 | 1110.57 | 1755.00 | render |
| (16, 1, 96000, 32) | 1479.76 | 1914.66 | 1069.05 | 3007.76 | render |
| (32, 0, 48000, 16) | 1364.56 | 2436.66 | 952.83 | 2256.12 | render |
| (32, 0, 48000, 32) | 1323.91 | 2938.51 | 934.83 | 2783.83 | render |
| (32, 0, 96000, 16) | 1372.66 | 1393.58 | 979.87 | 1334.94 | launch, render |
| (32, 0, 96000, 32) | 1341.14 | 1724.02 | 942.78 | 1729.06 | render |
| (32, 1, 48000, 16) | 1667.57 | 2456.58 | 1205.10 | 2273.92 | render |
| (32, 1, 48000, 32) | 1572.21 | 2953.68 | 1145.87 | 2758.81 | render |
| (32, 1, 96000, 16) | 1656.29 | 1402.22 | 1228.81 | 1359.78 | launch, render |
| (32, 1, 96000, 32) | 1571.18 | 2069.61 | 1157.12 | 2219.91 | render |


### Retained audio

47/47 pass; median paired ratio across workloads 0.9758.

| Workload | R2 ratio | M15 median µs | R3 median µs | R3 ratio | Gate | Load 1 / 5 / 15 |
| --- | --- | --- | --- | --- | --- | --- |
| m13-wasm/0/audio/meanUs | 0.9710 | 722.93 | 702.86 | 0.9704 | PASS | 2.17–3.41 / 3.01–7.23 / 7.38–11.71 |
| m13-wasm/1/audio/meanUs | 0.9749 | 767.41 | 743.34 | 0.9674 | PASS | 2.17–3.41 / 2.99–7.23 / 7.35–11.71 |
| m13-wasm/2/audio/meanUs | 0.9752 | 786.20 | 765.73 | 0.9746 | PASS | 2.17–3.38 / 2.99–7.16 / 7.35–11.67 |
| m13-wasm/3/audio/meanUs | 0.9853 | 720.38 | 710.51 | 0.9861 | PASS | 2.15–3.38 / 2.99–7.16 / 7.35–11.67 |
| m13-wasm/4/audio/meanUs | 0.9878 | 722.27 | 714.19 | 0.9855 | PASS | 2.15–3.43 / 2.97–7.16 / 7.33–11.67 |
| m13-wasm/9/audio/meanUs | 0.9738 | 722.80 | 702.70 | 0.9758 | PASS | 2.12–3.33 / 2.96–6.91 / 7.25–11.49 |
| m13-wasm/10/audio/meanUs | 0.9701 | 765.62 | 744.32 | 0.9710 | PASS | 2.19–3.33 / 2.96–6.91 / 7.25–11.49 |
| m13-wasm/11/audio/meanUs | 0.9765 | 787.08 | 766.04 | 0.9759 | PASS | 2.19–3.33 / 2.94–6.91 / 7.22–11.49 |
| m13-wasm/12/audio/meanUs | 0.9863 | 720.00 | 713.34 | 0.9857 | PASS | 2.17–3.31 / 2.94–6.84 / 7.22–11.44 |
| m13-wasm/13/audio/meanUs | 0.9883 | 721.13 | 713.23 | 0.9870 | PASS | 2.17–3.31 / 2.94–6.84 / 7.22–11.44 |
| m15-sub-wasm/0/audio/meanUs | 0.9570 | 765.80 | 731.67 | 0.9573 | PASS | 2.13–3.30 / 2.91–6.61 / 7.12–11.27 |
| m15-sub-wasm/1/audio/meanUs | 0.9516 | 760.62 | 730.17 | 0.9589 | PASS | 2.12–3.30 / 2.91–6.61 / 7.12–11.27 |
| m15-sub-wasm/2/audio/meanUs | 0.9594 | 775.18 | 745.91 | 0.9598 | PASS | 2.12–3.44 / 2.90–6.61 / 7.09–11.27 |
| m15-sub-wasm/3/audio/meanUs | 0.9592 | 758.95 | 729.97 | 0.9612 | PASS | 2.11–3.44 / 2.90–6.58 / 7.09–11.23 |
| m14-wasm/0/audio/meanUs | 0.9453 | 546.51 | 515.70 | 0.9446 | PASS | 2.11–3.44 / 2.90–6.58 / 7.09–11.23 |
| m14-wasm/1/audio/meanUs | 0.9444 | 574.28 | 539.90 | 0.9457 | PASS | 2.11–3.44 / 2.88–6.58 / 7.06–11.23 |
| m14-wasm/2/audio/meanUs | 0.9856 | 653.33 | 640.65 | 0.9787 | PASS | 2.11–3.40 / 2.88–6.52 / 7.06–11.19 |
| m14-wasm/3/audio/meanUs | 0.9850 | 647.18 | 633.74 | 0.9798 | PASS | 2.10–3.40 / 2.88–6.52 / 7.06–11.19 |
| m14-wasm/4/audio/meanUs | 1.0038 | 716.90 | 717.39 | 1.0009 | PASS | 2.10–3.40 / 2.87–6.52 / 7.04–11.19 |
| m14-wasm/5/audio/meanUs | 1.0096 | 632.80 | 633.03 | 1.0034 | PASS | 2.10–3.37 / 2.87–6.46 / 7.04–11.14 |
| m14-wasm/6/audio/meanUs | 0.9389 | 563.07 | 529.20 | 0.9398 | PASS | 2.10–3.37 / 2.87–6.46 / 7.04–11.14 |
| m14-wasm/7/audio/meanUs | 0.9533 | 573.64 | 551.20 | 0.9612 | PASS | 2.10–3.37 / 2.87–6.46 / 7.04–11.14 |
| m14-wasm/8/audio/meanUs | 0.9873 | 651.91 | 638.71 | 0.9787 | PASS | 2.10–3.37 / 2.87–6.46 / 7.02–11.14 |
| m14-wasm/9/audio/meanUs | 1.0174 | 672.09 | 676.87 | 1.0067 | PASS | 2.10–3.34 / 2.87–6.41 / 7.02–11.10 |
| m14-wasm/10/audio/meanUs | 1.0149 | 733.21 | 738.20 | 1.0065 | PASS | 2.10–3.34 / 2.87–6.41 / 7.02–11.10 |
| m14-wasm/11/audio/meanUs | 1.0170 | 672.71 | 677.00 | 1.0078 | PASS | 2.18–3.34 / 2.84–6.41 / 6.98–11.10 |
| m14-wasm/12/audio/meanUs | 1.0137 | 733.55 | 738.46 | 1.0054 | PASS | 2.18–3.31 / 2.84–6.35 / 6.98–11.05 |
| m14-wasm/13/audio/meanUs | 0.9553 | 747.38 | 715.68 | 0.9595 | PASS | 2.16–3.31 / 2.84–6.35 / 6.98–11.05 |
| m14-wasm/14/audio/meanUs | 0.9572 | 761.33 | 727.10 | 0.9568 | PASS | 2.11–3.31 / 2.81–6.35 / 6.95–11.05 |
| m14-wasm/15/audio/meanUs | 0.9555 | 753.25 | 716.74 | 0.9512 | PASS | 2.11–3.29 / 2.81–6.29 / 6.95–11.01 |
| m14-wasm/16/audio/meanUs | 0.9580 | 755.91 | 724.66 | 0.9578 | PASS | 2.11–3.29 / 2.81–6.29 / 6.95–11.01 |
| m14-wasm/17/audio/meanUs | 0.9596 | 751.14 | 716.37 | 0.9520 | PASS | 2.02–3.34 / 2.78–6.29 / 6.92–11.01 |
| m14-wasm/18/audio/meanUs | 0.9590 | 756.25 | 723.59 | 0.9548 | PASS | 2.02–3.34 / 2.78–6.26 / 6.92–10.97 |
| m14-wasm/19/audio/meanUs | 0.9616 | 752.04 | 716.49 | 0.9538 | PASS | 2.02–3.34 / 2.78–6.26 / 6.92–10.97 |
| m14-wasm/20/audio/meanUs | 0.9611 | 757.18 | 722.28 | 0.9534 | PASS | 2.02–3.34 / 2.78–6.26 / 6.91–10.97 |
| m14-wasm/21/audio/meanUs | 0.9871 | 642.12 | 627.70 | 0.9784 | PASS | 2.14–3.32 / 2.81–6.20 / 6.91–10.93 |
| m14-wasm/22/audio/meanUs | 1.0067 | 944.01 | 936.82 | 0.9910 | PASS | 2.13–3.32 / 2.81–6.20 / 6.91–10.93 |
| m14-wasm/23/audio/meanUs | 1.0027 | 729.49 | 725.94 | 0.9939 | PASS | 2.13–3.32 / 2.78–6.20 / 6.88–10.93 |
| m14-wasm/24/audio/meanUs | 1.0116 | 887.14 | 890.15 | 1.0051 | PASS | 2.13–3.29 / 2.78–6.15 / 6.88–10.89 |
| m14-wasm/25/audio/meanUs | 1.0370 | 726.37 | 731.20 | 1.0066 | PASS | 2.12–3.29 / 2.78–6.15 / 6.88–10.89 |
| m14-wasm/26/audio/meanUs | 1.0169 | 984.94 | 983.97 | 1.0004 | PASS | 2.07–3.29 / 2.75–6.15 / 6.84–10.89 |
| m14-wasm/27/audio/meanUs | 0.9832 | 538.82 | 523.80 | 0.9721 | PASS | 2.07–3.27 / 2.75–6.10 / 6.84–10.84 |
| m14-wasm/28/audio/meanUs | 1.0042 | 700.02 | 696.30 | 0.9912 | PASS | 2.07–3.27 / 2.75–6.10 / 6.84–10.84 |
| m14-wasm/29/width-release-tails-settled-zero/meanUs | 0.7512 | 186.54 | 141.09 | 0.7537 | PASS | 2.07–3.33 / 2.75–6.10 / 6.84–10.84 |
| m14-wasm/30/width-release-tails-settled-zero/meanUs | 0.7897 | 225.88 | 147.04 | 0.6601 | PASS | 2.06–3.33 / 2.74–6.06 / 6.82–10.81 |
| m14-wasm/31/audio/meanUs | 1.0097 | 643.96 | 640.87 | 0.9964 | PASS | 2.06–3.33 / 2.74–6.06 / 6.82–10.81 |
| m14-wasm/32/audio/meanUs | 0.9925 | 698.95 | 693.60 | 0.9935 | PASS | 2.06–3.33 / 2.74–6.06 / 6.82–10.81 |

### Padding

| Workload | R2 Δ µs | R3 N16 µs | R3 N64 µs | R3 paired Δ µs | Budget µs | Gate | Five paired Δ µs | Load |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| empty/stopped | 0.30 | 55.01 | 55.17 | 0.13 | 2.75 | PASS | 0.48, 0.13, 0.09, -0.25, 0.85 | 1.33–1.43 / 1.28–1.30 / 2.63–2.66 |
| empty/steady | -0.01 | 57.48 | 57.19 | -0.15 | 2.87 | PASS | -4.62, -0.01, 0.22, -0.69, -0.15 | 1.33–1.43 / 1.28–1.30 / 2.63–2.66 |
| empty/tails | -0.02 | 57.45 | 57.31 | 0.02 | 2.87 | PASS | 1.10, 0.09, 0.02, -0.19, -0.14 | 1.33–1.43 / 1.28–1.30 / 2.63–2.66 |
| padding/False | -0.09 | 463.25 | 462.05 | -1.19 | 23.16 | PASS | -1.19, -0.09, -1.57, 0.39, -1.19 | 1.24–1.33 / 1.26–1.28 / 2.59–2.63 |
| padding/True | 0.48 | 672.55 | 671.82 | 0.28 | 25.00 | PASS | 0.28, 0.43, 0.16, -2.04, 0.60 | 1.24–1.30 / 1.26–1.28 / 2.59–2.62 |

### Paired lanes

| Workload | Before median µs | After median µs | Paired ratio | Passing runs | Load |
| --- | --- | --- | --- | --- | --- |
| lanes/A16/0/0/0/distinct | 369.21 | 369.77 | 1.0009 | 5/5 | 1.05–1.59 / 1.28–1.46 / 3.12–3.68 |
| lanes/A16/0/8/8/distinct | 406.10 | 404.04 | 0.9949 | 5/5 | 1.05–1.59 / 1.28–1.46 / 3.12–3.68 |
| lanes/A16/0/64/0/distinct | 564.53 | 560.05 | 0.9921 | 5/5 | 1.05–1.59 / 1.28–1.46 / 3.12–3.68 |
| lanes/A16/0/0/64/distinct | 816.42 | 695.94 | 0.8521 | 5/5 | 1.05–1.59 / 1.27–1.46 / 3.11–3.68 |
| lanes/A16/0/64/64/distinct | 948.27 | 821.24 | 0.8656 | 5/5 | 1.05–1.54 / 1.27–1.45 / 3.11–3.67 |
| lanes/A16/0/64/64/identical | 771.39 | 644.69 | 0.8353 | 5/5 | 1.05–1.54 / 1.27–1.45 / 3.11–3.67 |
| lanes/A16/0/64/64/constant | 369.75 | 369.88 | 1.0001 | 5/5 | 1.05–1.51 / 1.27–1.45 / 3.09–3.66 |
| lanes/A16/0/64/64/step | 730.95 | 613.60 | 0.8393 | 5/5 | 1.05–1.51 / 1.27–1.45 / 3.09–3.66 |
| lanes/A16/0/64/64/masked | 564.46 | 560.08 | 0.9920 | 5/5 | 1.05–1.51 / 1.27–1.45 / 3.09–3.66 |
| lanes/A16/2/0/0/distinct | 380.04 | 379.94 | 1.0014 | 5/5 | 1.05–1.50 / 1.27–1.45 / 3.09–3.66 |
| lanes/A16/2/8/8/distinct | 417.59 | 415.38 | 0.9941 | 5/5 | 1.04–1.50 / 1.26–1.45 / 3.08–3.66 |
| lanes/A16/2/64/0/distinct | 573.87 | 570.65 | 0.9938 | 5/5 | 1.04–1.47 / 1.26–1.44 / 3.08–3.64 |
| lanes/A16/2/0/64/distinct | 829.46 | 708.38 | 0.8540 | 5/5 | 1.04–1.47 / 1.26–1.44 / 3.08–3.64 |
| lanes/A16/2/64/64/distinct | 959.69 | 832.82 | 0.8678 | 5/5 | 1.04–1.50 / 1.26–1.45 / 3.07–3.64 |
| lanes/A16/2/64/64/identical | 783.61 | 655.46 | 0.8366 | 5/5 | 1.04–1.50 / 1.26–1.45 / 3.07–3.63 |
| lanes/A16/2/64/64/constant | 377.48 | 377.46 | 1.0003 | 5/5 | 1.04–1.50 / 1.26–1.45 / 3.07–3.63 |
| lanes/A16/2/64/64/step | 742.74 | 625.17 | 0.8416 | 5/5 | 1.04–1.50 / 1.26–1.45 / 3.07–3.63 |
| lanes/A16/2/64/64/masked | 574.39 | 569.69 | 0.9904 | 5/5 | 1.03–1.50 / 1.25–1.45 / 3.06–3.63 |
| lanes/A32/0/0/0/distinct | 640.95 | 643.47 | 1.0039 | 5/5 | 1.03–1.46 / 1.25–1.44 / 3.06–3.62 |
| lanes/A32/0/8/8/distinct | 678.37 | 677.53 | 0.9988 | 5/5 | 1.03–1.46 / 1.25–1.44 / 3.06–3.62 |
| lanes/A32/0/64/0/distinct | 820.71 | 823.44 | 1.0015 | 5/5 | 1.03–1.51 / 1.25–1.45 / 3.05–3.62 |
| lanes/A32/0/0/64/distinct | 990.54 | 915.50 | 0.9222 | 5/5 | 1.08–1.51 / 1.26–1.45 / 3.05–3.61 |
| lanes/A32/0/64/64/distinct | 1122.83 | 1039.32 | 0.9256 | 0/5 | 1.08–1.51 / 1.26–1.45 / 3.05–3.61 |
| lanes/A32/0/64/64/identical | 946.36 | 862.54 | 0.9112 | 5/5 | 1.08–1.47 / 1.26–1.44 / 3.05–3.59 |
| lanes/A32/0/64/64/constant | 641.73 | 644.39 | 1.0043 | 5/5 | 1.08–1.47 / 1.28–1.44 / 3.05–3.59 |
| lanes/A32/0/64/64/step | 908.55 | 833.80 | 0.9183 | 5/5 | 1.08–1.47 / 1.27–1.44 / 3.04–3.59 |
| lanes/A32/0/64/64/masked | 822.64 | 822.84 | 1.0001 | 5/5 | 1.08–1.43 / 1.27–1.43 / 3.04–3.58 |
| lanes/A32/2/0/0/distinct | 664.28 | 666.62 | 1.0040 | 5/5 | 1.07–1.43 / 1.27–1.43 / 3.04–3.58 |
| lanes/A32/2/8/8/distinct | 703.09 | 702.83 | 0.9999 | 5/5 | 1.07–1.43 / 1.27–1.43 / 3.03–3.58 |
| lanes/A32/2/64/0/distinct | 841.94 | 843.39 | 1.0019 | 5/5 | 1.07–1.39 / 1.27–1.43 / 3.03–3.57 |
| lanes/A32/2/0/64/distinct | 1015.24 | 939.60 | 0.9247 | 5/5 | 1.06–1.39 / 1.27–1.43 / 3.03–3.57 |
| lanes/A32/2/64/64/distinct | 1147.57 | 1064.06 | 0.9281 | 0/5 | 1.06–1.39 / 1.26–1.43 / 3.01–3.57 |
| lanes/A32/2/64/64/identical | 971.58 | 887.87 | 0.9135 | 5/5 | 1.06–1.36 / 1.26–1.42 / 3.01–3.55 |
| lanes/A32/2/64/64/constant | 657.95 | 660.26 | 1.0041 | 5/5 | 1.06–1.41 / 1.26–1.43 / 3.00–3.55 |
| lanes/A32/2/64/64/step | 933.03 | 859.67 | 0.9204 | 5/5 | 1.06–1.41 / 1.26–1.43 / 3.00–3.54 |
| lanes/A32/2/64/64/masked | 841.17 | 844.06 | 1.0024 | 5/5 | 1.05–1.41 / 1.26–1.43 / 3.00–3.54 |

### Paired rows

Rows ending in `/true` are overload timing diagnostics, with no 950 µs acceptance gate.

| Workload | Before median µs | After median µs | Paired ratio | Passing runs | Load |
| --- | --- | --- | --- | --- | --- |
| rows/1/0/false | 642.04 | 650.86 | 1.0144 | 5/5 | 1.12–1.28 / 1.25–1.28 / 2.92–3.00 |
| rows/1/0/true | 660.58 | 669.76 | 1.0140 | 5/5 | 1.12–1.28 / 1.25–1.28 / 2.92–2.99 |
| rows/1/0.45/false | 638.54 | 647.46 | 1.0139 | 5/5 | 1.12–1.28 / 1.25–1.28 / 2.92–2.99 |
| rows/1/0.45/true | 649.22 | 657.58 | 1.0138 | 5/5 | 1.12–1.28 / 1.25–1.28 / 2.91–2.99 |
| rows/16/0/false | 641.08 | 650.40 | 1.0134 | 5/5 | 1.19–1.31 / 1.26–1.28 / 2.91–2.99 |
| rows/16/0/true | 555.05 | 562.95 | 1.0142 | 5/5 | 1.19–1.31 / 1.26–1.28 / 2.91–2.99 |
| rows/16/0.45/false | 640.52 | 647.92 | 1.0117 | 5/5 | 1.19–1.31 / 1.27–1.28 / 2.90–2.99 |
| rows/16/0.45/true | 602.79 | 609.31 | 1.0123 | 5/5 | 1.17–1.31 / 1.26–1.28 / 2.90–2.99 |

### Paired tails

| Workload | Before median µs | After median µs | Paired ratio | Passing runs | Load |
| --- | --- | --- | --- | --- | --- |
| tails/0 | 595.59 | 587.29 | 0.9863 | 5/5 | 1.22–1.28 / 1.27–1.28 / 2.88–2.90 |
| tails/1 | 785.91 | 682.19 | 0.8664 | 5/5 | 1.22–1.28 / 1.27–1.28 / 2.87–2.90 |

### Paired service

Mode 0 is edit and mode 1 replacement; hidden is the final boolean. This is the unmodified synchronous combined-service peak gate.

| Workload | Before median µs | After median µs | Paired ratio | Passing runs | Load |
| --- | --- | --- | --- | --- | --- |
| service/48000/1/maximum/0/false | 118.02 | 110.99 | 1.0517 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/maximum/0/true | 70.38 | 68.00 | 1.0244 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/maximum/1/false | 132.02 | 114.71 | 0.9329 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/maximum/1/true | 142.84 | 114.73 | 0.8980 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/small/0/false | 94.23 | 88.34 | 0.9338 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/small/0/true | 61.99 | 59.22 | 0.9870 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/small/1/false | 120.79 | 117.03 | 0.9284 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/small/1/true | 119.96 | 144.47 | 1.1788 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/invalid-final-record/0/false | 85.57 | 67.09 | 0.7697 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/invalid-final-record/0/true | 99.36 | 94.43 | 0.9461 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/invalid-final-record/1/false | 113.08 | 78.20 | 0.7565 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/invalid-final-record/1/true | 102.86 | 94.57 | 0.9095 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/count-change/0/false | 119.86 | 100.09 | 0.8426 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/count-change/0/true | 146.03 | 129.52 | 0.8465 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/count-change/1/false | 143.06 | 141.20 | 0.9681 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/1/count-change/1/true | 139.34 | 131.48 | 0.9564 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/maximum/0/false | 1158.86 | 707.01 | 0.6157 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/maximum/0/true | 1235.68 | 713.06 | 0.5771 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/maximum/1/false | 776.05 | 313.69 | 0.4042 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/maximum/1/true | 786.29 | 315.78 | 0.3991 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/small/0/false | 652.76 | 643.31 | 0.9855 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/small/0/true | 70.64 | 69.29 | 0.9809 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/small/1/false | 125.57 | 118.27 | 0.9540 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/small/1/true | 122.27 | 117.60 | 0.9618 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/invalid-final-record/0/false | 574.17 | 546.72 | 0.9505 | 5/5 | 1.16–1.33 / 1.25–1.29 / 2.68–2.87 |
| service/48000/16/invalid-final-record/0/true | 652.30 | 568.07 | 0.8837 | 5/5 | 1.16–1.38 / 1.25–1.30 / 2.68–2.87 |
| service/48000/16/invalid-final-record/1/false | 573.25 | 552.79 | 0.9643 | 5/5 | 1.16–1.38 / 1.25–1.30 / 2.68–2.87 |
| service/48000/16/invalid-final-record/1/true | 645.84 | 573.47 | 0.8894 | 5/5 | 1.16–1.38 / 1.25–1.30 / 2.68–2.87 |
| service/48000/16/count-change/0/false | 550.25 | 553.32 | 0.9928 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.87 |
| service/48000/16/count-change/0/true | 632.94 | 568.00 | 0.8799 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.87 |
| service/48000/16/count-change/1/false | 143.65 | 133.29 | 0.9281 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.87 |
| service/48000/16/count-change/1/true | 138.24 | 136.24 | 0.9911 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.87 |
| service/48000/64/maximum/0/false | 1817.75 | 1350.13 | 0.7430 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.87 |
| service/48000/64/maximum/0/true | 1525.38 | 1052.36 | 0.6940 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.87 |
| service/48000/64/maximum/1/false | 945.42 | 548.61 | 0.5819 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.87 |
| service/48000/64/maximum/1/true | 953.96 | 552.42 | 0.5822 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.87 |
| service/48000/64/small/0/false | 1267.65 | 1181.27 | 0.9373 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.86 |
| service/48000/64/small/0/true | 97.66 | 95.27 | 0.9687 | 5/5 | 1.15–1.38 / 1.25–1.30 / 2.67–2.86 |
| service/48000/64/small/1/false | 135.71 | 130.07 | 0.9566 | 5/5 | 1.15–1.35 / 1.25–1.29 / 2.67–2.86 |
| service/48000/64/small/1/true | 138.93 | 133.68 | 0.9756 | 5/5 | 1.15–1.35 / 1.25–1.29 / 2.67–2.86 |
| service/48000/64/invalid-final-record/0/false | 1124.43 | 1006.80 | 0.8914 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.86 |
| service/48000/64/invalid-final-record/0/true | 825.13 | 739.09 | 0.8828 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.86 |
| service/48000/64/invalid-final-record/1/false | 1118.46 | 1007.45 | 0.8937 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.86 |
| service/48000/64/invalid-final-record/1/true | 834.76 | 743.65 | 0.8898 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.86 |
| service/48000/64/count-change/0/false | 1073.06 | 968.83 | 0.9029 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.86 |
| service/48000/64/count-change/0/true | 776.29 | 678.05 | 0.8722 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.86 |
| service/48000/64/count-change/1/false | 134.42 | 116.90 | 0.9003 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.86 |
| service/48000/64/count-change/1/true | 130.56 | 115.75 | 0.9119 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/maximum/0/false | 116.19 | 136.08 | 1.0802 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/maximum/0/true | 61.56 | 82.13 | 1.0705 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/maximum/1/false | 182.69 | 134.63 | 0.9631 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/maximum/1/true | 187.00 | 145.60 | 0.9684 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/small/0/false | 104.21 | 130.24 | 1.0790 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/small/0/true | 84.91 | 77.15 | 0.9041 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/small/1/false | 147.71 | 132.08 | 0.8942 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/small/1/true | 140.23 | 149.64 | 0.9592 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/invalid-final-record/0/false | 73.70 | 69.99 | 0.9482 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/invalid-final-record/0/true | 136.27 | 118.66 | 0.9588 | 5/5 | 1.14–1.35 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/invalid-final-record/1/false | 74.13 | 67.93 | 0.8914 | 5/5 | 1.14–1.32 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/invalid-final-record/1/true | 156.47 | 112.31 | 0.7497 | 5/5 | 1.14–1.32 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/count-change/0/false | 119.68 | 107.97 | 0.9221 | 5/5 | 1.14–1.32 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/count-change/0/true | 159.19 | 150.10 | 0.9528 | 5/5 | 1.14–1.32 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/count-change/1/false | 156.64 | 151.79 | 0.9788 | 5/5 | 1.14–1.32 / 1.24–1.29 / 2.66–2.85 |
| service/96000/1/count-change/1/true | 160.80 | 151.78 | 0.9461 | 5/5 | 1.14–1.32 / 1.24–1.29 / 2.66–2.85 |
| service/96000/16/maximum/0/false | 1157.17 | 703.54 | 0.6050 | 5/5 | 1.14–1.32 / 1.24–1.29 / 2.66–2.85 |
| service/96000/16/maximum/0/true | 1224.20 | 715.78 | 0.5874 | 5/5 | 1.13–1.32 / 1.24–1.29 / 2.65–2.85 |
| service/96000/16/maximum/1/false | 788.58 | 333.14 | 0.4246 | 5/5 | 1.13–1.32 / 1.24–1.29 / 2.65–2.85 |
| service/96000/16/maximum/1/true | 786.04 | 331.95 | 0.4253 | 5/5 | 1.13–1.32 / 1.24–1.29 / 2.65–2.85 |
| service/96000/16/small/0/false | 683.01 | 658.07 | 0.9610 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.85 |
| service/96000/16/small/0/true | 75.57 | 69.93 | 0.9537 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.85 |
| service/96000/16/small/1/false | 146.54 | 136.57 | 0.9676 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.85 |
| service/96000/16/small/1/true | 139.03 | 133.96 | 0.9537 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.85 |
| service/96000/16/invalid-final-record/0/false | 575.48 | 557.08 | 0.9629 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.85 |
| service/96000/16/invalid-final-record/0/true | 640.28 | 563.32 | 0.8755 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.85 |
| service/96000/16/invalid-final-record/1/false | 593.96 | 569.99 | 0.9458 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.85 |
| service/96000/16/invalid-final-record/1/true | 648.79 | 569.93 | 0.8757 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.83 |
| service/96000/16/count-change/0/false | 562.25 | 557.60 | 0.9938 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.83 |
| service/96000/16/count-change/0/true | 636.43 | 555.50 | 0.8798 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.83 |
| service/96000/16/count-change/1/false | 154.19 | 150.38 | 0.9699 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.83 |
| service/96000/16/count-change/1/true | 164.14 | 152.83 | 0.9168 | 5/5 | 1.13–1.38 / 1.24–1.30 / 2.65–2.83 |
| service/96000/64/maximum/0/false | 1826.04 | 1344.59 | 0.7396 | 1/5 | 1.12–1.38 / 1.23–1.30 / 2.64–2.83 |
| service/96000/64/maximum/0/true | 1527.23 | 1054.39 | 0.6875 | 5/5 | 1.12–1.38 / 1.23–1.30 / 2.64–2.83 |
| service/96000/64/maximum/1/false | 958.53 | 556.73 | 0.5791 | 5/5 | 1.12–1.38 / 1.23–1.30 / 2.64–2.83 |
| service/96000/64/maximum/1/true | 972.84 | 561.11 | 0.5879 | 4/5 | 1.12–1.35 / 1.23–1.29 / 2.64–2.83 |
| service/96000/64/small/0/false | 1333.77 | 1218.28 | 0.9134 | 5/5 | 1.12–1.35 / 1.23–1.29 / 2.64–2.83 |
| service/96000/64/small/0/true | 100.46 | 94.96 | 0.9513 | 5/5 | 1.12–1.35 / 1.23–1.29 / 2.64–2.83 |
| service/96000/64/small/1/false | 156.53 | 146.97 | 0.9028 | 5/5 | 1.12–1.35 / 1.23–1.29 / 2.64–2.83 |
| service/96000/64/small/1/true | 154.04 | 150.69 | 0.9335 | 5/5 | 1.12–1.35 / 1.23–1.29 / 2.64–2.83 |
| service/96000/64/invalid-final-record/0/false | 1124.01 | 1026.82 | 0.9135 | 5/5 | 1.12–1.35 / 1.23–1.29 / 2.64–2.82 |
| service/96000/64/invalid-final-record/0/true | 830.97 | 735.59 | 0.8834 | 5/5 | 1.12–1.35 / 1.23–1.29 / 2.64–2.82 |
| service/96000/64/invalid-final-record/1/false | 1121.98 | 1022.02 | 0.9140 | 5/5 | 1.12–1.35 / 1.23–1.29 / 2.64–2.82 |
| service/96000/64/invalid-final-record/1/true | 833.28 | 736.07 | 0.8833 | 5/5 | 1.12–1.43 / 1.23–1.30 / 2.64–2.82 |
| service/96000/64/count-change/0/false | 1069.16 | 968.40 | 0.9066 | 5/5 | 1.18–1.43 / 1.25–1.30 / 2.66–2.82 |
| service/96000/64/count-change/0/true | 787.38 | 680.89 | 0.8614 | 5/5 | 1.18–1.43 / 1.25–1.30 / 2.66–2.82 |
| service/96000/64/count-change/1/false | 139.35 | 133.64 | 0.9797 | 5/5 | 1.18–1.43 / 1.25–1.30 / 2.66–2.82 |
| service/96000/64/count-change/1/true | 139.74 | 134.45 | 0.9501 | 5/5 | 1.18–1.43 / 1.25–1.30 / 2.66–2.82 |

### Every remaining failing gate

Peaks are not discarded. Retained inherited exceptions remain failures in this inventory; their scope is unchanged. Rows aggregate repeated measurements of the same gate, using the largest failing value and the load envelope of those failures.

| Gate | Limit | Worst failure | Load 1 / 5 / 15 |
| --- | --- | --- | --- |
| lanes/A32/0/64/64/distinct/meanUs | <950.000 µs | 1041.588 | 1.08–1.51 / 1.26–1.45 / 3.05–3.61 |
| lanes/A32/2/64/64/distinct/meanUs | <950.000 µs | 1065.887 | 1.06–1.36 / 1.26–1.42 / 3.01–3.55 |
| service/96000/64/maximum/0/false/peakUs | <1333.333 µs | 1469.337 | 1.12–1.38 / 1.23–1.30 / 2.64–2.80 |
| service/96000/64/maximum/1/true/peakUs | <1333.333 µs | 2362.437 | 1.35–1.35 / 1.29–1.29 / 2.79–2.79 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 5658.274 | 1.13–1.39 / 1.21–1.30 / 1.84–2.33 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 2730.862 | 1.12–1.39 / 1.21–1.30 / 1.83–2.33 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1835.415 | 1.12–1.35 / 1.21–1.29 / 1.83–2.33 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 2790.302 | 1.12–1.35 / 1.21–1.29 / 1.83–2.33 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 6741.632 | 1.18–1.30 / 1.22–1.28 / 1.83–2.31 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 2736.271 | 1.16–1.35 / 1.21–1.29 / 1.83–2.31 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 3734.930 | 1.16–1.35 / 1.21–1.29 / 1.83–2.31 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 6805.886 | 1.14–1.35 / 1.20–1.29 / 1.82–2.31 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 7281.654 | 1.14–1.38 / 1.20–1.30 / 1.82–2.30 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 2840.943 | 1.13–1.38 / 1.20–1.30 / 1.81–2.30 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1769.705 | 1.13–1.35 / 1.21–1.30 / 1.81–2.29 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 5423.205 | 1.11–1.35 / 1.20–1.30 / 1.80–2.29 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 2374.814 | 1.11–1.30 / 1.20–1.29 / 1.80–2.28 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 2765.163 | 1.10–1.30 / 1.20–1.29 / 1.80–2.28 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1760.376 | 1.09–1.27 / 1.19–1.28 / 1.79–2.27 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 5341.353 | 1.08–1.27 / 1.19–1.28 / 1.79–2.27 |
| retained-cold/dense/cold=True/peakUs | <900.000 µs | 11077.184 | 1.13–1.13 / 1.23–1.23 / 2.46–2.46 |
| retained-cold/dense/cold=True/latencyMs | <100.000 ms | 121.704 | 1.13–1.13 / 1.23–1.23 / 2.46–2.46 |
| retained-cold/dense/cold=False/peakUs | <900.000 µs | 951.758 | 1.12–1.12 / 1.23–1.23 / 2.45–2.45 |
| retained/m13-wasm/7/preroll/peakUs | <1000.000 µs | 1376.868 | 1.18–3.40 / 1.49–7.04 / 4.50–11.58 |
| retained/m14-wasm/26/audio/meanUs | <950.000 µs | 996.605 | 1.18–3.27 / 1.40–6.10 / 3.79–10.84 |
| retained/m14-wasm/34/prefix/peakUs | <900.000 µs | 1429.669 | 1.15–3.38 / 1.41–6.03 / 3.77–10.77 |
| retained/m14-wasm/36/prefix/peakUs | <900.000 µs | 1302.400 | 1.15–3.38 / 1.40–6.03 / 3.75–10.77 |
| retained/m14-wasm/38/prefix/peakUs | <900.000 µs | 1289.899 | 1.14–3.38 / 1.40–6.03 / 3.75–10.77 |
| retained/m14-wasm/42/preroll/peakUs | <2000.000 µs | 4265.918 | 1.32–3.14 / 1.77–5.84 / 5.23–10.63 |
| retained/m14-wasm/43/preroll/peakUs | <1000.000 µs | 5006.603 | 1.31–3.14 / 1.46–5.84 / 3.72–10.63 |
| retained/m14-wasm/44/preroll/peakUs | <1000.000 µs | 6015.193 | 1.11–3.14 / 1.45–5.84 / 4.14–10.63 |
| retained/m14-wasm/69/service/servicePeakUs | <1333.333 µs | 1459.417 | 1.15–2.96 / 1.42–5.67 / 3.68–10.50 |
| retained/m13-wasm/8/preroll/peakUs | <1000.000 µs | 1447.448 | 1.17–2.81 / 1.49–5.55 / 4.48–10.41 |
| retained/m13-wasm/17/preroll/peakUs | <1000.000 µs | 1210.859 | 1.25–2.60 / 1.50–5.28 / 4.42–10.19 |
| retained/m14-wasm/76/service/servicePeakUs | <1333.333 µs | 1370.739 | 2.18–2.20 / 4.33–4.37 / 9.29–9.33 |
| retained/m14-wasm/72/service/servicePeakUs | <1333.333 µs | 1642.949 | 2.30–2.30 / 3.54–3.54 / 8.27–8.27 |
| retained/m13-wasm/15/preroll/peakUs | <2000.000 µs | 2071.388 | 1.34–1.34 / 2.34–2.34 / 6.34–6.34 |
| retained/m14-wasm/41/preroll/peakUs | <2000.000 µs | 6248.213 | 1.26–1.26 / 2.05–2.05 / 5.88–5.88 |
| retained/m13-wasm/5/preroll/peakUs | <2000.000 µs | 3275.096 | 1.20–1.20 / 1.50–1.50 / 4.51–4.51 |

### Retained preroll paired peaks

| Workload | R2 peak ratio | R2 M16 max µs | R3 M15 max µs | R3 M16 max µs | R3 peak ratio | Load |
| --- | --- | --- | --- | --- | --- | --- |
| m13-wasm/5/preroll/peakMs | 1.1135 | 5598.03 | 1342.76 | 1279.36 | 0.9615 | 2.13–3.43 / 2.97–7.11 / 7.31–11.62 |
| m13-wasm/6/preroll/peakMs | 0.6781 | 1527.17 | 6119.60 | 1458.67 | 0.6460 | 2.13–3.43 / 2.97–7.11 / 7.28–11.62 |
| m13-wasm/7/preroll/peakMs | 1.4112 | 1360.56 | 1004.77 | 1376.87 | 1.4571 | 2.13–3.43 / 2.97–7.11 / 7.28–11.62 |
| m13-wasm/8/preroll/peakMs | 0.6486 | 1416.12 | 986.09 | 1387.08 | 0.6636 | 2.12–3.43 / 2.97–7.11 / 7.28–11.62 |
| m13-wasm/14/preroll/peakMs | 0.9648 | 1022.37 | 8822.42 | 1035.57 | 0.9954 | 2.15–3.28 / 2.93–6.78 / 7.17–11.39 |
| m13-wasm/15/preroll/peakMs | 1.5226 | 1681.68 | 1136.55 | 1674.23 | 1.5611 | 2.15–3.28 / 2.93–6.78 / 7.17–11.39 |
| m13-wasm/16/preroll/peakMs | 0.9577 | 900.38 | 961.66 | 926.16 | 1.0921 | 2.15–3.28 / 2.91–6.78 / 7.14–11.39 |
| m13-wasm/17/preroll/peakMs | 0.9861 | 1058.00 | 742.68 | 1210.86 | 1.4292 | 2.13–3.28 / 2.91–6.78 / 7.14–11.39 |
| m14-wasm/41/preroll/peakMs | 0.9863 | 11117.96 | 1752.45 | 1664.01 | 0.9495 | 1.76–3.35 / 2.63–5.97 / 6.69–10.73 |
| m14-wasm/42/preroll/peakMs | 1.1853 | 4377.16 | 2031.42 | 4265.92 | 0.9640 | 1.76–3.35 / 2.63–5.97 / 6.69–10.73 |
| m14-wasm/43/preroll/peakMs | 1.3449 | 1856.83 | 5984.81 | 1508.22 | 1.2173 | 1.70–3.35 / 2.60–5.97 / 6.66–10.73 |
| m14-wasm/44/preroll/peakMs | 1.0314 | 1747.75 | 4605.81 | 6015.19 | 1.2769 | 1.70–3.35 / 2.60–5.97 / 6.66–10.73 |

### Service components

Values are medians of five per-run component means; the complete component peaks and samples remain in the raw JSON. Both columns use their complete respective builds. These diagnostic component timings do not replace the original combined-service peak gate.

| Hz / mode / hidden | Component | Round 2 µs | Final µs | Paired ratio | Load |
| --- | --- | --- | --- | --- | --- |
| (48000, 0, False) | copy | 48.46 | 48.19 | 0.9934 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, False) | decode | 703.68 | 327.49 | 0.4654 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, False) | apply | 2.93 | 2.80 | 0.9570 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, False) | process | 1011.04 | 921.13 | 0.9111 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, False) | total | 1766.80 | 1299.08 | 0.7354 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, True) | copy | 48.44 | 48.46 | 1.0029 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, True) | decode | 706.99 | 326.77 | 0.4623 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, True) | apply | 5.40 | 5.33 | 0.9850 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, True) | process | 734.62 | 661.16 | 0.9036 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 0, True) | total | 1496.22 | 1041.55 | 0.6961 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, False) | copy | 48.28 | 48.36 | 1.0049 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, False) | decode | 708.17 | 326.61 | 0.4618 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, False) | apply | 27.37 | 27.20 | 0.9925 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, False) | process | 130.27 | 123.75 | 0.9502 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, False) | total | 916.55 | 525.42 | 0.5770 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, True) | copy | 48.72 | 48.46 | 0.9969 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, True) | decode | 705.19 | 327.38 | 0.4644 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, True) | apply | 27.66 | 27.64 | 1.0057 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, True) | process | 130.12 | 123.54 | 0.9497 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (48000, 1, True) | total | 920.43 | 527.06 | 0.5785 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (96000, 0, False) | copy | 48.47 | 48.53 | 1.0016 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (96000, 0, False) | decode | 705.89 | 327.01 | 0.4633 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (96000, 0, False) | apply | 2.97 | 2.89 | 0.9713 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (96000, 0, False) | process | 1029.88 | 937.10 | 0.9099 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (96000, 0, False) | total | 1786.19 | 1315.84 | 0.7367 | 1.10–1.17 / 1.22–1.23 / 2.43–2.45 |
| (96000, 0, True) | copy | 48.94 | 48.80 | 0.9972 | 1.10–1.17 / 1.22–1.23 / 2.42–2.45 |
| (96000, 0, True) | decode | 707.18 | 326.92 | 0.4616 | 1.10–1.17 / 1.22–1.23 / 2.42–2.45 |
| (96000, 0, True) | apply | 5.40 | 5.28 | 0.9682 | 1.10–1.17 / 1.22–1.23 / 2.42–2.45 |
| (96000, 0, True) | process | 733.12 | 662.56 | 0.9010 | 1.10–1.17 / 1.22–1.23 / 2.42–2.45 |
| (96000, 0, True) | total | 1495.10 | 1043.26 | 0.6948 | 1.10–1.17 / 1.22–1.23 / 2.42–2.45 |
| (96000, 1, False) | copy | 48.70 | 48.62 | 0.9982 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, False) | decode | 707.89 | 327.23 | 0.4647 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, False) | apply | 41.06 | 40.82 | 0.9941 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, False) | process | 131.02 | 123.72 | 0.9473 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, False) | total | 929.49 | 540.05 | 0.5806 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, True) | copy | 48.72 | 48.77 | 1.0014 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, True) | decode | 706.47 | 327.07 | 0.4633 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, True) | apply | 40.98 | 41.36 | 1.0046 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, True) | process | 130.56 | 123.81 | 0.9490 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
| (96000, 1, True) | total | 926.94 | 541.10 | 0.5843 | 1.10–1.17 / 1.22–1.23 / 2.42–2.44 |
### Retained audio versus the preserved round-two benchmark

| Workload | R2 median µs | R3 median µs | Paired ratio | Load |
| --- | --- | --- | --- | --- |
| m13-wasm/0/audio/meanUs | 702.74 | 700.27 | 0.9965 | 1.15–1.54 / 1.41–2.52 / 4.06–6.57 |
| m13-wasm/1/audio/meanUs | 746.33 | 742.75 | 0.9973 | 1.18–1.54 / 1.41–2.52 / 4.06–6.57 |
| m13-wasm/2/audio/meanUs | 767.14 | 763.09 | 0.9977 | 1.17–1.54 / 1.40–2.52 / 4.04–6.57 |
| m13-wasm/3/audio/meanUs | 710.84 | 706.25 | 0.9942 | 1.17–1.50 / 1.40–2.50 / 4.04–6.54 |
| m13-wasm/4/audio/meanUs | 714.89 | 711.85 | 0.9975 | 1.16–1.50 / 1.40–2.50 / 4.02–6.54 |
| m13-wasm/9/audio/meanUs | 706.50 | 704.00 | 0.9929 | 1.12–1.44 / 1.38–2.42 / 3.97–6.45 |
| m13-wasm/10/audio/meanUs | 746.13 | 743.47 | 0.9967 | 1.12–1.44 / 1.38–2.41 / 3.97–6.43 |
| m13-wasm/11/audio/meanUs | 765.53 | 762.79 | 0.9958 | 1.11–1.44 / 1.37–2.41 / 3.96–6.43 |
| m13-wasm/12/audio/meanUs | 709.88 | 707.85 | 0.9971 | 1.11–1.44 / 1.37–2.41 / 3.96–6.43 |
| m13-wasm/13/audio/meanUs | 715.14 | 710.81 | 0.9943 | 1.11–1.40 / 1.37–2.39 / 3.96–6.40 |
| m15-sub-wasm/0/audio/meanUs | 729.15 | 729.07 | 1.0021 | 1.08–1.31 / 1.35–2.32 / 3.89–6.31 |
| m15-sub-wasm/1/audio/meanUs | 723.93 | 723.78 | 0.9997 | 1.08–1.31 / 1.35–2.32 / 3.89–6.31 |
| m15-sub-wasm/2/audio/meanUs | 741.69 | 741.67 | 0.9987 | 1.08–1.31 / 1.35–2.30 / 3.89–6.28 |
| m15-sub-wasm/3/audio/meanUs | 728.10 | 726.12 | 0.9972 | 1.08–1.41 / 1.35–2.30 / 3.89–6.28 |
| m14-wasm/0/audio/meanUs | 513.00 | 514.74 | 1.0027 | 1.26–1.41 / 1.39–2.28 / 3.89–6.25 |
| m14-wasm/1/audio/meanUs | 540.91 | 539.97 | 0.9984 | 1.26–1.41 / 1.39–2.28 / 3.89–6.25 |
| m14-wasm/2/audio/meanUs | 641.66 | 639.52 | 0.9970 | 1.25–1.41 / 1.38–2.28 / 3.88–6.25 |
| m14-wasm/3/audio/meanUs | 636.73 | 633.91 | 0.9946 | 1.24–1.41 / 1.38–2.28 / 3.88–6.25 |
| m14-wasm/4/audio/meanUs | 719.14 | 713.86 | 0.9927 | 1.24–1.38 / 1.38–2.26 / 3.88–6.22 |
| m14-wasm/5/audio/meanUs | 639.61 | 632.21 | 0.9924 | 1.23–1.38 / 1.38–2.26 / 3.87–6.22 |
| m14-wasm/6/audio/meanUs | 527.08 | 529.39 | 1.0056 | 1.22–1.38 / 1.39–2.26 / 3.87–6.22 |
| m14-wasm/7/audio/meanUs | 549.26 | 552.74 | 1.0029 | 1.22–1.35 / 1.39–2.23 / 3.87–6.20 |
| m14-wasm/8/audio/meanUs | 642.42 | 639.24 | 0.9950 | 1.21–1.35 / 1.39–2.23 / 3.87–6.20 |
| m14-wasm/9/audio/meanUs | 682.11 | 675.56 | 0.9902 | 1.21–1.48 / 1.39–2.23 / 3.86–6.20 |
| m14-wasm/10/audio/meanUs | 741.84 | 736.88 | 0.9936 | 1.20–1.48 / 1.42–2.23 / 3.86–6.20 |
| m14-wasm/11/audio/meanUs | 681.76 | 675.04 | 0.9914 | 1.20–1.48 / 1.42–2.21 / 3.86–6.17 |
| m14-wasm/12/audio/meanUs | 740.52 | 735.01 | 0.9919 | 1.20–1.48 / 1.41–2.21 / 3.85–6.17 |
| m14-wasm/13/audio/meanUs | 713.92 | 715.55 | 1.0023 | 1.19–1.44 / 1.41–2.21 / 3.85–6.17 |
| m14-wasm/14/audio/meanUs | 726.20 | 726.00 | 0.9997 | 1.18–1.44 / 1.41–2.19 / 3.85–6.14 |
| m14-wasm/15/audio/meanUs | 718.61 | 719.46 | 1.0012 | 1.18–1.44 / 1.41–2.19 / 3.83–6.14 |
| m14-wasm/16/audio/meanUs | 721.96 | 721.36 | 0.9993 | 1.17–1.40 / 1.41–2.19 / 3.83–6.14 |
| m14-wasm/17/audio/meanUs | 715.19 | 715.81 | 1.0006 | 1.17–1.40 / 1.41–2.17 / 3.83–6.11 |
| m14-wasm/18/audio/meanUs | 721.46 | 721.84 | 1.0012 | 1.17–1.40 / 1.40–2.17 / 3.82–6.11 |
| m14-wasm/19/audio/meanUs | 715.70 | 715.68 | 1.0001 | 1.16–1.37 / 1.40–2.17 / 3.82–6.11 |
| m14-wasm/20/audio/meanUs | 720.65 | 722.84 | 1.0011 | 1.16–1.37 / 1.40–2.15 / 3.82–6.08 |
| m14-wasm/21/audio/meanUs | 633.10 | 626.06 | 0.9885 | 1.16–1.37 / 1.40–2.15 / 3.82–6.08 |
| m14-wasm/22/audio/meanUs | 942.63 | 936.25 | 0.9944 | 1.15–1.37 / 1.39–2.15 / 3.80–6.08 |
| m14-wasm/23/audio/meanUs | 730.88 | 726.67 | 0.9924 | 1.15–1.36 / 1.39–2.13 / 3.80–6.06 |
| m14-wasm/24/audio/meanUs | 894.83 | 886.42 | 0.9918 | 1.15–1.39 / 1.39–2.13 / 3.79–6.06 |
| m14-wasm/25/audio/meanUs | 748.75 | 729.23 | 0.9738 | 1.18–1.39 / 1.40–2.13 / 3.79–6.04 |
| m14-wasm/26/audio/meanUs | 999.61 | 985.31 | 0.9855 | 1.18–1.39 / 1.40–2.13 / 3.79–6.04 |
| m14-wasm/27/audio/meanUs | 530.29 | 523.37 | 0.9873 | 1.18–1.44 / 1.40–2.13 / 3.78–6.04 |
| m14-wasm/28/audio/meanUs | 700.34 | 697.22 | 0.9955 | 1.16–1.44 / 1.41–2.11 / 3.78–6.01 |
| m14-wasm/29/width-release-tails-settled-zero/meanUs | 139.39 | 140.66 | 1.0148 | 1.16–1.44 / 1.41–2.11 / 3.78–6.01 |
| m14-wasm/30/width-release-tails-settled-zero/meanUs | 175.90 | 148.69 | 0.8416 | 1.16–1.44 / 1.41–2.11 / 3.78–6.01 |
| m14-wasm/31/audio/meanUs | 647.26 | 638.82 | 0.9857 | 1.16–1.44 / 1.41–2.11 / 3.77–6.01 |
| m14-wasm/32/audio/meanUs | 692.96 | 693.62 | 1.0009 | 1.15–1.41 / 1.41–2.09 / 3.77–5.98 |

### Production decode — five alternating pairs

Decode rows time the production dt_load_song ABI, including load application. Medians and maxima here summarize per-run means of 1,000 calls; individual-call peakUs values remain in decode.json.

| Workload | Baseline median µs | R3 median µs | Paired ratio | R3 largest run mean µs | Load |
| --- | --- | --- | --- | --- | --- |
| ('m15', 'v1') | 48.80 | 24.65 | 0.5059 | 24.83 | 1.16–1.22 / 1.23–1.24 / 2.42–2.42 |
| ('m15', 'v6') | 50.57 | 25.50 | 0.5042 | 25.67 | 1.16–1.22 / 1.23–1.24 / 2.42–2.42 |
| ('m15', 'v8') | 54.50 | 30.56 | 0.5609 | 30.68 | 1.16–1.22 / 1.23–1.24 / 2.42–2.42 |
| ('m15', 'v11') | 132.82 | 169.30 | 1.2753 | 170.14 | 1.16–1.22 / 1.23–1.24 / 2.42–2.42 |
| ('m15', 'v13-128-lanes') | 179.89 | 195.64 | 1.0888 | 195.87 | 1.16–1.22 / 1.23–1.24 / 2.42–2.42 |
| ('m15', 'v14-128-lanes-no-duck') | 180.11 | 195.56 | 1.0866 | 195.86 | 1.16–1.22 / 1.23–1.24 / 2.42–2.42 |
| ('m15', 'v14-duck-both-scopes') | 102.08 | 139.83 | 1.3720 | 140.55 | 1.16–1.22 / 1.23–1.24 / 2.42–2.42 |
| ('round2', 'v1') | 24.59 | 24.61 | 1.0010 | 37.74 | 1.22–1.32 / 1.24–1.26 / 2.41–2.42 |
| ('round2', 'v6') | 28.45 | 25.49 | 0.8957 | 25.53 | 1.26–1.32 / 1.25–1.26 / 2.41–2.42 |
| ('round2', 'v8') | 34.48 | 30.51 | 0.8852 | 30.56 | 1.26–1.32 / 1.25–1.26 / 2.41–2.42 |
| ('round2', 'v11') | 247.40 | 169.25 | 0.6841 | 170.25 | 1.26–1.32 / 1.25–1.26 / 2.41–2.42 |
| ('round2', 'v13-128-lanes') | 608.21 | 195.78 | 0.3220 | 195.85 | 1.26–1.32 / 1.25–1.26 / 2.41–2.42 |
| ('round2', 'v14-128-lanes-no-duck') | 614.45 | 195.83 | 0.3189 | 196.03 | 1.26–1.32 / 1.25–1.26 / 2.41–2.42 |
| ('round2', 'v14-duck-both-scopes') | 155.65 | 140.09 | 0.8989 | 140.33 | 1.26–1.32 / 1.25–1.26 / 2.41–2.42 |

### Production launch-gates — five alternating pairs

Rows summarize the original complete callback peak, with no extra warmup.

| Workload | Baseline median µs | R3 median µs | Paired ratio | R3 maximum peak µs | Load |
| --- | --- | --- | --- | --- | --- |
| (16, 0, 48000, 16) | 2343.97 | 2079.98 | 0.8752 | 5658.27 | 1.08–1.39 / 1.19–1.30 / 1.84–2.41 |
| (16, 0, 48000, 32) | 2972.71 | 2723.43 | 0.9098 | 2730.86 | 1.07–1.43 / 1.18–1.30 / 1.83–2.41 |
| (16, 0, 96000, 16) | 1660.51 | 1762.24 | 0.9344 | 1835.41 | 1.07–1.43 / 1.18–1.29 / 1.83–2.41 |
| (16, 0, 96000, 32) | 1916.22 | 2048.98 | 0.8838 | 2790.30 | 1.06–1.43 / 1.18–1.29 / 1.83–2.40 |
| (16, 1, 48000, 16) | 2443.91 | 2068.57 | 0.8464 | 6741.63 | 1.06–1.37 / 1.19–1.28 / 1.83–2.39 |
| (16, 1, 48000, 32) | 3160.36 | 2721.48 | 0.6783 | 2736.27 | 1.06–1.36 / 1.19–1.29 / 1.83–2.39 |
| (16, 1, 96000, 16) | 1734.19 | 1755.00 | 0.9227 | 3734.93 | 1.05–1.35 / 1.19–1.29 / 1.83–2.38 |
| (16, 1, 96000, 32) | 1914.66 | 3007.76 | 1.9445 | 6805.89 | 1.05–1.35 / 1.20–1.29 / 1.82–2.38 |
| (32, 0, 48000, 16) | 2436.66 | 2256.12 | 0.9259 | 7281.65 | 1.04–1.38 / 1.19–1.30 / 1.82–2.36 |
| (32, 0, 48000, 32) | 2938.51 | 2783.83 | 0.9559 | 2840.94 | 1.04–1.38 / 1.19–1.30 / 1.81–2.36 |
| (32, 0, 96000, 16) | 1393.58 | 1334.94 | 0.9414 | 1769.71 | 1.04–1.35 / 1.19–1.30 / 1.81–2.36 |
| (32, 0, 96000, 32) | 1724.02 | 1729.06 | 0.9240 | 5423.20 | 1.04–1.54 / 1.19–1.32 / 1.80–2.36 |
| (32, 1, 48000, 16) | 2456.58 | 2273.92 | 0.9230 | 2374.81 | 1.11–1.54 / 1.20–1.32 / 1.80–2.36 |
| (32, 1, 48000, 32) | 2953.68 | 2758.81 | 0.8679 | 2765.16 | 1.10–1.50 / 1.20–1.31 / 1.80–2.36 |
| (32, 1, 96000, 16) | 1677.96 | 1359.78 | 0.7862 | 1760.38 | 1.09–1.50 / 1.19–1.31 / 1.79–2.36 |
| (32, 1, 96000, 32) | 2069.61 | 2219.91 | 1.4347 | 5341.35 | 1.08–1.45 / 1.19–1.31 / 1.79–2.35 |


The distinct-lane profile reduces `Engine::sample` self time from 4.7612 to
4.2000 s and `Params::sample_lanes` from 1.8411 to 1.7779 s; voice-bus self
time is essentially unchanged at 0.2449 / 0.2465 s. The two remaining lane
misses are active rendering work. In the retained stab profile, lane sampling
falls from 2.5830 to 2.4000 s and residual addition from 0.4709 to 0.4536 s;
residual addition still exceeds M15's 0.4131 s. These are whole-build profiles,
not isolated estimates of each individual optimization's contribution.

### Final serial profiles

Sampled self time in seconds for the same repeated workloads. These diagnostic profiles do not replace the unprofiled paired gates.

| Workload | Function/path | M15 s | R2 s | R3 s | Load |
| --- | --- | --- | --- | --- | --- |
| edit | Song::decode | 1.3802 | 3.8639 | 1.4261 | 1.07–1.15 / 1.17–1.19 / 1.75–1.79 |
| edit | migration | 0.0000 | 1.1432 | 0.0189 | 1.07–1.15 / 1.17–1.19 / 1.75–1.79 |
| edit | Params::sample_lanes | 1.2237 | 1.1963 | 1.2169 | 1.07–1.15 / 1.17–1.19 / 1.75–1.79 |
| edit | Engine::sample | 1.8920 | 1.8556 | 1.8168 | 1.07–1.15 / 1.17–1.19 / 1.75–1.79 |
| edit | voice buses | 0.1829 | 0.2216 | 0.2008 | 1.07–1.15 / 1.17–1.19 / 1.75–1.79 |
| stab | Song::decode | 0.0093 | 0.0084 | 0.0074 | 1.07–1.19 / 1.17–1.19 / 1.74–1.78 |
| stab | migration | 0.0000 | 0.0032 | 0.0000 | 1.07–1.19 / 1.17–1.19 / 1.74–1.78 |
| stab | Params::sample_lanes | 2.4030 | 2.5830 | 2.4000 | 1.07–1.19 / 1.17–1.19 / 1.74–1.78 |
| stab | Engine::sample | 3.4364 | 3.6222 | 3.3462 | 1.07–1.19 / 1.17–1.19 / 1.74–1.78 |
| stab | voice buses | 0.7265 | 0.8089 | 0.7776 | 1.07–1.19 / 1.17–1.19 / 1.74–1.78 |
| stab | Residuals::add | 0.4131 | 0.4709 | 0.4536 | 1.07–1.19 / 1.17–1.19 / 1.74–1.78 |
| lanes | Song::decode | — | 0.0042 | 0.0032 | 1.06–1.18 / 1.16–1.18 / 1.66–1.67 |
| lanes | Params::sample_lanes | — | 1.8411 | 1.7779 | 1.06–1.18 / 1.16–1.18 / 1.66–1.67 |
| lanes | Engine::sample | — | 4.7612 | 4.2000 | 1.06–1.18 / 1.16–1.18 / 1.66–1.67 |
| lanes | voice buses | — | 0.2449 | 0.2465 | 1.06–1.18 / 1.16–1.18 / 1.66–1.67 |

### First retained M14 edit/restart — ABI attribution

These five alternating production pairs include thread CPU and explicit wasm compilation events. Instrumentation is diagnostic; ordinary peaks remain in the gate inventory. All four rate/row combinations are retained in the raw records.

| Trace | Callback wall µs | ABI calls CPU µs | Load call µs | Live call µs | Live thread CPU µs | Params wasm compile µs | Process µs | Load |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| trace-0-round2.log | 2484.51 | 2382.85 | 714.87 | 1157.38 | 1154.48 | 1022 | 507.81 | 1.16–1.19 / 1.18–1.19 / 1.73–1.74 |
| trace-0-round3.log | 1672.91 | 1556.04 | 239.44 | 846.83 | 836.83 | 721 | 474.53 | 1.16–1.21 / 1.18–1.19 / 1.73–1.73 |
| trace-1-round2.log | 2478.41 | 2364.49 | 714.92 | 1144.20 | 1133.11 | 1010 | 510.28 | 1.15–1.18 / 1.18–1.19 / 1.71–1.72 |
| trace-1-round3.log | 1694.81 | 1585.89 | 239.07 | 871.46 | 862.81 | 738 | 479.16 | 1.18–1.21 / 1.19–1.19 / 1.72–1.73 |
| trace-2-round2.log | 2533.27 | 2409.35 | 721.81 | 1180.65 | 1178.02 | 1035 | 509.70 | 1.13–1.15 / 1.17–1.18 / 1.71–1.71 |
| trace-2-round3.log | 1672.11 | 1556.32 | 235.38 | 834.77 | 833.80 | 709 | 488.76 | 1.13–1.18 / 1.17–1.18 / 1.70–1.71 |
| trace-3-round2.log | 2430.80 | 2319.67 | 635.58 | 1176.73 | 1176.09 | 1029 | 505.25 | 1.15–1.21 / 1.18–1.19 / 1.69–1.70 |
| trace-3-round3.log | 1690.27 | 1568.61 | 240.27 | 839.20 | 837.98 | 712 | 484.25 | 1.15–1.18 / 1.18–1.18 / 1.70–1.70 |
| trace-4-round2.log | 2367.32 | 2265.87 | 633.94 | 1130.19 | 1129.28 | 998 | 499.10 | 1.18–1.21 / 1.18–1.19 / 1.69–1.69 |
| trace-4-round3.log | 1720.00 | 1595.82 | 247.02 | 867.19 | 862.44 | 726 | 481.54 | 1.15–1.18 / 1.17–1.18 / 1.68–1.69 |


### Final validation and artifacts

The final conventional commands completed successfully after the last Rust source edit:

| Check | Result |
| --- | --- |
| `cargo test --release` | 388 passed; 0 failed, across 30 test/doc-test targets |
| `cargo clippy --all-targets --release -- -D warnings` | Passed |
| `cargo build --release --target wasm32-unknown-unknown` | Passed |
| All nine wasm suites after each implementation snapshot | Passed; existing expected captures unchanged |
| Idle-skip differentials, padding PCM equality and RNG tests | Passed in the native release suites |
| Final source/artifact identity | Source hashes unchanged throughout the paired campaign; rebuilt release wasm byte-equal to the measured production artifact |

Production wasm SHA-256:

```
6d3ee910f6d769d673c991064e4f6d35d150242a3878cb044e830662cfa42b87
```

| Artifact | SHA-256 |
| --- | --- |
| Preserved round-two production | `fe6f105058cac844dcc673857f9b04e4c6cac7475646265dcde718c06a950dd2` |
| Preserved round-two benchmark | `3e3b84f8b238f905201ec165555da1bc3da0e2ecb58d8fb6f81be657644e69b2` |
| Final round-three benchmark | `cf7d92eb9e93f2442c0ef6fb190e229efd92a193ecb5476cc75af4be7639e310` |
| M15 production | `54e80ffe28ba76ac9045bb608333d4a220894e49d374193c93bdcaea95f5fe17` |
| M15 benchmark | `7fa81944a16bdba1867dd6ac92e4a20620af39331ec39de0c68857347b23fcda` |

[Reproduction and evidence guide](tests/fixtures/m16/round3/README.md),
[source/artifact/raw-log hashes](tests/fixtures/m16/round3/sha256.json),
[complete failing-gate CSV](tests/fixtures/m16/round3/failed-gates.csv),
[retained M15 distributions](tests/fixtures/m16/round3/retained.json),
[retained round-two distributions](tests/fixtures/m16/round3/retained-r2.json),
and [expanded paired distributions](tests/fixtures/m16/round3/paired-expanded.json)
are retained in `engine/`. Large artifacts, input blobs, complete uptime logs,
CPU profiles and validation logs are in
`$HOME/.cache/dub-techno-sep/tmp/m16/round3/`, with the final campaign in `final/`.
The former round-two production binary remains at `round2-production.wasm` in
that directory. No commit or state-changing git command was run.


## Round 4 — mid-song start cost

**PCM and frozen behavior are preserved. Performance acceptance remains unmet.**
This section supersedes earlier build results only for round-four performance;
rounds 1–3 above remain byte-for-byte unchanged. No timing threshold, callback
budget, voice/event limit, synchronous load protocol, coefficient refresh grid,
RNG schedule, or whole-strip idle eligibility rule was relaxed.

The final five-pair campaign passes **0/16 expanded launch-service cases in all five runs** and **47/47 retained relative audio gates against M15**. The complete inventory contains **75 failing gate rows**, with every failure and its load below. A faster median or diagnostic profile does not waive an ordinary callback peak.

Across the 47 retained audio workloads, the median of the individual R4/R3 paired ratios is 0.9904; the largest individual median ratio is 1.0147. The full distributions are in [retained-round3.json](tests/fixtures/m16/round4/retained-round3.json). This summary does not replace any per-workload gate.

### Changes and exactness

- Chase notes track occupied and pending slots. Flush visits pending notes;
  restoration sorts only nonempty groups, retaining `(time, channel)` order;
  cancellation clears only touched groups. Queue clearing returns live slots
  instead of rebuilding all 1,024 free entries. Serial order, overflow policy,
  group identities and future event deadlines are unchanged.
- Inheritance snapshots and restores visit changed slots. Row snapshots carry
  note/inheritance/command masks, so prefix replay, note scheduling and row
  command dispatch visit meaningful cells in ascending channel order. Empty and
  scheduling-only commands no longer invalidate unrelated control snapshots.
  Slide scans and resets visit touched controls.
- Default strip caches are prepared at initialization without advancing time.
  Control reset/settle and DSP history clearing visit touched strips; untouched
  defaults keep their exact fixed points and zero histories. Oversampling
  histories clear only used strips and detached residuals clear only written
  banks. Meter acknowledgement clears recorded peaks instead of idle capacity.
  Required LFO/RNG evolution and the 32-callback warmup/K-block budgets remain.
- Hidden preroll still calls the same `clock()` and `sample()` as ordinary audio.
  The whole-strip skip predicate is unchanged, including stationary width and
  width-Hz requirements. A new 64-channel oracle compares hidden preparation,
  restart, live writes, audible launch and late high-channel wake with the
  always-advance path at 48 and 96 kHz, with note chase both off and on.
- Pan square roots and SVF denominators are cached at their original control
  updates. SVF zero processing returns the original positive-zero result only
  for positive-zero histories and a finite positive denominator; it does not
  skip the strip's control clocks. A differential checks output and state bits
  against the original recurrence through signed zero, wake and decay.
- Stationary global controls retain their exact cached values. Writes, lanes,
  reset and settle invalidate them; moving controls execute the original f32
  recurrence. Master gain and output trim continue per sample, preserving the
  existing nonfinite-recovery boundary. An intermediate version failed direct
  fault injection and was rejected; the unchanged integration test now passes.
- Wasm lane powers omit redundant runtime domain checks after clamping the
  normalized input. Prepared bases are checked at compile time. The original
  exponent-dependent arithmetic and coefficients are unchanged; 33,554,432
  differential inputs plus exact endpoints match the toolchain's wasm `powf`.
- Edit decoding reuses a cell bank only after exact comparison of all twelve
  bytes under the same format version. A partial cell-validation failure
  invalidates the cache before writes. Local validated-row reuse also handles
  alternating rows. Changed bytes retain the original validation/error order;
  no hash, revision number or sampled comparison stands in for byte equality.
  Upload and validation still must read the larger N64 wire representation.

The render changes apply to active A16/A32 callbacks as well as hidden preroll.
The lane and maximum-blob service matrices below measure their effects without
changing those workloads or their gates.

### Validation and measurement

All retained implementation snapshots received native compatibility captures,
idle-skip/padding/RNG checks and all nine immutable wasm suites. Snapshot one's
native executables were isolated and rechecked after detecting a possible
shared-target rebuild race; its reconstructed production wasm is byte-equal to
the initially tested artifact. A rejected global-cache intermediate is retained
separately, including its nonfinite-recovery failure. No golden was regenerated.

Timing and profiling ran serially on CPU 7 with Node `--no-liftoff`. Retained
M15/candidate and round-three/candidate comparisons each use five adjacent,
alternating pairs. Expanded ordinary families and production launch service
also use five pairs. Uptime is logged before/after each workload. Original
warmups, callback bodies and limits are unchanged; no host-load/JIT/GC waiver
is applied. The independent launch-padding diagnostic uses the same final
harness for both production builds and verifies N16/N64 PCM equality in every
pair, plus matching round-three/round-four PCM hashes. It adds no acceptance
gate.

### Launch padding diagnostic

Identical A16 cells and 128 legacy lane targets; five alternating N16/N64 pairs. This is diagnostic, with no new gate. Values are medians of per-run peaks and the median paired difference. The launch callback includes the first 128 audible frames: those labels refer to the same callback, not separately timed work. Preparation is the maximum of prefix and initialization.

| Build | Chase / Hz / rows | Kind | N16 µs | N64 µs | Paired added µs | Load |
| --- | --- | --- | --- | --- | --- | --- |
| R3 | 0/48000/16 | edit/restart | 511.62 | 970.94 | 458.44 | 2.96–8.35 / 4.69–5.99 / 6.03–6.67 |
| R3 | 0/48000/16 | preparation | 782.33 | 770.26 | -22.49 | 2.96–8.35 / 4.69–5.99 / 6.03–6.67 |
| R3 | 0/48000/16 | hidden render | 1951.46 | 2050.99 | 140.85 | 2.96–8.35 / 4.69–5.99 / 6.03–6.67 |
| R3 | 0/48000/16 | launch / first audible render | 692.62 | 700.10 | 6.79 | 2.96–8.35 / 4.69–5.99 / 6.03–6.67 |
| R3 | 0/48000/32 | edit/restart | 489.59 | 961.81 | 472.22 | 2.96–8.35 / 4.69–5.94 / 6.03–6.65 |
| R3 | 0/48000/32 | preparation | 644.66 | 556.58 | 3.26 | 2.96–8.35 / 4.69–5.94 / 6.03–6.65 |
| R3 | 0/48000/32 | hidden render | 2249.13 | 2963.42 | 714.29 | 2.96–8.35 / 4.69–5.94 / 6.03–6.65 |
| R3 | 0/48000/32 | launch / first audible render | 691.61 | 729.98 | 40.49 | 2.96–8.35 / 4.69–5.94 / 6.03–6.65 |
| R3 | 0/96000/16 | edit/restart | 528.73 | 1004.70 | 471.76 | 3.04–8.35 / 4.70–5.94 / 6.04–6.65 |
| R3 | 0/96000/16 | preparation | 564.02 | 630.34 | 66.97 | 3.04–8.35 / 4.70–5.94 / 6.04–6.65 |
| R3 | 0/96000/16 | hidden render | 1509.37 | 1221.73 | 63.54 | 3.04–8.35 / 4.70–5.94 / 6.04–6.65 |
| R3 | 0/96000/16 | launch / first audible render | 706.98 | 716.48 | 13.67 | 3.04–8.35 / 4.70–5.94 / 6.04–6.65 |
| R3 | 0/96000/32 | edit/restart | 502.72 | 1003.57 | 510.26 | 2.96–8.08 / 4.69–5.99 / 6.03–6.67 |
| R3 | 0/96000/32 | preparation | 740.99 | 764.00 | 37.10 | 2.96–8.08 / 4.69–5.99 / 6.03–6.67 |
| R3 | 0/96000/32 | hidden render | 1576.40 | 2292.77 | 425.08 | 2.96–8.08 / 4.69–5.99 / 6.03–6.67 |
| R3 | 0/96000/32 | launch / first audible render | 706.87 | 718.07 | 23.55 | 2.96–8.08 / 4.69–5.99 / 6.03–6.67 |
| R3 | 1/48000/16 | edit/restart | 648.90 | 1151.73 | 503.05 | 3.34–7.51 / 4.62–5.87 / 5.96–6.60 |
| R3 | 1/48000/16 | preparation | 880.07 | 988.24 | 67.34 | 3.34–7.51 / 4.62–5.87 / 5.96–6.60 |
| R3 | 1/48000/16 | hidden render | 1956.80 | 2075.28 | -65.23 | 3.34–7.51 / 4.62–5.87 / 5.96–6.60 |
| R3 | 1/48000/16 | launch / first audible render | 695.54 | 708.79 | 10.32 | 3.34–7.51 / 4.62–5.87 / 5.96–6.60 |
| R3 | 1/48000/32 | edit/restart | 604.26 | 1122.47 | 518.00 | 3.34–7.55 / 4.59–5.87 / 5.94–6.60 |
| R3 | 1/48000/32 | preparation | 558.64 | 610.47 | 51.83 | 3.34–7.55 / 4.59–5.87 / 5.94–6.60 |
| R3 | 1/48000/32 | hidden render | 7004.60 | 2365.61 | -4878.53 | 3.34–7.55 / 4.59–5.87 / 5.94–6.60 |
| R3 | 1/48000/32 | launch / first audible render | 700.49 | 734.67 | 34.18 | 3.34–7.55 / 4.59–5.87 / 5.94–6.60 |
| R3 | 1/96000/16 | edit/restart | 663.21 | 1178.91 | 511.26 | 3.24–7.55 / 4.59–5.90 / 5.94–6.57 |
| R3 | 1/96000/16 | preparation | 645.67 | 932.87 | 78.03 | 3.24–7.55 / 4.59–5.90 / 5.94–6.57 |
| R3 | 1/96000/16 | hidden render | 1528.14 | 1575.03 | -29.50 | 3.24–7.55 / 4.59–5.90 / 5.94–6.57 |
| R3 | 1/96000/16 | launch / first audible render | 706.11 | 714.19 | 3.51 | 3.24–7.55 / 4.59–5.90 / 5.94–6.57 |
| R3 | 1/96000/32 | edit/restart | 621.82 | 1096.63 | 475.87 | 3.24–7.55 / 4.57–5.90 / 5.93–6.57 |
| R3 | 1/96000/32 | preparation | 571.94 | 591.55 | 9.63 | 3.24–7.55 / 4.57–5.90 / 5.93–6.57 |
| R3 | 1/96000/32 | hidden render | 1849.35 | 1788.79 | 144.53 | 3.24–7.55 / 4.57–5.90 / 5.93–6.57 |
| R3 | 1/96000/32 | launch / first audible render | 701.34 | 708.28 | 9.85 | 3.24–7.55 / 4.57–5.90 / 5.93–6.57 |
| R4 | 0/48000/16 | edit/restart | 373.56 | 541.87 | 167.87 | 3.19–7.48 / 4.45–5.93 / 5.83–6.63 |
| R4 | 0/48000/16 | preparation | 858.76 | 730.31 | -54.37 | 3.19–7.48 / 4.45–5.93 / 5.83–6.63 |
| R4 | 0/48000/16 | hidden render | 2277.82 | 2139.08 | -165.45 | 3.19–7.48 / 4.45–5.93 / 5.83–6.63 |
| R4 | 0/48000/16 | launch / first audible render | 751.84 | 696.77 | -55.07 | 3.19–7.48 / 4.45–5.93 / 5.83–6.63 |
| R4 | 0/48000/32 | edit/restart | 366.93 | 567.65 | 173.44 | 3.33–7.48 / 4.43–5.93 / 5.83–6.64 |
| R4 | 0/48000/32 | preparation | 716.75 | 533.01 | -125.97 | 3.33–7.48 / 4.43–5.93 / 5.83–6.64 |
| R4 | 0/48000/32 | hidden render | 2495.87 | 2280.58 | 1.37 | 3.33–7.48 / 4.43–5.93 / 5.83–6.64 |
| R4 | 0/48000/32 | launch / first audible render | 681.58 | 689.54 | 4.25 | 3.33–7.48 / 4.43–5.93 / 5.83–6.64 |
| R4 | 0/96000/16 | edit/restart | 410.66 | 548.62 | 151.39 | 3.33–7.78 / 4.43–5.93 / 5.84–6.64 |
| R4 | 0/96000/16 | preparation | 752.23 | 574.94 | -134.56 | 3.33–7.78 / 4.43–5.93 / 5.84–6.64 |
| R4 | 0/96000/16 | hidden render | 1535.84 | 1469.23 | -285.28 | 3.33–7.78 / 4.43–5.93 / 5.84–6.64 |
| R4 | 0/96000/16 | launch / first audible render | 782.67 | 700.89 | -81.78 | 3.33–7.78 / 4.43–5.93 / 5.84–6.64 |
| R4 | 0/96000/32 | edit/restart | 389.53 | 562.47 | 157.96 | 3.33–7.78 / 4.43–5.96 / 5.83–6.65 |
| R4 | 0/96000/32 | preparation | 757.38 | 582.95 | 33.48 | 3.33–7.78 / 4.43–5.96 / 5.83–6.65 |
| R4 | 0/96000/32 | hidden render | 2013.24 | 2198.62 | 731.82 | 3.33–7.78 / 4.43–5.96 / 5.83–6.65 |
| R4 | 0/96000/32 | launch / first audible render | 713.38 | 709.02 | -4.36 | 3.33–7.78 / 4.43–5.96 / 5.83–6.65 |
| R4 | 1/48000/16 | edit/restart | 721.70 | 697.36 | -33.12 | 3.34–8.24 / 4.49–5.85 / 5.88–6.50 |
| R4 | 1/48000/16 | preparation | 1110.96 | 872.83 | -214.55 | 3.34–8.24 / 4.49–5.85 / 5.88–6.50 |
| R4 | 1/48000/16 | hidden render | 2086.77 | 1997.96 | 201.91 | 3.34–8.24 / 4.49–5.85 / 5.88–6.50 |
| R4 | 1/48000/16 | launch / first audible render | 686.37 | 688.79 | 2.42 | 3.34–8.24 / 4.49–5.85 / 5.88–6.50 |
| R4 | 1/48000/32 | edit/restart | 491.77 | 693.86 | 207.93 | 3.34–8.24 / 4.49–5.85 / 5.87–6.50 |
| R4 | 1/48000/32 | preparation | 538.02 | 848.73 | 277.11 | 3.34–8.24 / 4.49–5.85 / 5.87–6.50 |
| R4 | 1/48000/32 | hidden render | 2224.29 | 2307.48 | 100.38 | 3.34–8.24 / 4.49–5.85 / 5.87–6.50 |
| R4 | 1/48000/32 | launch / first audible render | 696.70 | 739.23 | 42.53 | 3.34–8.24 / 4.49–5.85 / 5.87–6.50 |
| R4 | 1/96000/16 | edit/restart | 604.25 | 730.68 | 126.43 | 3.37–8.24 / 4.50–5.84 / 5.87–6.50 |
| R4 | 1/96000/16 | preparation | 853.19 | 851.41 | 5.29 | 3.37–8.24 / 4.50–5.84 / 5.87–6.50 |
| R4 | 1/96000/16 | hidden render | 1495.92 | 1533.79 | 320.22 | 3.37–8.24 / 4.50–5.84 / 5.87–6.50 |
| R4 | 1/96000/16 | launch / first audible render | 702.97 | 701.35 | -2.46 | 3.37–8.24 / 4.50–5.84 / 5.87–6.50 |
| R4 | 1/96000/32 | edit/restart | 523.41 | 720.75 | 210.54 | 3.34–7.82 / 4.46–5.84 / 5.85–6.47 |
| R4 | 1/96000/32 | preparation | 562.98 | 558.69 | -5.82 | 3.34–7.82 / 4.46–5.84 / 5.85–6.47 |
| R4 | 1/96000/32 | hidden render | 1970.15 | 1887.42 | -469.07 | 3.34–7.82 / 4.46–5.84 / 5.85–6.47 |
| R4 | 1/96000/32 | launch / first audible render | 696.27 | 712.77 | 13.90 | 3.34–7.82 / 4.46–5.84 / 5.85–6.47 |

### Launch-service gates

Original expanded fixture, complete callback peaks, five alternating production R3/R4 pairs. Every peak and failed run is retained.

| Busy / chase / Hz / rows | R3 median µs | R4 median µs | Paired ratio | R4 maximum µs | Limit µs | Passing runs | Load |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16/0/48000/16 | 2627.51 | 2758.09 | 1.0021 | 2923.50 | 2000 | 0/5 | 4.56–8.18 / 5.86–8.54 / 6.84–7.77 |
| 16/0/48000/32 | 2841.15 | 2810.06 | 0.9617 | 3623.59 | 2000 | 0/5 | 4.36–8.86 / 5.79–8.66 / 6.81–7.83 |
| 16/0/96000/16 | 1563.72 | 1695.05 | 1.0733 | 1808.46 | 1000 | 0/5 | 4.25–8.86 / 5.79–8.66 / 6.81–7.83 |
| 16/0/96000/32 | 3914.47 | 2321.10 | 0.7654 | 5431.00 | 1000 | 0/5 | 4.07–8.86 / 5.70–8.66 / 6.77–7.83 |
| 16/1/48000/16 | 2453.10 | 2682.37 | 1.0935 | 3420.00 | 2000 | 0/5 | 3.84–8.12 / 5.70–8.50 / 6.77–7.79 |
| 16/1/48000/32 | 3055.41 | 2773.46 | 0.9748 | 5917.99 | 2000 | 0/5 | 3.77–8.12 / 5.70–8.50 / 6.77–7.79 |
| 16/1/96000/16 | 1852.33 | 1783.76 | 0.9625 | 2118.74 | 1000 | 0/5 | 3.71–7.71 / 5.78–8.41 / 6.77–7.76 |
| 16/1/96000/32 | 2417.28 | 1948.25 | 0.5979 | 12787.74 | 1000 | 0/5 | 3.71–7.71 / 5.72–8.41 / 6.74–7.76 |
| 32/0/48000/16 | 2376.10 | 3459.19 | 1.4558 | 6343.39 | 2000 | 0/5 | 3.85–7.03 / 5.72–7.99 / 6.74–7.64 |
| 32/0/48000/32 | 2879.31 | 3094.36 | 1.0638 | 3404.07 | 2000 | 0/5 | 3.85–7.10 / 5.67–8.08 / 6.72–7.67 |
| 32/0/96000/16 | 1798.27 | 1673.96 | 1.0620 | 2569.05 | 1000 | 0/5 | 3.70–7.10 / 5.67–8.08 / 6.72–7.67 |
| 32/0/96000/32 | 2065.95 | 1923.66 | 1.0895 | 6935.99 | 1000 | 0/5 | 3.64–7.56 / 5.86–8.06 / 6.72–7.67 |
| 32/1/48000/16 | 2775.92 | 2727.83 | 1.0046 | 3107.11 | 2000 | 0/5 | 3.64–8.36 / 5.91–7.99 / 6.67–7.65 |
| 32/1/48000/32 | 2928.60 | 3092.52 | 1.0075 | 3235.05 | 2000 | 0/5 | 3.75–8.36 / 5.88–7.95 / 6.66–7.64 |
| 32/1/96000/16 | 1588.49 | 1759.43 | 1.0266 | 1778.04 | 1000 | 0/5 | 3.75–8.01 / 5.88–7.95 / 6.66–7.64 |
| 32/1/96000/32 | 1950.42 | 1850.77 | 0.9102 | 2867.62 | 1000 | 0/5 | 4.10–8.36 / 5.85–7.86 / 6.64–7.61 |

### Launch padding interpretation

**The main equal-start-cost target is not demonstrated.** The table below summarizes the range of the eight per-configuration median paired N64−N16 differences; it does not introduce a gate or discard outlying peaks.

| Callback kind | Smallest paired difference µs | Largest paired difference µs |
| --- | --- | --- |
| edit/restart | -33.12 | 210.54 |
| preparation | -214.55 | 277.11 |
| hidden render | -469.07 | 731.82 |
| launch / first audible render | -81.78 | 42.53 |

Edit/restart retains count-dependent upload and exact wire-byte validation, along with base-control comparisons. Row snapshot construction still reads declared cells before its sparse consumers run. The sparse chase, history, inheritance and status changes therefore do not justify claiming that every declared-count cost has been removed. Preparation and render peak differences are too dispersed to establish parity in this campaign. All of those results remain visible above.

### Exact callback replay profiles

Each pair restores the same pre-call state and callback ordinal for 1,000 repetitions. Snapshot copies are outside callback timers. These serial profiles are diagnostic; their medians do not replace gate peaks. Candidate-only profiles also retain each candidate traversal's own worst observed callback.

| Busy / Hz | Callback | R3 median µs | R4 median µs | Engine::sample self s, R3 / R4 | Lane evaluation self s, R3 / R4 |
| --- | --- | --- | --- | --- | --- |
| 16/48000 | 727 | 1947.63 | 1928.10 | 0.8473 / 0.8730 | 0.4383 / 0.4007 |
| 16/96000 | 1289 | 1038.70 | 995.59 | 0.4579 / 0.4302 | 0.2444 / 0.2058 |
| 32/48000 | 314 | 2220.85 | 2200.97 | 0.9984 / 0.9707 | 0.4563 / 0.4071 |
| 32/96000 | 953 | 1564.45 | 974.69 | 0.6963 / 0.4798 | 0.3021 / 0.2097 |

| R4 own worst / busy / Hz | Callback | Replay median µs | Engine::sample self s | Lane evaluation self s |
| --- | --- | --- | --- | --- |
| 16-48000 | 793 | 2028.13 | 0.8627 | 0.4086 |
| 16-96000 | 953 | 956.72 | 0.4396 | 0.1957 |
| 32-48000 | 368 | 2168.17 | 0.9750 | 0.4221 |
| 32-96000 | 953 | 975.95 | 0.4949 | 0.2071 |

The remaining named wasm work is concentrated in `Engine::sample`, lane evaluation, voice synthesis and their math calls. The exact cuts target cached pan/SVF terms, stationary global controls and redundant lane-domain checks. These profiles do not establish that the remaining A16/A32 render cost meets its callback deadline.

### Remaining lane and maximum-blob targets

| Workload | R3 median µs | R4 median µs | Paired ratio | R4 worst run µs | Load |
| --- | --- | --- | --- | --- | --- |
| lanes/A32/0/64/64/distinct | 1153.43 | 1124.04 | 0.9780 | 1158.58 | 5.25–8.61 / 6.29–7.01 / 6.83–7.12 |
| lanes/A32/2/64/64/distinct | 1167.60 | 1148.28 | 0.9835 | 1175.64 | 5.76–7.63 / 6.45–7.06 / 6.87–7.14 |
| service/96000/64/maximum/0/false | 1962.22 | 1704.45 | 0.8628 | 1768.63 | 9.58–10.49 / 7.85–8.49 / 7.33–7.61 |
| service/96000/64/maximum/0/true | 1499.03 | 1236.00 | 0.8245 | 1275.19 | 9.58–10.74 / 7.85–8.64 / 7.33–7.66 |

### Every remaining failing gate

Peaks are not discarded. Retained inherited exceptions remain failures in this inventory; their scope is unchanged. Rows aggregate repeated measurements of the same gate, using the largest failing value and the load envelope of those failures.

| Gate | Limit | Worst failure | Load 1 / 5 / 15 |
| --- | --- | --- | --- |
| empty/stopped | padding ≤2.524 µs | 4.354 | 9.09–10.20 / 8.38–8.57 / 7.59–7.64 |
| lanes/A16/2/64/64/distinct/meanUs | <950.000 µs | 952.904 | 8.31–8.31 / 7.14–7.14 / 7.17–7.17 |
| lanes/A32/0/0/64/distinct/meanUs | <950.000 µs | 1049.057 | 5.45–7.62 / 6.35–6.99 / 6.85–7.12 |
| lanes/A32/0/64/64/distinct/meanUs | <950.000 µs | 1158.580 | 5.45–8.61 / 6.35–7.01 / 6.85–7.12 |
| lanes/A32/0/64/64/identical/meanUs | <950.000 µs | 978.617 | 5.25–8.61 / 6.29–7.01 / 6.83–7.06 |
| lanes/A32/0/64/64/step/meanUs | <950.000 µs | 961.320 | 5.15–5.25 / 6.26–6.29 / 6.82–6.83 |
| lanes/A32/2/0/64/distinct/meanUs | <950.000 µs | 1050.544 | 5.22–7.63 / 6.25–7.06 / 6.81–7.14 |
| lanes/A32/2/64/64/distinct/meanUs | <950.000 µs | 1175.640 | 5.76–7.50 / 6.45–6.99 / 6.87–7.12 |
| lanes/A32/2/64/64/identical/meanUs | <950.000 µs | 1030.662 | 5.76–7.26 / 6.39–6.99 / 6.85–7.12 |
| lanes/A32/2/64/64/step/meanUs | <950.000 µs | 1018.201 | 5.98–7.00 / 6.39–6.94 / 6.85–7.10 |
| service/48000/16/maximum/0/false/peakUs | <2666.667 µs | 2797.444 | 11.09–11.09 / 8.58–8.58 / 7.62–7.62 |
| service/48000/16/maximum/0/true/peakUs | <2666.667 µs | 3010.614 | 8.92–8.92 / 7.59–7.59 / 7.24–7.24 |
| service/48000/16/invalid-final-record/0/false/peakUs | <2666.667 µs | 6539.166 | 10.12–10.12 / 8.11–8.11 / 7.44–7.44 |
| service/48000/64/small/0/false/peakUs | <2666.667 µs | 2708.865 | 8.38–8.38 / 7.52–7.52 / 7.22–7.22 |
| service/96000/64/maximum/0/false/peakUs | <1333.333 µs | 1768.627 | 9.58–10.49 / 7.85–8.49 / 7.33–7.61 |
| service/96000/64/small/0/false/peakUs | <1333.333 µs | 1715.406 | 9.58–10.74 / 7.85–8.64 / 7.33–7.66 |
| service/96000/64/invalid-final-record/0/false/peakUs | <1333.333 µs | 1498.757 | 9.58–10.74 / 7.85–8.64 / 7.33–7.66 |
| service/96000/64/invalid-final-record/1/false/peakUs | <1333.333 µs | 2483.055 | 9.23–10.74 / 7.77–8.64 / 7.31–7.66 |
| service/96000/64/count-change/0/false/peakUs | <1333.333 µs | 1448.067 | 9.23–11.09 / 7.77–8.64 / 7.31–7.66 |
| busy/A32/kick/2/1/steals/meanUs | <950.000 µs | 963.613 | 9.44–9.44 / 8.52–8.52 / 7.67–7.67 |
| busy/B32/kick/2/1/steals/meanUs | <950.000 µs | 974.923 | 10.46–10.46 / 8.87–8.87 / 7.81–7.81 |
| {'family': 'scheduled-prefix', 'busyCount': 16, 'song': 64, 'points': 512, 'chase': 1}/peakUs | <900.000 µs | 1196.338 | 8.72–9.39 / 8.69–8.83 / 7.79–7.84 |
| {'family': 'scheduled-prefix', 'busyCount': 16, 'song': 8, 'points': 4096, 'chase': 1}/peakUs | <900.000 µs | 1162.567 | 9.39–9.39 / 8.83–8.83 / 7.84–7.84 |
| {'family': 'scheduled-prefix', 'busyCount': 32, 'song': 64, 'points': 512, 'chase': 1}/peakUs | <900.000 µs | 1322.197 | 8.10–8.10 / 8.57–8.57 / 7.77–7.77 |
| {'family': 'scheduled-prefix', 'busyCount': 32, 'song': 64, 'points': 0, 'chase': 1}/peakUs | <900.000 µs | 1793.117 | 7.61–7.61 / 8.46–8.46 / 7.74–7.74 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 2923.504 | 4.56–8.06 / 5.92–8.50 / 6.84–7.77 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 3623.593 | 4.45–8.86 / 5.92–8.66 / 6.82–7.83 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1808.457 | 4.25–8.86 / 5.94–8.66 / 6.82–7.83 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 0, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 5431.000 | 4.07–8.86 / 5.91–8.66 / 6.77–7.83 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 3420.004 | 3.84–6.98 / 5.70–8.23 / 6.77–7.71 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 5917.988 | 3.77–6.98 / 5.70–8.23 / 6.77–7.71 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 2118.735 | 3.71–6.66 / 5.92–8.15 / 6.80–7.68 |
| {'family': 'launch-service', 'busyCount': 16, 'chase': 1, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 12787.744 | 3.71–7.03 / 5.83–8.15 / 6.79–7.68 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 6343.386 | 3.85–6.59 / 5.72–7.99 / 6.74–7.64 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 3404.073 | 3.85–7.10 / 5.67–8.08 / 6.72–7.67 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 2569.054 | 3.70–7.10 / 5.67–8.08 / 6.72–7.67 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 0, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 6935.986 | 3.64–7.10 / 5.86–8.06 / 6.72–7.67 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 48000, 'rows': 16}/peakUs | <2000.000 µs | 3107.113 | 4.19–7.56 / 5.91–7.95 / 6.67–7.64 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 48000, 'rows': 32}/peakUs | <2000.000 µs | 3235.053 | 4.10–7.56 / 5.88–7.95 / 6.66–7.64 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 96000, 'rows': 16}/peakUs | <1000.000 µs | 1778.036 | 4.10–7.19 / 5.88–7.95 / 6.66–7.64 |
| {'family': 'launch-service', 'busyCount': 32, 'chase': 1, 'sr': 96000, 'rows': 32}/peakUs | <1000.000 µs | 2867.624 | 4.10–8.36 / 5.85–7.85 / 6.64–7.61 |
| retained-cold/dense/cold=True/peakUs | <900.000 µs | 11980.236 | 7.32–7.61 / 8.38–8.46 / 7.72–7.74 |
| retained-cold/dense/cold=True/latencyMs | <100.000 ms | 123.636 | 7.32–7.61 / 8.38–8.46 / 7.72–7.74 |
| retained-cold/dense/cold=False/peakUs | <900.000 µs | 1066.708 | 7.32–7.32 / 8.38–8.38 / 7.72–7.72 |
| retained/m13-wasm/7/preroll/peakUs | <1000.000 µs | 1543.978 | 2.94–8.12 / 5.31–8.13 / 7.14–9.19 |
| retained/m13-wasm/16/preroll/peakUs | <1000.000 µs | 1284.708 | 4.48–7.91 / 5.60–7.86 / 7.04–9.07 |
| retained/m14-wasm/22/audio/meanUs | <950.000 µs | 1058.783 | 4.49–8.68 / 6.07–7.14 / 7.00–8.75 |
| retained/m14-wasm/26/audio/meanUs | <950.000 µs | 1450.538 | 3.95–8.95 / 5.97–7.12 / 7.02–8.73 |
| retained/m14-wasm/34/prefix/peakUs | <900.000 µs | 1788.696 | 3.97–9.66 / 5.87–7.01 / 7.00–8.68 |
| retained/m14-wasm/36/prefix/peakUs | <900.000 µs | 1541.587 | 3.97–9.66 / 5.87–6.96 / 7.00–8.65 |
| retained/m14-wasm/38/prefix/peakUs | <900.000 µs | 1616.466 | 3.97–9.76 / 5.87–6.96 / 7.06–8.65 |
| retained/m14-wasm/41/preroll/peakUs | <2000.000 µs | 3260.442 | 3.81–10.32 / 5.86–7.03 / 7.06–8.56 |
| retained/m14-wasm/43/preroll/peakUs | <1000.000 µs | 2938.553 | 3.67–10.46 / 5.79–7.28 / 7.04–8.57 |
| retained/m14-wasm/44/preroll/peakUs | <1000.000 µs | 6648.118 | 3.53–10.32 / 5.73–7.21 / 7.02–8.57 |
| retained/m14-wasm/69/service/servicePeakUs | <1333.333 µs | 1824.018 | 4.77–9.22 / 6.01–7.35 / 7.07–8.54 |
| retained/m14-wasm/72/service/servicePeakUs | <1333.333 µs | 1581.289 | 4.77–9.22 / 6.01–7.35 / 7.07–8.54 |
| retained/m14-wasm/76/service/servicePeakUs | <1333.333 µs | 1580.578 | 4.77–9.22 / 6.01–7.35 / 7.07–8.54 |
| retained/m13-wasm/17/preroll/peakUs | <1000.000 µs | 1608.796 | 4.48–9.24 / 5.60–7.16 / 7.04–8.43 |
| retained/m14-wasm/42/preroll/peakUs | <2000.000 µs | 6133.596 | 3.81–10.46 / 5.86–7.28 / 7.04–7.99 |
| retained/m13-wasm/8/preroll/peakUs | <1000.000 µs | 1429.038 | 2.94–8.09 / 5.31–6.80 / 7.14–7.88 |
| retained/m14-wasm/9/audio/meanUs | <950.000 µs | 1055.004 | 6.26–6.26 / 5.71–5.71 / 7.68–7.68 |
| retained/m14-wasm/10/audio/meanUs | <950.000 µs | 1121.842 | 5.13–6.26 / 5.71–6.28 / 6.99–7.68 |
| retained/m14-wasm/11/audio/meanUs | <950.000 µs | 981.012 | 6.72–6.72 / 5.82–5.82 / 7.70–7.70 |
| retained/m14-wasm/12/audio/meanUs | <950.000 µs | 1060.250 | 6.72–6.72 / 5.82–5.82 / 7.70–7.70 |
| retained/m14-wasm/16/audio/meanUs | <950.000 µs | 979.389 | 7.83–7.83 / 6.09–6.09 / 7.77–7.77 |
| retained/m14-wasm/17/audio/meanUs | <950.000 µs | 957.841 | 7.83–7.83 / 6.09–6.09 / 7.77–7.77 |
| retained/m14-wasm/18/audio/meanUs | <950.000 µs | 964.526 | 8.09–8.09 / 6.17–6.17 / 7.79–7.79 |
| retained/m14-wasm/23/audio/meanUs | <950.000 µs | 1027.534 | 8.58–8.58 / 6.33–6.33 / 7.82–7.82 |
| retained/m14-wasm/25/audio/meanUs | <950.000 µs | 1140.193 | 6.53–8.58 / 6.29–6.94 / 7.28–7.82 |
| retained/m14-wasm/24/audio/meanUs | <950.000 µs | 1039.466 | 6.00–8.95 / 6.51–7.13 / 7.04–7.75 |
| retained/m13-wasm/4/audio/meanUs | <950.000 µs | 953.049 | 3.96–3.96 / 5.95–5.95 / 7.44–7.44 |
| retained/m14-wasm/19/audio/meanUs | <950.000 µs | 972.504 | 4.94–4.94 / 5.87–5.87 / 7.28–7.28 |
| retained/m13-wasm/5/preroll/peakUs | <2000.000 µs | 6168.080 | 5.82–8.38 / 6.68–7.28 / 7.16–7.41 |
| retained/m13-wasm/6/preroll/peakUs | <2000.000 µs | 2068.817 | 8.38–8.38 / 7.28–7.28 / 7.41–7.41 |
| retained/m13-wasm/15/preroll/peakUs | <2000.000 µs | 2274.457 | 7.60–7.91 / 7.19–7.24 / 7.37–7.39 |

### Final validation and artifacts

| Check | Result |
| --- | --- |
| cargo test --release | 390 passed; zero failed |
| cargo clippy --all-targets --release -- -D warnings | Passed |
| Release wasm build | Passed; byte-equal to measured production |
| Immutable wasm suites / idle-skip / hidden preroll / padding / RNG | Passed; captures unchanged |
| Wasm lane powers | 33,554,432 differential inputs plus endpoints passed |

Production wasm SHA-256:

```
e6f118d986fcfaf5ec1b76be378a5499e6984a843981dfb4398ca1053ea503d8
```

[Reproduction guide](tests/fixtures/m16/round4/README.md), [hash manifest](tests/fixtures/m16/round4/sha256.json), [all failing gates](tests/fixtures/m16/round4/failed-gates.csv), [launch distributions](tests/fixtures/m16/round4/launch.json), and [serial profiles](tests/fixtures/m16/round4/profiles.json) are retained in `engine/`. Full artifacts and logs are under `$TMPDIR/m16/round4/final/`. No commit or state-changing git command was run.
