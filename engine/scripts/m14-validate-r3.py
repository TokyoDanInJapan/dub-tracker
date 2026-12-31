#!/usr/bin/env python3
import os
from pathlib import Path
import subprocess
import time
root=Path(__file__).resolve().parents[1]
env=os.environ.copy()
env['TMPDIR']=str(Path.home()/'.cache/dub-techno-sep/tmp')
commands=[
 ['cargo','test','--release'],
 ['cargo','clippy','--all-targets','--','-D','warnings'],
 ['cargo','clippy','--target','wasm32-unknown-unknown','--features','bench-internals','--','-D','warnings'],
 ['cargo','build','--release','--target','wasm32-unknown-unknown'],
 ['cargo','build','--release','--target','wasm32-unknown-unknown','--features','bench-internals','--target-dir','target/m14-bench'],
 *[['node','--no-liftoff',f'tests/{s}.mjs'] for s in ['m14-abi','m14-dsp-wasm','m13-goldens','m14-goldens']],
]
with (root/'M14_BENCHMARKS.txt').open('a',buffering=1) as out:
 out.write('\nROUND 3 VALIDATION '+time.strftime('%Y-%m-%d %H:%M:%S %z')+'\n')
 subprocess.run(['uptime'],stdout=out,stderr=subprocess.STDOUT,check=False)
 for cmd in commands:
  out.write('\nCOMMAND: '+' '.join(cmd)+'\n')
  r=subprocess.run(cmd,cwd=root,env=env,stdout=out,stderr=subprocess.STDOUT,check=False)
  out.write(f'EXIT {r.returncode}\n')
  print(' '.join(cmd),r.returncode,flush=True)
  if r.returncode: raise SystemExit(r.returncode)
 subprocess.run(['sha256sum','target/wasm32-unknown-unknown/release/dubtracker_engine.wasm','target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm','tests/fixtures/m14/PROVENANCE','../spec/contract.json'],stdout=out,check=False)
 subprocess.run(['uptime'],stdout=out,stderr=subprocess.STDOUT,check=False)
