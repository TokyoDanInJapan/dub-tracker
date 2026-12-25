"""Round 3 tables from complete raw runs; retain every failing gate and load."""
from pathlib import Path
import os
# Reuse the round-two inventory logic with this round's paths and labels.
source=Path('tests/m16-r2-summary.py').read_text()
source=source.replace("M16_R2_DIR", "M16_R3_DIR")
source=source.replace("m16/round2", "m16/round3")
source=source.replace("tests/fixtures/m16/cpu-retained.json", "tests/fixtures/m16/round2/retained.json")
source=source.replace("R2", "R3").replace("R1", "R2")
# The environment key is explicitly round 3, independent of table relabeling.
source=source.replace("M16_R3_DIR", "M16_R3_DIR")
source=source.replace("round2-tables.md", "round3-tables.md")
source=source.replace("'m16/final'", "'m16/round2/strict-final/gates'")
source=source.replace("runs=read(base/'retained/ab-adjacent-runs.json')", "relative_runs=read(base/'retained/ab-adjacent-runs.json'); runs=relative_runs + read(base/'retained-r2/ab-adjacent-runs.json')")
source=source.replace("for x in runs if x['suite']==suite", "for x in relative_runs if x['suite']==suite")
source=source.replace("originalDecoder", "round2")
source=source.replace("Original decoder µs", "Round 2 µs")
source=source.replace("original-decoder", "round-two")
source=source.replace("Service component isolation", "Service components")
source=source.replace("The round-two column shares final apply/render code, so only the decoder comparison isolates a production change.", "Both columns use their complete respective builds. These diagnostic component timings do not replace the original combined-service peak gate.")
# Launch comparisons use production artifacts. Baseline failures do not belong
# in the candidate inventory; both full distributions stay in launch-gates.json.
source=source.replace("all_final.extend(data if isinstance(data,list) else data['results'])", "all_final.extend(r for r in (data if isinstance(data,list) else data['results']) if r.get('build', 'round3') == 'round3')")
exec(compile(source,'tests/m16-r2-summary.py','exec'))
# Add the independent R2 retained comparison and production decode/launch tables.
r2=read(base/'retained-r2/cpu-retained.json')
r2runs=read(base/'retained-r2/ab-adjacent-runs.json')
rows=[]
for r in r2:
 if not r['workload'].endswith('/meanUs') or '/service/' in r['workload']:continue
 suite,index,_,_=r['workload'].split('/')
 rs=[x['results'][int(index)] for x in r2runs if x['suite']==suite]
 rows.append([r['workload'],f"{med(r['m15']):.2f}",f"{med(r['m16']):.2f}",f"{r['medianRatio']:.4f}",loads(rs)])
(out/'retained-r2.json').write_text(json.dumps(r2,indent=2)+'\n')
extra=['### Retained audio versus the preserved round-two benchmark\n\n'+table(['Workload','R2 median µs','R3 median µs','Paired ratio','Load'],rows)]
for name in ['decode','launch-gates']:
 data=read(base/'gates'/f'{name}.json');groups={}
 for r in data['results']:
  key=(r['baseline'],r['label']) if name=='decode' else (r['busyCount'],r['chase'],r['sr'],r['rows'])
  groups.setdefault(key,[]).append(r)
 rows=[]
 for key,rs in groups.items():
  baseline=key[0] if name=='decode' else 'round2'
  a=sorted((r for r in rs if r['build']==baseline),key=lambda r:r['pair'])
  b=sorted((r for r in rs if r['build']=='round3'),key=lambda r:r['pair'])
  assert len(a)==len(b)==5,(name,key,len(a),len(b))
  metric='meanUs' if name=='decode' else 'peakMs';scale=1 if name=='decode' else 1000
  aa=[r[metric]*scale for r in a];bb=[r[metric]*scale for r in b]
  rows.append([str(key),f'{med(aa):.2f}',f'{med(bb):.2f}',f'{med([y/x for x,y in zip(aa,bb)]):.4f}',f'{max(bb):.2f}',loads(rs)])
 note='Decode rows time the production dt_load_song ABI, including load application. Medians and maxima here summarize per-run means of 1,000 calls; individual-call peakUs values remain in decode.json.\n\n' if name=='decode' else 'Rows summarize the original complete callback peak, with no extra warmup.\n\n'
 maximum='R3 largest run mean µs' if name=='decode' else 'R3 maximum peak µs'
 extra.append(f'### Production {name} — five alternating pairs\n\n'+note+table(['Workload','Baseline median µs','R3 median µs','Paired ratio',maximum,'Load'],rows))
with (base/'round3-tables.md').open('a') as f:f.write('\n\n'.join(extra)+'\n')
