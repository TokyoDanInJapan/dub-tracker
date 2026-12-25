// Freeze HEAD inputs using the archived encoder, never the concurrent web tree.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {fixture18,eq,lanes18,channelId} from '../tests/m18-encoder.mjs';
const root=process.env.TMPDIR+'/m19',base=root+'/baseline';
const {DEMOS}=await import(pathToFileURL(base+'/web/src/model/demos.ts'));
const {encodeSong}=await import(pathToFileURL(base+'/web/src/model/encode.ts'));
const write=(path,data)=>{if(process.argv.includes('--verify'))assert.equal(createHash('sha256').update(fs.readFileSync(path)).digest('hex'),createHash('sha256').update(data).digest('hex'),path);else fs.writeFileSync(path,data,{flag:'wx'});};
const manifest=[]; const hash=b=>createHash('sha256').update(b).digest('hex');
function add(name,b,frames,actions){const schedule=actions.join('\n')+'\n';write(root+'/'+name+'.dubt',b);write(root+'/'+name+'.schedule',schedule);manifest.push({name,frames,blob:hash(b),schedule:hash(schedule)});}
for(const d of DEMOS){const b=Buffer.from(encodeSong(d.make())),frames=Math.ceil(48000*(b.readUInt16LE(18)*64*60/b.readFloatLE(20)/4+2));add(d.key,b,frames,['0 play',`${frames-96000} stop`]);}
for(const kind of ['inserts','song-chords','lfo-width','edit-chase']){
 const f=fixture18({n:16,p:4,o:4,busy:[0,1,7,15],voice:'stab',dense:true,width:2});
 for(const ch of Array.from({length:16},(_,i)=>i))for(let s=0;s<4;s++)eq(f,ch,s,{2:s,4:-6});
 for(const ch of [0,1,7,15]){for(const [i,v] of [[10,.6],[11,4],[12,3+ch%3],[26,150]])f.b.writeFloatLE(v,320+128*ch+4*i);}
 f.b[f.h]=6;[0,4,7,12,16,19].forEach((v,i)=>f.b[f.h+1+i]=v);
 for(let row=0;row<256;row++)for(const ch of [0,1,7,15]){const o=f.c+(row*16+ch)*12;f.b[o+3]=0;f.b[o+7]=2;}
 lanes18(f,'hz-q');
 const actions=['0 play','512 preview 0 60 5 256 48',`8192 live ${channelId(0,12)} 5`,`16384 live ${channelId(0,26)} 20000`];
 if(kind==='edit-chase'){const b=Buffer.from(f.b);b[f.h+2]=5;write(root+'/feature-edit.dubt',b);actions.push('24576 edit feature-edit','32768 chase 2 0 77 16','49152 edit feature-edit');}
 actions.push('98304 stop');add('v17-'+kind,f.b,131072,actions);
}
fs.mkdirSync('tests/fixtures/m19',{recursive:true});write('tests/fixtures/m19/inputs.json',JSON.stringify(manifest,null,2)+'\n');
write('tests/fixtures/m19/inputs.txt',manifest.map(v=>`${v.name} ${v.frames}`).join('\n')+'\n');
