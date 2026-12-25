#!/usr/bin/env python3
from pathlib import Path
import os,json
p=Path(os.environ['TMPDIR'])/'m19'/os.environ.get('M19_RUN','resume-3')
validation='validation-resumed.log' if (p/'validation-resumed.log').exists() else 'validation.log'
for name in (['rest-campaign.log',validation] if (p/'rest-campaign.log').exists() else ['campaign.log',validation]):
 f=p/name
 if f.exists():print(name, '\n'.join(f.read_text().splitlines()[-3:]))
files=sorted(p.rglob('*.log'),key=lambda f:f.stat().st_mtime)
for f in files[-2:]:
 lines=f.read_text().splitlines();last=next((line for line in reversed(lines) if line.startswith('{')),lines[-1] if lines else '(empty)')
 try:
  r=json.loads(last);last=str({k:r[k] for k in ['name','label','pair','build','m','meanUs','pass'] if k in r})
 except (ValueError,TypeError):
  if last=='{':last=next((line.strip() for line in reversed(lines) if 'name:' in line),last)
  last=last[:220]
 print(f.relative_to(p),last)
 if f.name=='gates-starts.log' and f.with_suffix('.json').exists():print('Completed start observations:',len(json.loads(f.with_suffix('.json').read_text())))
 if f.name=='aa-gates-starts.log' and (p/'aa-gates/gates-starts.json').exists():print('Completed A/A start observations:',len(json.loads((p/'aa-gates/gates-starts.json').read_text())))
 if f.name=='service.log' and (f.parent/'cpu-services.json').exists():
  data=json.loads((f.parent/'cpu-services.json').read_text())
  print('Completed service observations:',len(data),'preroll:',sum(r['label'].startswith('preroll/') for r in data))
