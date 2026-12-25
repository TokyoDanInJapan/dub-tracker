"""Summarize serial CPU samples and ABI/thread-clock/wasm compilation evidence."""
from pathlib import Path
import json,os,re,collections,statistics
base=Path(os.environ['TMPDIR'])/'m16/round3/final'
def table(headers,rows):return '\n'.join(['| '+' | '.join(headers)+' |','| '+' | '.join(['---']*len(headers))+' |']+['| '+' | '.join(map(str,r))+' |' for r in rows])
def loads(text):
    v=[tuple(map(float,m)) for m in re.findall(r'load average: ([\d.]+), ([\d.]+), ([\d.]+)',text)]
    return ' / '.join(f'{min(x[i] for x in v):.2f}–{max(x[i] for x in v):.2f}' for i in range(3)) if v else 'unrecorded'
profiles={}
for p in base.glob('*.cpuprofile'):
    d=json.loads(p.read_text());names={n['id']:n['callFrame']['functionName'] for n in d['nodes']};totals=collections.Counter()
    for n,t in zip(d['samples'],d['timeDeltas']):totals[names[n]]+=t/1e6
    profiles[p.stem]=dict(totals)
required={f'{work}-{build}' for work in ['edit','stab'] for build in ['m15','round2','round3']} | {'lanes-round2','lanes-round3'}
assert required <= profiles.keys(), required - profiles.keys()
terms={'Song::decode':['Song6decode'],'migration':['migrate_point'],'Params::sample_lanes':['sample_lanes'],'Engine::sample':['Engine6sample'],'voice buses':['render_samples_split','render_samples_cached'],'Residuals::add':['Residuals3add']}
rows=[]
for workload in ['edit','stab','lanes']:
    for label,patterns in terms.items():
        values=[]
        for build in ['m15','round2','round3']:
            sample=profiles.get(workload+'-'+build)
            values.append('—' if sample is None else f"{sum(v for k,v in sample.items() if any(p in k for p in patterns)):.4f}")
        if all(v in ['—','0.0000'] for v in values):continue
        logs=''.join((base/f'profile-{workload}-{b}.log').read_text() for b in ['m15','round2','round3'] if (base/f'profile-{workload}-{b}.log').exists())
        rows.append([workload,label,*values,loads(logs)])
parts=['### Final serial profiles\n\nSampled self time in seconds for the same repeated workloads. These diagnostic profiles do not replace the unprofiled paired gates.\n\n'+table(['Workload','Function/path','M15 s','R2 s','R3 s','Load'],rows)]
audit=json.loads((base/'wasm-code-audit.json').read_text())
indices={build:next(f['index'] for f in artifact['functions'] if 'Params8set_live' in f['name']) for build,artifact in zip(['round2','round3'],audit)}
rows=[];traces=[]
for pair in range(5):
    for build in ['round2','round3']:
        name=f'trace-{pair}-{build}.log';text=(base/name).read_text();records=[]
        for line in text.splitlines():
            if line.startswith('{'):
                r=json.loads(line)
                if r.get('diagnostic')=='edit-components':records.append(r)
        assert len(records)==4,(name,len(records))
        first=next(r for r in records if r['sr']==48000 and r['rows']==16)
        c={r['name']:r for r in first['calls']}
        compile_times=[int(x) for x in re.findall(r'#'+str(indices[build])+r' using TurboFan, took (\d+) μs',text)]
        assert len(compile_times)==1,(name,compile_times)
        rows.append([name,f"{first['elapsedUs']:.2f}",f"{sum(call['cpuUs'] for call in first['calls']):.2f}",f"{c['dt_load_song']['us']:.2f}",f"{c['dt_set_live']['us']:.2f}",f"{c['dt_set_live']['cpuUs']:.2f}",compile_times[0],f"{c['dt_process']['us']:.2f}",loads(text)])
        traces.append({'pair':pair,'build':build,'records':records,'set_live_compile_us':compile_times[0],'load':loads(text)})
parts.append('### First retained M14 edit/restart — ABI attribution\n\nThese five alternating production pairs include thread CPU and explicit wasm compilation events. Instrumentation is diagnostic; ordinary peaks remain in the gate inventory. All four rate/row combinations are retained in the raw records.\n\n'+table(['Trace','Callback wall µs','ABI calls CPU µs','Load call µs','Live call µs','Live thread CPU µs','Params wasm compile µs','Process µs','Load'],rows))
(base/'attribution.json').write_text(json.dumps({'profiles':profiles,'traces':traces},indent=2)+'\n')
(base/'attribution.md').write_text('\n\n'.join(parts)+'\n')
