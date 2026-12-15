#!/usr/bin/env python3
"""Verify frozen research, restore it locally, or prepare large private objects for offline media."""
import argparse
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from frozen import CHUNK, MANIFEST, OBJECTS, PIN, TREE, copy, frozen, join, locate, parallel, require, split, verify
from policy import projection

ROOT = Path(__file__).resolve().parents[2]


def restore(args):
    checkout = args.checkout / TREE
    rows = frozen(checkout)
    public = projection(rows)
    print("Verified public projection", verify(checkout, public), flush=True)
    target = args.dest / TREE
    require(not target.exists() and not target.is_symlink(), "Choose a fresh, private destination")
    for root in (checkout, args.private, *args.media):
        require(root.resolve() not in target.resolve().parents and root.resolve() != target.resolve(),
                "Destination overlaps input")
    if args.parts:
        require(args.parts.is_dir() and not args.parts.is_symlink(), "Bad parts directory")
    recovered = {}
    if args.media:
        expected = {h:n for p,(n,h) in rows.items() if p.startswith(OBJECTS) and not (args.parts and n>CHUNK)}
        recovered = locate(args.media, expected)
        require(len(expected) == len(recovered),
                f"{len(expected)-len(recovered)} object(s) missing from private media. See docs/source-restore.md")
    args.dest.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="restoring-", dir=args.dest) as temp:
        tree = Path(temp) / TREE
        tree.mkdir(mode=0o700)

        def one(p):
            n, h = rows[p]
            if p in public:
                source = checkout / p
            elif args.parts and n > CHUNK:
                return join(args.parts, tree / p, n, h)
            elif args.media and p.startswith(OBJECTS):
                source = recovered[h]
            else:
                source = args.private / p
                require(source.resolve().is_relative_to(args.private.resolve()), "Private path escaped source")
            copy(source, tree / p, n, h)

        for count, _ in enumerate(parallel(one, rows), 1):
            if count % 25000 == 0:
                print(count, "verified copies", flush=True)
        print("Checked independent restore", verify(tree, rows), PIN, flush=True)
        require(not target.exists() and not target.is_symlink(), "Destination appeared during restore")
        tree.rename(target)


def command():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    for mode in ("plan", "verify", "verify-public", "split", "restore"):
        p = modes.add_parser(mode)
        p.add_argument("--checkout", type=Path, default=ROOT, help="directory containing " + TREE)
        if mode in ("restore", "split"):
            p.add_argument("--dest", type=Path, required=True, help="new private output, outside any checkout")
        if mode == "restore":
            p.add_argument("--private", type=Path, required=True, help="local frozen research directory")
            p.add_argument("--parts", type=Path, help="use private split files instead of large originals")
            p.add_argument("--media", type=Path, action="append", default=[],
                           help="find input objects here instead of --private (repeatable, extracted files only)")
    args = parser.parse_args()
    if args.mode == "restore":
        return restore(args)
    directory = args.checkout / TREE
    rows = frozen(directory)
    approved = projection(rows)
    if args.mode == "split":
        require(not args.dest.exists(), "Use a fresh private destination")
        require(not args.dest.resolve().is_relative_to(directory.resolve()), "Destination overlaps input")
        for p,(n,h) in rows.items():
            if n > CHUNK:
                split(directory / p, args.dest, n, h)
        print("Private pieces verified against", PIN)
    elif args.mode == "plan":
        for label, group in [("research", rows), ("public", approved),
                             ("private", {p:v for p,v in rows.items() if p not in approved})]:
            print(label, len(group), sum(n for n, _ in group.values()), "bytes including any manifest,",
                  sum(n > CHUNK for n,_ in group.values()), "oversized files")
    else:
        checked = verify(directory, approved if args.mode == "verify-public" else rows)
        print(args.mode, checked, "including", MANIFEST, PIN)


if __name__ == "__main__":
    command()
