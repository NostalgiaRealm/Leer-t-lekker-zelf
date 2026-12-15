"""Locate unavailable authored fields and compare anomalous issue 16 instructions in place."""
from collections import Counter
import gzip
import json
from struct import unpack_from
from containers import OUT, require, save, sha


def read(digest):
    return json.loads(gzip.open(OUT/'projects'/f'{digest}.json.gz').read())


def lost_programs(row):
    # Compare independently decoded projects. Do not repair or merge them.
    bad,good=read(row['sha256']),read(row['equivalent'])
    require(bad['pages']==good['pages'],'page alignment')
    bad_records={r[0] for r in row['losses']}
    remaining={icon[0]:icon for icon in bad['icons']}
    counts=Counter()
    pages={}
    for icon in good['icons']:
        i=icon[0]
        page=i//256
        hr,pr,*_=good['pages'][page]
        if hr not in bad_records and pr not in bad_records:
            restored=remaining[i]
            require(icon[:12]==restored[:12],'unaffected icon differs',i)
            for x,y in zip(icon[12],restored[12],strict=True):
                if 1000<=x[0]<3000:
                    require(x[:3]==y[:3] and good['expressions'][x[3]]['code']==bad['expressions'][y[3]]['code'],
                            'unaffected expression differs',i)
                else:
                    require(x==y,'unaffected field differs',i)
            counts['identical_available_icons']+=1
            continue
        if hr in bad_records:
            require(i not in remaining,'unavailable header recovered',i)
            counts['missing_headers']+=1
        else:
            require(icon[:10]==remaining[i][:10] and not remaining[i][12],'header differs',i)
            counts['only_header']+=1
        group=pages.setdefault(page,dict(header_record=hr,property_record=pr,icons=[],missing_fields=[]))
        group['icons'].append(i)
        for tag,offset,size,value in icon[12]:
            if 1000<=tag<3000:
                expression=good['expressions'][value]
                pos=icon[10]+offset
                n=(expression['end']-expression['pc'])//4
                group['missing_fields'].append([i,tag,pr,pos,size,value,n])
                counts['expression_fields']+=1
                counts['instructions']+=n
                counts['bytes']+=size
    require(len(remaining)+counts['missing_headers']==len(good['icons']),'icon count')
    return dict(original=row['sha256'],comparison=row['equivalent'],counts=dict(counts),pages=pages)


def speech_sites(digest):
    q=read(digest)
    found=[]
    expressions=q['expressions']
    for index,e in enumerate(expressions):
        if e['style']!='stack':
            continue
        data=bytes.fromhex(e['code'])
        pc=e['pc']+13*4
        require(unpack_from('<HH',data,pc)==(1,0),'unexpected fallback',digest,index)
        # Match every other byte of a recorded sibling, including the header,
        # constant pool, icon target and every other instruction.
        def sibling(candidate):
            b=bytes.fromhex(candidate['code'])
            return (data[:pc]==b[:pc] and data[pc+4:]==b[pc+4:] and
                    unpack_from('<HH',b,pc)==(12,35))
        others=[j for j,c in enumerate(expressions) if sibling(c)]
        require(len(others)==1,'sibling ambiguity',digest,index)
        other=others[0]
        refs={index:[],other:[]}
        for icon in q['icons']:
            i=icon[0]
            record=q['pages'][i//256][1]
            for tag,off,length,value in icon[12]:
                if 1000<=tag<3000 and value in refs:
                    refs[value].append([i,tag,record,icon[10]+off,icon[10]+off+pc])
        found.append(dict(sha256=digest,expression=index,code_sha256=sha(data),
                          operand=[1,0],sites=refs[index],sibling_expression=other,
                          sibling_code_sha256=sha(bytes.fromhex(expressions[other]['code'])),
                          sibling_operand=[12,35],sibling_sites=refs[other]))
    return found


def main():
    damaged=json.loads((OUT/'correspondence.json').read_text())
    reports=json.loads(gzip.open(OUT/'report.json.gz').read())
    missing=[lost_programs(r) for r in damaged if r['equivalent']]
    speech=[row for r in reports if r['counts'].get('stack') for row in speech_sites(r['sha256'])]
    require(sum(len(row['sites']) for row in speech)==sum(r['counts'].get('stack',0) for r in reports),
            'stack fallback count')
    save(OUT/'exceptions.json',dict(
        missing_columns=['icon','tag','record','decoded_offset','size','comparison_expression','instructions'],
        unavailable=missing,
        site_columns=['icon','tag','record','decoded_offset','instruction_offset'],
        stack_comparisons=speech))
    print('Compared',[(r['original'][:8],r['counts']) for r in missing])
    print('Stack cases',len(speech),'normal siblings',sum(len(r['sibling_sites']) for r in speech))


if __name__=='__main__':
    main()
