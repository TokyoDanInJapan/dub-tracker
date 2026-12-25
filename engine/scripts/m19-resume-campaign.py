#!/usr/bin/env python3
"""Fresh, serial campaigns; old host-session files are never pooled or replaced."""
from pathlib import Path
import os,subprocess,json,hashlib
root=Path(__file__).resolve().parents[1];base=Path(os.environ['TMPDIR'])/'m19';campaign_name=os.environ.get('M19_RUN','resume-2');out=base/campaign_name;out.mkdir(parents=True,exist_ok=True)
old=Path.home()/'.cache/dub-techno-sep/wasm/m18-r2-0acc1830.wasm'
new=out/'m19-production.wasm';diag=base/'diagnostic-target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
assert hashlib.sha256(old.read_bytes()).hexdigest()=='0acc1830f44f8b4e6c5730dcb270211886f05bccb3bfc67ad03b24ba644b9379'
if not new.exists():new.write_bytes((root/'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm').read_bytes())
def run(name,cmd,extra={}):
 env=os.environ|{'DT_WASM':str(new),'M19_CPU_DIR':campaign_name+'/cpu','M19_GATE_DIR':str(out)}|extra
 with (out/(name+'.log')).open('x') as log:
  subprocess.run(['uptime'],stdout=log)
  r=subprocess.run(cmd,cwd=root,env=env,stdout=log,stderr=subprocess.STDOUT)
  subprocess.run(['uptime'],stdout=log)
 (out/(name+'-exit.json')).write_text(json.dumps({'exit':r.returncode,'command':cmd,'wasm':env['DT_WASM']}))
 print(name,r.returncode,flush=True)
 if r.returncode:raise RuntimeError(name)
for family in ['retained','expanded','m17','new']:
 run('cpu-'+family,['python3','scripts/m19-retained-cpu.py',family])
# A/A is the exact production runner. Full original small family, representative
# fixed subsets for the expanded/new families, selected before looking at results.
for family,labels in [('retained',''),('expanded',r'^(empty/steady/[0-4]/64|padding/true/[0-4]/64/A16|busy/A32/sub/2/1/steady|busy/A32/stab/2/1/steals|lanes/A32/2/64/64/distinct|rows/1/0/false|tails/0|overload/sub)$'),('m17',''),('new',r'^(eq/64/A32/1/0|eq/64/A32/4/3|lanes/64/A32/hz-q|width/64/A32/1|lfo/64/A32/3|transitions/64/A32|off/64/true|tails/all64/4)(/96k)?$')]:
 run('aa-'+family,['python3','scripts/m19-retained-cpu.py',family],{'DT_WASM':str(old),'M19_CPU_DIR':campaign_name+'/aa','LABELS':labels})
for family in ['padding','high','service','starts']:
 run('gates-'+family,['taskset','-c','7','node','--no-liftoff','tests/m19-gates.mjs',family])
for family in ['scaled','retained','expanded','m17','new']:
 run('diagnostic-'+family,['python3','scripts/m19-retained-cpu.py',family,'--diagnostic'],{'DT_WASM':str(diag),'M19_CPU_DIR':campaign_name+'/diagnostic'})
for family in ['padding','high']:
 run('diagnostic-gates-'+family,['taskset','-c','7','node','--no-liftoff','tests/m19-gates.mjs',family,'--diagnostic'],{'DT_WASM':str(diag)})
(out/'COMPLETE').write_text('All CPU campaigns exited successfully; timing gates still require evaluation.\n')
