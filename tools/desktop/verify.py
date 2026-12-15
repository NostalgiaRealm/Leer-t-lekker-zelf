#!/usr/bin/env python3
"""Verify complete runtime data in the actual desktop archives, including the shell."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import stat
import struct
import subprocess
import sys
import tempfile
import zipfile

from extract import check_entries, unpack

TOOLS=Path(__file__).resolve().parent
ROOT=TOOLS.parents[1]
VERSION=json.loads((ROOT/'package.json').read_bytes())['version']
DEST=Path(os.environ.get('LEARNING_LAND_STAGE') or ROOT/'work/release'/VERSION).resolve()
STAGE=json.loads((DEST/'runtime.json').read_bytes())
if os.environ.get('LEARNING_LAND_STAGE'):
    VERSION=STAGE['version']
PKG=DEST/'packages'
TARGETS=['win-x64','linux-x64','mac-x64','mac-arm64']


def sha(file):
    with file.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def verify_shell(data):
    _,header,_,length=struct.unpack_from('<4I',data)
    root=json.loads(data[16:16+length])['files']
    assert sorted(root)==['package.json','shell']
    assert sorted(root['shell']['files'])==['main.mjs','preload.cjs']
    def read(record):
        start=8+header+int(record['offset'])
        return data[start:start+record['size']]
    assert json.loads(read(root['package.json']))['version']==VERSION
    assert read(root['shell']['files']['main.mjs'])==(TOOLS/'shell/main.mjs').read_bytes()
    assert read(root['shell']['files']['preload.cjs'])==(TOOLS/'shell/preload.cjs').read_bytes()


def identity(path):
    s=path.stat()
    return [s.st_dev,s.st_ino,s.st_size,s.st_ctime_ns,s.st_mtime_ns,sha(DEST/'runtime.json')]


def inventory(archive,prefix):
    """Check each advertised release against its packaged files and compiled modules."""
    def read(name):
        return json.loads(archive.read(prefix+name))
    catalog=read('content/catalog.json')
    rows=catalog['releases']
    assert catalog['bundled'] and len(rows)==len(catalog['compiled'])==STAGE['profiles']
    assert [row['id'] for row in rows]==catalog['compiled']==list(range(len(rows)))
    groups={}
    mappings={}
    volumes={}
    paths=0
    for row in rows:
        number=row['id']
        profile=read(f'content/{number}.json')
        meta=read(f'recomp/{number}/game.meta.json')
        assert meta['release']==number and profile['launchable']
        assert meta['modules'][0]['sha256']==profile['player_sha256']
        for field in ('id','language','issue','launchable','player_sha256'):
            assert profile[field]==row[field],(number,field)
        group=groups.setdefault(row['language'],{'ids':[],'issues':set()})
        group['ids'].append(number)
        group['issues'].add(row['issue'])
        assert row['files']==len(profile['files'])
        paths+=row['files']
        for slot,(digest,length) in profile['packs'].items():
            assert volumes.setdefault(slot,(digest,length))==(digest,length)
            key='content/packs/'+digest+'.llp'
            assert STAGE['files'][key]=={'sha256':digest,'size':length}
            assert archive.getinfo(prefix+key).file_size==length
        for file in profile['files']:
            assert ('packed' in file) != ('shared' in file)
            if 'shared' in file:
                blocks=file['shared']
                assert len(blocks)%4==0 and all(type(v) is int for v in blocks)
                raw=0
                for i in range(0,len(blocks),4):
                    slot,begin,length,decoded=blocks[i:i+4]
                    assert 6<=length<=132096 and 1<=decoded<=131072
                    assert 0<=begin<=begin+length<=profile['packs'][str(slot)][1]
                    raw+=decoded
                assert raw==file['size']
                record=(file['size'],'shared',tuple(blocks))
            else:
                assert all(type(v) is int for v in file['packed'])
                slot,begin,*lengths=file['packed']
                assert len(lengths)==(file['size']+131071)//131072
                assert all(6<=size<=131072+1024 for size in lengths)
                assert 0<=begin<=begin+sum(lengths)<=profile['packs'][str(slot)][1]
                record=(file['size'],slot,begin,tuple(lengths))
            assert mappings.setdefault(file['sha256'],record)==record
        for mod in meta['modules']:
            for field in ('wasm','codeMap'):
                assert archive.getinfo(prefix+'recomp/'+mod[field]).file_size>0
    assert {int(x) for x in groups['nl']['issues']}==set(range(1,59))
    assert paths==STAGE['paths'] and len(volumes)==STAGE['packs'] and len(mappings)==STAGE['objects']
    return {'releases':len(rows),'paths':paths,'objects':len(mappings),
            'languages':{lang:{'releases':len(group['ids']),'issues':len(group['issues'])}
                         for lang,group in sorted(groups.items())}}



def verify(target,reuse=False):
    assert target in TARGETS
    name=f'Learning-Land-{VERSION}-{target}'
    linux=target=='linux-x64'
    mac=target.startswith('mac-')
    path=PKG/(name+'.zip')
    receipt=DEST/f'verified-{target}.json'
    before=identity(path)
    if reuse and receipt.exists():
        previous=json.loads(receipt.read_bytes())
        if before==previous['identity']:
            return previous['verified']
    prefix=name+'/resources/' if linux else 'Learning Land.app/Contents/Resources/' if mac else 'resources/'
    seen=set()
    packs=0
    if path.stat().st_size>=2**32:
        with path.open('rb') as stream:
            stream.seek(-98,2)
            trailer=stream.read()
            assert trailer[:4]==b'PK\x06\x06' and trailer[-42:-38]==b'PK\x06\x07','Missing ZIP64 directory'
    with ThreadPoolExecutor(max_workers=1) as pool, zipfile.ZipFile(path) as archive:
        download_hash=pool.submit(sha,path)
        check_entries(archive)
        if mac:
            key='Learning Land.app/Contents/MacOS/Learning Land'
            assert (archive.getinfo(key).external_attr>>16)&0o111
            assert any(stat.S_ISLNK(item.external_attr>>16) for item in archive.infolist())
            with archive.open(key) as exe:
                magic,cpu=struct.unpack('<II',exe.read(8))
                assert magic==0xfeedfacf and cpu==(0x0100000c if target=='mac-arm64' else 0x01000007)
        elif linux:
            key=name+'/learningland'
            assert (archive.getinfo(key).external_attr>>16)&0o111
            with archive.open(key) as exe:
                header=exe.read(64)
            assert header[:6]==b'\x7fELF\x02\x01' and header[18:20]==b'\x3e\x00'
        else:
            with archive.open('LearningLand.exe') as exe:
                header=exe.read(8192)
                assert header[:2]==b'MZ'
                pe=struct.unpack_from('<I',header,0x3c)[0]
                assert header[pe:pe+6]==b'PE\0\0\x64\x86'
        verify_shell(archive.read(prefix+'app.asar'))
        coverage=inventory(archive,prefix+'runtime/')
        for item in archive.infolist():
            if item.is_dir() or not item.filename.startswith(prefix+'runtime/'):
                continue
            k=item.filename[len(prefix+'runtime/'):]
            assert k not in seen and k in STAGE['files'],k
            assert item.file_size==STAGE['files'][k]['size'],k
            assert stat.S_ISREG(item.external_attr>>16),k
            if k.endswith('.llp'):
                assert item.compress_type==zipfile.ZIP_STORED
                packs+=1
            with archive.open(item) as f:
                assert hashlib.file_digest(f,'sha256').hexdigest()==STAGE['files'][k]['sha256'],k
            seen.add(k)
    assert packs and seen==set(STAGE['files'])
    result={'path':path.name,'size':path.stat().st_size,'sha256':download_hash.result(),
            'files':len(seen),'packs':packs,'coverage':coverage,'treeSha256':STAGE['treeSha256']}
    if mac:
        scratch=ROOT/os.environ.get('LEARNING_LAND_DESKTOP_WORK','work/oneclick/desktop')
        scratch.mkdir(exist_ok=True,parents=True)
        with tempfile.TemporaryDirectory(dir=scratch) as tmp:
            unpack(path,Path(tmp))
            bundle=Path(tmp)/'Learning Land.app'
            for script in ('verify-macos-signatures','verify-mac-resources'):
                report=json.loads(subprocess.check_output([sys.executable,'-B',str(TOOLS/(script+'.py')),
                                                          str(bundle),str(DEST/'runtime.json')]))
                (DEST/f'{script}-{target}.json').write_text(json.dumps(report,indent=2)+'\n')
        result['adHocSealChecks']=True
    assert before==identity(path),'Archive or stage changed during verification'
    receipt.write_text(json.dumps({'identity':before,'verified':result},indent=2)+'\n')
    print(name,result['sha256'],file=sys.stderr)
    return result


if __name__=='__main__':
    assert __debug__ and VERSION==STAGE['version']
    assert sha(TOOLS/'shell/main.mjs')==STAGE['shellSha256']
    assert sha(TOOLS/'shell/preload.cjs')==STAGE['preloadSha256']
    if sys.argv[1] in ('--manifest','--assemble'):
        entries=[verify(target,sys.argv[1]=='--assemble') for target in TARGETS]
        manifest={'version':VERSION,'revision':STAGE['revision'],'treeSha256':STAGE['treeSha256'],
                  'shellSha256':STAGE['shellSha256'],'preloadSha256':STAGE['preloadSha256'],'downloads':entries}
        (PKG/'release-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
        (PKG/'SHA256SUMS.txt').write_text(''.join(i['sha256']+'  '+i['path']+'\n' for i in entries))
    elif sys.argv[1]=='--locate':
        entry=verify(sys.argv[2],True)
        print(entry['sha256'])
        print(PKG/entry['path'])
    else:
        verify(sys.argv[1])
