// Normalise historical fields without consulting the web encoder. The native
// migration oracle covers old eight-channel prefixes; this writer handles v7+.
export function neutral13(bytes,contract){
 const b=Buffer.from(bytes),version=b.readUInt16LE(4);
 if(version<7)return null;
 for(const p of contract.globalParams)if((p.since??1)>version&&(p.since??1)<=13)b.writeFloatLE(p.legacy??p.default,64+p.index*4);
 for(let ch=0;ch<16;ch++)for(const p of contract.channelParams)if((p.since??1)>version&&(p.since??1)<=13)b.writeFloatLE(p.legacy??p.default,320+ch*128+p.index*4);
 for(let i=0;i<16;i++){const o=2368+i*256,t=contract.instrumentTypes.find(t=>t.id===b.readUInt32LE(o));if(t)for(const p of [...contract.instrumentCommonParams,...t.params])if((p.since??1)>version&&(p.since??1)<=13)b.writeFloatLE(p.legacy??p.default,o+4+p.index*4);}
 const np=b.readUInt16LE(16),orders=b.readUInt16LE(18),cells=(6464+orders*2+3)&~3,start=cells+np*64*16*12,table=Buffer.alloc((np*2+3)&~3),records=[];
 const migrate=(target,offset)=>{if(version<=8&&target>=256&&(target-256)%32===11){const q=b.readUInt16LE(offset);if(q!==65535)b.writeUInt16LE(Math.round(Math.floor(3*q/65534+.5)*65534/5),offset);}};
 for(let p=0;p<np;p++){let count=0;for(let i=0;i<8;i++){const o=start+(p*8+i)*132,target=b.readUInt16LE(o);if(target===65535)continue;for(let r=0;r<64;r++)migrate(target,o+4+r*2);records.push(b.subarray(o,o+132));count++;}table.writeUInt16LE(count,p*2);}
 const suffix=start+np*8*132;
 if(version>=8){let o=suffix+4;for(let i=0;i<b.readUInt16LE(suffix);i++){const target=b.readUInt16LE(o),n=b.readUInt16LE(o+4);o+=8;for(let j=0;j<n;j++,o+=4)migrate(target,o+2);}}
 const out=Buffer.concat([b.subarray(0,start),table,...records,version>=8?b.subarray(suffix):Buffer.alloc(4)]);out.writeUInt16LE(13,4);out.writeUInt32LE(out.length,8);return out;
}
