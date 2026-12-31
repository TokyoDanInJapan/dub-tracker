#!/usr/bin/env python3
"""Summarize all observations; peaks are maxima, paired ratios are medians."""
import collections, hashlib, json, os, re, statistics
from pathlib import Path
root=Path(__file__).resolve().parents[1]
base=Path(os.environ['TMPDIR'])/'m18/round2'
raw=Path(os.environ.get('M18_RESULTS', str(base/os.environ.get('CAMPAIGN','final-r2'))))
out=root/'tests/fixtures/m18/round2';out.mkdir(exist_ok=True)
med=statistics.median
groups=collections.defaultdict(lambda:collections.defaultdict(dict))
for path in sorted(raw.glob('gates-*.json')):
 if path.name=='gates-progress.json':continue
 for r in json.loads(path.read_text())['results']:
  label=r['label'];pair=r['pair']
  if label.startswith(('empty/','padding/')):
   p=label.split('/');pair=int(p.pop(2));label='/'.join(p)
  assert 'error' not in r,r
  build={'before':'m17','r1':'r1','after':'r2'}[r['build']]
  assert build not in groups['m16/'+label][pair],(label,pair,build,'duplicate observation')
  groups['m16/'+label][pair][build]=r
if (raw/'retained.json').exists():
 for run in json.loads((raw/'retained.json').read_text()):
  for name,build in [('M15','m17'),('R1','r1'),('M16','r2')]:
   rows=[r for r in run['results'] if r['engine']==name]
   for i,r in enumerate(rows):
    key=run['suite']+'/'+str(i)
    assert build not in groups[key][run['pair']],(key,run['pair'],build,'duplicate observation')
    groups[key][run['pair']][build]=r
if (raw/'m17.json').exists():
 for r in json.loads((raw/'m17.json').read_text()):groups['m17/'+r['kind']][r['pair']][{'m17':'m17','r1':'r1','m18':'r2'}[r['build']]]=r
retained=[]
for label,pairs in groups.items():
 if any(set(p)!=set(['m17','r1','r2']) for p in pairs.values()):raise ValueError(label)
 ratios={b:[p['r2']['meanUs']/p[b]['meanUs'] for p in pairs.values()] for b in ['m17','r1']}
 overload=label.startswith('m16/overload/') or label.startswith('m16/rows/') and label.endswith('/true')
 retained.append(dict(label=label,overload=overload,pairs=len(pairs),means={b:med(p[b]['meanUs'] for p in pairs.values()) for b in ['m17','r1','r2']},ratios=ratios,ratioM17=med(ratios['m17']),ratioR1=med(ratios['r1']),ratioR1M17=med(p['r1']['meanUs']/p['m17']['meanUs'] for p in pairs.values())))
ordinary=[r for r in retained if not r['overload']]
if not os.environ.get('ALLOW_PARTIAL'):
 assert len(ordinary)==189,(len(ordinary),'ordinary retained cases')
 assert len(retained)==196,(len(retained),'all retained cases')
 assert all(r['pairs']==5 for r in retained),'five retained pairs required'
def ratios(rows):
 return {'count':len(rows),'medianM17':med(r['ratioM17'] for r in rows),'medianR1':med(r['ratioR1'] for r in rows),'round1MedianM17':med(r['ratioR1M17'] for r in rows),'missM17':sum(r['ratioM17']>1.01 for r in rows),'minM17':min(r['ratioM17'] for r in rows),'maxM17':max(r['ratioM17'] for r in rows)}
summary={'retained':ratios(ordinary) if ordinary else {},'retainedAll':ratios(retained) if retained else {}}
(out/'retained.json').write_text(json.dumps(retained,indent=2)+'\n')
tables=[]
if ordinary:
 tables+=['| Retained family | Workloads | R1 / M17 | R2 / M17 | R2 / R1 | R2 above 1.01 / M17 |','| --- | ---: | ---: | ---: | ---: | ---: |']
 families=collections.defaultdict(list)
 for r in ordinary:families['/'.join(r['label'].split('/')[:2]) if r['label'].startswith('m16/') else r['label'].split('/')[0]].append(r)
 for name,rows in families.items():
  d=ratios(rows);tables.append(f"| {name} | {d['count']} | {d['round1MedianM17']:.5f} | {d['medianM17']:.5f} | {d['medianR1']:.5f} | {d['missM17']} |")
 d=summary['retained'];tables.append(f"| **Ordinary total** | **{d['count']}** | **{d['round1MedianM17']:.5f}** | **{d['medianM17']:.5f}** | **{d['medianR1']:.5f}** | **{d['missM17']}** |")
new=[]
if (raw/'new.json').exists():
 by=collections.defaultdict(lambda:collections.defaultdict(dict))
 for r in json.loads((raw/'new.json').read_text()):by[r['label']][r['pair']][r['build']]=r
 tables+=['','| New workload | R1 mean µs | R2 mean µs | Paired R2/R1 | R2 peak µs | Gate |','| --- | ---: | ---: | ---: | ---: | --- |']
 for label,pairs in by.items():
  assert all(set(p)=={'r1','r2'} for p in pairs.values()),label
  if not os.environ.get('ALLOW_PARTIAL'):assert len(pairs)==3,(label,'three new/service pairs required')
  hashes={r['pcm'] for p in pairs.values() for r in p.values()};assert len(hashes)==1,(label,hashes)
  means={b:med(p[b]['meanUs'] for p in pairs.values()) for b in ['r1','r2']};peak=max(p['r2']['peakUs'] for p in pairs.values());sr=next(iter(pairs.values()))['r2'].get('sr',48000)
  stress=label=='tails/all64/4';passed=peak<128/96000*1e6 if sr==96000 else means['r2']<950
  d=dict(label=label,means=means,peakUs=peak,ratio=med(p['r2']['meanUs']/p['r1']['meanUs'] for p in pairs.values()),sr=sr,passGate=passed,stress=stress,pcm=next(iter(hashes)))
  new.append(d);tables.append(f"| {label} | {means['r1']:.2f} | {means['r2']:.2f} | {d['ratio']:.4f} | {peak:.2f} | {'stress' if stress else 'pass' if passed else '**MISS**'} |")
 summary['new']={str(sr):{'count':sum(r['sr']==sr and not r['stress'] for r in new),'miss':sum(r['sr']==sr and not r['stress'] and not r['passGate'] for r in new)} for sr in [48000,96000]}
if not os.environ.get('ALLOW_PARTIAL'):assert len(new)==124,(len(new),'new workloads')
(out/'new.json').write_text(json.dumps(new,indent=2)+'\n')
services=[]
if (raw/'service.json').exists():
 by=collections.defaultdict(lambda:collections.defaultdict(dict))
 for r in json.loads((raw/'service.json').read_text()):by[r['label']][r['pair']][r['build']]=r
 tables+=['','| Service / chase / preroll | R1 peak µs | R2 mean µs | R2 peak µs | R2 prefix total ms | Gate |','| --- | ---: | ---: | ---: | ---: | --- |']
 for label,pairs in by.items():
  assert all(set(p)=={'r1','r2'} for p in pairs.values()),label
  if not os.environ.get('ALLOW_PARTIAL'):assert len(pairs)==3,(label,'three new/service pairs required')
  assert all('error' not in r for p in pairs.values() for r in p.values()),label
  peaks={b:max(p[b]['peakUs'] for p in pairs.values()) for b in ['r1','r2']};kind=label.split('/')[0]
  mean=med(p['r2']['meanUs'] for p in pairs.values()) if kind=='service' else None
  total=max(p['r2']['totalMs'] for p in pairs.values()) if kind=='prefix' else None
  limit=900 if kind=='prefix' else 2000 if kind=='preroll' and '/48000/' in label else 1000 if kind=='preroll' else 128/(96000 if '/96000/' in label else 48000)*1e6
  passed=peaks['r2']<limit and (total is None or total<100)
  d=dict(label=label,kind=kind,meanUs=mean,peaks=peaks,totalMs=total,passGate=passed,limitUs=limit,pairedPeakRatio=med(p['r2']['peakUs']/p['r1']['peakUs'] for p in pairs.values()),pairedMeanRatio=med(p['r2']['meanUs']/p['r1']['meanUs'] for p in pairs.values()) if kind=='service' else None,pairedTotalRatio=med(p['r2']['totalMs']/p['r1']['totalMs'] for p in pairs.values()) if kind=='prefix' else None);services.append(d)
  tables.append(f"| {label} | {peaks['r1']:.2f} | {f'{mean:.2f}' if mean is not None else '—'} | {peaks['r2']:.2f} | {f'{total:.2f}' if total is not None else '—'} | {'pass' if passed else '**MISS**'} |")
 summary['services']={k:{'count':sum(r['kind']==k for r in services),'miss':sum(r['kind']==k and not r['passGate'] for r in services)} for k in ['service','prefix','preroll']}
if not os.environ.get('ALLOW_PARTIAL'):assert len(services)==44,(len(services),'service workloads')
(out/'services.json').write_text(json.dumps(services,indent=2)+'\n')
focused_files=sorted((raw if os.environ.get('M18_RESULTS') else base).glob('final-steady*.json'))
if focused_files:
 focused_groups={}
 for path in focused_files:
  for r in json.loads(path.read_text()):focused_groups[(path.name,r['pair'],r['width'],r['slots'],r['build'])]=r['meanUs']
 trials=sorted({(name,pair) for name,pair,width,slots,build in focused_groups})
 focused={'sets':len(focused_files),'pairs':len(trials),'costs':[],'noInsert':[]}
 for width in [0,2]:
  for baseline in ['m17','r1']:
   values=[focused_groups[name,pair,width,0,'r2']/focused_groups[name,pair,width,0,baseline] for name,pair in trials]
   focused['noInsert'].append(dict(width=width,baseline=baseline,median=med(values),ratios=values))
  for build in ['r1','r2']:
   for slots in [1,4]:
    values=[(focused_groups[name,pair,width,slots,build]-focused_groups[name,pair,width,0,build])/(16*slots) for name,pair in trials]
    focused['costs'].append(dict(width=width,build=build,slots=slots,medianUs=med(values),minUs=min(values),maxUs=max(values),values=values))
 (out/'focused.json').write_text(json.dumps(focused,indent=2)+'\n')
 summary['focused']=focused
(raw/'tables.md').write_text('\n'.join(tables)+'\n');(out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
artifacts={str(p):{'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in list(raw.glob('*'))+focused_files if p.is_file()}
(out/'artifacts.json').write_text(json.dumps(artifacts,indent=2)+'\n')
print(json.dumps(summary,indent=2))
