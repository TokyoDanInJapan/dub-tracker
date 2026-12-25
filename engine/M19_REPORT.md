# M19 — up to 64 instrument slots

M19 engine implementation and compatibility verification are complete. CPU measurements contain misses; CPU acceptance remains open pending the stated quiet-machine and coverage checks.

## Authority and changes

Read `../plan/pending/m19-64-instruments.md` §34.3, then the 29 November re-check in `M19_SPEC_REVIEW.md`, then the original review. The re-check takes precedence. Engine changes only; no commits or state-changing git commands.

No wire-layout, DSP, polyphony, ABI, status, upload-capacity or load-mode changes beyond the frozen M19 design. Two clarifications:

* The supplied generated codecs reject reserved parameter index 63. Accordingly there are **4032 valid instrument IDs and 64 rejected holes**, not 4096 successful round trips as the review says. All 4096 positions are tested. The contract is retained unchanged.
* The supplied Rust generator emitted `index + 1 >= INSTRUMENT_SLOTS`, which wraps for `u32::MAX` in release. The engine generated copy uses `index >= INSTRUMENT_SLOTS - 1` and tests the extreme argument. **The generator owner has mirrored this guard** in `scripts/gen-contract.ts`; parity passes on the resumed worktree. No contract value needs changing. This fixes out-of-domain rejection, not namespace allocation.

## Implementation acceptance

| Feature | Acceptance figure / evidence |
| --- | --- |
| Counts/header | v18 byte 15 accepts 1–64; 0/65/255 return -12. v1–17 retain reserved zero and effective M=16. Initial engine M=16, initial kinds unchanged. |
| Independent dimensions | Tested N=1/16/64 × M=1/15/16/17/31/32/33/63/64: 27 combinations; four truncation boundaries each (108 rejections), with valid reload after every rejection. |
| Layout | I=320+384N; H=I+256M; orders H+128; no padding to 16 records. Minimum 1868; maximum 3,859,780; spare upload bytes 334,524. Full inserts, instruments, chords and lane maxima tested. |
| Selectors | Cells 0..M, including note-off and instrument-only cells; default 1..M. Invalid finite default -7; nonfinite -6. Old defaults remain 1..16 despite metadata max 64. |
| Live/default/preview | Old live defaults clamp/round 1..16; v18 clamp/round 1..64 then ignore >M. NaN releases, infinity ignored. Previews reject above M before u32 narrowing; 0 inherits. |
| Cell cache | Key includes version and effective M; preserves all-12-byte comparison, repeated-row checks and partial-failure invalidation. Both banks, valid/rejected count changes and partial failures tested. |
| IDs | Low bank unchanged; high bank 12288–15359, stride 64, since 18. Index 63 rejected. Both banks remain excluded from live writes and both lane scopes, including zero-point lanes. TARGET_KEYS remains 6208. |
| Structural loads | N or M change requires replace=1; edit=0 rejects -12 before bank swap. Other modes -7. Same-count v17/v18 edits allowed. Rejection preserves active PCM/revision; replace clears voices/chase. |
| Voice/chase semantics | Birth-kind A→B→A and A→0→A, held voices/fades, queued high-slot new-kind reads with frozen song chords, chase preparing/restart/rejection/launch/replacement covered. |
| High-slot caches | High-slot pristine-start and membrane caches compared with uncached references; rotation through 64 slots compared with forced strip processing; high-slot chase compared with independent fresh-voice oracle. |
| Sample independence | Instrument 64 references sample slots 0 and 63; instrument replacement leaves sample readiness intact. |
| Fast paths | No instrument scans added to process; insert-free/modern dispatch unchanged. Optimized/forced-strip PCM checked for high slots with empty/populated inserts. |
| Neutral upgrade | v17→v18 M=16 changes only version and byte 15. Feature/control/edit/chase PCM comparison on native and wasm; retains inserts, song chords, new LFO and widthTopHz. |

`tests/m19.rs`, the M19 unit/oracle additions, `tests/m19-goldens.mjs`, and `tests/m19-gates.mjs` contain the focused checks. Existing M13–M18 expectations are untouched.

## Memory and initialization

Native and wasm both measure `sizeof(Option<Voice>)=1504`, `sizeof(Option<Patch>)=328`. Added caches: **288×1504 + 48×328 = 448,896 bytes**. Instrument records add **24,576 bytes across two banks**. Existing two-bank cells, 6208 targets, 1024 event storage, 32 primary voices and 32 fades do not grow.

Native `Engine` inline size is 100,648 bytes; `Song` 26,880. Wasm sizes are 94,640 and 26,048 respectively. The allocation example with a 4096-float sample pool measured **16,371,224 owned heap bytes**, and **zero allocations** over repeated load/play/high-slot preview/chase/process sequences after initialization. The wasm gates assert stable `memory.buffer` after initialization. Maximum caches remain preallocated and fallible; no eager DSP creation per instrument was introduced. Absent slots are guarded by M and fully decoded before becoming reachable.

## Compatibility provenance

Baseline source is archived HEAD **7d17eb072f3da142527a3190060f8737d3e41469**. The current working contract had already been generated for M19, so native capture used the archived M18 source and contract, never the changed working copy. Demo input generation imports archived HEAD web sources, never the concurrent working web tree.

| New baseline captures | Native source / commit | Wasm baseline |
| --- | --- | --- |
| Six full HEAD demos | Archived 7d17eb072f3da142527a3190060f8737d3e41469; engine and contract byte-identical to merged M18 306aa14dc49b388f32fb1172e17f137e2c47bd17 | Pinned M18 Round 2 0acc1830… |
| Four named v17 feature/control/edit/chase captures | Same archived real-M18 source, built in `$TMPDIR/m19/baseline-target` | Same pinned M18 Round 2 0acc1830… |

Existing M13–M18 references retain their original provenance and expected hashes. The new capture toolchain is Rust 1.99.1 / LLVM 23.1.1 and Node v26.12.0; source/input hashes are in `tests/fixtures/m19/{provenance,m18-source-audit,inputs}.json`.

Pinned M18 Round 2 production wasm: **0acc1830f44f8b4e6c5730dcb270211886f05bccb3bfc67ad03b24ba644b9379**, 631,673 bytes. Diagnostic baseline: **cb88b4ba12b724a3d8e401bff7ea75d18a5b620ecd7f467196a9a166270a05d4**; diagnostic numbers are not production measurements. M19 diagnostic candidate: **ce73066a98eb117bc283f637205a47fdbcc46dd273504ca68dcb9124da76b8ed**, 638,722 bytes (`$TMPDIR/m19/diagnostic-target/wasm32-unknown-unknown/release/dubtracker_engine.wasm`).

Before changing engine source, captured native and wasm PCM for all six full HEAD demos (Deep Station, Undertow, Low Drift, Halflight, Pale Harbour, Salt Lantern) and four named v17 feature captures. The first three feature captures share one combined insert/song-chord/LFO/width schedule; the fourth adds edit/chase operations. They are two distinct feature schedules, not four independent stimuli. Fixture construction initially failed on lanes pointing to empty inserts; those invalid candidates were corrected before capture and implementation. No expected PCM was derived from M19.

Large inputs, raw PCM, archived source, builds and timing evidence live under `$TMPDIR/m19`, with `TMPDIR=$HOME/.cache/dub-techno-sep/tmp`. Small manifests/hashes live under `tests/fixtures/m19`. Existing `tests/fixtures/m18` and earlier fixture expectations are unchanged.

## CPU method and limits

Pin timing to CPU 7; Node `--no-liftoff`; log uptime before and after runs. Five adjacent alternating pairs, per-workload median of paired ratios, no trimming or aggregate waiver. Retained timers and processing schedules are reused. New audio uses 100 warmup + 1000 measured 128-frame groups, with the separate 128×process(1) steal train. Service is 10+100; start traversal 10+10. Cold data remain in raw evidence.

Some retained runners keep historical role labels (`M15`/`M16`, `before`/`after`, or `m17`/`m18`). Their generated runner environment and completion manifests identify the actual artifacts: pinned M18 Round 2 versus M19, or M18 versus itself for A/A. The report and CSV columns use those actual roles.

Production wasm lacks diagnostic occupancy/strip/lane-count exports. Production adaptations remove only diagnostic reads/assertions; their fields are not measured occupancy. Separate diagnostic runs retain those assertions. **Eight retained kick-extreme cases require `dt_bench_preview_scaled`, absent from production; their exact schedule is run separately against the identified diagnostic baseline. No production acceptance is claimed for these eight.** Their stimulus is not replaced with unscaled previews.

Absolute limits: ordinary 48 kHz mean <950 µs; 96 kHz callback peak <1333.333 µs; preparation peak <900 µs and control launch <100 ms; preroll peak <2000/<1000 µs at 48/96 kHz; copy+decode/apply+next-process service peak <2666.667/<1333.333 µs. Absolute acceptance awaits a quiet-machine run. Measured misses remain misses; host load does not convert them into passes. Relative acceptance is per case ≤1.01.

M18's open results remain separate: 69/189 historical ordinary R2/M17 ratios failed; new audio 13/111 48 kHz and 4/12 96 kHz misses; service 4/24, prefix 6/12, preroll 8/8 misses. §27.5/§30.4/§33.6 exception scopes and the inherited M15/M17 quiet-machine, scheduled-chase, cross-product and hidden-upload checks are not closed by M19.

## Web integration

* Writer: version 18; byte 15 = array length M, 1–64; N independent. Write 4N insert records, then exactly M 256-byte instruments, then all 16 eight-byte song chords, then orders/alignment/cells/lanes. Extra records precede chords. v1–17 legacy writers/converters use fixed 16 and byte 15 zero.
* Neutral v17 upgrade: version and byte 15 only, M=16. Earlier versions still need existing migrations. Do not replay v17 LFO migrations or shift M18 `since:17` gates.
* New/preview songs default to 16 slots; appended slots are kind 0. Cell selectors are 0..M; defaults 1..M; preview 0 inherits and explicit slots stop at M. Instrument parameter index 0 is gain, not kind; index 63 is reserved.
* IDs: slots 1–16 use 1024+64×(slot−1)+index; slots 17–64 use 12288+64×(slot−17)+index. Re-encode stored IDs on a 17→16 boundary. Instruments gain no live/lane/macro permission; insert IDs and MIDI macro IDs remain unchanged.
* Track effective N and M in the bridge. Any count change requires replace; structural same-count reorder also requires replace by the app. Structural edits are blocked during playback/chase preparation. After rejected/unknown load state, force replacement. Ordinary same-slot parameter/type edits use edit mode and retain birth-kind behavior.
* Removal of slot k maps references above k down one; references equal to k fall back to resulting slot 1; zero stays inheritance. Apply to cells, ghosts, defaults and stored targets as one undoable edit; invalidate pending auditions; preserve sample slots. Explain fallback in the dialog.

## Final verification and measured tables

The completed fresh results and artifact hash appear below.


## Resumed-session audit

The host session stopped around 08:26. The original `$TMPDIR/m19/cargo-test.log` is **partial**, with 15 completed binaries and 317 passed tests; its last test binary is interrupted `m14_compat`. It is not a full-suite pass. Original logs, generated runners and observations are retained. The first restart wrote to `$TMPDIR/m19/resume-1`; interrupted observations are not pooled with fresh runs.

An explicit byte comparison on resume found **zero differences** between archived `baseline/engine/src/*.rs`, `Cargo.toml`, `Cargo.lock`, and `spec/contract.json` and **306aa14 (merged M18)**. The archive was made from HEAD 7d17eb0, whose only subsequent change was the M19 review. Its archived generated contract is v17, with 16 instrument slots. Native PCM captures came from that archived source via `baseline-target`, not the working tree's already-v18 contract. Wasm PCM captures used the SHA-verified 0acc1830… production binary. Thus neither baseline requires replacement; frozen expectations stay unchanged.

Existing test edits, individually: in **tests/m15.rs::bias_version_legacy_reserved_bytes_and_v14_validation** and **tests/m17.rs::versions_and_reserved_slots**, update the current-version metadata assertion from 17 to 18, and the explicitly enumerated accepted-version assertion from 1..=17 to 1..=18. These assertions describe the current generated contract, not historical audio. All legacy behavior checks, PCM expectations, hashes and thresholds are unchanged. The accepted-version assertions were still 17 in the interrupted run and were corrected on resume before full validation.

A second host interruption around 08:50 cut `resume-1` during retained pair 0; it has no completion marker. It is retained separately, and **resume-2 restarted all CPU families without pooling** before its later interruption. Heavy jobs now run serially under the 16 GiB/no-swap scope. M19-owned PCM comparisons use hashes or first-difference reporting; original M18/earlier harnesses are unchanged. The generator owner has mirrored the safe instrument-index guard and reports generated-file parity passing, closing the generator follow-up above.

### Herdr migration blocker — resolved before resume-3

The session was moved into Herdr after `resume-2` stopped during retained pair 3. `resume-2/campaign.log` is empty, its last driver entry is `m15-sub-wasm-3`, and there is no campaign completion marker. These observations remain separate and must not be pooled into a fresh campaign.

The moved session initially lacked write access to the required temporary root, so it could not start a fresh campaign. **This blocker is resolved.**

Write access was restored for the next resume. `/proc/self/cgroup` identifies `run-p3608965-i3598723.scope`, and creation of `$TMPDIR/m19/resume-3` succeeded. Resume-3 is the fresh serial campaign; prior interrupted observations are excluded. No `hc` operation is used in this resume.

After the fresh full 440-test suite passed, the allocation example invocation failed before measurement because its required fixture argument was omitted. The failed log is retained at `resume-3/memory-layout.log`. The corrected invocation uses the saved 64-instrument high-slot fixture and reruns the entire allocation check in `resume-3/validation-retry-1`; completed CPU families and the full test run are retained, with no partial observations pooled. The corrected allocation check passed with zero post-initialization allocations; the remaining validation completed successfully in `validation-resumed.log`.


## Completed verification

Fresh `cargo test --release`: **440 passed, zero failures**, across 36 reported test binaries/doc-test groups. `cargo clippy --all-targets --release -- -D warnings` and the release wasm build passed. Jobs used one build job and one test thread. Logs and explicit exit records are in `$TMPDIR/m19/resume-3/`. The original 317-test log was partial; it is not used as full-suite evidence.

All 55 retained M13–M18 captures and 10 new captures passed on each backend: **65/65 native and 65/65 wasm main captures**, without expectation changes. The six full HEAD demos and four named M18 v17 feature captures also matched their real-M18 references bit for bit on their respective backends. Neutral v17→v18 feature captures passed on native and wasm. The two retained M17 chased-start hashes, M18 wasm smoke checks, 21 transition/control oracles against pinned Round 2, and neutral-v17 demo checks passed. No PCM differences were found. This is same-backend compatibility, not a native-versus-wasm equality claim.

Release wasm: **632,901 bytes**, SHA-256 **`2d91905031d726e8f10a255f5030288c97477102586b83c1ef8c9b632abd1d83`**. Final build at `/home/thl/.cache/dub-techno-sep/tmp/m19/final-target/wasm32-unknown-unknown/release/dubtracker_engine.wasm`. Its hash exactly matches the production artifact used throughout the CPU campaign.

## CPU results — resume-3 only

Each ordinary row uses five adjacent alternating M19/M18 pairs. The table counts cases with a median paired ratio above 1.01; absolute columns count any measured individual miss (cases/runs), without trimming. Seven historical and one new declared stress cases retain descriptive ratios and peaks in the CSV and are excluded from ordinary acceptance. The eight scaled-preview cases and their A/A control use the identified diagnostic baseline because production lacks that export; their A/A is diagnostic M18 against itself, not production.

| Family | Cases (ordinary) | Relative misses | Absolute miss cases/runs | Worst median ratio | 1-min load | M18 A/A cases; ratio range; median range; load | 1% judgement |
| --- | --- | --- | --- | --- | --- | --- | --- |
| m13-wasm | 10 (10) | 5 | 4/5 | 1.05639 | 13.68–25.00 | 10; 0.80370–1.32984; 0.97349–1.07940; 7.14–17.72 | Too noisy to judge at 1% |
| m14-wasm | 25 (25) | 12 | 15/39 | 1.08174 | 14.05–26.13 | 25; 0.66934–1.22102; 0.97144–1.01658; 5.49–19.44 | Too noisy to judge at 1% |
| m15-sub-wasm | 4 (4) | 1 | 1/1 | 1.01756 | 14.05–22.87 | 4; 0.71594–1.03572; 0.99538–1.00154; 7.22–15.43 | See individual paired gates |
| expanded-empty | 9 (9) | 4 | 0/0 | 1.02698 | 18.79–23.54 | 1; 0.90549–1.00143; 0.98894–0.98894; 5.49–5.49 | Too noisy to judge at 1% |
| expanded-padding | 6 (6) | 0 | 2/3 | 1.00649 | 15.76–18.79 | 1; 0.99502–0.99990; 0.99804–0.99804; 5.29–5.49 | See individual paired gates |
| expanded-busy | 80 (80) | 18 | 53/82 | 1.20458 | 5.89–35.14 | 2; 0.97383–1.12251; 1.03683–1.03798; 4.85–5.29 | Too noisy to judge at 1% |
| expanded-lanes | 36 (36) | 12 | 19/47 | 1.09601 | 8.01–15.62 | 1; 0.78781–1.19684; 0.99409–0.99409; 4.87–5.99 | See individual paired gates |
| expanded-rows | 8 (4) | 1 | 4/13 | 1.28257 | 12.69–19.54 | 1; 0.93450–1.11333; 0.98140–0.98140; 5.99–7.30 | Too noisy to judge at 1% |
| expanded-tails | 2 (2) | 0 | 0/0 | 0.94636 | 14.74–17.80 | 1; 0.99688–1.27355; 1.05862–1.05862; 7.30–8.80 | Too noisy to judge at 1% |
| expanded-overload | 3 (0) | 0 | 0/0 | 1.00827 | 10.70–14.74 | 1; 0.95758–1.50867; 1.17140–1.17140; 8.80–11.17 | Too noisy to judge at 1% |
| m17 | 5 (5) | 3 | 3/15 | 1.02638 | 10.65–12.60 | 5; 0.78826–1.45069; 0.89453–1.10679; 10.68–15.60 | Too noisy to judge at 1% |
| m18-new | 124 (123) | 32 | 76/170 | 1.09856 | 5.32–41.20 | 13; 0.59421–1.35273; 0.96293–1.05659; 6.29–13.73 | Too noisy to judge at 1% |
| diagnostic-scaled | 8 (8) | 3 | 8/18 | 1.06704 | 49.12–90.32 | 8; 0.75711–1.19562; 0.93470–1.09616; 12.36–20.64 | Too noisy to judge at 1% |

All five ratios, means, peaks, loads and individual absolute-miss pair indices are in [cpu-audio.csv](tests/fixtures/m19/cpu-audio.csv); A/A observations are in [cpu-aa.csv](tests/fixtures/m19/cpu-aa.csv). Zero-based pair indices identify every miss. A/A intervals spanning more than the 1% gate make small differences inconclusive; they do not turn observed misses into passes. The family measurements remain insufficient for a blanket CPU acceptance claim.

### Retained focused production and service checks

| Family | Cases | Relative misses* | Absolute miss cases/runs | Worst ratio* | 1-min load | A/A cases; ratio range; median range; load |
| --- | --- | --- | --- | --- | --- | --- |
| focused | 6 | 0 | 0/0 | 1.00083 | 11.19–19.42 | 6; 0.87379–1.01668; 0.99708–1.00113; 5.25–6.54 |
| service | 24 | 4 | 5/21 | 1.06525 | 8.86–11.19 | 4; 0.73897–1.20374; 0.96179–1.05709; 5.25–5.47 |
| prefix | 12 | 5 | 12/60 | 2.77918 | 8.86–30.96 | 1; 0.71500–1.36505; 1.05276–1.05276; 5.28–5.41 |
| preroll | 8 | 3 | 8/40 | 5.20091 | 3.20–34.64 | 2; 0.12546–25.42035; 1.07915–2.17520; 4.46–8.41 |

*Focused uses mean ratios; original service uses mean, prefix/preroll use peak ratios. Service-family ratios are diagnostic comparisons, not a new relative acceptance requirement. The original absolute gates are unchanged. [cpu-retained-services.csv](tests/fixtures/m19/cpu-retained-services.csv) records every pair and miss. The focused runner retains M18’s 1,000 warmup/1,000 measured calls and 20-call interleaving; service/prefix/preroll retain 10+100/10+10.

| M19 family | Cases | Relative miss cases | Absolute miss cases | Correctness | 1-min load |
| --- | --- | --- | --- | --- | --- |
| padding | 112 | 49 | 56 | Exact PCM | 6.78–45.52 |
| starts | 24 | 16 | prefix 24; hidden 16; control launch 3 | Exact PCM | 3.34–49.12 |
| high | 32 | — | 29 | Exact repeated PCM | 21.12–31.29 |
| service | 36 | — | 18 | Expected load/status results | 22.62–24.81 |

The padding and start comparisons are too noisy to judge at 1%: their same-runner M18 A/A median ranges extend outside 0.99–1.01, as shown below. All observed misses remain recorded. High-slot repeated-M19 median ratios span 0.77005–1.24376; this is a variability check, not an M18-relative acceptance result.

The M19 zero-lane padding matrix is N=16/64 × empty/populated inserts × seven workloads × width=0/2 × oversampling=0/1: 112 cases, five pairs each, with exact PCM. The high-slot matrix has all eight kinds × insert state × oversampling: 32 cases, five repeated pairs rotating through slots 1–64. At N=16, the sub32-labelled row has 16 mono voices; the stab32 row uses eight triads plus eight single notes to reach 32. Diagnostic occupancy assertions verify those actual counts. Same-slot repeated PCM is exact; renumbered stochastic patches are not compared. Cold initial triggers and warmup observations remain in raw evidence. Starts cover N=16/64 × insert state × 48/96 kHz × 0/16/32 preroll rows, 16 busy channels, maximum cells/lanes, with exact launch PCM, callback counts and launch-frame indices.

M19 padding/start absolute misses include both M=16 and M=64 observations, identified by pair and M; relative gates remain M=64/M=16. Every M19 miss and load is recorded in [cpu-padding.csv](tests/fixtures/m19/cpu-padding.csv), [cpu-high.csv](tests/fixtures/m19/cpu-high.csv), [cpu-starts.csv](tests/fixtures/m19/cpu-starts.csv), and [cpu-service.csv](tests/fixtures/m19/cpu-service.csv). Service includes 18 variants at each sample rate (36 total), including both directions of count changes and invalid final records. Its CSV includes every measured sample index missing the callback deadline.

| M18 same-runner A/A family | Timer | Cases | Paired ratio range | Median ratio range | 1-min load |
| --- | --- | --- | --- | --- | --- |
| padding | meanUs | 4 | 0.51861–1.92794 | 0.95272–1.16186 | 8.11–57.86 |
| starts | meanUs | 4 | 0.80359–1.21245 | 0.93546–1.04812 | 4.10–59.10 |
| starts | totalPreparationCpuUs | 4 | 0.80359–1.21243 | 0.93544–1.04812 | 4.10–59.10 |
| starts | prefixMeanUs | 4 | 0.83539–1.29159 | 0.90938–1.08984 | 4.10–59.10 |
| starts | hiddenMeanUs | 4 | 0.80258–1.21188 | 0.93615–1.04771 | 4.10–59.10 |
| starts | wallMeanUs | 4 | 0.80357–1.21240 | 0.93536–1.04818 | 4.10–59.10 |

M18 A/A controls for padding and starts use byte-identical v17 M=16 inputs on both sides of the same runner. M18 cannot represent M=64, so these measure runner/timing variability, not a high-slot semantic comparison. Full A/A metrics are in [cpu-m19-aa.csv](tests/fixtures/m19/cpu-m19-aa.csv). High-slot repeated M19 timings are retained separately; there is no valid M18 64-slot A/A workload.

The retained channel-padding gate remains separate: 5/7 cases and 11 individual pairs exceeded min(25 µs, 5% of N16). [cpu-channel-padding.csv](tests/fixtures/m19/cpu-channel-padding.csv) records every delta and budget.

### Maximum-blob service components

| Hz | Layout | Bytes | Copy mean µs | Decode/apply mean µs | Next audio mean µs | Combined peak µs | Within measured peak limit | 1-min load |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 48000 | v17 | 3847492 | 59.98 | 286.29 | 1163.13 | 1971.91 | True | 24.07–24.07 |
| 48000 | v18-16 | 3847492 | 61.85 | 282.92 | 1154.66 | 1910.13 | True | 22.62–24.07 |
| 48000 | v18-64 | 3859780 | 64.76 | 378.34 | 1310.33 | 2272.63 | True | 22.62–22.62 |
| 96000 | v17 | 3847492 | 73.82 | 388.67 | 1739.01 | 7931.87 | False | 24.81–24.81 |
| 96000 | v18-16 | 3847492 | 67.89 | 342.15 | 1400.63 | 2416.17 | False | 24.81–24.81 |
| 96000 | v18-64 | 3859780 | 62.86 | 321.03 | 1161.06 | 2029.79 | False | 24.81–24.81 |

These component observations are sequential matched fixtures, not a five-pair estimate of added decode cost. The maximum full v18 payload is 3,859,780 bytes; v17 and v18 M=16 are 3,847,492 bytes. Padding’s 1% audio gate does not waive the synchronous service deadline.

At 48000 Hz, the observed extra 48-record decode/apply mean was 95.42 µs; combined mean increment 253.99 µs.

At 96000 Hz, the observed extra 48-record decode/apply mean was -21.11 µs; combined mean increment -265.72 µs.

### Measured audio misses

Every ordinary case with a relative or absolute miss is listed below. Bold ratios exceed 1.01. Pair indices are zero-based; diagnostic-scaled rows use diagnostic artifacts as explained above. The linked CSVs retain all five observations, including cases without misses.

| Family / workload | Median ratio | Worst mean µs | Peak µs | Absolute miss pairs | 1-min load |
| --- | --- | --- | --- | --- | --- |
| m13-wasm / {"kind": "audio", "on": 0, "voice": "kick"} | **1.02461** | 918.60 | 2473.87 | — | 14.99–23.16 |
| m13-wasm / {"kind": "audio", "on": 0, "voice": "sub"} | **1.01270** | 920.12 | 2820.94 | — | 14.99–22.65 |
| m13-wasm / {"kind": "audio", "on": 0, "voice": "ramp"} | **1.05639** | 1392.65 | 37997.08 | [2, 4] | 14.35–25.00 |
| m13-wasm / {"kind": "audio", "on": 0, "voice": "mixed"} | 1.00526 | 1100.81 | 1399.31 | [0] | 14.35–25.00 |
| m13-wasm / {"kind": "audio", "on": 0, "voice": "mixed-ramp"} | 1.00204 | 977.29 | 5190.21 | [4] | 14.35–25.00 |
| m13-wasm / {"kind": "audio", "on": 1, "voice": "kick"} | **1.01895** | 929.26 | 1134.96 | — | 13.68–25.00 |
| m13-wasm / {"kind": "audio", "on": 1, "voice": "sub"} | **1.02362** | 974.95 | 1234.65 | [2] | 13.68–24.60 |
| m14-wasm / {"family": "audio", "pattern": 0, "song": 0, "variant": "normal", "width": 0} | **1.01131** | 679.31 | 1686.72 | — | 14.05–24.50 |
| m14-wasm / {"family": "audio", "pattern": 8, "song": 8, "variant": "normal", "width": 0} | **1.01052** | 1017.99 | 11469.09 | [2] | 17.01–24.50 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "normal", "width": 0} | **1.07604** | 1527.67 | 29953.38 | [1, 2, 4] | 16.12–23.10 |
| m14-wasm / {"family": "audio", "mode": "step", "pattern": 64, "song": 64, "variant": "normal", "width": 0} | **1.02187** | 814.53 | 4381.69 | — | 15.47–23.97 |
| m14-wasm / {"family": "audio", "mode": "masked", "pattern": 64, "song": 64, "variant": "normal", "width": 0} | 0.98544 | 970.68 | 11176.39 | [0, 4] | 15.47–23.97 |
| m14-wasm / {"family": "audio", "oversampling": 0, "pattern": 64, "song": 64, "variant": "edits", "width": 1} | 0.98608 | 1089.18 | 2934.88 | [0, 4] | 15.47–23.97 |
| m14-wasm / {"family": "audio", "oversampling": 1, "pattern": 64, "song": 64, "variant": "edits", "width": 1} | **1.05525** | 1150.79 | 45001.14 | [2, 4] | 16.24–25.09 |
| m14-wasm / {"family": "audio", "oversampling": 0, "pattern": 64, "song": 64, "variant": "edits", "width": 2} | **1.02303** | 1007.35 | 4550.23 | [1, 4] | 15.42–25.09 |
| m14-wasm / {"family": "audio", "oversampling": 1, "pattern": 64, "song": 64, "variant": "edits", "width": 2} | **1.01608** | 1169.17 | 19108.18 | [2, 3, 4] | 15.42–26.13 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "steals", "voice": "kick", "width": 2} | **1.02896** | 1484.41 | 10756.53 | [0, 1, 2, 3, 4] | 17.23–26.13 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "normal", "voice": "mixed", "width": 2} | 0.98815 | 1183.17 | 57957.05 | [4] | 17.23–25.40 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "steals", "voice": "mixed", "width": 2} | **1.08174** | 1328.23 | 20743.56 | [0, 1, 2, 3, 4] | 17.31–25.40 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "normal", "voice": "stab", "width": 2} | 1.00923 | 1074.38 | 3732.38 | [2, 3, 4] | 16.53–25.40 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "steals", "voice": "stab", "width": 2} | **1.02217** | 1616.08 | 4488.16 | [0, 1, 2, 3, 4] | 16.53–23.84 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "normal", "voice": "membrane", "width": 2} | **1.02230** | 926.00 | 17860.52 | — | 16.53–23.84 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "steals", "voice": "membrane", "width": 2} | 0.94345 | 1245.85 | 19944.73 | [0, 1, 4] | 16.81–23.69 |
| m14-wasm / {"family": "width-release-tails-settled-zero", "oversampling": 1} | **1.03266** | 264.51 | 4711.48 | — | 16.81–23.69 |
| m14-wasm / {"family": "audio", "pattern": 64, "song": 64, "variant": "edits", "voice": "kick", "width": 1} | 0.96614 | 1009.42 | 2972.45 | [4] | 15.86–23.69 |
| m14-wasm / {"dense": true, "family": "audio", "pattern": 64, "song": 64, "turnover": true, "variant": "rows", "width": 2} | 0.99725 | 1064.74 | 3377.59 | [4] | 15.86–23.16 |
| m15-sub-wasm / {"family": "audio", "variant": "maximum"} | **1.01756** | 971.05 | 9032.38 | [3] | 14.92–22.87 |
| expanded-empty / empty/stopped/1 | **1.02698** | 88.73 | 956.28 | — | 19.30–22.86 |
| expanded-empty / empty/stopped/16 | **1.01094** | 81.83 | 408.37 | — | 19.30–22.86 |
| expanded-empty / empty/steady/1 | **1.01126** | 86.37 | 1347.57 | — | 19.30–22.86 |
| expanded-empty / empty/tails/64 | **1.01080** | 98.17 | 525.44 | — | 18.79–22.86 |
| expanded-padding / padding/true/16/A16 | 0.99782 | 1021.71 | 5231.30 | [3] | 15.94–18.57 |
| expanded-padding / padding/true/64/A16 | 1.00649 | 1015.87 | 5959.87 | [2, 3] | 15.94–18.57 |
| expanded-busy / busy/A32/kick/0/0/percussive | 1.00670 | 1473.83 | 28696.94 | [2] | 5.97–20.89 |
| expanded-busy / busy/A32/kick/0/0/steals | 0.94008 | 1328.17 | 16679.94 | [2] | 5.97–20.89 |
| expanded-busy / busy/A32/kick/0/1/percussive | **1.07220** | 1759.41 | 14251.98 | [2] | 5.89–20.89 |
| expanded-busy / busy/A32/kick/0/1/steals | 1.00305 | 1749.75 | 12455.02 | [1, 2, 3] | 5.89–19.54 |
| expanded-busy / busy/A32/kick/2/0/percussive | **1.04938** | 1298.54 | 20482.68 | [1, 2] | 5.89–19.54 |
| expanded-busy / busy/A32/kick/2/0/steals | **1.02156** | 1579.68 | 63625.67 | [1, 2, 4] | 6.03–19.54 |
| expanded-busy / busy/A32/kick/2/1/percussive | 1.00407 | 1598.00 | 26616.77 | [2] | 6.94–19.14 |
| expanded-busy / busy/A32/kick/2/1/steals | 0.99795 | 1416.02 | 16423.91 | [1, 2] | 7.19–21.13 |
| expanded-busy / busy/A32/sub/0/0/steady | **1.08567** | 1122.92 | 69385.63 | [2] | 7.19–21.13 |
| expanded-busy / busy/A32/sub/0/0/steals | 1.00322 | 1155.81 | 10083.18 | [1, 2] | 7.19–21.84 |
| expanded-busy / busy/A32/sub/0/1/steady | **1.07769** | 1506.02 | 33039.72 | [1, 2] | 7.41–21.85 |
| expanded-busy / busy/A32/sub/0/1/steals | 0.98326 | 1260.44 | 14347.12 | [1, 2] | 7.41–21.85 |
| expanded-busy / busy/A32/sub/2/0/steady | 1.00039 | 1171.82 | 21180.34 | [2] | 7.62–24.10 |
| expanded-busy / busy/A32/sub/2/0/steals | 1.00770 | 1540.89 | 19322.13 | [2] | 7.62–24.10 |
| expanded-busy / busy/A32/sub/2/1/steady | 0.99449 | 1138.89 | 27776.46 | [1, 2] | 7.89–24.18 |
| expanded-busy / busy/A32/sub/2/1/steals | 0.99504 | 1296.80 | 12835.79 | [1, 2] | 7.89–24.18 |
| expanded-busy / busy/A32/stab/0/0/steals | 0.99206 | 1017.45 | 5993.45 | [1, 2] | 9.02–25.20 |
| expanded-busy / busy/A32/stab/0/1/steals | 1.00186 | 1091.03 | 7517.00 | [2] | 9.26–23.83 |
| expanded-busy / busy/A32/stab/2/0/steals | **1.04231** | 1116.40 | 25327.52 | [1] | 9.26–23.92 |
| expanded-busy / busy/A32/stab/2/1/steals | 1.00756 | 1118.05 | 15284.43 | [1, 2] | 9.40–23.92 |
| expanded-busy / busy/A32/membrane/0/0/steals | **1.01261** | 1041.21 | 31792.96 | [2] | 9.78–22.89 |
| expanded-busy / busy/A32/membrane/0/1/percussive | **1.01662** | 950.79 | 8524.00 | [2] | 9.78–25.46 |
| expanded-busy / busy/A32/membrane/0/1/steals | **1.20458** | 1914.27 | 82341.45 | [1, 2, 4] | 9.78–27.18 |
| expanded-busy / busy/A32/membrane/2/0/percussive | 0.95486 | 1113.61 | 26820.14 | [2] | 9.78–27.18 |
| expanded-busy / busy/A32/membrane/2/0/steals | **1.01452** | 1508.96 | 15334.24 | [2] | 10.32–31.57 |
| expanded-busy / busy/A32/membrane/2/1/percussive | 0.98819 | 1504.53 | 69630.97 | [1, 2] | 9.97–31.57 |
| expanded-busy / busy/A32/mixed/0/0/steals | 0.99669 | 1118.16 | 15479.28 | [1, 2] | 9.97–29.07 |
| expanded-busy / busy/A32/mixed/0/1/percussive | 0.99084 | 1116.24 | 22433.62 | [1, 2] | 9.42–29.78 |
| expanded-busy / busy/A32/mixed/0/1/steals | **1.09498** | 1351.54 | 20082.64 | [1, 2] | 9.42–29.78 |
| expanded-busy / busy/A32/mixed/2/0/steals | 0.99496 | 1096.58 | 2875.51 | [1] | 8.90–28.84 |
| expanded-busy / busy/A32/mixed/2/1/percussive | 0.99897 | 1054.28 | 1431.23 | [1] | 8.90–28.84 |
| expanded-busy / busy/A32/mixed/2/1/steals | 0.99972 | 1857.85 | 22993.49 | [1, 2, 4] | 8.90–32.05 |
| expanded-busy / busy/B32/kick/0/0/percussive | **1.01714** | 1236.98 | 15080.66 | [2] | 8.43–32.05 |
| expanded-busy / busy/B32/kick/0/0/steals | 0.96857 | 1252.34 | 8603.94 | [2] | 8.43–31.49 |
| expanded-busy / busy/B32/kick/0/1/percussive | 1.00449 | 1175.32 | 9234.41 | [2] | 8.43–32.73 |
| expanded-busy / busy/B32/kick/0/1/steals | 1.00035 | 1284.50 | 15281.63 | [1, 2, 4] | 7.91–32.73 |
| expanded-busy / busy/B32/kick/2/0/steals | **1.01049** | 1128.86 | 7962.28 | [1, 2] | 7.91–32.51 |
| expanded-busy / busy/B32/kick/2/1/percussive | 1.00857 | 1268.08 | 17387.24 | [1, 2] | 7.44–32.95 |
| expanded-busy / busy/B32/kick/2/1/steals | 0.98644 | 1359.80 | 10262.12 | [1, 2, 3] | 7.44–32.95 |
| expanded-busy / busy/B32/sub/0/0/steals | 0.97664 | 1187.44 | 10426.12 | [2] | 7.16–34.32 |
| expanded-busy / busy/B32/sub/0/1/steals | 1.00828 | 1354.57 | 11110.23 | [1, 2] | 7.16–34.45 |
| expanded-busy / busy/B32/sub/2/0/steals | 0.99921 | 1133.83 | 7441.01 | [2] | 6.99–35.14 |
| expanded-busy / busy/B32/sub/2/1/steady | **1.02728** | 1008.38 | 8917.73 | [2] | 6.99–35.14 |
| expanded-busy / busy/B32/sub/2/1/steals | 0.93744 | 1275.76 | 5581.12 | [1, 2] | 6.75–34.40 |
| expanded-busy / busy/B32/stab/0/1/steals | **1.02029** | 827.63 | 1547.08 | — | 6.53–33.41 |
| expanded-busy / busy/B32/stab/2/1/steady | **1.04795** | 779.19 | 2831.45 | — | 6.33–31.14 |
| expanded-busy / busy/B32/stab/2/1/steals | 0.99734 | 1251.23 | 2165.99 | [1] | 6.33–29.28 |
| expanded-busy / busy/B32/membrane/0/0/percussive | **1.05896** | 792.41 | 3615.43 | — | 6.33–29.28 |
| expanded-busy / busy/B32/membrane/2/0/steals | 0.99548 | 1007.33 | 2484.45 | [1] | 6.05–27.98 |
| expanded-busy / busy/B32/membrane/2/1/steals | 1.00821 | 1094.29 | 14220.48 | [1] | 6.05–25.98 |
| expanded-busy / busy/B32/mixed/0/0/steals | 1.00859 | 1079.52 | 1799.99 | [1] | 5.96–25.98 |
| expanded-busy / busy/B32/mixed/0/1/percussive | **1.01226** | 1097.35 | 1421.30 | [1] | 5.96–24.14 |
| expanded-busy / busy/B32/mixed/0/1/steals | 0.98922 | 1184.29 | 2341.25 | [1] | 5.96–24.14 |
| expanded-busy / busy/B32/mixed/2/0/steals | 0.97936 | 1120.99 | 3069.21 | [1] | 5.97–22.44 |
| expanded-busy / busy/B32/mixed/2/1/percussive | 0.99785 | 1064.28 | 2354.69 | [1] | 5.97–22.44 |
| expanded-busy / busy/B32/mixed/2/1/steals | 0.99755 | 1303.60 | 1801.39 | [1] | 5.97–22.44 |
| expanded-lanes / lanes/A16/0/64/64/distinct | 0.99675 | 1331.97 | 5953.58 | [0, 3] | 9.54–13.65 |
| expanded-lanes / lanes/A16/0/64/64/identical | 0.99758 | 1088.23 | 9600.46 | [3] | 9.54–14.19 |
| expanded-lanes / lanes/A16/2/8/8/distinct | **1.07489** | 551.20 | 1029.02 | — | 9.56–15.62 |
| expanded-lanes / lanes/A16/2/0/64/distinct | 0.98640 | 1132.56 | 41454.38 | [1, 3] | 9.68–15.62 |
| expanded-lanes / lanes/A16/2/64/64/distinct | 1.00880 | 1429.86 | 1885.75 | [0, 3] | 9.30–15.57 |
| expanded-lanes / lanes/A16/2/64/64/identical | **1.02737** | 902.58 | 1128.14 | — | 9.30–15.57 |
| expanded-lanes / lanes/A16/2/64/64/masked | **1.01969** | 698.12 | 912.02 | — | 9.36–14.96 |
| expanded-lanes / lanes/A32/0/0/0/distinct | **1.09601** | 919.74 | 3007.47 | — | 9.36–14.96 |
| expanded-lanes / lanes/A32/0/8/8/distinct | **1.01024** | 1018.01 | 17020.31 | [2] | 8.77–14.57 |
| expanded-lanes / lanes/A32/0/64/0/distinct | **1.05040** | 1035.12 | 2148.43 | [2, 3] | 8.77–14.57 |
| expanded-lanes / lanes/A32/0/0/64/distinct | 0.99981 | 1116.98 | 2541.05 | [1, 2, 3, 4] | 8.77–14.20 |
| expanded-lanes / lanes/A32/0/64/64/distinct | 0.95773 | 1354.05 | 25631.93 | [0, 1, 2, 3, 4] | 8.77–15.22 |
| expanded-lanes / lanes/A32/0/64/64/identical | **1.03542** | 1217.41 | 1471.21 | [1, 2, 3] | 8.92–15.22 |
| expanded-lanes / lanes/A32/0/64/64/step | **1.01930** | 1280.20 | 7771.30 | [1, 2, 3] | 8.45–14.89 |
| expanded-lanes / lanes/A32/0/64/64/masked | 0.99625 | 1042.44 | 6966.27 | [3] | 8.45–15.14 |
| expanded-lanes / lanes/A32/2/8/8/distinct | **1.02416** | 1532.35 | 28512.08 | [2] | 8.01–15.14 |
| expanded-lanes / lanes/A32/2/64/0/distinct | 0.99099 | 1270.68 | 1383.86 | [1, 2] | 8.01–15.14 |
| expanded-lanes / lanes/A32/2/0/64/distinct | **1.01140** | 1254.67 | 1869.20 | [1, 2, 3, 4] | 8.01–14.32 |
| expanded-lanes / lanes/A32/2/64/64/distinct | **1.03657** | 1607.56 | 2717.73 | [0, 1, 2, 3, 4] | 8.01–14.32 |
| expanded-lanes / lanes/A32/2/64/64/identical | **1.02227** | 1329.49 | 1942.09 | [1, 2, 4] | 8.81–13.34 |
| expanded-lanes / lanes/A32/2/64/64/constant | 1.00824 | 950.01 | 2051.66 | [1] | 8.51–13.34 |
| expanded-lanes / lanes/A32/2/64/64/step | 0.98085 | 1413.15 | 24584.68 | [2, 4] | 8.51–13.34 |
| expanded-lanes / lanes/A32/2/64/64/masked | 0.99309 | 2609.56 | 26334.91 | [1, 2, 4] | 8.51–13.88 |
| expanded-rows / rows/1/0/false | **1.28257** | 2820.19 | 48859.05 | [0, 1, 2, 3] | 12.69–19.24 |
| expanded-rows / rows/1/0.45/false | 0.98264 | 1263.41 | 14579.13 | [0, 2, 3] | 13.43–19.24 |
| expanded-rows / rows/16/0/false | 0.85846 | 1599.98 | 16138.55 | [0, 1, 3] | 14.68–19.54 |
| expanded-rows / rows/16/0.45/false | 1.00011 | 1370.02 | 32404.34 | [0, 1, 3] | 15.75–19.26 |
| m17 / eqQ-4 | **1.02143** | 1091.24 | 1881.98 | [0, 1, 2, 3, 4] | 10.70–12.60 |
| m17 / eqQ-default | 0.99783 | 1085.41 | 3262.74 | [0, 1, 2, 3, 4] | 10.70–12.07 |
| m17 / eqQ-ramp | 1.00618 | 1110.09 | 9300.81 | [0, 1, 2, 3, 4] | 10.65–12.60 |
| m17 / toneDecay-0 | **1.02638** | 780.29 | 1165.62 | — | 10.65–12.60 |
| m17 / toneDecay-0.08 | **1.01736** | 908.36 | 6208.20 | — | 10.65–12.60 |
| m18-new / eq/16/A16/0/0 | **1.02611** | 490.08 | 8363.11 | — | 7.73–32.24 |
| m18-new / eq/16/A16/1/3/os0 | **1.01047** | 503.87 | 563.86 | — | 5.99–25.79 |
| m18-new / eq/16/A16/1/4 | **1.01391** | 534.69 | 903.85 | — | 7.73–32.94 |
| m18-new / eq/16/A16/4/0 | **1.01823** | 962.20 | 7322.28 | [2] | 7.73–32.94 |
| m18-new / eq/16/A16/4/4 | **1.03334** | 837.55 | 4401.66 | — | 7.59–30.94 |
| m18-new / eq/64/A32/0/0 | 0.98230 | 1328.31 | 79339.98 | [0, 2, 4] | 7.18–24.68 |
| m18-new / eq/64/A32/0/0/96k | **1.04832** | 2041.99 | 17472.86 | [0, 1, 2] | 5.82–26.65 |
| m18-new / eq/64/A32/0/0/os0 | 0.98870 | 958.23 | 13914.14 | [2] | 5.82–26.65 |
| m18-new / eq/64/A32/1/0 | 1.00353 | 1313.07 | 10275.89 | [2] | 6.93–24.68 |
| m18-new / eq/64/A32/1/0/96k | 0.98388 | 1061.10 | 9090.19 | [2] | 5.60–27.64 |
| m18-new / eq/64/A32/1/3 | 0.97157 | 1221.37 | 10524.66 | [2, 4] | 6.93–23.34 |
| m18-new / eq/64/A32/1/3/96k | 1.00456 | 3585.58 | 13217.71 | [2] | 5.60–30.55 |
| m18-new / eq/64/A32/1/3/os0 | 0.97217 | 1811.98 | 9063.28 | [2] | 5.55–32.99 |
| m18-new / eq/64/A32/1/4 | 1.00599 | 1101.68 | 2361.74 | [2] | 6.93–23.34 |
| m18-new / eq/64/A32/1/4/96k | 0.98273 | 1925.29 | 6716.19 | [2] | 5.55–35.31 |
| m18-new / eq/64/A32/1/4/os0 | 0.90748 | 1513.42 | 15327.61 | [0, 2] | 5.55–37.45 |
| m18-new / eq/64/A32/4/0 | 0.99899 | 1123.31 | 29123.90 | [0, 2, 4] | 6.77–23.34 |
| m18-new / eq/64/A32/4/0/96k | 0.93093 | 1435.41 | 11430.54 | [2] | 5.34–38.54 |
| m18-new / eq/64/A32/4/0/os0 | 1.00818 | 1244.21 | 10310.98 | [0, 2] | 5.34–38.54 |
| m18-new / eq/64/A32/4/3 | 0.99723 | 1904.97 | 12151.23 | [0, 1, 2, 3, 4] | 6.77–23.41 |
| m18-new / eq/64/A32/4/3/96k | 0.90327 | 1698.18 | 4168.12 | [2, 3, 4] | 5.32–40.18 |
| m18-new / eq/64/A32/4/3/os0 | **1.05669** | 1656.53 | 15574.35 | [0, 2, 3, 4] | 5.32–41.20 |
| m18-new / eq/64/A32/4/4 | 1.00891 | 1682.10 | 19224.22 | [0, 1, 2, 3, 4] | 6.77–25.53 |
| m18-new / eq/64/A32/4/4/96k | 0.91522 | 1862.34 | 4796.15 | [1, 2, 3, 4] | 5.32–41.20 |
| m18-new / eq/64/A32/4/4/os0 | **1.01207** | 1106.92 | 2452.79 | [2, 3, 4] | 5.32–41.19 |
| m18-new / eq/64/B16/0/0 | **1.06542** | 1744.26 | 20165.88 | [2] | 8.55–29.81 |
| m18-new / eq/64/B16/1/3 | **1.01196** | 1045.75 | 13999.09 | [2] | 8.19–29.81 |
| m18-new / eq/64/B16/1/4 | 0.97276 | 1337.74 | 8233.03 | [2] | 8.19–28.63 |
| m18-new / eq/64/B16/1/4/os0 | **1.03766** | 719.50 | 26347.92 | — | 5.90–23.88 |
| m18-new / eq/64/B16/4/0 | **1.01159** | 888.08 | 4255.41 | — | 8.19–28.63 |
| m18-new / eq/64/B16/4/3 | 0.99840 | 976.51 | 6047.09 | [2] | 8.19–28.63 |
| m18-new / eq/64/B16/4/3/os0 | **1.02389** | 652.93 | 22550.97 | — | 5.90–23.89 |
| m18-new / eq/64/B16/4/4 | 1.00334 | 985.03 | 15711.30 | [2] | 7.85–27.06 |
| m18-new / eq/64/B32/0/0 | 1.00245 | 1159.34 | 3211.21 | [2] | 8.33–23.96 |
| m18-new / eq/64/B32/0/0/os0 | 1.00195 | 1333.81 | 8119.67 | [1] | 5.49–37.19 |
| m18-new / eq/64/B32/1/0 | 1.00154 | 1323.09 | 7953.34 | [2] | 8.33–23.88 |
| m18-new / eq/64/B32/1/0/os0 | 0.99105 | 1018.27 | 30984.05 | [1] | 5.49–34.85 |
| m18-new / eq/64/B32/1/3 | 1.00095 | 1197.02 | 29360.07 | [2, 3] | 8.33–23.88 |
| m18-new / eq/64/B32/1/3/os0 | **1.03652** | 1187.04 | 9106.88 | [1] | 8.09–34.85 |
| m18-new / eq/64/B32/1/4 | 0.94921 | 1219.52 | 6182.20 | [2, 3] | 7.90–23.73 |
| m18-new / eq/64/B32/1/4/os0 | **1.01078** | 977.38 | 8409.34 | [1] | 8.09–35.59 |
| m18-new / eq/64/B32/4/0 | 1.00035 | 1358.87 | 9868.25 | [2, 3] | 7.90–23.59 |
| m18-new / eq/64/B32/4/0/os0 | 0.96516 | 1272.40 | 8019.32 | [1] | 8.59–35.59 |
| m18-new / eq/64/B32/4/3 | **1.06630** | 1725.08 | 17647.44 | [0, 1, 2, 3, 4] | 7.51–24.11 |
| m18-new / eq/64/B32/4/3/os0 | 1.00390 | 1391.92 | 13071.38 | [1, 2, 3, 4] | 8.59–35.59 |
| m18-new / eq/64/B32/4/4 | 0.99127 | 1633.03 | 19341.98 | [0, 1, 2, 3, 4] | 7.51–25.62 |
| m18-new / eq/64/B32/4/4/os0 | **1.02818** | 1246.34 | 11831.49 | [1, 2, 3, 4] | 8.15–34.18 |
| m18-new / lanes/16/A16/hz-q | **1.02306** | 1211.84 | 27231.43 | [0, 2, 3, 4] | 7.59–30.94 |
| m18-new / lanes/16/A16/mix-db | 0.99038 | 991.74 | 1388.81 | [2] | 7.59–30.39 |
| m18-new / lanes/16/A16/on-shape | **1.02358** | 664.94 | 2699.36 | — | 7.47–30.39 |
| m18-new / lanes/64/A32/hz-q | **1.09856** | 2378.59 | 15992.54 | [0, 1, 2, 3, 4] | 7.03–25.53 |
| m18-new / lanes/64/A32/mix-db | 0.97835 | 2058.38 | 16113.95 | [0, 1, 2, 3, 4] | 7.03–25.53 |
| m18-new / lanes/64/A32/on-shape | **1.01650** | 1714.78 | 14331.87 | [0, 2] | 7.35–23.96 |
| m18-new / lanes/64/B16/hz-q | 1.00515 | 1309.83 | 7225.20 | [0, 2, 3, 4] | 7.85–27.06 |
| m18-new / lanes/64/B16/mix-db | 0.99413 | 1490.49 | 12201.90 | [2] | 7.85–27.06 |
| m18-new / lanes/64/B16/on-shape | 0.98323 | 1141.07 | 14587.85 | [4] | 7.46–26.65 |
| m18-new / lanes/64/B32/hz-q | 0.99579 | 2441.79 | 23166.07 | [0, 1, 2, 3, 4] | 7.15–25.62 |
| m18-new / lanes/64/B32/mix-db | 0.99159 | 1532.42 | 11481.77 | [0, 1, 2, 3, 4] | 7.15–25.41 |
| m18-new / lanes/64/B32/on-shape | 0.98867 | 1096.93 | 9722.93 | [2] | 7.15–25.14 |
| m18-new / lfo/16/A16/4 | **1.01496** | 619.94 | 2764.91 | — | 7.47–29.80 |
| m18-new / lfo/64/A32/0 | 0.97017 | 1057.19 | 7240.66 | [0, 2] | 7.08–23.76 |
| m18-new / lfo/64/A32/0/96k | 0.99600 | 923.84 | 1442.22 | [2] | 5.53–37.29 |
| m18-new / lfo/64/A32/3 | **1.08260** | 1312.96 | 15649.63 | [0, 2] | 7.08–23.76 |
| m18-new / lfo/64/A32/4 | 0.94790 | 1185.39 | 17544.63 | [2] | 7.08–23.78 |
| m18-new / lfo/64/A32/5 | 0.99978 | 1136.44 | 15988.53 | [2] | 8.36–23.78 |
| m18-new / lfo/64/B16/3 | **1.01464** | 569.00 | 3113.69 | — | 7.46–25.00 |
| m18-new / lfo/64/B16/4 | **1.05090** | 581.81 | 6593.69 | — | 7.46–25.00 |
| m18-new / lfo/64/B16/5 | **1.03957** | 656.09 | 19928.24 | — | 7.18–25.00 |
| m18-new / lfo/64/B32/0 | 0.96682 | 1049.41 | 4742.86 | [2] | 6.81–25.44 |
| m18-new / lfo/64/B32/3 | 0.96387 | 961.98 | 1864.84 | [2] | 6.75–25.44 |
| m18-new / lfo/64/B32/4 | **1.01023** | 1127.74 | 9469.80 | [2] | 6.75–25.44 |
| m18-new / lfo/64/B32/5 | **1.03629** | 1580.65 | 36237.16 | [2] | 6.75–25.09 |
| m18-new / off/16/true | **1.01281** | 737.93 | 5465.74 | — | 6.53–27.29 |
| m18-new / tails/all64/1 | 0.98819 | 1646.83 | 23580.42 | [0, 1, 2, 3, 4] | 6.25–27.29 |
| m18-new / transitions/16/A16 | 0.97735 | 1001.26 | 12868.68 | [0] | 8.55–29.81 |
| m18-new / transitions/64/A32 | 0.95730 | 2356.14 | 17295.45 | [0, 1, 2, 3, 4] | 8.36–23.96 |
| m18-new / transitions/64/A32/96k | 0.99690 | 1722.00 | 2323.18 | [0, 1, 2, 3, 4] | 5.49–37.29 |
| m18-new / transitions/64/B16 | 1.00747 | 2389.62 | 23734.76 | [2, 3, 4] | 7.18–25.00 |
| m18-new / transitions/64/B32 | 0.98705 | 2138.80 | 7020.46 | [0, 1, 2, 3, 4] | 6.53–26.36 |
| m18-new / width/64/A32/1 | 0.98566 | 1185.20 | 53081.58 | [0, 2] | 7.35–23.96 |
| m18-new / width/64/A32/1/96k | 0.96050 | 1026.45 | 8548.83 | [0, 3, 4] | 5.37–39.41 |
| m18-new / width/64/A32/1/bypass | 1.00071 | 985.12 | 7089.30 | [3] | 5.37–41.19 |
| m18-new / width/64/A32/30 | **1.08888** | 1379.22 | 11200.83 | [0, 2] | 7.08–22.53 |
| m18-new / width/64/A32/30/96k | 0.97750 | 962.53 | 7978.48 | [2, 4] | 5.66–39.41 |
| m18-new / width/64/A32/30/bypass | 0.99353 | 969.75 | 17629.06 | [3] | 5.66–39.41 |
| m18-new / width/64/B16/30 | **1.02086** | 596.62 | 1756.09 | — | 7.46–26.65 |
| m18-new / width/64/B32/1 | 0.99814 | 1346.52 | 11448.06 | [2] | 6.81–25.14 |
| m18-new / width/64/B32/1/bypass | **1.03840** | 1044.55 | 3252.97 | [1, 2] | 8.15–34.18 |
| m18-new / width/64/B32/30 | 1.00407 | 1128.70 | 4405.41 | [2] | 6.81–25.04 |
| m18-new / width/64/B32/30/bypass | 0.99699 | 1083.95 | 3321.56 | [1, 4] | 8.15–32.24 |
| diagnostic-scaled / 0 | **1.06704** | 1373.70 | 15701.52 | [0, 1, 2] | 49.12–90.32 |
| diagnostic-scaled / 1 | 0.98866 | 1917.88 | 90693.86 | [0, 1, 2] | 49.12–90.32 |
| diagnostic-scaled / 2 | 0.99219 | 3722.23 | 140313.60 | [0, 1] | 53.83–86.55 |
| diagnostic-scaled / 3 | 1.00014 | 2506.46 | 68801.66 | [0, 1] | 52.72–86.98 |
| diagnostic-scaled / 4 | 1.00612 | 1346.30 | 36153.98 | [0, 1] | 52.72–86.98 |
| diagnostic-scaled / 5 | 0.98275 | 2317.93 | 109578.80 | [0, 1] | 52.72–87.94 |
| diagnostic-scaled / 6 | **1.01531** | 1962.37 | 54527.17 | [0, 1] | 49.54–88.43 |
| diagnostic-scaled / 7 | **1.01327** | 1394.26 | 13586.09 | [0, 1] | 49.54–88.43 |

### M19 padding misses

| Workload | Measured misses | 1-min load |
| --- | --- | --- |
| {"n":16,"inserts":false,"variant":"empty","width":0,"oversampling":1} | mean ratio 1.02410; absolute miss pairs []; peak 6145.22 µs | 8.72–36.26 |
| {"n":16,"inserts":false,"variant":"empty","width":2,"oversampling":1} | mean ratio 1.01205; absolute miss pairs []; peak 4308.13 µs | 8.72–36.26 |
| {"n":16,"inserts":false,"variant":"mixed","width":0,"oversampling":1} | mean ratio 1.08181; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; peak 26170.44 µs | 7.70–40.29 |
| {"n":16,"inserts":false,"variant":"mixed","width":2,"oversampling":0} | mean ratio 1.01413; absolute miss pairs [{"pair": 3, "m": 16}]; peak 23302.83 µs | 7.70–40.29 |
| {"n":16,"inserts":false,"variant":"mixed","width":2,"oversampling":1} | mean ratio 0.98169; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; peak 57279.91 µs | 7.70–41.14 |
| {"n":16,"inserts":false,"variant":"stab32","width":0,"oversampling":0} | mean ratio 0.99770; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; peak 24721.63 µs | 7.85–37.66 |
| {"n":16,"inserts":false,"variant":"stab32","width":0,"oversampling":1} | mean ratio 0.99039; absolute miss pairs [{"pair": 3, "m": 64}]; peak 25500.76 µs | 7.85–37.66 |
| {"n":16,"inserts":false,"variant":"stab32","width":2,"oversampling":0} | mean ratio 0.97535; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; peak 51979.29 µs | 7.85–38.49 |
| {"n":16,"inserts":false,"variant":"stab32","width":2,"oversampling":1} | mean ratio 0.97942; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; peak 23260.67 µs | 7.85–38.49 |
| {"n":16,"inserts":false,"variant":"steals","width":0,"oversampling":0} | mean ratio 1.04372; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; peak 30178.79 µs | 7.70–41.69 |
| {"n":16,"inserts":false,"variant":"steals","width":0,"oversampling":1} | mean ratio 1.01329; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; peak 94824.90 µs | 7.70–42.92 |
| {"n":16,"inserts":false,"variant":"steals","width":2,"oversampling":0} | mean ratio 1.02145; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; peak 43920.72 µs | 7.73–43.65 |
| {"n":16,"inserts":false,"variant":"steals","width":2,"oversampling":1} | mean ratio 0.99342; absolute miss pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 64}]; peak 58104.65 µs | 7.73–45.52 |
| {"n":16,"inserts":false,"variant":"stopped","width":2,"oversampling":0} | mean ratio 1.02007; absolute miss pairs []; peak 2132.75 µs | 8.72–36.26 |
| {"n":16,"inserts":false,"variant":"sub16","width":0,"oversampling":1} | mean ratio 1.01939; absolute miss pairs []; peak 33634.74 µs | 8.19–35.91 |
| {"n":16,"inserts":false,"variant":"sub16","width":2,"oversampling":0} | mean ratio 1.04728; absolute miss pairs []; peak 13664.97 µs | 8.19–35.91 |
| {"n":16,"inserts":false,"variant":"sub16","width":2,"oversampling":1} | mean ratio 1.02371; absolute miss pairs []; peak 19626.62 µs | 8.19–35.91 |
| {"n":16,"inserts":false,"variant":"sub32","width":0,"oversampling":0} | mean ratio 1.00609; absolute miss pairs [{"pair": 3, "m": 16}]; peak 65699.83 µs | 8.19–36.80 |
| {"n":16,"inserts":false,"variant":"sub32","width":0,"oversampling":1} | mean ratio 0.99164; absolute miss pairs [{"pair": 3, "m": 16}]; peak 35767.08 µs | 8.19–36.80 |
| {"n":16,"inserts":false,"variant":"sub32","width":2,"oversampling":0} | mean ratio 1.01540; absolute miss pairs []; peak 23352.53 µs | 8.19–37.46 |
| {"n":16,"inserts":true,"variant":"empty","width":0,"oversampling":1} | mean ratio 1.05573; absolute miss pairs []; peak 8892.37 µs | 7.27–44.76 |
| {"n":16,"inserts":true,"variant":"mixed","width":0,"oversampling":0} | mean ratio 1.03992; absolute miss pairs []; peak 12421.48 µs | 6.78–41.02 |
| {"n":16,"inserts":true,"variant":"mixed","width":2,"oversampling":0} | mean ratio 1.02311; absolute miss pairs [{"pair": 1, "m": 16}]; peak 78236.54 µs | 8.16–41.02 |
| {"n":16,"inserts":true,"variant":"stab32","width":0,"oversampling":0} | mean ratio 0.94597; absolute miss pairs [{"pair": 3, "m": 16}]; peak 38834.91 µs | 6.85–42.16 |
| {"n":16,"inserts":true,"variant":"stab32","width":0,"oversampling":1} | mean ratio 1.01607; absolute miss pairs [{"pair": 3, "m": 64}]; peak 39914.79 µs | 6.78–42.16 |
| {"n":16,"inserts":true,"variant":"steals","width":0,"oversampling":0} | mean ratio 1.01312; absolute miss pairs [{"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 4, "m": 64}]; peak 13012.45 µs | 8.16–38.22 |
| {"n":16,"inserts":true,"variant":"steals","width":0,"oversampling":1} | mean ratio 0.98542; absolute miss pairs [{"pair": 1, "m": 64}, {"pair": 1, "m": 16}]; peak 23032.35 µs | 8.14–38.22 |
| {"n":16,"inserts":true,"variant":"steals","width":2,"oversampling":0} | mean ratio 0.92871; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 3, "m": 16}, {"pair": 4, "m": 64}]; peak 23681.37 µs | 8.14–38.22 |
| {"n":16,"inserts":true,"variant":"steals","width":2,"oversampling":1} | mean ratio 0.98651; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 29314.08 µs | 8.14–35.48 |
| {"n":16,"inserts":true,"variant":"stopped","width":0,"oversampling":0} | mean ratio 1.03919; absolute miss pairs []; peak 21058.16 µs | 7.73–45.52 |
| {"n":16,"inserts":true,"variant":"stopped","width":0,"oversampling":1} | mean ratio 1.07708; absolute miss pairs []; peak 4597.74 µs | 7.27–45.52 |
| {"n":16,"inserts":true,"variant":"stopped","width":2,"oversampling":0} | mean ratio 1.02268; absolute miss pairs []; peak 5744.76 µs | 7.27–45.52 |
| {"n":16,"inserts":true,"variant":"sub16","width":0,"oversampling":0} | mean ratio 0.93968; absolute miss pairs [{"pair": 3, "m": 16}]; peak 55539.22 µs | 7.27–44.76 |
| {"n":16,"inserts":true,"variant":"sub16","width":2,"oversampling":0} | mean ratio 1.02230; absolute miss pairs []; peak 9868.41 µs | 7.27–43.25 |
| {"n":16,"inserts":true,"variant":"sub16","width":2,"oversampling":1} | mean ratio 1.01263; absolute miss pairs []; peak 4930.31 µs | 7.27–43.25 |
| {"n":16,"inserts":true,"variant":"sub32","width":0,"oversampling":0} | mean ratio 1.05652; absolute miss pairs []; peak 32461.93 µs | 6.85–43.25 |
| {"n":16,"inserts":true,"variant":"sub32","width":0,"oversampling":1} | mean ratio 1.13627; absolute miss pairs []; peak 12315.54 µs | 6.85–43.25 |
| {"n":64,"inserts":false,"variant":"empty","width":0,"oversampling":0} | mean ratio 1.01406; absolute miss pairs []; peak 3619.97 µs | 10.37–34.08 |
| {"n":64,"inserts":false,"variant":"empty","width":2,"oversampling":0} | mean ratio 1.05532; absolute miss pairs []; peak 6257.95 µs | 10.37–34.08 |
| {"n":64,"inserts":false,"variant":"mixed","width":0,"oversampling":0} | mean ratio 1.03139; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 39504.55 µs | 12.42–35.83 |
| {"n":64,"inserts":false,"variant":"mixed","width":0,"oversampling":1} | mean ratio 1.02901; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 39957.91 µs | 12.42–36.09 |
| {"n":64,"inserts":false,"variant":"mixed","width":2,"oversampling":0} | mean ratio 1.00963; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 23281.11 µs | 11.91–36.09 |
| {"n":64,"inserts":false,"variant":"mixed","width":2,"oversampling":1} | mean ratio 1.13217; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 51721.06 µs | 11.91–37.36 |
| {"n":64,"inserts":false,"variant":"stab32","width":0,"oversampling":0} | mean ratio 1.07639; absolute miss pairs [{"pair": 0, "m": 64}, {"pair": 4, "m": 16}]; peak 28258.91 µs | 12.00–33.17 |
| {"n":64,"inserts":false,"variant":"stab32","width":0,"oversampling":1} | mean ratio 0.95954; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}]; peak 20390.63 µs | 12.00–33.17 |
| {"n":64,"inserts":false,"variant":"stab32","width":2,"oversampling":0} | mean ratio 0.97836; absolute miss pairs [{"pair": 0, "m": 16}]; peak 13819.43 µs | 12.72–34.51 |
| {"n":64,"inserts":false,"variant":"stab32","width":2,"oversampling":1} | mean ratio 1.05474; absolute miss pairs [{"pair": 0, "m": 64}]; peak 17110.83 µs | 12.42–34.51 |
| {"n":64,"inserts":false,"variant":"steals","width":0,"oversampling":0} | mean ratio 1.09118; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 54686.72 µs | 11.91–37.36 |
| {"n":64,"inserts":false,"variant":"steals","width":0,"oversampling":1} | mean ratio 0.95896; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 75017.30 µs | 13.43–38.35 |
| {"n":64,"inserts":false,"variant":"steals","width":2,"oversampling":0} | mean ratio 0.99211; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 47907.73 µs | 13.43–38.57 |
| {"n":64,"inserts":false,"variant":"steals","width":2,"oversampling":1} | mean ratio 0.98421; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 41986.92 µs | 14.20–38.57 |
| {"n":64,"inserts":false,"variant":"sub16","width":0,"oversampling":0} | mean ratio 1.04913; absolute miss pairs []; peak 8529.43 µs | 11.11–34.08 |
| {"n":64,"inserts":false,"variant":"sub16","width":0,"oversampling":1} | mean ratio 1.00540; absolute miss pairs [{"pair": 4, "m": 16}]; peak 39736.51 µs | 11.11–34.08 |
| {"n":64,"inserts":false,"variant":"sub16","width":2,"oversampling":0} | mean ratio 1.05894; absolute miss pairs []; peak 7593.12 µs | 11.11–34.08 |
| {"n":64,"inserts":false,"variant":"sub16","width":2,"oversampling":1} | mean ratio 0.76731; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 4, "m": 16}]; peak 28539.04 µs | 10.78–33.75 |
| {"n":64,"inserts":false,"variant":"sub32","width":0,"oversampling":0} | mean ratio 0.98963; absolute miss pairs [{"pair": 0, "m": 64}, {"pair": 4, "m": 16}]; peak 17332.49 µs | 10.78–33.75 |
| {"n":64,"inserts":false,"variant":"sub32","width":0,"oversampling":1} | mean ratio 0.98163; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 31331.90 µs | 10.78–33.75 |
| {"n":64,"inserts":false,"variant":"sub32","width":2,"oversampling":0} | mean ratio 1.06855; absolute miss pairs [{"pair": 0, "m": 64}, {"pair": 3, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 26731.11 µs | 10.78–32.81 |
| {"n":64,"inserts":false,"variant":"sub32","width":2,"oversampling":1} | mean ratio 1.06990; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 36803.53 µs | 10.78–32.81 |
| {"n":64,"inserts":true,"variant":"empty","width":0,"oversampling":0} | mean ratio 1.03194; absolute miss pairs []; peak 231.49 µs | 15.15–35.72 |
| {"n":64,"inserts":true,"variant":"mixed","width":0,"oversampling":0} | mean ratio 1.04268; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 21525.31 µs | 16.62–34.38 |
| {"n":64,"inserts":true,"variant":"mixed","width":0,"oversampling":1} | mean ratio 1.01014; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}]; peak 12833.79 µs | 16.62–34.35 |
| {"n":64,"inserts":true,"variant":"mixed","width":2,"oversampling":0} | mean ratio 1.04804; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}]; peak 18978.60 µs | 16.62–34.36 |
| {"n":64,"inserts":true,"variant":"mixed","width":2,"oversampling":1} | mean ratio 0.92661; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 16}]; peak 132944.45 µs | 15.61–35.70 |
| {"n":64,"inserts":true,"variant":"stab32","width":0,"oversampling":0} | mean ratio 1.03096; absolute miss pairs [{"pair": 4, "m": 64}]; peak 52399.38 µs | 17.55–33.66 |
| {"n":64,"inserts":true,"variant":"stab32","width":0,"oversampling":1} | mean ratio 0.97593; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 28271.29 µs | 17.55–34.41 |
| {"n":64,"inserts":true,"variant":"stab32","width":2,"oversampling":0} | mean ratio 1.01141; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}]; peak 22179.35 µs | 17.55–34.41 |
| {"n":64,"inserts":true,"variant":"stab32","width":2,"oversampling":1} | mean ratio 0.97202; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 32641.67 µs | 17.55–34.38 |
| {"n":64,"inserts":true,"variant":"steals","width":0,"oversampling":0} | mean ratio 0.95931; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 26512.44 µs | 15.61–36.84 |
| {"n":64,"inserts":true,"variant":"steals","width":0,"oversampling":1} | mean ratio 0.99739; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 49028.91 µs | 14.84–37.50 |
| {"n":64,"inserts":true,"variant":"steals","width":2,"oversampling":0} | mean ratio 1.01379; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 37282.37 µs | 14.84–37.50 |
| {"n":64,"inserts":true,"variant":"steals","width":2,"oversampling":1} | mean ratio 0.98585; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 62911.09 µs | 14.21–36.97 |
| {"n":64,"inserts":true,"variant":"stopped","width":0,"oversampling":0} | mean ratio 1.04674; absolute miss pairs []; peak 3113.39 µs | 14.20–38.57 |
| {"n":64,"inserts":true,"variant":"sub16","width":0,"oversampling":0} | mean ratio 1.02201; absolute miss pairs []; peak 15942.04 µs | 15.15–35.72 |
| {"n":64,"inserts":true,"variant":"sub16","width":0,"oversampling":1} | mean ratio 1.05862; absolute miss pairs []; peak 14852.02 µs | 15.15–35.72 |
| {"n":64,"inserts":true,"variant":"sub16","width":2,"oversampling":0} | mean ratio 1.11522; absolute miss pairs []; peak 23667.76 µs | 15.15–35.72 |
| {"n":64,"inserts":true,"variant":"sub16","width":2,"oversampling":1} | mean ratio 0.99557; absolute miss pairs [{"pair": 2, "m": 16}]; peak 32514.80 µs | 17.30–35.72 |
| {"n":64,"inserts":true,"variant":"sub32","width":0,"oversampling":0} | mean ratio 1.02025; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 39232.92 µs | 17.30–34.22 |
| {"n":64,"inserts":true,"variant":"sub32","width":0,"oversampling":1} | mean ratio 0.88038; absolute miss pairs [{"pair": 0, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 50998.59 µs | 18.73–34.76 |
| {"n":64,"inserts":true,"variant":"sub32","width":2,"oversampling":0} | mean ratio 1.10999; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 29789.81 µs | 18.73–34.76 |
| {"n":64,"inserts":true,"variant":"sub32","width":2,"oversampling":1} | mean ratio 0.98215; absolute miss pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; peak 19368.72 µs | 18.73–34.76 |

### M19 starts misses

| Workload | Measured misses | 1-min load |
| --- | --- | --- |
| 16/false/48000/0 | CPU relative gate False; prefix pairs [{"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs []; control-launch pairs [{"pair": 4, "m": 64}]; prefix/hidden peaks 18583.91/0.00 µs | 5.08–39.82 |
| 16/false/48000/16 | CPU relative gate False; prefix pairs [{"pair": 0, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 8630.34/32098.41 µs | 4.70–40.38 |
| 16/false/48000/32 | CPU relative gate True; prefix pairs [{"pair": 0, "m": 16}, {"pair": 2, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 24156.84/72381.51 µs | 4.14–37.57 |
| 16/false/96000/0 | CPU relative gate False; prefix pairs [{"pair": 3, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs []; control-launch pairs []; prefix/hidden peaks 16152.35/0.00 µs | 4.14–30.76 |
| 16/false/96000/16 | CPU relative gate True; prefix pairs [{"pair": 0, "m": 64}, {"pair": 2, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 9110.03/83979.84 µs | 4.14–29.89 |
| 16/false/96000/32 | CPU relative gate False; prefix pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 2, "m": 16}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 9321.31/86973.69 µs | 3.98–27.93 |
| 16/true/48000/0 | CPU relative gate True; prefix pairs [{"pair": 1, "m": 16}, {"pair": 3, "m": 64}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs []; control-launch pairs []; prefix/hidden peaks 8108.51/0.00 µs | 5.60–22.84 |
| 16/true/48000/16 | CPU relative gate False; prefix pairs [{"pair": 0, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 12784.30/110617.23 µs | 5.35–22.84 |
| 16/true/48000/32 | CPU relative gate False; prefix pairs [{"pair": 0, "m": 16}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 15685.23/104581.73 µs | 4.31–24.00 |
| 16/true/96000/0 | CPU relative gate True; prefix pairs [{"pair": 0, "m": 16}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}]; hidden pairs []; control-launch pairs []; prefix/hidden peaks 6211.86/0.00 µs | 4.20–23.81 |
| 16/true/96000/16 | CPU relative gate False; prefix pairs [{"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 16455.03/86815.80 µs | 4.20–24.04 |
| 16/true/96000/32 | CPU relative gate True; prefix pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 38447.95/142817.87 µs | 4.12–30.92 |
| 64/false/48000/0 | CPU relative gate True; prefix pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; hidden pairs []; control-launch pairs [{"pair": 3, "m": 16}]; prefix/hidden peaks 17069.65/0.00 µs | 5.01–30.92 |
| 64/false/48000/16 | CPU relative gate True; prefix pairs [{"pair": 1, "m": 16}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 7173.72/49949.70 µs | 4.09–30.05 |
| 64/false/48000/32 | CPU relative gate False; prefix pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 7756.23/156867.02 µs | 3.95–39.59 |
| 64/false/96000/0 | CPU relative gate True; prefix pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs []; control-launch pairs []; prefix/hidden peaks 11124.06/0.00 µs | 3.95–37.80 |
| 64/false/96000/16 | CPU relative gate False; prefix pairs [{"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 55931.54/157039.37 µs | 3.93–37.80 |
| 64/false/96000/32 | CPU relative gate False; prefix pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 76022.57/148597.60 µs | 3.34–44.56 |
| 64/true/48000/0 | CPU relative gate False; prefix pairs [{"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs []; control-launch pairs []; prefix/hidden peaks 5742.63/0.00 µs | 3.34–44.56 |
| 64/true/48000/16 | CPU relative gate False; prefix pairs [{"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 7306.39/131228.48 µs | 4.41–44.56 |
| 64/true/48000/32 | CPU relative gate False; prefix pairs [{"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 10267.21/208215.14 µs | 4.04–42.42 |
| 64/true/96000/0 | CPU relative gate False; prefix pairs [{"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}]; hidden pairs []; control-launch pairs [{"pair": 2, "m": 64}]; prefix/hidden peaks 17392.77/0.00 µs | 7.03–36.58 |
| 64/true/96000/16 | CPU relative gate False; prefix pairs [{"pair": 1, "m": 64}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 7219.16/114300.89 µs | 4.44–36.38 |
| 64/true/96000/32 | CPU relative gate False; prefix pairs [{"pair": 0, "m": 64}, {"pair": 1, "m": 16}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; hidden pairs [{"pair": 0, "m": 16}, {"pair": 0, "m": 64}, {"pair": 1, "m": 64}, {"pair": 1, "m": 16}, {"pair": 2, "m": 16}, {"pair": 2, "m": 64}, {"pair": 3, "m": 64}, {"pair": 3, "m": 16}, {"pair": 4, "m": 16}, {"pair": 4, "m": 64}]; control-launch pairs []; prefix/hidden peaks 11817.24/231878.55 µs | 4.44–49.12 |

### M19 high misses

| Workload | Measured misses | 1-min load |
| --- | --- | --- |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":1,"oversampling":0} | 6/10 mean misses; worst mean 2023.42 µs; peak 30563.67 µs | 21.84–30.87 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":1,"oversampling":1} | 8/10 mean misses; worst mean 1918.88 µs; peak 37987.54 µs | 24.14–31.18 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":2,"oversampling":0} | 2/10 mean misses; worst mean 1137.57 µs; peak 11909.29 µs | 24.14–31.18 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":2,"oversampling":1} | 6/10 mean misses; worst mean 1582.90 µs; peak 23286.50 µs | 24.14–30.85 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":4,"oversampling":0} | 1/10 mean misses; worst mean 1072.11 µs; peak 70661.38 µs | 22.52–31.10 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":4,"oversampling":1} | 2/10 mean misses; worst mean 1422.66 µs; peak 23423.75 µs | 22.52–31.10 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":5,"oversampling":0} | 4/10 mean misses; worst mean 1613.92 µs; peak 41827.13 µs | 21.12–30.53 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":5,"oversampling":1} | 6/10 mean misses; worst mean 1360.09 µs; peak 28262.88 µs | 21.12–31.29 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":6,"oversampling":1} | 2/10 mean misses; worst mean 1250.95 µs; peak 34247.49 µs | 21.12–31.29 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":7,"oversampling":0} | 6/10 mean misses; worst mean 1657.44 µs; peak 45792.86 µs | 23.75–31.29 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":7,"oversampling":1} | 6/10 mean misses; worst mean 1515.72 µs; peak 89989.68 µs | 22.25–28.94 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":8,"oversampling":0} | 2/10 mean misses; worst mean 1082.84 µs; peak 33449.85 µs | 22.25–28.94 |
| {"n":64,"inserts":false,"variant":"rotate","width":2,"kind":8,"oversampling":1} | 4/10 mean misses; worst mean 1132.90 µs; peak 72958.49 µs | 22.25–28.94 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":1,"oversampling":0} | 4/10 mean misses; worst mean 1298.20 µs; peak 26308.71 µs | 22.25–28.94 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":1,"oversampling":1} | 5/10 mean misses; worst mean 2782.47 µs; peak 21518.79 µs | 25.85–27.90 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":2,"oversampling":0} | 2/10 mean misses; worst mean 1280.94 µs; peak 14893.53 µs | 25.86–27.54 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":2,"oversampling":1} | 3/10 mean misses; worst mean 4258.20 µs; peak 34613.32 µs | 24.46–26.94 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":3,"oversampling":0} | 2/10 mean misses; worst mean 1670.56 µs; peak 26294.62 µs | 24.46–28.90 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":3,"oversampling":1} | 1/10 mean misses; worst mean 2568.30 µs; peak 28564.73 µs | 24.46–30.59 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":4,"oversampling":0} | 3/10 mean misses; worst mean 2159.58 µs; peak 24118.84 µs | 24.46–30.59 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":4,"oversampling":1} | 2/10 mean misses; worst mean 2378.16 µs; peak 33138.49 µs | 22.74–30.62 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":5,"oversampling":0} | 4/10 mean misses; worst mean 2091.45 µs; peak 52838.05 µs | 22.74–31.13 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":5,"oversampling":1} | 5/10 mean misses; worst mean 1774.04 µs; peak 35910.12 µs | 22.74–31.13 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":6,"oversampling":0} | 3/10 mean misses; worst mean 1163.67 µs; peak 24775.62 µs | 22.74–30.80 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":6,"oversampling":1} | 3/10 mean misses; worst mean 1461.30 µs; peak 34331.03 µs | 21.56–30.80 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":7,"oversampling":0} | 4/10 mean misses; worst mean 1829.83 µs; peak 57396.33 µs | 21.56–30.74 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":7,"oversampling":1} | 4/10 mean misses; worst mean 3512.86 µs; peak 59292.78 µs | 21.56–30.74 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":8,"oversampling":0} | 2/10 mean misses; worst mean 1101.83 µs; peak 19127.36 µs | 21.56–29.88 |
| {"n":64,"inserts":true,"variant":"rotate","width":2,"kind":8,"oversampling":1} | 4/10 mean misses; worst mean 1631.14 µs; peak 26002.93 µs | 21.84–30.85 |

### M19 service misses

| Workload | Measured misses | 1-min load |
| --- | --- | --- |
| 48000/from1-edit | peak 2741.24 µs; 4/100 measured service operations miss | 22.62–24.81 |
| 96000/v17 | peak 7931.87 µs; 100/100 measured service operations miss | 24.81–24.81 |
| 96000/v18-16 | peak 2416.17 µs; 100/100 measured service operations miss | 24.81–24.81 |
| 96000/v18-64 | peak 2029.79 µs; 100/100 measured service operations miss | 24.81–24.81 |
| 96000/empty-extra | peak 2498.12 µs; 100/100 measured service operations miss | 24.81–24.81 |
| 96000/small-bank | peak 1479.07 µs; 8/100 measured service operations miss | 24.81–24.81 |
| 96000/last-instrument | peak 1859.44 µs; 30/100 measured service operations miss | 24.81–24.81 |
| 96000/last-param | peak 1712.26 µs; 20/100 measured service operations miss | 24.81–24.81 |
| 96000/last-chord | peak 1729.03 µs; 11/100 measured service operations miss | 24.81–24.81 |
| 96000/last-cell | peak 6681.20 µs; 84/100 measured service operations miss | 24.81–24.81 |
| 96000/last-lane | peak 2143.20 µs; 94/100 measured service operations miss | 24.81–24.81 |
| 96000/count16-edit | peak 4652.37 µs; 100/100 measured service operations miss | 24.81–24.81 |
| 96000/count16-replace | peak 3604.37 µs; 1/100 measured service operations miss | 24.81–23.71 |
| 96000/count1-edit | peak 2087.78 µs; 100/100 measured service operations miss | 23.71–23.71 |
| 96000/from16-edit | peak 2649.86 µs; 100/100 measured service operations miss | 23.71–23.71 |
| 96000/from16-replace | peak 3423.30 µs; 1/100 measured service operations miss | 23.71–23.71 |
| 96000/from1-edit | peak 5591.35 µs; 100/100 measured service operations miss | 23.71–23.71 |
| 96000/from1-replace | peak 3076.63 µs; 1/100 measured service operations miss | 23.71–23.71 |

### Retained focused/service/prefix/preroll misses

| Workload | Median ratio (service-family diagnostic) | Peak µs | Absolute miss pairs | 1-min load |
| --- | --- | --- | --- | --- |
| prefix/16/64/0/0 | 0.95517 | 4620.10 | [0, 1, 2, 3, 4] | 20.22–21.49 |
| prefix/16/64/0/1 | 1.04947 | 20015.16 | [0, 1, 2, 3, 4] | 21.49–24.65 |
| prefix/16/64/512/0 | 2.77918 | 25159.67 | [0, 1, 2, 3, 4] | 8.86–11.84 |
| prefix/16/64/512/1 | 0.46508 | 11740.26 | [0, 1, 2, 3, 4] | 11.84–16.85 |
| prefix/16/8/4096/0 | 0.99909 | 2997.77 | [0, 1, 2, 3, 4] | 16.85–19.02 |
| prefix/16/8/4096/1 | 1.00726 | 6554.66 | [0, 1, 2, 3, 4] | 19.02–20.22 |
| prefix/32/64/0/0 | 1.12279 | 13442.21 | [0, 1, 2, 3, 4] | 28.87–30.17 |
| prefix/32/64/0/1 | 0.99374 | 7913.72 | [0, 1, 2, 3, 4] | 30.17–30.96 |
| prefix/32/64/512/0 | 1.18835 | 13672.11 | [0, 1, 2, 3, 4] | 24.65–26.20 |
| prefix/32/64/512/1 | 0.58868 | 4371.94 | [0, 1, 2, 3, 4] | 26.20–27.79 |
| prefix/32/8/4096/0 | 0.46043 | 3245.32 | [0, 1, 2, 3, 4] | 27.72–27.91 |
| prefix/32/8/4096/1 | 1.30785 | 21926.12 | [0, 1, 2, 3, 4] | 27.91–28.87 |
| preroll/16/48000/16 | 0.63775 | 92938.27 | [0, 1, 2, 3, 4] | 14.44–34.64 |
| preroll/16/48000/32 | 1.00892 | 28467.67 | [0, 1, 2, 3, 4] | 3.63–14.44 |
| preroll/16/96000/16 | 0.89960 | 9519.29 | [0, 1, 2, 3, 4] | 3.57–5.07 |
| preroll/16/96000/32 | 1.03532 | 254745.97 | [0, 1, 2, 3, 4] | 3.37–6.39 |
| preroll/32/48000/16 | 1.03994 | 6249.17 | [0, 1, 2, 3, 4] | 5.08–6.39 |
| preroll/32/48000/32 | 5.20091 | 36850.12 | [0, 1, 2, 3, 4] | 3.47–5.08 |
| preroll/32/96000/16 | 0.99665 | 11105.70 | [0, 1, 2, 3, 4] | 3.20–11.20 |
| preroll/32/96000/32 | 0.18689 | 18230.89 | [0, 1, 2, 3, 4] | 5.28–34.54 |
| service/96000/1/maximum-small-maximum | 1.01875 | 6295.17 | [0] | 9.67–9.67 |
| service/96000/64/invalid-final | 0.96069 | 1783.24 | [0, 1, 2, 3, 4] | 8.86–9.20 |
| service/96000/64/maximum-small-maximum | 0.96865 | 2422.31 | [0, 1, 2, 3, 4] | 8.86–8.86 |
| service/96000/64/same-type | 1.01208 | 6202.73 | [0, 1, 2, 3, 4] | 9.20–9.22 |
| service/96000/64/type-edit | 0.95492 | 2495.04 | [0, 1, 2, 3, 4] | 9.20–9.20 |

### Retained channel-padding misses

| Workload | Miss pairs | Median delta µs | Median excess over budget µs | 1-min load |
| --- | --- | --- | --- | --- |
| empty/stopped/64 | [2] | -1.507 | -4.540 | 19.30–22.86 |
| empty/steady/64 | [1] | -1.795 | -4.974 | 19.30–23.54 |
| empty/tails/64 | [0, 1, 2] | 6.573 | 3.685 | 18.79–23.54 |
| padding/true/A16 | [2, 4] | 3.134 | -21.866 | 15.94–18.57 |
| padding/true/B16 | [0, 1, 2, 4] | 97.675 | 72.675 | 15.76–18.57 |

Total preparation CPU sums the measured initial request and callback costs. Wall-time ratios are diagnostic only. The frozen padding relative gates use CPU cost; wall/scheduled control-launch time retains the separate 100 ms absolute limit.

### Limits and remaining acceptance work

Absolute acceptance remains pending a quiet-machine run. All measured misses above remain misses. The A/A controls quantify variability and do not authorize a 1% waiver. Diagnostic occupancy/overflow/strip assertions ran separately; production results with absent diagnostic exports are never presented as measured occupancy.

Not run in this campaign: the separate full retained M16 prefix/preroll/service matrix; M19 audio padding with full lanes, post-tail silence, and separate kick/membrane percussive cross-products; the full inherited scheduled-chase/hidden-upload/sample-upload-interleaving matrices; every-sample edits and the full cache-parameter-edit timing matrix; the complete width/oversampling/lane cross-product at 96 kHz; high-bank free-rate/cutoff/pitch LFO and width-transition stress; all M19 default/explicit/inherited-note timing combinations; the full truncation/trailing-byte and identical-slot-64-under-M16 rejection timing matrix; M19 start-padding at 32 busy channels and all 8×4096/64×0 lane-point layouts. Functional high-slot/default/edit/chase tests and retained M18 prefix/preroll cases cover selected paths, not those full timing matrices. No new exception or acceptance threshold was introduced. Existing M18 CPU misses and pending checks remain open.

The initial CPU directory and resume-1/resume-2 interruptions are retained but excluded. The completed fresh CPU campaign, A/A controls, diagnostics and final validation all live under resume-3. Padding initially stopped before its first observation because Node reported an uptime spawn error despite status 0 and valid output. The harness now uses the retained runners’ status-0/stdout handling. Padding and all subsequent M19 gates/diagnostics restarted in rest-1; no partial padding data exist or are pooled. The eight previously completed audio/A/A families remain intact. campaign-layout.json identifies the result directories. Only compact tables, manifests and hashes are stored in engine; large inputs/PCM/builds/raw observations remain under the requested temporary root.
