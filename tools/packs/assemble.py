"""Write only referenced game data in immutable, SHA-256 named range packs."""
import hashlib, json, os, sys
from pathlib import Path
from encode import ROOT, CACHE, STEP, profiles, objects, read_index
os.chdir(ROOT)
destination=Path('work/oneclick/packs')
destination.mkdir(exist_ok=True,parents=True)
limit=384*1024**2
wanted=objects(profiles())
index=read_index()
missing=wanted.keys()-index.keys()
if missing:raise SystemExit(f'Run tools/packs/encode.py first. {len(missing)} uncached objects.')
source=Path('work/oneclick/shared11')
table=json.loads((source/'index.json').read_bytes())
packs=table['packs']
for h,n in packs:
    f=source/(h+'.llp')
    target=destination/f.name
    assert f.stat().st_size==n
    if not target.exists():os.link(f,target)
shared=table['shared']
assert shared.keys()<=wanted.keys()
locations={}
def flush():
    if not batch:return
    num=len(packs)
    filename=destination/('new-'+str(os.getpid())+'.tmp')
    digest=hashlib.sha256()
    n=0
    with filename.open('wb') as out:
        for key in batch:
            size,offset,blocks=index[key]
            if size!=wanted[key] or len(blocks)!=(size+STEP-1)//STEP:raise ValueError(key)
            locations[key]=[num,n,*blocks]
            pos=offset
            stop=offset+sum(blocks)
            while pos<stop:
                b=os.pread(cache,min(stop-pos,2**20),pos)
                if not b:raise IOError('Short packed read')
                out.write(b);digest.update(b);n+=len(b);pos+=len(b)
    sha=digest.hexdigest()
    filename.replace(destination/(sha+'.llp'))
    packs.append([sha,n])
    if len(packs)%10==0:print(len(packs),'packs',len(locations),'objects',flush=True)

cache=os.open(CACHE/'objects.pack',os.O_RDONLY)
batch=[]
total=0
# Stable ordering even when the compression cache was populated incrementally.
for key in objects(profiles(raw=True))|wanted:
    if key not in wanted or key in shared:continue
    length=sum(index[key][2])
    if total+length>limit:
        flush()
        batch=[];total=0
    batch.append(key)
    total+=length
flush()
os.close(cache)
assert (locations.keys()|shared.keys())==wanted.keys()
manifest={'schema':2,'shared':shared,'blockSize':STEP,'packs':packs,'locations':locations}
tmp=destination/'index.json.tmp'
tmp.write_text(json.dumps(manifest,separators=(',',':'))+'\n')
tmp.replace(destination/'index.json')
(destination/'full-index.json').write_bytes((destination/'index.json').read_bytes())
print('COMPLETE',len(packs),'packs',len(wanted),'objects',sum(wanted.values()),'raw bytes',sum(p[1] for p in packs),'packed bytes')
