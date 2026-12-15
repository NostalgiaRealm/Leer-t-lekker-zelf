#!/usr/bin/env python3
"""Bind verified existing objects into separate repaired runtime profiles.

Run in the collection workspace. This writes only under work/oneclick/repairs.
The original frozen research, profiles, translated code and all inputs stay unchanged.
"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
CONTENT = ROOT / 'work/content'
COMPILED = ROOT / 'work/recomp/all'
OBJECTS = Path(os.environ.get('LEARNING_LAND_OBJECTS',ROOT/'original-game-decompiled/inputs/objects')).resolve()
OUT = ROOT / 'work/oneclick/repairs'

# Same-language, same-issue pairs. All retained main players match by SHA-256,
# except the damaged English #3, which needs the undamaged corresponding player.
COMPLETE = {44:422, 76:61, 79:423, 80:424, 86:426, 92:61, 96:433, 104:440,
            111:410, 112:413, 315:253, 401:300, 472:254, 473:246, 474:259,
            477:248, 478:249, 479:314, 480:253, 481:316, 482:11, 521:351}
AUDIO = {0, 204, 276, 409, 416}
PRINT = {34:65, 122:65, 391:65, 392:65, 262:266, 263:266, 264:266, 381:266}
ISSUES = sorted(set(COMPLETE) | set(PRINT) | AUDIO | {395, 475, 476})
EXCEPTIONS = {76,92,96,104,315,521,*range(472,483)}


def require(ok, *msg):
    if not ok:
        raise ValueError(*msg)


def load(path):
    return json.loads(path.read_bytes())


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(',',':')) + '\n', encoding='utf-8')
    tmp.replace(path)


@lru_cache(maxsize=None)
def profile(i):
    p = load(CONTENT / f'{i}.json')
    require(p['id'] == i, i)
    return p


def meta(i):
    return load(COMPILED / str(i) / 'game.meta.json')


@lru_cache(maxsize=None)
def files(i):
    return {f['path'].upper():f for f in profile(i)['files']}


def fields(i):
    return {k: profile(i)[k] for k in ('language', 'issue')}


def provenance(i, f):
    return dict(id=i, path=f['path'], sha256=f['sha256'])


def media(p):
    return p['path'].upper().startswith('D:\\AUDIO\\') and p['path'].upper().endswith('.WAV')


def damaged_hashes():
    from repair_hashes import DUTCH, REGIONAL
    reg = ROOT/'docs/regional-damage.json'
    nl = ROOT/'docs/dutch-damage.json'
    if reg.is_file():
        require(set(load(reg)['confirmed_by_sha256'])==REGIONAL,'Changed regional damage list')
    if nl.is_file():
        require({v['sha256'] for v in load(nl)['hits']}==DUTCH,'Changed Dutch damage list')
    return DUTCH | REGIONAL


def check_file(f):
    # The public importer deliberately leaves out uploader markers and Finder
    # metadata. Neither can enter a pack, and neither is needed by these games.
    if f['path'].split(chr(92))[-1].upper() in {'FILE_ID.DIZ','FINDER.DAT'} and not (OBJECTS/f['object']).exists():
        return False
    h = f['sha256']
    require(re.fullmatch('[a-f0-9]{64}',h) and f['object']==h[:2]+'/'+h, 'Bad object address')
    path = OBJECTS / f['object']
    require(path.is_file() and not path.is_symlink() and path.stat().st_size==f['size'], 'Wrong size',h)
    with path.open('rb') as stream:
        require(hashlib.file_digest(stream,'sha256').hexdigest()==h, 'Changed input',h)
    return True


def attach_printing(i, m, additions):
    # Reuse the donor DLL pair and its checked direct links. Regenerate table
    # positions and guard indices in the same address order as recomp/link.py.
    ordered = sorted(m['modules'] + additions, key=lambda x:x['base'])
    require(ordered[0] == m['modules'][0], 'Primary moved',i)
    end = offset = 0
    guards = {}
    bases = {x['base'] for x in additions}
    for x in ordered:
        part = load(COMPILED/'images'/x['image']/'game.meta.json')
        require(x['base'] >= end and part['tableCount']==x['tableCount'],'Overlapping image',i)
        if x in additions:
            require(set(x.get('dependencies',[])) <= bases, 'Extra dependencies',i)
            require(not part['hooks'] and not any(part['eh'].values()), 'Unexpected print hooks',i)
            for k,v in part['thunks'].items():
                require(m['thunks'].setdefault(k,v)==v,'Import thunk conflict',i,k)
        guards.update({k:v+offset for k,v in part['eh']['guardBodies'].items()})
        x['tableBase'] = offset
        offset += x['tableCount']
        end = x['base'] + x['size']
    require(offset <= 65536 and end <= m['layout']['CODE_MAP'], 'Address space exhausted',i)
    m['eh']['guardBodies'] = guards
    m['layout']['IMAGE_END'] = end
    m.update(modules=ordered,tableCount=offset)


def compose(i, damaged):
    src = profile(i)
    p = deepcopy(src)
    m = meta(i)
    target = files(i).copy()
    added, changed = {}, {}
    mixed = set()
    shape = i

    def put(j, f, path=None):
        key = (path or f['path']).upper()
        old = target.get(key)
        if old is not None and old['sha256'] == f['sha256']:
            return
        dest = path or (old or f)['path']
        entry = dict(f, path=dest, donor=j)
        require(f['sha256'] not in damaged, 'Unsafe donor', j, dest)
        target[key] = entry
        record = provenance(j, f)
        if old is not None:
            record['replaces'] = old['sha256']
        (added if old is None else changed)[key] = record
        if profile(j)['language'] != src['language']:
            mixed.add(profile(j)['language'])

    if i in COMPLETE:
        j = COMPLETE[i]
        other = profile(j)
        require(fields(i)==fields(j) and other['launchable'], i, j)
        require(src['player_sha256']==other['player_sha256'] or i == 315, 'Player mismatch',i)
        for f in other['files']:
            put(j,f)
        # Match the verified paths and exact module ABI of the complete set.
        for key in ('native','nativeGroup','player_sha256','savePaths','activities'):
            p[key] = deepcopy(other[key])
        p['player'] = target[other['player'].upper()]['path']
        m = meta(j)
        shape = j
        if i == 315:
            note = 'Corrupt player, plug-ins and audio restored from English issue 3, edition 1.'
        elif i == 521:
            note = 'Restored 95 damaged recordings and one missing module from the Dutch issue 39 jewel case.'
        elif i == 401:
            note = 'One damaged recording restored from another copy of Russian issue 40.'
        elif i in (76,92) or i in range(472,483):
            note = f'Original player completed with the matching {other["release"].lower()} disc files in the same language.'
        else:
            note = f'Truncated files restored from the complete Portuguese issue {src["issue"]}.'
    elif i in PRINT:
        j = PRINT[i]
        donor = profile(j)
        require(donor['language']==src['language'] and donor['nativeGroup']==src['nativeGroup'],
                'Printing ABI mismatch',i)
        names = {'TMS_MP.DLL', 'TMSMP.X32'}
        if j==65:
            require(src['player_sha256']==donor['player_sha256'], 'Spanish variant changed',i)
            names.add('MPRINT.X32')
        additions = [x for x in meta(j)['modules'] if x['file'].upper() in names]
        require(len(additions)==len(names), 'Printing modules missing',i)
        for x in additions:
            path = x['path']
            key = 'D:\\' + path.replace('/',chr(92)).upper()
            require(key not in target, 'Unexpected existing module',i,key)
            put(j,files(j)[key])
            p['native'][path] = donor['native'][path]
        attach_printing(i,m,additions)
        note = ('Missing print plug-ins restored from another Spanish issue 21 disc.' if j==65
                else 'Missing print plug-ins restored from the compatible Russian issue 6 disc.')
    elif i in (475,476):
        # The 4.x English programs keep their own overlays and their corresponding
        # whole-file digests. Both share the exact linked core DLLs with issue 11.
        shape = 259
        base = profile(shape)
        template = meta(shape)
        main = m['modules'][0]
        allowed = {'file','name','overlaySha256','overlaySize','patches','path','sha256'}
        require({k:v for k,v in main.items() if k not in allowed} ==
                {k:v for k,v in template['modules'][0].items() if k not in allowed}, 'ABI drift',i)
        require(all(any(z['sha256']==y['sha256'] for z in template['modules'][1:])
                    for y in m['modules'][1:]), 'Core DLL changed',i)
        for name, value in base['native'].items():
            if name.upper().startswith('XTRAS/'):
                p['native'][name] = value
        for f in base['files']:
            if f['path'].upper().startswith('D:\\XTRAS\\'):
                put(shape,f)
        template['modules'][0] = main
        m = template
        if i==476:
            for f in profile(247)['files']:
                if media(f):
                    put(247,f)
            note = 'Retains this English issue 13 player and restores its audio and compatible English plug-ins.'
        else:
            # English issue 12 has no Audio directory. Preserve its own script,
            # illustrations, fonts, video, printing files and every interactive choice.
            # The Funstation prefix changed from F11 to F12 in the Dutch release.
            stem = 'D:\\AUDIO\\'
            for key, f in files(494).items():
                if not media(f):
                    continue
                name = key[len(stem):]
                if name.startswith('F12_'):
                    name = 'F11_' + name[4:]
                put(494,f,stem+name)
            for j in (246,259,247):
                for key,f in files(j).items():
                    if not media(f):
                        continue
                    name = key[len(stem):]
                    if name.startswith(('H01_', 'YCD_', 'J09_', 'JO2_')) or '_' not in name:
                        if key in target or name.startswith(('H01_','YCD_','J09_','JO2_','PG')):
                            put(j,f)
            # Issue 13 also uses Sue's name-tag tutorial. Use its generic prompts
            # only. The introduction about the garage is specific to issue 12.
            login = {10,11,13,14,15,20,22,25,30,40,45,46,47,48,50,55,60,70,80,82,84,90,
                     100,110,130,140,141,154,170,180,190,200,210,220,230,240}
            for key,f in files(247).items():
                if key.startswith(stem+'L13_') and key.endswith('.WAV') and int(key[-8:-4]) in login:
                    put(247,f,key.replace('L13_', 'L12_'))
            # Match surviving cue names absent in the Dutch tree to an original
            # edition with the same branch and prefix as the English program.
            for name in ('H12_0015', 'F11_0040', 'F11_0230', 'F11_0550', 'F11_0590',
                         'M12_0435', 'S12_0420A'):
                key = stem + name + '.WAV'
                if key not in target and key in files(209):
                    put(209,files(209)[key])
            note = ('Original English issue 12 player, graphics and print activities. The disc audio is missing. '
                    'Shared English prompts are restored. Issue-specific speech uses Dutch and some Greek recordings.')
    elif i == 395:
        key = 'D:\\XTRAS\\WMFVIEW.X32'
        f = files(68)[key]
        mod = next(z for z in m['modules'] if z['file'].upper()=='WMFVIEW.X32')
        require(mod['repair']['sha256']==f['sha256'] and mod['image']==f['sha256'][:16], 'WMF donor changed')
        mod['sha256']=f['sha256']
        mod['group']=mod['image']
        del mod['repair']
        original = next(name for name in p['native'] if name.upper().endswith('WMFVIEW.X32'))
        donor = next(name for name in profile(68)['native'] if name.upper().endswith('WMFVIEW.X32'))
        p['native'][original] = profile(68)['native'][donor]
        put(68,f)
        note = 'Damaged WMF viewer restored from another Spanish issue 24 disc.'
    else:
        for key, f in files(i).items():
            if f['sha256'] not in damaged:
                continue
            if i == 0:
                j = 213 if key.endswith('GOODBYE.WAV') or '\\H01_' in key else 42
            elif i == 204:
                j = 489
            elif i == 276:
                j = 270
            else:
                j = 417
            require(key in files(j), 'Missing fallback', i, j, key)
            put(j, files(j)[key])
        if i==0:
            note = 'Restored 20 damaged common recordings from another Greek disc. Eight damaged issue 29 cues use Spanish recordings.'
        elif i==204:
            note = 'One blank Greek issue 7 recording uses the matching Dutch cue. The original also contains mixed-language clips.'
        elif i==276:
            note = 'Two damaged catalogue prompts restored from another Russian disc.'
        else:
            note = 'One damaged shared recording restored from another Portuguese disc.'

    require(added or changed, 'No changes', i)
    p['files'] = sorted(target.values(), key=lambda f:f['path'].upper())
    p['bytes'] = sum(f['size'] for f in p['files'])
    for field in ('alternate','launchWarning','inventoryReason'):
        p.pop(field,None)
    p.update(launchable=True, status='review' if mixed else 'indexed',
             notes=[note] + (src['notes'] if i in PRINT else []))
    require(p['id']==i and p['saveKey']==src['saveKey'] and p['language']==src['language'], 'Identity drift')
    m['release'] = i
    require(all(f['sha256'] not in damaged for f in p['files']), 'Residual damage', i)
    require(target[p['player'].upper()]['sha256']==p['player_sha256']==m['modules'][0]['sha256'], 'Player drift',i)
    for mod in m['modules']:
        key = 'D:\\' + mod['path'].replace('/','\\').upper()
        require(target[key]['sha256'] == mod['sha256'], 'Stale binding', i, key)
    # Auxiliary COMIC32/Director processes are used in private process checks.
    for a in m.get('auxiliary', []):
        aux = load(COMPILED / a['meta'])
        aux['release'] = i
        a['meta'] = str(i)+'/'+Path(a['meta']).name
        save(OUT/'recomp'/a['meta'],aux)
    # A key may first map to a fallback and then to a more specific English cue.
    # Record only the final source and its relationship to the original disc.
    changes = {}
    for key, entry in {**added, **changed}.items():
        if key in files(i):
            entry['replaces']=files(i)[key]['sha256']
        else:
            entry.pop('replaces',None)
        changes[key]=entry
    added_count = sum(k not in files(i) for k in changes)
    provenance_row = dict(note=note,status=p['status'],language=p['language'],issue=p['issue'],
                          added=added_count,replaced=len(changes)-added_count,
                          donors=dict(Counter(str(x['id']) for x in changes.values())),
                          mixed=sorted(mixed),bindingsFrom=shape,player=p['player_sha256'],
                          originalPlayer=src['player_sha256'])
    return p,m,provenance_row,changes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs',type=int,default=4)
    args = parser.parse_args()
    damaged = damaged_hashes()
    result, objects, prepared = {}, {}, []
    for i in ISSUES:
        p,m,row,changes = compose(i,damaged)
        for f in p['files']:
            objects[f['sha256']] = f
        prepared.append((i,p,m,changes))
        result[str(i)]=row
        print(i, row['added'],row['replaced'],row['donors'],flush=True)
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        verified = [f for f,ok in zip(objects.values(),pool.map(check_file, objects.values())) if ok]
    for i,p,m,changes in prepared:
        save(OUT/'content'/f'{i}.json', p)
        save(OUT/'recomp'/str(i)/'game.meta.json', m)
        save(OUT/'provenance'/f'{i}.json',changes)
    save(OUT/'repairs.json',result)
    print('Verified',len(verified),'unique objects',sum(f['size'] for f in verified),'bytes')
    print('Repaired',len(prepared),'profiles')


if __name__ == '__main__':
    main()
