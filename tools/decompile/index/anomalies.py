"""Reconcile misleading extensions and independent import-table disagreements."""
from catalog import *
D=INDEX.parent
def main():
    lookup={x['id']:x for x in json.load(open(INDEX/'native-inventory.json'))}
    audit=json.load(open(D/'pe/import-audit.json'))
    assert not any(z['issues'] for z in audit)
    extra=[]
    for q in audit:
        if q['image']=='bd515ee1c12401ba':continue
        for address,raw,lib in q['differences']:
            assert raw and lib and raw[0]==lib[0] and raw[1] is None and raw[2]==lib[2] and lib[1]
            extra.append([q['image'],address,raw[2],lib[1]])
    findings=dict(inferred_names=extra,reconciled={})
    def read(h):
        r=lookup[h]
        buf=Path(r['path']).read_bytes()
        assert hashbytes(buf)==r['sha256']
        return buf
    bad='bd515ee1c12401ba'
    clean='11b4650f290b4e7a'
    a=read(bad);b=read(clean)
    assert a[:0x8800]==b[:0x8800] and len(a)==len(b) and not any(a[0x8800:]) and any(b[0x8800:])
    findings['reconciled'][bad]=dict(known_good=clean,zero_offset=0x8800,zero_length=len(a)-0x8800,matches_before=0x8800,complete_es24_releases=[37,68,100,125],description='Spanish issue 24 distribution 395. Import names and relocations lost in the tail. The entire code section agrees.')
    for h in ('681209dbb4934b6a','d6e042910c55ba94'):
        a=read(h);reserved,kind,n=struct.unpack_from('<HHH',a)
        assert not reserved and kind==1
        images=[]
        for i in range(n):
            size,offset=struct.unpack_from('<II',a,6+16*i+8)
            assert offset+size<=len(a)
            images.append(dict(offset=offset,bytes=size,sha256=hashbytes(a[offset:offset+size])))
        findings['reconciled'][h]=dict(type='ICO',images=images)
    for h in ('319179af1c817f8c','0c610bb00de8cefc'):
        a=read(h)
        findings['reconciled'][h]=dict(type='Damaged NRG member, no DOS or PE header',leading_zero_bytes=len(a)-len(a.lstrip(b'\x00')),size=len(a))
    h='229407a0cc24b749'
    disc=Path('Original/language-editions/archive.org/leertlekkerzelf54/LLZ_54.iso')
    data=disc.read_bytes()
    base=Path(lookup[h]['path']).parent
    audio=base/'Audio'
    sectors={}
    for p in sorted(audio.iterdir()):
        if not p.is_file():continue
        raw=p.read_bytes()
        for i in range(0,len(raw),2048):
            sectors.setdefault(raw[i:i+2048].ljust(2048,b'\0'),[]).append((p.name,i))
    findings['reconciled'][h]=result=dict(iso_sha256=hashbytes(data),type='Duplicate audio sectors in two additional directory members',extents=[])
    for p,first,snd in [(base/'setup.exe',60459008,371023872),(base/'Autorun.inf',311296,371021824)]:
        raw=p.read_bytes()
        assert data[first:first+len(raw)]==data[snd:snd+len(raw)]==raw
        refs=[]
        for i in range(0,len(raw),2048):
            sector=data[snd+i:snd+i+2048]
            if len(raw)<2048:
                assert (audio/'YCD_3240.wav').read_bytes()[286720:286720+len(raw)]==raw
                refs.append('YCD_3240.wav')
            else:
                assert sector in sectors
                refs.append(sectors[sector][0][0])
        result['extents'].append(dict(file=p.name,size=len(raw),sha256=hashbytes(raw),original_offset=first,identical_audio_offset=snd,sectors=len(refs),matching_audio=sorted(set(refs))))
    save(D/'pe/anomalies.json',findings)
    print(len(extra),'ordinal labels',len(findings['reconciled']),'follow-ups',[(k['file'],k['sectors']) for k in result['extents']])
if __name__=='__main__':main()
