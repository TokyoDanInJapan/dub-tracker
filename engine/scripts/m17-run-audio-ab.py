#!/usr/bin/env python3
"""Retain original audio bodies/warmups; five adjacent alternating M16/M17 pairs."""
from pathlib import Path
import os
root=Path(__file__).resolve().parents[1]
source=(root/'scripts/m16-retained-ab.py').read_text()
source=source.replace("base = Path(os.environ['TMPDIR']) / 'm16'", "base = Path(os.environ['TMPDIR']) / 'm17'")
source=source.replace("os.environ.get('M16_RESULTS', str(base))", "str(base/'cpu-retained')")
source=source.replace("str(base/'m15-bench.wasm')", "str(base/'m16-bench.wasm')")
source=source.replace("root/'target/m16-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm'", "base/'m17-bench.wasm'")
source=source.replace("generated = root/'target/m16-adjacent'", "generated = root/'target/m17-adjacent'")
# Keep inherited labels internally; translate the small summary and report.
source=source.replace("(root/'tests/fixtures/m16/cpu-retained.json')", "(root/'tests/fixtures/m17/cpu-retained.json')")
source=source.replace("paired(()=>preroll(on));", "/* audio-only: preroll is outside M17 timing scope */")
source=source.replace("'m13-wasm':18,'m15-sub-wasm':4,'m14-wasm':77", "'m13-wasm':10,'m15-sub-wasm':4,'m14-wasm':33")
# Insert audio-only selection before writing the generated original M14 runner.
needle="    source=re.sub(r\"from '(\\./[^']+)'\""
pos=source.index(needle)
source=source[:pos]+'''    if suite == 'm14-wasm':
        source = source[:source.index("for(const options of [{pattern:64,song:64,points:512}")] + "fs.writeFileSync(new URL('../target/m14-gates.json',import.meta.url),JSON.stringify({results,failures},null,2)+'\\\\n');\\n"
'''+source[pos:]
exec(compile(source,str(root/'scripts/m16-retained-ab.py'),'exec'),{'__file__':str(root/'scripts/m16-retained-ab.py'),'__name__':'__main__'})
