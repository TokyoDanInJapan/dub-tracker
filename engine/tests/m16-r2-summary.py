"""Summarize every preserved round-two result; never filter failed runs."""
import json, csv, re, statistics as stat, hashlib
from pathlib import Path
import os
base=Path(os.environ.get('M16_R2_DIR',str(Path(os.environ['TMPDIR'])/'m16/round2')))
out=Path('tests/fixtures/m16/round2');out.mkdir(parents=True,exist_ok=True)
def read(p):return json.loads(Path(p).read_text())
def med(a):return stat.median(a)
def loads(rows):
 vals=[]
 for r in rows:
  for key in ['before','after','uptimeBefore','uptimeAfter']:
   m=re.search(r'load average: ([\d.]+), ([\d.]+), ([\d.]+)',r.get(key,''))
   if m:vals.append(tuple(map(float,m.groups())))
  if isinstance(r.get('load'),list):vals.append(r['load'])
 if not vals:return 'unrecorded'
 return ' / '.join(f'{min(v[i] for v in vals):.2f}–{max(v[i] for v in vals):.2f}' for i in range(3))
def table(headers,rows):return '\n'.join(['| '+' | '.join(headers)+' |','| '+' | '.join(['---']*len(headers))+' |']+['| '+' | '.join(map(str,r))+' |' for r in rows])
report=[];failures=[]
old=read('tests/fixtures/m16/cpu-retained.json')
new=read(base/'retained/cpu-retained.json')
runs=read(base/'retained/ab-adjacent-runs.json')
oldmap={r['workload']:r for r in old}
audio=[r for r in new if r['workload'].endswith('/meanUs') and ('/audio/' in r['workload'] or '/width-release-tails-settled-zero/' in r['workload'])]
records=[]
for r in audio:
 key=r['workload'];suite,index,_,_=key.split('/');rs=[x['results'][int(index)] for x in runs if x['suite']==suite]
 records.append([key,f"{oldmap[key]['medianRatio']:.4f}",f"{med(r['m15']):.2f}",f"{med(r['m16']):.2f}",f"{r['medianRatio']:.4f}",'PASS' if r['medianRatio']<=1.01 else 'FAIL',loads(rs)])
 if r['medianRatio']>1.01:failures.append([key,'paired ratio ≤1.01',f"{r['medianRatio']:.4f}",loads(rs)])
report.append('### Retained audio\n\n'+f"{sum(r['medianRatio']<=1.01 for r in audio)}/{len(audio)} pass; median paired ratio across workloads {med([r['medianRatio'] for r in audio]):.4f}.\n\n"+table(['Workload','R1 ratio','M15 median µs','R2 median µs','R2 ratio','Gate','Load 1 / 5 / 15'],records))
# Keep raw paired distributions as a separate small source artifact.
(out/'retained.json').write_text(json.dumps(new,indent=2)+'\n')
# Padding: compare identical declared-N variants within each original five-pair run.
rows=[]
for family in ['empty','padding']:
 before=read(Path(os.environ['TMPDIR'])/'m16/final'/f'gates-{family}.json')['results'];after=read(base/'gates'/f'gates-{family}.json')['results']
 for kind in (['stopped','steady','tails'] if family=='empty' else [False,True]):
  def matches(r):return r['variant']==kind if family=='empty' else bool(r['pattern'])==kind and r['busy'][0]==0
  summaries=[]
  for data in [before,after]:
   a=sorted([r for r in data if matches(r) and r['n']==16],key=lambda r:int(r['label'].split('/')[2]))
   b=sorted([r for r in data if matches(r) and r['n']==64],key=lambda r:int(r['label'].split('/')[2]))
   assert len(a)==len(b)==5
   delta=med([y['meanUs']-x['meanUs'] for x,y in zip(a,b)]);n16=med([x['meanUs'] for x in a]);n64=med([x['meanUs'] for x in b]);budget=min(25,.05*n16)
   summaries.append((n16,n64,delta,budget,loads(a+b),[y['meanUs']-x['meanUs'] for x,y in zip(a,b)]))
  a,b=summaries;label=f'{family}/{kind}'
  rows.append([label,f'{a[2]:.2f}',f'{b[0]:.2f}',f'{b[1]:.2f}',f'{b[2]:.2f}',f'{b[3]:.2f}','PASS' if b[2]<=b[3] else 'FAIL',', '.join(f'{v:.2f}' for v in b[5]),b[4]])
  if b[2]>b[3]:failures.append([label,f'padding ≤{b[3]:.3f} µs',f'{b[2]:.3f}',b[4]])
report.append('### Padding\n\n'+table(['Workload','R1 Δ µs','R2 N16 µs','R2 N64 µs','R2 paired Δ µs','Budget µs','Gate','Five paired Δ µs','Load'],rows))
all_final=[];paired=[]
for family in ['lanes','rows','tails','service']:
 d=read(base/'expanded'/f'gates-{family}.json')['results'];groups={}
 for r in d:groups.setdefault(r['label'],[]).append(r)
 rows=[]
 for label,rs in groups.items():
  a=sorted([r for r in rs if r['build']=='before'],key=lambda r:r['pair']);b=sorted([r for r in rs if r['build']=='after'],key=lambda r:r['pair']);assert len(a)==len(b)==5
  metric='peakUs' if family=='service' else 'meanUs'
  aa=[r[metric] for r in a];bb=[r[metric] for r in b];ratio=med([y/x for x,y in zip(aa,bb)])
  rows.append([label,f'{med(aa):.2f}',f'{med(bb):.2f}',f'{ratio:.4f}',f"{sum(r['pass'] for r in b)}/5",loads(rs)])
  paired.append({'label':label,'metric':metric,'before':aa,'after':bb,'ratio':ratio,'load':loads(rs)})
  all_final.extend(b)
 note='Rows ending in `/true` are overload timing diagnostics, with no 950 µs acceptance gate.\n\n' if family=='rows' else 'Mode 0 is edit and mode 1 replacement; hidden is the final boolean. This is the unmodified synchronous combined-service peak gate.\n\n' if family=='service' else ''
 report.append(f'### Paired {family}\n\n'+note+table(['Workload','Before median µs','After median µs','Paired ratio','Passing runs','Load'],rows))
(out/'paired-expanded.json').write_text(json.dumps(paired,indent=2)+'\n')
for family in ['empty','padding','busy','prefix','overload']:
 all_final.extend(read(base/'gates'/f'gates-{family}.json')['results'])
for file in ['scheduled-prefix.json','launch-gates.json']:
 data=read(base/'gates'/file)
 all_final.extend(data if isinstance(data,list) else data['results'])
# Every expanded failed gate, aggregated only across repetitions of exactly the same label.
failed={}
for r in all_final:
 if r.get('pass',False):continue
 label=r.get('label') or str({k:v for k,v in r.items() if k in ['family','busyCount','chase','sr','rows','song','points','set']})
 family=r['family']
 metrics=[('meanUs',950,1)] if family in ['audio','rows'] else [('peakUs',128/r['sr']*1e6,1)] if family=='service' else [('peakMs',2000 if r['sr']==48000 else 1000,1000)] if 'peakMs' in r else [(m,900 if m=='peakUs' else 100,1) for m in ['peakUs','totalMs','scheduledMs'] if m in r]
 for metric,limit,scale in metrics:
  if r[metric]*scale>=limit:failed.setdefault((label,metric,limit),[]).append((r,r[metric]*scale))
for (label,metric,limit),rs in failed.items():
 failures.append([label+'/'+('peakUs' if metric=='peakMs' else metric),f"<{limit:.3f} {'ms' if metric.endswith('Ms') and metric!='peakMs' else 'µs'}",f'{max(v for _,v in rs):.3f}',loads([r for r,_ in rs])])
cold=read(base/'gates/cold-ab.json')['results'];coldfails={}
for r in cold:
 if r['engine']!='M16':continue
 for trial in r['trials']:
  for metric,limit in [('peakUs',900),('totalMs',100),('latencyMs',100)]:
   if trial[metric]>=limit:coldfails.setdefault((r['variant'],trial['cold'],metric,limit),[]).append((r,trial[metric]))
for (variant,cold,metric,limit),rs in coldfails.items():failures.append([f'retained-cold/{variant}/cold={cold}/{metric}',f"<{limit:.3f} {'ms' if metric in ['totalMs','scheduledMs','latencyMs'] else 'µs'}",f'{max(v for _,v in rs):.3f}',loads([r for r,_ in rs])])
# Retained absolute gates, including named historical exceptions (not waived here).
groups={}
for run in runs:
 if run['engine']!='M16':continue
 for i,r in enumerate(run['results']):
  family=r.get('family',r.get('kind'))
  key=f"retained/{run['suite']}/{i}/{family}"
  metrics=[]
  if family in ['audio','width-release-tails-settled-zero']:metrics=[('meanUs',950,1)]
  elif family=='preroll':metrics=[('peakMs',2000 if r['sr']==48000 else 1000,1000)]
  elif family=='service':metrics=[('servicePeakUs',128/r['sr']*1e6,1)]
  elif family=='prefix':metrics=[('peakUs',900,1),('totalMs',100,1),('scheduledMs',100,1)]
  for metric,limit,scale in metrics:
   if r[metric]*scale>=limit:groups.setdefault((key,metric,limit),[]).append((r,r[metric]*scale))
for (key,metric,limit),rs in groups.items():failures.append([key+'/'+('peakUs' if metric=='peakMs' else metric),f"<{limit:.3f} {'ms' if metric in ['totalMs','scheduledMs','latencyMs'] else 'µs'}",f'{max(v for _,v in rs):.3f}',loads([r for r,_ in rs])])
report.append('### Every remaining failing gate\n\nPeaks are not discarded. Retained inherited exceptions remain failures in this inventory; their scope is unchanged. Rows aggregate repeated measurements of the same gate, using the largest failing value and the load envelope of those failures.\n\n'+table(['Gate','Limit','Worst failure','Load 1 / 5 / 15'],failures))
with (out/'failed-gates.csv').open('w') as f:
 w=csv.writer(f);w.writerow(['gate','limit','worst_failure','load']);w.writerows(failures)
# Full records include successful cases, every peak, occupancy, hashes and load.
(base/'expanded.json').write_text(json.dumps(all_final,indent=2)+'\n')
with (out/'expanded.csv').open('w') as f:
 fields=['label','family','pair','n','busyCount','variant','sr','rows','mode','hidden','meanUs','peakUs','peakMs','totalMs','scheduledMs','pass','load']
 w=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore');w.writeheader()
 for r in all_final:w.writerow({**r,'load':loads([r])})
(base/'round2-tables.md').write_text('\n\n'.join(report)+'\n')
print('retained',len(audio),'passes',sum(r['medianRatio']<=1.01 for r in audio),'failed gates',len(failures))
# Retained preroll peak distributions, in microseconds. They are not audio means.
preroll=[]
for r in new:
 if not r['workload'].endswith('/preroll/peakMs'):continue
 key=r['workload'];suite,index,_,_=key.split('/');rs=[x['results'][int(index)] for x in runs if x['suite']==suite];oldr=oldmap[key]
 preroll.append([key,f"{oldr['medianRatio']:.4f}",f"{max(oldr['m16'])*1000:.2f}",f"{max(r['m15'])*1000:.2f}",f"{max(r['m16'])*1000:.2f}",f"{r['medianRatio']:.4f}",loads(rs)])
with (base/'round2-tables.md').open('a') as f:f.write('\n### Retained preroll paired peaks\n\n'+table(['Workload','R1 peak ratio','R1 M16 max µs','R2 M15 max µs','R2 M16 max µs','R2 peak ratio','Load'],preroll)+'\n')
component=read(base/'gates/components.json');groups={}
for r in component['results']:groups.setdefault((r['sr'],r['mode'],r['hidden']),[]).append(r)
rows=[]
for key,rs in groups.items():
 a=[r for r in rs if r['build']=='originalDecoder'];b=[r for r in rs if r['build']=='final']
 for metric in ['copy','decode','apply','process','total']:
  aa=[stat.mean(x[metric] for x in r['records']) for r in a];bb=[stat.mean(x[metric] for x in r['records']) for r in b]
  rows.append([str(key),metric,f'{med(aa):.2f}',f'{med(bb):.2f}',f'{med([y/x for x,y in zip(aa,bb)]):.4f}',loads(rs)])
with (base/'round2-tables.md').open('a') as f:f.write('\n### Service component isolation\n\nValues are medians of five per-run component means; the complete component peaks and samples remain in the raw JSON. The original-decoder column shares final apply/render code, so only the decoder comparison isolates a production change.\n\n'+table(['Hz / mode / hidden','Component','Original decoder µs','Final µs','Paired ratio','Load'],rows)+'\n')
