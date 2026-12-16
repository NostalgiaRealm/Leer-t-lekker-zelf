"""Pack programs contiguously for HTTP range reads. The browser and desktop use
identical code and decoded files. Only the storage layout and read plan differ."""
import hashlib,os,json
from pathlib import Path
from encode import ROOT,CACHE,read_index
os.chdir(ROOT)
folder=Path('work/oneclick')
src=folder/'packs'
dest=folder/'web-packs'
dest.mkdir(exist_ok=True)
original=json.loads((src/'full-index.json').read_bytes())
# A resumable encoder cache may include obsolete or raw CD objects.
# Require every entry from this build and check the direct block sizes.
cache=read_index()
required=original['locations'].keys() | original['shared'].keys()
index={key:cache[key] for key in required}
for key,row in original['locations'].items():
    assert cache[key][2]==row[2:], 'Cache blocks changed: '+key
packs=[]
locations=original['locations']
remap={}
for row in locations.values():
    slot=row[0]
    if slot not in remap:
        remap[slot]=len(packs)
        h,n=original['packs'][slot]
        packs.append([h,n])
        name=h+'.llp'
        if not (dest/name).exists():os.link(src/name,dest/name)
    row[0]=remap[slot]
print('Reused',len(packs),'data packs',flush=True)
cap=384*1024**2
with (CACHE/'objects.pack').open('rb') as input:
    out=None
    def flush():
        if out is None:return
        out.close()
        key=digest.hexdigest()
        Path(out.name).replace(dest/(key+'.llp'))
        packs.append([key,pos])
        if len(packs)%10==0:print(len(packs),'packs',flush=True)
    for k in original['shared']:
        raw,at,blocks=index[k]
        amount=sum(blocks)
        assert raw==sum(original['shared'][k][3::4])
        if out is None or pos+amount>cap:
            flush()
            out=(dest/'out.tmp').open('wb')
            pos=0
            digest=hashlib.sha256()
        locations[k]=[len(packs),pos,*blocks]
        input.seek(at)
        while amount:
            b=input.read(min(amount,2**20))
            if not b:raise EOFError(k)
            out.write(b);pos+=len(b);amount-=len(b)
            digest.update(b)
    flush()
assert set(locations)==set(index)
assert sum(n for _,n in packs)==sum(sum(r[2]) for r in index.values())
data=dict(schema=2,blockSize=original['blockSize'],locations=locations,packs=packs)
tmp=dest/'index.tmp'
tmp.write_text(json.dumps(data,separators=(',',':'))+'\n')
tmp.replace(dest/'index.json')
print('Ready',len(packs),'packs',len(locations),'objects',sum(n for _,n in packs),'bytes')
