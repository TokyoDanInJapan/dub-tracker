#!/usr/bin/env bash
# Run the checks to pass before a pull request, several at once.
#
# Usage: scripts/check.sh [--engine] [--no-browser]
#   --engine      Also run cargo fmt, clippy and all the engine tests (several minutes).
#   --no-browser  Skip the browser smoke test.
#
# Tests of processor speed run on their own, because other work disturbs them. One failure does
# not stop the rest. Exits 1 if anything failed. The logs stay in the folder it prints.
set -uo pipefail
cd "$(dirname "$0")/.."

ENGINE=0 BROWSER=1
for arg in "$@"; do
  case "$arg" in
    --engine) ENGINE=1 ;;
    --no-browser) BROWSER=0 ;;
    -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done
export RUST_MIN_STACK=16777216
LOGS=$(mktemp -d)
echo "logs: $LOGS"

# run NAME COMMAND...: keeps the output in a log, and prints the end of it on failure.
run() {
  local name=$1; shift
  if "$@" >"$LOGS/$name.log" 2>&1; then echo "ok      $name"; else echo "FAILED  $name"; touch "$LOGS/failed"; grep -E "^(✖|error|test .* FAILED)" "$LOGS/$name.log" | sort -u | head -20 || true; tail -5 "$LOGS/$name.log"; fi
}
smoke() {
  npx vite build web || return 1
  node tools/smoke-phone.ts & local phone=$!
  node tools/smoke.ts; local desktop=$?
  wait $phone && [ $desktop = 0 ]
}
# Five engine tests read inputs that are not in the repository, from $TMPDIR. Without them, skip those tests, as CI does.
INPUTS=${DUBTRACKER_TEST_INPUTS:-$HOME/.cache/dub-techno-sep/tmp}
SKIP=()
[ -d "$INPUTS/m17" ] || for t in m17_reported_cuts_match_existing_fresh_voice_oracle accepted_m15_pcm head_m16_demos_pcm head_m17_demos_pcm frozen_m18_head_demos_and_features_pcm; do SKIP+=(--skip "$t"); done
one_engine_test() { local name; name=$(basename "$1"); run "engine-${name%-*}" "$1" --skip _cpu "${SKIP[@]}"; }

run engine-build npm run build:engine
run generated npm run check:gen &
run types npx tsc --noEmit -p web &
run web-tests node --test --test-skip-pattern='/^budget:/' 'web/**/*.test.ts' &
run tool-tests nice node --test 'tools/**/*.test.ts' &
if [ $BROWSER = 1 ]; then run smoke smoke & fi
wait
run meter-speed node --test --test-name-pattern='/^budget:/' web/src/audio/meterCore.test.ts

if [ $ENGINE = 1 ]; then
  cd engine
  if [ ${#SKIP[@]} -eq 0 ]; then export TMPDIR=$INPUTS; else echo "skipped five engine tests, because their inputs are not in $INPUTS"; fi
  run fmt cargo fmt --check
  run clippy nice cargo clippy --all-targets -- -D warnings
  run engine-compile nice cargo test --release --no-run
  mapfile -t BINS < <(sed -n 's/.*Executable.*(\(.*\))/\1/p' "$LOGS/engine-compile.log")
  [ ${#BINS[@]} -gt 0 ] || { echo "FAILED  no engine tests found"; touch "$LOGS/failed"; }
  for b in "${BINS[@]}"; do case $b in */noise-*) one_engine_test "$b" ;; esac; done
  for b in "${BINS[@]}"; do
    case $b in */noise-*) continue ;; esac
    while [ "$(jobs -rp | wc -l)" -ge 5 ]; do wait -n; done
    one_engine_test "$(realpath "$b")" &
  done
  wait
  # The speed tests, one at a time with nothing beside them. Another busy program can still fail these.
  engine_speed() { local b bad=0; for b in "${BINS[@]}"; do "$b" _cpu --test-threads=1 || bad=1; done; return $bad; }
  run engine-speed engine_speed
fi
if [ -e "$LOGS/failed" ]; then echo "some checks failed"; exit 1; fi
echo "all checks passed"
