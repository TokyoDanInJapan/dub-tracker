// Capture only with the pre-M10 wasm; verification never regenerates expected hashes.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root = new URL('./fixtures/m10/', import.meta.url);
const capture = process.argv.includes('--capture');
const module = new WebAssembly.Module(fs.readFileSync(capture ? 'target/m10-baseline/target/wasm32-unknown-unknown/release/dubtracker_engine.wasm' : 'target/wasm32-unknown-unknown/release/dubtracker_engine.wasm'));
if(capture) {
  const {DEMOS}=await import('../../web/src/model/demos.ts');
  const {encodeSong}=await import('../../web/src/model/encode.ts');
  const {CHANNEL_PARAMS, INSTRUMENT_TYPES}=await import('../../web/src/contract.gen.ts');
  for(const demo of DEMOS) {
    const song=demo.make(), bytes=new Uint8Array(encodeSong(song)), v=new DataView(bytes.buffer);
    v.setUint16(4,8,true);
    for(let ch=0;ch<16;ch++)for(const p of CHANNEL_PARAMS)if(p.since>8)v.setFloat32(320+ch*128+p.index*4,0,true);
    for(let i=0;i<16;i++) {
      const off=2368+i*256, kind=v.getUint32(off,true);
      const spec=INSTRUMENT_TYPES.find(s=>s.id===kind);
      for(const p of spec?.params??[])if(p.since>8)v.setFloat32(off+4+p.index*4,0,true);
    }
    fs.writeFileSync(new URL(`${demo.key}.dubt`,root),bytes);
  }
  const old=fs.readFileSync('tests/fixtures/song-lanes/v7.dubt');
  const bytes=Buffer.alloc(old.length+4+8+16);old.copy(bytes);bytes.writeUInt16LE(8,4);bytes.writeUInt32LE(bytes.length,8);
  const lane=old.length-3*8*132;
  // All legacy enum destinations in pattern lanes, lower and upper RNG domains.
  for(let p=0;p<3;p++)for(let ch=0;ch<8;ch++) {
    const o=lane+(p*8+ch)*132;bytes.writeUInt16LE(267+ch*32,o);bytes[o+2]=0;
    for(let r=0;r<64;r++)bytes.writeUInt16LE(r%8===0?Math.round(((r/8)%4)*65534/3):65535,o+4+r*2);
  }
  let o=old.length;bytes.writeUInt16LE(1,o);o+=4;bytes.writeUInt16LE(267+15*32,o);bytes.writeUInt16LE(4,o+4);o+=8;
  for(let i=0;i<4;i++){bytes.writeUInt16LE(i*4,o);bytes.writeUInt16LE(Math.round(i*65534/3),o+2);o+=4;}
  fs.writeFileSync(new URL('v8-lfo-lanes.dubt',root),bytes);
}
const manifest=capture?[]:JSON.parse(fs.readFileSync(new URL('wasm.json',root),'utf8'));
const cases=capture?['deep-station','undertow','low-drift','v8-lfo-lanes']:manifest.map(x=>x.name);
for(const name of cases){
 const bytes=fs.readFileSync(new URL(`${name}.dubt`,root)), v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
 const frames=capture?Math.ceil(48000*(v.getUint16(18,true)*64*60/v.getFloat32(20,true)/4+2)):manifest.find(x=>x.name===name).frames;
 const e=new WebAssembly.Instance(module,{}).exports as any;assert.equal(e.dt_init(48000,0),0);
 new Uint8Array(e.memory.buffer,e.dt_upload_ptr(),bytes.length).set(bytes);assert.equal(e.dt_load_song(bytes.length,1,1),0,name);e.dt_play(0,0);
 const l=new Float32Array(e.memory.buffer,e.dt_out_l(),128),r=new Float32Array(e.memory.buffer,e.dt_out_r(),128),h=createHash('sha256');
 for(let f=0;f<frames;f+=128){const n=Math.min(128,frames-f);assert.equal(e.dt_process(n),0);h.update(Buffer.from(l.buffer,l.byteOffset,n*4));h.update(Buffer.from(r.buffer,r.byteOffset,n*4));}
 const sha256=h.digest('hex');if(capture)manifest.push({name,frames,sha256});else assert.equal(sha256,manifest.find(x=>x.name===name).sha256,name);
 console.log({name,frames,sha256});
}
if(capture)fs.writeFileSync(new URL('wasm.json',root),JSON.stringify(manifest,null,2)+'\n');
