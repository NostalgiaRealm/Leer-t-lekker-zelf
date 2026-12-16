"""Find repeated resources within different issue files, including unaligned repeats.
Coalesce consecutive chunks into one independently readable frame only when they
always have the same neighbors. Store every resulting run once, at first use.
"""
import ctypes as c,hashlib,os,json,subprocess,re,sys
from array import array
from pathlib import Path
import zstandard
from encode import ROOT,STEP,profiles,eligible
os.chdir(ROOT)
bits=int(sys.argv[1]) if len(sys.argv)>1 else 11
assert 10<=bits<=15
dest=Path('work/oneclick/shared'+str(bits))
dest.mkdir(parents=True,exist_ok=True)
store=Path(os.environ.get('LEARNING_LAND_OBJECTS','original-game-decompiled/inputs/objects'))
subprocess.run(['cc','-O3','-fPIC','-shared','tools/packs/split.c','-o',str(dest/'split.so')],check=True)
split=c.CDLL(str(dest/'split.so')).split
split.argtypes=[c.c_char_p,c.c_size_t,c.c_uint,c.POINTER(c.c_uint32)]
split.restype=c.c_size_t
inputs={}
for p in profiles():
    # Repair maps can have a different order. Keep the original grouping stable.
    for item in sorted(p['files'],key=lambda f:f['path']):
        if eligible(item) and item['size']>=262144 and re.search(r'(?i)\.(?:exe|a[4-7][pel])$',item['path']):
            inputs[item['sha256']]=item['size']
def get(k):
    obj=store/k[:2]/k
    if not obj.exists():obj=Path('work/oneclick/repairs/objects')/k[:2]/k
    data=obj.read_bytes()
    if len(data)!=inputs[k] or hashlib.sha256(data).hexdigest()!=k:raise ValueError(k)
    return data
pieces={}
previous=array('i',[0])
following=array('i',[0])
lengths=array('I',[0])
files={}
total=0
for count,k in enumerate(inputs):
    data=get(k)
    ends=(c.c_uint32*((len(data)>>(bits-2))+1))()
    n=split(data,len(data),bits,ends)
    view=memoryview(data)
    last=at=0
    seq=files[k]=array('I')
    for j in range(n):
        pos=ends[j]
        sha=hashlib.sha256(view[at:pos]).digest()
        id=pieces.setdefault(sha,len(lengths))
        if id==len(lengths):
            previous.append(last)
            following.append(-1)
            lengths.append(pos-at)
        elif previous[id]!=last:previous[id]=0
        if last:following[last]=id if following[last] in (-1,id) else 0
        seq.append(id)
        at=pos
        last=id
    following[last]=0
    total+=n
    if count%100==0:print(count,'of',len(inputs),total,'chunks',sum(lengths),'unique bytes',flush=True)
del pieces
print('raw',sum(inputs.values()),'unique',sum(lengths),'total chunks',total,'unique chunks',len(lengths)-1,flush=True)
compress=zstandard.ZstdCompressor(level=7,write_checksum=True)
limit=384*1024**2
packs=[]
index={}
records={}
pos=0
def newpack():
    global stream,hash_,pos
    if pos:
        stream.close()
        name=hash_.hexdigest()
        Path(stream.name).replace(dest/(name+'.llp'))
        packs.append([name,pos])
        print(len(packs),'packs',len(records),'runs',flush=True)
    stream=(dest/'out.tmp').open('wb')
    hash_=hashlib.sha256()
    pos=0
newpack()
for k,seq in files.items():
    data=memoryview(get(k))
    at=j=0
    flat=index[k]=[]
    while j<len(seq):
        first=seq[j]
        size=lengths[first]
        j+=1
        while j<len(seq) and following[seq[j-1]]==seq[j] and previous[seq[j]]==seq[j-1] and size+lengths[seq[j]]<=STEP:
            size+=lengths[seq[j]]
            j+=1
        ref=records.get(first)
        if ref is None:
            payload=b'\0'+compress.compress(data[at:at+size])
            if pos+len(payload)>limit:newpack()
            ref=records[first]=(len(packs),pos,len(payload),size)
            stream.write(payload)
            hash_.update(payload)
            pos+=len(payload)
        assert ref[3]==size
        flat.extend(ref)
        at+=size
    assert at==len(data)
newpack()
stream.close()
Path(stream.name).unlink()
summary=dict(raw=sum(inputs.values()),unique=sum(lengths),runs=len(records),files=len(files),refs=sum(len(x)//4 for x in index.values()),packed=sum(n for _,n in packs))
print(summary)
path=dest/'index.tmp'
path.write_text(json.dumps(dict(summary=summary,shared=index,packs=packs),separators=(',',':'))+'\n')
path.replace(dest/'index.json')
