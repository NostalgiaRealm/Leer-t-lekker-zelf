"""Reconcile local dependencies of each of the 541 release folders with their decoded projects."""
from catalog import *
import re,functools
D=INDEX.parent
OUT=D/'issues'
AP=D/'authorware'/'projects'
def project(h):
    return json.load(gzip.open(AP/(h+'.json.gz')))
@functools.lru_cache(maxsize=60)
def library(h):
    if not (AP/(h+'.json.gz')).exists():return {}
    return {i[0]:i[1] for i in project(h)['icons']}
def leaf(s):return s.replace('\\','/').rsplit('/',1)[-1].casefold()
def special(v):
    if not v:return ''
    return {'xtmsmprint':'tmsmp.x32','xxcursor':'xcursor.x32','xcursor':'xcursor.x32','budapi':'budapi.x32'}.get(v.lower(),v)
def process(h):
    t=project(h)
    ids={y[0]:y for y in t['icons']}
    using=collections.Counter(y[13] for y in ids.values() if y[13])
    groups=collections.defaultdict(list)
    for k,link in t['links'].items():
        _,idx,slot,target,kind,uses,off,name=link
        groups[str(slot)].append((int(k),target,kind,using[int(k)],uses))
    results=[]
    for j in REL[h]:
        fs=BY[j]
        lookup=collections.defaultdict(list)
        for key in fs:lookup[leaf(key)].append(key)
        def resolve(names):
            candidates={p for n in names for p in lookup[leaf(n)]}
            return sorted(candidates,key=lambda s:(s.count('/'),s))
        libraries=[]
        for slot,names in t['libraries'].items():
            candidates=resolve(names);links=groups.get(slot,[])
            local=[v for v in links if v[1] in ids and ids[v[1]][2]==2 and ids[v[1]][1]==v[2]]
            checks=[]
            for p in candidates:
                remote=library(fs[p])
                checks.append([p,sum(remote.get(target)==kind for k,target,kind,u,v in links)])
            result='unreferenced'
            if links:
                if any(n==len(links) for p,n in checks):result='external'
                elif len(local)==len(links):result='internal'
                else:result='review'
            missing=[]
            if result=='review':
                missing=[v for v in links if v not in local and not any(library(fs[p]).get(v[1])==v[2] for p in candidates)]
            if links or candidates:
                libraries.append(dict(slot=int(slot),files=candidates,entries=len(links),uses=sum(x[3] for x in links),internal_matches=len(local),external_matches=checks,status=result,exceptions=missing))
        unbound=sorted(set(groups)-set(t['libraries']))
        module_groups=collections.defaultdict(list)
        for k,name in t['functions'].items():
            if int(k)>=31000:continue
            plugin=t['plugins'].get(k)
            filenames=t['modules'].get(k) or []
            module_groups[(tuple(filenames),plugin)].append([int(k),name])
        mods=[]
        for (filenames,plugin),slots in module_groups.items():
            candidates=resolve(list(filenames)+[special(plugin)])
            mods.append(dict(filenames=sorted(set(leaf(p) for p in filenames)),plugin=plugin,slots=slots,files=candidates))
        media={p:v for p,v in fs.items() if v in NATIVE or v in CONTENT or p.lower().endswith(('.avi','.mpf','.mbk','.swf','.fdf','.reg','.dir','.flc','.flv','.htm','.html','.wri','.inf','.a4l','.a5l','.a7l','.a7e','.a5e','.a5p','.x32','.u32','.xmo','.exe'))}
        features={}
        for p,v in media.items():
            if v not in NATIVE:continue
            current=NATIVE[v]
            features[p]=[current['kind'],PE.get(v,current['id']),[[dll,resolve([dll])] for dll in IMPORTS.get(v,[]) if lookup[leaf(dll)]]]
        issues=[]
        if any(m['status']=='review' for m in libraries) or unbound:issues.append('link target')
        if any(not m['files'] for m in mods):issues.append('extension')
        if 'bd515ee1c12401ba' in [s[:16] for s in fs.values()]:issues.append('zeroed WMF import/relocation tail')
        results.append(dict(index=j,sha256=h,native_group=PE[h],modules=mods,libraries=libraries,unbound=unbound,native=features,local=media,review=issues))
    return results
def main():
    global REL,BY,NATIVE,IMPORTS,PE,CONTENT
    OUT.mkdir(exist_ok=True)
    REL=collections.defaultdict(list);BY=collections.defaultdict(dict)
    releases=json.loads((D/'inputs/releases.json').read_bytes())
    for r in releases:REL[r['player_sha256']].append(r['index'])
    with gzip.open(D/'inputs/paths.jsonl.gz') as fp:
        for path,h,n,ids in map(json.loads,fp):
            for i in ids:
                rel=path.removeprefix(releases[i]['root']+'/')
                assert rel!=path and rel not in BY[i]
                BY[i][rel]=h
    NATIVE={p['sha256']:p for p in json.loads((INDEX/'native-inventory.json').read_bytes())}
    CONTENT={p['sha256'] for p in json.loads((D/'authorware/containers.json').read_bytes()) if 'header' in p}
    PE={m['sha256']:p['id'] for p in json.loads((INDEX/'pe-batch.json').read_bytes()) for m in p['members']}
    IMPORTS={}
    for h,v in NATIVE.items():
        if v['kind']=='PE':
            doc=json.load(gzip.open(D/'pe/tables'/(v['id']+'.json.gz')))
            IMPORTS[h]=[s for s,lst in doc['IMPORT']+doc['DELAY_IMPORT']]
    import multiprocessing as mp
    with cf.ProcessPoolExecutor(5,mp_context=mp.get_context('fork')) as pool:out=sorted((x for a in pool.map(process,sorted(REL)) for x in a),key=lambda q:q['index'])
    assert [q['index']for q in out]==list(range(len(releases)))
    with (OUT/'bindings.json.gz').open('wb') as stream,gzip.GzipFile(fileobj=stream,mode='wb',mtime=0,filename='',compresslevel=5) as arch:arch.write(json.dumps(out,ensure_ascii=True,separators=(',',':')).encode())
    review=[dict(index=q['index'],language=releases[q['index']]['language'],issue=releases[q['index']]['issue'],review=q['review'],unbound=q['unbound'],modules=[m for m in q['modules'] if not m['files']],libraries=[m for m in q['libraries'] if m['status']=='review'])for q in out if q['review']]
    result=dict(releases=len(out),module_groups=sum(len(q['modules'])for q in out),called_external_slots=sum(len(m['slots'])for q in out for m in q['modules']),library_groups=collections.Counter(m['status'] for q in out for m in q['libraries']),links=sum(m['entries']for q in out for m in q['libraries']),uses=sum(m['uses']for q in out for m in q['libraries']),warnings=collections.Counter(s for q in out for s in q['review']))
    print(result,flush=True)
    save(OUT/'binding-summary.json',result)
    save(OUT/'binding-review.json',review)
if __name__=='__main__':main()
