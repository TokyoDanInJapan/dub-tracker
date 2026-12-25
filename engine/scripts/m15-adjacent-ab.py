#!/usr/bin/env python3
"""Repeat noisy suite-level A/B with adjacent builds for each workload.

Original workload bodies, warmups, sample counts and thresholds are unchanged.
Only module selection and result tagging are injected into generated runners.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import time
root = Path(__file__).resolve().parents[1]
raw = Path(os.environ['TMPDIR']) / 'm15'
env = os.environ.copy()
env.update(DT_CONTRACT=str(raw/'m14-contract.json'), DT_WASM_A=str(raw/'m14-bench.wasm'), DT_WASM_B=str(root/'target/m15-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'))
generated = root/'target/m15-adjacent'
generated.mkdir(exist_ok=True)
suites = ['m13-wasm', 'm15-sub-wasm', 'm14-wasm']
paths = {'m13-wasm':'target/m13-bench-results.json', 'm15-sub-wasm':'target/m15-sub-results.json', 'm14-wasm':'target/m14-gates.json'}
binding = '''const builds = {
 M14: new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_A)),
 M15: new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_B)),
};
let engine='M14', module=builds.M14;
const order=process.env.DT_AB_REVERSE==='1'?['M15','M14']:['M14','M15'];
function paired(fn){for(const name of order){engine=name;module=builds[name];fn();}}
'''
for suite in suites:
    original = root/f'tests/{suite}.mjs'
    source = original.read_text()
    source, count = re.subn(r'^const module=.*;$', binding, source, flags=re.MULTILINE)
    assert count == 1
    if suite == 'm14-wasm':
        source = source.replace('results.push(r);', 'r.engine=engine;results.push(r);')
        old = "function safe(label,fn){try{fn();}catch(error){failures.push(`${label}: ${error.message}`);console.error(label,error.stack);}}"
        assert source.count(old) == 1
        source = source.replace(old,"function safe(label,fn){paired(()=>{try{fn();}catch(error){failures.push(`${engine}/${label}: ${error.message}`);console.error(engine,label,error.stack);}});}")
    elif suite == 'm13-wasm':
        source = source.replace('results.push(r);', 'r.engine=engine;results.push(r);')
        source = source.replace("results.push({kind:'preroll',on,...r})", "results.push({engine,kind:'preroll',on,...r})")
        old="if(!prerollOnly)for(const kind of ['kick','sub','ramp','mixed','mixed-ramp'])audio(on,kind);\n preroll(on);"
        assert source.count(old)==1
        source=source.replace(old,"if(!prerollOnly)for(const kind of ['kick','sub','ramp','mixed','mixed-ramp'])paired(()=>audio(on,kind));\n paired(()=>preroll(on));")
    else:
        source=source.replace("const modern=process.env.DT_AB_ENGINE==='M15',results=[],failures=[];", "const results=[],failures=[];")
        old="for(const variant of ['zero','maximum','bias-ramp','both-ramp']) {"
        assert source.count(old)==1
        source=source.replace(old,old+"\n for(const name of order) {engine=name;module=builds[name];const modern=engine==='M15';")
        source=source.replace('results.push(r);','r.engine=engine;results.push(r);')
        source=source.replace("fs.writeFileSync('target/m15-sub-results.json'", "}\nfs.writeFileSync('target/m15-sub-results.json'")
    source=re.sub(r"from '(\./[^']+)'",lambda m:'from '+json.dumps((original.parent/m[1]).resolve().as_uri()),source)
    source=source.replace('import.meta.url',json.dumps(original.as_uri()))
    (generated/f'{suite}.mjs').write_text(source)

runs=[]
with (raw/'ab-adjacent.log').open('w',buffering=1) as log:
    log.write(time.strftime('%Y-%m-%d %H:%M:%S %z')+'\nFive workload-adjacent A=M14/B=M15 pairs, alternating which build runs first; CPU 7, --no-liftoff. All callbacks retained; original workloads, warmups and thresholds.\n')
    for key in ['DT_WASM_A','DT_WASM_B','DT_CONTRACT']:
        log.write(key+' '+hashlib.sha256(Path(env[key]).read_bytes()).hexdigest()+'\n')
    for pair in range(5):
        env['DT_AB_REVERSE'] = str(pair % 2)
        for suite in suites:
            cmd=['taskset','-c','7','node','--no-liftoff',str(generated/f'{suite}.mjs')]
            log.write(f'\nPAIR {pair+1} {suite}\n'+ ' '.join(cmd)+'\n')
            subprocess.run(['uptime'],stdout=log,check=False)
            path=root/paths[suite];path.unlink(missing_ok=True)
            result=subprocess.run(cmd,cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
            log.write(result.stdout+f'\nexit {result.returncode}\n')
            subprocess.run(['uptime'],stdout=log,check=False)
            data=json.loads(path.read_text())
            for engine in ['M14','M15']:
                records=[r for r in data['results'] if r['engine']==engine]
                assert len(records)=={'m13-wasm':18,'m15-sub-wasm':4,'m14-wasm':77}[suite],(suite,engine,len(records))
                runs.append({'pair':pair+1,'suite':suite,'engine':engine,'exit':result.returncode,'results':records,'failures':data['failures']})
            (raw/'ab-adjacent-runs.json').write_text(json.dumps(runs,indent=2)+'\n')
            print('adjacent pair',pair+1,suite,'exit',result.returncode,flush=True)
    grouped={}
    for run in runs:
        for index,r in enumerate(run['results']):
            family=r.get('kind',r.get('family'))
            metrics=['meanUs'] if family in ('audio','width-release-tails-settled-zero') else ['peakMs'] if family=='preroll' else ['peakUs','totalMs','scheduledMs'] if family=='prefix' else ['servicePeakUs','meanUs'] if family=='service' else []
            for metric in metrics:
                key=f"{run['suite']}/{index}/{family}/{metric}"
                identity={k:v for k,v in r.items() if k not in ('engine','load','meanUs','peakUs','editMeanUs','peakMs','totalMs','scheduledMs','launchUs','copyDecodePeakUs','audioPeakUs','servicePeakUs')}
                item=grouped.setdefault(key,{'identity':identity,'pairs':{}})
                item['pairs'].setdefault(run['pair'],{})[run['engine']]=r[metric]
    summary=[]
    for key,item in grouped.items():
        pairs=item['pairs'];assert len(pairs)==5
        a=[p['M14'] for p in pairs.values()];b=[p['M15'] for p in pairs.values()]
        ratios=[y/x for x,y in zip(a,b)]
        summary.append({'workload':key,'identity':item['identity'],'m14':a,'m15':b,'ratios':ratios,'medianRatio':statistics.median(ratios)})
    (root/'tests/fixtures/m15/cpu-adjacent.json').write_text(json.dumps(summary,indent=2)+'\n')
