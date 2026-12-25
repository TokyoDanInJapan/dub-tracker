#!/usr/bin/env python3
"""Five adjacent M13/M14 pairs per retained suite, without discarding failures."""
import hashlib
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import time

root = Path(__file__).resolve().parents[1]
round_number = int(os.environ.get('DT_ROUND', '3'))
extra_m12 = bool(os.environ.get('DT_AB_EXTRA_M12'))
builds = {
    'M13': root / 'target/m13-base/target/bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',
    'M14': root / 'target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',
}
suites = ['m11-wasm', 'm12-wasm', 'm13-wasm', 'm14-shared-costs']
runs = json.loads((root / f'target/m14-r{round_number}-ab-runs.json').read_text()) if os.environ.get('DT_AB_RESUME') else []
env = os.environ.copy()
env['TMPDIR'] = str(Path.home() / '.cache/dub-techno-sep/tmp')
env['DT_CONTRACT'] = str(root / 'target/m13-base/spec/contract.json')
with (root / 'M14_BENCHMARKS.txt').open('a', buffering=1) as log:
    log.write(f'\nROUND {round_number} INTERLEAVED A/B ' + time.strftime('%Y-%m-%d %H:%M:%S %z') + '\n')
    log.write('Five adjacent A=M13, B=M14 pairs per suite; CPU 7, --no-liftoff; unchanged warm-ups/counts; all peaks retained.\n')
    contract = Path(env['DT_CONTRACT'])
    log.write(f'Retained input contract: {contract} SHA-256 {hashlib.sha256(contract.read_bytes()).hexdigest()}\n')
    for name, path in builds.items():
        log.write(f'{name}: {path} SHA-256 {hashlib.sha256(path.read_bytes()).hexdigest()}\n')
    if extra_m12:
        log.write('Additional sixth M12 pair; all original five pairs retained, including the tagged helper-compilation overlap.\n')
    for pair in range(6 if extra_m12 else 5):
        for suite in suites:
            if pair == 5 and suite != 'm12-wasm':
                continue
            for engine, wasm in builds.items():
                if any(r['pair'] == pair and r['suite'] == suite and r['engine'] == engine for r in runs):
                    continue
                cmd = ['taskset', '-c', '7', 'node', '--no-liftoff', f'tests/{suite}.mjs']
                env['DT_WASM'] = str(wasm)
                label = f'PAIR {pair + 1} {suite} {engine}'
                log.write('\n' + label + '\nCOMMAND: ' + ' '.join(cmd) + '\n')
                subprocess.run(['uptime'], stdout=log, stderr=subprocess.STDOUT, check=False)
                if suite in ('m12-wasm', 'm13-wasm'):
                    # A failed script must not leave an older build's records usable.
                    (root / f'target/{suite[:3]}-bench-results.json').unlink(missing_ok=True)
                result = subprocess.run(cmd, cwd=root, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False)
                log.write(result.stdout)
                log.write(f'{label} exit {result.returncode}\n')
                subprocess.run(['uptime'], stdout=log, stderr=subprocess.STDOUT, check=False)
                records = []
                for line in result.stdout.splitlines():
                    if line.startswith('{'):
                        try:
                            r = json.loads(line)
                        except json.JSONDecodeError:
                            continue
                        if r.get('kind', r.get('family')) in ('audio', 'preroll'):
                            records.append(r)
                if suite in ('m12-wasm', 'm13-wasm'):
                    data = json.loads((root / f'target/{suite[:3]}-bench-results.json').read_text())
                    records = [r for r in data['results'] if r['kind'] in ('audio', 'preroll')]
                if suite == 'm11-wasm':
                    m = re.search(r'M11 membrane: ([\d.]+) us', result.stdout)
                    if m:
                        records.append({'kind': 'audio', 'voice': 'membrane', 'meanUs': float(m[1])})
                    for m in re.finditer(r'Preroll (\d+) Hz, (\d+) bar\(s\):.*?warmed callback peak ([\d.]+) us', result.stdout):
                        records.append({'kind': 'preroll', 'sr': int(m[1]), 'rows': int(m[2])*16, 'peakMs': float(m[3])/1000})
                expected = {'m11-wasm': 5, 'm12-wasm': 18, 'm13-wasm': 18, 'm14-shared-costs': 7}[suite]
                assert len(records) == expected, (label, len(records), expected)
                runs.append({'pair': pair, 'suite': suite, 'engine': engine, 'exit': result.returncode, 'records': records})
                (root / f'target/m14-r{round_number}-ab-runs.json').write_text(json.dumps(runs, indent=2) + '\n')
                print(label, 'exit', result.returncode, 'records', len(records), flush=True)
    grouped = {}
    for run in runs:
        for r in run['records']:
            kind = r.get('kind', r.get('family'))
            identity = {k: r[k] for k in ('on', 'voice', 'slope', 'sr', 'rows') if k in r}
            key = run['suite'] + '/' + kind + '/' + json.dumps(identity, sort_keys=True)
            metric = 'meanUs' if kind == 'audio' else 'peakMs'
            value = r[metric] * (1000 if metric == 'peakMs' else 1)
            grouped.setdefault(key, {}).setdefault(run['pair'], {})[run['engine']] = value
    summary = []
    for key, pairs in grouped.items():
        expected_pairs = 6 if extra_m12 and key.startswith('m12-wasm/') else 5
        assert len(pairs) == expected_pairs and all(set(p) == set(builds) for p in pairs.values()), (key, pairs)
        a = [p['M13'] for p in pairs.values()]
        b = [p['M14'] for p in pairs.values()]
        ratios = [y/x for x, y in zip(a, b)]
        r = {'workload': key, 'm13Us': a, 'm14Us': b, 'ratios': ratios,
             'medianRatio': statistics.median(ratios), 'minRatio': min(ratios), 'maxRatio': max(ratios),
             'meanRatio': statistics.mean(ratios), 'sdRatio': statistics.stdev(ratios)}
        summary.append(r)
        log.write('AB SUMMARY ' + json.dumps(r) + '\n')
    (root / f'target/m14-r{round_number}-ab-summary.json').write_text(json.dumps(summary, indent=2) + '\n')

print(f'A/B complete: {len(runs)} runs, {len(summary)} paired summaries', flush=True)
