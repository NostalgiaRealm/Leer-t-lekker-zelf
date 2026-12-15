"""Static Authorware display lists, frame directories and grouped sound resources.

PIG command sizes, bitmap references and animated-image/PCM layouts were checked
against Sembiance/dexvert a9fe8564 bin/vibeExtract/authorware (Unlicense).
No rendering, installed fonts or game execution required.
"""
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from struct import unpack_from, Struct
from containers import ROOT, OUT, U16, U32, save, sha, require, read_record
import argparse
import gzip
import json
import traceback

SIZES={
    0x01:2,0x02:2,0x06:8,0x0a:10,0x0e:8,0x21:2,0x22:2,0x23:6,0x26:8,0x2a:10,0x2e:8,
    0x40:2,0x41:2,0x42:2,0x43:2,0x48:4,0x49:2,0x50:4,0x51:4,
    0x71:10,0x75:10,0x7d:10,0x81:14,0x89:18
}
VARIABLE={0x54,0x56,0x60,0x65,0x8d,0x98,0x9a}
FRAME=Struct('<H4hHHIIHII')
FRAME_FIELDS=['flags','left','top','right','bottom','palette','chunk','offset',
              'size','mask_chunk','mask_offset','mask_size']


def image_info(data):
    if data.startswith(b'\x89PNG\r\n\x1a\n') and len(data)>=29 and data[12:16]==b'IHDR':
        return ['PNG',*unpack_from('>2I2B',data,16)]
    if data[:6] in (b'GIF87a',b'GIF89a') and len(data)>=10:
        return ['GIF',*unpack_from('<HH',data,6)]
    if data.startswith(b'8BPS') and len(data)>=26:
        channels,h,w,bits,color=unpack_from('>HIIHH',data,12)
        return ['PSD',w,h,bits,color,channels]
    if data.startswith(b'\xff\xd8\xff'):
        pos=2
        while pos+9<=len(data) and data[pos]==255:
            marker=data[pos+1]
            if marker in (0xc0,0xc1,0xc2,0xc3):
                bits,h,w=unpack_from('>BHH',data,pos+4)
                return ['JPEG',w,h,bits]
            size=unpack_from('>H',data,pos+2)[0]
            if size<2 or marker==0xda:
                break
            pos+=2+size
        return ['JPEG signature']
    if data.startswith(b'BM') and len(data)>=30:
        return ['BMP',*unpack_from('<ii',data,18),U16.unpack_from(data,28)[0]]
    return ['other',data[:8].hex()]


def load(t):
    digest=t['sha256']
    raw=(ROOT/t['sources'][0]['path']).read_bytes()
    require(sha(raw)==digest,'modified carrier',digest)
    records=json.loads(gzip.open(OUT/'records'/f'{digest}.json.gz').read())
    project=json.loads(gzip.open(OUT/'projects'/f'{digest}.json.gz').read())
    return raw,{r[0]:r for r in records['records']},project


def decode_record(raw,row):
    data=read_record(raw,row)
    require(sha(data)==row[-1], 'unverified record',row[0])
    return data


def pig(raw,rid,rows,codec,counts,warnings,used):
    if len(raw)<42 or raw[2:6]!=b'PIG\0' or raw[10:14]!=b'001\0':
        warnings.append(['picture header',rid])
        return {}
    order='>' if U32.unpack_from(raw,14)[0]>65535 else '<'
    count,declared=unpack_from(order+'II',raw,14)
    def rect(b,start):
        coords=unpack_from(order+'4h',b,start)
        return list(coords) if order=='<' else [coords[1],coords[0],coords[3],coords[2]]
    info=dict(format=raw[6:9].decode('ascii','replace'),endian=order,bounds=rect(raw,26),
              second_bounds=rect(raw,34),count=count,declared=declared,commands=[])
    commands=info['commands']
    pos=42
    for _ in range(max(count-1,0)):
        if pos+2>len(raw):
            warnings.append(['picture command truncated',rid,pos])
            break
        tag=unpack_from(order+'H',raw,pos)[0]
        size=SIZES.get(tag)
        if tag in VARIABLE and pos+6<=len(raw):
            size=unpack_from(order+'I',raw,pos+2)[0]
        if not size or size<(6 if tag in VARIABLE else 2) or pos+size>len(raw):
            warnings.append(['picture command boundary',rid,pos,tag,size])
            break
        rec=raw[pos:pos+size]
        fields=[]
        ref=0
        if tag==0x60 and size>=30:
            ref=unpack_from(order+'I',rec,10)[0]
            fields=[ref,rect(rec,14),rect(rec,22)]
        elif tag==0x9a and size>=86:
            mode=unpack_from(order+'H',rec,82)[0]
            counts[f'import_mode_{mode}']+=1
            if mode==2 and size>=368:
                ref=unpack_from(order+'H',rec,size-4)[0]
            fields=[mode,ref,rect(rec,6)]
            if mode==6 and size>=372:
                n=unpack_from(order+'I',rec,368)[0]
                if n<=size-372:
                    fields.extend([pos+372,n,sha(rec[372:372+n]),image_info(rec[372:372+n])])
                    counts['inline_media']+=1
        elif tag==0x65 and size>=98:
            fields=[rect(rec,10),rect(rec,18)]
        elif tag==0x98 and size>=56:
            size_text=unpack_from(order+'I',rec,52)[0]
            start=size-size_text-(size_text&1)
            if start>=56:
                text=rec[start:start+size_text].decode(codec,'replace')
                fields=[rect(rec,6),pos+start,text]
                counts['text_runs']+=1
            else:
                warnings.append(['text boundary',rid,pos,size_text])
        elif tag in (0x71,0x75,0x7d,0x81,0x89):
            fields=[rect(rec,2),rec[10:].hex()]
        elif tag in (0x06,0x0e,0x26,0x2e):
            fields=[rec[2:5].hex()]
        elif size<=18:
            fields=[rec[2:].hex()]
        if ref:
            if ref in rows and rows[ref][1] in (53,59,62):
                counts['image_links']+=1
                used.add(ref)
            else:
                warnings.append(['image link',rid,pos,ref,rows[ref][1] if ref in rows else None])
        commands.append([tag,pos,size,fields])
        pos+=size
    info['end']=pos
    counts['commands']+=len(commands)
    counts['pictures']+=1
    return info


def animation(raw,refs,rows,icon,counts,warnings,used):
    if len(raw)<48:
        warnings.append(['animation header',icon])
        return {}
    n,npal,stride,offset,info,second,colors=unpack_from('<IHH4I',raw)
    if n>10000 or offset!=48 or info!=48+n*32 or info+40>len(raw):
        warnings.append(['animation directory',icon,n,offset,info])
        return {}
    width,height=unpack_from('<ii',raw,info+4)
    frames=list(FRAME.iter_unpack(raw[offset:info]))
    for j,f in enumerate(frames):
        for slot in (6,9):
            chunk,pos,size=f[slot:slot+3]
            if not chunk and not size:
                continue
            if 2<=chunk<=len(refs):
                key=refs[chunk-1]
                row=rows.get(key)
                if row and row[1]==56 and row[-1] and pos+size<=row[4]:
                    counts['frame_ranges']+=1
                    used.add(key)
                    continue
            warnings.append(['frame range',icon,j,slot,chunk,pos,size])
    counts['animations']+=1
    counts['frame_rows']+=n
    return dict(width=width,height=height,palettes=npal,palette_stride=stride,palette_offset=colors,
                loop=bool(frames and frames[-1][0]&16),frames=frames)


def sound(data,typ,codec):
    if typ==54 and len(data) in (48,50):
        byte_rate=U32.unpack_from(data,len(data)-10)[0]
        alignment=U16.unpack_from(data,len(data)-12)[0]
        return dict(codec='PCM descriptor',bytes=U32.unpack_from(data,6)[0],channels=data[24],
                    bits=data[26],rate=byte_rate//alignment if alignment else None)
    if data[:4]==b'RIFF' and data[8:12]==b'WAVE' and data[12:16]==b'fmt ' and len(data)>=36:
        fmt,channels,rate,byte_rate,align,bits=unpack_from('<HHIIHH',data,20)
        return dict(codec='RIFF/WAVE',format=fmt,channels=channels,rate=rate,bits=bits,bytes=U32.unpack_from(data,4)[0]+8)
    if data[:3]==b'ID3' or (len(data)>1 and data[0]==255 and data[1]&224==224):
        return dict(codec='MPEG signature')
    return dict(codec='other',prefix=data[:8].hex())


def process(t):
    raw,rows,q=load(t)
    codec=q['encoding']
    counts=Counter()
    warnings=[]
    pictures={}
    animations={}
    sounds={}
    bitmap={}
    images={}
    used=set()
    media_lists=[]
    for icon in q['icons']:
        if icon[14]:
            used.add(icon[14])
        for tag,off,n,v in icon[12]:
            if tag==35:
                owner,mode,refs=v
                if refs:
                    media_lists.append((icon[0],icon[1],owner,mode,refs))
    for rid,row in rows.items():
        typ=row[1]
        if typ not in (52,62,53,57) or not row[-1]:
            continue
        data=decode_record(raw,row)
        if typ==52:
            pictures[rid]=pig(data,rid,rows,codec,counts,warnings,used)
        elif typ==57:
            # A separate media descriptor uses property 2 for its references.
            if len(data)>=12 and data[:2]==b'\x02\x00':
                length=U16.unpack_from(data,2)[0]
                refs=[k for k, in U32.iter_unpack(data[12:4+length])]
                if refs:
                    media_lists.append((-rid,10,0,0,refs))
        else:
            start=14 if data[:2]==b'BM' else 0
            if len(data)>=start+40 and U32.unpack_from(data,start)[0] in (40,52,56,108,124):
                w,h,planes,bits,encoding=unpack_from('<iiHHI',data,start+4)
                bitmap[rid]=[w,h,bits,encoding,start]
                counts['bitmap_headers']+=1
            else:
                images[rid]=image_info(data)
                counts['image_'+images[rid][0]]+=1
    for icon,kind,owner,flags,refs in media_lists:
        first=refs[0]
        types={rows[k][1] if k in rows and rows[k][-1] else None for k in refs}
        if first not in rows or not rows[first][-1]:
            warnings.append(['media head',icon,first])
            continue
        head=rows[first][1]
        if kind==9 and head==51:
            if first not in animations:
                desc=decode_record(raw,rows[first])
                animations[first]=animation(desc,refs,rows,icon,counts,warnings,used)
                animations[first].update(icon=icon,chunks=refs)
            used.add(first)
        elif kind==10 and ((head==54 and types<={54,55}) or (head==60 and types=={60})):
            info=sound(decode_record(raw,rows[first]),head,codec)
            total=sum(rows[k][4] for k in refs[int(head==54):])
            info.update(total=total,first=first,parts=len(refs))
            if icon<0:
                info['chunks']=refs
            if info.get('bytes',0)>total:
                warnings.append(['audio bytes',icon,first,info['bytes'],total])
            counts[info['codec']]+=1
            sounds[icon]=info
            used.update(refs)
        else:
            warnings.append(['chunk types',icon,head,sorted(t for t in types if t is not None),owner,flags])
    for w in warnings:
        if w[0]=='image link' and w[1] not in used:
            w[0]='image link without direct scene owner'
        if w[0]=='audio bytes' and w[3]==w[4]+1:
            w[0]='one-byte audio shortfall'
        if w[0]=='chunk types' and w[1]!=w[4]:
            w[0]='chunk types with alternate owner'
    missing=Counter(row[1] for key,row in rows.items() if row[1]>=51 and row[-1] and key not in used)
    save(OUT/'media'/f'{t["sha256"]}.json.gz',dict(
        sha256=t['sha256'],frame_fields=FRAME_FIELDS,command_fields=['tag','offset','size','operands'],
        pictures=pictures,animations=animations,sounds=sounds,bitmaps=bitmap,images=images,
        not_linked=[k for k,row in rows.items() if row[1]>=51 and row[-1] and k not in used],warnings=warnings))
    return dict(sha256=t['sha256'],counts=dict(counts),warnings=dict(Counter(w[0] for w in warnings)),not_linked=dict(missing))


def guarded(t):
    try:
        return process(t)
    except Exception:
        return dict(sha256=t['sha256'],fatal=traceback.format_exc())


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs',type=int,default=5)
    parser.add_argument('--select')
    args=parser.parse_args()
    files=[t for t in json.loads((OUT/'containers.json').read_text()) if 'header' in t]
    if args.select:
        files=[t for t in files if t['sha256'].startswith(args.select)]
    require(files,'no files')
    results=[]
    with ProcessPoolExecutor(args.jobs) as pool:
        for i,row in enumerate(pool.map(guarded,files),1):
            if 'fatal' in row:
                print(row,flush=True)
            if i%50==0:
                print(i,'/',len(files),flush=True)
            results.append(row)
    require(not any('fatal' in r for r in results),'failed media directories')
    summary={k:dict(sum((Counter(r[k]) for r in results),Counter())) for k in ('counts','warnings','not_linked')}
    print(summary)
    if not args.select:
        save(OUT/'media-stats.json',summary)
        save(OUT/'media-report.json.gz',results)


if __name__=='__main__':
    main()

