#!/usr/bin/env python3
"""Summarize one complete campaign only; no pooling across interrupted runs."""
from pathlib import Path
import os,json,statistics,re,csv,sys
base=Path(os.environ['TMPDIR'])/'m19'/os.environ.get('M19_RUN','resume-3')
dest=Path('tests/fixtures/m19');median=statistics.median
layout=json.loads((base/'campaign-layout.json').read_text()) if (base/'campaign-layout.json').exists() else {}
gates=base/layout.get('gates','.')
diagnostic=base/layout.get('diagnostic','diagnostic')
partial='--partial' in sys.argv
if not partial:assert (base/'COMPLETE').exists(), 'CPU campaign is incomplete'
def load(p):return json.loads(p.read_text())
def loads(rs):
 a=[]
 for r in rs:
  for k in ['before','after','uptimeBefore','uptimeAfter']:
   if r.get(k):
    m=re.search(r'load average: ([\d.]+)',r[k])
    if m:a.append(float(m[1]))
 return [min(a),max(a)] if a else [None,None]
def collect(folder,scaled_only=False):
 records=[]
 def add(family,label,pairs,ordinary=True,sr=48000):
  if len(pairs)!=5:
   if partial:return
   raise AssertionError((family,label,len(pairs)))
  ratios=[b['meanUs']/a['meanUs'] for a,b in pairs]
  misses=[i for i,(_,r) in enumerate(pairs) if (r['peakUs']>=128/sr*1e6 if sr==96000 else r['meanUs']>=950)]
  records.append(dict(family=family,label=label,ordinary=ordinary,sr=sr,ratios=ratios,medianRatio=median(ratios),relativePass=median(ratios)<=1.01,baselineMedianUs=median(a['meanUs'] for a,b in pairs),candidateMedianUs=median(b['meanUs'] for a,b in pairs),candidateMaxMeanUs=max(b['meanUs'] for a,b in pairs),candidatePeakUs=max(b['peakUs'] for a,b in pairs),absoluteMissPairs=misses if ordinary else [],stressAboveBudgetPairs=misses if not ordinary else [],load=loads([r for pair in pairs for r in pair])))
 p=folder/'retained.json'
 if p.exists() and not scaled_only:
  data=load(p)
  for suite in sorted({r['suite'] for r in data}):
   runs=[r for r in data if r['suite']==suite]
   if partial and len(runs)!=5:continue
   for i in range(len(runs[0]['results'])//2):
    pairs=[tuple([r for r in run['results'] if r['engine']==e][i] for e in ['M15','M16']) for run in runs]
    r=pairs[0][0];label={k:v for k,v in r.items() if k not in ['meanUs','peakUs','editMeanUs','engine','uptimeBefore','uptimeAfter','load','effectiveLanes','exponentialLanes']}
    add(suite,json.dumps(label,sort_keys=True),pairs)
 for family in ([] if scaled_only else ['empty','padding','busy','lanes','rows','tails','overload']):
  p=folder/f'gates-{family}.json'
  if not p.exists():continue
  groups={}
  for r in load(p)['results']:
   label=r['label'];pair=r['pair']
   if family in ['empty','padding']:
    parts=label.split('/');pair=int(parts[2]);parts.pop(2);label='/'.join(parts)
   groups.setdefault(label,{}).setdefault(pair,{})[r['build']]=r
  for label,runs in groups.items():
   if partial and (len(runs)!=5 or any(len(v)!=2 for v in runs.values())):continue
   add('expanded-'+family,label,[(v['before'],v['after']) for k,v in sorted(runs.items())],not (family=='overload' or family=='rows' and label.endswith('/true')))
 for file,family,key,a,b in ([] if scaled_only else [('m17.json','m17','kind','m17','m18'),('cpu-new.json','m18-new','label','m18','m19')]):
  p=folder/file
  if not p.exists():continue
  data=load(p)
  for label in sorted({r[key] for r in data}):
   group=[r for r in data if r[key]==label]
   if partial and len(group)!=10:continue
   add(family,label,[(next(r for r in group if r['pair']==i and r['build']==a),next(r for r in group if r['pair']==i and r['build']==b)) for i in range(5)],label!='tails/all64/4',group[0].get('sr',48000))
 p=folder/'scaled.json'
 if p.exists():
  data=load(p)
  for i in range(8):
   add('diagnostic-scaled',str(i),[tuple([r for r in run['results'] if r['engine']==e][i] for e in ['M15','M16']) for run in data])
 return records
rows=collect(base/'cpu');aa=collect(base/'aa');diag=collect(diagnostic,True) if (diagnostic/'scaled.json').exists() else []
if (base/'aa-diagnostic/scaled.json').exists():aa+=collect(base/'aa-diagnostic',True)
# Diagnostic retained/new occupancy passes have one pair, not five. Only scaled
# diagnostic timing is included in the five-pair summary.
summary=[]
for family in dict.fromkeys(r['family'] for r in rows+diag):
 rs=[r for r in rows+diag if r['family']==family];controls=[r for r in aa if r['family']==family];ar=[v for r in controls for v in r['ratios']]
 summary.append(dict(family=family,cases=len(rs),ordinary=sum(r['ordinary'] for r in rs),relativeMisses=sum(r['ordinary'] and not r['relativePass'] for r in rs),stressRatioMisses=sum(not r['ordinary'] and not r['relativePass'] for r in rs),absoluteMissCases=sum(bool(r['absoluteMissPairs']) for r in rs),absoluteMissRuns=sum(len(r['absoluteMissPairs']) for r in rs),worstMedianRatio=max(r['medianRatio'] for r in rs),load=[min(r['load'][0] for r in rs),max(r['load'][1] for r in rs)],aaCases=len(controls),aaLoad=[min(r['load'][0] for r in controls),max(r['load'][1] for r in controls)] if controls else None,aaRatioRange=[min(ar),max(ar)] if ar else None,aaMedianRange=[min(r['medianRatio'] for r in controls),max(r['medianRatio'] for r in controls)] if controls else None))
print(json.dumps(summary,indent=2))
if partial:sys.exit(0)
assert len(rows)==312,len(rows)
assert len(diag)==8,len(diag)
# Every miss stays in the per-case file, including individual absolute runs.
def write_csv(path,records):
 with path.open('w') as f:
  writer=csv.DictWriter(f,fieldnames=list(records[0]));writer.writeheader()
  writer.writerows({k:json.dumps(v) if isinstance(v,(list,dict)) else v for k,v in r.items()} for r in records)
write_csv(dest/'cpu-audio.csv',rows+diag)
write_csv(dest/'cpu-aa.csv',aa)
(dest/'cpu-summary.json').write_text(json.dumps(summary,indent=2)+'\n')
(dest/'cpu-paired.json').write_text(json.dumps(rows+diag,separators=(',',':'))+'\n')
padding=[];starts=[];high=[];service=load(gates/'gates-service.json')
for family in ['padding','starts','high']:
 data=load(gates/f'gates-{family}.json')
 if family=='starts':
  for r in data:r['totalPreparationCpuUs']=r['totalUs']+sum(v['requestUs'] for v in r['samples'][10:])/10
 for label in sorted({r['label'] for r in data}):
  group=[r for r in data if r['label']==label]
  if family=='high':
   assert len(group)==10
   repeated=[[r for r in group if r['pair']==i] for i in range(5)]
   repeatRatios=[b['meanUs']/a['meanUs'] for a,b in repeated]
   high.append(dict(label=label,repeatRatios=repeatRatios,repeatMedianRatio=median(repeatRatios),maxMeanUs=max(r['meanUs'] for r in group),peakUs=max(r['peakUs'] for r in group),coldTriggerPeakUs=max((v for r in group for v in r.get('coldTriggerUs',[])),default=0),coldGroupPeakUs=max(v for r in group for v in r['cold']),absoluteMissRuns=sum(r['meanUs']>=950 for r in group),absoluteMissObservations=[{'pair':r['pair'],'meanUs':r['meanUs'],'peakUs':r['peakUs']} for r in group if r['meanUs']>=950],load=loads(group),pcmRepeatPass=all([r for r in group if r['pair']==i][0]['pcm']==[r for r in group if r['pair']==i][1]['pcm'] for i in range(5))))
   continue
  assert len(group)==10
  pairs=[(next(r for r in group if r['pair']==i and r['m']==16),next(r for r in group if r['pair']==i and r['m']==64)) for i in range(5)]
  metrics=['meanUs'] if family=='padding' else ['meanUs','totalPreparationCpuUs','prefixMeanUs','hiddenMeanUs','wallMeanUs']
  r=dict(label=label,load=loads(group),pcmPass=all(a['pcm']==b['pcm'] for a,b in pairs))
  for metric in metrics:
   ratios=[b[metric]/a[metric] if a[metric] else 1 for a,b in pairs]
   r[metric+'Ratios']=ratios;r[metric+'MedianRatio']=median(ratios)
  r['relativePass']=all(r[metric+'MedianRatio']<=1.01 for metric in metrics if metric!='wallMeanUs')
  if family=='padding':r.update(maxMeanUs=max(v['meanUs'] for v in group),peakUs=max(v['peakUs'] for v in group),absoluteMissRuns=sum(v['meanUs']>=950 for v in group),absoluteMissPairs=[{'pair':v['pair'],'m':v['m']} for v in group if v['meanUs']>=950],meansUsM16=[a['meanUs'] for a,b in pairs],meansUsM64=[b['meanUs'] for a,b in pairs],peaksUsM16=[a['peakUs'] for a,b in pairs],peaksUsM64=[b['peakUs'] for a,b in pairs]);padding.append(r)
  else:
   n,inserts,sr,preroll=label.split('/');sr=int(sr);preroll=int(preroll)
   r.update(prefixPeakUs=max(v['prefixPeakUs'] for v in group),hiddenPeakUs=max(v['hiddenPeakUs'] for v in group),scheduledMs=max(v['scheduledMs'] for v in group),totalPeakMs=max(max(s['wallUs'] for s in v['samples'][10:])/1000 for v in group))
   r['prefixMissPairs']=[{'pair':v['pair'],'m':v['m']} for v in group if v['prefixPeakUs']>=900];r['hiddenMissPairs']=[{'pair':v['pair'],'m':v['m']} for v in group if preroll and v['hiddenPeakUs']>=(2000 if sr==48000 else 1000)];r['controlMissPairs']=[{'pair':v['pair'],'m':v['m']} for v in group if not preroll and (v['scheduledMs']>=100 or max(s['wallUs'] for s in v['samples'][10:])>=100000)];r['prefixMiss']=r['prefixPeakUs']>=900;r['hiddenMiss']=r['hiddenPeakUs']>=(2000 if sr==48000 else 1000) if preroll else False;r['controlLaunchMiss']=(r['totalPeakMs']>=100 or r['scheduledMs']>=100) if not preroll else False;starts.append(r)
service=[{**{k:v for k,v in r.items() if k not in ['times','cold']},'missSampleIndices':[i for i,v in enumerate(r['times']) if v>=128/int(r['label'].split('/')[0])*1e6]} for r in service]
for name,rs in [('padding',padding),('starts',starts),('high',high),('service',service)]:
 write_csv(dest/f'cpu-{name}.csv',rs)
(dest/'cpu-m19-summary.json').write_text(json.dumps({'padding':{'cases':len(padding),'relativeMisses':sum(not r['relativePass'] for r in padding),'absoluteMissCases':sum(r['absoluteMissRuns']>0 for r in padding),'pcmPass':all(r['pcmPass'] for r in padding)},'starts':{'cases':len(starts),'relativeMisses':sum(not r['relativePass'] for r in starts),'prefixMisses':sum(r['prefixMiss'] for r in starts),'hiddenMisses':sum(r['hiddenMiss'] for r in starts),'controlLaunchMisses':sum(r['controlLaunchMiss'] for r in starts),'pcmPass':all(r['pcmPass'] for r in starts)},'high':{'cases':len(high),'repeatMedianRange':[min(r['repeatMedianRatio'] for r in high),max(r['repeatMedianRatio'] for r in high)],'absoluteMissCases':sum(r['absoluteMissRuns']>0 for r in high),'pcmPass':all(r['pcmRepeatPass'] for r in high)},'service':{'cases':len(service),'misses':sum(not r['pass'] for r in service)}},indent=2)+'\n')
