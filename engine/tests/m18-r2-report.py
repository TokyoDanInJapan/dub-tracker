#!/usr/bin/env python3
"""Complete Round 2 tables from the full, untrimmed campaign (no timing changes)."""
import collections
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import statistics

state = runpy.run_path(str(Path(__file__).with_name('m18-r2-summarize.py')))
raw, out = state['raw'], state['out']
med = statistics.median
retained, groups = state['retained'], state['groups']
new, services = state['new'], state['services']

def loads(rows):
    values = []
    for row in rows:
        for key in ('before', 'after', 'uptimeBefore', 'uptimeAfter'):
            if key in row:
                match = re.search(r'load average: ([\d.]+)', row[key])
                if match:
                    values.append(float(match[1]))
    assert values, rows
    return f'{min(values):.2f}–{max(values):.2f}'

def table(headers, rows):
    return ['| ' + ' | '.join(headers) + ' |', '| ' + ' | '.join('---' for _ in headers) + ' |'] + ['| ' + ' | '.join(map(str, row)) + ' |' for row in rows]

failures = []
def fail(label, gate, measured, rows):
    failures.append(dict(label=label, gate=gate, measured=measured, load=loads(rows)))

lines = ['### Final retained audio', '',
         'Each workload has five alternating three-build trials. Ratios below are medians of paired ratios; family totals are medians across workloads. R1 is measured again in this campaign. Numeric misses are not waived by the host load.', '']
family_table = (raw/'tables.md').read_text().split('\n\n')[0]
lines += [family_table, '', 'Complete retained results (µs per 128-frame group):', '']
rows = []
for r in retained:
    trials = groups[r['label']]
    obs = [x for p in trials.values() for x in p.values()]
    current = [p['r2'] for p in trials.values()]
    peak = max(x['peakUs'] for x in current)
    worst = max(x['meanUs'] for x in current)
    misses = sum(x['meanUs'] >= 950 for x in current)
    r.update(peakUs=peak, worstMeanUs=worst, absoluteMissRuns=misses, load=loads(obs))
    rows.append([r['label'] + (' (stress)' if r['overload'] else ''), *(f"{r['means'][b]:.2f}" for b in ('m17','r1','r2')), f"{r['ratioM17']:.5f}", f"{r['ratioR1']:.5f}", f'{peak:.2f}', 'stress' if r['overload'] else f'{misses}/5', r['load']])
    if not r['overload']:
        if r['ratioM17'] > 1.01:
            fail(r['label'], 'paired R2/M17 ≤1.01', f"{r['ratioM17']:.5f}", obs)
        if misses:
            fail(r['label'], 'mean <950 µs', f"median {r['means']['r2']:.2f}; worst {worst:.2f}; {misses}/5 misses", current)
lines += table(['Workload','M17 mean','R1 mean','R2 mean','R2/M17','R2/R1','R2 max peak','Mean misses','1-min load'], rows)
lines += ['', 'Seven declared overload workloads retain their means, ratios and peaks above; their numeric ratios are descriptive and are excluded from the 189-workload ordinary relative gate. A peak above a callback duration is still retained even where the frozen retained gate is on the mean.', '']
(out/'retained.json').write_text(json.dumps(retained,indent=2)+'\n')

padding=[]
for family in ('empty','padding'):
    data=json.loads((raw/f'gates-{family}.json').read_text())['results']
    variants=list(dict.fromkeys(r['label'].split('/')[1] for r in data))
    for variant in variants:
        for bank in (['64'] if family=='empty' else ['A16','B16']):
            ds=[];budgets=[];obs=[]
            for pair in range(5):
                rs=[r for r in data if r['build']=='after' and r['label'].split('/')[1:3]==[variant,str(pair)]]
                base=next(r for r in rs if r['n']==16)
                extra=next(r for r in rs if r['n']==64 and (family=='empty' or r['label'].endswith('/'+bank)))
                ds.append(extra['meanUs']-base['meanUs']);budgets.append(min(25,.05*base['meanUs']));obs.extend([base,extra])
            excess=[a-b for a,b in zip(ds,budgets)]
            label=f'{family}/{variant}/{bank}'
            d=dict(label=label,deltasUs=ds,budgetsUs=budgets,medianDeltaUs=med(ds),medianBudgetUs=med(budgets),medianExcessUs=med(excess),missRuns=sum(x>0 for x in excess),load=loads(obs))
            padding.append(d)
            if d['missRuns']:
                fail(label, 'padding ≤min(25 µs, 5% N16)', f"median delta {med(ds):.3f}, budget {med(budgets):.3f}; median excess {med(excess):.3f}; {d['missRuns']}/5 misses", obs)
lines += ['### Padding', '', 'Matched N64 minus N16 cost, with the original min(25 µs, 5% of N16) budget. Median excess pairs each delta with its own budget; individual misses remain visible.', '']
lines += table(['Workload','Median extra µs','Median budget µs','Median excess µs','Individual misses','1-min load'], [[r['label'],f"{r['medianDeltaUs']:.3f}",f"{r['medianBudgetUs']:.3f}",f"{r['medianExcessUs']:.3f}",f"{r['missRuns']}/5",r['load']] for r in padding])
(out/'padding.json').write_text(json.dumps(padding,indent=2)+'\n')

new_by=collections.defaultdict(dict)
for r in json.loads((raw/'new.json').read_text()):
    key=(r['pair'],r['build']);assert key not in new_by[r['label']]
    new_by[r['label']][key]=r
lines += ['', '### Insert chains, width and LFO', '',
          'All 124 workloads have three alternating R1/R2 pairs. Measured PCM hashes match across both builds and every pair. Means are medians, peaks are maxima. The 48 kHz gate is mean <950 µs; the 96 kHz gate is peak <1,333.333 µs. Shape 0 is bell, 3 HP24, 4 LP24; `os0` disables drive oversampling. The four-per-64 rotating-history case is declared stress.', '',
          'Incremental R2 cost uses the median of each round’s workload-minus-matched-baseline mean. Lane/transition increments include automation and host calls. These runs are adjacent by case rather than finely interleaved with the zero-insert reference; the separate production experiment below gives the focused incremental bell cost.', '']
rows=[]
for r in new:
    label=r['label'];trials=new_by[label]
    obs=list(trials.values());current=[x for x in obs if x['build']=='r2']
    parts=label.split('/');ref=None
    if parts[0]=='eq':ref='/'.join(parts[:3]+['0','0']+parts[5:])
    elif parts[0] in ('lanes','transitions'):ref='/'.join(['eq']+parts[1:3]+['0','0']+(['96k'] if '96k' in parts else []))
    elif parts[0]=='width' and 'bypass' not in parts:ref=label.replace('/96k','')+'/bypass'+('/96k' if '96k' in parts else '')
    elif parts[0]=='lfo':ref='/'.join(parts[:3]+['0']+parts[4:])
    increment=None
    if ref in new_by and ref!=label:
        increment=med(trials[(p,'r2')]['meanUs']-new_by[ref][(p,'r2')]['meanUs'] for p in range(3))
    count=sum(not x['pass'] for x in current)
    r.update(load=loads(obs),missRuns=count,baseline=ref,incrementUs=increment)
    gate='stress' if r['stress'] else ('MISS' if not r['passGate'] else 'median within' if count else 'within')
    if not r['stress'] and count:
        metric='peakUs' if r['sr']==96000 else 'meanUs'
        fail(label, 'peak <1333.333 µs' if r['sr']==96000 else 'mean <950 µs', f"median mean {r['means']['r2']:.2f}; worst {metric} {max(x[metric] for x in current):.2f}; {count}/3 misses", current)
    rows.append([label,f"{r['means']['r1']:.2f}",f"{r['means']['r2']:.2f}",f"{r['ratio']:.5f}",f'{increment:.2f}' if increment is not None else '—',f"{r['peakUs']:.2f}",f'{gate}; {count}/3' if not r['stress'] else gate,r['load']])
lines += table(['Workload','R1 mean µs','R2 mean µs','R2/R1','R2 increment µs','R2 max peak µs','Gate / run misses','1-min load'],rows)
(out/'new.json').write_text(json.dumps(new,indent=2)+'\n')

focused=state['summary']['focused']
focused_raw=json.loads((raw/'final-steady.json').read_text())
lines += ['', '### Focused production measurements', '',
          'This is a focused diagnostic comparison, not a replacement for the retained gate matrix. Five pairs on the production wasm, 16 sustained sub voices, oversampling off, 1,000 warmup and 1,000 measured blocks, interleaved every 20 blocks. Incremental costs subtract the zero-insert observation within each pair and divide by 16 × slots. Every pair is retained.', '']
lines += table(['Width ms','Baseline','R2/baseline, zero inserts','1-min load'],[[r['width'],r['baseline'],f"{r['median']:.5f}",loads([x for x in focused_raw if x['width']==r['width'] and x['slots']==0])] for r in focused['noInsert']])
width2=next(r['median'] for r in focused['noInsert'] if r['width']==2 and r['baseline']=='m17')
lines += ['',f'The focused production width-2 zero-insert ratio is **{width2:.5f}**, {"above" if width2>1.01 else "within"} 1.01. This separate diagnostic is retained alongside the complete retained matrix.', '']
lines += ['']+table(['Width ms','Build','Bells/channel','Median µs/bell/block','Range µs/bell/block'],[[r['width'],r['build'],r['slots'],f"{r['medianUs']:.4f}",f"{r['minUs']:.4f}–{r['maxUs']:.4f}"] for r in focused['costs']])

service_by=collections.defaultdict(list)
for r in json.loads((raw/'service.json').read_text()):service_by[r['label']].append(r)
lines += ['', '### Mid-song start and service', '',
          'Three alternating pairs per workload. Prefix and preroll use ten cold plus ten measured preparations; service uses ten cold plus 100 measured operations. Peaks and prefix totals are maxima over all measured pairs; cold observations remain in raw data. Prefix limits remain <900 µs and <100 ms, preroll <2,000/1,000 µs at 48/96 kHz, and service <2,666.667/1,333.333 µs. Service includes copy, validation/apply and the next audio callback. These new-feature cases inherit no historical exception.', '']
rows=[]
for r in services:
    obs=service_by[r['label']];current=[x for x in obs if x['build']=='r2']
    r['load']=loads(obs)
    if not r['passGate']:
        gate=f"peak <{r['limitUs']:.3f} µs"+(' and total <100 ms' if r['kind']=='prefix' else '')
        fail(r['label'],gate,f"peak {r['peaks']['r2']:.2f}"+(f"; total {r['totalMs']:.2f} ms" if r['totalMs'] is not None else ''),current)
    ratio=r['pairedMeanRatio'] if r['kind']=='service' else r['pairedTotalRatio'] if r['kind']=='prefix' else r['pairedPeakRatio']
    rows.append([r['label'],f"{r['peaks']['r1']:.2f}",f"{r['meanUs']:.2f}" if r['meanUs'] is not None else '—',f"{r['peaks']['r2']:.2f}",f"{r['totalMs']:.2f}" if r['totalMs'] is not None else '—',f'{ratio:.5f}','within' if r['passGate'] else 'MISS',r['load']])
lines += table(['Workload','R1 max peak µs','R2 mean µs','R2 max peak µs','R2 max total ms','Paired R2/R1','Gate','1-min load'],rows)
lines += ['', 'The paired service ratio uses means, prefix uses totals, and preroll uses peaks. Maximum peaks can include scheduler stalls; none is trimmed or converted to a pass. Scheduled wall-clock-spaced chase and the other timing omissions listed in Round 1 remain unrun; this campaign does not claim those gates pass.', '']
(out/'services.json').write_text(json.dumps(services,indent=2)+'\n')

lines += ['### Every measured gate with a miss', '',
          'This table includes every failed ordinary paired relative gate and every workload with any measured R2 absolute or padding miss, even when its median is within the limit. Repeated misses are grouped by workload/gate and counted. The load column is the minimum–maximum **one-minute load** across the associated observations; complete before/after uptime strings retain all three load averages in the raw files. R1 is a comparison, not a separate M18 acceptance target. Declared overload timing is reported above, not relabeled as passing ordinary work.', '']
lines += table(['Workload','Original gate','Measured result (µs unless stated)','1-min load'],[[r['label'],r['gate'],r['measured'],r['load']] for r in failures])
(out/'failures.json').write_text(json.dumps(failures,indent=2)+'\n')
(raw/'report-tables.md').write_text('\n'.join(lines)+'\n')
print(json.dumps({'failureRows':len(failures),'paddingMedianMisses':sum(r['medianExcessUs']>0 for r in padding),'paddingAnyMisses':sum(r['missRuns']>0 for r in padding),'retainedAnyAbsoluteMisses':sum(r['absoluteMissRuns']>0 and not r['overload'] for r in retained),'newAnyMisses':sum(r['missRuns']>0 and not r['stress'] for r in new)},indent=2))
