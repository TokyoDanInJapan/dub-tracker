"""Generate adjacent before/after runs from unchanged expanded gate bodies."""
from pathlib import Path
p=Path(__file__).resolve().parent
s=(p/'m16-gates.mjs').read_text()
s=s.replace("const module=new WebAssembly.Module(fs.readFileSync(wasm)),results=[],failures=[],inputs=[];", "const builds={before:new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM_BEFORE)),after:new WebAssembly.Module(fs.readFileSync(wasm))};let module=builds.after,build='after';const results=[],failures=[],inputs=[];")
s=s.replace('function run(label,fn){', "let pair=0;function run(label,fn){for(const name of (pair%2?['after','before']:['before','after'])){build=name;module=builds[name];runOne(label,fn);}}\nfunction runOne(label,fn){")
s=s.replace('r={label,...r,before,after,load:', 'r={label,build,pair,...r,before,after,load:')
# empty/padding already contain five alternating N16/N64 pairs. For all other
# families alternate the build first and execute every workload five times.
s=s.replace("if(want('empty'))", "for(pair=0;pair<(selected==='empty'||selected==='padding'?1:5);pair++){\nif(want('empty'))")
s=s.replace('fs.writeFileSync(root+`/gates-${selected}.json`', '}\nfs.writeFileSync(root+`/gates-${selected}.json`')
s=s.replace("const before=uptime();let r;", "const before=uptime();let r;")
# Also alternate build order inside the existing five padding/empty pairs.
s=s.replace("function run(label,fn){for(const name of (pair%2?", "function run(label,fn){const orderPair=selected==='empty'?Number(label.split('/')[2]):selected==='padding'?Number(label.split('/')[2]):pair;for(const name of (orderPair%2?")
(p/'m16-r2-expanded.mjs').write_text(s)
