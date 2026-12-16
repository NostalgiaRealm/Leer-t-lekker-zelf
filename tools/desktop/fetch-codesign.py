#!/usr/bin/env python3
"""Fetch the pinned official Linux rcodesign tool into this project's cache."""
import hashlib
import os
import platform
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VERSION = '0.29.0'
NAME = f'apple-codesign-{VERSION}-x86_64-unknown-linux-musl'
URL = f'https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/{VERSION}/{NAME}.tar.gz'
ARCHIVE_SHA = 'dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002'
EXE_SHA = 'dab9a7465f96aba3c81e793775510f745b91a46b6418e89f7317b5d8fc7bcea2'


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    if platform.system() != 'Linux' or platform.machine() != 'x86_64':
        raise SystemExit('This pinned cross-signing tool requires an x86_64 Linux build host.')
    cache = (ROOT / os.environ.get('LEARNING_LAND_DESKTOP_WORK','work/oneclick/desktop')) / 'mac-tools'
    cache.mkdir(parents=True, exist_ok=True)
    archive = cache / f'{NAME}.tar.gz'
    if not archive.exists():
        partial = archive.with_suffix('.download')
        sys.path.insert(0, str(ROOT / "tools/acquisition"))
        from download_limits import Provider

        def receive(response):
            response.raise_for_status()
            with partial.open("wb") as stream:
                for chunk in response.iter_content(262144):
                    stream.write(chunk)

        Provider("github.com").request("GET", URL, file=True, consume=receive, timeout=(15, 90))
        if digest(partial) != ARCHIVE_SHA:
            raise SystemExit('Downloaded rcodesign archive failed SHA-256 verification.')
        partial.replace(archive)
    if digest(archive) != ARCHIVE_SHA:
        raise SystemExit('Cached rcodesign archive failed SHA-256 verification.')
    executable = cache / 'rcodesign'
    with tarfile.open(archive, 'r:gz') as tar:
        for name in ('rcodesign', 'COPYING'):
            member = tar.getmember(f'{NAME}/{name}')
            if not member.isfile():
                raise SystemExit(f'Unexpected rcodesign archive member: {name}')
            target = cache / name
            data = tar.extractfile(member).read()
            if name == 'rcodesign' and hashlib.sha256(data).hexdigest() != EXE_SHA:
                raise SystemExit('rcodesign executable failed SHA-256 verification.')
            if not target.exists() or target.read_bytes() != data:
                target.write_bytes(data)
    executable.chmod(0o755)
    print(executable)


if __name__ == '__main__':
    main()
