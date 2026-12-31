import {fixture18,eq} from './m18-encoder.mjs';
export {eq};
export function resize18(old,m=16){
 if(old.readUInt16LE(4)!==17||m<1||m>64)throw Error('v17/count');
 const i=320+384*old[12],h=i+4096;
 const b=Buffer.concat([old.subarray(0,i+256*Math.min(16,m)),Buffer.alloc(256*Math.max(0,m-16)),old.subarray(h)]);
 b.writeUInt16LE(18,4);b[15]=m;b.writeUInt32LE(b.length,8);return b;
}
export function fixture19(options={},m=16){const f=fixture18(options),b=resize18(f.b,m),delta=256*(m-16);return {...f,b,h:f.h+delta,c:f.c+delta,m};}
