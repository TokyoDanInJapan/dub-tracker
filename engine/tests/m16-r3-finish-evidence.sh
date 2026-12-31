#!/bin/bash
set -eu
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
base=$TMPDIR/m16/round3/final
until [ -f "$base/measure.done" ]; do sleep 15; done
bash tests/m16-r3-lane-profiles.sh
M16_R3_DIR=$base python3 tests/m16-r3-summary.py
python3 tests/m16-r3-overview.py
python3 tests/m16-r3-attribution.py
python3 tests/m16-r3-evidence.py
touch "$base/evidence.done"
