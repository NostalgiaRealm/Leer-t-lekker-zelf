#!/usr/bin/env python3
"""Complete the private object directory after public-source/prepare.py --all.

Read extracted editions by size and SHA-256. Only verified runtime assets enter
work/private/objects. Existing PE files are checked and never overwritten.
"""
import argparse
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from repair import ROOT, damaged_hashes, require

sys.path.insert(0,str(ROOT/'tools/packs'))
sys.path.insert(0,str(ROOT/'tools/public-source'))
from encode import profiles, objects
from frozen import check, copy, locate, parallel

STORE = ROOT/'work/private/objects'


def wanted():
    needed = objects(profiles(raw=True))
    for h in damaged_hashes():
        needed.pop(h,None)
    # The two original truncated print DLLs are also among the PE inputs.
    # Require them for analysis. Only their intact versions are packaged.
    require(len(needed)==220897,'Unexpected input count',len(needed))
    return needed


def path(h):
    return STORE/h[:2]/h


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--media',required=True,type=Path,action='append',help='Extracted original media, repeatable')
    parser.add_argument('--check-only',action='store_true',help='Verify availability without copying')
    args = parser.parse_args()
    roots = [p.resolve(strict=True) for p in args.media]
    os.chdir(ROOT)
    os.umask(0o077)
    need = wanted()
    require(STORE.resolve()==STORE and all(x.is_dir() for x in roots),'Expected ordinary folders')
    if not args.check_only:
        require(STORE.is_dir(),'Run prepare.py --all before this import')
    print('Required non-damaged media and PE inputs',len(need),sum(need.values()),'bytes',flush=True)
    missing = {}
    def inspect(h):
        target = path(h)
        require(not target.parent.is_symlink() and not target.is_symlink(),'Unexpected symbolic link')
        if not target.exists():
            return h
        check(target,need[h],h)
    for h in parallel(inspect,need):
        if h:
            missing[h]=need[h]
    if not missing:
        print('All inputs verified in place')
        return
    found = locate(roots,missing)
    absent = sorted(missing.keys()-found.keys())
    if absent:
        for h in absent[:20]:
            print('Missing',h,need[h],'bytes',file=sys.stderr)
        raise SystemExit(f'{len(absent)} files absent. Supply all extracted editions with repeated --media folders.')
    print('Verified',len(found),'additional object(s) by SHA-256',flush=True)
    if args.check_only:
        return
    # Stage each verified file separately. A stopped import can be repeated.
    with TemporaryDirectory(prefix='media-',dir=STORE.parent) as temp:
        def install(h):
            tmp = Path(temp)/h
            copy(found[h],tmp,need[h],h)
            target = path(h)
            target.parent.mkdir(exist_ok=True)
            os.link(tmp,target)
            tmp.unlink()
        for count,_ in enumerate(parallel(install,found),1):
            if count%25000==0:
                print(count,'installed',flush=True)
    print('Media stored under work/private/objects')


if __name__=='__main__':
    main()
