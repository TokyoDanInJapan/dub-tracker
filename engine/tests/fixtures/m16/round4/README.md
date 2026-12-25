# M16 round 4 evidence

The production changes are confined to `engine/`. Earlier report sections and
all frozen PCM captures remain unchanged. This directory contains compact review
artifacts; binaries, fixture blobs, full callback records, profiles, source
archives, uptime and validation logs are under
`$HOME/.cache/dub-techno-sep/tmp/m16/round4/`.

The preserved round-three production SHA-256 is
`6d3ee910f6d769d673c991064e4f6d35d150242a3878cb044e830662cfa42b87`.
The round-three benchmark and the original M15 production/benchmark builds are
also retained and hashed in `sha256.json`.

## Reproduction

Run from `engine/`, with `TMPDIR=$HOME/.cache/dub-techno-sep/tmp`:

```sh
M16_RESULTS=$TMPDIR/m16/round4/check4 python3 tests/m16-r3-validate.py
bash tests/m16-r4-measure.sh
python3 tests/m16-r4-summary.py
cargo test --release
cargo clippy --all-targets --release -- -D warnings
cargo build --release --target wasm32-unknown-unknown
sha256sum target/wasm32-unknown-unknown/release/dubtracker_engine.wasm
```

The timing runner expects the preserved artifacts and archived M15 contract
already used by rounds 1–3. It runs one timing/profiling job at a time on CPU 7,
with Node `--no-liftoff`, five adjacent alternating pairs, the original workload
bodies, callback boundaries, warmups and limits. Every observed peak and failure
is retained with uptime. Raw historical `M15`/`M16` labels in the selectable
retained runner mean baseline/candidate; `retained-round3/` selects round three.

## Launch diagnostics

`tests/m16-r4-launch.mjs` uses the unmodified `runPrerollTests` for the ordinary
expanded launch-service gate. Its padding mode uses identical A16 cells and
identical 128 legacy lane targets at N16 and N64, alternating declaration size
and build order. It records per-kind peaks and hashes PCM after callback timers;
these extra observations are diagnostics, not a new gate. Matching N16/N64 PCM
hashes are asserted for every pair. Launch and the first audible 128 frames
belong to one callback, so their peak cannot be separated without changing the
frozen callback body. Preparation includes prefix and initialization; hidden
render is reported separately.

The final evidence audit also checks every matching round-three/round-four
launch-padding PCM hash, in addition to N16/N64 equality within each build.

`tests/m16-r4-profile.mjs` repeats a selected hidden callback from a copied
pre-call wasm-memory snapshot. Round three selects its worst observed callback;
the final candidate replays that same ordinal. Snapshot restoration occurs
outside the callback timer. These serial CPU profiles locate work; their timing
is never substituted for ordinary gate peaks. Initial profiles accidentally
used an ArrayBuffer view instead of a copy; the explicitly named
`invalid-profile-view-*` directories are excluded. The original diagnostic
padding campaign remains in `before/`; the final before/after table uses the
common final padding harness against both preserved production builds.

## Correctness records

`check1/`, `check2/`, and `check4/` retain production wasm and the nine immutable
wasm suites. Snapshot one was reconstructed byte-for-byte and its native tests
rerun from private executable copies in `recheck1/`, avoiding replacement of
queued binaries by a later Cargo build. `check1/padding-explicit.log` verifies
its padding tests against the explicitly selected first artifact. The padding
harness now honors `DT_WASM` rather than reading the shared build output.

The intermediate global cache in `check3/` failed the existing direct
nonfinite-injection test and was rejected. The corrected implementation keeps
master gain and output trim on the per-sample path; the unchanged integration
test passes. Final validation includes the full release suite, hidden-preroll
and ordinary idle-skip differentials, padded PCM, RNG tests, no-allocation
checks, and 33,554,432 wasm lane-power differential inputs plus exact endpoints.

`failed-gates.csv` inventories every final measured failing gate, including
inherited exceptions, with the load envelope of its failing runs. No failed
peak is discarded and no new exception or relaxed threshold is introduced.
`launch.json`, the two launch-padding JSON files, `profiles.json`,
`paired-expanded.json`, and `retained.json` preserve the compact distributions.
