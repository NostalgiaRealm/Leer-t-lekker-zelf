"""Verify the type 28 caption hash cache with the Dutch issue 1 player routine at 0x4989c0."""
from collections import Counter
from functools import lru_cache
import gzip
import json
import zlib

from containers import ROOT, OUT, U16, U32, save, require, sha
from project import Project, DIRECTORY, page


@lru_cache(maxsize=None)
def lowercase_table(codec):
    # Simple case mapping. Contextual Unicode lowercase would turn a final
    # capital Greek sigma into ς instead of the observed σ (EL49 and EL50).
    return b''.join(bytes([n]).decode(codec,'surrogateescape').lower()
                    .encode(codec,'surrogateescape') for n in range(256))


@lru_cache(maxsize=131072)
def caption_hash(raw, codec):
    # 004bef80 single-byte path and CharLowerA. Leave undefined bytes as-is.
    if not raw:
        return 0
    lowered=raw[:408].translate(lowercase_table(codec))
    value=0
    for byte in lowered:
        # MOVSX CX,byte ptr [EAX] and SAR DX,0xe use signed operands.
        s16=value if value<32768 else value-65536
        s8=byte if byte<128 else byte-256
        value=(4*value+(s16>>14)+s8)&65535
    return value or 1


def from_slots(p):
    expected=[None]*p.root[0]
    for j,(hr,pr,ar,br) in enumerate(p.pages):
        if hr not in p.records:
            continue
        data,offsets=page(p.records,hr,DIRECTORY,36)
        for i,offset in enumerate(offsets[:-1]):
            word=U32.unpack_from(data,offset)[0]
            idx=(word&0x000fffff)|((word&0xc00000)>>2)
            raw=p.captions[idx:p.captions.index(b'\0',idx)] if idx and word>>28 else b''
            expected[j*256+i]=caption_hash(raw,p.codec)
    return expected


def partial(original, expected, p):
    # This is evidence from a truncated stream. Its missing suffix stays unknown.
    head=zlib.decompressobj().decompress(original,2*len(expected)+1)
    guesses=expected[:]
    stale=[]
    for i,(word,) in enumerate(U16.iter_unpack(head[:len(head)//2*2])):
        if expected[i]==word:
            continue
        # A vacated icon may retain an older cache entry. Require direct
        # decompression evidence and a matching caption elsewhere in the pool.
        matches=[]
        offset=8
        for item in p.captions[offset:].split(b'\0'):
            if item and caption_hash(item,p.codec)==word:
                matches.append(offset)
            offset+=len(item)+1
        if not expected[i] and len(matches)==1:
            guesses[i]=word
            stale.append([i,word,matches[0]])
    candidate=b''.join(U16.pack(v) for v in guesses)
    encoded=zlib.compress(candidate)
    return dict(inflated_prefix=len(head),matched_inflated_prefix=candidate.startswith(head),
                matched_stored_prefix=encoded.startswith(original),candidate_size=len(encoded),
                candidate_sha256=sha(candidate),stale_title_candidates=stale)


def analyze(t):
    p=Project(t)
    rid=p.root[28]
    result=dict(sha256=p.digest,record=rid,capacity=p.root[0])
    if not rid:
        return dict(**result,status='no table')
    raw=p.data(28)
    if raw and not any(raw):
        return dict(**result,status='empty table')
    expected=from_slots(p)
    result['status']='indexed'
    if not raw:
        index=json.loads(gzip.open(OUT/'records'/f'{p.digest}.json.gz').read())
        row=next(r for r in index['records'] if r[0]==rid)
        require(not row[-1] and row[1]==28 and row[5] and row[4]==2*len(expected),'type or size')
        data=(ROOT/t['sources'][0]['path']).read_bytes()
        require(sha(data)==p.digest,'source changed')
        start,stored=row[2:4]
        result.update(offset=start,stored=stored)
        # Limit the independent probe to the region preceding the next good record.
        stop=min(r[2] for r in index['records'] if r[2]>start and r[-1])
        inflator=zlib.decompressobj()
        try:
            raw=inflator.decompress(data[start:stop],row[4]+1)
        except zlib.error:
            raw=b''
        if not inflator.eof or len(raw)!=row[4]:
            result['status']='truncated'
            result.update(partial(data[start:start+stored],expected,p))
            return result
        n=stop-start-len(inflator.unused_data)
        result.update(status='overruns index',stream_sha256=sha(raw),stream_size=n,
                      overlaps=[r[0] for r in index['records'] if start<r[2]<start+n])
    require(len(raw)==len(expected)*2,'caption slots')
    result['mismatches']=[[i,word,v] for i,((word,),v) in enumerate(zip(U16.iter_unpack(raw),expected))
                          if v is not None and word!=v]
    result['checked']=sum(v is not None for v in expected)
    result['populated']=sum(bool(v) for v in expected)
    return result


def main():
    rows=[]
    for t in json.loads((OUT/'containers.json').read_text()):
        if t.get('header',{}).get('magic') in ('ACRS','PCRS'):
            rows.append(analyze(t))
    counts=Counter(r['status'] for r in rows)
    checks=sum(r['checked'] for r in rows if r['status']=='indexed')
    mismatches=sum(len(r['mismatches']) for r in rows if r['status']=='indexed')
    print(counts,'indexed slots',checks,'mismatches',mismatches)
    save(OUT/'title-hashes.json',dict(counts=counts,indexed_slots_checked=checks,
        indexed_mismatches=mismatches,mismatch_columns=['slot','stored','computed'],
        stale_columns=['slot','word','pool_offset'],carriers=rows))


if __name__=='__main__':
    main()
