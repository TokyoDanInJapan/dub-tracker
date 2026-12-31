#!/usr/bin/env python3
"""Isolate two exact optimisations on the retained neutral-knock workload."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import time
root=Path(__file__).resolve().parents[1]
env=os.environ.copy()
env['TMPDIR']=str(Path.home()/'.cache/dub-techno-sep/tmp')
env['DT_CONTRACT']=str(root/'target/m13-base/spec/contract.json')
variants={}
for name in ['tap','fract']:
 dest=root/'target'/f'm14-r4-{name}-variant'
 dest.mkdir(exist_ok=True)
 shutil.copytree(root/'src',dest/'src',dirs_exist_ok=True)
 for file in ['Cargo.toml','Cargo.lock']:shutil.copyfile(root/file,dest/file)
 if name=='tap':
  path=dest/'src/width.rs';source=path.read_text()
  old='''        if self.requested_ms != Some(ms.to_bits()) {
            self.requested_ms = Some(ms.to_bits());
            self.requested = ((ms * self.sr / 1000.).round() as usize).clamp(1, self.ring.len());
        }'''
  new='''        self.requested_ms = Some(ms.to_bits());
        self.requested = ((ms * self.sr / 1000.).round() as usize).clamp(1, self.ring.len());'''
 else:
  path=dest/'src/voice.rs';source=path.read_text()
  old='''                let phase = self.knock_phase + self.knock_step;
                // Both operands are non-negative and the step is at most
                // 0.45: one subtraction is the exact fractional part.
                self.knock_phase = if phase >= 1. { phase - 1. } else { phase };'''
  new='                self.knock_phase = (self.knock_phase + self.knock_step).fract();'
 assert source.count(old)==1,(name,'source changed; review isolation patch')
 path.write_text(source.replace(old,new))
 subprocess.run(['cargo','build','--offline','--manifest-path',str(dest/'Cargo.toml'),'--release','--target','wasm32-unknown-unknown','--features','bench-internals','--target-dir',str(dest/'target')],env=env,check=True)
 variants[name]=dest/'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
final=root/'target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
runs=[]
with (root/'M14_BENCHMARKS.txt').open('a',buffering=1) as log:
 log.write('\nROUND 4 NEUTRAL KICK COST ISOLATION '+time.strftime('%Y-%m-%d %H:%M:%S %z')+'\nFive adjacent final/variant pairs for each exact one-change variant; original M13 kick workload, 100 warm-up / 1000 measured blocks, CPU 7.\n')
 for name,path in {'final':final,**variants}.items():log.write(f'{name} {path} SHA-256 {hashlib.sha256(path.read_bytes()).hexdigest()}\n')
 for pair in range(5):
  for variant,path in variants.items():
   for build,wasm in [('final',final),(variant,path)]:
    log.write(f'ISOLATION PAIR {pair+1} {variant} {build}\n')
    subprocess.run(['uptime'],stdout=log,check=False)
    result=subprocess.run(['taskset','-c','7','node','--no-liftoff','scripts/m14-r4-kick-cost.mjs'],cwd=root,env={**env,'DT_WASM':str(wasm)},stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,check=True)
    log.write(result.stdout)
    subprocess.run(['uptime'],stdout=log,check=False)
    records=[json.loads(line) for line in result.stdout.splitlines() if line.startswith('{"kind":"audio"')]
    assert len(records)==2
    runs.append({'pair':pair,'variant':variant,'build':build,'records':records})
    print('kick isolation',pair+1,variant,build,flush=True)
 summary=[]
 for variant in variants:
  for on in [0,1]:
   values={build:[next(record['meanUs'] for record in run['records'] if record['on']==on) for run in runs if run['variant']==variant and run['build']==build] for build in ['final',variant]}
   a,b=values['final'],values[variant]
   ratios=[y/x for x,y in zip(a,b)];deltas=[y-x for x,y in zip(a,b)]
   record={'variant':variant,'on':on,'finalUs':a,'variantUs':b,'ratios':ratios,'deltasUs':deltas,'medianRatio':statistics.median(ratios),'medianDeltaUs':statistics.median(deltas)}
   summary.append(record);log.write('KICK ISOLATION SUMMARY '+json.dumps(record)+'\n')
 (root/'target/m14-r4-kick-isolation.json').write_text(json.dumps({'runs':runs,'summary':summary},indent=2)+'\n')
