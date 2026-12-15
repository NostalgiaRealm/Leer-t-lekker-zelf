#!/usr/bin/env python3
"""Build a metadata-only per-release CD map from the verified collection index."""
from collections import Counter, defaultdict
from functools import lru_cache
import argparse
import gzip
import hashlib
import json
from pathlib import Path, PureWindowsPath
import re

ROOT = Path(__file__).resolve().parents[2]
ANALYSIS = ROOT/'original-game-decompiled'
OUT = ROOT/'work/content'
CODEPAGE = {'el':1253, 'pl':1250, 'ru':1251}
CHUNK_SIZE = 4 * 1024 * 1024
EN55_HELPERS = {'cover.u32','mfont.u32','a4vfw32.xmo','a5vfw32.xmo'}
INVENTORY_ONLY = {
    **dict.fromkeys([76,92], 'Required runtime and audio files are missing.'),
    **dict.fromkeys([96,104], 'Truncated disc. Startup failed.'),
    315:'The player is damaged.',
    **dict.fromkeys(range(472,483), 'This loose copy lacks required media or plug-ins.'),
}
PRIVATE = re.compile(r'(?i)(?:^|/)(?:mycode\.txt|desktop\.ini|thumbs\.db|\.ds_store|ll7 original\.dat|'
                     r'[^/]*\.(?:lld|tmp|zip|rar|7z|lnk)|(?:player\d+|issuelog)\.ini)$')


def load(path):
    if path.suffix=='.gz':
        with gzip.open(path) as f:
            return json.load(f)
    return json.loads(path.read_bytes())


def save(path, data):
    if not isinstance(data,str):
        data=json.dumps(data,ensure_ascii=False,separators=(',',':'))
    tmp=path.with_suffix(path.suffix+'.tmp')
    tmp.write_text(data+'\n',encoding='utf-8')
    tmp.replace(path)


def require(ok, *message):
    if not ok:
        raise ValueError(*message)


@lru_cache(maxsize=None)
def hash_blocks(digest, size):
    """Bind bounded WebCrypto reads to the verified digest of larger CD files."""
    whole=hashlib.sha256()
    hashes=[]
    with (ANALYSIS/'inputs/objects'/digest[:2]/digest).open('rb') as f:
        while chunk:=f.read(CHUNK_SIZE):
            whole.update(chunk)
            hashes.append(hashlib.sha256(chunk).hexdigest())
        require(f.tell()==size and whole.hexdigest()==digest,'large object drift',digest)
    return hashes


@lru_cache(maxsize=None)
def authored(digest):
    row=load(ANALYSIS/'issues/activities'/f'{digest}.json.gz')
    require(row['sha256']==digest,'activity mismatch')
    return dict(savePaths=list(row['save_paths']),
                activities=[dict(icon=b['icon'],title=b['title']) for b in row['branches']])


def summaries(releases,inventory,bindings):
    groups=defaultdict(list)
    result=[]
    for i,(r,item,b) in enumerate(zip(releases,inventory,bindings,strict=True)):
        require(i==r['index']==b['index'] and r['player_sha256']==item['player_sha256']==b['sha256'],
                'release mismatch',i)
        language=r['language']
        issue=r['issue']
        status=r['status']
        group=groups[language,issue]
        group.append(i)
        notes=[n.replace(' See dutch-damage.json.','') for n in item['notes']]
        if i==404:
            status='partial'
            notes.append('Four required runtime files are missing from the original issue 55 disc.')
        root=item['root']
        disc_match=re.fullmatch(r'Dutch compilation ([1-5])',item['release'])
        image=re.search(r'\.(iso|bin|nrg|mdf)\.files(/|$)',root,re.I)
        if disc_match or (image and image.group(2)=='/'):
            media='collection'
        else:
            media='disc' if image else 'folder'
        # Only the verified main player is selected, including discs with bad autorun entries.
        result.append(dict(id=i,language=language,region=item['region'],issue=issue,
                           title=r['title'],topic=r['topic'],status=status,preferred=False,
                           release=f"Edition {len(group)}",notes=notes,mediaType=media,
                           disc=int(disc_match[1]) if disc_match else None,
                           launchable=bool(r['player']) and i not in INVENTORY_ONLY,
                           codepage=CODEPAGE.get(language,1252),player_sha256=r['player_sha256'],
                           files=r['mapped_files'],bytes=item['bytes']))
    for (lang,issue),ids in groups.items():
        def rank(i):
            row=result[i]
            return (not row['launchable'],{'indexed':0,'review':1,'partial':2}[row['status']],
                    bool(bindings[i]['review']),-row['files'],i)
        if lang=='nl':
            chosen=351 if issue==39 else 482+issue
            require(chosen in ids and result[chosen]['status']=='indexed','Dutch default',issue)
        else:
            chosen=min(ids,key=rank)
        result[chosen]['preferred']=True
        for i in ids:
            if i in INVENTORY_ONLY:
                reason=INVENTORY_ONLY[i]
                if result[chosen]['launchable']:
                    result[i]['alternate']=chosen
                    reason+=' Use '+result[chosen]['release']+' for this issue.'
                else:
                    reason+=' No complete alternative is available.'
                result[i]['inventoryReason']=reason
                result[i]['notes'].append(reason)
    result[404]['requiresIssue']=56
    result[521]['alternate']=351
    result[521]['launchWarning']='Deze verzamel-dvd heeft beschadigd geluid. Kies de losse cd van deel 39.'
    require(len([1 for lang,n in groups if lang=='nl'])==58, 'Dutch issue count')
    return result


def build():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check-objects',action='store_true',help='check presence and length of all objects')
    args=parser.parse_args()
    OUT.mkdir(exist_ok=True,parents=True)
    releases=load(ANALYSIS/'inputs/releases.json')
    inventory=load(ROOT/'docs/edition-inventory.json')['issues']
    bindings=load(ANALYSIS/'issues/bindings.json.gz')
    rows=summaries(releases,inventory,bindings)
    paths=[[] for _ in rows]
    omitted=Counter()
    objects={}
    with gzip.open(ANALYSIS/'inputs/paths.jsonl.gz') as stream:
        for line in stream:
            path,digest,size,owners=json.loads(line)
            for i in owners:
                root=releases[i]['root']+'/'
                require(path.startswith(root),'path outside CD',i)
                name=path[len(root):]
                require(not re.search(r'[\\:*?"<>|\0]',name) and not {'','.','..'}.intersection(name.split('/')),
                        'invalid CD path',i,name)
                if PRIVATE.search(name):
                    omitted[i]+=1
                    continue
                require(objects.setdefault(digest,size)==size,'conflicting size')
                paths[i].append((name.replace('/','\\'),size,digest))
    for row,r,files,b in zip(rows,releases,paths,bindings,strict=True):
        i=row['id']
        require(len(files)+omitted[i]==r['mapped_files'],'file count',i)
        native=dict(b['native'])
        donor={}
        if i==404:
            require((r['language'],r['issue'],releases[405]['issue'])==('en',55,56),'helper editions changed')
            extra=[f for f in paths[405] if f[0].lower() in EN55_HELPERS]
            require({f[0].lower() for f in extra}==EN55_HELPERS,'missing issue 56 helpers')
            files=files+extra
            for name,size,digest in extra:
                native[name]=bindings[405]['native'][name]
                donor[name]=405
        casekeys=set()
        records=[]
        player='D:\\'+r['player'][len(r['root'])+1:].replace('/','\\')
        for name,size,digest in files:
            path='D:\\'+name
            require(path.upper() not in casekeys, 'conflicting paths',i,name)
            casekeys.add(path.upper())
            file=dict(path=path,size=size,sha256=digest,object=digest[:2]+'/'+digest)
            if name in donor:
                file['donor']=donor[name]
            if size>CHUNK_SIZE:
                file['blocks']=hash_blocks(digest,size)
            records.append(file)
        require(any(f['path']==player and f['sha256']==r['player_sha256'] for f in records),
                'no matching player',i)
        row.update(files=len(records),bytes=sum(f['size'] for f in records))
        # Include the complete original file set in save identity, even when two discs share a player.
        identity='-'.join((row['language'],str(row['issue']),r['mapped_set_sha256']))
        profile=dict(row,schema=1,files=records,blockSize=CHUNK_SIZE,
                     player=player,cwd=str(PureWindowsPath(player).parent),
                     saveKey=identity,nativeGroup=b['native_group'],native=native,
                     **authored(r['player_sha256']))
        save(OUT/f'{i}.json',profile)
    if args.check_objects:
        for digest,size in objects.items():
            obj=ANALYSIS/'inputs/objects'/digest[:2]/digest
            require(obj.stat().st_size==size,'object length mismatch',digest)
    save(OUT/'objects.txt','\n'.join(sorted(objects)))
    save(OUT/'catalog.json',dict(schema=1,releases=rows))
    print(len(rows),'releases,',sum(r['preferred'] for r in rows),'preferred,',
          len(objects),'objects,',sum(omitted.values()),'omitted entries')


if __name__=='__main__':
    build()
