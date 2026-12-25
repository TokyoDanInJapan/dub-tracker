// Only reads the archived accepted tree; never imports the concurrent web tree.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const root=process.env.TMPDIR+'/m16',base=root+'/baseline';
const {DEMOS}=await import(pathToFileURL(base+'/web/src/model/demos.ts'));
const {encodeSong}=await import(pathToFileURL(base+'/web/src/model/encode.ts'));
const {workload}=await import(pathToFileURL(base+'/engine/tests/m14-encoder.mjs'));
const contract=JSON.parse(fs.readFileSync(base+'/spec/contract.json'));
const fixtures=[];
function add(name,b,frames,actions){fs.writeFileSync(root+'/'+name+'.dubt',b,{flag:'wx'});fs.writeFileSync(root+'/'+name+'.schedule',actions.join('\n')+'\n',{flag:'wx'});fixtures.push({name,frames,blob:createHash('sha256').update(b).digest('hex'),schedule:createHash('sha256').update(actions.join('\n')+'\n').digest('hex')});}
for(const d of DEMOS){const b=Buffer.from(encodeSong(d.make())),frames=Math.ceil(48000*(b.readUInt16LE(18)*64*60/b.readFloatLE(20)/4+2));add(d.key,b,frames,['0 play',`${frames-96000} stop`]);}
for(const bias of [0,.1,.2,.3,.4]){const b=workload(contract,{pattern:64,song:64,width:2});b.writeUInt16LE(14,4);b.writeFloatLE(bias,2368+3*256+4+20*4);const actions=[];for(let f=0;f<65536;f+=8192){if(f>0)actions.push(`${f} bias ${f%16384?0:.4}`);for(let ch=0;ch<64;ch++)actions.push(`${f} preview ${ch%16} 33 4 0 32`);}add('bias-'+bias,b,65536,actions);}
for(const [name,opts] of [['m14-width-knock',{width:2,voice:'kick'}],['m14-128-lanes',{width:2,dense:true}]]){add(name,workload(contract,opts),262144,['0 play','65536 live 280 1','131072 live 280 30','196608 stop']);}
fs.writeFileSync('tests/fixtures/m16/inputs.json',JSON.stringify(fixtures,null,2)+'\n',{flag:'wx'});
fs.writeFileSync(root+'/inputs.json',JSON.stringify(fixtures,null,2)+'\n',{flag:'wx'});
