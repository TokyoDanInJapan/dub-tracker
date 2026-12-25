#!/bin/bash
set -u
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
base=$TMPDIR/m16/round3/final
export M16_RESULTS=$base/gates
for build in round2 round3; do
 if [ "$build" = round2 ]; then export DT_WASM=$TMPDIR/m16/round3/round2-benchmark.wasm; else export DT_WASM=$base/benchmark.wasm; fi
 uptime > "$base/profile-lanes-$build.log"
 taskset -c 7 node --no-liftoff --cpu-prof --cpu-prof-name="lanes-$build.cpuprofile" --cpu-prof-dir="$base" tests/m16-r3-lane-profile.mjs >> "$base/profile-lanes-$build.log" 2>&1
 uptime >> "$base/profile-lanes-$build.log"
done
