"""Append Round 4 without changing any byte of rounds 1–3."""
from pathlib import Path
import os,json,statistics as stat,hashlib,csv,re
base=Path(os.environ['TMPDIR'])/'m16/round4/final';out=Path('tests/fixtures/m16/round4')
def read(p):return json.loads(p.read_text())
def table(h,rs):return '\n'.join(['| '+' | '.join(h)+' |','| '+' | '.join(['---']*len(h))+' |']+['| '+' | '.join(map(str,r))+' |' for r in rs])
relative=read(out/'retained.json');audio=[r for r in relative if r['workload'].endswith('/meanUs') and ('/audio/' in r['workload'] or '/width-release-tails-settled-zero/' in r['workload'])]
launch=read(out/'launch.json');groups={}
for r in launch:
 if r['build']=='round4':groups.setdefault((r['busyCount'],r['chase'],r['sr'],r['rows']),[]).append(r)
passes=sum(all(r['pass'] for r in rs) for rs in groups.values())
failures=list(csv.DictReader((out/'failed-gates.csv').open()))
sha=hashlib.sha256((base/'production.wasm').read_bytes()).hexdigest()
parts=['''## Round 4 — mid-song start cost

**PCM and frozen behavior are preserved. Performance acceptance remains unmet.**
This section supersedes earlier build results only for round-four performance;
rounds 1–3 above remain byte-for-byte unchanged. No timing threshold, callback
budget, voice/event limit, synchronous load protocol, coefficient refresh grid,
RNG schedule, or whole-strip idle eligibility rule was relaxed.
''']
parts.append(f'The final five-pair campaign passes **{passes}/16 expanded launch-service cases in all five runs** and **{sum(r["medianRatio"]<=1.01 for r in audio)}/{len(audio)} retained relative audio gates against M15**. The complete inventory contains **{len(failures)} failing gate rows**, with every failure and its load below. A faster median or diagnostic profile does not waive an ordinary callback peak.\n')
r3_audio=[r for r in read(out/'retained-round3.json') if r['workload'].endswith('/meanUs') and ('/audio/' in r['workload'] or '/width-release-tails-settled-zero/' in r['workload'])]
parts.append(f'Across the {len(r3_audio)} retained audio workloads, the median of the individual R4/R3 paired ratios is {stat.median(r["medianRatio"] for r in r3_audio):.4f}; the largest individual median ratio is {max(r["medianRatio"] for r in r3_audio):.4f}. The full distributions are in [retained-round3.json](tests/fixtures/m16/round4/retained-round3.json). This summary does not replace any per-workload gate.\n')
parts.append('''### Changes and exactness

- Chase notes track occupied and pending slots. Flush visits pending notes;
  restoration sorts only nonempty groups, retaining `(time, channel)` order;
  cancellation clears only touched groups. Queue clearing returns live slots
  instead of rebuilding all 1,024 free entries. Serial order, overflow policy,
  group identities and future event deadlines are unchanged.
- Inheritance snapshots and restores visit changed slots. Row snapshots carry
  note/inheritance/command masks, so prefix replay, note scheduling and row
  command dispatch visit meaningful cells in ascending channel order. Empty and
  scheduling-only commands no longer invalidate unrelated control snapshots.
  Slide scans and resets visit touched controls.
- Default strip caches are prepared at initialization without advancing time.
  Control reset/settle and DSP history clearing visit touched strips; untouched
  defaults keep their exact fixed points and zero histories. Oversampling
  histories clear only used strips and detached residuals clear only written
  banks. Meter acknowledgement clears recorded peaks instead of idle capacity.
  Required LFO/RNG evolution and the 32-callback warmup/K-block budgets remain.
- Hidden preroll still calls the same `clock()` and `sample()` as ordinary audio.
  The whole-strip skip predicate is unchanged, including stationary width and
  width-Hz requirements. A new 64-channel oracle compares hidden preparation,
  restart, live writes, audible launch and late high-channel wake with the
  always-advance path at 48 and 96 kHz, with note chase both off and on.
- Pan square roots and SVF denominators are cached at their original control
  updates. SVF zero processing returns the original positive-zero result only
  for positive-zero histories and a finite positive denominator; it does not
  skip the strip's control clocks. A differential checks output and state bits
  against the original recurrence through signed zero, wake and decay.
- Stationary global controls retain their exact cached values. Writes, lanes,
  reset and settle invalidate them; moving controls execute the original f32
  recurrence. Master gain and output trim continue per sample, preserving the
  existing nonfinite-recovery boundary. An intermediate version failed direct
  fault injection and was rejected; the unchanged integration test now passes.
- Wasm lane powers omit redundant runtime domain checks after clamping the
  normalized input. Prepared bases are checked at compile time. The original
  exponent-dependent arithmetic and coefficients are unchanged; 33,554,432
  differential inputs plus exact endpoints match the toolchain's wasm `powf`.
- Edit decoding reuses a cell bank only after exact comparison of all twelve
  bytes under the same format version. A partial cell-validation failure
  invalidates the cache before writes. Local validated-row reuse also handles
  alternating rows. Changed bytes retain the original validation/error order;
  no hash, revision number or sampled comparison stands in for byte equality.
  Upload and validation still must read the larger N64 wire representation.

The render changes apply to active A16/A32 callbacks as well as hidden preroll.
The lane and maximum-blob service matrices below measure their effects without
changing those workloads or their gates.

### Validation and measurement

All retained implementation snapshots received native compatibility captures,
idle-skip/padding/RNG checks and all nine immutable wasm suites. Snapshot one's
native executables were isolated and rechecked after detecting a possible
shared-target rebuild race; its reconstructed production wasm is byte-equal to
the initially tested artifact. A rejected global-cache intermediate is retained
separately, including its nonfinite-recovery failure. No golden was regenerated.

Timing and profiling ran serially on CPU 7 with Node `--no-liftoff`. Retained
M15/candidate and round-three/candidate comparisons each use five adjacent,
alternating pairs. Expanded ordinary families and production launch service
also use five pairs. Uptime is logged before/after each workload. Original
warmups, callback bodies and limits are unchanged; no host-load/JIT/GC waiver
is applied. The independent launch-padding diagnostic uses the same final
harness for both production builds and verifies N16/N64 PCM equality in every
pair, plus matching round-three/round-four PCM hashes. It adds no acceptance
gate.
''')
parts.append((base/'launch-tables.md').read_text())
padding=read(out/'launch-padding-after.json');deltas={}
for kind in ['edit/restart','preparation','hidden render','launch / first audible render']:
 values=[]
 for chase in [0,1]:
  for sr in [48000,96000]:
   for length in [16,32]:
    a=sorted([r for r in padding if (r['n'],r['chase'],r['sr'],r['rows'])==(16,chase,sr,length)],key=lambda r:r['pair'])
    b=sorted([r for r in padding if (r['n'],r['chase'],r['sr'],r['rows'])==(64,chase,sr,length)],key=lambda r:r['pair'])
    def peak(r):
     if kind=='edit/restart':return r['callbackPeaks'][kind]
     if kind=='preparation':return max(r['phasePeaks']['prefix'],r['phasePeaks']['initialization'])
     return r['phasePeaks']['render' if kind=='hidden render' else 'launch']
    values.append(stat.median((peak(y)-peak(x))*1000 for x,y in zip(a,b)))
 deltas[kind]=values
parts.append('### Launch padding interpretation\n\n**The main equal-start-cost target is not demonstrated.** The table below summarizes the range of the eight per-configuration median paired N64−N16 differences; it does not introduce a gate or discard outlying peaks.\n\n'+table(['Callback kind','Smallest paired difference µs','Largest paired difference µs'],[[kind,f'{min(values):.2f}',f'{max(values):.2f}'] for kind,values in deltas.items()])+'\n\nEdit/restart retains count-dependent upload and exact wire-byte validation, along with base-control comparisons. Row snapshot construction still reads declared cells before its sparse consumers run. The sparse chase, history, inheritance and status changes therefore do not justify claiming that every declared-count cost has been removed. Preparation and render peak differences are too dispersed to establish parity in this campaign. All of those results remain visible above.\n')
profiles=read(out/'profiles.json');byname={r['name']:r for r in profiles};rows=[]
for busy in [16,32]:
 for sr in [48000,96000]:
  a=byname[f'profile-round3-{busy}-{sr}'];b=byname[f'profile-round4-{busy}-{sr}']
  def selftime(r,term):return sum(v for k,v in r['selfSeconds'].items() if term in k)
  rows.append([f'{busy}/{sr}',a['worst']['call']+1,f'{a["medianUs"]:.2f}',f'{b["medianUs"]:.2f}',f'{selftime(a,"Engine6sample"):.4f} / {selftime(b,"Engine6sample"):.4f}',f'{selftime(a,"sample_lanes"):.4f} / {selftime(b,"sample_lanes"):.4f}'])
parts.append('### Exact callback replay profiles\n\nEach pair restores the same pre-call state and callback ordinal for 1,000 repetitions. Snapshot copies are outside callback timers. These serial profiles are diagnostic; their medians do not replace gate peaks. Candidate-only profiles also retain each candidate traversal\'s own worst observed callback.\n\n'+table(['Busy / Hz','Callback','R3 median µs','R4 median µs','Engine::sample self s, R3 / R4','Lane evaluation self s, R3 / R4'],rows)+'\n')
own=[byname[f'profile-round4-worst-{busy}-{sr}'] for busy in [16,32] for sr in [48000,96000]]
parts.append(table(['R4 own worst / busy / Hz','Callback','Replay median µs','Engine::sample self s','Lane evaluation self s'],[[r['name'].removeprefix('profile-round4-worst-'),r['worst']['call']+1,f'{r["medianUs"]:.2f}',f'{selftime(r,"Engine6sample"):.4f}',f'{selftime(r,"sample_lanes"):.4f}'] for r in own])+'\n\nThe remaining named wasm work is concentrated in `Engine::sample`, lane evaluation, voice synthesis and their math calls. The exact cuts target cached pan/SVF terms, stationary global controls and redundant lane-domain checks. These profiles do not establish that the remaining A16/A32 render cost meets its callback deadline.\n')
paired=read(out/'paired-expanded.json');targets=[r for r in paired if r['label'] in ['lanes/A32/0/64/64/distinct','lanes/A32/2/64/64/distinct','service/96000/64/maximum/0/false','service/96000/64/maximum/0/true']]
parts.append('### Remaining lane and maximum-blob targets\n\n'+table(['Workload','R3 median µs','R4 median µs','Paired ratio','R4 worst run µs','Load'],[[r['label'],f'{stat.median(r["before"]):.2f}',f'{stat.median(r["after"]):.2f}',f'{r["ratio"]:.4f}',f'{max(r["after"]):.2f}',r['load']] for r in targets])+'\n')
tables=(base/'round4-tables.md').read_text();parts.append(tables[tables.index('### Every remaining failing gate'):])
counts=sum(int(n) for n in re.findall(r'test result: ok\. (\d+) passed;', (base/'final-release-tests.log').read_text()))
parts.append('### Final validation and artifacts\n\n'+table(['Check','Result'],[['cargo test --release',f'{counts} passed; zero failed'],['cargo clippy --all-targets --release -- -D warnings','Passed'],['Release wasm build','Passed; byte-equal to measured production'],['Immutable wasm suites / idle-skip / hidden preroll / padding / RNG','Passed; captures unchanged'],['Wasm lane powers','33,554,432 differential inputs plus endpoints passed']])+f'\n\nProduction wasm SHA-256:\n\n```\n{sha}\n```\n\n[Reproduction guide](tests/fixtures/m16/round4/README.md), [hash manifest](tests/fixtures/m16/round4/sha256.json), [all failing gates](tests/fixtures/m16/round4/failed-gates.csv), [launch distributions](tests/fixtures/m16/round4/launch.json), and [serial profiles](tests/fixtures/m16/round4/profiles.json) are retained in `engine/`. Full artifacts and logs are under `$TMPDIR/m16/round4/final/`. No commit or state-changing git command was run.\n')
original=(base.parent/'report-before.md').read_bytes();path=Path('M16_REPORT.md');current=path.read_bytes();assert current==original or current.startswith(original+b'\n\n## Round 4'), 'earlier report sections changed'
path.write_bytes(original+b'\n\n'+('\n'.join(parts)).encode())
print('Appended Round 4:',counts,'tests,',passes,'launch cases passing,',len(failures),'failing gate rows; wasm',sha)
