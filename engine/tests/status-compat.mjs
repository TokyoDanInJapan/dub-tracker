// Historical harness view, preserving semantic word numbers across ABI 6.
export function legacyStatus(e,memory=e.memory.buffer){
 const expanded=e.dt_abi_version()>=6,view=new Uint32Array(memory,e.dt_status(),expanded?98:48);
 if(!expanded)return view;
 const read=i=>view[i>=28&&i<48?i+48:i];
 const snapshot=()=>Uint32Array.from({length:48},(_,i)=>read(i));
 return new Proxy(view,{get(target,key){
  if(typeof key==='string'&&/^\d+$/.test(key))return read(Number(key));
  if(key==='length')return 48;
  if(key==='buffer')return snapshot().buffer;
  if(key==='byteOffset')return 0;
  if(key==='byteLength')return 192;
  if(key==='slice'||key==='subarray')return (start=0,end=48)=>{start=start<0?Math.max(48+start,0):Math.min(start,48);end=end<0?Math.max(48+end,0):Math.min(end,48);return Uint32Array.from({length:Math.max(0,end-start)},(_,i)=>read(start+i));};
  if(key===Symbol.iterator)return function*(){for(let i=0;i<48;i++)yield read(i);};
  const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(snapshot()):v;
 }});
}
