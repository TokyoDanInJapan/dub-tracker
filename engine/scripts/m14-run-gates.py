#!/usr/bin/env python3
"""Run unchanged M11–M13 gates and the M14 matrix, retaining all failures."""
import os
import json
from pathlib import Path
import subprocess
import time
root = Path(__file__).resolve().parents[1]
wasm = root / 'target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
commands = [('M14 prepared powers', 'tests/m14-lane-power.mjs'), ('M11', 'tests/m11-wasm.mjs'), ('M12', 'tests/m12-wasm.mjs'),
            ('M13', 'tests/m13-wasm.mjs'), ('M14', 'tests/m14-wasm.mjs'),
            ('M9 prefix retained', 'tests/chase-wasm.mjs')]
failed = False
with (root / 'M14_BENCHMARKS.txt').open('a', buffering=1) as out:
    out.write('\nGate run '+time.strftime('%Y-%m-%d %H:%M:%S %z')+'\n')
    out.write('100 warm-up / 1000 measured audio blocks; no discarded peaks.\n')
    for cmd in [['rustc', '-Vv'], ['node', '-v'], ['uname', '-a'], ['lscpu'], ['uptime'], ['sha256sum', str(wasm)]]:
        subprocess.run(cmd, cwd=root, stdout=out, stderr=subprocess.STDOUT, check=False)
    for label, script in commands:
        cmd = ['taskset', '-c', '7', 'node', '--no-liftoff', script]
        env = os.environ.copy()
        env['TMPDIR'] = str(Path.home() / '.cache/dub-techno-sep/tmp')
        env['DT_WASM'] = str(wasm)
        out.write('\n'+label+' '+time.strftime('%Y-%m-%d %H:%M:%S %z')+'\n')
        out.write('COMMAND: '+' '.join(cmd)+'\nDT_WASM='+str(wasm)+'\n')
        subprocess.run(['uptime'], stdout=out, stderr=subprocess.STDOUT, check=False)
        result = subprocess.run(cmd, cwd=root, env=env, stdout=out, stderr=subprocess.STDOUT, check=False)
        failed |= result.returncode != 0
        out.write(f'{label} exit {result.returncode}\n')
        if label == 'M14':
            data = json.loads((root / 'target/m14-gates.json').read_text())
            audio = [r for r in data['results'] if r['family'] == 'audio']
            zero = next(r['meanUs'] for r in audio if r.get('pattern') == 0 and r.get('song') == 0 and r['variant'] == 'normal')
            eight = next(r['meanUs'] for r in audio if r.get('pattern') == 8 and r.get('song') == 8 and r['variant'] == 'normal')
            out.write(f'SAME-RUN RATIOS: reference audio means 0+0={zero:.6f} us, 8+8={eight:.6f} us\n')
            for record in data['results']:
                costs = {key: value for key, value in record.items()
                         if key.endswith('Us') and isinstance(value, (int, float))}
                if 'peakMs' in record:
                    costs['peakUs'] = record['peakMs'] * 1000
                ratios = {key: {'vs0+0': value / zero, 'vs8+8': value / eight}
                          for key, value in costs.items()}
                if ratios:
                    identity = {key: value for key, value in record.items()
                                if key not in ratios and key != 'load'}
                    out.write(json.dumps({'ratioWorkload': identity, 'ratios': ratios}) + '\n')
        subprocess.run(['uptime'], stdout=out, stderr=subprocess.STDOUT, check=False)
        print(f'{label}: exit {result.returncode}; raw results in M14_BENCHMARKS.txt', flush=True)
raise SystemExit(1 if failed else 0)
