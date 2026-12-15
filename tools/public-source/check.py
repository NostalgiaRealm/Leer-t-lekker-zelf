#!/usr/bin/env python3
"""Check managed source files in local checkouts, local source archives or Git's index."""
import argparse
import hashlib
import json
from pathlib import Path
import stat
import subprocess
import tarfile
import zipfile

from export import DOCS, LEDGER, PROFILES, ROOT, TOOLS
from frozen import PIN, TREE, check, clean, digest, files, frozen, require, verify
from policy import projection

SCOPE = (TREE, *TOOLS, *DOCS)


def managed(p):
    return p in DOCS or any(p == base or p.startswith(base + "/") for base in (TREE, *TOOLS))


def checkout(root):
    rows = projection(frozen(root / TREE))
    verify(root / TREE, rows)
    manifest = root / LEDGER
    require(not manifest.is_symlink() and manifest.is_file(), "Missing release checks")
    ledger = json.loads(manifest.read_bytes())
    require(ledger["schema"] == 1 and ledger["frozen"] == PIN, "Unrecognized release metadata")
    other = ledger["files"]
    allowed = {*DOCS, PROFILES, *(root / "tools/public-source/TOOLS.txt").read_text().splitlines()}
    require(set(other) == allowed and all(clean(p) and managed(p) for p in allowed), "Managed file list changed")
    actual = {*DOCS}
    for scope in TOOLS:
        actual.update(scope + "/" + p for p in files(root / scope))
    require(actual == allowed | {LEDGER}, "Missing or additional tool files. Run Python with -B")
    for p, (n,h) in other.items():
        check(root / p, n, h)
    return {**{TREE + "/" + p:row for p,row in rows.items()}, **other,
            LEDGER:(manifest.stat().st_size, digest(manifest))}


def archive(name, expected):
    pending = set(expected)
    roots = set()

    def inspect(path, n, open_stream):
        parts = path.split("/",1)
        require(len(parts) == 2 and parts[0] not in ("", ".", ".."), "Expected one enclosing source folder")
        roots.add(parts[0])
        p = parts[1]
        require(not p.startswith("/") and "\\" not in p and not {".",".."}.intersection(p.split("/")),
                "Malformed archive member")
        if not managed(p):
            return
        require(p in pending and expected[p][0] == n, "Unexpected, duplicate or wrong-sized archive member")
        with open_stream() as data:
            require(hashlib.file_digest(data, "sha256").hexdigest() == expected[p][1], "Archive digest changed")
        pending.remove(p)

    if zipfile.is_zipfile(name):
        with zipfile.ZipFile(name) as z:
            for info in z.infolist():
                require(not stat.S_ISLNK(info.external_attr >> 16), "Unexpected ZIP symlink")
                if not info.is_dir():
                    inspect(info.filename, info.file_size, lambda: z.open(info))
    else:
        with tarfile.open(name, "r|*") as t:
            for member in t:
                require(member.isdir() or member.isfile(), "Unexpected TAR member type")
                if member.isfile():
                    inspect(member.name, member.size, lambda: t.extractfile(member))
    require(len(roots) == 1 and not pending, f"{len(pending)} source archive omissions, or mixed roots")
    print("Verified archive", name, len(expected), "managed files")


def index(root, expected):
    """Read-only pre-tag check. Refuse unstaged changes and export transformations."""
    def git(*args, data=None, allowed=(0,)):
        r = subprocess.run(["git", *args], cwd=root, input=data, capture_output=True)
        require(r.returncode in allowed, "Git check failed: " + args[0])
        return r.stdout

    require(Path(git("rev-parse","--show-toplevel").decode().strip()).resolve() == root,
            "Expected the source repository root")
    tracked = git("ls-files", "-z", "--", *SCOPE).decode().split("\0")[:-1]
    require(set(tracked) == set(expected) and len(tracked) == len(expected), "Index membership differs")
    stream = ("\0".join(tracked) + "\0").encode()
    ignored = git("check-ignore","--no-index","--stdin","-z",data=stream,allowed=(0,1))
    # A globally ignored member may already have been staged explicitly. Report every path.
    for p in ignored.decode().split("\0")[:-1]:
        print("Tracked despite ignore rule", p)
    attrs = git("check-attr","--cached","--stdin","-z","export-ignore","export-subst","filter",data=stream)
    fields = attrs.decode().split("\0")[:-1]
    require(all(v in ("unspecified","unset") for v in fields[2::3]), "Check export or content filters")
    require(not git("diff","--name-only","--",*SCOPE), "Unstaged managed files")
    print("Verified Git index", len(tracked), "managed files")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkout",type=Path,default=ROOT)
    parser.add_argument("--index",action="store_true",help="also check tracked paths and export exclusions")
    parser.add_argument("--archive",type=Path,action="append",default=[],help="local ZIP or TAR with one root")
    args = parser.parse_args()
    root = args.checkout.resolve()
    rows = checkout(root)
    print("Verified checkout", len(rows), sum(n for n, _ in rows.values()), "managed bytes")
    if args.index:
        index(root, rows)
    for name in args.archive:
        archive(name, rows)


if __name__ == "__main__":
    main()
