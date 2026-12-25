# M16 round 3 evidence

See the appended Round 3 section of `engine/M16_REPORT.md` for results and
acceptance status. Rounds 1 and 2 and their captures are unchanged.

Raw evidence lives at `$HOME/.cache/dub-techno-sep/tmp/m16/round3/`; the measured
final build and complete final runs are in `final/`. Large wasm files, input
blobs, CPU profiles, source archives and complete logs stay there.

The preserved round-two production wasm is `round2-production.wasm`, SHA-256
`fe6f105058cac844dcc673857f9b04e4c6cac7475646265dcde718c06a950dd2`.
Its matching diagnostic benchmark is `round2-benchmark.wasm`, SHA-256
`3e3b84f8b238f905201ec165555da1bc3da0e2ecb58d8fb6f81be657644e69b2`.
M15 production and benchmark artifacts are unchanged in the parent `m16/`.

## Reproduction

Run from `engine/` with `TMPDIR=$HOME/.cache/dub-techno-sep/tmp`.
`tests/m16-r3-measure.sh` selects the preserved artifacts explicitly and runs
all measurements serially on CPU 7 with Node `--no-liftoff`. It retains nonzero
gate exits and logs uptime. No original workload body, warmup count, timing
boundary, threshold or golden capture is changed.

- `m16-r3-retained.py` uses the original retained runner, with a selectable
  baseline and separate output directory. Both M15 and round-two comparisons
  have five adjacent alternating pairs. Historical JSON engine labels M15/M16
  mean baseline/candidate in the `retained-r2/` output; artifact hashes identify
  the actual builds.
- `m16-r2-expanded.mjs` retains the original expanded workload bodies, with
  five alternating round-two/final pairs for lanes, rows, tails and service.
- `m16-r3-decode.mjs` measures five alternating production ABI load pairs
  against both M15 and round two. It includes historical versions, maximum
  lanes without duck, and duck lanes in both scopes.
- `m16-r3-launch.mjs` runs five alternating production comparisons of the
  original complete launch-service callbacks. All sixteen cases and every
  peak are retained, including first-use wasm compilation.
- `m16-r3-components.mjs` keeps the original maximum-blob component boundaries
  and compares the preserved round-two/final diagnostic builds.
- `m16-r3-preroll-components.mjs` is diagnostic only. It splits edit/restart at
  ABI calls, uses the existing `target/m14-r4-clock.node` thread-clock addon,
  and logs V8 wasm compilation with the runner's trace flags. It does not
  replace the original gate harness or add a warmup to it.

Use `M16_R3_DIR=$TMPDIR/m16/round3/final python3 tests/m16-r3-summary.py` to
regenerate the tables and failure inventory. Both retained campaigns contribute
candidate absolute failures; the M15 campaign defines the frozen relative gate.

`m16-r3-validate.py` runs every native release test executable and the nine wasm
suites for a source snapshot. `m16-r3-goldens.py` uses unique temporary adapters
for the three older wasm loaders, without changing their capture expectations.
The final conventional checks are also run:

```
cargo test --release
cargo clippy --all-targets --release -- -D warnings
cargo build --release --target wasm32-unknown-unknown
sha256sum target/wasm32-unknown-unknown/release/dubtracker_engine.wasm
```

After the measurement script finishes, `m16-r3-lane-profiles.sh` records the
32-busy/128-distinct-exponential-lane workload serially for both builds.
`m16-r3-attribution.py` summarizes those profiles, the repeated edit/stab
profiles and the five production ABI/wasm-compilation traces.
`m16-r3-overview.py` extracts the targeted before/after tables.
`m16-r3-evidence.py` checks snapshot validation, pair counts, source stability
and artifact identity, then writes the source/artifact/raw-evidence SHA manifest.
`m16-r3-finish-evidence.sh` waits for measurement completion before running
these steps; it never overlaps profiling with the ordinary measurements.
