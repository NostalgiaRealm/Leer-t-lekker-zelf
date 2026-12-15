"""Static Authorware expression decoder. Offsets in a property start at its length word."""
import json
from collections import Counter, defaultdict
from struct import Struct, unpack_from
from containers import OUT, require
from project import decode, U16

HEADER=Struct('<3H')
PAIR=Struct('<HH')
OPS={
    0:'end',1:'float64',2:'string',3:'integer',7:'long',8:'load',
    9:'ref',11:'unary',12:'binary',13:'compare',14:'call',15:'comparison-end',
    16:'short-and',17:'short-or',18:'branch-false',19:'jump',20:'discard',
    21:'load-at',22:'symbol',23:'path',24:'symbol',25:'list',26:'property-list',
    27:'append',28:'add-property',29:'index',30:'store-index',31:'ref-at',
    32:'assign',33:'iterate',35:'stack-copy'
}
BINARY={3:'*',4:'/',5:'+',6:'-',35:'^'}
COMPARE={7:'=',8:'>',9:'<',10:'<=',11:'>=',12:'<>'}
UNARY={6:'-',15:'not '}
SOURCES={1:'(',2:')',**BINARY,**COMPARE,13:' and ',14:' or ',15:'not ',16:' := ',
         20:'FALSE',21:'TRUE',23:'\n',36:'Test',38:', ',40:'TRUE',41:'FALSE',42:'if',43:'then',44:'else',
         45:'end',46:'repeat',47:'while',48:'exit',49:'next',50:'with',51:'to',53:'[',54:']'}


def quote(s):
    return json.dumps(s,ensure_ascii=False)


def dictionary(files):
    """The PE reader is independent. Use an exact player, or an invariant by generation."""
    players={t['sha256']:t for t in files if t.get('header',{}).get('magic')=='PCRS'}
    result={}
    for filename in ['builtins','system-variables']:
        source=json.loads((OUT.parent/'pe'/f'{filename}.json').read_text())
        by_generation=defaultdict(list)
        for digest,t in players.items():
            hdr=t['header']
            generation=(hdr['version'],hdr['flags'])
            local={int(k):name for k,name in source[digest].items()}
            by_generation[generation].append(local)
            result.setdefault(digest,[]).append(local)
        for generation,tables in by_generation.items():
            # Never fill a resource absent from some members of a generation.
            consensus=set(tables[0].items())
            for table in tables[1:]:
                consensus.intersection_update(table.items())
            result.setdefault(generation,[]).append(dict(sorted(consensus)))
    return result


class Decoder:
    def __init__(self,project,dicts):
        self.p=project
        h=project.info['header']
        source=project.digest if project.digest in dicts else (h['version'],h['flags'])
        self.builtins,self.system=dicts.get(source,({},{}) )
        self.label_source=source if source in dicts else None
        self.functions={}
        self.variables={}
        self.unknown=Counter()
        self.captions={}
        self.source_other=Counter()

    def function(self,ident):
        if ident not in self.functions:
            value=self.p.imports.get(ident) if ident<31000 else self.builtins.get(ident)
            if not value:
                self.unknown[f'function#{ident}']+=1
                value=f'function#{ident}'
            self.functions[ident]=value
        return self.functions[ident]

    def variable(self,data,offset):
        ident,mode,target=HEADER.unpack_from(data,offset)
        if ident not in self.variables:
            value=self.p.variables.get(ident) or self.system.get(ident)
            if ident==0x20b6:
                value=''
            elif not value:
                self.unknown[f'var#{ident}']+=1
                value=f'var#{ident}'
            self.variables[ident]=value
        result=self.variables[ident]
        if (mode or target) and ident in (0x2044,0x2063):
            result=self.system.get(0x20bc if ident==0x2044 else 0x20bd,result)
        if mode:
            result+=('@' if mode==1 else f'@mode{mode}')
        elif target:
            caption=self.captions.get(target)
            result+=f'@#{target}' + (f'({quote(caption)})' if caption else '')
        return result

    def source(self,s):
        """Expand editable token streams, keeping comments and reporting unknown tokens."""
        i=0
        parts=[]
        while i<len(s):
            b=s[i]
            i+=1
            if b==0:
                if i<len(s):
                    self.source_other['after-terminator']+=1
                    parts.append(f'<tail:{s[i:].hex()}>')
                break
            if b in (24,33):
                count=6 if b==24 else 2
                if i+count>=len(s) or s[i+count]!=b:
                    self.source_other['invalid-link']+=1
                    parts.append(f'<raw:{s[i-1:].hex()}>')
                    break
                parts.append(self.variable(s,i) if b==24 else self.function(U16.unpack_from(s,i)[0]))
                i+=count+1
            elif b in (17,18,19,25,28,29,34):
                j=s.find(bytes([b]),i)
                if j<0:
                    self.source_other['invalid-literal']+=1
                    parts.append(f'<raw:{s[i-1:].hex()}>')
                    break
                value=decode(s[i:j],self.p.codec)
                parts.append(quote(value) if b in (18,29) else '#' + value if b in (28,34) else value)
                i=j+1
            elif b in SOURCES:
                parts.append(SOURCES[b])
            else:
                self.source_other[str(b)]+=1
                parts.append(f'<token:{b}>')
        return ''.join(parts)

    def atom(self,code,op,arg):
        if op==1:
            return str(unpack_from('<d',code,arg)[0])
        if op==3:
            return str(arg)
        if op==7:
            return str(unpack_from('<i',code,arg)[0])
        if op in (2,22,23,24):
            end=code.find(b'\x00',arg)
            require(end!=-1,'unterminated constant',arg,len(code))
            value=decode(code[arg:end],self.p.codec)
            return '#'+value if op in (22,24) else quote(value)
        if op in (8,9,21,31):
            return self.variable(code,arg)
        if op==14:
            count,ident=PAIR.unpack_from(code,arg)
            return self.function(ident),count
        if op==11:
            return UNARY[arg]
        if op==12:
            return BINARY[arg]
        if op==13:
            return COMPARE[arg]
        if op==35:
            return arg if arg<32768 else arg-65536
        return arg

    def expression(self,data):
        size,pc,source=HEADER.unpack_from(data)
        end=source or size
        start=pc*4
        require(6<=start<end<=size<=len(data) and (end-start)%4==0,'bad expression',size,pc,source,len(data))
        instructions=list(PAIR.iter_unpack(data[start:end]))
        require(instructions[-1]==(0,0),'no end',size,pc)
        constants=data[:start]
        operands=[self.atom(constants,op,arg) for op,arg in instructions]
        text,style=render(instructions,operands)
        obj={'code':data.hex(),'pc':start,'end':end,'style':style,'text':text}
        if source:
            obj['tokens']=self.source(data[source:size])
        if size!=len(data):
            obj['trailing']=len(data)-size
        return obj,instructions


def render(ins,vals):
    """Lift postfix operands. Preserve difficult loops as branch-labelled stack assembly."""
    def lift(start,stop,depth=0,loop=None,comparison=None):
        # A localized S52 character mapping has more than 64 else-if arms.
        if depth>128:
            raise ValueError('depth')
        stack=[] if comparison is None else [comparison]
        lhs=None
        lines=[]
        i=start
        while i<stop:
            op,arg=ins[i]
            atom=vals[i]
            if op==0:
                if i!=len(ins)-1:
                    lines.append('end-expression')
            elif op in (1,2,3,7,8,9,22,23,24):
                stack.append(atom)
            elif op in (21,31):
                stack[-1]=atom+'('+stack[-1]+')'
            elif op in (11,):
                stack[-1]=atom+stack[-1]
            elif op in (12,13,32):
                b=stack.pop()
                a=stack.pop()
                if op==13:
                    lhs=a
                stack.append(f'{a} := {b}' if op==32 else f'({a} {atom} {b})')
            elif op==14:
                func,count=atom
                if count>len(stack):
                    raise ValueError('argc')
                args=stack[len(stack)-count:]
                del stack[len(stack)-count:]
                stack.append(func+'('+', '.join(args)+')')
            elif op==15:
                pass
            elif op in (16,17):
                if not i+1<arg<=stop:
                    raise ValueError('short circuit')
                # 004295f0 leaves the left side in place until opcode 15.
                shared=lhs if i>0 and ins[i-1][0]==13 else None
                right=lift(i+1,arg,depth+1,loop,shared)
                stack[-1]='('+stack[-1]+(' and ' if op==16 else ' or ')+right+')'
                i=arg-1
            elif op==18:
                if not i<arg<=stop:
                    raise ValueError('branch shape')
                condition=stack.pop()
                # If an inner loop ends at this same join, its back-edge
                # belongs to that loop, not to the current condition.
                if ins[arg-1][0]!=19 or i<ins[arg-1][1]<arg-1:
                    yes=lift(i+1,arg,depth+1,loop)
                    lines.append(f'if {condition} then {{ {yes} }}')
                    i=arg-1
                else:
                    end=ins[arg-1][1]
                    if loop and end in loop:
                        yes=lift(i+1,arg-1,depth+1,loop)
                        action='exit repeat' if end==loop[1] else 'next repeat'
                        lines.append(f'if {condition} then {{ {yes} {action} }}')
                        i=arg-1
                    elif start<=end<i:
                        yes=lift(i+1,arg-1,depth+1,(end,arg))
                        lines.append(f'while {condition} {{ {yes} }}')
                        i=arg-1
                    elif arg<=end<=stop:
                        yes=lift(i+1,arg-1,depth+1,loop)
                        no=lift(arg,end,depth+1,loop)
                        phrase=f'if {condition} then {{ {yes} }} else {{ {no} }}'
                        # The Test expression leaves one value at the join,
                        # while a statement block discards on both paths.
                        if arg>=2 and ins[arg-2][0] in (20,0,19):
                            lines.append(phrase)
                        else:
                            stack.append(phrase)
                        i=end-1
                    else:
                        raise ValueError('branch destination')
            elif op==19 and loop and arg in loop:
                lines.append('exit repeat' if arg==loop[1] else 'next repeat')
            elif op==20:
                lines.append(stack.pop())
            elif op in (25,26):
                stack.append('[]' if op==25 else '[:]')
            elif op in (27,28):
                value=stack.pop()
                if op==28:
                    value=stack.pop()+': '+value
                base=stack.pop()
                if not (base.startswith('[') and base.endswith(']')):
                    raise ValueError('list base')
                stack.append(('[' if base in ('[]','[:]') else base[:-1]+', ')+value+']')
            elif op in (29,30):
                value=stack.pop() if op==30 else ''
                index=stack.pop()
                stack[-1]+=f'[{index}]'+(' := '+value if op==30 else '')
            elif op==35 and (arg==1 or arg==2 and ins[i-3:i]!=[(3,0),(3,1),(12,5)]):
                # "repeat with i := n to limit" has a forward jump over the
                # increment, a bound test, a back-edge and a final discard.
                jump=next(j for j in range(i+1,stop) if ins[j][0]==19)
                assign=ins[jump][1]
                branch=next(j for j in range(assign+1,stop) if ins[j][0]==18)
                end=ins[branch][1]
                increment=([(35,1),(35,65535),(3,1),(12,5),(32,0)] if arg==1 else
                           [(35,2),(35,65534),(29,0),(3,1),(12,5),(30,0)])
                if (assign!=jump+len(increment) or end+arg>stop or ins[end-1]!=(19,jump+1)
                        or ins[jump+1:assign+1]!=increment
                        or ins[branch-2:branch]!=[(13,10),(15,0)]
                        or ins[end:end+arg]!=[(20,0)]*arg):
                    raise ValueError('loop pattern')
                start_value=lift(i+1,jump,depth+1)
                limit=lift(assign+1,branch-2,depth+1)
                body=lift(branch+1,end-1,depth+1,(jump+1,end))
                index=f'[{stack.pop()}]' if arg==2 else ''
                lines.append(f'repeat with {stack.pop()}{index} := {start_value} to {limit} {{ {body} }}')
                i=end+arg-1
            elif op==35 and arg==2:
                # Counter and lvalue survive across an item iteration.
                branch=next(j for j in range(i+1,stop) if ins[j][0]==18)
                end=ins[branch][1]
                if (ins[i-3:i]!=[(3,0),(3,1),(12,5)] or ins[branch-1]!=(33,0)
                        or ins[end-1:end+2]!=[(19,i-2),(20,0),(20,0)]):
                    raise ValueError('collection loop pattern')
                stack.pop()
                collection=lift(i+1,branch-1,depth+1)
                body=lift(branch+1,end-1,depth+1,(i-2,end))
                lines.append(f'repeat with {stack.pop()} in {collection} {{ {body} }}')
                i=end+1
            else:
                raise ValueError('preserve control flow')
            i+=1
        if len(stack)>1:
            raise ValueError('stack height')
        return '\n'.join(lines+stack)
    try:
        return lift(0,len(ins)),'expression'
    except (ValueError,IndexError,StopIteration):
        return assembly(ins,vals),'stack'


def assembly(ins,vals):
    lines=[]
    for i,((op,arg),atom) in enumerate(zip(ins,vals)):
        if op==14:
            name,argc=atom
            atom=f'{name}/{argc}'
        elif op in (16,17,18,19):
            atom=f'L{arg:04d}'
        elif op in (0,15,20,25,26,27,28,29,30,32,33):
            atom=''
        lines.append(f'L{i:04d} {OPS.get(op,"op"+str(op))} {atom}'.rstrip())
    return '\n'.join(lines)

