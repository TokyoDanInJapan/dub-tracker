#!/usr/bin/env python3
"""Fresh tail after padding's pre-measurement uptime wrapper error; no pooling."""
from pathlib import Path
import os,subprocess,json,hashlib
root=Path(__file__).resolve().parents[1];base=Path(os.environ['TMPDIR'])/'m19';out=base/os.environ.get('M19_RUN','resume-3');tail=out/'rest-1';tail.mkdir(exist_ok=False)
for folder in ['cpu','aa']:
 for family in ['retained','expanded','m17','new']:assert (out/folder/(family+'-complete.json')).exists(),(folder,family)
assert not (out/'gates-padding.json').exists(),'Review partial data before selecting a fresh run'
(out/'campaign-layout.json').write_text(json.dumps({'gates':'rest-1','diagnostic':'rest-1/diagnostic','reason':'Initial padding aborted before any observation on Node uptime EPERM with status 0. All eight audio/AA families completed independently. Fresh remaining families only; no partial observations pooled.'}))
new=out/'m19-production.wasm';diag=base/'diagnostic-target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
def run(name,cmd,extra={}):
 env=os.environ|{'DT_WASM':str(new),'M19_CPU_DIR':out.name+'/rest-1/diagnostic','M19_GATE_DIR':str(tail)}|extra
 with (tail/(name+'.log')).open('x') as log:
  subprocess.run(['uptime'],stdout=log);r=subprocess.run(cmd,cwd=root,env=env,stdout=log,stderr=subprocess.STDOUT);subprocess.run(['uptime'],stdout=log)
 (tail/(name+'-exit.json')).write_text(json.dumps({'exit':r.returncode,'command':cmd,'wasm':env['DT_WASM']}));print(name,r.returncode,flush=True)
 if r.returncode:raise RuntimeError(name)
for family in ['padding','high','service','starts']:run('gates-'+family,['taskset','-c','7','node','--no-liftoff','tests/m19-gates.mjs',family])
for family in ['scaled','retained','expanded','m17','new']:run('diagnostic-'+family,['python3','scripts/m19-retained-cpu.py',family,'--diagnostic'],{'DT_WASM':str(diag)})
for family in ['padding','high']:run('diagnostic-gates-'+family,['taskset','-c','7','node','--no-liftoff','tests/m19-gates.mjs',family,'--diagnostic'],{'DT_WASM':str(diag)})
(tail/'COMPLETE').write_text('All fresh M19 gates and diagnostic families completed.\n')
(out/'COMPLETE').write_text('All eight audio/AA families plus fresh rest-1 gates/diagnostics completed. See campaign-layout.json; initial padding produced zero observations.\n')
