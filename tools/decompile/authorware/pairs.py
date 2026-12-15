"""Map authored source files to sibling players. Never use a matching name as a byte match."""
from collections import Counter, defaultdict
from struct import iter_unpack, unpack_from
import gzip
import json
from containers import OUT, save, sha


def read(digest):
    return json.loads(gzip.open(OUT/'projects'/f'{digest}.json.gz').read())


def paths(q):
    icons={r[0]:r for r in q['icons']}
    order={}
    todo=[(1,())]
    while todo:
        key,prefix=todo.pop()
        index=0
        while key and key in icons and key not in order:
            row=icons[key]
            order[key]=path=prefix+(index,)
            for branch,edge in enumerate((row[4],row[16],row[17])):
                if edge:
                    todo.append((edge,path+(branch,)))
            key=row[3]
            index+=1
    return order


def describe(q):
    positions=paths(q)
    icons={positions[r[0]]:r for r in q['icons'] if r[0] in positions}
    entries={}
    hashes=[]
    for e in q['expressions']:
        data=bytes.fromhex(e['code'])
        # Compare bytecode word offset, literal area and instructions only.
        # Packaged code omits the editable stream and updates two length fields.
        hashes.append(sha(data[2:4]+data[6:e['end']]))
    all_counts=Counter()
    for icon in q['icons']:
        occurrence=Counter()
        for tag,off,n,j in icon[12]:
            if 1000<=tag<3000:
                all_counts[hashes[j]]+=1
                if icon[0] in positions:
                    key=(positions[icon[0]],tag,occurrence[tag])
                    entries[key]=(icon[0],j,hashes[j])
                occurrence[tag]+=1
    return icons,entries,all_counts


def relocated(a,b,iden):
    """Allow only target ID words corroborated by the same flowline location."""
    x=bytes.fromhex(a['code'])[:a['end']]
    y=bytes.fromhex(b['code'])[:b['end']]
    if a['pc']!=b['pc'] or a['end']!=b['end'] or x[a['pc']:]!=y[b['pc']:]:
        return False
    diffs={i for i in range(6,a['pc']) if x[i]!=y[i]}
    if not diffs:
        return False
    pos=set()
    for op,arg in iter_unpack('<HH',x[a['pc']:]):
        if op in (8,9) and arg+6<=a['pc']:
            pos.add(arg+4)
            # Some icon-qualified operands follow a duplicate descriptor.
            if arg>=12 and x[arg-6:arg-2]==x[arg:arg+4] and y[arg-6:arg-2]==y[arg:arg+4]:
                pos.add(arg-2)
    for i in sorted(pos):
        if i not in diffs and i+1 not in diffs:
            continue
        j=unpack_from('<H',x,i)[0]
        if iden.get(j)==unpack_from('<H',y,i)[0]:
            diffs.difference_update((i,i+1))
    return not diffs


def pair(source,target):
    q=read(source)
    t=read(target)
    ia,a,ca=describe(q)
    ib,b,cb=describe(t)
    keys=sorted(k for k in ia.keys()&ib.keys() if ia[k][1]==ib[k][1])
    icon_map={ia[k][0]:ib[k][0] for k in keys}
    matches=[]
    exact=0
    for key in sorted(a.keys()&b.keys()):
        first,j,word=a[key]
        second,k,other=b[key]
        if ia[key[0]][1]!=ib[key[0]][1]:
            continue
        if word==other:
            exact+=1
        elif not relocated(q['expressions'][j],t['expressions'][k],icon_map):
            continue
        matches.append([first,second,key[1],key[2],j,k,'same' if word==other else 'icon-relocation'])
    output=dict(project=source,player=target,authoring_fields=ca.total(),runtime_fields=cb.total(),
                exact_body_multiset=(ca&cb).total(),root_flow_same_kind=len(keys),
                kind_and_title_equal=sum(ia[k][5]==ib[k][5] for k in keys),
                same_path_and_code=exact,relocated_only=len(matches)-exact,
                matched_fields=len(matches),aligned_slots=len(a.keys()&b.keys()))
    if matches:
        save(OUT/'pairs'/f'{source}-{target}.json.gz',dict(
            columns=['project_icon','player_icon','tag','tag_index','project_expression','player_expression','match'],
            rows=matches))
    return output


def main():
    grouped=defaultdict(set)
    sources=[]
    for t in json.loads((OUT/'containers.json').read_text()):
        magic=t.get('header',{}).get('magic')
        if magic=='PCRS':
            for src in t['sources']:
                if src.get('primary'):
                    grouped[src['root']].add(t['sha256'])
        if magic=='ACRS':
            sources.append(t)
    output=[]
    for t in sources:
        roots={r.get('root') for r in t['sources']}
        matches=set().union(*(grouped[r] for r in roots))
        row=dict(sha256=t['sha256'],comparisons=[pair(t['sha256'],digest) for digest in sorted(matches)])
        output.append(row)
        if any('LEER_T_LEKKER_ZELF_49' in src['path'] for src in t['sources']):
            print(row)
    save(OUT/'pairs.json',output)
    print('projects',len(output),'pairs',sum(len(row['comparisons']) for row in output))


if __name__=='__main__':
    main()

