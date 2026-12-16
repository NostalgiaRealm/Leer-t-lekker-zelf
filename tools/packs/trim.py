"""Supplement encode.eligible and the equivalent stage filter. Pure filename predicates."""
import re
RELEASE_EXTRAS = re.compile(
    r'(?i)^(?:[A-Z]:[\\/])?GFX[\\/]|'
    r'(?:^|[\\/])[^\\/]+\.(?:zip|rar|7z|iso|nrg|mdf)\.files(?:[\\/]|$)|'
    r'\.(?:a[4-7]p|ai|eps|psd|fla|sea|doc|docx|rtf|pk|sfk|scc)$'
)


def extra(path):
    return bool(RELEASE_EXTRAS.search(path))

# Keep the raw build cache and original checks separate. Repack only affected
# volumes and retain a frame shared by an excluded and a shipped object.
from pathlib import Path
import hashlib,os,json,sys
from encode import ROOT,profiles,objects,eligible
def shipped():
    for p in profiles():
        p['files']=[f for f in p['files'] if not extra(f['path'])]
        yield p
def run(web):
    os.chdir(ROOT)
    folder=Path('work/oneclick')/('web-packs' if web else 'packs')
    table=json.loads((folder/'index.json').read_bytes())
    all_files=list(shipped())
    needed=objects(all_files)
    del all_files
    locations=table['locations']
    shared=table.get('shared',{})
    original=set(locations)|set(shared)
    assert needed.keys()<=original
    assert len(needed)==218523, len(needed)
    for k in original-needed.keys():
        locations.pop(k,None)
        shared.pop(k,None)
    jobs=[{} for _ in table['packs']]
    for k,row in locations.items():
        slot,pos,*lengths=row
        n=sum(lengths)
        jobs[slot].setdefault((pos,n),[]).append((row,1))
    for k,row in shared.items():
        for i in range(0,len(row),4):
            slot,pos,n,size=row[i:i+4]
            jobs[slot].setdefault((pos,n),[]).append((row,i+1))
    removed=changed=0
    for i,spans in enumerate(jobs):
        h,n=table['packs'][i]
        kept=sum(k[1] for k in spans)
        assert 0<kept<=n
        if kept==n:continue
        pos=0
        digest=hashlib.sha256()
        temp=folder/'trim.tmp'
        with (folder/(h+'.llp')).open('rb') as src,temp.open('wb') as out:
            last=0
            for (at,length),users in sorted(spans.items()):
                assert at>=last
                if at!=last:src.seek(at)
                last=at+length
                for a,j in users:a[j]=pos
                while length:
                    b=src.read(min(length,2**20))
                    if not b:raise EOFError(h)
                    digest.update(b);out.write(b)
                    pos+=len(b);length-=len(b)
        assert pos==kept
        name=digest.hexdigest()
        temp.replace(folder/(name+'.llp'))
        table['packs'][i]=[name,kept]
        removed+=n-kept
        changed+=1
    temp=folder/'index.tmp'
    temp.write_text(json.dumps(table,separators=(',',':'))+'\n')
    temp.replace(folder/'index.json')
    print(folder,len(needed),'objects',sum(needed.values()),'unique bytes',len(shared),'shared objects',len(table['packs']),'packs',sum(n for _,n in table['packs']),'bytes',changed,'repacked',removed,'bytes excluded',flush=True)
if __name__=='__main__':run('--web' in sys.argv)
