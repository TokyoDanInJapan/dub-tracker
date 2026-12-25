"""Record function indices/body sizes for wasm compilation trace attribution."""
from pathlib import Path
import hashlib,json,os

def uleb(data,p):
    value=shift=0
    while True:
        b=data[p];p+=1;value|=(b&127)<<shift
        if b<128:return value,p
        shift+=7

def string(data,p):
    n,p=uleb(data,p);return data[p:p+n].decode(),p+n

def audit(path):
    data=path.read_bytes();p=8;names={};sizes={}
    while p<len(data):
        section=data[p];size,q=uleb(data,p+1);end=q+size;p=end
        if section==10:
            count,q=uleb(data,q)
            for i in range(count):
                n,q=uleb(data,q);sizes[i]=n;q+=n
        if section!=0:continue
        name,q=string(data,q)
        if name!='name':continue
        while q<end:
            subsection=data[q];n,start=uleb(data,q+1);q=start+n
            if subsection!=1:continue
            count,start=uleb(data,start)
            for _ in range(count):
                index,start=uleb(data,start);name,start=string(data,start);names[index]=name
    return {'path':str(path),'sha256':hashlib.sha256(data).hexdigest(),'functions':[
        {'index':i,'name':name,'bytes':sizes[i]} for i,name in names.items()
        if any(term in name for term in ['set_live','Song6decode','sample_lanes','Residuals3add'])]}
base=Path(os.environ['TMPDIR'])/'m16/round3'
results=[audit(base/'round2-production.wasm'),audit(base/'final/production.wasm')]
(base/'final/wasm-code-audit.json').write_text(json.dumps(results,indent=2)+'\n')
for r in results:
 print(r['path'])
 for f in r['functions']:print(f)
