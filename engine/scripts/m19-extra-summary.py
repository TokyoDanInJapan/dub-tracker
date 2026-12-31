#!/usr/bin/env python3
"""Compact retained service, A/A and channel-padding evidence from one run."""
from pathlib import Path
import os,json,csv,statistics,re
base=Path(os.environ['TMPDIR'])/'m19'/os.environ.get('M19_RUN','resume-3');dest=Path('tests/fixtures/m19');med=statistics.median
assert (base/'VALIDATION_COMPLETE').exists()
def load(p):return json.loads(p.read_text())
def loads(rs):
 a=[float(re.search(r'load average: ([\d.]+)',r[k])[1]) for r in rs for k in ['before','after']]
 return [min(a),max(a)]
def write(name,rows):
 with (dest/(name+'.csv')).open('w') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows({k:json.dumps(v) if isinstance(v,(list,dict)) else v for k,v in r.items()} for r in rows)
rows=[]
for aa in [False,True]:
 folder=base/('aa-services' if aa else 'retained-services');assert (folder/'COMPLETE').exists()
 for kind,file in [('focused','focused.json'),('services','cpu-services.json')]:
  data=load(folder/file)
  for r in data:
   if kind=='focused':r['label']=f"focused/{r['width']}/{r['slots']}"
  for label in sorted({r['label'] for r in data}):
   group=[r for r in data if r['label']==label];assert len(group)==10
   pairs=[tuple(next(r for r in group if r['pair']==i and r['build']==b) for b in ['m18','m19']) for i in range(5)]
   metrics=['meanUs'] if kind=='focused' else ['meanUs','peakUs'] if label.startswith('service/') else ['peakUs','totalMs'] if label.startswith('prefix/') else ['peakUs']
   row={'aa':aa,'label':label,'load':loads(group)}
   for metric in metrics:
    ratios=[b[metric]/a[metric] for a,b in pairs];row[metric+'Ratios']=ratios;row[metric+'MedianRatio']=med(ratios)
   candidate=[b for a,b in pairs]
   row.update(peakUs=max(r['peakUs'] for r in candidate),absoluteMissPairs=[r['pair'] for r in candidate if (r['meanUs']>=950 if kind=='focused' else not r['pass'])])
   rows.append(row)
# CSV union accounts for service/prefix/preroll's distinct timers.
keys=list(dict.fromkeys(k for r in rows for k in r));rows=[{k:r.get(k) for k in keys} for r in rows];write('cpu-retained-services',rows)
gate_aa=[]
for family in ['padding','starts']:
 data=load(base/'aa-gates'/f'gates-{family}.json')
 if family=='starts':
  for r in data:r['totalPreparationCpuUs']=r['totalUs']+sum(v['requestUs'] for v in r['samples'][10:])/10
 for label in sorted({r['label'] for r in data}):
  group=[r for r in data if r['label']==label];assert len(group)==10
  pairs=[[r for r in group if r['pair']==i] for i in range(5)]
  for metric in (['meanUs'] if family=='padding' else ['meanUs','totalPreparationCpuUs','prefixMeanUs','hiddenMeanUs','wallMeanUs']):
   ratios=[b[metric]/a[metric] for a,b in pairs]
   gate_aa.append(dict(family=family,label=label,metric=metric,ratios=ratios,medianRatio=med(ratios),range=[min(ratios),max(ratios)],load=loads(group)))
write('cpu-m19-aa',gate_aa)
channel=[]
for family in ['empty','padding']:
 data=load(base/'cpu'/f'gates-{family}.json')['results']
 for variant in dict.fromkeys(r['label'].split('/')[1] for r in data):
  for bank in (['64'] if family=='empty' else ['A16','B16']):
   deltas=[];budgets=[];obs=[]
   for pair in range(5):
    rs=[r for r in data if r['build']=='after' and r['label'].split('/')[1:3]==[variant,str(pair)]]
    a=next(r for r in rs if r['n']==16);b=next(r for r in rs if r['n']==64 and (family=='empty' or r['label'].endswith('/'+bank)))
    deltas.append(b['meanUs']-a['meanUs']);budgets.append(min(25,.05*a['meanUs']));obs.extend([a,b])
   channel.append(dict(label=f'{family}/{variant}/{bank}',deltasUs=deltas,budgetsUs=budgets,medianDeltaUs=med(deltas),medianExcessUs=med(a-b for a,b in zip(deltas,budgets)),missPairs=[i for i,(a,b) in enumerate(zip(deltas,budgets)) if a>b],load=loads(obs)))
write('cpu-channel-padding',channel)
summary={'retained':[],'aaGates':[],'channelPadding':{'cases':len(channel),'missCases':sum(bool(r['missPairs']) for r in channel),'missRuns':sum(len(r['missPairs']) for r in channel)}}
for family in ['focused','service','prefix','preroll']:
 group=[r for r in rows if not r['aa'] and r['label'].startswith(family+'/')];controls=[r for r in rows if r['aa'] and r['label'].startswith(family+'/')]
 metric='meanUs' if family in ['focused','service'] else 'peakUs';ar=[v for r in controls for v in r[metric+'Ratios']]
 summary['retained'].append(dict(family=family,cases=len(group),relativeMisses=sum(r[metric+'MedianRatio']>1.01 for r in group),worstMedianRatio=max(r[metric+'MedianRatio'] for r in group),absoluteMissCases=sum(bool(r['absoluteMissPairs']) for r in group),absoluteMissRuns=sum(len(r['absoluteMissPairs']) for r in group),aaCases=len(controls),aaLoad=[min(r['load'][0] for r in controls),max(r['load'][1] for r in controls)],aaRatioRange=[min(ar),max(ar)],aaMedianRange=[min(r[metric+'MedianRatio'] for r in controls),max(r[metric+'MedianRatio'] for r in controls)],load=[min(r['load'][0] for r in group),max(r['load'][1] for r in group)]))
for family in ['padding','starts']:
 for metric in dict.fromkeys(r['metric'] for r in gate_aa if r['family']==family):
  group=[r for r in gate_aa if r['family']==family and r['metric']==metric];ar=[v for r in group for v in r['ratios']]
  summary['aaGates'].append(dict(family=family,metric=metric,cases=len(group),range=[min(ar),max(ar)],medianRange=[min(r['medianRatio'] for r in group),max(r['medianRatio'] for r in group)],load=[min(r['load'][0] for r in group),max(r['load'][1] for r in group)]))
(dest/'cpu-extra-summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary,indent=2))
