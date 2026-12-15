"""Decode RT_STRING with resource IDs and locate the native Authorware builtin name tables."""
from catalog import *
import struct,itertools
PE=INDEX.parent/'pe'
def strings(r):
    table=json.load(gzip.open(PE/'tables'/(r['id']+'.json.gz')))
    allstrings=collections.defaultdict(dict)
    with open(r['path'],'rb') as f:
        for m in table['resources']:
            t=m['path']
            if t[0]!=6 or len(t)!=3 or not isinstance(t[1],int) or m['size']!=m['present']:continue
            f.seek(m['file_offset']);b=f.read(m['size'])
            assert hashbytes(b)==m['sha256']
            off=0
            for j in range(16):
                n=struct.unpack_from('<H',b,off)[0]*2
                off+=2
                assert off+n<=len(b),(r['path'],t,off,n,len(b))
                s=b[off:off+n].decode('utf-16le',errors='replace')
                off+=n
                if s:allstrings[t[2]][16*(t[1]-1)+j]=s
    return allstrings
def main():
    players={};variables={};resources={};links={};bases=collections.Counter()
    for r in json.loads((INDEX/'native-inventory.json').read_bytes()):
        if r['kind']!='PE':continue
        try:strings_by_lang=strings(r)
        except (AssertionError,struct.error) as error:
            if r['code_bytes']:raise
            print('nonstandard packed string resource',r['id'],str(error)[-77:])
            links[r['sha256']]=None
            continue
        digest=hashbytes(json.dumps(strings_by_lang,sort_keys=True).encode())
        resources.setdefault(digest,strings_by_lang)
        links[r['sha256']]=digest
        if not r['overlay_signature'].startswith('50435253'):continue
        for lang,d in strings_by_lang.items():
            found=[i for i,v in d.items() if v.lower()=='abs' and d.get(i+1,'').lower()=='int' and d.get(i+2,'').lower()=='atan']
            if not found:continue
            assert len(found)==1
            base=found[0];end=base+(243 if base==112 else 387)
            vbase={112:624,8816:9840}[base]
            vlimit={112:206,8816:245}[base]
            namesvar={i+8193-vbase:d[i] for i in range(vbase,vbase+vlimit) if i in d}
            assert namesvar[0x20bc]=='IconID' and namesvar[0x20bd]=='IconTitle' and namesvar[0x2038]=='SystemSeconds'
            variables[r['sha256']]=namesvar
            names={i+31000-base:d[i] for i in range(base,end) if i in d}
            required={0x7924:'SubStr',0x792d:'CharCount',0x794e:'Eval',0x7955:'ReadExtFile',0x796c:'AppendExtFile',0x79c0:'MediaPlay'}
            assert all(names.get(i,'').lower()==v.lower() for i,v in required.items()),(r['id'],base,len(names),[(i,names.get(i)) for i in required])
            bases[base,len(names),names.get(31330),d.get(end)]+=1
            players[r['sha256']]=names
    print(len(players),len(resources),bases,flush=True)
    save(PE/'string-resources.json',dict(inputs=links,resources=resources))
    assert len(players)==355
    save(PE/'builtins.json',players)
    save(PE/'system-variables.json',variables)
if __name__=='__main__':main()
