#!/usr/bin/env python3
"""Compare the original M13 and final M14 with exactly the same maximum v12 input."""
import os
from pathlib import Path
import subprocess
import time

root = Path(__file__).resolve().parents[1]
builds = [
    ('M13 original maximum v12', root / 'target/m13-base/target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'),
    ('M14 final maximum v12', root / 'target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'),
]
failed = False
with (root / 'M14_BENCHMARKS.txt').open('a', buffering=1) as out:
    out.write('\nRound 2 same-input service comparison ' + time.strftime('%Y-%m-%d %H:%M:%S %z') + '\n')
    for label, wasm in builds:
        env = os.environ.copy()
        env['TMPDIR'] = str(Path.home() / '.cache/dub-techno-sep/tmp')
        env['DT_WASM'] = str(wasm)
        cmd = ['taskset', '-c', '7', 'node', '--no-liftoff', 'tests/m14-service-baseline.mjs']
        out.write(label + '\nCOMMAND: ' + ' '.join(cmd) + '\nDT_WASM=' + str(wasm) + '\n')
        subprocess.run(['uptime'], stdout=out, stderr=subprocess.STDOUT, check=False)
        result = subprocess.run(cmd, cwd=root, env=env, stdout=out, stderr=subprocess.STDOUT, check=False)
        failed |= result.returncode != 0
        out.write(f'{label} exit {result.returncode}\n')
        subprocess.run(['uptime'], stdout=out, stderr=subprocess.STDOUT, check=False)
        print(f'{label}: exit {result.returncode}', flush=True)
raise SystemExit(1 if failed else 0)
