#!/bin/bash
set -u
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
root=$TMPDIR/m16/round4
while [ ! -f "$root/recheck1/native-exits.json" ]; do sleep 10; done
python3 -c 'import json,sys; assert not any(json.load(open(sys.argv[1])).values())' "$root/recheck1/native-exits.json" || exit 1
bash tests/m16-r4-measure.sh > "$root/final/measure.log" 2>&1
python3 tests/m16-r4-summary.py > "$root/final/summary.log" 2>&1
cargo test --release > "$root/final/final-release-tests.log" 2>&1
echo $? > "$root/final/final-release-tests.exit"
cargo clippy --all-targets --release -- -D warnings > "$root/final/final-release-clippy.log" 2>&1
echo $? > "$root/final/final-release-clippy.exit"
cargo build --release --target wasm32-unknown-unknown > "$root/final/final-release-build.log" 2>&1
echo $? > "$root/final/final-release-build.exit"
sha256sum target/wasm32-unknown-unknown/release/dubtracker_engine.wasm > "$root/final/final-release-build.sha256"
python3 tests/m16-r4-evidence.py > "$root/final/evidence.log" 2>&1
echo $? > "$root/final/evidence.exit"
touch "$root/final/finish.done"
