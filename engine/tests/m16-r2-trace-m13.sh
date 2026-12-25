#!/bin/bash
# Run after the main timing campaign, never concurrently with other profiles.
set -u
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
base=${M16_R2_DIR:-$TMPDIR/m16/round2/strict-final}
export DT_CONTRACT=$TMPDIR/m16/baseline/spec/contract.json
for pair in 0 1 2 3 4; do
 if ((pair%2)); then builds="after m15"; else builds="m15 after"; fi
 for build in $builds; do
  if [ "$build" = m15 ]; then
   export DT_WASM=$TMPDIR/m16/m15-bench.wasm
  else
   export DT_WASM=$base/after.wasm
  fi
  uptime
  taskset -c 7 node --no-liftoff --trace-gc-nvp --trace-opt --trace-deopt tests/m16-r2-trace-m13.mjs > "$base/trace-m13-$pair-$build.log" 2>&1
  echo "pair $pair build $build exit=$?"
  uptime
 done
done
