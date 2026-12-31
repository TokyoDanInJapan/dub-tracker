"""Summarize paired M20 timings without applying absolute CPU gates."""
import json
import statistics
import sys
from pathlib import Path
rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
print('| Workload | Main mean µs (median) | M20 mean µs (median) | Paired M20/main | A/A ratio range | Positive cost within A/A spread |')
print('| --- | ---: | ---: | ---: | --- | --- |')
for name in dict.fromkeys(r['case'] for r in rows if r['type'] == 'AB'):
    aa = [r for r in rows if r['type'] == 'AA' and r['case'] == name]
    ab = [r for r in rows if r['type'] == 'AB' and r['case'] == name]
    assert len(aa) == 3 and len(ab) == 5, name
    ratio = statistics.median(r['ratio'] for r in ab)
    spread = max(abs(r['ratio'] - 1) for r in aa)
    print(f"| {name} | {statistics.median(r['a'] for r in ab):.3f} | {statistics.median(r['b'] for r in ab):.3f} | {ratio:.5f} | {min(r['ratio'] for r in aa):.5f}–{max(r['ratio'] for r in aa):.5f} | {'yes' if ratio <= 1 + spread else 'NO'} |")
u = [r for r in rows if r['type'] == 'unison7']
assert len(u) == 5
print(f"\nFour-note unison 7: median {statistics.median(r['b'] for r in u):.3f} µs/128 frames; paired median ratio to unison 2 {statistics.median(r['ratio'] for r in u):.5f}; paired median added cost {statistics.median(r['b']-r['a'] for r in u):.3f} µs.")
print(f"1-minute load range: {min(r['load'][0] for r in rows):.2f}–{max(r['load'][0] for r in rows):.2f}.")
