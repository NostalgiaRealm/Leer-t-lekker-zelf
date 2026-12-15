"""One read-only input inventory for decompilation. All paths are project-relative."""
import gzip,json,hashlib,os,struct,sys,collections,concurrent.futures as cf
from pathlib import Path
INDEX=Path('original-game-decompiled/index')
RAW=Path('Original/language-editions')
STAGE=Path('work/editions')
def save(p,obj):
    tmp=p.with_name(p.name+'.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=True,indent=2)+'\n')
    tmp.replace(p)
def files():
    for source in ('dutch','edition'):
        with gzip.open('docs/'+source+'-files.jsonl.gz') as stream:
            for r in map(json.loads,stream):
                path=r['path']
                if source!='dutch':path=('work/editions/' if 'parent' in r else 'Original/language-editions/')+path
                yield path,r['sha256'],r['size']
def hashbytes(b):return hashlib.sha256(b).hexdigest()
def signature(p):
    with open(p,'rb') as f:
        start=f.read(64)
        if start[:2]!=b'MZ':return ''
        if len(start)<64:return 'MZ'
        pos=struct.unpack_from('<I',start,0x3c)[0]
        if pos<64:return 'MZ'
        f.seek(pos)
        sign=f.read(4)
        return 'PE' if sign==b'PE\0\0' else 'NE' if sign[:2]==b'NE' else 'MZ'
def parse(args):
    h,rows,size=args
    p=rows[0]
    kind=signature(p)
    if not kind and Path(p).suffix.lower() not in ('.x32','.x16','.xmo','.exe','.u32','.dll','.ocx','.icl','.vxd','.scr','.drv'):return
    data=Path(p).read_bytes()
    assert len(data)==size and hashbytes(data)==h,p
    out=dict(sha256=h,id=h[:16],size=size,path=p,paths=rows,kind=kind or 'other',magic=data[:16].hex())
    if kind!='PE':return out
    import pefile
    pe=pefile.PE(data=data,fast_load=True)
    opt=pe.OPTIONAL_HEADER
    sections=[];end=opt.SizeOfHeaders
    for s in pe.sections:
        name=s.Name.rstrip(b'\0').decode('latin1')
        a=s.PointerToRawData;b=a+s.SizeOfRawData
        part=data[a:b]
        end=max(end,b)
        if len(part)!=s.SizeOfRawData:
            out.setdefault('truncated_sections',[]).append(dict(name=name,offset=a,expected=s.SizeOfRawData,present=len(part)))
        sections.append(dict(name=name,rva=s.VirtualAddress,virtual_size=s.Misc_VirtualSize,offset=a,size=len(part),flags=s.Characteristics,sha256=hashbytes(part)))
    end=min(end,len(data))
    native=[{k:v for k,v in x.items() if k!='offset'} for x in sections if x['name']!='.rsrc' or x['flags']&0x20000000]
    code=[x for x in native if x['flags']&0x20000020]
    dirs={d.name.removeprefix('IMAGE_DIRECTORY_ENTRY_'):[d.VirtualAddress,d.Size] for d in opt.DATA_DIRECTORY if d.VirtualAddress or d.Size}
    mapping=dict(machine=pe.FILE_HEADER.Machine,base=opt.ImageBase,entry_rva=opt.AddressOfEntryPoint,subsystem=opt.Subsystem,characteristics=pe.FILE_HEADER.Characteristics,alignment=opt.SectionAlignment,sections=native,directories={k:v for k,v in dirs.items() if k not in ('RESOURCE','SECURITY')})
    out.update({k:v for k,v in mapping.items() if k!='sections'})
    out.update(sections=sections,directories=dirs,image_size=opt.SizeOfImage,overlay_offset=end,overlay_size=len(data)-end,overlay_sha256=hashbytes(data[end:]),overlay_signature=data[end:end+24].hex(),code_bytes=sum(r['size'] for r in code),mapped_sha256=hashbytes(json.dumps(mapping,sort_keys=True).encode()),code_sha256=hashbytes(json.dumps(code,sort_keys=True).encode()))
    pe.close()
    return out
def main():
    INDEX.mkdir(exist_ok=True,parents=True)
    lookup=collections.defaultdict(list);sizes={};paths={}
    for path,h,n in files():
        if path in paths:assert paths[path]==h;continue
        paths[path]=h;lookup[h].append(path)
        assert sizes.setdefault(h,n)==n
    print('paths',len(paths),'digests',len(lookup),flush=True)
    todo=[];deferred=[]
    for h,v in lookup.items():
        dest=todo if any(Path(x).suffix.lower() in ('.x32','.x16','.xmo','.exe','.u32','.dll','.ocx','.icl','.vxd','.scr','.drv') for x in v) else deferred
        dest.append((h,v,sizes[h]))
    rows=[]
    for batch in (todo,deferred):
        with cf.ThreadPoolExecutor(5) as pool:
            rows.extend(x for x in pool.map(parse,batch) if x)
        save(INDEX/'native-inventory.json',rows)
        unique={};members=collections.defaultdict(list)
        for row in rows:
            if row['kind']!='PE' or not row['code_bytes']:continue
            key=row['mapped_sha256']
            unique.setdefault(key,row)
            members[key].append(row['sha256'])
        representatives=[]
        for key,row in unique.items():
            entry={k:row[k] for k in ('path','sha256','id','mapped_sha256','code_sha256','machine','entry_rva','base','code_bytes')}
            entry['equivalent_native_images']=members[key]
            representatives.append(entry)
        assert len({r['id'] for r in representatives})==len(representatives)
        save(INDEX/'pe-representatives.json',representatives)
        print('native',collections.Counter(x['kind'] for x in rows),'mapped',len(unique),'distinct code',len(set(x['code_sha256'] for x in representatives)),flush=True)
    save(INDEX/'native-counts.json',dict(paths=len(paths),digests=len(lookup),unique_bytes=sum(sizes.values()),native_objects=len(rows),pe_representatives=len(unique),formats=collections.Counter(x['kind'] for x in rows)))
if __name__=='__main__':main()
