"""Preserve private analysis inputs by SHA-256, with lossless logical path inventories."""
from catalog import *
import shutil,fcntl,errno
ROOT=INDEX.parent/'inputs'
OBJ=ROOT/'objects'
def copy(item):
    h,(src,n)=item
    p=Path(src);q=OBJ/h[:2]/h
    assert len(h)==64 and p.is_file() and not p.is_symlink() and p.stat().st_size==n
    q.parent.mkdir(exist_ok=True,parents=True)
    t=q.with_suffix('.copy')
    if not q.exists():
        with p.open('rb') as raw,t.open('wb') as out:
            try:fcntl.ioctl(out.fileno(),getattr(fcntl,'FICLONE',0x40049409),raw.fileno())
            except OSError as e:
                if e.errno not in (errno.ENOTTY,errno.EOPNOTSUPP,errno.EXDEV,errno.EINVAL):raise
                shutil.copyfileobj(raw,out,2**20)
    local=q if q.exists() else t
    assert local.stat().st_size==n and local.stat().st_nlink==1 and not local.is_symlink()
    with local.open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==h,(src,h)
    if local==t:
        t.chmod(0o444)
        t.replace(q)
    return n
def main():
    ROOT.mkdir(exist_ok=True,parents=True)
    refs=collections.OrderedDict();items={};variants=json.loads(Path('docs/edition-inventory.json').read_bytes())['issues']
    for path,h,n in files():
        assert refs.setdefault(path,(h,n))==(h,n)
        items.setdefault(h,(path,n))
    for f in Path('work/loose').rglob('*'):
        if not f.is_file():continue
        with f.open('rb') as handle:h=hashlib.file_digest(handle,'sha256').hexdigest()
        assert h in items and items[h][1]==f.stat().st_size
        refs[str(f)]=(h,items[h][1])
    roots=collections.defaultdict(list);index=[]
    for i,x in enumerate(variants):
        assert x['player'] in refs,x['player']
        root=x['root'];roots[root].append(i)
        entry={k:x.get(k) for k in ('language','issue','release','title','topic','status','root','launch','autorun','player','files','file_set_sha256')}
        entry.update(index=i,player_sha256=refs[x['player']][0])
        index.append(entry)
    grouped=collections.defaultdict(list)
    temp=ROOT/'paths.tmp'
    with temp.open('wb') as out,gzip.GzipFile(fileobj=out,filename='',mode='wb',mtime=0,compresslevel=5) as f:
        for path,(h,n) in sorted(refs.items()):
            prefix=path.rpartition('/')[0]
            while prefix and prefix not in roots:prefix=prefix.rpartition('/')[0]
            subset=roots.get(prefix,[])
            for i in subset:grouped[i].append(h)
            f.write((json.dumps([path,h,n,subset],ensure_ascii=True,separators=(',',':'))+'\n').encode())
    temp.replace(ROOT/'paths.jsonl.gz')
    differences=[]
    for r in index:
        members=grouped[r['index']]
        sig=hashbytes('\n'.join(sorted(members)).encode())
        r.update(mapped_files=len(members),mapped_set_sha256=sig)
        if len(members)!=r['files'] or r['file_set_sha256'] and sig!=r['file_set_sha256']:differences.append(r['index'])
    save(ROOT/'releases.json',index)
    print('Release mapping discrepancies',len(differences),differences[:30],flush=True)
    total=0
    with cf.ThreadPoolExecutor(5) as pool:
        for i,n in enumerate(pool.map(copy,items.items()),1):
            total+=n
            if i%10000==0:print(i,total,flush=True)
    summary=dict(paths=len(refs),objects=len(items),unique_bytes=total,logical_bytes=sum(n for h,n in refs.values()),releases=len(index),unmatched_sets=differences,verified='SHA-256 and length of each stored object')
    print(summary,flush=True);save(ROOT/'verification.json',summary)
if __name__=='__main__':main()
