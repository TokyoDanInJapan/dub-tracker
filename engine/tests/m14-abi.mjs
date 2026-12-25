import {legacyStatus} from './status-compat.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const bytes=fs.readFileSync(new URL('../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url));
const module=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(module),[]);
const expected={dt_abi_version:0,dt_init:2,dt_upload_ptr:0,dt_load_song:3,dt_play:2,dt_play_chased:3,dt_play_chased_preroll:4,dt_stop:0,dt_panic:0,dt_set_loop_pattern:1,dt_set_live:2,dt_preview_on:5,dt_preview_off:1,dt_process:1,dt_out_l:0,dt_out_r:0,dt_status:0,dt_status_ack:0,dt_sample_alloc:4,dt_sample_write:3,dt_sample_commit:1,dt_sample_free:1};
const e=new WebAssembly.Instance(module,{}).exports;
assert.deepEqual(Object.keys(e).filter(k=>k.startsWith('dt_')).sort(),Object.keys(expected).sort());
for(const [name,arity] of Object.entries(expected))assert.equal(e[name].length,arity,name);
assert.equal(e.dt_abi_version(),6);assert.equal(e.dt_init(192000,0),0);assert.equal(legacyStatus(e,e.memory.buffer)[0],7);
// The complete 4 MiB upload allocation is writable without growing memory.
const memory=e.memory.buffer;new Uint8Array(memory,e.dt_upload_ptr(),4194304).fill(0);assert.equal(e.dt_load_song(4194305,1,1),-3);assert.equal(memory,e.memory.buffer);
console.log('Import-free wasm; 22 production exports and parameter arities; ABI 6 / status 7; 4 MiB upload checked.');
