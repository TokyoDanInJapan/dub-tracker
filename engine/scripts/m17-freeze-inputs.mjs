// Only reads the archived accepted tree; never imports the concurrent web tree.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const root=process.env.TMPDIR+'/m17',base=root+'/baseline';
const {DEMOS}=await import(pathToFileURL(base+'/web/src/model/demos.ts'));
const {encodeSong}=await import(pathToFileURL(base+'/web/src/model/encode.ts'));
const fixtures=[];
function add(name,b,frames,actions){fs.writeFileSync(root+'/'+name+'.dubt',b,{flag:'wx'});fs.writeFileSync(root+'/'+name+'.schedule',actions.join('\n')+'\n',{flag:'wx'});fixtures.push({name,frames,blob:createHash('sha256').update(b).digest('hex'),schedule:createHash('sha256').update(actions.join('\n')+'\n').digest('hex')});}
for(const d of DEMOS){const b=Buffer.from(encodeSong(d.make())),frames=Math.ceil(48000*(b.readUInt16LE(18)*64*60/b.readFloatLE(20)/4+2));add(d.key,b,frames,['0 play',`${frames-96000} stop`]);}
const manifest='tests/fixtures/m17/inputs.json';
if(fs.existsSync(manifest))assert.deepEqual(fixtures,JSON.parse(fs.readFileSync(manifest)));
else fs.writeFileSync(manifest,JSON.stringify(fixtures,null,2)+'\n',{flag:'wx'});
