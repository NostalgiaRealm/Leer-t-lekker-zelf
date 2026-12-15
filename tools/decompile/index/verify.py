"""Reconcile distinct input IDs, on-disc release trees, native, authored and other analysis."""
from catalog import *
import argparse, csv
D=INDEX.parent
def load(s):
    p=D/s
    if str(p).endswith('.gz'):return json.load(gzip.open(p))
    return json.loads(p.read_bytes())
def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def reconcile():
    ins=load('inputs/verification.json')
    rel=load('inputs/releases.json')
    files=collections.defaultdict(list);objs={};seen=set();count=0
    with gzip.open(D/'inputs/paths.jsonl.gz')as fp:
        for path,h,n,ids in map(json.loads,fp):
            assert path not in seen and objs.setdefault(h,n)==n
            seen.add(path);count+=1
            for i in ids:files[i].append(h)
    assert (count,len(objs),sum(objs.values()))==(ins['paths'],ins['objects'],ins['unique_bytes'])
    for h,n in objs.items():
        p=D/'inputs/objects'/h[:2]/h
        assert p.is_file() and p.stat().st_size==n and not p.is_symlink()
    assert len(rel)==ins['releases'] and not ins['unmatched_sets']
    native=load('index/native-inventory.json')
    assert all(v['sha256']in objs and objs[v['sha256']]==v['size']for v in native)
    sets={k:{v['sha256']for v in native if v['kind']==k}for k in ('PE','NE','other')}
    pe=load('index/pe-batch.json');seen_pe={m['sha256']:v['id'] for v in pe for m in v['members']}
    assert sets['PE']==set(seen_pe)=={v['sha256'] for v in load('pe/tables.json')}
    check=load('pe/import-audit.json')
    assert not any(v['issues'] for v in check) and len(check)==len(sets['PE'])
    assert {h[:16] for h in sets['other']} <= set(load('pe/anomalies.json')['reconciled'])
    ne=load('ne/coverage.json')
    assert sets['NE']=={v['sha256']for v in load('ne/segments.json')} and {s[:16] for s in sets['NE']}=={v['id']for v in ne} and all(v['result']in ('exported','review','no code segments')for v in ne)
    primary=load('native/coverage.json');audit=load('native/audit.json');lookup=load('native/lookup.json')
    assert primary['verified']==len(pe) and not primary['errors']
    assert not audit['totals']['primary_mismatch'] and not audit['totals']['supplement_mismatch']
    assert {v['id']for v in pe}=={v['id']for v in lookup['modules']}
    assert {v['id']for v in pe}=={v['id']for v in load('pe/linear.json')}
    for m in pe:
        for filename in ['disassembly.asm','decompiled.c','calls.csv','functions.csv','imports.csv','project']:
            assert (D/'native'/m['id']/filename).exists()
    packed=load('native/packed/coverage.json')['images']
    assert len(packed)==5 and all(not row['missing'] and not row['summary']['assembly_only'] for row in packed)
    assert {row['analysis_id'] for row in packed}=={v['id']for v in load('native/packed/analysis-images.json')}
    aw={p['sha256']:p for p in load('authorware/containers.json')if 'header'in p}
    for h,v in aw.items():
        assert h in objs
        for dr in ('projects','records','media'):
            assert (D/'authorware'/dr/(h+'.json.gz')).is_file(),(dr,h)
    auth=load('authorware/verification.json')
    assert len(aw)==auth['carriers']
    by=collections.Counter(p['header']['magic'] for p in aw.values())
    dispatch=load('pe/native-functions.json')
    assert not dispatch['errors']
    assert set(dispatch['inputs'])=={k for k,v in aw.items() if v['header']['magic']=='PCRS'}
    assert all(seen_pe[k]==v for k,v in dispatch['inputs'].items())
    assert {v['player']for v in dispatch['definitions']}==set(dispatch['inputs'].values())
    total=0
    for group in dispatch['definitions']:
        handlers=load('pe/handlers-'+group['player']+'.json')
        assert len(handlers)==len(group['entries'])
        for row,x in zip(handlers,group['entries']):
            assert row['status']=='decompiled' and row['token']==x['token'] and int(row['handler'],16)==x['handler']
            total+=1
    assert total==lookup['totals']['handler_slots']
    scripts=load('scripts/verification.json')
    assert scripts['distinctInputs']==len(objs) and scripts['menu']['events']['OnClick']==58
    a=load('issues/activity-list.json');b=load('issues/bindings.json.gz')
    assert len(rel)==len(a['releases'])==len(b)
    dutch=set();decisions=[]
    for i,r in enumerate(rel):
        h=r['player_sha256']
        assert r['index']==i==b[i]['index']==a['releases'][i]['index']
        assert h==b[i]['sha256']==a['releases'][i]['player_sha256']
        assert h in aw and h in files[i] and h in a['programs'] and b[i]['native_group']==seen_pe[h]
        assert len(files[i])==r['files'] and hashbytes('\n'.join(sorted(files[i])).encode())==r['mapped_set_sha256']
        assert not r['file_set_sha256'] or r['file_set_sha256']==r['mapped_set_sha256']
        if r['root'].startswith('work/nl/files/'):
            assert r['language']=='nl' and not aw[h]['errors']
            dutch.add(r['issue'])
        if aw[h]['errors']:decisions.append(i)
    assert dutch==set(range(1,59))
    for h,v in a['programs'].items():
        assert hashbytes(gzip.open(D/'issues/activities'/(h+'.json.gz')).read())==v['activity_sha256']
    m=load('issues/match-up.json')
    assert {e['index']for e in m['releases']}=={e['index']for e in rel if e['issue']==1}
    voices={k[1] for v in m['releases'] for k in v['files'].values() if k}
    assert voices<=objs.keys()
    c=load('issues/comparison.json')
    assert len(c['rows'])==len(rel) and not c['exceptions']
    for v,z in zip(c['rows'],rel):
        assert v['program']==z['player_sha256'] and v['index']==z['index']
        if v['reference']:assert v['top_branch']==[z['issue']]*4
    hashes=load('authorware/title-hashes.json')
    assert not hashes['indexed_mismatches'] and hashes['counts']['indexed']==by['PCRS']
    assert scripts['flash']['unique']==30
    packed_lookup=load('native/packed/lookup.json')['totals']
    assert not packed_lookup['primary_mismatch'] and not packed_lookup['supplement_mismatch']
    stats=load('authorware/stats.json')
    assert not stats['unknown_names'] and not stats['unknown_tokens']
    assert stats['counts']['expressions']==auth['script_fields']
    details=dict(inputs=ins,title_slots=hashes["indexed_slots_checked"],nested=packed_lookup,matched_numbered_copies=sum(bool(v["reference"])for v in c["rows"]),packed_analysis_views=len(packed),packed_analysis_functions=sum(x['summary']['functions'] for x in packed),authored=stats['counts'],distinct_PE=len(sets['PE']),native=lookup['totals'],checks=audit['totals'],ne=collections.Counter(v['result']for v in ne),ne_functions=sum(v.get('functions',0)for v in ne),ne_assembly=sum(v.get('assembly_only',0)for v in ne),other=len(sets['other']),carriers=by,authorware=auth,scenes=load('authorware/media-stats.json')['counts'],scripts=scripts,main_programs=len(a['programs']),disc_issues=len(dutch),bindings=load('issues/binding-summary.json'),issue_one=dict(programs=len(m['programs']),sets=len(m['releases']),distinct_clips=len(voices),missing_sets=sorted(set(e[0]for e in m['missing']))),damaged_player_release_indexes=decisions)
    save(D/'verification.json',details)
    print('verified',len(rel),'release folders,',len(dutch),'Dutch issues,',len(aw),'authored projects,',len(pe),'PE groups,',total,'handlers,',len(ne),'NE files. Player decode errors in',decisions,flush=True)
def manifest(verify=False):
    target=D/'manifest.sha256.gz'
    paths=sorted(p for p in D.rglob('*') if p.is_file()and p!=target)
    def row(p):
        assert not p.is_symlink()
        size=p.stat().st_size;h=digest(p)
        if 'inputs/objects/' in str(p):assert h==p.name
        return [str(p.relative_to(D)),size,h]
    if verify:
        old=load(target.name);assert len(old)==len(paths)
    out=[];total=0
    with cf.ThreadPoolExecutor(5) as pool:
        for n in range(0,len(paths),4000):
            for r in pool.map(row,paths[n:n+4000]):
                if verify:assert old[len(out)]==r,r[0]
                out.append(r);total+=r[1]
    if not verify:
        with target.open('wb') as stream,gzip.GzipFile(fileobj=stream,mode='wb',mtime=0,filename='',compresslevel=5) as arch:arch.write(json.dumps(out,ensure_ascii=True,separators=(',',':')).encode())
        assert load(target.name)==out
    print('manifest',len(out),total,digest(target),flush=True)
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--manifest',choices=['write','verify'])
    args=parser.parse_args()
    reconcile()
    if args.manifest:manifest(args.manifest=='verify')
