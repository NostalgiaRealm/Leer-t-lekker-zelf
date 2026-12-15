"""Plan range reads from measured cold boots. Offsets in boot.json.gz name
original 128 KiB blocks, independent of file layout, compression and platform."""
from pathlib import Path
import json,gzip,statistics,sys
def spans(k,j,count):
    if k in shared:
        at=0
        row=shared[k]
        for i in range(0,len(row),4):
            pack,pos,n,size=row[i:i+4]
            if at>=(j+count)*131072:break
            at+=size
            if at>j*131072:yield pack,pos,n
    else:
        slot,pos,*lengths=locations[k]
        yield slot,pos+sum(lengths[:j]),sum(lengths[j:j+count])
def plan(rows):
    live={}
    for ms,k,j,count in rows:
        for slot,at,n in spans(k,j,count):
            live.setdefault((slot,at,n),ms)
    ranges=[]
    for (slot,at,n),ms in sorted(live.items()):
        if ranges:
            p,a,b,t=ranges[-1]
            if slot==p and a+b>=at and at+n-a<=1048576 and (t<=500)==(ms<=500):
                ranges[-1]=[p,a,max(b,at+n-a),min(ms,t)]
                continue
        ranges.append([slot,at,n,ms])
    now=[];later=[]
    left=1536*1024;budget=5*1024**2
    for p,a,n,t in sorted(ranges,key=lambda r:r[3]):
        item=[packs[p][0],a,n]
        if n>1048576:continue
        if t<=500 and n<=left:
            now.append(item);left-=n
        elif n<=budget:
            later.append(item);budget-=n
    return now,later
directory=Path('work/oneclick')
table=json.loads((directory/'packs/index.json').read_bytes())
shared=table.get('shared',{})
packs=table['packs']
locations=table['locations']
if '--trial' in sys.argv:
    extra=json.loads((directory/'shared11/index.json').read_bytes())
    for k,row in extra['shared'].items():
        for i in range(0,len(row),4):row[i]+=len(packs)
        shared[k]=row
    packs+=extra['packs']
trace=json.loads(gzip.decompress(Path(__file__).with_name('boot.json.gz').read_bytes()))
plans=[plan(trace[str(id)]) for id in range(541)]
for num,name in enumerate(('startup','ahead')):
    all={id:plan[num] for id,plan in enumerate(plans)}
    if '--trial' not in sys.argv:(directory/(name+'.json')).write_text(json.dumps(all,separators=(',',':'))+'\n')
    print(name,'median, max requests',statistics.median(map(len,all.values())),max(map(len,all.values())),'median bytes',statistics.median(sum(r[2] for r in hot) for hot in all.values()),'Dutch 1',len(all[483]),sum(r[2] for r in all[483]))
