# M16 round 2 evidence

`M16_REPORT.md`, under “Round 2”, is the result and acceptance record. Round-one
fixtures and manifests in the parent directory remain unchanged.

The authoritative raw directory for this round is
`$HOME/.cache/dub-techno-sep/tmp/m16/round2/strict-final/`. Earlier experiments are
preserved in its parent; they are not substituted for final-build measurements.
Large wasm files, CPU profiles, V8 traces, build outputs and complete logs remain
under that temporary directory.

- `retained.json`: all five adjacent M15/final paired distributions, including
  preparation, preroll and service metrics.
- `paired-expanded.json`: all five round-one/final paired distributions for
  lanes, rows, tails and service.
- `expanded.csv`: final expanded metrics, failures and load. Complete records,
  occupancy and input hashes are in the raw directory’s `expanded.json`.
- `failed-gates.csv`: remaining gate failures, with limits and load envelopes.
- `trace-summary.json`: callback/GC/JIT correlation for the retained preroll
  diagnostic. Full events and callbacks remain in the raw directory.
- `sha256.json`: source, artifact and evidence hashes. The source manifest
  distinguishes the production wasm from benchmark-only instrumentation.

## Reproduction

Run from `engine/`. Keep timing jobs serial. The recorded host used CPU 7;
`tests/m16-r2-final-measure.sh` deliberately pins there. Set `TMPDIR` to
`$HOME/.cache/dub-techno-sep/tmp` and `M16_R2_DIR` to a fresh directory beneath
`$TMPDIR/m16/round2`, populated with `before.wasm` (round-one benchmark),
`after.wasm` (final benchmark) and `original-decoder.wasm` (diagnostic decoder
isolation build). The runner also uses the preserved M15 benchmark and contract
at `$TMPDIR/m16/m15-bench.wasm` and `$TMPDIR/m16/baseline/spec/contract.json`.

`tests/m16-r2-expanded.py` generates the paired harness from the unchanged
`tests/m16-gates.mjs` workload bodies. `tests/m16-r2-retained.py` invokes the
unchanged retained runner with its summary destination redirected away from
round-one metadata. Run `bash tests/m16-r2-final-measure.sh`, capturing stdout and
stderr as `measure-progress.log`. Nonzero gate exits are retained as evidence;
inspect each log for assertion or harness errors as well as deadline misses.

The original-decoder diagnostic uses final render/apply code with the round-one
`src/song.rs`, and exposes the same benchmark-only decode/apply exports. It is
not the before build in the normal synchronous service gate. The trace diagnostic
uses the unchanged `scripts/m14-r4-clock.c` addon, compiled to
`target/m14-r4-clock.node`, to measure thread CPU time and context switches.

With `TMPDIR` and `M16_R2_DIR` set, `python3 tests/m16-r2-summary.py` and
`python3 tests/m16-r2-trace-summary.py` summarize all records without dropping
failed runs or outliers. They require the completed raw matrix. After the main
runner, run `bash tests/m16-r2-trace-m13.sh` serially, capturing its stdout and
stderr as `m13-trace-progress.log`; it investigates the additional M13 stall
observed during this round with five alternating M15/final diagnostic pairs.
The supplementary remaining-stab profiles run `tests/m16-r2-stab-profile.mjs`
serially for M15 and final, using the same CPU pinning and `--cpu-prof`; they
are attribution evidence, not replacements for the five-pair acceptance data.

For correctness, build the release production wasm and run
`tests/m16-r2-goldens.py` with `DT_WASM` pointing at that exact artifact and
`M16_RESULTS` at a fresh log directory. It checks immutable captures without
regenerating hashes. Also run `cargo test --release`,
`cargo clippy --all-targets --release -- -D warnings`, and
`cargo build --release --target wasm32-unknown-unknown`.
