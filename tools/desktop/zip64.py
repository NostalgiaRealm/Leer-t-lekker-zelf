#!/usr/bin/env python3
"""Build a self-contained ZIP64, keeping compressed packs byte-identical.

A precomputed CRC and aligned stored records let Linux clone the heavy part
of each pack into each archive on CoW filesystems. Other filesystems copy.
"""
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import stat
import struct
import zipfile
import zlib

PACK='.llp'
BLOCK=4*1024*1024


def fingerprint(file):
    sha=hashlib.sha256()
    crc=0
    with file.open('rb') as f:
        while chunk:=f.read(BLOCK):
            sha.update(chunk)
            crc=zlib.crc32(chunk,crc)
    return sha.hexdigest(),crc


def check_stage(root, manifest):
    source=root/'runtime'
    expected=manifest['files']
    files={p.relative_to(source).as_posix() for p in source.rglob('*') if not p.is_dir()}
    if files!=set(expected):
        raise ValueError(f'Stage members differ: {sorted(files ^ set(expected))[:4]}')
    def check(name):
        file=source/name
        info=expected[name]
        if file.is_symlink() or not file.is_file() or file.stat().st_size!=info['size']:
            raise ValueError(f'Bad stage member {name}')
        digest,crc=fingerprint(file)
        if digest!=info['sha256']:
            raise ValueError(f'Mismatched stage member {name}')
        return name,crc
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        crcs=dict(pool.map(check,sorted(files)))
    return {k:v for k,v in crcs.items() if k.endswith(PACK)}


def copy_data(source,destination,n):
    """Use aligned copy_file_range when available, retaining a bounded fallback."""
    copied=0
    if hasattr(os,'copy_file_range'):
        target=n-n%4096
        source.seek(source.tell())
        destination.flush()
        while copied<target:
            try:
                written=os.copy_file_range(source.fileno(),destination.fileno(),
                                           min(512*1024*1024,target-copied))
            except OSError:
                break
            if not written:
                break
            copied+=written
    while copied<n:
        data=source.read(min(BLOCK,n-copied))
        if not data:
            raise EOFError('Short stored file')
        destination.write(data)
        copied+=len(data)


def add_pack(z,path,name,crc):
    size=path.stat().st_size
    entry=zipfile.ZipInfo(name)
    entry.create_system=3
    entry.external_attr=(stat.S_IFREG|0o644)<<16
    entry.compress_type=zipfile.ZIP_STORED
    entry.file_size=entry.compress_size=size
    entry.CRC=crc
    entry.header_offset=z.start_dir
    padding=(-(entry.header_offset+len(entry.FileHeader())+4))%4096
    entry.extra=struct.pack('<HH',0x6c6c,padding)+bytes(padding)
    # Use stdlib ZIP headers and the standard central directory, with a known
    # stored payload. No data descriptors or proprietary compression format.
    z.fp.seek(entry.header_offset)
    z.fp.write(entry.FileHeader())
    start=z.fp.tell()
    if start%4096 or name in z.NameToInfo:
        raise ValueError('Unaligned or duplicate pack '+name)
    with path.open('rb',buffering=0) as f:
        copy_data(f,z.fp,size)
    if z.fp.tell()!=start+size:
        raise ValueError('Stored pack length mismatch '+name)
    z.start_dir=z.fp.tell()
    z.filelist.append(entry)
    z.NameToInfo[name]=entry


def package(source,target,archive,cache):
    crcs=json.loads(cache.read_bytes())
    members=[]
    base=source.parent if target.startswith('mac-') else source
    for p in sorted(source.rglob('*')):
        name=p.relative_to(base).as_posix()
        if target.startswith('linux-'):
            name=archive.stem+'/'+name
        members.append((p,name))
    paths=set()
    temp=archive.with_suffix('.zip.part')
    if archive.exists():
        raise FileExistsError('Refusing to overwrite an existing verified archive: '+str(archive))
    with temp.open('wb',buffering=0) as stream:
        with zipfile.ZipFile(stream,mode='w',compression=zipfile.ZIP_DEFLATED,
                             compresslevel=2,allowZip64=True) as z:
            for path,name in members:
                if path.is_symlink():
                    link=os.readlink(path)
                    if os.path.isabs(link) or not path.resolve().is_relative_to(source.resolve()):
                        raise ValueError('Invalid packaged link '+name)
                    info=zipfile.ZipInfo(name)
                    info.create_system=3
                    info.external_attr=(stat.S_IFLNK|0o777)<<16
                    z.writestr(info,link.encode('utf-8'))
                elif path.is_dir():
                    z.write(path,name)
                elif name.endswith(PACK):
                    _,key=name.rsplit('/runtime/',1)
                    if key not in crcs or key in paths:
                        raise ValueError('Unexpected pack '+name)
                    add_pack(z,path,name,crcs[key])
                    paths.add(key)
                else:
                    z.write(path,name)
        if paths!=set(crcs):
            raise ValueError('Missing stored media packs')
    temp.replace(archive)
    print(f'{archive.name}: {archive.stat().st_size:,} bytes, {len(paths)} stored packs',flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage',type=Path)
    parser.add_argument('cache',type=Path)
    parser.add_argument('--target')
    parser.add_argument('--source',type=Path)
    parser.add_argument('--archive',type=Path)
    args=parser.parse_args()
    if args.target:
        package(args.source,args.target,args.archive,args.cache)
    else:
        manifest=json.loads((args.stage/'runtime.json').read_bytes())
        crcs=check_stage(args.stage,manifest)
        if not crcs:
            raise ValueError('No bundled media packs')
        print('Stage SHA-256 verified, saved CRCs for',len(crcs),'packs',flush=True)
        args.cache.write_text(json.dumps(crcs,sort_keys=True)+'\n')


if __name__=='__main__':
    main()
