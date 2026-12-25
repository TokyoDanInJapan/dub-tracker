#!/usr/bin/env python3
"""Retain every adjacent A/B run, including absolute-gate failures and uptime."""
import hashlib
import json
import os
from pathlib import Path
import statistics
import subprocess
import time
root = Path(__file__).resolve().parents[1]
raw = Path(os.environ['TMPDIR']) / 'm15'
builds = {'M14': raw / 'm14-bench.wasm', 'M15': root / 'target/m15-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'}
env = os.environ.copy()
env['DT_CONTRACT'] = str(raw / 'm14-contract.json')
runs = []
with (raw / 'ab.log').open('w', buffering=1) as log:
    log.write(time.strftime('%Y-%m-%d %H:%M:%S %z') + '\n')
    log.write('Five adjacent A=M14/B=M15 pairs per suite; CPU 7, --no-liftoff; unchanged warm-ups/counts; no discarded callbacks or runs.\n')
    log.write('Input contract SHA-256: ' + hashlib.sha256(Path(env['DT_CONTRACT']).read_bytes()).hexdigest() + '\n')
    for name, path in builds.items():
        log.write(f'{name}: {hashlib.sha256(path.read_bytes()).hexdigest()}\n')
    for pair in range(5):
        for suite in ['m13-wasm', 'm15-sub-wasm', 'm14-wasm']:
            for name, wasm in builds.items():
                env['DT_WASM'] = str(wasm)
                env['DT_AB_ENGINE'] = name
                cmd = ['taskset', '-c', os.environ.get('M15_CPU', '7'), 'node', '--no-liftoff', f'tests/{suite}.mjs']
                label = f'pair {pair+1} {suite} {name}'
                log.write('\n' + label + '\n' + ' '.join(cmd) + '\n')
                subprocess.run(['uptime'], stdout=log, check=False)
                path = root / ({'m13-wasm':'target/m13-bench-results.json', 'm15-sub-wasm':'target/m15-sub-results.json', 'm14-wasm':'target/m14-gates.json'}[suite])
                path.unlink(missing_ok=True)
                result = subprocess.run(cmd, cwd=root, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
                log.write(result.stdout + f'\nexit {result.returncode}\n')
                subprocess.run(['uptime'], stdout=log, check=False)
                data = json.loads(path.read_text())
                assert len(data['results']) == {'m13-wasm':18, 'm15-sub-wasm':4, 'm14-wasm':77}[suite], (label, len(data['results']))
                runs.append({'pair': pair+1, 'suite': suite, 'engine': name, 'exit': result.returncode, **data})
                (raw / 'ab-runs.json').write_text(json.dumps(runs, indent=2)+'\n')
                print(label, result.returncode, len(data['results']), flush=True)
    grouped = {}
    for run in runs:
        for index, record in enumerate(run['results']):
            family = record.get('kind', record.get('family'))
            metrics = ['meanUs'] if family in ('audio', 'width-release-tails-settled-zero') else ['peakMs'] if family == 'preroll' else ['peakUs', 'totalMs', 'scheduledMs'] if family == 'prefix' else ['servicePeakUs', 'meanUs'] if family == 'service' else []
            for metric in metrics:
                key = f"{run['suite']}/{index}/{family}/{metric}"
                identity = {k:v for k,v in record.items() if k not in ('load','meanUs','peakUs','editMeanUs','peakMs','totalMs','scheduledMs','launchUs','copyDecodePeakUs','audioPeakUs','servicePeakUs')}
                item = grouped.setdefault(key, {'identity': identity, 'pairs': {}})
                item['pairs'].setdefault(run['pair'], {})[run['engine']] = record[metric]
    summary = []
    for key, item in grouped.items():
        pairs = item['pairs']; assert len(pairs) == 5
        a = [p['M14'] for p in pairs.values()]; b = [p['M15'] for p in pairs.values()]
        ratios = [y/x for x,y in zip(a,b)]
        summary.append({'workload':key, 'identity':item['identity'], 'm14':a, 'm15':b, 'ratios':ratios, 'medianRatio':statistics.median(ratios)})
    (root/'tests/fixtures/m15/cpu-ab.json').write_text(json.dumps(summary,indent=2)+'\n')
