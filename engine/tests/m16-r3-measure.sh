#!/bin/bash
# Run one timing/profiling job at a time. Every nonzero gate result is retained.
set -u
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
base=$TMPDIR/m16/round3/final
export DT_CONTRACT=$TMPDIR/m16/baseline/spec/contract.json
export DT_WASM=$base/benchmark.wasm
export DT_WASM_BEFORE=$TMPDIR/m16/round3/round2-benchmark.wasm
export M16_RESULTS=$base/retained
mkdir -p "$M16_RESULTS"
uptime
# Five adjacent alternating M15/candidate pairs for every retained workload.
DT_WASM_BEFORE=$TMPDIR/m16/m15-bench.wasm python3 tests/m16-r3-retained.py > "$base/retained-progress.log" 2>&1
uptime
export M16_RESULTS=$base/retained-r2
mkdir -p "$M16_RESULTS"
python3 tests/m16-r3-retained.py > "$base/retained-r2-progress.log" 2>&1
uptime
export M16_RESULTS=$base/expanded
mkdir -p "$M16_RESULTS"
for family in lanes rows tails service; do
 uptime
 M16_FAMILY=$family taskset -c 7 node --no-liftoff tests/m16-r2-expanded.mjs > "$base/paired-$family.log" 2>&1
 echo "$family exit=$?"
 uptime
done
export M16_RESULTS=$base/gates
mkdir -p "$M16_RESULTS/gates"
for family in empty padding busy prefix overload; do
 uptime
 M16_FAMILY=$family taskset -c 7 node --no-liftoff tests/m16-gates.mjs > "$base/gates-$family.log" 2>&1
 echo "$family exit=$?"
 uptime
done
for suite in m16-scheduled-prefix m16-cold-ab m16-r3-components; do
 uptime
 taskset -c 7 node --no-liftoff tests/$suite.mjs > "$base/$suite.log" 2>&1
 echo "$suite exit=$?"
 uptime
done
# Also compare the preserved production artifacts directly, with five pairs.
export DT_WASM=$base/production.wasm
export DT_WASM_BEFORE=$TMPDIR/m16/round3/round2-production.wasm
for suite in m16-r3-decode m16-r3-launch; do
 uptime
 taskset -c 7 node --no-liftoff tests/$suite.mjs > "$base/$suite.log" 2>&1
 echo "$suite exit=$?"
 uptime
done
# CPU profiles are diagnostic, serial, and separate from the ordinary gates.
for build in m15 round2 round3; do
 case "$build" in
 m15) export DT_WASM=$TMPDIR/m16/m15-bench.wasm;;
 round2) export DT_WASM=$TMPDIR/m16/round3/round2-benchmark.wasm;;
 round3) export DT_WASM=$base/benchmark.wasm;;
 esac
 for profile in edit stab; do
  uptime > "$base/profile-$profile-$build.log"
  taskset -c 7 node --no-liftoff --cpu-prof --cpu-prof-name="$profile-$build.cpuprofile" --cpu-prof-dir="$base" tests/m16-r2-$profile-profile.mjs >> "$base/profile-$profile-$build.log" 2>&1
  uptime >> "$base/profile-$profile-$build.log"
 done
done
# Retain five diagnostic pairs with the ABI components, thread CPU, and wasm compilation attribution.
for pair in 0 1 2 3 4; do
 if ((pair%2)); then builds="round3 round2"; else builds="round2 round3"; fi
 for build in $builds; do
  if [ "$build" = round2 ]; then export DT_WASM=$TMPDIR/m16/round3/round2-production.wasm; else export DT_WASM=$base/production.wasm; fi
  uptime > "$base/trace-$pair-$build.log"
  taskset -c 7 node --no-liftoff --trace-wasm-compilation-times --trace-wasm-lazy-compilation tests/m16-r3-preroll-components.mjs >> "$base/trace-$pair-$build.log" 2>&1
  uptime >> "$base/trace-$pair-$build.log"
 done
done
touch "$base/measure.done"
