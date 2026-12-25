#!/usr/bin/env python3
"""Adjacent Round 3 / Round 4 measurements on the unchanged M14 prefix input."""
import hashlib
import json
import os
from pathlib import Path
import statistics
import subprocess
import time
root=Path(__file__).resolve().parents[1]
builds={'Round 3':root/'target/m14-round3-bench.wasm','Round 4':root/'target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'}
env=os.environ.copy();env['TMPDIR']=str(Path.home()/'.cache/dub-techno-sep/tmp')
runs=[]
with (root/'M14_BENCHMARKS.txt').open('a',buffering=1) as log:
 log.write('\nROUND 4 PREFIX A/B '+time.strftime('%Y-%m-%d %H:%M:%S %z')+'\nThree adjacent Round 3 / Round 4 pairs; identical inputs and 256-row budget.\n')
 for name,path in builds.items():
  log.write(f'{name} SHA-256 {hashlib.sha256(path.read_bytes()).hexdigest()}\n')
 for pair in range(3):
  for build,wasm in builds.items():
   env['DT_WASM']=str(wasm)
   log.write(f'PAIR {pair+1} {build} {wasm}\n')
   subprocess.run(['uptime'],stdout=log,check=False)
   r=subprocess.run(['taskset','-c','7','node','--no-liftoff','tests/m14-prefix-costs.mjs'],cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,check=False)
   log.write(r.stdout);log.write(f'EXIT {r.returncode}\n')
   data=json.loads((root/'target/m14-prefix-results.json').read_text())
   assert len(data['results'])==6
   runs.append({'pair':pair,'build':build,**data})
   subprocess.run(['uptime'],stdout=log,check=False)
   print(pair+1,build,r.returncode,flush=True)
 summary=[]
 for index in range(6):
  a=[r['results'][index] for r in runs if r['build']=='Round 3']
  b=[r['results'][index] for r in runs if r['build']=='Round 4']
  item={k:a[0][k] for k in ('pattern','song','points','chase')}
  for metric in ('peakUs','totalMs','scheduledMs'):
   ratios=[y[metric]/x[metric] for x,y in zip(a,b)]
   item[metric]={'round3':[r[metric] for r in a],'round4':[r[metric] for r in b],'ratios':ratios,'median':statistics.median(ratios),'min':min(ratios),'max':max(ratios)}
  summary.append(item);log.write('PREFIX SUMMARY '+json.dumps(item)+'\n')
 (root/'target/m14-r4-prefix-comparison.json').write_text(json.dumps({'runs':runs,'summary':summary},indent=2)+'\n')
