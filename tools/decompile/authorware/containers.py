"""Read the actual Authorware 4–7 containers in the collection, including ALIB/PLIB.

The ACRS and PCRS directory layouts were checked against Sembiance/dexvert
a9fe8564 bin/vibeExtract/authorware/authorware.txt (Unlicense). Do not use
the names of its tentative record types to identify Authorware icons.
"""
from collections import Counter, defaultdict
from pathlib import Path
from struct import Struct, unpack_from
import gzip
import hashlib
import json
import re
import zlib

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'original-game-decompiled/authorware'
WORK = ROOT / 'work/authorware'
U16, U32 = Struct('<H'), Struct('<I')
HEADER = Struct('<4s4sIi16x8I')
FULL = Struct('<IHHIIHHIIh')
PACKED = Struct('<IIBB')
MAGIC = (b'ACRS', b'PCRS', b'ALIB', b'PLIB')


def require(condition, *problem):
    if not condition:
        raise ValueError(*problem)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def manifest():
    issues = json.loads((ROOT / 'docs/edition-inventory.json').read_bytes())['issues']
    paths = {}
    players = {}
    for number, row in enumerate(issues):
        paths[row['root']] = number
        if row.get('player'):
            players[row['player']] = number
    grouped = defaultdict(list)
    for index in ('dutch', 'edition'):
        with gzip.open(ROOT / f'docs/{index}-files.jsonl.gz') as source:
            for line in source:
                if not re.search(rb'\.(?:exe|a[0-9][lepr])"', line, re.I):
                    continue
                rec = json.loads(line)
                name = rec['path']
                if not re.search(r'\.(?:exe|a[0-9][lepr])$', name, re.I):
                    continue
                if index == 'edition':
                    if name.startswith('pt-collection/'):
                        name = 'Original/language-editions/' + name
                    elif 'parent' not in rec and name.startswith('archive.org/'):
                        name = 'work/loose/' + name[12:]
                    else:
                        name = 'work/editions/' + name
                require((ROOT / name).stat().st_size == rec['size'], 'source size', name)
                i = players.get(name)
                if i is None:
                    i = next((paths[p.as_posix()] for p in Path(name).parents if p.as_posix() in paths), None)
                info = {'path': name}
                if i is not None:
                    row = issues[i]
                    info.update({k: row[k] for k in ('language', 'region', 'issue', 'release', 'root')})
                    info['primary'] = name == row.get('player')
                    if info['primary']:
                        require(rec['sha256'] == row['player_sha256'], 'inventory SHA mismatch', name)
                grouped[rec['sha256']].append(info)
    found = {it['path'] for group in grouped.values() for it in group}
    require(not (players.keys() - found), 'missing players', sorted(players.keys() - found))
    return dict(sorted(grouped.items()))


def overlay(data):
    if data[:2] != b'MZ':
        return 0
    pe = U32.unpack_from(data, 0x3c)[0]
    if data[pe:pe+4] != b'PE\0\0':
        return None
    n = U16.unpack_from(data, pe + 6)[0]
    table = pe + 24 + U16.unpack_from(data, pe + 20)[0]
    end = U32.unpack_from(data, pe + 24 + 60)[0]
    for i in range(n):
        size, off = unpack_from('<II', data, table + i*40 + 16)
        if size:
            end = max(end, off + size)
    return end


def header(data):
    start = overlay(data)
    if start is None or data[start:start+4] not in MAGIC:
        return None
    magic, inv, encoder, flags, version, declared, aux28, tsize, n, table, aux38, aux3c = HEADER.unpack_from(data, start)
    require(inv == bytes(b ^ 255 for b in magic), 'complement')
    return dict(magic=magic.decode(), offset=start, encoder=encoder, flags=flags,
                version=version, declared=declared, aux28=aux28, table_bytes=tsize,
                count=n, table=table, aux38=aux38, aux3c=aux3c)



def directory(data, h):
    """Return id, type, absolute offset, packed bytes, unpacked bytes, zlib, extra words."""
    n, table = h['count'], h['table']
    fmt = PACKED if h['magic'].startswith('P') and h['flags'] != -7 else FULL
    h['record_size'] = fmt.size
    require(n * fmt.size <= h['table_bytes'], 'table capacity', n, h)
    require(table + n * fmt.size <= len(data), 'table truncated', n, h)
    rows = fmt.iter_unpack(data[table:table+n*fmt.size])
    if fmt is PACKED:
        rows = list(rows)
        positions = sorted({o for o, size, _, _ in rows if size} | {h['declared']})
        following = dict(zip(positions, positions[1:]))
        for ident, (offset, unpacked, typ, storage) in enumerate(rows, 1):
            require(storage in (2, 3) or not unpacked, 'storage', ident, storage)
            packed = following[offset] - offset if unpacked and storage == 3 else unpacked
            yield ident, typ, offset, packed, unpacked, int(storage == 3), []
    else:
        for ident, typ, flags, packed, unpacked, storage, second, aux, offset, last in rows:
            require(storage in (1, 2) or not unpacked, 'storage', ident, storage)
            yield ident, typ, offset, packed, unpacked, int(storage == 2), [flags, second, aux, last]


def read_record(data, row):
    ident, typ, off, size, wanted, compressed, *_ = row
    if not wanted and not size:
        return b''
    require(0 < size and off + size <= len(data), 'record outside source', ident, typ, off, size, len(data))
    packed = data[off:off+size]
    if compressed:
        require(wanted <= 256 * 1024**2, 'oversized record', ident, wanted)
        decoder = zlib.decompressobj()
        packed = decoder.decompress(packed, wanted + 1)
        require(decoder.eof and not decoder.unused_data, 'deflate boundary', ident, len(decoder.unused_data))
    require(len(packed) == wanted, 'size mismatch', ident, len(packed), wanted)
    return packed


def save(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    if path.suffix == '.gz':
        data = gzip.compress(data, compresslevel=5, mtime=0)
    tmp = path.with_suffix(path.suffix+'.tmp')
    tmp.write_bytes(data)
    tmp.replace(path)


def tree_path(digest):
    return WORK/'decoded'/f'{digest}.bin'


def load_tree(digest):
    """Read only non-image records, never executable code or Python pickles."""
    records = {}
    data = tree_path(digest).read_bytes()
    i = 0
    while i < len(data):
        ident, typ, length = unpack_from('<IHI', data, i)
        i += 10
        require(i + length <= len(data), 'cache truncated')
        records[ident] = (typ, data[i:i+length])
        i += length
    return records


def collect(item):
    digest, sources = item
    p = ROOT / sources[0]['path']
    from struct import pack
    data = p.read_bytes()
    require(sha(data) == digest, 'input digest mismatch', str(p))
    h = header(data)
    if not h:
        require(not any(src.get('primary') for src in sources), 'unsupported primary player', str(p))
        return {'sha256': digest, 'bytes': len(data), 'excluded': 'No Authorware PE overlay', 'sources': sources}
    rows, holes, signatures, errors = [], [], [], []
    rawtree = bytearray()
    types = Counter()
    coverage = [(h['offset'], h['offset']+106), (h['table'], h['table'] + h['table_bytes'])]
    flash = WORK/'flash'
    for row in directory(data,h):
        ident, typ, off, length, unpacked, compressed, extra = row
        try:
            raw = read_record(data, row)
        except (ValueError, zlib.error) as error:
            errors.append([ident, str(error)])
            rows.append([*row, None])
            continue
        if typ < 51 or typ in (57,58):
            rawtree.extend(pack('<IHI',ident,typ,len(raw)))
            rawtree.extend(raw)
        if length:
            coverage.append((off,off+length))
        types[typ] += 1
        rows.append([*row, sha(raw)])
        if any(tag in raw for tag in (b'FWS', b'CWS', b'ZWS', b'RIFX', b'XFIR')):
            for m in re.finditer(rb'(?:[FCZ]WS[\x01-\x30]|RIFX|XFIR)',raw):
                start = m.start()
                if len(raw)-start < 8:
                    continue
                tag = m.group()[:3]
                size = int.from_bytes(raw[start+4:start+8], 'big' if tag == b'RIF' else 'little')
                if not 16 <= size <= 100_000_000:
                    continue
                if tag == b'CWS' and raw[start+8:start+9] != b'x':
                    continue
                if tag == b'FWS' and len(raw)-start > 4096 and size > len(raw)-start:
                    continue
                if tag in (b'RIF',b'XFI') and raw[start+8:start+12] not in (b'MV93',b'39VM',b'FGDM',b'MDGF',b'APPL',b'LPPA'):
                    continue
                flash.mkdir(parents=True,exist_ok=True)
                name=sha(raw)
                (flash/f'{name}.bin').write_bytes(raw)
                signatures.append([ident,typ,start,m.group().hex(),size,name])
    cursor = h['offset']
    overlaps = []
    for a,b in sorted(coverage):
        if a > cursor:
            holes.append([cursor,a-cursor,sha(data[cursor:a])])
        if a < cursor:
            overlaps.append([a,min(cursor,b)-a])
        cursor=max(b,cursor)
    if cursor < len(data):
        holes.append([cursor,len(data)-cursor,sha(data[cursor:])])
    table_path=OUT/'records'/f'{digest}.json.gz'
    obj=dict(sha256=digest,bytes=len(data),header=h,
             payload_sha256=sha(data[h['offset']:]), table_sha256=sha(data[h['table']:h['table']+h['table_bytes']]),
             columns=['id','type','file_offset','stored','decoded','zlib','extra','sha256'],
             records=rows,unmapped=holes,overlap=overlaps,errors=errors)
    save(table_path,obj)
    cache=tree_path(digest)
    cache.parent.mkdir(parents=True,exist_ok=True)
    cache.write_bytes(rawtree)
    return dict(sha256=digest,bytes=len(data),header=h,decoded_bytes=sum(row[4] for row in rows if row[-1]),
                payload_sha256=obj['payload_sha256'], types=dict(types),unmapped_bytes=sum(x[1] for x in holes),
                overlaps=len(overlaps),signatures=signatures,errors=errors,sources=sources)


def guarded(item):
    try:
        return collect(item)
    except Exception as error:
        return {'sha256':item[0],'sources':item[1], 'fatal':repr(error)}


def main():
    import argparse
    from concurrent.futures import ProcessPoolExecutor
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs',type=int,default=4)
    args=parser.parse_args()
    files=manifest()
    save(WORK/'manifest.json',files)
    results=[]
    with ProcessPoolExecutor(args.jobs) as pool:
        for i,r in enumerate(pool.map(guarded,files.items()),1):
            if r.get('fatal') or r.get('errors'):
                print(r['sources'][0]['path'],r.get('fatal'),len(r.get('errors',[])),r.get('errors',[])[:2],flush=True)
            if i%50==0:
                print(i,'/',len(files),flush=True)
            results.append(r)
    save(OUT/'containers.json',results)
    print(Counter(r.get('header',{}).get('magic','excluded') for r in results))
    print('Fatal',sum('fatal' in r for r in results),'record errors',sum(len(r.get('errors',[])) for r in results))
    print('Signatures',sum(len(r.get('signatures',[])) for r in results))


if __name__ == '__main__':
    main()

