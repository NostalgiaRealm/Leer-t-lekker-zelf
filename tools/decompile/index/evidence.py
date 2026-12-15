"""Write a compact evidence ledger and check the PE emulator-independent tables."""
from catalog import *
import csv,re
D=INDEX.parent/'pe'
def main():
    out=[]
    for p in sorted(Path('work/decompile').glob('rea-*.json')):
        raw=json.loads(p.read_bytes())
        assert raw['subject']['digest']['sha256']=='4c4550366a811e535e96aaca9abb72bb7b8d47134edb5be7a11917641114eace'
        data=raw['normalized_result']
        out.append(dict(id=raw['evidence_id'],subject=raw['subject']['digest']['sha256'],operation=raw['operation'],confidence=raw['confidence'],authority=raw['authority'],limitations=raw['limitations'],address=data.get('procedure',{}).get('address'),coverage=data.get('coverage'),provider=raw['provider'],profile=(raw['analysis_profile'] or {}).get('digest'),file=p.name,sha256=hashbytes(p.read_bytes())))
    save(D/'evidence.json',out)
    # Cross-provider resource check, using actual file offsets and raw byte hashes.
    native=json.loads(Path('work/decompile/rea-resources.json').read_bytes())['normalized_result']
    rows=json.load(gzip.open(D/'tables/4c4550366a811e53.json.gz'))['resources']
    assert len(rows)==len(native['resources'])==327
    assert sorted((r['file_offset'],r['size'],r['sha256']) for r in rows)==sorted((x['payload']['location']['offset'],x['payload']['location']['bytes'],x['payload']['sha256']) for x in native['resources'])
    refs=json.loads((D/'native-functions.json').read_bytes())
    summary=[]
    for r in refs['definitions']:
        module=INDEX.parent/'native'/r['player']
        with (module/'functions.csv').open() as f:
            functions={int(row['address'],16):row for row in csv.DictReader(f)}
        links=[];absent=[]
        for fn in r['entries']:
            target=fn['handler'];record=functions.get(target)
            item=dict(token=fn['token'],name=fn['name'],handler=hex(target),write=hex(fn['handler_write_va']))
            if not record:absent.append(item)
            else:
                item.update(file=record['c_file'],line=int(record['c_line_start']),last=int(record['c_line_end']),status=record['status'])
            links.append(item)
        save(D/('handlers-'+r['player']+'.json'),links)
        summary.append(dict(player=r['player'],entries=len(links),resolved=len(links)-len(absent),missing_primary=absent))
    save(D/'primary-handler-coverage.json',summary)
    for row in summary:
        h=row['player']
        p=D/('handlers-'+h+'.json')
        links=json.loads(p.read_bytes())
        updated=0
        for item in links:
            if 'file' in item:continue
            base=INDEX.parent/'native'/'supplements'/h
            key=f"{int(item['handler'],16):08x}"
            with (base/'functions.tsv').open() as f:
                fn=next(r for r in csv.DictReader(f,delimiter='\t') if r['address']==key)
            lines=(base/'decompiled.c').read_text().splitlines()
            start=next(i for i,t in enumerate(lines) if t.startswith('/* '+key+' '+item['name']+' '))
            end=next((i for i in range(start+1,len(lines)) if re.match(r'^/\* [0-9a-f]{8} ',lines[i])),len(lines))
            item.update(file='supplements/'+h+'/decompiled.c',line=start+1,last=end,status=fn['status'])
            updated+=1
        assert all(x['status']=='decompiled' for x in links)
        row['supplement']=updated
        save(p,links)
    save(D/'full-handler-coverage.json',summary)
    print(len(out),'evidence records',sum(x['entries'] for x in summary),'handlers',sum(x['resolved'] for x in summary),'mapped to primary Ghidra export')
if __name__=='__main__':main()
