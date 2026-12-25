"""Run the frozen retained runner without overwriting round-one metadata."""
from pathlib import Path
import os
original = Path(__file__).resolve().parents[1] / 'scripts/m16-retained-ab.py'
source = original.read_text().replace("(root/'tests/fixtures/m16/cpu-retained.json')", "(raw/'cpu-retained.json')")
exec(compile(source, str(original), 'exec'), {'__file__': str(original), '__name__': '__main__'})
