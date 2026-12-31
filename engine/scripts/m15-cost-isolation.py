#!/usr/bin/env python3
"""Test exact-layout/inlining candidates without altering the validated engine."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess
root=Path(__file__).resolve().parents[1]
raw=Path(os.environ['TMPDIR'])/'m15'
env=os.environ.copy();env['DT_CONTRACT']=str(raw/'m14-contract.json')
base=root/'target/m15-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
variants={}
with (raw/'cost-isolation.log').open('w',buffering=1) as log:
    for name in ['inline','counters']:
        dest=root/f'target/m15-{name}'
        shutil.copytree(root/'src',dest/'src',dirs_exist_ok=True)
        for file in ['Cargo.toml','Cargo.lock']:shutil.copyfile(root/file,dest/file)
        p=dest/'src/sub_drive.rs';s=p.read_text()
        if name=='inline':
            for signature in ['fn lookup(', 'fn lookup_bias(', 'fn lookup_offset(', '    fn constants(', '    pub fn process(']:
                assert s.count(signature)==1
                s=s.replace(signature,('#[inline(always)]\n' if not signature.startswith(' ') else '    #[inline(always)]\n')+signature)
        else:
            assert s.count('left: u32,')==1 and s.count('ramp_frames: u32,')==1
            s=s.replace('left: u32,','left: u16,').replace('ramp_frames: u32,','ramp_frames: u16,')
            s=s.replace('ramp_frames: (0.020 * sr).round().max(1.) as u32,','ramp_frames: (0.020 * sr).round().max(1.) as u16,')
        p.write_text(s)
        subprocess.run(['cargo','build','--offline','--release','--target','wasm32-unknown-unknown','--features','bench-internals','--manifest-path',str(dest/'Cargo.toml'),'--target-dir',str(dest/'target')],env=env,stdout=log,stderr=subprocess.STDOUT,check=True)
        variants[name]=dest/'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
    source=(root/'target/m15-adjacent/m15-sub-wasm.mjs').read_text()
    assert "const modern=engine==='M15';" in source
    source=source.replace("const modern=engine==='M15';",'const modern=true;').replace('M14','base').replace('M15','candidate')
    source=source.replace("['zero','maximum','bias-ramp','both-ramp']", "['zero','maximum','bias-ramp','both-ramp','default','default-ramp']")
    source=source.replace("modern?(variant==='zero'?0:.4):0", "modern?(variant.startsWith('default')?.2:variant==='zero'?0:.4):0")
    source=source.replace("if(modern)b.writeFloatLE(i%2?.4:0", "if(modern)b.writeFloatLE(variant.startsWith('default')?.2:i%2?.4:0")
    source=source.replace("variant==='both-ramp'", "(variant==='both-ramp'||variant==='default-ramp')")
    runner=root/'target/m15-cost-isolation.mjs';runner.write_text(source)
    for name,path in {'base':base,**variants}.items():log.write(name+' '+hashlib.sha256(path.read_bytes()).hexdigest()+'\n')
    runs=[]
    for pair in range(5):
        for name,path in variants.items():
            log.write(f'\nPAIR {pair+1} base/{name}\n')
            subprocess.run(['uptime'],stdout=log,check=False)
            result=subprocess.run(['taskset','-c','7','node','--no-liftoff',str(runner)],cwd=root,env={**env,'DT_WASM_A':str(base),'DT_WASM_B':str(path),'DT_AB_REVERSE':str(pair%2)},stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
            log.write(result.stdout+f'\nexit {result.returncode}\n')
            subprocess.run(['uptime'],stdout=log,check=False)
            data=json.loads((root/'target/m15-sub-results.json').read_text())
            assert len(data['results'])==12 and {r['engine'] for r in data['results']}=={'base','candidate'}
            runs.append({'pair':pair+1,'candidate':name,**data})
            print('isolation',pair+1,name,flush=True)
            (raw/'cost-isolation-runs.json').write_text(json.dumps(runs,indent=2)+'\n')
    summary=[]
    for name in variants:
        for case in ['zero','maximum','bias-ramp','both-ramp','default','default-ramp']:
            pairs=[]
            for run in runs:
                if run['candidate']!=name:continue
                values={r['engine']:r['meanUs'] for r in run['results'] if r['variant']==case}
                pairs.append(values)
            ratios=[p['candidate']/p['base'] for p in pairs]
            summary.append({'candidate':name,'case':case,'pairs':pairs,'ratios':ratios,'medianRatio':statistics.median(ratios)})
    (root/'tests/fixtures/m15/cost-isolation.json').write_text(json.dumps(summary,indent=2)+'\n')
