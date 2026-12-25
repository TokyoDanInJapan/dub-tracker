// Read only the archived HEAD inputs; the cut tool itself is never edited.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=process.env.TMPDIR+'/m17';
const {DEMOS}=await import(pathToFileURL(root+'/baseline/web/src/model/demos.ts'));
const out=[];
for(const [key,from] of [['low-drift',16],['salt-lantern',6]]){
 const s=DEMOS.find(d=>d.key===key).make(),held=s.channels.map(()=>null);
 for(let e=0;e<from;e++)for(let r=0;r<64;r++)for(let ch=0;ch<held.length;ch++){
  const c=s.patterns[s.order[e]].cells[r*held.length+ch];
  if(c.note===254)held[ch]=null;else if(c.note>=1&&c.note<=127)held[ch]={entry:e,row:r,cell:c};
 }
 const inserted=[];
 held.forEach((h,ch)=>{if(h&&s.patterns[s.order[from]].cells[ch].note===0)inserted.push({ch,...h});});
 out.push({key,from,bpm:s.bpm,ticks:s.ticks,inserted});
}
fs.writeFileSync('tests/fixtures/m17/cut-audit.json',JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify(out,null,2));
