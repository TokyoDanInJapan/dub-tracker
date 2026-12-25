#!/usr/bin/env python3
"""Five adjacent alternating production pairs; separate diagnostic occupancy pass.
Reuse frozen workload generators and all process schedules, warmups and timers.
Production has no diagnostic exports: remove diagnostic-only reads/assertions;
these are exercised by --diagnostic using the original diagnostic build instead.
"""
import os,json,re,subprocess,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
base=Path(os.environ['TMPDIR'])/'m19';out=base/os.environ.get('M19_CPU_DIR','cpu');out.mkdir(parents=True,exist_ok=True)
diagnostic='--diagnostic' in sys.argv
old=Path.home()/'.cache/dub-techno-sep/wasm/m18-r2-0acc1830.wasm'
new=Path(os.environ['DT_WASM'])
env=os.environ|{'DT_CONTRACT':str(base.parent/'m18/retained-contract.json'),'DT_WASM_A':str(old),'DT_WASM_B':str(new),'DT_WASM_BEFORE':str(old),'DT_WASM':str(new),'M16_RESULTS':str(out)}
if diagnostic:
 old=Path(os.environ.get('DT_DIAGNOSTIC_BASELINE',str(base.parent/'m18/round2/bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm')))
 env|={'DT_WASM_A':str(old),'DT_WASM_B':str(new),'DT_WASM_BEFORE':str(old)}
def imports(s,p):
 s=re.sub(r"from '(\./[^']+)'",lambda m:'from '+json.dumps((p.parent/m[1]).resolve().as_uri()),s)
 return s.replace('import.meta.url',json.dumps(p.as_uri()))
def production(s):
 # Eight retained E-scaled preview cases require an export absent from the
 # pinned production artifact. Keep them in the diagnostic campaign unchanged.
 s='\n'.join(line for line in s.split('\n') if "safe('knock extremes'" not in line)
 # Diagnostic accessors never drive DSP. Keep their correctness assertions in
 # the independent diagnostic run; don't pretend production exposes occupancy.
 s=re.sub(r'assert.equal\(e\.dt_bench_[^;]+;', '', s)
 s=s.replace('assert.equal(occupancy&255,c.busy);','').replace('else assert.equal(maxStrips,64);','')
 s=s.replace('if(!c.all)','')
 s=s.replace("if(variant==='tails'&&busy.length===64)assert.equal(maxStrips,64);",'')
 s=re.sub(r'e\.dt_bench_(?:occupancy|peak_occupancy|kick_occupancy|strip_count|lane_counts)\(\)', 'null',s)
 # Removed standalone assertions can leave an empty if just before a brace.
 s=re.sub(r'if\([^\n;{}]+\)\s*(?=})','',s)
 return s

def run(name,s,extra={}):
 p=out/(name+'.mjs');p.write_text(s if diagnostic else production(s))
 if os.environ.get('M19_CHECK_ONLY'):
  subprocess.run(['node','--check',str(p)],check=True);return
 with (out/(name+'.log')).open('w') as f:
  subprocess.run(['uptime'],stdout=f)
  r=subprocess.run(['taskset','-c','7','node','--no-liftoff',str(p)],cwd=root,env=env|extra,stdout=f,stderr=subprocess.STDOUT)
  subprocess.run(['uptime'],stdout=f)
 log=(out/(name+'.log')).read_text()
 print(name,r.returncode,flush=True)
 if r.returncode not in (0,1):raise RuntimeError(f'{name}: process exit {r.returncode}')
 if any(x in log for x in ['TypeError','SyntaxError','ReferenceError','AssertionError']):raise RuntimeError(log[-4000:])

mode=sys.argv[1]
if mode=='retained':
 wrapper=(root/'scripts/m18-run-audio-ab.py').read_text();ns={'__file__':str(root/'scripts/m18-run-audio-ab.py')};exec(wrapper[:wrapper.index('exec(compile(source')],ns)
 source=ns['source'].split('\nruns=[]')[0];exec(source,{'__file__':str(root/'scripts/m16-retained-ab.py')})
 records=[]
 for pair in range(int(os.environ.get("PAIRS", "1" if diagnostic else "5"))):
  for suite,filename in [('m13-wasm','m13-bench-results'),('m15-sub-wasm','m15-sub-results'),('m14-wasm','m14-gates')]:
   run(f'{suite}-{pair}',(root/'target/m18-adjacent'/f'{suite}.mjs').read_text(),{'DT_AB_REVERSE':str(pair%2)})
   records.append({'pair':pair,'suite':suite,**json.loads((root/'target'/f'{filename}.json').read_text())})
   (out/'retained.json').write_text(json.dumps(records))
elif mode=='scaled':
 assert diagnostic
 records=[]
 s=(root/'target/m18-adjacent/m14-wasm.mjs').read_text()
 s='\n'.join(line for line in s.split('\n') if not (line.startswith('for(') or line.startswith('safe(')) or "safe('knock extremes'" in line)
 for pair in range(5):
  run(f'scaled-{pair}',s,{'DT_AB_REVERSE':str(pair%2)})
  records.append({'pair':pair,**json.loads((root/'target/m14-gates.json').read_text())})
  (out/'scaled.json').write_text(json.dumps(records))
elif mode=='expanded':
 for family in os.environ.get('FAMILIES','empty,padding,busy,lanes,rows,tails,overload').split(','):
  p=root/'tests/m16-r2-expanded.mjs';s=p.read_text()
  if diagnostic:s=s.replace('pair<5','pair<1').replace('?1:5','?1:1')
  s=s.replace('function run(label,fn){',"function run(label,fn){if(process.env.LABELS&&!new RegExp(process.env.LABELS).test(label))return;")
  run('expanded-'+family,imports(s,p),{'M16_FAMILY':family})
elif mode=='m17':
 p=root/'tests/m18-m17-audio.mjs';s=p.read_text().replace("['m17','m18'].map(b=>[b,new WebAssembly.Module(fs.readFileSync(root+'/'+b+'-bench.wasm'))])", "Object.entries({m17:process.env.DT_WASM_A,m18:process.env.DT_WASM_B}).map(([b,p])=>[b,new WebAssembly.Module(fs.readFileSync(p))])").replace("root+'/cpu-m17-retained.json'",json.dumps(str(out/'m17.json')))
 if diagnostic:s=s.replace('pair<5','pair<1')
 run('m17',imports(s,p))
elif mode=='new':
 p=root/'tests/m18-audio.mjs';s=p.read_text().replace("const root=process.env.TMPDIR+'/m18',module=new WebAssembly.Module(fs.readFileSync(root+'/m18-bench.wasm'));",'const root='+json.dumps(str(out))+',builds={m18:new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_A)),m19:new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_B))};')
 s=s.replace('for(const c of cases) {',f"for(let pair=0;pair<{1 if diagnostic else 5};pair++)for(const c of cases)for(const build of pair%2?['m19','m18']:['m18','m19']) {{const module=builds[build];")
 s=s.replace('const result={...c,','const result={pair,build,...c,')
 s=s.replace('const results=[];',"if(process.env.LABELS)for(let i=cases.length-1;i>=0;i--)if(!new RegExp(process.env.LABELS).test(cases[i].label))cases.splice(i,1);const results=[];")
 run('new',imports(s,p))
else:raise ValueError(mode)

(out/(mode+'-complete.json')).write_text(json.dumps({'mode':mode,'diagnostic':diagnostic,'baseline':str(old),'candidate':str(new)}))
