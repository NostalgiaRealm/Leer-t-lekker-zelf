#!/usr/bin/env python3
"""Extract a verified local desktop artifact for isolated tests, preserving modes and links."""
from pathlib import Path, PurePosixPath
import os
import stat
import struct
import subprocess
import sys
import zipfile
from zip64 import copy_data


def check_entries(archive):
    names=set()
    links=set()
    for entry in archive.infolist():
        name=entry.filename
        path=PurePosixPath(name)
        if path.is_absolute() or '..' in path.parts or '\\' in name or path in names:
            raise ValueError('Unsafe or duplicate path '+name)
        if stat.S_ISLNK(entry.external_attr>>16):
            link=archive.read(entry).decode('utf-8')
            if os.path.isabs(link) or os.path.normpath(path.parent/link).startswith('..'):
                raise ValueError('Unsafe link '+name)
            links.add(path)
        names.add(path)
    if any(parent in links for p in names for parent in p.parents):
        raise ValueError('Member inside a symlink')


def unpack(path,folder):
    folder=folder.resolve()
    folder.mkdir(exist_ok=True,parents=True)
    if any(folder.iterdir()):
        raise FileExistsError('Extraction directory must be empty')
    with zipfile.ZipFile(path) as archive, path.open('rb',buffering=0) as source:
        check_entries(archive)
        subprocess.run(['unzip','-qq',str(path),'-x','*.llp','-d',str(folder)],check=True)
        for entry in archive.infolist():
            if stat.S_ISLNK(entry.external_attr>>16):
                link=folder/entry.filename
                assert link.is_symlink() and link.readlink().as_posix()==archive.read(entry).decode('utf-8')
                assert link.resolve().is_relative_to(folder) and link.exists()
            if not entry.filename.endswith('.llp'):
                continue
            assert entry.compress_type==zipfile.ZIP_STORED
            assert entry.file_size==entry.compress_size
            with archive.open(entry):
                pass # Validate local filename, encoding and non-overlap.
            source.seek(entry.header_offset)
            header=source.read(30)
            start=entry.header_offset+30+sum(struct.unpack_from('<HH',header,26))
            assert start%4096==0
            name=folder/entry.filename
            assert name.resolve().is_relative_to(folder)
            name.parent.mkdir(exist_ok=True,parents=True)
            source.seek(start)
            with name.open('xb',buffering=0) as dest:
                copy_data(source,dest,entry.file_size)
                assert dest.tell()==entry.file_size


if __name__=='__main__':
    assert __debug__
    unpack(Path(sys.argv[1]),Path(sys.argv[2]))
