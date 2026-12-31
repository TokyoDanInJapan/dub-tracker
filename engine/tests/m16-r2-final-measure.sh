#!/bin/bash
# Run serially. Failed absolute gates are evidence and do not stop the matrix.
set -u
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
base=${M16_R2_DIR:-$TMPDIR/m16/round2}
export DT_WASM=$base/after.wasm
export DT_WASM_BEFORE=$base/before.wasm
export DT_CONTRACT=$TMPDIR/m16/baseline/spec/contract.json
# Profile the edit workload that retained a regression in the intermediate run.
for profile_build in m15 after; do
 if [ "$profile_build" = m15 ]; then export DT_WASM=$TMPDIR/m16/m15-bench.wasm; else export DT_WASM=$base/after.wasm; fi
 uptime
 taskset -c 7 node --no-liftoff --cpu-prof --cpu-prof-dir="$base" tests/m16-r2-edit-profile.mjs > "$base/profile-edit-$profile_build.log" 2>&1
 uptime
done
export DT_WASM=$base/after.wasm
export M16_RESULTS=$base/retained
mkdir -p "$M16_RESULTS"
uptime
python3 tests/m16-r2-retained.py > "$base/retained-progress.log" 2>&1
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
mkdir -p "$M16_RESULTS"
for family in empty padding busy prefix overload; do
 uptime
 M16_FAMILY=$family taskset -c 7 node --no-liftoff tests/m16-gates.mjs > "$base/gates-$family.log" 2>&1
 echo "$family exit=$?"
 uptime
done
for suite in m16-scheduled-prefix m16-launch-gates m16-cold-ab m16-r2-components; do
 uptime
 taskset -c 7 node --no-liftoff tests/$suite.mjs > "$base/$suite.log" 2>&1
 echo "$suite exit=$?"
 uptime
done
# CPU sampling is strictly serial, separate from ordinary timing results.
uptime
taskset -c 7 node --no-liftoff --cpu-prof --cpu-prof-dir="$base" tests/m16-r2-profile.mjs > "$base/profile-after.log" 2>&1
uptime
# Original callback bodies, with M14 round-four CPU/GC diagnostics and V8 JIT traces.
for pair in 0 1 2 3 4; do
 if ((pair%2)); then builds="after m15"; else builds="m15 after"; fi
 for build in $builds; do
  if [ "$build" = m15 ]; then export DT_WASM=$TMPDIR/m16/m15-bench.wasm; else export DT_WASM=$base/after.wasm; fi
  uptime
  taskset -c 7 node --no-liftoff --trace-gc-nvp --trace-opt --trace-deopt tests/m16-r2-trace.mjs > "$base/trace-$pair-$build.log" 2>&1
  echo "trace $pair $build exit=$?"
  uptime
 done
done

touch "$base/measure.done"
