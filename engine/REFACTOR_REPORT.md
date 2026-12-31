# Engine refactor

## Function lengths and responsibilities

The longest function in `src` fell from 585 lines (`Engine::sample_inner`) to 162 (`Voice::prepare`). I used the same measure as the brief, subtracting the first signature line number from the closing brace line number. The longest of the four requested functions now spans 77 lines.

| Function | Before | After | New file |
| --- | ---: | ---: | --- |
| `Engine::sample_inner` | 585 | 47 | `src/engine/render.rs` |
| `Voice::sample_with_pool` | 378 | 63 | `src/voice/synthesis.rs` |
| `Song::decode` | 387 | 53 | `src/song/decode.rs` |
| `Voices::trigger_inner` | 236 | 77 | `src/voice/trigger.rs` |

- The engine advances globals, beat position, LFO clocks and channel controls before rendering voices. Separate steps handle ducking, channel strips, effects returns, master processing, non-finite recovery and metering. The mixer borrows the existing voice buses. Its local `Mix` holds the same three stereo sums.
- Each voice advances its envelope, pitch and slide before playback or synthesis. Sampler playback still returns before the shared noise draw. Each synth has its own routine, followed by the existing gain and pan calculations.
- The decoder reads a local `Layout` and checks the lane offsets before writing records. Inserts, chords, song automation, tempo, mixer settings, instruments, orders, cells and pattern automation retain their validation order. Only then does the decoder publish the dimensions. The legacy parameter ranges now use the contract names for both endpoints.
- Triggering resolves chord members, maps slides, reuses held voices where eligible and reserves slots for the remaining notes. Separate helpers preserve steal tails, cache initial voices and membrane patches, and set up each new member.

I added no heap allocation, locks, dynamic dispatch or persistent engine fields. The wire format, ABI and generated contract are unchanged.

## Parameter names

I checked the index and key of each parameter against `spec/contract.json` and the corresponding constant in `src/contract.rs`. I also checked the eight instrument type IDs. The generated file is unchanged.

The voice, note chase and song code now uses the generated instrument IDs. Voice preparation and synthesis, noise and membrane synthesis use the common or instrument-specific parameter names. The mixer, effects, inserts and automation code use the global, channel and EQ names. The pitch envelope takes four named values in a fixed-size array. Numeric indices remain in the independent tests, whole-bank operations and arrays such as oscillator phases.

I found no suspect parameter index. In particular, the old lookup in `src/voice.rs:1126` was correct. The stab root uses `CHORD_LEVEL1` at 34. The other five members start at `CHORD_LEVEL2` at 26 and end at 30.

The generated contract has no type ID for an empty record. I added `Instrument::EMPTY_KIND` and `Insert::EMPTY_KIND` in `song.rs`, both zero. In `params.rs`, `CUTOFF_INDEX` converts the generated channel cutoff index to the `u32` required by the decoder match pattern.

## Verification method

I used the supplied pre-refactor wasm with SHA-256 `905f9e4eb673ea0624055c5b5c757a225840232f46a1faa0badc94ea53cbcf78`. I encoded the seven demos once with the web encoder and kept the blobs fixed throughout. A temporary Node harness used `DUB_WASM`, `findWasm` from `tools/render.ts` and the same `renderOffline` implementation as that tool. Each run covered the complete order list once plus the six-second tail. I compared SHA-256 digests of every block of up to 16,384 Float32 samples per channel, including the last partial blocks, before WAV conversion.

| Rate | Demos | Stereo frames per build | Channel blocks per build |
| --- | ---: | ---: | ---: |
| 44.1 kHz | 7 | 123,789,081 | 15,120 |
| 48 kHz | 7 | 134,736,413 | 16,454 |
| Total | 14 renders | 258,525,494 | 31,574 |

I ranked the demos by mean baseline foreground-thread CPU cost per frame across 16 evenly spaced order positions at 48 kHz. Undertow was heaviest. Low Drift and Night Ferry were within 1% of each other for second place, so I included both.

For each of these three demos and each build I used 40 paired trials at 48 kHz, alternating baseline first and candidate first. Node ran with `--no-liftoff`. After warming both modules, I started each pair at the same order, spread across the song, ran 125 lead-in blocks and timed 750 calls to `dt_process(128)` with `process.threadCpuUsage()`. Ratios are candidate divided by baseline. The timing table gives the median and the 25th to 75th percentiles. The acceptance limit was 1.02 for each median.

The original unoptimised build overflowed the default test thread stack in `engine::chase_tests::control_reference_points_are_bit_exact`. I used `RUST_MIN_STACK=16777216` and `CARGO_PROFILE_TEST_OPT_LEVEL=3` for the full suites, keeping debug assertions enabled. I ran `cargo test` by target so the long compatibility tests could run in parallel, including the library, every integration test binary and doctests. No tests, fixtures or goldens were edited.


## Timing results

Each row includes the changes from earlier accepted rows. Each cell gives the median ratio with the interquartile range in brackets.

| Build | Undertow | Low Drift | Night Ferry |
| --- | ---: | ---: | ---: |
| Named parameters | 0.9897 (0.9831–0.9975) | 0.9996 (0.9904–1.0090) | 1.0032 (0.9961–1.0101) |
| First mixer split, rejected | 1.0198 (1.0142–1.0292) | 1.0156 (1.0099–1.0220) | 1.0262 (1.0124–1.0364) |
| Revised mixer | 0.9805 (0.9611–1.0059) | 0.9915 (0.9744–1.0182) | 0.9890 (0.9619–1.0047) |
| Voice synthesis | 0.9794 (0.9718–0.9859) | 1.0128 (1.0028–1.0249) | 0.9838 (0.9757–0.9900) |
| Song decoder | 0.9763 (0.9496–0.9929) | 0.9744 (0.9449–0.9869) | 0.9769 (0.9545–1.0196) |
| Triggering, final | 0.9812 (0.9710–0.9917) | 0.9842 (0.9757–0.9914) | 1.0047 (0.9772–1.0261) |

The first mixer split exceeded the limit on Night Ferry. I dropped that version after the timing check and applied `#[inline(always)]` to `advance_channel_params`, `process_strip` and `mix_returns`. The revised build passed on all three demos. No other new inline annotations were needed. The machine was busy, so the small differences within the spread should be treated cautiously.

## ABI and memory checks

All five accepted builds matched the baseline's 23 exports by name and kind, zero imports and ABI version 6. In a fresh instance at 48 kHz with an empty sample pool, linear memory was 2,228,224 bytes before initialisation and 18,808,832 bytes afterwards. The upload, left output, right output and status addresses were identical across builds at 10,730,704, 18,675,072, 18,675,584 and 18,676,096 respectively.

A final scan found one remaining channel metadata lookup in `src/width.rs`. I verified index 26 against `widthTopHz` and replaced it with `channel::WIDTH_TOP_HZ` before the final native suite. The rebuilt release wasm was byte-for-byte identical to the one used in the final comparison.

## Verification results

I completed each row before starting the next split. Every suite ran 451 tests across 37 targets, with zero failures, ignored tests or filtered tests. The renders cover Deep Station, Undertow, Low Drift, Halflight, Pale Harbour, Salt Lantern and Night Ferry. Each build matched the baseline in every block of both channels.

| Stage | Wasm SHA-256 prefix | Tests passed | Clippy warnings | Exact renders | Different blocks |
| --- | --- | ---: | ---: | ---: | ---: |
| Named parameters | `199284d5455a` | 451 | 0 | 14/14 | 0 |
| Revised mixer | `a112429b9a9f` | 451 | 0 | 14/14 | 0 |
| Voice synthesis | `441c4c08db58` | 451 | 0 | 14/14 | 0 |
| Song decoder | `7c725fe30ad9` | 451 | 0 | 14/14 | 0 |
| Triggering, final | `a9aca60bc61b` | 451 | 0 | 14/14 | 0 |

The final `cargo fmt --check`, `cargo clippy --all-targets` and `git diff --check` passed. The release file is `engine/target/wasm32-unknown-unknown/release/dubtracker_engine.wasm`. Its SHA-256 is `a9aca60bc61b574947ccefcb23caa23f071fe21348ba52e805115fa364752b64`.

All four requested splits are in place. I left the changes uncommitted and did not run the quiet-machine campaigns or copy the wasm to the web application.
