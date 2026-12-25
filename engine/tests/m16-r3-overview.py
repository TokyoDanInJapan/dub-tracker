"""Compact target-by-target outcome from the complete frozen-build campaign."""
from pathlib import Path
import csv,json,os,statistics as st,re
base=Path(os.environ['TMPDIR'])/'m16/round3/final'
read=lambda p:json.loads(Path(p).read_text())
old=list(csv.DictReader(open('tests/fixtures/m16/round2/failed-gates.csv')))
oldmap={r['gate']:r for r in old}
def table(headers,rows):return '\n'.join(['| '+' | '.join(headers)+' |','| '+' | '.join(['---']*len(headers))+' |']+['| '+' | '.join(map(str,r))+' |' for r in rows])
def loads(rows):
 vals=[]
 for r in rows:
  for k in ['before','after','uptimeBefore','uptimeAfter']:
   m=re.search(r'load average: ([\d.]+), ([\d.]+), ([\d.]+)',r.get(k,''))
   if m:vals.append(tuple(map(float,m.groups())))
  if isinstance(r.get('load'),list):vals.append(r['load'])
 return ' / '.join(f'{min(v[i] for v in vals):.2f}–{max(v[i] for v in vals):.2f}' for i in range(3)) if vals else 'unrecorded'
parts=[]
audio=read(base/'retained/cpu-retained.json')
rows=[]
for i in [9,10,11,12,24,25,26]:
 key=f'm14-wasm/{i}/audio/meanUs';r=next(r for r in audio if r['workload']==key)
 rows.append([i,oldmap[key]['worst_failure'],f"{r['medianRatio']:.4f}",'PASS' if r['medianRatio']<=1.01 else 'FAIL'])
parts.append('### Seven retained relative targets\n\nThe frozen limit is a median paired ratio ≤1.01 against M15.\n\n'+table(['M14 case','Round 2 / M15','Round 3 / M15','Gate'],rows))
lanes=read(base/'expanded/gates-lanes.json')['results'];rows=[]
for oldr in old:
 if not oldr['gate'].startswith('lanes/'):continue
 label=oldr['gate'].removesuffix('/meanUs');rs=[r for r in lanes if r['label']==label and r['build']=='after']
 assert len(rs)==5,(label,len(rs))
 rows.append([label,oldr['worst_failure'],f"{max(r['meanUs'] for r in rs):.3f}",f"{sum(r['pass'] for r in rs)}/5",loads(rs)])
parts.append('### Eight expanded lane targets\n\nThese are the eight labels in the round-two failure inventory; all five final runs count. Means must remain below 950 µs.\n\n'+table(['Workload','Round 2 worst µs','Round 3 worst µs','Passing runs','Load 1 / 5 / 15'],rows))
runs=read(base/'retained/ab-adjacent-runs.json')+read(base/'retained-r2/ab-adjacent-runs.json');rows=[]
for i in [33,34,36,38]:
 key=f'retained/m14-wasm/{i}/prefix/peakUs';rs=[r['results'][i] for r in runs if r['suite']=='m14-wasm' and r['engine']=='M16']
 assert len(rs)==10
 rows.append([i,oldmap[key]['worst_failure'],f"{max(r['peakUs'] for r in rs):.3f}",f"{sum(r['peakUs']<900 for r in rs)}/10",loads(rs)])
parts.append('### Four retained prefix targets\n\nThe original <900 µs limit applies to every peak. Final maxima include all ten candidate runs from the two baseline comparisons.\n\n'+table(['M14 case','Round 2 worst µs','Round 3 worst µs','Passing peaks','Load 1 / 5 / 15'],rows))
launch=read(base/'gates/launch-gates.json')['results'];rows=[]
for sr in [48000,96000]:
 for build in ['round2','round3']:
  rs=[r for r in launch if r['sr']==sr and r['build']==build];groups={}
  for r in rs:groups.setdefault((r['busyCount'],r['chase'],r['rows']),[]).append(r)
  assert len(groups)==8 and all(len(r)==5 for r in groups.values())
  meds=[st.median(r['peakMs']*1000 for r in group) for group in groups.values()]
  rows.append([sr,build,f"{sum(all(r['pass'] for r in group) for group in groups.values())}/8",f'{min(meds):.2f}–{max(meds):.2f}',f"{max(r['peakMs'] for r in rs)*1000:.2f}",loads(rs)])
parts.append('### Expanded launch service outcome\n\nA case passes here only when all five ordinary production runs pass its deadline. Median peak ranges describe the eight cases at each rate; the worst peak remains visible.\n\n'+table(['Hz','Build','Cases passing all runs','Case median peaks µs','Worst peak µs','Load'],rows))
rows=[];groups={}
for r in launch:groups.setdefault((r['busyCount'],r['chase'],r['sr'],r['rows']),[]).append(r)
for key,rs in groups.items():
 a=[r for r in rs if r['build']=='round2'];b=[r for r in rs if r['build']=='round3']
 vals=[]
 for group in [a,b]:
  vals.extend(f"{st.median(r['callbackPeaks'][kind]*1000 for r in group):.2f}" for kind in ['edit/restart','preparation/launch'])
 kinds=', '.join(sorted(set(r['peakKind'].split(',')[0] for r in b)))
 rows.append([str(key),*vals,kinds])
parts.append('### Expanded launch callback attribution\n\nMedians of the original per-kind callback peaks across five runs, in µs. These are timed by the unmodified gate harness; per-kind costs do not replace its overall peak.\n\n'+table(['Busy / chase / Hz / rows','R2 edit/restart','R2 preparation/launch','R3 edit/restart','R3 preparation/launch','R3 overall peak kinds'],rows))
(base/'overview.md').write_text('\n\n'.join(parts)+'\n')
