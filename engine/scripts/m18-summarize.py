"""Summarize final retained pairs and absolute gates without trimming outliers."""
from pathlib import Path
import json,os,re,statistics,hashlib
root=Path(os.environ['TMPDIR'])/'m18';dest=Path('tests/fixtures/m18');rows=[]
def load(s):return float(re.search(r'load average: ([0-9.]+)',s)[1])
def add(name,a,b,loads,peaks=None,details=None):
 assert len(a)==len(b)==5,(name,len(a),len(b))
 ratios=[y/x for x,y in zip(a,b)]
 rows.append(dict(workload=name,m17=a,m18=b,ratios=ratios,medianRatio=statistics.median(ratios),m17MedianUs=statistics.median(a),m18MedianUs=statistics.median(b),loadMin=min(loads),loadMax=max(loads),peaks=peaks,details=details))
raw=json.loads((root/'cpu-retained/ab-adjacent-runs.json').read_text())
for suite in dict.fromkeys(r['suite'] for r in raw):
 for i in range(len(next(r for r in raw if r['suite']==suite)['results'])):
  obs=[r['results'][i] for r in raw if r['suite']==suite]
  a=[r['results'][i]['meanUs'] for r in raw if r['suite']==suite and r['engine']=='M15'];b=[r['results'][i]['meanUs'] for r in raw if r['suite']==suite and r['engine']=='M16']
  add(suite+'/'+str(i),a,b,[load(r[k]) for r in obs for k in ['uptimeBefore','uptimeAfter']],[r.get('peakUs') for r in obs],{k:v for k,v in obs[0].items() if k in ['kind','voice','width','oversampling','variant','mode','pattern','song']})
for family in ['empty','padding','busy','lanes','rows','tails','overload']:
 records=json.loads((root/f'cpu-expanded/gates-{family}.json').read_text())['results'];groups={}
 for r in records:
  parts=r['label'].split('/')
  if family in ['empty','padding']:parts.pop(2)
  groups.setdefault('/'.join(parts),[]).append(r)
 for label,rs in groups.items():
  add('m16/'+label,[r['meanUs'] for r in rs if r['build']=='before'],[r['meanUs'] for r in rs if r['build']=='after'],[load(r[k]) for r in rs for k in ['before','after']],[r['peakUs'] for r in rs])
raw=json.loads((root/'cpu-m17-retained.json').read_text())
for kind in dict.fromkeys(r['kind'] for r in raw):
 rs=[r for r in raw if r['kind']==kind];add('m17/'+kind,[r['meanUs'] for r in rs if r['build']=='m17'],[r['meanUs'] for r in rs if r['build']=='m18'],[load(r[k]) for r in rs for k in ['before','after']],[r['peakUs'] for r in rs])
(dest/'cpu-summary.json').write_text(json.dumps(rows,indent=2)+'\n')
new=json.loads((root/'cpu-new.json').read_text());services=json.loads((root/'cpu-services.json').read_text())
assert (len(rows),len(new),len(services))==(196,124,44), 'Timing campaign incomplete'
assert not any('error' in r for r in new+services), 'A timing fixture failed structurally; inspect raw results'
indexed={r['label']:r for r in new}
for r in new:
 r['declaredOverload']=bool(r.get('all') and r.get('slots')==4)
 parts=r['label'].split('/');reference=None
 if parts[0]=='eq': reference='/'.join(parts[:3]+['0','0']+parts[5:])
 elif parts[0] in ['lanes','transitions']: reference='/'.join(['eq']+parts[1:3]+['0','0']+(['96k'] if '96k' in parts else []))
 elif parts[0]=='width' and 'bypass' not in parts: reference=r['label'].replace('/96k','')+'/bypass'+('/96k' if '96k' in parts else '')
 elif parts[0]=='lfo': reference='/'.join(parts[:3]+['0']+parts[4:])
 if reference in indexed and reference!=r['label']:
  r['baseline']=reference;r['incrementUs']=r['meanUs']-indexed[reference]['meanUs']
for name,rs in [('cpu-new.json',new),('cpu-services.json',services)]:
 (dest/name).write_text(json.dumps([{k:v for k,v in r.items() if k not in ['cold','times','samples']} for r in rs],indent=2)+'\n')
fails=sum(r['medianRatio']>1.01 for r in rows)
lines=[f'Five alternating pairs completed for **{len(rows)} retained audio workloads**. **{fails} medians exceed 1.01**. No miss is waived.','', '| Retained workload | M17 µs | M18 µs | Paired ratio | 1-minute load |','| --- | ---: | ---: | ---: | --- |']
for r in rows:
 ratio=f"{r['medianRatio']:.5f}";ratio=f'**{ratio}**' if r['medianRatio']>1.01 else ratio
 lines.append(f"| {r['workload']} | {r['m17MedianUs']:.2f} | {r['m18MedianUs']:.2f} | {ratio} | {r['loadMin']:.2f}–{r['loadMax']:.2f} |")
padding=[]
for family in ['empty','padding']:
 records=json.loads((root/f'cpu-expanded/gates-{family}.json').read_text())['results']
 groups={}
 for r in records:
  if r['build']!='after':continue
  parts=r['label'].split('/')
  key=(parts[1],parts[2]);groups.setdefault(key,[]).append(r)
 for variant in dict.fromkeys(k[0] for k in groups):
  for bank in (['A16','B16'] if family=='padding' else ['64']):
   deltas=[];budgets=[]
   for pair in range(5):
    rs=groups[(variant,str(pair))]
    base=next(r for r in rs if r['n']==16)
    extra=next(r for r in rs if r['n']==64 and (family=='empty' or r['label'].endswith('/'+bank)))
    deltas.append(extra['meanUs']-base['meanUs']);budgets.append(min(25,base['meanUs']*.05))
   padding.append(dict(workload=f'{family}/{variant}/{bank}',deltasUs=deltas,budgetsUs=budgets,medianDeltaUs=statistics.median(deltas),medianBudgetUs=statistics.median(budgets),pass_=statistics.median([a-b for a,b in zip(deltas,budgets)])<=0))
(dest/'cpu-padding.json').write_text(json.dumps(padding,indent=2)+'\n')
lines+=['','Candidate N64 minus matched N16 padding costs, median of five observations; the budget is min(25 µs, 5% of that N16 mean).','', '| Padding workload | Extra µs | Budget µs | Gate |','| --- | ---: | ---: | --- |']
for r in padding:lines.append(f"| {r['workload']} | {r['medianDeltaUs']:.3f} | {r['medianBudgetUs']:.3f} | {'pass' if r['pass_'] else '**MISS**'} |")
lines+=['','| New workload | Mean µs | Peak µs | Increment µs | Primary/fade voices | Active strips min–max | Load before–after | Gate |','| --- | ---: | ---: | ---: | --- | --- | --- | --- |']
for r in new:
 occ=r['occupancy'];increment=f"{r['incrementUs']:.2f}" if 'incrementUs' in r else '—';lines.append(f"| {r['label']} | {r['meanUs']:.2f} | {r['peakUs']:.2f} | {increment} | {occ&255}/{(occ>>8)&255} | {r['minStrips']}–{r['maxStrips']} | {load(r['before']):.2f}–{load(r['after']):.2f} | {'stress' if r['declaredOverload'] else 'pass' if r['pass'] else '**MISS**'} |")
lines+=['','| Service / chase / preroll workload | Mean µs | Peak µs | Prefix total ms | Load before–after | Gate |','| --- | ---: | ---: | ---: | --- | --- |']
for r in services:
 mean=f"{r['meanUs']:.2f}" if 'meanUs' in r else '—';total=f"{r['totalMs']:.2f}" if 'totalMs' in r else '—'
 lines.append(f"| {r['label']} | {mean} | {r['peakUs']:.2f} | {total} | {load(r['before']):.2f}–{load(r['after']):.2f} | {'pass' if r['pass'] else '**MISS**'} |")
(root/'cpu-tables.md').write_text('\n'.join(lines)+'\n')
print(json.dumps({'retained':len(rows),'relativeMisses':fails,'new':len(new),'newMisses':sum(not r['pass'] and not r['declaredOverload'] for r in new),'declaredOverload':sum(r['declaredOverload'] for r in new),'services':len(services),'serviceMisses':sum(not r['pass'] for r in services),'loadMin':min(r['loadMin'] for r in rows),'loadMax':max(r['loadMax'] for r in rows)}))
