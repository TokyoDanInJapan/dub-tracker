"""Show whether the decoder calls generic bytewise memcmp in each artifact."""
import subprocess, re, json, os, hashlib
from pathlib import Path
base=Path(os.environ['TMPDIR'])/'m16/round2'
def uleb(data,at):
 value=0;shift=0
 while True:
  b=data[at];at+=1;value|=(b&127)<<shift
  if b<128:return value,at
  shift+=7
def string(data,at):
 n,at=uleb(data,at);return data[at:at+n].decode(),at+n
def names(data):
 at=8;result={}
 while at<len(data):
  section=data[at];size,start=uleb(data,at+1);end=start+size;at=end
  if section!=0:continue
  name,p=string(data,start)
  if name!='name':continue
  while p<end:
   sub=data[p];size,q=uleb(data,p+1);p=q+size
   if sub!=1:continue
   count,q=uleb(data,q)
   for _ in range(count):
    index,q=uleb(data,q);name,q=string(data,q);result[index]=name
 return result
results=[]
for path in [base/'before.wasm',base/'after.wasm',base/'final-run/after.wasm']:
 data=path.read_bytes();mapping=names(data)
 dis=subprocess.check_output(['llvm-objdump','-d','--demangle',str(path)],text=True)
 fragment=re.search(r'^[0-9a-f]+ <<dubtracker_engine::song::Song>::decode>:(.*?)(?=^[0-9a-f]+ <)',dis,re.M|re.S).group(1)
 calls=[mapping.get(int(i),str(i)) for i in re.findall(r'\bcall\s+(\d+)',fragment)]
 r={'artifact':str(path),'sha256':hashlib.sha256(data).hexdigest(),'decoder_memcmp_calls':calls.count('memcmp'),'decoder_calls':calls}
 results.append(r);print(path.name,r['decoder_memcmp_calls'])
(base/'decoder-code-audit.json').write_text(json.dumps(results,indent=2)+'\n')
