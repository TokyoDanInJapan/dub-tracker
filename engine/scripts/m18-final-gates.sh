#!/bin/bash
# Run only after the retained and expanded audio campaign finishes.
export TMPDIR=$HOME/.cache/dub-techno-sep/tmp
for runner in m18-m17-audio m18-service; do
    uptime >> "$TMPDIR/m18/$runner.log"
    taskset -c 7 node --no-liftoff "tests/$runner.mjs" >> "$TMPDIR/m18/$runner.log" 2>&1
    uptime >> "$TMPDIR/m18/$runner.log"
done
