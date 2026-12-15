"""Recover Authorware flowline pages, icon properties and symbol tables."""
from struct import Struct
from collections import Counter
from containers import load_tree, U16, U32, require

ROOT_FIELDS=Struct('<606H')
DIRECTORY=Struct('<257H')
PROPERTIES=Struct('<257I')
ICON=Struct('<I3H')
KINDS={0:'unused',1:'display',2:'motion',3:'erase',4:'interaction',5:'decision',
       6:'map',7:'wait',8:'calculation',9:'movie',10:'sound',12:'framework',13:'navigate',14:'plugin'}
ENCODINGS={'ru':'cp1251','el':'cp1253','pl':'cp1250'}


def language(t):
    return next((row['language'] for row in t['sources'] if row.get('language')),None)


def decode(b, codec):
    return b.decode(codec,errors='replace')


def string(pool,pos,codec):
    if not pos or not pool:
        return ''
    end=pool.find(b'\x00',pos)
    return decode(pool[pos:end if end>=0 else None],codec)


def fields(b):
    pos=0
    while pos+2<=len(b):
        tag=U16.unpack_from(b,pos)[0]
        if not tag:
            break
        size=U16.unpack_from(b,pos+2)[0]
        require(pos+4+size<=len(b),'property overrun',pos,len(b),tag,size)
        yield tag,pos+4,b[pos+4:pos+4+size]
        pos+=4+size+(size&1)


def page(records, ident, fmt, typ):
    record_type,b=records[ident]
    require(record_type==typ,'unexpected page',ident,record_type,typ)
    offsets=fmt.unpack_from(b)
    require(offsets[0]==fmt.size and offsets[-1]<=len(b),
            'invalid page boundaries',ident,typ,offsets[0],offsets[-1],len(b))
    return b,offsets


def filename_reference(b,codec):
    if len(b)<16:
        return []
    p=16+U32.unpack_from(b,8)[0]
    parts=[]
    while p+4<=len(b):
        size=U32.unpack_from(b,p)[0]
        if not size or p+4+size>len(b):
            break
        parts.append(decode(b[p+4:p+4+size].rstrip(b'\x00'),codec))
        p+=4+size
    return parts


class Project:
    def __init__(self,t):
        self.info=t
        self.digest=t['sha256']
        self.records=load_tree(self.digest)
        self.lang=language(t)
        self.codec=ENCODINGS.get(self.lang,'cp1252')
        self.root=ROOT_FIELDS.unpack(self.records[1][1])
        self.pages=[self.root[i:i+4] for i in range(94,94+4*(self.root[0]//256),4)]
        self.captions=self.data(2)
        self.named=self.data(9)
        self.attribute=self.data(4)
        self.variables=self.names(10)
        self.imports=self.names(17)
        self.library_paths=self.filenames(36)
        self.module_paths=self.filenames(16)
        self.problems=Counter()
        self.missing=[]

    def data(self,key):
        return self.records.get(self.root[key],(None,b''))[1]

    def names(self,key):
        return {k:decode(b.partition(b'\x00')[0],self.codec) for k,_,b in fields(self.data(key))}

    def filenames(self,key):
        return {k:filename_reference(b,self.codec) for k,_,b in fields(self.data(key))}

    def author_paths(self,key):
        names={}
        for k,_,b in fields(self.data(key)):
            if len(b)>=16 and (size:=U32.unpack_from(b,8)[0]):
                require(size+16<=len(b),'invalid absolute path size',key,k,size,len(b))
                names[k]=decode(b[12:12+size].rstrip(b'\x00'),self.codec)
        return names

    def icons(self):
        for j,(hr,pr,ar,br) in enumerate(self.pages):
            if hr not in self.records:
                self.missing.append([j,hr,'directory'])
                continue
            head,hoff=page(self.records,hr,DIRECTORY,36)
            if pr not in self.records:
                self.missing.append([j,pr,'properties'])
                body,boff=b'',(0,)*257
            else:
                body,boff=page(self.records,pr,PROPERTIES,37)
            for i in range(256):
                n=j*256+i
                header=head[hoff[i]:hoff[i+1]]
                row=body[boff[i]:boff[i+1]]
                word,parent,nxt,child=ICON.unpack_from(header)
                kind=word>>28
                if kind==0 and row in (b'',b'\x00\x00'):
                    continue
                pos=(word&0x000fffff) | ((word&0xc00000)>>2)
                if self.captions and pos and (pos>=len(self.captions) or self.captions[pos-1]):
                    self.problems['caption boundary']+=1
                title=string(self.captions,pos,self.codec)
                word4=U32.unpack_from(self.attribute,n*4)[0] if n*4+4<=len(self.attribute) else 0
                alias=string(self.named,word4>>8,self.codec) if self.named else ''
                if kind not in KINDS:
                    self.problems[f'kind {kind}']+=1
                yield n,kind,parent,nxt,child,title,alias,header,row,hr,hoff[i],pr,boff[i],word4

