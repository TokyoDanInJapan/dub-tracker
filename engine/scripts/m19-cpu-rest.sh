#!/bin/bash
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
export DT_WASM=$PWD/target/wasm32-unknown-unknown/release/dubtracker_engine.wasm
for family in expanded m17 new; do
  python3 scripts/m19-retained-cpu.py "$family" > "$TMPDIR/m19/cpu-$family-driver.log" 2>&1 || exit 1
done
for family in padding high service starts; do
  uptime > "$TMPDIR/m19/$family.log"
  taskset -c 7 node --no-liftoff tests/m19-gates.mjs "$family" >> "$TMPDIR/m19/$family.log" 2>&1 || exit 1
  uptime >> "$TMPDIR/m19/$family.log"
done
# Exact diagnostic-only scaled stimuli and occupancy validation are separate.
export DT_WASM=$TMPDIR/m19/diagnostic-target/wasm32-unknown-unknown/release/dubtracker_engine.wasm
export M19_CPU_DIR=cpu-diagnostic
for family in scaled retained expanded m17 new; do
  python3 scripts/m19-retained-cpu.py "$family" --diagnostic > "$TMPDIR/m19/diagnostic-$family-driver.log" 2>&1 || exit 1
done
for family in padding high; do
  uptime > "$TMPDIR/m19/diagnostic-$family.log"
  taskset -c 7 node --no-liftoff tests/m19-gates.mjs "$family" --diagnostic >> "$TMPDIR/m19/diagnostic-$family.log" 2>&1 || exit 1
  uptime >> "$TMPDIR/m19/diagnostic-$family.log"
done
