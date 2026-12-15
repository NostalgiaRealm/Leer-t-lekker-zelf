"""Static PE32 loader, resource and relocation evidence. No guest program execution."""
from catalog import *
import subprocess,pefile,io,itertools
PE=INDEX.parent/'pe'
def text(b):return b.decode('latin1') if isinstance(b,bytes) else b
def compress(path,buf):
    tmp=path.with_suffix('.tmp')
    with tmp.open('wb') as stream,gzip.GzipFile(fileobj=stream,mode='wb',mtime=0,filename='',compresslevel=5) as z:z.write(buf)
    tmp.replace(path)
def resource_list(pe,data):
    if not hasattr(pe,'DIRECTORY_ENTRY_RESOURCE'):return []
    def visit(directory,prefix):
        for entry in directory.entries:
            path=prefix+[str(entry.name) if entry.name is not None else entry.id]
            if hasattr(entry,'directory'):yield from visit(entry.directory,path)
            elif hasattr(entry,'data'):
                r=entry.data.struct
                pos=pe.get_offset_from_rva(r.OffsetToData)
                chunk=data[pos:pos+r.Size]
                yield dict(path=path,codepage=r.CodePage,rva=r.OffsetToData,file_offset=pos,size=r.Size,present=len(chunk),sha256=hashbytes(chunk))
    return list(visit(pe.DIRECTORY_ENTRY_RESOURCE,[]))
def inspect(r):
    path=Path(r['path'])
    data=path.read_bytes()
    assert hashbytes(data)==r['sha256']
    pe=pefile.PE(data=data,fast_load=True)
    pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY['IMAGE_DIRECTORY_ENTRY_'+x] for x in ('IMPORT','DELAY_IMPORT','EXPORT','RESOURCE','BASERELOC','TLS')])
    tables={};entry=r['base']+r['entry_rva']
    for group in ('IMPORT','DELAY_IMPORT'):
        tables[group]=[[text(d.dll),[[i.address,text(i.name),i.ordinal,i.hint] for i in d.imports]] for d in getattr(pe,'DIRECTORY_ENTRY_'+group,[])]
    exports=getattr(pe,'DIRECTORY_ENTRY_EXPORT',None)
    tables['exports']=[dict(ordinal=i.ordinal,name=text(i.name),rva=i.address,forwarder=text(i.forwarder)) for i in exports.symbols] if exports else []
    resources=resource_list(pe,data)
    tables['resources']=resources
    reloc=[[i.type,i.rva] for block in getattr(pe,'DIRECTORY_ENTRY_BASERELOC',[]) for i in block.entries]
    tables['relocations']=reloc
    if hasattr(pe,'DIRECTORY_ENTRY_TLS'):tables['tls']=dict(pe.DIRECTORY_ENTRY_TLS.struct.__dict__.get('dummy',{})) | {k:getattr(pe.DIRECTORY_ENTRY_TLS.struct,k) for k in ('StartAddressOfRawData','EndAddressOfRawData','AddressOfIndex','AddressOfCallBacks','SizeOfZeroFill','Characteristics')}
    tables.update(sha256=r['sha256'],entry=entry,image_base=r['base'],entry_section=next((x['name'] for x in r['sections'] if x['rva']<=r['entry_rva']<x['rva']+max(x['size'],x['virtual_size'])),None),warnings=pe.get_warnings())
    pe.close()
    payload=json.dumps(tables,ensure_ascii=True,separators=(',',':')).encode()
    file=PE/'tables'/(r['id']+'.json.gz');compress(file,payload)
    assert gzip.open(file).read()==payload
    return dict(id=r['id'],sha256=r['sha256'],entry=entry,entry_section=tables['entry_section'],imports=sum(len(x[1]) for x in tables['IMPORT']),delay_imports=sum(len(x[1]) for x in tables['DELAY_IMPORT']),exports=len(tables['exports']),resources=len(resources),incomplete_resources=sum(1 for x in resources if x['present']!=x['size']),relocations=len(reloc),warnings=tables['warnings'],table_sha256=hashbytes(payload))
def disasm(r):
    cmd=['objdump','-D','-z','-M','intel','--insn-width=16']
    for s in r['sections']:
        if s['size'] and (s['flags']&0x20000020 or s['rva']<=r['entry_rva']<s['rva']+s['size'] or s['name'] in ('.text','CODE')):cmd+=['-j',s['name']]
    res=subprocess.run(cmd+['--',r['path']],capture_output=True,env={**os.environ,'LC_ALL':'C'})
    assert res.returncode==0 and b'Disassembly of section' in res.stdout,(r['id'],res.stderr[:213])
    p=PE/'linear'/(r['id']+'.asm.gz')
    compress(p,res.stdout)
    assert gzip.open(p).read()==res.stdout
    return dict(id=r['id'],path=r['path'],section_names=[cmd[i+1] for i,k in enumerate(cmd) if k=='-j'],sha256_uncompressed=hashbytes(res.stdout),bytes=len(res.stdout),diagnostics=res.stderr.decode('latin1')[:500])
def main():
    allrows=json.loads((INDEX/'native-inventory.json').read_bytes());d={r['id']:r for r in allrows if r['kind']=='PE'}
    batch=json.loads((INDEX/'pe-batch.json').read_bytes())
    for directory in ['tables','linear']:(PE/directory).mkdir(exist_ok=True,parents=True)
    with cf.ProcessPoolExecutor(4) as pool:
        asm=list(pool.map(disasm,[d[x['id']] for x in batch]))
        save(PE/'linear.json',asm)
        print('linear disassemblies',len(asm),flush=True)
        tables=[]
        for i,k in enumerate(pool.map(inspect,d.values()),1):
            tables.append(k)
            if i%80==0:print('tables',i,flush=True)
    save(PE/'tables.json',tables)
    print('PEs',len(tables),'resources',sum(x['resources'] for x in tables),'imports',sum(x['imports'] for x in tables),'incomplete resource entries',sum(x['incomplete_resources'] for x in tables),flush=True)
if __name__=='__main__':main()
