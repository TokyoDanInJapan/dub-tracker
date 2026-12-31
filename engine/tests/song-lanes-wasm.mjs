// Run the unchanged M10 song-lane benchmark in isolation so earlier gates do
// not prevent measuring it. Functions and the timed loop are read verbatim.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
const contract=JSON.parse(fs.readFileSync(process.env.DT_CONTRACT??new URL('../../spec/contract.json',import.meta.url)));
const module=new WebAssembly.Module(fs.readFileSync(process.env.DT_WASM??new URL('../target/wasm32-unknown-unknown/release/dubtracker_engine.wasm',import.meta.url)));
const source=fs.readFileSync(new URL('./wasm.mjs',import.meta.url),'utf8');
const fn=name=>{const start=source.indexOf(`function ${name}(`);assert(start>=0);return source.slice(start,source.indexOf('\n}',start)+2);};
const loop=source.slice(source.indexOf('let worstSongUs=0;'),source.indexOf('// Optional saved pre-optimization artifact'));
new Function('os','assert','performance','contract','module',[
 fn('blob'),'const small=blob(),max=blob(64);',fn('instance'),...['samplerBlob','promoteV3','enableMix','slice2Blob','noiseBlob','delayBlob','glueBlob','channels16Blob'].map(fn),fn('songLaneBlob'),fn('checkDistinctSongRamps'),loop,
].join('\n'))(os,assert,performance,contract,module);
