"""Verify all immutable wasm captures against an explicitly selected artifact."""
from pathlib import Path
import os, re, subprocess, json, uuid
root=Path(__file__).resolve().parents[1]
out=Path(os.environ['M16_RESULTS']);out.mkdir(parents=True,exist_ok=True)
suites=['m10-goldens.ts','m11-goldens.mjs','m12-goldens.mjs','m13-goldens.mjs','m14-goldens.mjs','m15-goldens.mjs','m16-goldens.mjs','m16-wasm.mjs','m16-overload.mjs']
jobs=[]
run_id=uuid.uuid4().hex
for suite in suites:
 source=(root/'tests'/suite).read_text()
 if suite in suites[:3]:
  source,n=re.subn(r'^const module\s*=.*;$',"const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM));",source,flags=re.M)
  assert n==1
  path=root/'tests'/('.m16-r3-'+run_id+'-'+suite)
  path.write_text(source)
 else:path=root/'tests'/suite
 log=(out/(suite+'.log')).open('w')
 jobs.append((suite,path,log,subprocess.Popen(['node',str(path)],cwd=root,stdout=log,stderr=subprocess.STDOUT)))
results={}
for suite,path,log,job in jobs:
 results[suite]=job.wait();log.close()
 if path.name.startswith('.m16-r3-'):path.unlink()
 print(suite,results[suite],flush=True)
(out/'wasm-exits.json').write_text(json.dumps(results,indent=2)+'\n')
assert not any(results.values()),results
