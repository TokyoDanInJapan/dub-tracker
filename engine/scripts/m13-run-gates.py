#!/usr/bin/env python3
"""Run the frozen gates sequentially; retain all output and all failures."""
import os
from pathlib import Path
import subprocess
import time

root = Path(__file__).resolve().parents[1]
bench = root / 'target/m13-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
log = root / 'M13_BENCHMARKS.txt'
commands = [
    ('M11', ['taskset', '-c', '7', 'node', '--no-liftoff', 'tests/m11-wasm.mjs'], bench),
    ('M12', ['taskset', '-c', '7', 'node', '--no-liftoff', 'tests/m12-wasm.mjs'], bench),
    ('Preroll', ['node', '--no-liftoff', 'tests/preroll-wasm.mjs'], None),
    ('M13', ['taskset', '-c', '7', 'node', '--no-liftoff', 'tests/m13-wasm.mjs'], bench),
]
failed = False
with log.open('a', buffering=1) as out:
    out.write('\nCPU GATES: machine loaded; other agents rendering audio.\n')
    out.write('Our tests, golden renders, and builds have completed before timing.\n')
    out.write('No peak discarded, no gate relaxed. Quiet-machine rerun belongs to Claude.\n')
    for label, cmd, wasm in commands:
        out.write(f'\n{label}: {time.strftime("%Y-%m-%d %H:%M:%S %z")}\n')
        out.write('COMMAND: ' + ' '.join(cmd) + '\n')
        env = os.environ.copy()
        env.pop('DT_WASM', None)
        if wasm is not None:
            env['DT_WASM'] = str(wasm)
            out.write('DT_WASM=' + str(wasm) + '\n')
        subprocess.run(['uptime'], cwd=root, stdout=out, stderr=subprocess.STDOUT, check=False)
        out.flush()
        result = subprocess.run(cmd, cwd=root, env=env, stdout=out, stderr=subprocess.STDOUT, check=False)
        failed |= result.returncode != 0
        out.write(f'{label} exit code: {result.returncode}\n')
        subprocess.run(['uptime'], cwd=root, stdout=out, stderr=subprocess.STDOUT, check=False)
        print(f'{label} exit {result.returncode}; full figures in {log}', flush=True)

raise SystemExit(1 if failed else 0)
