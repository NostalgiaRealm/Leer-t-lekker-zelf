#!/usr/bin/env python3
"""Verify complete runtime data in the actual desktop archives, including the shell."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tarfile
import tempfile
import zipfile

TOOLS=Path(__file__).resolve().parent
ROOT=TOOLS.parents[1]
VERSION=json.loads((ROOT/'package.json').read_bytes())['version']
DEST=ROOT/'work/release'/VERSION
STAGE=json.loads((DEST/'runtime.json').read_bytes())
PKG=DEST/'packages'
TARGETS=['win-x64','linux-x64','mac-x64','mac-arm64']


def sha(file):
    with file.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def verify_shell(data):
    _,header,_,length=struct.unpack_from('<4I',data)
    root=json.loads(data[16:16+length])['files']
    assert sorted(root)==['package.json','shell']
    assert sorted(root['shell']['files'])==['main.mjs']
    def read(record):
        start=8+header+int(record['offset'])
        return data[start:start+record['size']]
    assert json.loads(read(root['package.json']))['version']==VERSION
    assert read(root['shell']['files']['main.mjs'])==(TOOLS/'shell/main.mjs').read_bytes()


def verify(target):
    assert target in TARGETS
    name=f'Learning-Land-{VERSION}-{target}'
    linux=target=='linux-x64'
    mac=target.startswith('mac-')
    path=PKG/(name+('.tar.gz' if linux else '.zip'))
    prefix=name+'/resources/' if linux else 'Learning Land.app/Contents/Resources/' if mac else 'resources/'
    seen=set()
    got_asar=False
    def check(p,f):
        nonlocal got_asar
        if p==prefix+'app.asar':
            verify_shell(f.read())
            got_asar=True
        if p.startswith(prefix+'runtime/'):
            k=p[len(prefix+'runtime/'):]
            assert k not in seen and k in STAGE['files'],k
            assert hashlib.file_digest(f,'sha256').hexdigest()==STAGE['files'][k]['sha256'],k
            seen.add(k)
    if linux:
        with tarfile.open(path,'r|gz') as archive:
            binary=False
            for entry in archive:
                if entry.name==name+'/learningland':
                    assert entry.mode & 0o111
                    with archive.extractfile(entry) as exe:
                        header=exe.read(64)
                    assert header[:6]==b'\x7fELF\x02\x01' and header[18:20]==b'\x3e\x00'
                    binary=True
                if entry.isfile() and entry.name.startswith(prefix):
                    with archive.extractfile(entry) as f:
                        check(entry.name,f)
            assert binary
    else:
        with zipfile.ZipFile(path) as archive:
            if mac:
                with archive.open('Learning Land.app/Contents/MacOS/Learning Land') as exe:
                    magic,cpu=struct.unpack('<II',exe.read(8))
                    assert magic==0xfeedfacf and cpu==(0x0100000c if target=='mac-arm64' else 0x01000007)
            else:
                with archive.open('LearningLand.exe') as exe:
                    header=exe.read(8192)
                    assert header[:2]==b'MZ'
                    pe=struct.unpack_from('<I',header,0x3c)[0]
                    assert header[pe:pe+6]==b'PE\0\0\x64\x86'
            for item in archive.infolist():
                if not item.is_dir() and item.filename.startswith(prefix):
                    with archive.open(item) as f:
                        check(item.filename,f)
    assert got_asar and seen==set(STAGE['files'])
    result={'path':path.name,'size':path.stat().st_size,'sha256':sha(path),
            'files':len(seen),'treeSha256':STAGE['treeSha256']}
    if mac:
        with tempfile.TemporaryDirectory(dir=DEST) as tmp:
            subprocess.run(['unzip','-qq',str(path),'-d',tmp],check=True)
            bundle=Path(tmp)/'Learning Land.app'
            for script in ('verify-macos-signatures','verify-mac-resources'):
                report=json.loads(subprocess.check_output([sys.executable,str(TOOLS/(script+'.py')),
                                                          str(bundle),str(len(seen))]))
                (DEST/f'{script}-{target}.json').write_text(json.dumps(report,indent=2)+'\n')
        result['adHocSealChecks']=True
    print(name,result['sha256'])
    return result


if __name__=='__main__':
    assert __debug__ and VERSION==STAGE['version']
    assert sha(TOOLS/'shell/main.mjs')==STAGE['shellSha256']
    if sys.argv[1]=='--manifest':
        entries=[verify(target) for target in TARGETS]
        manifest={'version':VERSION,'revision':STAGE['revision'],'treeSha256':STAGE['treeSha256'],
                  'shellSha256':sha(TOOLS/'shell/main.mjs'),'downloads':entries}
        (PKG/'release-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
        (PKG/'SHA256SUMS.txt').write_text(''.join(i['sha256']+'  '+i['path']+'\n' for i in entries))
    else:
        verify(sys.argv[1])
