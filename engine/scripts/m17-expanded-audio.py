"""Retained M16 audio workloads; original five-pair runner logs uptime per run."""
from pathlib import Path
import os,subprocess
root=Path(__file__).resolve().parents[1]
base=Path(os.environ['TMPDIR'])/'m17'
env=os.environ.copy()
env.update(DT_CONTRACT=str(base/'baseline/spec/contract.json'), DT_WASM_BEFORE=str(base/'m16-bench.wasm'),DT_WASM=str(base/'m17-bench.wasm'),M16_RESULTS=str(base/'cpu-expanded'))
(base/'cpu-expanded').mkdir(exist_ok=True)
for family in ['empty','padding','busy','lanes','rows','tails','overload']:
 env['M16_FAMILY']=family
 with (base/'cpu-expanded'/f'{family}.log').open('w') as log:
  subprocess.run(['uptime'],stdout=log)
  result=subprocess.run(['taskset','-c','7','node','--no-liftoff','tests/m16-r2-expanded.mjs'],env=env,cwd=root,stdout=log,stderr=subprocess.STDOUT)
  subprocess.run(['uptime'],stdout=log)
 print(family,result.returncode,flush=True)
