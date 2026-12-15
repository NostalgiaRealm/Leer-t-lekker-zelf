"""Recheck source paths and compare recovered icon/script ranges with the original indexed bytes."""
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from struct import iter_unpack, unpack_from
import argparse
import gzip
import json
from containers import ROOT, OUT, sha, save, require, manifest
from media import load, decode_record
from project import fields


def check(t):
    raw,records,q=load(t)
    digest=t['sha256']
    scopes=Counter()
    for source in t['sources']:
        if source is not t['sources'][0]:
            require(sha((ROOT/source['path']).read_bytes())==digest,'alias SHA-256',source['path'])
        scopes['paths']+=1
    require(len(records)==t['header']['count'],'directory cardinality',digest)
    require(q['sha256']==digest,'project identity',digest)
    media=json.loads(gzip.open(OUT/'media'/f'{digest}.json.gz').read())
    require(media['sha256']==digest,'media identity',digest)
    pages={}
    for rid,row in records.items():
        if row[-1] is None:
            scopes['reported_record_errors']+=1
            continue
        if row[1] in (36,37):
            pages[rid]=decode_record(raw,row)
        if row[1]==52:
            require(str(rid) in media['pictures'],'missing picture',digest,rid)
        scopes['records']+=1
    used=set()
    for icon in q['icons']:
        n,k,parent,nxt,child,title,alias,head,attr,ho,po,size,props,link,rid,nav,*extra=icon
        hr,pr,ar,br=q['pages'][n//256]
        header=bytes.fromhex(head)
        require(pages[hr][ho:ho+len(header)]==header,'header',digest,n)
        require(unpack_from('<3H',header,4)==(parent,nxt,child),'edges',digest,n)
        require(header[3]>>4==k,'type',digest,n)
        if pr not in pages:
            require(not props and not size,'missing body',digest,n)
            continue
        raw_body=pages[pr][po:po+size]
        for (tag,off,chunk),(tag2,off2,length,value) in zip(fields(raw_body),props,strict=True):
            require((tag,off,len(chunk))==(tag2,off2,length),'property',digest,n,tag)
            if 1000<=tag<3000:
                e=q['expressions'][value]
                used.add(value)
                require(e['code']==chunk.hex(),'code',digest,n,tag)
                total,pc,end=unpack_from('<3H',chunk)
                require(e['pc']==pc*4 and e['end']==(end or total),'pc',digest,n,tag)
                require(chunk[e['end']-4:e['end']]==bytes(4),'end',digest,n,tag)
                scopes['script_bytes']+=length
                scopes['script_fields']+=1
                scopes['instructions']+=(e['end']-e['pc'])//4
                if end:
                    require('tokens' in e,'editable tokens',digest,n,tag)
            elif tag==35:
                owner,mode,refs=value
                require(unpack_from('<HH',chunk,4)==(owner,mode),'owner',digest,n)
                require([j for j, in iter_unpack('<I',chunk[8:])]==refs,'media links',digest,n)
        scopes['property_fields']+=len(props)
        scopes['icons_with_property_page']+=1
    require(len(used)==len(q['expressions']),'unreferenced expressions',digest)
    scopes['unique_expressions']=len(used)
    scopes['icons']=len(q['icons'])
    scopes['carriers']=1
    return dict(scopes)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs',type=int,default=5)
    args=parser.parse_args()
    files=json.loads((OUT/'containers.json').read_text())
    require({t['sha256']:t['sources'] for t in files}==manifest(),'manifest drift')
    carriers=[t for t in files if 'header' in t]
    total=Counter()
    with ProcessPoolExecutor(args.jobs) as pool:
        for i,result in enumerate(pool.map(check,carriers),1):
            total.update(result)
            if i%100==0:
                print(i,'/',len(carriers),flush=True)
    stats=json.loads((OUT/'stats.json').read_text())
    for checked,reported in [('script_fields','expressions'),('unique_expressions','unique_expressions'),
                             ('instructions','instructions'),('icons','icon_slots')]:
        require(total[checked]==stats['counts'][reported],'count drift',checked)
    require(total['records']+total['reported_record_errors']==sum(t['header']['count'] for t in carriers),
            'record count')
    save(OUT/'verification.json',total)
    print(total)


if __name__=='__main__':
    main()

