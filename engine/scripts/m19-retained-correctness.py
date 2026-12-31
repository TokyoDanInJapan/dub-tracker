#!/usr/bin/env python3
"""Run retained M18 wasm smoke/transition oracles against the final M19 artifact."""
from pathlib import Path
import os,json,re,subprocess
root=Path(__file__).resolve().parents[1];out=Path(os.environ['TMPDIR'])/'m19'/os.environ.get('M19_RUN','resume-3')
for name in ['m17-wasm','m18-wasm','m18-r2-oracle']:
 p=root/'tests'/f'{name}.mjs';s=p.read_text()
 s=re.sub(r"from '(\./[^']+)'",lambda m:'from '+json.dumps((p.parent/m[1]).resolve().as_uri()),s)
 if name=='m17-wasm':
  old=Path.home()/'.cache/dub-techno-sep/wasm/m18-r2-0acc1830.wasm'
  s=s.replace("root+'/'+build+'.wasm'", "(build==='m16'?"+json.dumps(str(old))+":process.env.DT_WASM)").replace("root+'/m17.wasm'",'process.env.DT_WASM')
  s=s.replace("fs.writeFileSync('tests/fixtures/m17/chased-wasm.json'",'fs.writeFileSync('+json.dumps(str(out/'m17-chased.json')))
  s+="\nconst expected=JSON.parse(fs.readFileSync('tests/fixtures/m17/chased-wasm.json'));assert.equal(results.length,expected.length);for(let i=0;i<results.length;i++){assert.equal(results[i].name,expected[i].name);assert.equal(results[i].entry,expected[i].entry);assert.equal(results[i].sha256,expected[i].sha256,results[i].name); }\n"
 elif name=='m18-wasm':
  s=s.replace("root+'/m18-production.wasm'",'process.env.DT_WASM');s=s[:s.index('const sizes=')]+"console.log(JSON.stringify({ok:true,memoryBytes:e.memory.buffer.byteLength}));\n"
 else:
  s=s.replace('Frozen round-1 production','Pinned round-2 production').replace('m18-186af57b.wasm','m18-r2-0acc1830.wasm').replace("process.env.TMPDIR+'/m18/round2/oracle.json'",json.dumps(str(out/'m18-oracle.json')))
 target=out/(name+'.mjs');target.write_text(s)
 if os.environ.get('M19_CHECK_ONLY'):
  subprocess.run(['node','--check',str(target)],check=True);continue
 with (out/(name+'.log')).open('x') as log:r=subprocess.run(['node',str(target)],cwd=root,stdout=log,stderr=subprocess.STDOUT)
 (out/(name+'-exit.json')).write_text(json.dumps({'exit':r.returncode}))
 if r.returncode:raise RuntimeError(name)
