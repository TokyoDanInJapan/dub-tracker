#!/usr/bin/env python3
"""Audit immutable references and publish compact evidence hashes after validation."""
from pathlib import Path
import os,json,hashlib,subprocess
base=Path(os.environ['TMPDIR'])/'m19';out=base/os.environ.get('M19_RUN','resume-3');dest=Path('tests/fixtures/m19')
assert (out/'VALIDATION_COMPLETE').exists()
def sha(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  while block:=f.read(1048576):h.update(block)
 return h.hexdigest()
baseline=Path.home()/'.cache/dub-techno-sep/wasm/m18-r2-0acc1830.wasm'
assert sha(baseline)=='0acc1830f44f8b4e6c5730dcb270211886f05bccb3bfc67ad03b24ba644b9379'
provenance=json.loads((dest/'provenance.json').read_text())
for name,expected in provenance['retainedFixtures'].items():assert sha(Path(name))==expected,name
assert sha(base/'feature-edit.dubt')==provenance['featureEdit']
captures=[]
native={r.split()[0]:r.split()[2] for r in (dest/'native.sha256').read_text().splitlines()}
wasm={r['name']:r['sha256'] for r in json.loads((dest/'wasm.json').read_text())}
for r in json.loads((dest/'inputs.json').read_text()):
 assert sha(base/(r['name']+'.dubt'))==r['blob'];assert sha(base/(r['name']+'.schedule'))==r['schedule']
 for backend,expected in [('native',native[r['name']]),('wasm',wasm[r['name']])]:
  p=base/(r['name']+'.'+backend+'.f32le');assert p.stat().st_size==8*r['frames'];assert sha(p)==expected,str(p)
  captures.append({'name':r['name'],'backend':backend,'bytes':p.stat().st_size,'sha256':expected})
commit='306aa14dc49b388f32fb1172e17f137e2c47bd17'
audit=json.loads((dest/'m18-source-audit.json').read_text())
for name,expected in audit['files'].items():
 p=base/'baseline'/name;assert sha(p)==expected,name
 original=subprocess.check_output(['git','show',commit+':'+name]);assert original==p.read_bytes(),name
# Include generated runners, raw results, exit evidence, and the measured artifact.
artifacts=[(p,sha(p)) for p in sorted(out.rglob('*')) if p.is_file() and p.suffix in ['.json','.mjs','.wasm']]
(dest/'cpu-evidence.sha256').write_text(''.join(f'{h}  {p.relative_to(base)}\n' for p,h in artifacts))
result={'baselineProductionSha256':sha(baseline),'runtimeSource':{str(p):sha(p) for p in sorted(Path('src').glob('*.rs'))},'ownedHarnesses':{str(p):sha(p) for folder in ['scripts','tests'] for p in sorted(Path(folder).glob('m19*')) if p.is_file()},'retainedFixtureFilesUnchanged':len(provenance['retainedFixtures']),'realM18SourceVerifiedAgainst':commit,'sourceFilesVerified':len(audit['files']),'baselinePCM':captures,'wasm':json.loads((out/'final-wasm.json').read_text()),'cpuDirectory':str(out),'rawArtifactsHashed':len(artifacts),'scope':Path('/proc/self/cgroup').read_text().strip(),'rustc':subprocess.check_output(['rustc','-vV'],text=True),'node':subprocess.check_output(['node','--version'],text=True).strip()}
(dest/'validation.json').write_text(json.dumps(result,indent=2)+'\n');print('Audit passed:',len(captures),'raw baseline PCM files;',len(artifacts),'raw evidence artifacts;',len(audit['files']),'real-M18 source files')
(out/'FINAL_COMPLETE').write_text('Validation, CPU summaries, report and immutable-reference audit completed.\n')
