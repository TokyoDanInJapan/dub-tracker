#!/usr/bin/env python3
"""Reuse frozen workload bodies; alternate M17, round 1, round 2 per case.
Generated runners and raw results use M18_RESULTS (TMPDIR by default). Diagnostic builds
retain original occupancy checks. The focused runner uses pinned production.
"""
import json, os, re, subprocess, sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
base=Path(os.environ['TMPDIR'])/'m18'
out=Path(os.environ.get('M18_RESULTS', str(base/'round2'/os.environ.get('CAMPAIGN','final'))))
out.mkdir(parents=True,exist_ok=True)
env=os.environ.copy()
env.update(DT_CONTRACT=str(base/'retained-contract.json'),DT_WASM_A=str(base/'m17-bench.wasm'),DT_WASM_R1=str(base/'m18-bench.wasm'),DT_WASM_B=os.environ['DT_WASM'],DT_WASM_BEFORE=str(base/'m17-bench.wasm'))
pairs=int(os.environ.get('PAIRS','5'))
def imports(s, original):
 s=re.sub(r"from '(\./[^']+)'",lambda m:'from '+json.dumps((original.parent/m[1]).resolve().as_uri()),s)
 return s.replace('import.meta.url',json.dumps(original.as_uri()))
def run(name,s,extra=None):
 path=out/(name+'.mjs');path.write_text(s)
 with (out/(name+'.log')).open('w') as log:
  subprocess.run(['uptime'],stdout=log)
  r=subprocess.run(['taskset','-c','7','node','--no-liftoff',str(path)],env=env| (extra or {}),cwd=root,stdout=log,stderr=subprocess.STDOUT)
  subprocess.run(['uptime'],stdout=log)
 print(name,r.returncode,flush=True)
 if re.search(r'AssertionError|SyntaxError|TypeError|ReferenceError', (out/(name+'.log')).read_text()):
  raise RuntimeError('runner failure: '+str(out/(name+'.log')))
 return r.returncode
mode=sys.argv[1]
if mode=='retained':
 # Run only the established generator prefix, never its timing or summary writes.
 wrapper=(root/'scripts/m18-run-audio-ab.py').read_text()
 ns={'__file__':str(root/'scripts/m18-run-audio-ab.py')}
 exec(wrapper[:wrapper.index('exec(compile(source')],ns)
 generator=ns['source'].split('\nruns=[]')[0]
 generator=generator.replace("raw = Path(str(base/'cpu-retained'))", 'raw = Path('+repr(str(out))+')')
 exec(generator,{'__file__':str(root/'scripts/m16-retained-ab.py'),'__name__':'__main__'})
 results=[]
 for pair in range(pairs):
  for suite,filename in [('m13-wasm','m13-bench-results'),('m15-sub-wasm','m15-sub-results'),('m14-wasm','m14-gates')]:
   s=(root/'target/m18-adjacent'/f'{suite}.mjs').read_text()
   s=s.replace('const builds = {',"const builds = { R1:new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_R1)),")
   s=s.replace("['M16','M15']:['M15','M16']","['M16','R1','M15']:['M15','R1','M16']")
   run(f'{suite}-{pair}',s,{'DT_AB_REVERSE':str(pair%2)})
   data=json.loads((root/'target'/f'{filename}.json').read_text())
   results.append({'pair':pair,'suite':suite,**data})
   (out/'retained.json').write_text(json.dumps(results))
elif mode=='expanded':
 for family in os.environ.get('FAMILIES','empty,padding,busy,lanes,rows,tails,overload').split(','):
  s=(root/'tests/m16-r2-expanded.mjs').read_text()
  s=s.replace('const builds={before:',"const builds={r1:new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_R1)),before:")
  s=s.replace("['after','before']:['before','after']","['after','r1','before']:['before','r1','after']")
  s=s.replace('pair<5','pair<'+str(pairs)).replace('?1:5','?1:'+str(pairs))
  if os.environ.get('INTERLEAVE','1')=='1':
   # Yield after each 20 measured groups, outside their unchanged timers.
   # Every instance retains its own virtual time and original 100/1000 counts.
   s=s.replace('function run(label,fn){const orderPair=', 'async function run(label,fn){const jobs=[];const orderPair=')
   s=s.replace('runOne(label,fn);}}', 'jobs.push(runOne(label,fn));}await Promise.all(jobs);}')
   s=s.replace('function runOne(label,fn){', 'async function runOne(label,fn){const thisBuild=build;')
   s=s.replace('try{r=fn();}', 'try{r=await fn();}')
   s=s.replace('r={label,build,pair,', 'r={label,build:thisBuild,pair,')
   s=s.replace('function audio(', 'async function audio(')
   s=s.replace('run(label,()=>{', 'run(label,async()=>{')
   s=s.replace('peakUs=Math.max(peakUs,us);}', 'peakUs=Math.max(peakUs,us);if(i%20===19)await Promise.resolve();}')
   s=re.sub(r'(?<!function )\brun\(', 'await run(', s)
  run('expanded-'+family,imports(s,root/'tests/m16-r2-expanded.mjs'),{'M16_FAMILY':family,'M16_RESULTS':str(out)})
elif mode=='m17':
 s=(root/'tests/m18-m17-audio.mjs').read_text()
 s=s.replace("['m17','m18'].map(b=>[b,new WebAssembly.Module(fs.readFileSync(root+'/'+b+'-bench.wasm'))])", "Object.entries({m17:process.env.DT_WASM_A,r1:process.env.DT_WASM_R1,m18:process.env.DT_WASM_B}).map(([b,path])=>[b,new WebAssembly.Module(fs.readFileSync(path))])")
 s=s.replace("['m18','m17']:['m17','m18']","['m18','r1','m17']:['m17','r1','m18']").replace('pair<5','pair<'+str(pairs))
 s=s.replace("root+'/cpu-m17-retained.json'",json.dumps(str(out/'m17.json')))
 run('m17',imports(s,root/'tests/m18-m17-audio.mjs'))
elif mode in ['new','service']:
 original=root/('tests/m18-audio.mjs' if mode=='new' else 'tests/m18-service.mjs')
 s=original.read_text()
 s=s.replace("const root=process.env.TMPDIR+'/m18'", 'const root='+json.dumps(str(out)))
 old="module=new WebAssembly.Module(fs.readFileSync(root+'/m18-bench.wasm'))"
 s=s.replace(old,"builds={r1:new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_R1)),r2:new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_B))}")
 if mode=='new':
  s=s.replace('for(const c of cases) {',f"for(let pair=0;pair<{pairs};pair++)for(const c of cases)for(const build of pair%2?['r2','r1']:['r1','r2']) {{\n const module=builds[build],pcm=createHash('sha256');")
  s=s.replace('const result={...c,','const result={pair,build,pcm:pcm.digest(\'hex\'),...c,')
  s=s.replace('peak=Math.max(peak,Math.abs(l[j]),Math.abs(r[j]));}}','peak=Math.max(peak,Math.abs(l[j]),Math.abs(r[j]));}pcm.update(new Uint8Array(memory,e.dt_out_l(),512));pcm.update(new Uint8Array(memory,e.dt_out_r(),512));}')
  s=s.replace("root+'/cpu-new.json'",json.dumps(str(out/'new.json')))
  if os.environ.get('LABELS'):
   s=s.replace('const results=[];',"for(let i=cases.length-1;i>=0;i--)if(!new RegExp(process.env.LABELS).test(cases[i].label))cases.splice(i,1);\nconst results=[];")
 else:
  s=s.replace("function instance(b,sr)","let module;\nfunction instance(b,sr)")
  s=s.replace('function run(label,fn){',f"function run(label,fn){{if(process.env.LABELS&&!new RegExp(process.env.LABELS).test(label))return;for(let pair=0;pair<{pairs};pair++)for(const build of pair%2?['r2','r1']:['r1','r2']){{module=builds[build];")
  s=s.replace('results.push({label,...r,before,after})','results.push({label,pair,build,...r,before,after})')
  s=s.replace("fs.writeFileSync(root+'/cpu-services.json',JSON.stringify(results)+'\\n');}","fs.writeFileSync("+json.dumps(str(out/'service.json'))+",JSON.stringify(results)+'\\n');}}")
 if os.environ.get('BUILDS'):
  choices=json.dumps(os.environ['BUILDS'].split(','))
  s=s.replace("pair%2?['r2','r1']:['r1','r2']", choices)
 if os.environ.get('PROFILE'):
  s="import inspector from 'node:inspector';\n"+s
  prefix="const session=new inspector.Session();session.connect();const post=(name,args={})=>new Promise((resolve,reject)=>session.post(name,args,(err,r)=>err?reject(err):resolve(r)));await post('Profiler.enable');await post('Profiler.setSamplingInterval',{interval:100});await post('Profiler.start');\n"
  s=s.replace('const results=[];',prefix+'const results=[];') if mode=='new' else s.replace("function fixture(",prefix+"function fixture(")
  s+="\nconst {profile}=await post('Profiler.stop');session.disconnect();fs.writeFileSync("+json.dumps(str(out/(mode+'.cpuprofile')))+",JSON.stringify(profile));\n"
 run(mode,imports(s,original))
else:raise ValueError(mode)
