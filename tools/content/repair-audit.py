#!/usr/bin/env python3
"""Check all runtime bindings and the provenance of the collection repair set."""
import argparse
from collections import Counter
import gzip
import json
import re
import sys
from repair import load, save, OUT, ROOT, require, EXCEPTIONS, COMPILED, PRINT, CONTENT, profile, damaged_hashes


def voice_sites(p, files):
    """Match the two early English program versions to numeric VoiceOver cues."""
    with gzip.open(ROOT/'original-game-decompiled/issues/activities'/(p['player_sha256']+'.json.gz')) as f:
        activities = json.load(f)
    names = []
    for group in [activities['other'], *activities['branches']]:
        starts = {num:k.split('\\')[-1].upper()
                  for k,nums in group['audio'].items() if k.endswith('_') for num in nums}
        for num,title,_ in group['voices']:
            if not re.fullmatch(r'\d{4}[a-zA-Z]?',title):
                continue  # Ignore script/action names also classified as voice sites.
            start = max((i for i in starts if i<=num), default=min(starts))
            key = 'D:\\AUDIO\\'+starts[start]+title.upper()+'.WAV'
            require(key in files, 'Missing numbered voice site',p['id'],num,key)
            names.append(key)
    return dict(sites=len(names),names=len(set(names)))


def check_changes(i, row, p, files):
    original = profile(i)
    for k in ('id','title','issue','language','saveKey','region'):
        require(p[k]==original[k],'Original identity changed',i,k)
    before = {f['path'].upper():f['sha256'] for f in original['files']}
    changes = load(OUT/'provenance'/f'{i}.json')
    require(before.keys()<=files.keys(),'Lost paths',i)
    require(set(changes)=={k for k,v in files.items() if v!=before.get(k)},'Unrecorded changes',i)
    require(row['added']==len(files.keys()-before.keys()) and row['replaced']==len(changes)-row['added'],
            'Wrong change counts',i)
    require(row['status']==p['status'] and row['note'] in p['notes'],'Note drift',i)
    donors = {v['id'] for v in changes.values()}
    donor_files = {j:{f['path']:f['sha256'] for f in profile(j)['files']} for j in donors}
    for path,v in changes.items():
        require(before.get(path)==v.get('replaces') and files[path]==v['sha256']
                and donor_files[v['id']][v['path']]==v['sha256'], 'Donor mismatch',i,path)
    languages = {profile(j)['language'] for j in donors} - {p['language']}
    require(languages==set(row['mixed']), 'Language disclosure',i)


def check_relink(i,m):
    """Independent invocation of the ordinary linker with only supplied modules."""
    sys.path.insert(0,str(ROOT/'tools/recomp'))
    from link import bind
    modules = m['modules']
    local = {x['image']:load(COMPILED/'images'/x['image']/'game.meta.json') for x in modules}
    # Existing records contain complete overlay descriptors. Recreate table bases,
    # dependency links and thunks from their per-image compiler output.
    stripped = [{k:v for k,v in mod.items() if k not in ('links','dependencies','tableBase','tableCount')}
                for mod in modules]
    rel = dict(player=stripped[0],dlls={x['path']:x for x in stripped[1:]},id=i)
    rebuilt = bind(COMPILED,load(COMPILED/'plan.json'),rel,local,{x['sha256']:{} for x in modules})
    rebuilt['auxiliary'] = load(COMPILED/str(i)/'game.meta.json')['auxiliary']
    require(m==rebuilt,'Printing adapter differs from native linker',i)


def packed_objects():
    sys.path.insert(0,str(ROOT/'tools/packs'))
    from encode import objects, profiles
    from trim import shipped
    used = objects(shipped())
    index = load(OUT.parent/'packs/index.json')
    direct, shared = index['locations'].keys(), index.get('shared',{}).keys()
    require(not direct & shared,'Object appears twice in pack index')
    packed = direct | shared
    require(used.keys()==packed,'Pack mismatch',len(used.keys()-packed),len(packed-used.keys()))
    return len(packed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--packs',action='store_true',help='Also require exact equality to the assembled pack index')
    parser.add_argument('--relink',action='store_true',help='Recheck the extra print DLLs using the native compiler')
    args = parser.parse_args()
    repairs = {int(i):v for i,v in load(OUT/'repairs.json').items()}
    require(EXCEPTIONS <= repairs.keys(), 'Missing startup repair')
    damaged = damaged_hashes()
    with gzip.open(ROOT/'original-game-decompiled/issues/bindings.json.gz') as stream:
        original = json.load(stream)
    counts, issues, voices, exceptions = Counter(), set(), {}, []
    require(len(original)==541,'Release count')
    for i,source in enumerate(original):
        require(source['index']==i, 'Missing inventory index',i)
        path = (OUT/'content' if i in repairs else CONTENT)/f'{i}.json'
        p = load(path)
        files = {f['path'].upper():f['sha256'] for f in p['files']}
        require(p['launchable'] and not damaged.intersection(files.values()), 'Damaged or blocked',i)
        m = load((OUT/'recomp' if i in repairs else COMPILED)/str(i)/'game.meta.json')
        require(m['release']==p['id']==i and not m.get('unresolvedImports'), 'Bindings',i)
        require(p['player_sha256']==m['modules'][0]['sha256']==files[p['player'].upper()],'Player',i)
        if i in repairs:
            check_changes(i,repairs[i],p,files)
            counts['repaired']+=1
        if i in PRINT and args.relink:
            check_relink(i,m)
            counts['relinked']+=1
        if i in {475,476}:
            voices[i] = voice_sites(p,files)
        for mod in m['modules']:
            key = 'D:\\'+mod['path'].replace('/','\\').upper()
            require(files[key]==mod['sha256'] and not mod.get('repair'), 'Unrepaired PE',i,key)
            counts['modules']+=1
        names = {x['file'].upper() for x in m['modules']}
        # Only the damaged English #3 actually changes player. Match against the
        # retained player's authored bindings, preserving the original index too.
        if source['sha256']!=p['player_sha256']:
            require(i==315 and p['player_sha256']==original[253]['sha256'],'Changed player',i)
            source = original[253]
        for group in source['modules']:
            requested = {n.upper() for n in group['filenames']}
            if not requested:
                requested.add({'XtMsMPrint':'TMSMP.X32','XXCursor':'XCURSOR.X32'}[group['plugin']])
            require(names & requested,'Missing authored module',i,requested)
            counts['authoredGroups']+=1
        for library in source['libraries']:
            for entry in library['exceptions']:
                exceptions.append([i,library['slot'],*entry])
        counts['releases']+=1
        issues.add((p['language'],p['issue']))
    require(exceptions==[[146,1,258,0,8,0,6],[193,3,372,0,10,1,1]],'Library exceptions',exceptions)
    counts['keys']=len(issues)
    if args.packs:
        counts['packedObjects'] = packed_objects()
    result = dict(counts=counts,voices=voices,libraryExceptions=exceptions)
    save(OUT/'validation/audit.json',result)
    print(json.dumps(result))


if __name__ == '__main__':
    main()
