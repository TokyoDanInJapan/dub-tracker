"""Run every release test binary and immutable wasm suite for one source snapshot.

Independent native test executables run concurrently; no timing campaign runs
alongside this validator. Final validation also runs plain cargo test --release.
"""
import concurrent.futures
import json
import os
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
out = Path(os.environ['M16_RESULTS'])
out.mkdir(parents=True, exist_ok=True)
with (out/'compile.log').open('w') as log:
    build = subprocess.run(['cargo','test','--release','--no-run','--message-format=json'],cwd=root,stdout=subprocess.PIPE,stderr=log,text=True,check=True)
(out/'compile.jsonl').write_text(build.stdout)
executables = []
for line in build.stdout.splitlines():
    item = json.loads(line)
    if item.get('reason') == 'compiler-artifact' and item.get('profile',{}).get('test') and item.get('executable'):
        executables.append((item['target']['name'],item['executable']))
def run(item):
    name,exe = item
    with (out/(name+'.log')).open('w') as log:
        code = subprocess.run([exe],cwd=root,stdout=log,stderr=subprocess.STDOUT).returncode
    print(name,code,flush=True)
    return name,code
with (out/'wasm-build.log').open('w') as log:
    subprocess.run(['cargo','build','--release','--target','wasm32-unknown-unknown'],cwd=root,stdout=log,stderr=subprocess.STDOUT,check=True)
wasm = root/'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'
(out/'production.wasm').write_bytes(wasm.read_bytes())
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    results = dict(pool.map(run,executables))
(out/'native-exits.json').write_text(json.dumps(results,indent=2)+'\n')
assert not any(results.values()), results
env = dict(os.environ,DT_WASM=str(out/'production.wasm'),M16_RESULTS=str(out/'wasm'))
subprocess.run(['python3','tests/m16-r3-goldens.py'],cwd=root,env=env,check=True)
(out/'passed').write_text('All native binaries and nine wasm suites passed.\n')
