#!/usr/bin/env python3
"""Retain M18 service/prefix/preroll and focused production schedules unchanged."""
from pathlib import Path
import os,json,re,subprocess,sys
root=Path(__file__).resolve().parents[1]
base=Path(os.environ['TMPDIR'])/'m19'/os.environ.get('M19_RUN','resume-3')
aa='--aa' in sys.argv
out=base/('aa-services' if aa else 'retained-services');out.mkdir(exist_ok=True)
old=Path.home()/'.cache/dub-techno-sep/wasm/m18-r2-0acc1830.wasm'
new=old if aa else base/'m19-production.wasm'
def imports(s,p):
 return re.sub(r"from '(\./[^']+)'",lambda m:'from '+json.dumps((p.parent/m[1]).resolve().as_uri()),s)
for mode in ['focused','service']:
 p=root/('tests/m18-r2-steady.mjs' if mode=='focused' else 'tests/m18-service.mjs');s=p.read_text()
 if mode=='focused':
  a=s.index('const root=');b=s.index('\nconst modules=',a)
  s=s[:a]+'const root='+json.dumps(str(out))+',paths='+json.dumps({'m18':str(old),'m19':str(new)})+';'+s[b:]
 else:
  s=s.replace("const root=process.env.TMPDIR+'/m18',module=new WebAssembly.Module(fs.readFileSync(root+'/m18-bench.wasm')),results=[];",'const root='+json.dumps(str(out))+',builds=Object.fromEntries(Object.entries('+json.dumps({'m18':str(old),'m19':str(new)})+').map(([k,p])=>[k,new WebAssembly.Module(fs.readFileSync(p))])),results=[];let module;')
  s=s.replace('function run(label,fn){',"function run(label,fn){if(process.env.LABELS&&!new RegExp(process.env.LABELS).test(label))return;for(let pair=0;pair<5;pair++)for(const build of pair%2?['m19','m18']:['m18','m19']){module=builds[build];")
  s=s.replace('results.push({label,...r,before,after})','results.push({label,pair,build,...r,before,after})')
  s=s.replace("JSON.stringify(results)+'\\n');}","JSON.stringify(results)+'\\n');}}")
  s+="\nassert(results.every(r=>!r.error),'service runner correctness failure; see results');\n"
 target=out/(mode+'.mjs');target.write_text(imports(s,p))
 if os.environ.get('M19_CHECK_ONLY'):
  subprocess.run(['node','--check',str(target)],check=True);continue
 env=os.environ|{'RESULT':'focused'}
 if aa and mode=='service':env['LABELS']=r'^(service/(48000|96000)/64/(same-type|maximum-small-maximum)|prefix/32/64/512/1|preroll/32/(48000|96000)/16)$'
 with (out/(mode+'.log')).open('x') as log:
  subprocess.run(['uptime'],stdout=log)
  r=subprocess.run(['taskset','-c','7','node','--no-liftoff',str(target)],env=env,cwd=root,stdout=log,stderr=subprocess.STDOUT)
  subprocess.run(['uptime'],stdout=log)
 (out/(mode+'-exit.json')).write_text(json.dumps({'exit':r.returncode}))
 if r.returncode:raise RuntimeError(mode)
if not os.environ.get('M19_CHECK_ONLY'):(out/'COMPLETE').write_text('Retained service and focused production runner completed.\n')
