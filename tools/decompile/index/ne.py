"""Segment, map and statically decompile the 16-bit companion files independently of PE32."""
from catalog import *
import subprocess,shutil,csv,time
ROOT=INDEX.parent/'ne';LOG=Path('work/decompile/ne')
def inspect(r):
    path=Path(r['path']);data=path.read_bytes()
    assert hashbytes(data)==r['sha256']
    h=struct.unpack_from('<I',data,60)[0]
    assert data[h:h+2]==b'NE'
    word=lambda off:struct.unpack_from('<H',data,h+off)[0]
    shift=word(0x32) or 9
    sections=[];imports=[]
    for i in range(word(0x1c)):
        start,l,flags,mem=struct.unpack_from('<HHHH',data,h+word(0x22)+8*i)
        offset=start<<shift;n=(l or 65536) if start else 0
        part=data[offset:offset+n]
        sections.append(dict(segment=i+1,start=offset,size=n,present=len(part),flags=flags,allocation=(mem or 65536),kind='data' if flags&1 else 'code',sha256=hashbytes(part)))
    for i in range(word(0x1e)):
        off=h+word(0x2a)+word(word(0x28)+2*i)
        imports.append(data[off+1:off+1+data[off]].decode('cp1252','replace'))
    return dict(id=r['id'],path=r['path'],sha256=r['sha256'],entry=[word(0x16),word(0x14)],sections=sections,imports=imports,flags=word(0xc),type=data[h+0x36],code_bytes=sum(s['present'] for s in sections if s['kind']=='code'))
def process(d):
    k=d['id'];out=ROOT/k;log=LOG/(k+'.log')
    try:
        assert all(r['size']==r['present'] for r in d['sections']),k
        if not d['code_bytes']:return dict(id=k,result='no code segments')
        if not (out/'summary.json').is_file():
            assert not out.exists(),str(out)
            (out/'project').mkdir(exist_ok=False,parents=True)
            rel=lambda p:'/proc/self/cwd/'+str(p)
            cmd=['systemd-run','--user','--quiet','--collect','--wait','--unit=learningland-ne-'+k,'--working-directory='+os.getcwd(),
                 '-p','MemoryMax=3G','-p','MemorySwapMax=0','-p','StandardOutput=append:'+str(log.absolute()),'-p','StandardError=inherit',
                 '--setenv=GHIDRA_HEADLESS_MAXMEM=1900M','--setenv=GHIDRA_HEADLESS_JAVA_OPTIONS=-XX:ActiveProcessorCount=3',
                 shutil.which('ghidra-headless'),rel(out/'project'),k,'-import',rel(d['path']),'-max-cpu','3','-scriptPath',rel('tools/decompile/ghidra'),'-postScript','ExportModule.java',rel(out),'0','3']
            save(LOG/(k+'.json'),cmd)
            subprocess.run(cmd,check=True)
        proof=json.loads((out/'summary.json').read_bytes())
        assert 'REPORT: Import succeeded' in log.read_text(errors='replace') and 'x86:LE:16' in proof['language']
        with (out/'functions.csv').open() as f:funcs=list(csv.DictReader(f))
        assert len(funcs)==proof['functions']==proof['decompiled']+proof['assembly_only']
        assert len({r['address'] for r in funcs})==len(funcs)
        assert all((out/name).is_file() for name in ['decompiled.c','disassembly.asm','imports.csv','sections.csv','exports.csv'])
        state='review' if proof['assembly_only'] or not funcs else 'exported'
        return dict(id=k,sha256=d['sha256'],result=state,**proof)
    except Exception as e:
        return dict(id=k,result='error',reason=repr(e)[:360])
def main():
    LOG.mkdir(exist_ok=True,parents=True);ROOT.mkdir(exist_ok=True,parents=True)
    records=[inspect(r) for r in json.loads((INDEX/'native-inventory.json').read_bytes()) if r['kind']=='NE']
    save(ROOT/'segments.json',records)
    print('NE',len(records),'contain code',sum(bool(x['code_bytes']) for x in records),flush=True)
    results=[]
    with cf.ThreadPoolExecutor(2) as pool:
        for i,x in enumerate(pool.map(process,records)):
            results.append(x)
            save(ROOT/'coverage.json',results)
            print(i,x['id'],x['result'],x.get('functions'),x.get('reason','')[:94],flush=True)
    print(collections.Counter(x['result'] for x in results),flush=True)
if __name__=='__main__':main()
