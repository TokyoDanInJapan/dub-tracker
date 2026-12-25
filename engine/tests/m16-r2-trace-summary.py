"""Correlate callback intervals with GC and V8 compile intervals; keep all peaks."""
import json,os,re
from pathlib import Path
base=Path(os.environ.get('M16_R2_DIR',str(Path(os.environ['TMPDIR'])/'m16/round2')));results=[]
for path in sorted(base.glob('trace-*-*.log')):
 records=[]
 for line in path.read_text().splitlines():
  try:r=json.loads(line)
  except (ValueError,TypeError):continue
  if isinstance(r,dict):records.append(r)
 clock=next((r for r in records if r.get('diagnostic')=='clock-map'),None)
 if clock is None:continue
 events=[]
 for trace in Path(clock['traceDir']).glob('node_trace.*.log'):
  events.extend(json.loads(trace.read_text())['traceEvents'])
 main_tids={e['tid'] for e in events if e.get('name')=='thread_name' and e.get('args',{}).get('name')=='JavaScriptMainThread'}
 offset=clock['hrtimeUs']-clock['performanceMs']*1000
 intervals=[];stacks={}
 for event in events:
  key=(event.get('pid'),event.get('tid'),event.get('name'))
  if event.get('ph')=='B':stacks.setdefault(key,[]).append(event['ts'])
  elif event.get('ph')=='E' and stacks.get(key):
   start=stacks[key].pop();intervals.append({'name':event['name'],'tid':event.get('tid'),'startMs':(start-offset)/1000,'durationMs':(event['ts']-start)/1000})
  elif event.get('ph')=='X':intervals.append({'name':event['name'],'tid':event.get('tid'),'startMs':(event['ts']-offset)/1000,'durationMs':event.get('dur',0)/1000})
 for interval in intervals:interval['mainThread']=interval['tid'] in main_tids
 gc=[r for r in records if r.get('diagnostic')=='gc']
 jit=[r for r in intervals if re.search('compil|optimiz|maglev|turbofan|baseline',r['name'],re.I)]
 slow=[]
 for r in records:
  if r.get('diagnostic')!='slow-callback':continue
  start=r['startMs'];end=start+r['wallUs']/1000
  overlaps=lambda e:e['startMs']<end and e['startMs']+e['durationMs']>start
  slow.append({**r,'offCpuUs':r['wallUs']-r['cpuUs'],'gcOverlaps':[e for e in gc if overlaps(e)],'jitOverlaps':[e for e in jit if overlaps(e)]})
 results.append({'file':path.name,'clock':clock,'end':next((r for r in records if r.get('diagnostic')=='trace-end'),None),'preroll':[r for r in records if r.get('family')=='preroll'],'slowCallbacks':slow,'gcIntervals':gc,'jitIntervals':jit,'allV8Intervals':intervals})
(base/'trace-correlation.json').write_text(json.dumps(results,indent=2)+'\n')
for r in results:
 worst=max(r['slowCallbacks'],key=lambda x:x['wallUs'],default={})
 print(r['file'],json.dumps(worst), 'gc',len(r['gcIntervals']),'jit',len(r['jitIntervals']))
# Compact review artifact; complete intervals and all callbacks stay in raw data.
def overlap_us(callback, events):
 start=callback['startMs'];end=start+callback['wallUs']/1000
 spans=sorted((max(start,e['startMs']),min(end,e['startMs']+e['durationMs'])) for e in events)
 total=0.;right=start
 for left,stop in spans:
  if stop>right:total+=max(0.,stop-max(left,right));right=stop
 return total*1000
compact=[];table=[]
for r in results:
 worst=max(r['slowCallbacks'],key=lambda x:x['wallUs'],default=None)
 row={'file':r['file'],'loadBefore':r['clock'].get('load'),'loadAfter':(r['end'] or {}).get('load'),'preroll':r['preroll'],'slowCallbackCount':len(r['slowCallbacks']),'gcIntervalCount':len(r['gcIntervals']),'jitIntervalCount':len(r['jitIntervals']),'worstCallback':worst}
 if worst:
  row['gcOverlapUs']=overlap_us(worst,worst['gcOverlaps'])
  row['mainJitOverlapUs']=overlap_us(worst,[e for e in worst['jitOverlaps'] if e['mainThread']])
  row['backgroundJitOverlapUs']=overlap_us(worst,[e for e in worst['jitOverlaps'] if not e['mainThread']])
  load='; '.join('/'.join(f'{v:.2f}' for v in a) for a in [row['loadBefore'],row['loadAfter']] if a)
  table.append([r['file'],str(worst['sr'])+'/'+str(worst['rows'])+'/'+worst['kind'],f"{worst['wallUs']:.2f}",f"{worst['cpuUs']:.2f}",f"{worst['offCpuUs']:.2f}",f"{row['gcOverlapUs']:.2f}",f"{row['mainJitOverlapUs']:.2f}",worst['involuntary'],load])
 compact.append(row)
out=Path('tests/fixtures/m16/round2');out.mkdir(parents=True,exist_ok=True)
(out/'trace-summary.json').write_text(json.dumps(compact,indent=2)+'\n')
headers=['Trace','Hz / rows / callback','Wall µs','Thread CPU µs','Off CPU µs','GC overlap µs','Main JIT overlap µs','Involuntary switches','Load before; after (1/5/15)']
(base/'trace-table.md').write_text('### Retained preroll diagnostics\n\nEach row is the largest measured slow callback in one trace. Overlap durations are clipped unions, not sums of nested V8 events. Background compiler activity is retained in JSON but is not classified as main-thread blocking. Thread CPU spans include the snapshot bracketing overhead; small negative off-CPU differences are measurement noise. These instrumented runs do not replace the ordinary gates.\n\n'+'\n'.join(['| '+' | '.join(headers)+' |','| '+' | '.join(['---']*len(headers))+' |']+['| '+' | '.join(map(str,row))+' |' for row in table])+'\n')
