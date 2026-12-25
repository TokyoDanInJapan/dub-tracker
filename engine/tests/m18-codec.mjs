import fs from 'node:fs';
import assert from 'node:assert/strict';
import {insertParamId,decodeInsertParamId} from '../../web/src/contract.gen.ts';
const records=fs.readFileSync(process.env.TMPDIR+'/m18/codec.txt','utf8').trim().split('\n').map(x=>x.split(' ').map(Number));
assert.equal(records.length,3840);const map=new Map(records.map(([id,ch,slot,index])=>[id,{ch,slot,index}]));
for(let id=0;id<=65535;id++)assert.deepEqual(decodeInsertParamId(id),map.get(id));
for(const [id,ch,slot,index,key] of records){assert.equal(insertParamId(ch,slot,index),id);assert.equal(key,2112+64*ch+16*slot+index);}
for(const id of [0xffffffff,8192+65536,12288])assert.equal(decodeInsertParamId(id),undefined);
console.log('3840 insert addresses match Rust/web; 65536 ID decodes and wide-u32 rejection pass.');
