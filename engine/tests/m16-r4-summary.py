"""Reuse the frozen gate inventory with round-four paths, then add launch data."""
from pathlib import Path
import os,json,statistics as stat,collections,hashlib,csv
base=Path(os.environ['TMPDIR'])/'m16/round4/final'
# The ordinary inventory includes all current raw runs, not previous failures.
s=Path('tests/m16-r2-summary.py').read_text()
s=s[:s.index('# Retained preroll peak distributions')]
s=s.replace("base=Path(os.environ.get('M16_R2_DIR',str(Path(os.environ['TMPDIR'])/'m16/round2')))","base=Path(os.environ['TMPDIR'])/'m16/round4/final'")
s=s.replace("tests/fixtures/m16/round2", "tests/fixtures/m16/round4")
s=s.replace("tests/fixtures/m16/cpu-retained.json", "tests/fixtures/m16/round3/retained.json")
s=s.replace("'retained/", "'retained-m15/")
s=s.replace("runs=read(base/'retained-m15/ab-adjacent-runs.json')", "relative_runs=read(base/'retained-m15/ab-adjacent-runs.json'); runs=relative_runs+read(base/'retained-round3/ab-adjacent-runs.json')")
s=s.replace("for x in runs if x['suite']==suite", "for x in relative_runs if x['suite']==suite")
s=s.replace("'m16/final'", "'m16/round3/final/gates'")
s=s.replace("for file in ['scheduled-prefix.json','launch-gates.json']:", "for file in ['scheduled-prefix.json']:")
s=s.replace("# Every expanded failed gate", "all_final.extend(r for r in read(base/'launch/launch.json')['results'] if r['build']=='round4')\n# Every expanded failed gate")
s=s.replace("R2", "R4").replace("R1", "R3").replace('round2-tables.md','round4-tables.md')
exec(compile(s,'tests/m16-r2-summary.py','exec'))
(out/'retained-round3.json').write_text(json.dumps(read(base/'retained-round3/cpu-retained.json'),indent=2)+'\n')
# Preserve compact distributions as review artifacts, large callback lists in TMPDIR.
def compact(path):
 data=read(path)
 return [{k:v for k,v in r.items() if k!='callbacks'} for r in data['results']]
(out/'launch.json').write_text(json.dumps(compact(base/'launch/launch.json'),indent=2)+'\n')
(out/'launch-padding-before.json').write_text(json.dumps([r for r in compact(base/'padding/launch.json') if r['build']=='round3'],indent=2)+'\n')
(out/'launch-padding-after.json').write_text(json.dumps([r for r in compact(base/'padding/launch.json') if r['build']=='round4'],indent=2)+'\n')
parts=[];padding=[]
for build,label in [('round3','R3'),('round4','R4')]:
 data=[r for r in read(base/'padding/launch.json')['results'] if r['build']==build]
 for chase in [0,1]:
  for sr in [48000,96000]:
   for rows in [16,32]:
    rs=[r for r in data if (r['chase'],r['sr'],r['rows'])==(chase,sr,rows)]
    a=sorted([r for r in rs if r['n']==16],key=lambda r:r['pair']);b=sorted([r for r in rs if r['n']==64],key=lambda r:r['pair']);assert len(a)==len(b)==5
    for kind in ['edit/restart','preparation','hidden render','launch / first audible render']:
     def value(r):
      if kind=='edit/restart':return r['callbackPeaks'][kind]*1000
      if kind=='preparation':return max(r['phasePeaks']['prefix'],r['phasePeaks']['initialization'])*1000
      return r['phasePeaks']['render' if kind=='hidden render' else 'launch']*1000
     aa=list(map(value,a));bb=list(map(value,b))
     padding.append([label,f'{chase}/{sr}/{rows}',kind,f'{med(aa):.2f}',f'{med(bb):.2f}',f'{med([y-x for x,y in zip(aa,bb)]):.2f}',loads(rs)])
parts.append('### Launch padding diagnostic\n\nIdentical A16 cells and 128 legacy lane targets; five alternating N16/N64 pairs. This is diagnostic, with no new gate. Values are medians of per-run peaks and the median paired difference. The launch callback includes the first 128 audible frames: those labels refer to the same callback, not separately timed work. Preparation is the maximum of prefix and initialization.\n\n'+table(['Build','Chase / Hz / rows','Kind','N16 µs','N64 µs','Paired added µs','Load'],padding))
launch=read(base/'launch/launch.json')['results'];rows=[]
for busy in [16,32]:
 for chase in [0,1]:
  for sr in [48000,96000]:
   for length in [16,32]:
    rs=[r for r in launch if (r['busyCount'],r['chase'],r['sr'],r['rows'])==(busy,chase,sr,length)]
    a=sorted([r for r in rs if r['build']=='round3'],key=lambda r:r['pair']);b=sorted([r for r in rs if r['build']=='round4'],key=lambda r:r['pair']);assert len(a)==len(b)==5
    aa=[r['peakMs']*1000 for r in a];bb=[r['peakMs']*1000 for r in b]
    rows.append([f'{busy}/{chase}/{sr}/{length}',f'{med(aa):.2f}',f'{med(bb):.2f}',f'{med([y/x for x,y in zip(aa,bb)]):.4f}',f'{max(bb):.2f}',2000 if sr==48000 else 1000,f'{sum(r["pass"] for r in b)}/5',loads(rs)])
parts.append('### Launch-service gates\n\nOriginal expanded fixture, complete callback peaks, five alternating production R3/R4 pairs. Every peak and failed run is retained.\n\n'+table(['Busy / chase / Hz / rows','R3 median µs','R4 median µs','Paired ratio','R4 maximum µs','Limit µs','Passing runs','Load'],rows))
profiles=[]
for p in sorted(base.glob('profile-*/profile.cpuprofile')):
 d=read(p);names={n['id']:n['callFrame']['functionName'] for n in d['nodes']};totals=collections.Counter()
 for n,t in zip(d['samples'],d['timeDeltas']):totals[names[n]]+=t/1e6
 callback=read(p.parent/'callback.json')
 profiles.append({'name':p.parent.name,'worst':callback['worst'],'medianUs':med(callback['measure']),'maxUs':max(callback['measure']),'selfSeconds':dict(totals),'uptime':(p.parent/'run.log').read_text()})
(out/'profiles.json').write_text(json.dumps(profiles,indent=2)+'\n')
(base/'launch-tables.md').write_text('\n\n'.join(parts)+'\n')
print('Launch and padding tables written')
