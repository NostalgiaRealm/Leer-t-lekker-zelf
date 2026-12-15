"""Reconstruct the native function descriptor arrays from literal x86 stores without executing inputs."""
from catalog import *
import capstone
from capstone.x86_const import *
PE=INDEX.parent/'pe'
def reconstruct(row,r,names):
    md=capstone.Cs(capstone.CS_ARCH_X86,capstone.CS_MODE_32);md.detail=True
    count=max(map(int,names))-31000+1
    if row['id']=='2fa45e13ea1a9311':count+=1 # last unnamed 11-byte descriptor
    stride=11 if count<300 else 15
    size=stride*count
    sec=next(s for s in r['sections'] if s['name']=='.text')
    origin=r['base']+sec['rva']
    with open(r['path'],'rb') as f:f.seek(sec['offset']);raw=f.read(sec['size'])
    pattern=(b'\x81\xec' if stride==11 else b'\xb8')+struct.pack('<I',(size+3)&~3)
    assert raw.count(pattern)==1,row['id']
    start=raw.index(pattern)
    i=start+(6 if stride==11 else 10)
    if stride==15:assert raw[start+5]==0xe8
    sp=0;slots={};writes={};registers={};calls=[];copied=False
    def read(o):
        if o.type==X86_OP_IMM:return o.imm
        if o.type==X86_OP_REG:
            name=md.reg_name(o.reg)
            key=next((k for k in registers if k==name or k[1:]==name or (name==k[1]+'l' and k in ('eax','ebx','ecx','edx'))),None)
            if key is not None:return registers[key]&((1<<(8*o.size))-1)
        return None
    for ins in md.disasm(raw[i:i+25000],origin+i):
        ops=ins.operands;mn=ins.mnemonic
        if mn=='push':
            if ops[0].type==X86_OP_IMM and ops[0].imm==size:copied=True
            sp-=4
        elif mn=='call':
            if copied:break
            calls.append(ins.address);continue
        elif mn=='mov':
            dst,src=ops;v=read(src)
            if dst.type==X86_OP_REG:
                k=ins.reg_name(dst.reg)
                if v is not None:registers[k]=v
                else:registers.pop(k,None)
            elif dst.type==X86_OP_MEM and dst.mem.base==X86_REG_ESP:
                assert not dst.mem.index
                index=sp+dst.mem.disp
                for pos in range(dst.size):
                    slots[index+pos]=None if v is None else (v>>(8*pos))&255
                    writes[index+pos]=ins.address
        elif mn=='xor' and ops[0].type==X86_OP_REG and ops[0].reg==ops[1].reg:
            registers[ins.reg_name(ops[0].reg)]=0
        elif mn=='lea' and ops[1].mem.base==X86_REG_ESP and sp+ops[1].mem.disp==0:continue
        else:raise ValueError((row['id'],hex(ins.address),ins.mnemonic,ins.op_str))
    assert copied and len(slots)>=size,(row['id'],len(slots),size,len(writes))
    descriptors=[]
    for j in range(count):
        p=stride*j;key=str(j+31000);fields=[slots.get(k) for k in range(p,p+stride)]
        def number(a,b):return int.from_bytes(bytes(fields[a:b]),'little') if None not in fields[a:b] else None
        target=number(0,4)
        assert not target or origin<=target<origin+len(raw),(row['id'],j,target)
        descriptors.append(dict(token=int(key),name=names.get(key),handler=target,handler_write_va=writes[p],flags=fields[4:7],argument_data_va=number(7,11),extra=number(11,15) if stride==15 else None,unknown_bytes=[k for k,b in enumerate(fields) if b is None]))
    return dict(player=row['id'],initializer_va=origin+start,entry_size=stride,entries=descriptors,other_calls=calls)
def run():
    tables=json.loads((PE/'builtins.json').read_bytes())
    allrows={x['id']:x for x in json.loads((INDEX/'native-inventory.json').read_bytes())}
    outputs=[];links={};errors=[]
    for row in json.loads((INDEX/'pe-batch.json').read_bytes()):
        if row['sha256'] not in tables:continue
        names=tables[row['sha256']]
        for x in row['members']:
            assert names==tables[x['sha256']]
            links[x['sha256']]=row['id']
        try:report=reconstruct(row,allrows[row['id']],names)
        except Exception as e:
            errors.append((row['id'],repr(e)));continue
        print(row['id'],len(report['entries']),sum(bool(t['unknown_bytes']) for t in report['entries']),flush=True)
        outputs.append(report)
    print(errors,flush=True)
    save(PE/'native-functions.json',dict(inputs=links,definitions=outputs,errors=errors))
if __name__=='__main__':run()
