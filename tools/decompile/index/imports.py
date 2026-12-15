"""Verify every RVA in ordinary PE import directories against the file, including sparse name tables."""
from catalog import *
import struct,itertools
D=INDEX.parent/'pe'
def check(r):
    data=Path(r['path']).read_bytes()
    assert hashbytes(data)==r['sha256']
    def pos(rva):
        for s in r['sections']:
            offset=rva-s['rva']
            if 0<=offset<s['size']:return s['offset']+offset
        raise ValueError(f'Unmapped {rva:x}')
    def name(rva):
        i=pos(rva)
        return data[i:data.index(b'\x00',i)].decode('latin1')
    def rd(fmt,rva):return struct.unpack_from('<'+fmt,data,pos(rva))
    t=json.load(gzip.open(D/'tables'/(r['id']+'.json.gz')))
    directory=r['directories'].get('IMPORT')
    raw=[];issues=[];advertised=0
    if directory:
        try:
            for n in range(512):
                ilt,stamp,chain,dll,iat=rd('5I',directory[0]+n*20)
                if (ilt,stamp,chain,dll,iat)==(0,0,0,0,0):break
                advertised+=1
                dllname=name(dll)
                rows=[]
                for idx in range(65536):
                    thunk=rd('I',(ilt or iat)+idx*4)[0]
                    if not thunk:break
                    slot=r['base']+iat+idx*4
                    if thunk&0x80000000:rows.append([slot,None,thunk&65535,None])
                    else:rows.append([slot,name(thunk+2),None,rd('H',thunk)[0]])
                else:raise ValueError('thunk count')
                raw.append([dllname,rows])
            else:raise ValueError('directory count')
        except (ValueError,struct.error) as ex:issues.append(str(ex))
    a={row[0]:[dll,*row[1:3]] for dll,rows in raw for row in rows}
    b={row[0]:[dll,*row[1:3]] for dll,rows in t['IMPORT'] for row in rows}
    diff=[[k,a.get(k),b.get(k)] for k in sorted(a.keys()|b.keys()) if a.get(k)!=b.get(k)]
    return dict(image=r['id'],size=directory[1] if directory else None,descriptors=advertised,slots=sum(len(rows) for name,rows in raw),pefile=sum(len(rows) for name,rows in t['IMPORT']),differences=diff,issues=issues,delay=len(t['DELAY_IMPORT']),warnings=len(t['warnings']))
def main():
    rows=[r for r in json.loads((INDEX/'native-inventory.json').read_bytes()) if r['kind']=='PE']
    with cf.ProcessPoolExecutor(5) as pool:out=list(pool.map(check,rows))
    save(D/'import-audit.json',out)
    print(len(out),sum(x['slots'] for x in out),sum(x['pefile'] for x in out),sum(len(x['differences']) for x in out),sum(x['delay'] for x in out),sum(bool(x['issues']) for x in out))
    print([(x['image'],x['differences'][:1],x['issues']) for x in out if x['differences'] or x['issues']][:5])
if __name__=='__main__':main()
