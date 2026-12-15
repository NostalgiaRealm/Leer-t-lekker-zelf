"""Produce plugin media references and a local-only list of sensitive call offsets."""
from containers import WORK,OUT,save
from struct import iter_unpack, unpack_from
import gzip
import json
import re
from collections import Counter

REGISTER=re.compile(r'register|serial|license|licence|unlock|registrat',re.I)


def project_files(t):
    sha=t['sha256']
    q=json.loads(gzip.open(OUT/'projects'/f'{sha}.json.gz').read())
    sensitive={int(key):name for key,name in q['functions'].items() if REGISTER.search(name)}
    seen={}
    plugins=[]
    calls=[]
    if not sensitive and not any(icon[1]==14 for icon in q['icons']):
        return plugins,calls
    recs=json.loads(gzip.open(OUT/'records'/f'{sha}.json.gz').read())['records']
    loc={row[0]:row for row in recs}
    if sensitive:
        for j,e in enumerate(q['expressions']):
            raw=bytes.fromhex(e['code'])
            for index,(op,arg) in enumerate(iter_unpack('<HH',raw[e['pc']:e['end']])):
                if op==14:
                    argc,func=unpack_from('<HH',raw,arg)
                    if func in sensitive:
                        seen.setdefault(j,[]).append((index*4+e['pc'],func,argc))
    for icon in q['icons']:
        i=icon[0]
        record=q['pages'][i//256][1]
        if icon[1]==14:
            tags={k:v for k,o,l,v in icon[12]}
            ref=icon[14]
            media=loc.get(ref)
            filename=q['expressions'][tags[1700]]['text'] if 1700 in tags else None
            plugins.append(dict(sha256=sha,icon=i,name=icon[5],plugin=tags.get(74),
                                filename_expression=filename,property_record=record,
                                property_offset=icon[10],media_record=ref,media_type=media[1] if media else None,
                                media_sha256=media[-1] if media else None,
                                media_file_offset=media[2] if media else None,
                                media_bytes=media[4] if media else None))
        for tag,off,length,value in icon[12]:
            if 1000<=tag<3000 and value in seen:
                for pc,func,argc in seen[value]:
                    calls.append(dict(sha256=sha,icon=i,property=tag,expression_index=value,
                        record=record,record_file_offset=loc[record][2],record_stored_size=loc[record][3],
                        expression_record_offset=icon[10]+off,expression_size=length,
                        pc_in_expression=pc, function=sensitive[func],function_id=func,argc=argc))
    return plugins,calls


def main():
    plugins=[]
    calls=[]
    for t in json.loads((OUT/'containers.json').read_text()):
        if 'header' in t:
            p,c=project_files(t)
            plugins.extend(p)
            calls.extend(c)
    save(OUT/'plugins.json',plugins)
    save(WORK/'registration.json',calls)
    print('plugins',Counter(p['plugin'] for p in plugins))
    print('sites',len(calls),'carriers',len({c['sha256'] for c in calls}))


if __name__=='__main__':
    main()

