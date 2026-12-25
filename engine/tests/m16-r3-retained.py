"""Frozen retained bodies, five adjacent alternating pairs; selectable baseline."""
from pathlib import Path
import os
original = Path(__file__).resolve().parents[1] / 'scripts/m16-retained-ab.py'
source = original.read_text().replace("(root/'tests/fixtures/m16/cpu-retained.json')", "(raw/'cpu-retained.json')")
source = source.replace("str(base/'m15-bench.wasm')", "os.environ.get('DT_WASM_BEFORE', str(base/'m15-bench.wasm'))")
# Historical M15/M16 JSON labels mean baseline/candidate when selecting R2.
exec(compile(source, str(original), 'exec'), {'__file__': str(original), '__name__': '__main__'})
