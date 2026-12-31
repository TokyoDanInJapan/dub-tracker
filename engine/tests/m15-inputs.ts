// Freeze the f496c58 demos with their original v13 semantics, before DSP edits.
import fs from 'node:fs';
import {DEMOS} from '../../web/src/model/demos.ts';
import {encodeSong} from '../../web/src/model/encode.ts';
import {shapingBlob} from './m10-wasm.mjs';
const root='tests/fixtures/m15/';
for(const demo of DEMOS){const b=Buffer.from(encodeSong(demo.make())); b.writeUInt16LE(13,4); for(let i=0;i<16;i++)if(b.readUInt32LE(2368+i*256)===4)b.writeFloatLE(0,2368+i*256+4+20*4);fs.writeFileSync(`${root}${demo.key}.dubt`,b,{flag:'wx'});}
const contract=JSON.parse(fs.readFileSync('../spec/contract.json','utf8'));
const b=Buffer.from(shapingBlob(contract));b.writeUInt16LE(12,4);b.writeFloatLE(0,2368+3*256+4+20*4);
fs.writeFileSync(`${root}sweep.dubt`,b,{flag:'wx'});
