"""Lossless block cache for the actual runtime files. Private build intermediate only."""
from pathlib import Path
import argparse, concurrent.futures, ctypes, hashlib, json, os, re, subprocess, threading, time
import zstandard as zstd

ROOT=Path(__file__).resolve().parents[2]
STEP=131072
CACHE=Path('work/oneclick/cache-v2')
PRIVATE=re.compile(r'(?i)(?:^|[\\/])(?:desktop (?:db|df)|finder\.dat|desktop\.ini|thumbs\.db|\.ds_store|file_id\.diz|mycode\.txt|ll7 original\.dat|(?:player\d+|issuelog)\.ini|[^\\/]*\.(?:gid|reg|lld|tmp|zip|rar|7z|lnk|iso|nrg|mdf))$')
def eligible(f):
    return not PRIVATE.search(f['path'])
def objects(profiles):
    items={}
    for p in profiles:
        for f in p['files']:
            if not eligible(f):continue
            key=f['sha256']
            if not re.fullmatch('[a-f0-9]{64}',key) or f['object']!=key[:2]+'/'+key:raise ValueError(key)
            if items.setdefault(key,f['size'])!=f['size']:raise RuntimeError('Conflicting sizes')
    return items
def profiles(raw=False):
    for k in range(541):
        repair=Path(f'work/oneclick/repairs/content/{k}.json')
        source=repair if not raw and repair.is_file() else Path(f'work/content/{k}.json')
        yield json.loads(source.read_bytes())
def read_index():
    idx=CACHE/'objects.jsonl'
    if not idx.exists():return {}
    result={}
    with idx.open() as stream:
        for line in stream:
            key,size,at,blocks=json.loads(line)
            if key in result:raise RuntimeError('duplicate index key '+key)
            result[key]=(size,at,blocks)
    return result
local=threading.local()
def encode(item):
    key,size=item
    source=store/key[:2]/key
    if not source.exists():source=Path('work/oneclick/repairs/objects')/key[:2]/key
    if source.stat().st_size!=size:raise ValueError(key)
    if not hasattr(local,'compress'):
        local.compress=zstd.ZstdCompressor(level=5,write_checksum=True)
        local.temp=ctypes.create_string_buffer(STEP)
        local.rice=ctypes.create_string_buffer(STEP)
        local.check=ctypes.create_string_buffer(STEP)
    sha=hashlib.sha256()
    buffers=[]
    with source.open('rb') as f:
        while part:=f.read(STEP):
            if not buffers:
                pcm=(part[:4]==b'RIFF' and part[8:16]==b'WAVEfmt ' and
                     part[20:24]==b'\1\0\1\0' and part[34:36]==b'\x10\0')
            sha.update(part)
            if pcm:
                predict(part,local.temp,len(part))
                predicted=memoryview(local.temp).cast('B')[:len(part)]
                frame=b'\x01'+local.compress.compress(predicted)
                n=rice_encode(part,len(part),local.rice,min(STEP,len(frame)))
                if n and n+1<len(frame):
                    if not rice_decode(local.rice,n,local.check,len(part)) or local.check[:len(part)]!=part:
                        raise ValueError('Lossless audio failed verification '+key)
                    frame=b'\x02'+local.rice[:n]
            else:
                frame=b'\x00'+local.compress.compress(part)
            buffers.append(frame)
    if sha.hexdigest()!=key:raise ValueError('digest '+key)
    return key,size,buffers

if __name__=='__main__':
    os.chdir(ROOT)
    ap=argparse.ArgumentParser()
    ap.add_argument('--raw',action='store_true')
    ap.add_argument('--jobs',type=int,default=10)
    args=ap.parse_args()
    store=Path(os.environ.get('LEARNING_LAND_OBJECTS','original-game-decompiled/inputs/objects'))
    CACHE.mkdir(exist_ok=True,parents=True)
    subprocess.run(['cc','-O3','-fPIC','-shared','-DRICE_ENCODER','-ffp-contract=off',
                    'tools/packs/pcm.c','tools/packs/rice.c','-o',str(CACHE/'pcm.so')],check=True)
    lib=ctypes.CDLL(str(CACHE/'pcm.so'))
    predict=lib.predict
    rice_encode, rice_decode = lib.rice_encode, lib.rice_decode
    for func in (rice_encode,rice_decode):
        func.argtypes=[ctypes.c_void_p,ctypes.c_size_t,ctypes.c_void_p,ctypes.c_size_t]
    rice_encode.restype=ctypes.c_size_t
    rice_decode.restype=ctypes.c_int
    predict.argtypes=[ctypes.c_char_p,ctypes.c_void_p,ctypes.c_size_t]
    predict.restype=None
    items=objects(profiles(args.raw))
    have=read_index()
    todo=[(k,v) for k,v in items.items() if k not in have]
    print('Zstd',zstd.ZSTD_VERSION,'objects',len(items),'bytes',sum(items.values()),'to encode',len(todo),flush=True)
    start=time.monotonic()
    with (CACHE/'objects.pack').open('ab') as out,(CACHE/'objects.jsonl').open('a') as log, concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        if have:
            size,at,blocks=next(reversed(have.values()))
            if out.tell()<at+sum(blocks):raise RuntimeError('cache truncated')
        completed=0
        count=0
        # Bound the amount of outstanding data, including large projectors.
        while count<len(todo):
            limit=0
            end=count
            while end<len(todo) and end-count<2048 and limit<192*1024**2:
                limit+=todo[end][1];end+=1
            rows=[]
            for key,size,buffers in pool.map(encode,todo[count:end]):
                rows.append([key,size,out.tell(),list(map(len,buffers))])
                out.writelines(buffers)
            out.flush()
            for row in rows:log.write(json.dumps(row,separators=(',',':'))+'\n')
            log.flush()
            completed+=limit;count=end
            if count==len(todo) or len(rows)<2 or count//10000!=(count-len(rows))//10000:
                print(count,'of',len(todo),completed,'read',out.tell(),'written',round(time.monotonic()-start,1),'s',flush=True)
