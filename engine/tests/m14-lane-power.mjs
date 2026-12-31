import fs from 'node:fs';
import assert from 'node:assert/strict';
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/m14-bench/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const e=new WebAssembly.Instance(module,{}).exports;
assert.equal(e.dt_bench_lane_power_check(),0,'prepared powers must match this toolchain wasm powf bit for bit');
console.log('Prepared lane powers: 33,554,432 differential inputs plus exact endpoints passed.');
