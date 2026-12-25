"""Run native snapshot executables from private copies, immune to later builds."""
import json,os,shutil,subprocess,concurrent.futures
from pathlib import Path
root=Path(os.environ.get('M16_SOURCE',Path(__file__).resolve().parents[1]));out=Path(os.environ['M16_RESULTS']);out.mkdir(parents=True,exist_ok=True)
with (out/'compile.log').open('w') as log:
 r=subprocess.run(['cargo','test','--release','--no-run','--message-format=json'],cwd=root,stdout=subprocess.PIPE,stderr=log,text=True,check=True)
(out/'compile.jsonl').write_text(r.stdout);(out/'bin').mkdir(exist_ok=True);jobs=[]
for line in r.stdout.splitlines():
 d=json.loads(line)
 if d.get('reason')=='compiler-artifact' and d.get('profile',{}).get('test') and d.get('executable'):
  name=d['target']['name'];exe=out/'bin'/name;shutil.copy2(d['executable'],exe);jobs.append((name,exe))
def run(job):
 name,exe=job
 with (out/(name+'.log')).open('w') as log:code=subprocess.run([exe],cwd=root,stdout=log,stderr=subprocess.STDOUT).returncode
 print(name,code,flush=True);return name,code
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:codes=dict(pool.map(run,jobs))
(out/'native-exits.json').write_text(json.dumps(codes,indent=2)+'\n');assert not any(codes.values()),codes
