#!/usr/bin/env bash
# Run a heavy command in one of a few slots shared by every process, at low priority, waiting while all are taken.
# It keeps several agents from overloading the computer. Waiting commands are not served in order.
# Usage: tools/analysis/slot.sh COMMAND...      SLOTS=2 sets the number of slots (default 4)
set -uo pipefail
[ $# -ge 1 ] || { sed -n '2,4p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
dir=${DUBTRACKER_SEP_ENV:-$HOME/.cache/dub-techno-sep}/tmp; mkdir -p "$dir"
while :; do
  for s in $(seq "${SLOTS:-4}"); do
    exec 9>"$dir/slot$s.lock"
    if flock -n 9; then nice -n 10 "$@"; exit $?; fi
  done
  sleep 1
done
