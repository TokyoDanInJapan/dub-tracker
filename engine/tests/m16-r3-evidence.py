"""Validate final evidence completeness and hash source/artifacts/raw records."""
from pathlib import Path
import hashlib,json,os,re
base=Path(os.environ['TMPDIR'])/'m16/round3'
final=base/'final'
out=Path('tests/fixtures/m16/round3')
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def exits(p):
    d=json.loads(p.read_text());assert len(d)==9 and not any(d.values()),(p,d)
    return d
validation={}
for phase in ['change1-goldens-early','change2-goldens-unique','change3-goldens-unique','change4-goldens']:
    validation[phase]=exits(base/phase/'wasm-exits.json')
for phase in ['change2','change3']:
    d=json.loads((base/phase/'native-exits.json').read_text());assert len(d)==29 and not any(d.values()),(phase,d)
    validation[phase+'-native']=d
for name in ['final-release-tests','final-release-clippy','final-release-build']:
    assert (final/(name+'.exit')).read_text().strip()=='0',name
    validation[name]=0
s=(final/'final-release-tests.log').read_text()
counts=[int(x) for x in re.findall(r'test result: ok\. (\d+) passed;',s)]
assert sum(counts)==388,(counts,sum(counts))
validation['native_tests']=sum(counts)
validation['native_targets']=len(counts)
assert digest(final/'production.wasm')==digest(Path('target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'))
assert digest(base/'round2-production.wasm')=='fe6f105058cac844dcc673857f9b04e4c6cac7475646265dcde718c06a950dd2'
source=json.loads((final/'source-sha256.json').read_text())
assert all(digest(Path(p))==h for p,h in source.items()),'source changed during campaign'
for folder in ['retained','retained-r2']:
    runs=json.loads((final/folder/'ab-adjacent-runs.json').read_text())
    assert len(runs)==30,(folder,len(runs))
    assert {r['pair'] for r in runs}=={1,2,3,4,5}
launch=json.loads((final/'gates/launch-gates.json').read_text())
assert len(launch['results'])==160,len(launch['results'])
# A deadline assertion is retained; other harness errors must be resolved.
assert all('preroll callback deadline' in x['error'] for x in launch['errors']),launch['errors']
for family,expected in [('lanes',360),('rows',80),('tails',20),('service',960)]:
    data=json.loads((final/'expanded'/f'gates-{family}.json').read_text())
    assert len(data['results'])==expected,(family,len(data['results']),expected)
    assert {r['pair'] for r in data['results']}==set(range(5)),family
    assert not any('error' in r for r in data['results']),(family,'harness error')
decode=json.loads((final/'gates/decode.json').read_text())
assert len(decode['results'])==140,len(decode['results'])
assert {r['baseline'] for r in decode['results']}=={'m15','round2'}
for family in ['empty','padding','busy','prefix','overload']:
    data=json.loads((final/'gates'/f'gates-{family}.json').read_text())
    assert not any('error' in r for r in data['results']),(family,'harness error')
artifacts={str(p.relative_to(base)):digest(p) for p in base.glob('*wasm')}
artifacts.update({str(p.relative_to(base)):digest(p) for p in final.glob('*wasm')})
artifacts['m15-production']=digest(base.parent/'m15.wasm')
artifacts['m15-benchmark']=digest(base.parent/'m15-bench.wasm')
raw={str(p.relative_to(final)):digest(p) for p in sorted(final.rglob('*')) if p.is_file() and p.suffix not in ['.wasm','.tar']}
harness={str(p):digest(p) for p in sorted(Path('tests').glob('m16-r3-*')) if p.is_file()}
manifest={'source':source,'harness':harness,'artifacts':artifacts,'raw':raw,'validation':validation}
(out/'sha256.json').write_text(json.dumps(manifest,indent=2)+'\n')
(final/'validation.json').write_text(json.dumps(validation,indent=2)+'\n')
print('validated',sum(counts),'native tests, all snapshot wasm suites, five-pair matrices; hashed',len(raw),'raw files')
