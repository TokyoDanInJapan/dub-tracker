#!/bin/bash
# All timed workloads and profiles are serial, CPU 7, original warmups/limits.
set -u
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
base=$TMPDIR/m16/round4/final
while [ ! -f "$TMPDIR/m16/round4/check4/passed" ]; do sleep 10; done
mkdir -p "$base"
export DT_CONTRACT=$TMPDIR/m16/baseline/spec/contract.json
cargo build --release --target wasm32-unknown-unknown > "$base/build-production.log" 2>&1 || exit
cp target/wasm32-unknown-unknown/release/dubtracker_engine.wasm "$base/production.wasm"
CARGO_TARGET_DIR=$TMPDIR/m16/round4/bench-target cargo build --release --target wasm32-unknown-unknown --features bench-internals > "$base/build-benchmark.log" 2>&1 || exit
cp "$TMPDIR/m16/round4/bench-target/wasm32-unknown-unknown/release/dubtracker_engine.wasm" "$base/benchmark.wasm"
sha256sum "$base/production.wasm" "$base/benchmark.wasm" > "$base/build.sha256"
export DT_WASM=$base/benchmark.wasm
node tests/m14-lane-power.mjs > "$base/lane-power.log" 2>&1 || exit 1
for baseline in m15 round3; do
 export M16_RESULTS=$base/retained-$baseline
 export DT_WASM_BEFORE=$TMPDIR/m16/round4/round3-benchmark.wasm
 if [ "$baseline" = m15 ]; then export DT_WASM_BEFORE=$TMPDIR/m16/m15-bench.wasm; fi
 uptime
 python3 tests/m16-r3-retained.py > "$base/retained-$baseline.log" 2>&1
 echo "retained-$baseline exit=$?"
 uptime
done
export DT_WASM_BEFORE=$TMPDIR/m16/round4/round3-benchmark.wasm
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
for suite in m16-scheduled-prefix m16-cold-ab; do
 uptime
 taskset -c 7 node --no-liftoff tests/$suite.mjs > "$base/$suite.log" 2>&1
 echo "$suite exit=$?"
 uptime
done
export DT_WASM=$base/production.wasm
export DT_WASM_BEFORE=$TMPDIR/m16/round4/round3-production.wasm
export M16_RESULTS=$base/launch
uptime
taskset -c 7 node --no-liftoff tests/m16-r4-launch.mjs > "$base/launch.log" 2>&1
uptime
export M16_RESULTS=$base/padding
uptime
M16_BUILD=round4 M16_PADDING=1 taskset -c 7 node --no-liftoff tests/m16-r4-launch.mjs > "$base/padding.log" 2>&1
uptime
# Exact single-callback replay: baseline discovers the ordinal, candidate uses it.
for busy in 16 32; do
 for sr in 48000 96000; do
  for build in round3 round4; do
   out=$base/profile-$build-$busy-$sr
   mkdir -p "$out"
   wasm=$base/production.wasm
   ordinal=
   if [ "$build" = round3 ]; then
    wasm=$TMPDIR/m16/round4/round3-production.wasm
   else
    ordinal=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["worst"]["call"])' "$base/profile-round3-$busy-$sr/callback.json")
   fi
   uptime > "$out/run.log"
   M16_CALLBACK=$ordinal M16_BUSY=$busy M16_SR=$sr M16_RESULTS=$out DT_WASM=$wasm taskset -c 7 node --no-liftoff tests/m16-r4-profile.mjs >> "$out/run.log" 2>&1
   uptime >> "$out/run.log"
  done
 done
done
# Also profile each candidate's own worst observed callback after the cut.
for busy in 16 32; do
 for sr in 48000 96000; do
  out=$base/profile-round4-worst-$busy-$sr
  mkdir -p "$out"
  uptime > "$out/run.log"
  M16_BUSY=$busy M16_SR=$sr M16_RESULTS=$out DT_WASM=$base/production.wasm taskset -c 7 node --no-liftoff tests/m16-r4-profile.mjs >> "$out/run.log" 2>&1
  uptime >> "$out/run.log"
 done
done
touch "$base/measure.done"
