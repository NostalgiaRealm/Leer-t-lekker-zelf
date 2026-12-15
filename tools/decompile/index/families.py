"""Decompile identical x86 code once when the only mapped deltas are known exported image names."""
from catalog import *
import pefile
def identify(x):
    sections=[]
    directory=x['directories'].get('EXPORT')
    mod=None
    with open(x['path'],'rb') as f:
        def readat(start,n):
            f.seek(start)
            return f.read(n)
        if directory:
            start=directory[0]
            for s in x['sections']:
                if s['rva']<=start<s['rva']+s['size']:
                    pos=s['offset']+start-s['rva']
                    name=struct.unpack('<I',readat(pos+12,4))[0]
                    if s['rva']<=name<s['rva']+s['size'] and s['name']=='.rdata':
                        b=bytearray(readat(s['offset'],s['size']))
                        i=name-s['rva'];end=b.find(0,i)
                        if i<end<=i+255:
                            label=bytes(b[i:end]).decode('cp1252','replace')
                            if label.lower().endswith(('.exe','.x32','.xmo','.u32','.dll')):
                                mod=dict(value=label,rva=name,length=end-i,file_offset=s['offset']+i)
                                b[i:end]=bytes(end-i)
                                masked=hashbytes(b)
                    break
        for s in x['sections']:
            if s['name']=='.rsrc' and not s['flags']&0x20000000:continue
            u=dict(s)
            if mod and u['offset']<=mod['file_offset']<u['offset']+u['size']:u['sha256']=masked
            sections.append(u)
    mapping={k:x[k] for k in ('machine','base','entry_rva','characteristics','alignment','subsystem')}
    mapping['sections']=sections
    mapping['export_string_location']=(mod['rva'],mod['length']) if mod else None
    mapping['directories']={k:v for k,v in x['directories'].items() if k not in ('RESOURCE','SECURITY')}
    return hashbytes(json.dumps(mapping,sort_keys=True).encode()),mod
def run():
    data=json.loads((INDEX/'native-inventory.json').read_bytes())
    grouped=collections.defaultdict(list);names={};rows=[]
    for r in data:
        if r['kind']!='PE':continue
        key,name=identify(r);names[r['sha256']]=name
        grouped[key].append(r)
    for key,lst in grouped.items():
        row=min(lst,key=lambda x:bool(x.get('truncated_sections')))
        entry={k:row[k] for k in ('path','sha256','id','machine','base','entry_rva','code_bytes','code_sha256','mapped_sha256')}
        assert len(set(x['code_sha256'] for x in lst))==1
        entry['family']=key
        entry['members']=[dict(sha256=x['sha256'],export_name=names[x['sha256']],mapped_sha256=x['mapped_sha256']) for x in lst]
        entry['flags']=[] if entry['code_bytes'] else ['entry section lacks executable flag, inspect separately']
        rows.append(entry)
    assert rows[0]['id']=='4c4550366a811e53' or any(r['id']=='4c4550366a811e53' for r in rows)
    rows.sort(key=lambda r:(0 if r['id']=='4c4550366a811e53' else 1 if r['code_bytes']>900000 else 2 if not r['flags'] else 3))
    save(INDEX/'pe-batch.json',rows)
    print(len(rows),sum(len(x['members']) for x in rows),collections.Counter(len(x['members']) for x in rows))
    print([(x['id'],Path(x['path']).name,len(x['members'])) for x in rows if len(x['members'])>4])
if __name__=='__main__':run()
