#!/usr/bin/env python3
"""One heavy subprocess at a time, explicit exit evidence and immutable old logs."""
from pathlib import Path
import os,subprocess,json,hashlib
root=Path(__file__).resolve().parents[1];base=Path(os.environ['TMPDIR'])/'m19';out=base/os.environ.get('M19_RUN','resume-3')
env=os.environ|{'CARGO_TARGET_DIR':str(base/'final-target'),'CARGO_BUILD_JOBS':'1','RUST_TEST_THREADS':'1'}
def run(name,command,extra={}):
 logdir=out
 if os.environ.get('M19_VALIDATION_RESUME') and (out/(name+'.log')).exists():
  previous=out/(name+'-exit.json')
  if previous.exists() and json.loads(previous.read_text())['exit']==0:
   print(name,'retained completed run',flush=True);return
  logdir=out/'validation-retry-1';logdir.mkdir(exist_ok=True)
 with (logdir/(name+'.log')).open('x') as f:
  subprocess.run(['uptime'],stdout=f)
  r=subprocess.run(command,env=env|extra,cwd=root,stdout=f,stderr=subprocess.STDOUT)
  subprocess.run(['uptime'],stdout=f)
 (logdir/(name+'-exit.json')).write_text(json.dumps({'command':command,'exit':r.returncode}))
 print(name,r.returncode,flush=True)
 if r.returncode:raise RuntimeError(name)
run('aa-diagnostic-scaled',['python3','scripts/m19-retained-cpu.py','scaled','--diagnostic'],{'DT_WASM':str(base.parent/'m18/round2/bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'),'M19_CPU_DIR':out.name+'/aa-diagnostic'})
run('retained-services',['python3','scripts/m19-retained-services.py'])
run('aa-retained-services',['python3','scripts/m19-retained-services.py','--aa'])
old=Path.home()/'.cache/dub-techno-sep/wasm/m18-r2-0acc1830.wasm'
for family,labels in [('padding',r'"n":64.*"variant":"(sub32|steals)".*"width":2.*"oversampling":1'),('starts',r'^64/(false|true)/(48000|96000)/16$')]:
 run('aa-gates-'+family,['taskset','-c','7','node','--no-liftoff','tests/m19-gates.mjs',family],{'DT_WASM':str(old),'M19_AA':'1','M19_GATE_LABELS':labels,'M19_GATE_DIR':str(out/'aa-gates')})
run('cargo-test',['cargo','test','--release'])
high=json.loads((out/'rest-1/gates-high.json').read_text())[0]
run('memory-layout',['cargo','run','--release','--example','m19_layout','--',str(base/'gates-inputs'/(high['input']+'.dubt'))])
run('clippy',['cargo','clippy','--all-targets','--release','--','-D','warnings'])
run('wasm-build',['cargo','build','--release','--target','wasm32-unknown-unknown'])
wasm=base/'final-target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
hash=hashlib.sha256(wasm.read_bytes()).hexdigest();assert hash==hashlib.sha256((out/'m19-production.wasm').read_bytes()).hexdigest(),'CPU artifact differs from final wasm'
(out/'final-wasm.json').write_text(json.dumps({'path':str(wasm),'bytes':wasm.stat().st_size,'sha256':hash}))
run('retained-wasm-correctness',['python3','scripts/m19-retained-correctness.py'],{'DT_WASM':str(wasm)})
for version in range(13,20):run(f'm{version}-wasm-goldens',['node',f'tests/m{version}-goldens.mjs'],{'DT_WASM':str(wasm)})
run('m18-neutral-wasm',['node','tests/m18-goldens.mjs','--neutral17'],{'DT_WASM':str(wasm)})
run('neutral-wasm',['node','tests/m19-goldens.mjs','--features-only','--neutral18'],{'DT_WASM':str(wasm)})
run('neutral-native',['cargo','test','--release','--test','m19_compat'],{'M19_FEATURES_ONLY':'1','M19_NEUTRAL':'1'})
(out/'VALIDATION_COMPLETE').write_text('Full native release suite, clippy, wasm build, old/new wasm goldens and neutral feature PCM passed.\n')
run('summarize',['python3','scripts/m19-summarize.py'])
run('summarize-extra',['python3','scripts/m19-extra-summary.py'])
run('report-results',['python3','scripts/m19-report-results.py'])
run('final-audit',['python3','scripts/m19-final-audit.py'])
