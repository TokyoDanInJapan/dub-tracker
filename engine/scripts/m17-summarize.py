"""Create the complete per-workload paired CPU table, retaining every observation."""
from pathlib import Path
import hashlib, json, os, re, statistics
base=Path(os.environ['TMPDIR'])/'m17'
fixtures=Path('tests/fixtures/m17')
rows=[]
def load(s):
    return float(re.search(r'load average: ([0-9.]+)',s)[1])
def row(name,a,b,loads,details=None):
    assert len(a)==len(b)==5,(name,len(a),len(b))
    ratios=[y/x for x,y in zip(a,b)]
    return dict(workload=name,m16=a,m17=b,ratios=ratios,medianRatio=statistics.median(ratios),
                m16MedianUs=statistics.median(a),m17MedianUs=statistics.median(b),
                loadMin=min(loads),loadMax=max(loads),details=details)
raw=json.loads((base/'cpu-retained/ab-adjacent-runs.json').read_text())
for r in json.loads((fixtures/'cpu-retained.json').read_text()):
    suite,index,*_=r['workload'].split('/');index=int(index)
    obs=[x['results'][index] for x in raw if x['suite']==suite]
    loads=[load(o[k]) for o in obs for k in ['uptimeBefore','uptimeAfter']]
    details=', '.join(f'{k}={v}' for k,v in r['identity'].items() if k not in ['kind','family','peak','deadlineUs'])
    rows.append(row(f'{suite}/{index}',r['m15'],r['m16'],loads,details))
for family in ['empty','padding','busy','lanes','rows','tails','overload']:
    results=json.loads((base/f'cpu-expanded/gates-{family}.json').read_text())['results']
    groups={}
    for r in results:
        name=r['label'].split('/')
        if family in ['empty','padding']:name.pop(2)
        key='/'.join(name)
        assert 'meanUs' in r,r
        groups.setdefault(key,[]).append(r)
    for name,records in groups.items():
        a=[r['meanUs'] for r in records if r['build']=='before']
        b=[r['meanUs'] for r in records if r['build']=='after']
        loads=[load(r[k]) for r in records for k in ['before','after']]
        rows.append(row('m16/'+name,a,b,loads))
new=json.loads((base/'cpu-new.json').read_text())
for name in dict.fromkeys(r['kind'] for r in new):
    records=[r for r in new if r['kind']==name]
    rows.append(row('new/'+name,[r['meanUs'] for r in records if r['build']=='m16'],
                    [r['meanUs'] for r in records if r['build']=='m17'],
                    [load(r[k]) for r in records for k in ['before','after']]))
(fixtures/'cpu-summary.json').write_text(json.dumps(rows,indent=2)+'\n')
# Retain small per-run timing and uptime records for the expanded and new cases.
compact=[]
for family in ['empty','padding','busy','lanes','rows','tails','overload']:
    records=json.loads((base/f'cpu-expanded/gates-{family}.json').read_text())['results']
    compact.extend({k:r[k] for k in ['label','build','pair','meanUs','peakUs','before','after','pass'] if k in r} for r in records)
(base/'cpu-expanded-compact.json').write_text(json.dumps(compact,separators=(',',':'))+'\n')
(fixtures/'cpu-new.json').write_text(json.dumps(new,indent=2)+'\n')
retained=[r for r in rows if not r['workload'].startswith('new/')]
misses=[r for r in retained if r['medianRatio']>1.01]
defaults=[r for r in rows if r['workload'] in ['new/eqQ-default','new/toneDecay-0']]
default_misses=sum(r['medianRatio']>1.01 for r in defaults)
intro=f'''Five pairs completed for **{len(retained)} retained audio workloads** and five
additional/default-control workloads. **{len(misses)}/{len(retained)} retained medians exceed
1.01**. The median paired ratio across retained workloads is
{statistics.median(r['medianRatio'] for r in retained):.5f}; that aggregate does not waive
individual failures. The two added legacy-value controls have
{default_misses}/2 medians above 1.01. Recorded one-minute loads span
{min(r['loadMin'] for r in rows):.2f}–{max(r['loadMax'] for r in rows):.2f}.

The unchanged absolute 950 µs gates are recorded in the raw logs. Inherited
exceptions apply only where already specified; they do not excuse a new relative
regression. The timing results do not establish quiet-machine performance.

Each time column is the median of five means, in µs per 128-frame callback
(or the inherited equivalent train of 128 one-frame calls). The ratio is the
median of five **paired** ratios, so it need not equal the quotient of the
time columns. Bold ratios exceed 1.01. Every paired mean and load range is retained in
`tests/fixtures/m17/cpu-summary.json`; the full logs remain under `$TMPDIR/m17/`.

| Workload | M16 µs | M17 µs | Paired ratio | 1-minute load range |
| --- | ---: | ---: | ---: | --- |
'''
lines=[]
for r in rows:
    ratio=f"{r['medianRatio']:.5f}"
    if r['medianRatio']>1.01:ratio=f'**{ratio}**'
    lines.append(f"| {r['workload']} | {r['m16MedianUs']:.2f} | {r['m17MedianUs']:.2f} | {ratio} | {r['loadMin']:.2f}–{r['loadMax']:.2f} |")
text=intro+'\n'.join(lines)+'\n\nRetained M13/M14/M15 controls by row index:\n\n| Row | Controls |\n| --- | --- |\n'
text+='\n'.join(f"| {r['workload']} | {r['details']} |" for r in rows if r['details'])+'\n'
text+='''
New workloads use 32 voices plus 32 steal tails on 32 busy channels. EQ cases
set 933 Hz / −9 dB with Q 0.707, Q 4, or alternating Q 0.707/4 live edits.
Rim cases set tone2 520 Hz / Q 8 with toneDecay 0 or 0.08 s. The M16 side uses
its legacy value because it cannot implement the new controls. The ramp's M17
measurement includes the live writes. The three enabled-path costs are
descriptive; the two additional default-value controls are still subject to the
legacy-cost requirement. Enabled-path timings do not show that a feature costs zero.
'''
evidence = sorted([*base.glob('cpu-*/*.log'), *base.glob('cpu-*/*.json'), base/'cpu-new.json', base/'cpu-new.log'])
(fixtures/'cpu-evidence.sha256').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+str(p.relative_to(base))+'\n' for p in evidence))
report=Path('M17_REPORT.md');s=report.read_text()
marker='<!-- CPU_TABLE -->'
if marker in s:s=s[:s.index(marker)]+s[s.index('## Build and reproduction'):]
s=s.replace('## Build and reproduction',marker+'\n'+text+'\n## Build and reproduction')
report.write_text(s)
print(json.dumps({'retained':len(retained),'misses':len(misses),'worst':max(retained,key=lambda x:x['medianRatio'])['workload']},indent=2))
