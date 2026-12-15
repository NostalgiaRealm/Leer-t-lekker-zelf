"""Read the address-labelled recovery. Raw data is exported only to work/authorware/."""
import argparse
import gzip
import json
from struct import iter_unpack
import wave
from bytecode import Decoder, assembly, dictionary
from containers import WORK, OUT, require
from media import load, decode_record
from project import KINDS, Project
from sites import REGISTER


def preorder(ids,root):
    stack=[(root,0)]
    visited=set()
    while stack:
        i,depth=stack.pop()
        if not i or i in visited or i not in ids:
            continue
        visited.add(i)
        row=ids[i]
        yield i,depth
        if depth:
            stack.append((row[3],depth))
        for child in (row[17],row[4],row[16]):
            stack.append((child,depth+1))


def unpack(t,args):
    raw,records,q=load(t)
    folder=WORK/'extracted'/t['sha256']
    folder.mkdir(exist_ok=True,parents=True)
    if args.record is not None:
        key=args.record
        data=decode_record(raw,records[key])
        target=folder/f'record-{key}.bin'
        target.write_bytes(data)
    else:
        key=args.sound
        record=json.loads(gzip.open(OUT/'media'/f'{t["sha256"]}.json.gz').read())
        info=record['sounds'][str(key)]
        if key<0:
            refs=info['chunks']
        else:
            icon=next(row for row in q['icons'] if row[0]==key)
            refs=next(value[2] for tag,off,n,value in icon[12] if tag==35 and value[2][0]==info['first'])
        pcm=info['codec']=='PCM descriptor'
        wave_file=info['codec']=='RIFF/WAVE'
        data=b''.join(decode_record(raw,records[k]) for k in refs[int(pcm):])
        require(len(data)==info['total'],'chunk total')
        if pcm:
            require(info['bytes']<=len(data),'short PCM stream')
            target=folder/f'icon-{key}.wav'
            with wave.open(str(target),'wb') as f:
                f.setnchannels(info['channels'])
                f.setframerate(info['rate'])
                f.setsampwidth(info['bits']//8)
                f.writeframes(data[:info['bytes']])
        else:
            target=folder/(f'icon-{key}.wav' if wave_file else f'icon-{key}.bin')
            target.write_bytes(data)
    print(target.relative_to(WORK.parent.parent),target.stat().st_size,'bytes')


def show(files,t,args):
    q=json.loads(gzip.open(OUT/'projects'/f'{t["sha256"]}.json.gz').read())
    ids={row[0]:row for row in q['icons']}
    decoder=None
    if args.bytecode:
        p=Project(t)
        decoder=Decoder(p,dictionary(files))
        decoder.captions={i:row[5] or row[6] for i,row in ids.items()}
    if args.icon is not None:
        selected=[(args.icon,0)]
    elif args.flow is not None:
        selected=preorder(ids,args.flow)
    else:
        print(t['sha256'],t['header']['magic'],t['sources'][0]['path'])
        print(len(ids),'icon slots,',len(q['expressions']),'distinct expressions')
        print('roots',q['roots'])
        return
    for i,depth in selected:
        row=ids[i]
        header,body,*_=q['pages'][i//256]
        prefix='  '*depth
        title=row[5] or row[6]
        print(f'{prefix}#{i} {KINDS.get(row[1],row[1])} {title!r}  [{header}+0x{row[9]:x}]')
        print(f'{prefix}  parent={row[2]} next={row[3]} first={row[4]} '
              f'framework={row[16]},{row[17]} navigate={row[15]} media={row[14]} link={row[13]}')
        for tag,off,length,value in row[12]:
            pos=row[10]+off
            address=f'{body}+0x{pos:x}'
            if not 1000<=tag<3000:
                if args.properties:
                    print(f'{prefix}  [{address}] field {tag} ({length} bytes) {value!r}')
                continue
            e=q['expressions'][value]
            label=f'{prefix}  [{address}] field {tag}, expression {value}, '
            print(f'{label}instructions {body}+0x{pos+e["pc"]:x}..0x{pos+e["end"]:x}')
            if REGISTER.search(e['text']) or REGISTER.search(e.get('tokens','')):
                print(prefix+'    [registration-related expression withheld from terminal]')
                continue
            for line in e['text'].splitlines():
                print(prefix+'    '+line)
            if args.tokens and 'tokens' in e:
                for line in e['tokens'].splitlines():
                    print(prefix+'    tokens | '+line)
            if args.bytecode:
                raw=bytes.fromhex(e['code'])
                ops=list(iter_unpack('<HH',raw[e['pc']:e['end']]))
                vals=[decoder.atom(raw[:e['pc']],op,arg) for op,arg in ops]
                for index,(line,(op,arg)) in enumerate(zip(assembly(ops,vals).split('\n'),ops,strict=True)):
                    print(f'{prefix}    {body}+0x{pos+e["pc"]+index*4:04x} {op:04x} {arg:04x} {line}')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sha256',help='Unique carrier SHA-256 prefix from containers.json')
    how=parser.add_mutually_exclusive_group()
    how.add_argument('--icon',type=int)
    how.add_argument('--flow',type=int,metavar='ROOT')
    how.add_argument('--record',type=int)
    how.add_argument('--sound',type=int,metavar='ICON')
    parser.add_argument('--bytecode',action='store_true')
    parser.add_argument('--tokens',action='store_true')
    parser.add_argument('--properties',action='store_true')
    args=parser.parse_args()
    files=json.loads((OUT/'containers.json').read_text())
    matches=[t for t in files if t.get('header') and t['sha256'].startswith(args.sha256.lower())]
    if len(matches)!=1:
        parser.error(f'{len(matches)} matching carriers')
    if args.record is not None or args.sound is not None:
        unpack(matches[0],args)
    else:
        show(files,matches[0],args)


if __name__=='__main__':
    main()

