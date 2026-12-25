#!/usr/bin/env python3
"""Summarize retained raw M16 timings without dropping failures or host spikes."""
import csv
import hashlib
import json
import os
from pathlib import Path
import re
import statistics as st

engine = Path(__file__).resolve().parents[1]
raw = Path(os.environ['TMPDIR']) / 'm16' / 'final'
out = engine / 'tests/fixtures/m16'
rows = []
inputs = []
for path in sorted(raw.glob('gates-*.json')):
    if path.name == 'gates-progress.json':
        continue
    data = json.loads(path.read_text())
    inputs += data['inputs']
    for r in data['results']:
        r['suite'] = path.stem.removeprefix('gates-')
        rows.append(r)
for path, suite in [('scheduled-prefix.json', 'scheduled-prefix'), ('launch-gates.json', 'preroll-launch')]:
    data = json.loads((raw / path).read_text())
    for r in data if isinstance(data, list) else data['results']:
        r['suite'] = suite
        r['label'] = '/'.join(str(r.get(k, '')) for k in ['family', 'busyCount', 'sr', 'rows', 'song', 'points', 'chase'])
        if 'peakMs' in r:
            r['peakUs'] = 1000*r['peakMs']
        rows.append(r)
        if 'sha256' in r:
            inputs.append({'label': r['label'], 'sha256': r['sha256']})

def loads(r):
    values = []
    for key in ['before', 'after', 'uptimeBefore', 'uptimeAfter']:
        if key in r:
            match = re.search(r'load average[s]?:\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)', r[key])
            assert match, r[key]
            values.append(tuple(map(float, match.groups())))
    return values

def loadrange(rs):
    samples = [a for r in rs for a in loads(r)]
    return ' / '.join(f'{min(a[i] for a in samples):.2f}–{max(a[i] for a in samples):.2f}' for i in range(3))

fields = ['suite', 'label', 'pass', 'meanUs', 'peakUs', 'copyPeakUs', 'decodePeakUs', 'copyDecodePeakUs', 'audioPeakUs', 'totalMs', 'scheduledMs', 'occupancy', 'peakOccupancy', 'strips', 'maxStrips', 'flags', 'before', 'after', 'error']
with (out / 'cpu-expanded.csv').open('w') as f:
    writer = csv.DictWriter(f, fields, extrasaction='ignore')
    writer.writeheader()
    writer.writerows(rows)
(out / 'cpu-inputs.json').write_text(json.dumps(inputs, separators=(',', ':'))+'\n')

lines = ['Per-case absolute gates are below; the additional five-pair padding budgets follow separately.', '', '| Final-build family | Limit (µs unless noted) | Passed / measured | Largest mean / peak (µs) | Load ranges, 1 / 5 / 15 min |', '| --- | --- | ---: | ---: | --- |']
for suite in dict.fromkeys(r['suite'] for r in rows):
    rs = [r for r in rows if r['suite'] == suite]
    ordinary = [r for r in rs if not r.get('overload') and suite != 'overload']
    mean = max((r.get('meanUs', 0) for r in ordinary or rs), default=0)
    peak = max((r.get('peakUs', 0) for r in ordinary or rs), default=0)
    result = f"{sum(bool(r.get('pass')) for r in ordinary)} / {len(ordinary)}" if ordinary else 'diagnostic'
    limit = {'prefix':'peak <900; totals <100 ms', 'scheduled-prefix':'peak <900; launch <100 ms', 'service':'peak <2666.667 / 1333.333 at 48 / 96 kHz', 'preroll-launch':'peak <2000 / 1000 at 48 / 96 kHz', 'overload':'diagnostic'}.get(suite, 'mean <950')
    lines.append(f'| {suite} | {limit} | {result} | {mean:.2f} / {peak:.2f} | {loadrange(rs)} |')
lines += ['', 'Padding cost is the median of five paired N64−N16 means; the budget is min(25 µs, 5% of the N16 median). B16 remains a separate absolute-gate case.', '', '| Padding workload | N16 median µs | N64 median µs | Paired added µs | Budget µs | Result |', '| --- | ---: | ---: | ---: | ---: | --- |']
padding = []
for variant in ['stopped', 'steady', 'tails']:
    pairs = [{n: next(r for r in rows if r['label'] == f'empty/{variant}/{pair}/{n}')['meanUs'] for n in [16, 64]} for pair in range(5)]
    padding.append(('empty/'+variant, pairs))
for lanes in ['false', 'true']:
    pairs = [{n: next(r for r in rows if r['label'] == f'padding/{lanes}/{pair}/{n}/A16')['meanUs'] for n in [16, 64]} for pair in range(5)]
    padding.append(('16 busy, retained lanes='+lanes, pairs))
for name, pairs in padding:
    a = st.median(p[16] for p in pairs)
    b = st.median(p[64] for p in pairs)
    delta = st.median(p[64]-p[16] for p in pairs)
    budget = min(25, .05*a)
    lines.append(f'| {name} | {a:.2f} | {b:.2f} | {delta:.2f} | {budget:.2f} | {"PASS" if delta <= budget else "FAIL"} |')

lines += ['', '| Preroll/launch case (busy / chase / Hz / rows) | Peak µs | Limit µs | Worst callback | Load ranges, 1 / 5 / 15 min |', '| --- | ---: | ---: | --- | --- |']
for r in [r for r in rows if r['suite']=='preroll-launch']:
    lines.append(f"| {r['busyCount']} / {r['chase']} / {r['sr']} / {r['rows']} | {r['peakUs']:.2f} | {2000 if r['sr']==48000 else 1000} | {r['peakKind']} | {loadrange([r])} |")

retained = json.loads((out / 'cpu-retained.json').read_text())
runs = json.loads((raw / 'ab-adjacent-runs.json').read_text())
audio = [r for r in retained if r['workload'].endswith('/meanUs') and '/service/' not in r['workload']]
failed = [r for r in audio if r['medianRatio'] > 1.01]
lines += ['', f'Retained audio: **{len(audio)-len(failed)}/{len(audio)}** workloads meet the ≤1.01 median paired ratio. Five alternating pairs per workload were completed. All absolute gate failures remain in the raw run records. No new exception is inferred.', '', '| Retained audio ratio failure | M15 median µs | M16 median µs | Median paired ratio | Load ranges, 1 / 5 / 15 min |', '| --- | ---: | ---: | ---: | --- |']
for r in sorted(failed, key=lambda r:r['medianRatio'], reverse=True):
    suite, index, *_ = r['workload'].split('/')
    rs = [run['results'][int(index)] for run in runs if run['suite'] == suite]
    keys = ['on','voice','pattern','song','width','mode','variant','oversampling','knock','decay','scale','dense','turnover']
    details = ', '.join(f'{k}={r["identity"][k]}' for k in keys if k in r['identity'])
    label = f'{suite} #{index}: {details}'
    lines.append(f"| {label} | {st.median(r['m15']):.2f} | {st.median(r['m16']):.2f} | {r['medianRatio']:.4f} | {loadrange(rs)} |")
lines += ['', 'Retained preparation/preroll/service maxima across all five pairs (raw distributions and totals are preserved):', '', '| Retained family | M15 maximum | M16 maximum | Load ranges, 1 / 5 / 15 min |', '| --- | ---: | ---: | --- |']
for family, metric, scale, units in [('prefix','peakUs',1,'µs'),('prefix','totalMs',1,'ms'),('prefix','scheduledMs',1,'ms'),('preroll','peakMs',1000,'µs'),('service','servicePeakUs',1,'µs')]:
    selected = [(run['engine'], r) for run in runs for r in run['results'] if r.get('kind',r.get('family')) == family and metric in r]
    vals = {e:max(r[metric]*scale for eng,r in selected if eng==e) for e in ['M15','M16']}
    lines.append(f"| {family}/{metric} | {vals['M15']:.2f} {units} | {vals['M16']:.2f} {units} | {loadrange([r for _,r in selected])} |")
cold = json.loads((raw / 'cold-ab.json').read_text())
with (out / 'cpu-cold.csv').open('w') as f:
    writer = csv.DictWriter(f, ['pair','engine','variant','trial','cold','peakUs','totalMs','cpuMs','launchUs','latencyMs','before','after'])
    writer.writeheader()
    for r in cold['results']:
        for trial in r['trials']:
            writer.writerow({**{k:r[k] for k in ['pair','engine','variant','before','after']},**trial})
for variant in ['dense','sparse','slides','unique']:
    rs = [r for r in cold['results'] if r['variant']==variant]
    vals = {e:max(r['peakUs'] for r in rs if r['engine']==e) for e in ['M15','M16']}
    lines.append(f"| M9 cold+repeated {variant} peak | {vals['M15']:.2f} µs | {vals['M16']:.2f} µs | {loadrange(rs)} |")

(raw / 'report-tables.md').write_text('\n'.join(lines)+'\n')
manifest = {'artifacts': {}, 'source': {}}
for path in sorted(raw.rglob("*")):
    if path.name != 'summary-output.txt' and path.is_file() and path.suffix in ['.json','.log','.wasm','.txt','.sha256']:
        manifest['artifacts'][str(path.relative_to(raw))] = hashlib.sha256(path.read_bytes()).hexdigest()
for directory in ['src','scripts','tests']:
    for path in sorted((engine/directory).rglob('*')):
        if path.name != 'summary-output.txt' and path.is_file() and path.suffix in ['.rs','.py','.mjs']:
            manifest['source'][str(path.relative_to(engine))] = hashlib.sha256(path.read_bytes()).hexdigest()
(out / 'final-sha256.json').write_text(json.dumps(manifest,indent=2)+'\n')
print('\n'.join(lines))
