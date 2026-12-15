"""Reconstruct the static Authorware project, keeping exact record offsets and expression bytes."""
import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from struct import Struct, unpack_from, iter_unpack
import gzip
import json
import traceback

from bytecode import Decoder, dictionary
from containers import OUT, WORK, U16, save, require
from project import Project, fields, string, decode

# Indexed by the low nibble of icon header byte 3. Extra interaction response
# data can precede the common body. In the observed corpus some starts are odd.
BODY={0:10,1:11,3:22,4:20,6:11,7:24,8:12,9:12,11:22}
LINK=Struct('<6HI')
BLOB_TYPES={52,59}
ICOLS=['id','kind','parent','next','first_child','title','named','header','attr4',
       'header_offset','property_offset','property_size','fields','media_link','record','navigate',
       'framework_first','framework_second']
FIELDCOLS=['tag','offset','size','value']
DCOLS=['flags','id','library','target_icon','kind','uses','name_offset','name']

def pool_init():
    global DICTS
    files=json.loads((OUT/'containers.json').read_text())
    DICTS=dictionary(files)


def references(p):
    table=p.data(5)
    names=p.data(6)
    result={}
    if not table:
        return result
    for pos in range(16,len(table)-15,16):
        active,k,lib,target,kind,uses,offset=LINK.unpack_from(table,pos)
        if active and kind:
            result[pos//16]=[active,k,lib,target,kind,uses,offset,string(names,offset,p.codec)]
    return result


def traversals(icons,stats):
    ids={row[0]:row for row in icons}
    roots=[i for i,row in ids.items() if not row[2] and row[1]]
    seen=set()
    bad=[]
    for root in roots:
        todo=[(root,0)]
        while todo:
            i,expected_parent=todo.pop()
            if i in seen:
                bad.append(['multiple visits',i])
                continue
            if i not in ids:
                bad.append(['missing',i])
                continue
            row=ids[i]
            if row[2]!=expected_parent:
                bad.append(['parent',i,expected_parent,row[2]])
            seen.add(i)
            if row[3]:
                todo.append((row[3],expected_parent))
            if row[4]:
                todo.append((row[4],i))
            for other in row[16:18]:
                if other:
                    todo.append((other,i))
    stats['visited']=len(seen)
    stats['traversal_errors']=len(bad)
    stats['detached']=len(ids)-len(seen)
    return roots,bad,sorted(ids.keys()-seen)


def project(t):
    p=Project(t)
    decoder=Decoder(p,DICTS)
    metadata=json.loads(gzip.open(OUT/'records'/(p.digest+'.json.gz')).read())
    record_types={r[0]:r[1] for r in metadata['records']}
    rows=list(p.icons())
    decoder.captions={i:title or alias for i,_,_,_,_,title,alias,*_ in rows}
    ids={row[0]:row[1] for row in rows}
    links=references(p)
    found=Counter()
    referenced=Counter()
    expressions=[]
    unique={}
    scripts=[]
    icons=[]
    tags=Counter()
    stats=Counter()
    opcodes=Counter()
    kinds=Counter()
    variable_refs=Counter()
    calls=Counter()
    issues=[]
    samples=[]
    for i,kind,parent,nxt,child,title,alias,h,s,hr,ho,pr,po,attr in rows:
        kinds[kind]+=1
        props=[]
        media_link=direct=nav=0
        if kind in (1,4,9,10,13,14):
            body=BODY[h[3]&15]
            marker=U16.unpack_from(h,body)[0]
            if kind==13:
                # Authorware also stores framework actions such as Go Back.
                if marker and h[body+2] in (0,8) and marker in ids:
                    nav=marker
                    stats['navigations']+=1
                elif marker:
                    stats['special_navigation']+=1
            else:
                if kind in (1,4,14):
                    rid=U16.unpack_from(h,body+4)[0]
                    if rid and record_types.get(rid) in BLOB_TYPES:
                        direct=rid
                        referenced[rid]+=1
                        stats['scene_records']+=1
                    elif rid:
                        issues.append(['scene field',i,rid,record_types.get(rid)])
                if kind in (1,9,10) and marker:
                    link=links.get(marker)
                    if link and link[4]==kind:
                        media_link=marker
                        found[marker]+=1
                        stats['media_links']+=1
                    else:
                        issues.append(['link field',i,kind,marker])
        for tag,off,v in fields(s):
            tags[tag]+=1
            if 1000<=tag<3000:
                script=unique.get(v)
                if script is None:
                    script=len(expressions)
                    unique[v]=script
                    obj,ins=decoder.expression(v)
                    expressions.append(obj)
                    scripts.append(ins)
                else:
                    obj=expressions[script]
                    ins=scripts[script]
                value=script
                stats['expressions']+=1
                stats[obj['style']]+=1
                if 'tokens' in obj:
                    stats['token_streams']+=1
                if 'trailing' in obj:
                    stats['expression_tails']+=1
                stats['instructions']+=len(ins)
                for op,arg in ins:
                    opcodes[op]+=1
                    if op in (8,9,21,31):
                        variable_refs[U16.unpack_from(v,arg)[0]]+=1
                    elif op==14:
                        calls[U16.unpack_from(v,arg+2)[0]]+=1
                    elif op in (16,17,18,19) and arg>=len(ins):
                        issues.append(['jump outside expression',i,tag,op,arg,len(ins)])
                if len(samples)<3 and obj['style']=='stack':
                    samples.append(i)
            elif tag==35 and len(v)>=8 and len(v)%4==0:
                count,owner,flags=unpack_from('<IHH',v)
                require(len(v)==4*count+4,'media list length',i,len(v),count)
                refs=[k for k, in iter_unpack('<I',v[8:])]
                value=[owner,flags,refs]
                stats['chunk_lists']+=1
                stats['chunk_links']+=len(refs)
                if i!=owner:
                    stats['alternate_owners']+=1
                for rid in refs:
                    if rid and rid not in record_types:
                        issues.append(['missing chunk',i,rid])
                    elif rid:
                        referenced[rid]+=1
            elif tag in (5,75) and len(v)==4:
                value=list(unpack_from('<hh',v))
            elif tag in (10,22,63,64,74) and v.endswith(b'\0'):
                value=decode(v[:-1],p.codec)
            elif tag in (11,12) and len(v)%4==0:
                value=[k for k, in iter_unpack('<H',v)]
            else:
                value=v.hex()
            props.append([tag,off,len(v),value])
        extra=unpack_from('<HH',h,BODY[h[3]&15]) if kind==12 else (0,0)
        if kind==12:
            stats['framework_links']+=sum(bool(k) for k in extra)
        icons.append([i,kind,parent,nxt,child,title,alias,h.hex(),attr,ho,po,len(s),props,media_link,direct,nav,*extra])
    stats['icon_slots']=len(icons)
    stats['unique_expressions']=len(expressions)
    stats['variables']=len(p.variables)
    stats['imports']=len(p.imports)
    stats['distinct_media_records']=len(referenced)
    for k,link in links.items():
        if found[k]!=link[5]:
            issues.append(['media use count',k,found[k],link[5]])
    roots,bad,unvisited=traversals(icons,stats)
    out=dict(sha256=p.digest,encoding=p.codec,pages=p.pages,missing=p.missing,
             icon_columns=ICOLS,field_columns=FIELDCOLS,link_columns=DCOLS,
             root_words=list(p.root[:94]),roots=roots,traversal_errors=bad,unvisited=unvisited,
             variables=p.variables,notes=p.names(11),imports=p.imports,
             import_aliases=p.names(13),plugins=p.names(15),modules=p.module_paths,
             libraries=p.library_paths,links=links,native_source=decoder.label_source,
             author_paths={'modules':p.author_paths(16),'libraries':p.author_paths(36)},
             referenced_variables=decoder.variables,functions=decoder.functions,
             icons=icons,expressions=expressions,issues=issues)
    save(OUT/'projects'/f'{p.digest}.json.gz',out)
    return dict(sha256=p.digest,counts=dict(stats),kinds=dict(kinds),opcodes=dict(opcodes),
                tags=dict(tags),calls=dict(calls),variables=dict(variable_refs),
                unknown_names=dict(decoder.unknown),unknown_tokens=dict(decoder.source_other),
                problems=dict(p.problems),samples=samples,missing=p.missing,
                warnings=dict(Counter(problem[0] for problem in issues)))


def guarded(t):
    try:
        return project(t)
    except Exception:
        return dict(sha256=t['sha256'],fatal=traceback.format_exc())


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs',type=int,default=5)
    parser.add_argument('--select',help='Only SHA-256 values with this prefix, for diagnostics')
    parser.add_argument('--resume',action='store_true',help='Reuse complete work records after an interrupted pass')
    args=parser.parse_args()
    carriers=[t for t in json.loads((OUT/'containers.json').read_text()) if 'header' in t]
    if args.select:
        carriers=[t for t in carriers if t['sha256'].startswith(args.select)]
    require(carriers,'no inputs')
    def pending(t):
        digest=t['sha256']
        return not args.resume or not (WORK/'reports'/f'{digest}.json').exists() or not (OUT/'projects'/f'{digest}.json.gz').exists()
    results=[]
    todo=[t for t in carriers if pending(t)]
    with ProcessPoolExecutor(args.jobs,initializer=pool_init) as pool:
        for i,result in enumerate(pool.map(guarded,todo),1):
            if 'fatal' in result:
                print(result,flush=True)
                results.append(result)
            else:
                save(WORK/'reports'/(result['sha256']+'.json'),result)
            if i%50==0:
                print(i,'/',len(todo),flush=True)
    require(not results, 'failed projects',len(results))
    reports=[json.loads((WORK/'reports'/(t['sha256']+'.json')).read_text()) for t in carriers]
    aggregate={}
    for field in ('counts','kinds','opcodes','tags','calls','unknown_names','unknown_tokens','warnings','problems'):
        c=Counter()
        for row in reports:
            c.update(row[field])
        aggregate[field]=dict(c.most_common())
    print(aggregate['counts'],aggregate['warnings'],aggregate['problems'],aggregate['unknown_names'])
    if not args.select:
        save(OUT/'stats.json',aggregate)
        save(OUT/'report.json.gz',reports)


if __name__=='__main__':
    main()

