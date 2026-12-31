"""Check complete round-four evidence and hash all retained artifacts."""
from pathlib import Path
import hashlib,json,os,re
root=Path(os.environ['TMPDIR'])/'m16/round4';base=root/'final';out=Path('tests/fixtures/m16/round4')
out.mkdir(parents=True,exist_ok=True)
def read(p):return json.loads(p.read_text())
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
validation={}
for phase in ['check1','check2','check4']:
 for suite,expected in [('native-exits.json',29),('wasm/wasm-exits.json',9)]:
  d=read(root/('recheck1' if phase=='check1' and suite=='native-exits.json' else phase)/suite);assert len(d)==expected and not any(d.values()),(phase,suite,d)
  validation[phase+'/'+suite]=d
for name in ['final-release-tests','final-release-clippy','final-release-build']:
 assert (base/(name+'.exit')).read_text().strip()=='0',name
s=(base/'final-release-tests.log').read_text();counts=[int(x) for x in re.findall(r'test result: ok\. (\d+) passed;',s)]
assert 'exact padded PCM pass' in (root/'check1/padding-explicit.log').read_text()
validation['native_tests']=sum(counts);validation['test_targets']=len(counts)
assert sum(counts)>=390,counts
assert digest(root/'recheck1-target/wasm32-unknown-unknown/release/dubtracker_engine.wasm')==digest(root/'check1/production.wasm')
assert digest(root/'round3-production.wasm')=='6d3ee910f6d769d673c991064e4f6d35d150242a3878cb044e830662cfa42b87'
assert digest(base/'production.wasm')==digest(Path('target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'))
source=read(base/'source-sha256.json');assert all(digest(Path(p))==h for p,h in source.items()),'source changed'
for folder in ['retained-m15','retained-round3']:
 runs=read(base/folder/'ab-adjacent-runs.json');assert len(runs)==30
 assert {r['pair'] for r in runs}=={1,2,3,4,5}
for family,expected in [('lanes',360),('rows',80),('tails',20),('service',960)]:
 data=read(base/'expanded'/f'gates-{family}.json');assert len(data['results'])==expected
 assert not any('error' in r for r in data['results'])
for folder,expected in [('launch',160),('padding',160)]:
 data=read(base/folder/'launch.json');assert len(data['results'])==expected,(folder,len(data['results']))
 assert all('preroll callback deadline' in x['error'] for x in data['errors']),data['errors']
 if folder=='padding':
  for r in data['results']:
   partner=next(x for x in data['results'] if x['pair']==r['pair'] and x['build']==r['build'] and x['n']!=r['n'] and (x['chase'],x['sr'],x['rows'])==(r['chase'],r['sr'],r['rows']))
   assert partner['pcmSha256']==r['pcmSha256']
   baseline=next(x for x in data['results'] if x['pair']==r['pair'] and x['build']!=r['build'] and (x['n'],x['chase'],x['sr'],x['rows'])==(r['n'],r['chase'],r['sr'],r['rows']))
   assert baseline['pcmSha256']==r['pcmSha256']
for family in ['empty','padding','busy','prefix','overload']:
 data=read(base/'gates'/f'gates-{family}.json');assert not any('error' in r for r in data['results'])
artifacts={str(p.relative_to(root)):digest(p) for p in root.glob('*.wasm')}
artifacts.update({str(p.relative_to(root)):digest(p) for p in base.glob('*.wasm')})
artifacts['m15-production']=digest(root.parent/'m15.wasm');artifacts['m15-benchmark']=digest(root.parent/'m15-bench.wasm')
raw={str(p.relative_to(root)):digest(p) for p in sorted(root.rglob('*')) if p.is_file() and not any(part.endswith('-target') for part in p.parts) and p.suffix not in ['.wasm','.tar']}
manifest={'source':source,'harness':{str(p):digest(p) for p in Path('tests').glob('m16-r4-*')},'artifacts':artifacts,'raw':raw,'validation':validation}
(out/'sha256.json').write_text(json.dumps(manifest,indent=2)+'\n')
print('Verified',sum(counts),'tests, all retained snapshots, paired matrices and launch padding PCM')
