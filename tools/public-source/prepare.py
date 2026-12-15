#!/usr/bin/env python3
"""Import original PE images for a local build from one or more extracted game folders."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import sys
import subprocess
from tempfile import TemporaryDirectory

from export import PROFILES, ROOT
from frozen import TREE, check, copy, frozen, locate, parallel, require, verify
from policy import projection

# Digest of all 542 JSON lines, independent of zlib and gzip header version.
INDEX = "5a3b41f47a413d48cbbf668065b815e961bbb45d8d9daeb360c26f44ebfbbfd1"
PRIVATE = Path("work/private/objects")
PROFILES_OUT = Path("work/content")
CURSOR = "d2ec62089c28968d"
DONOR = {"bd515ee1c12401ba":"11b4650f290b4e7a", "0d8db2501e7b755a":"9afaed5f4fa0b6bf"}


def read(path):
    return json.loads((Path(TREE) / path).read_bytes())


def object_path(h):
    return PRIVATE / h[:2] / h


def cursor(record):
    """Run the same bounded section decoder used by the local browser importer."""
    out = Path(record["path"])
    require(out == Path("work/ghidra/packed") / CURSOR / "xcursor.analysis.bin", "Unknown Xtra path")
    src = object_path(record["source_sha256"])
    check(src, 43008, record["source_sha256"])
    decoder = """
        import {readFileSync} from "node:fs";
        import {decodeXCursor} from "./source/host/xcursor.js";
        process.stdout.write(decodeXCursor(readFileSync(0)));
    """
    raw = subprocess.run(["node", "--input-type=module", "-e", decoder],
                         input=src.read_bytes(), stdout=subprocess.PIPE, check=True).stdout
    require(len(raw) == 99840 and hashlib.sha256(raw).hexdigest() == record["sha256"],
            "Incorrect Xtra analysis image")
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("xb") as f:
        f.write(raw)
    check(out, len(raw), record["sha256"])
    print("Verified packed Xtra", record["sha256"])


def select(ids, output=None):
    """The public profiles carry names and digests, including large-file block hashes."""
    whole = hashlib.sha256()
    needed = {}
    inv = {row["sha256"]:row for row in read("index/native-inventory.json")}
    canonical = {row["id"]:row["sha256"] for row in read("index/pe-batch.json")}
    with gzip.open(PROFILES) as f:
        first = f.readline()
        whole.update(first)
        catalog = json.loads(first)
        rows = catalog["releases"]
        require([r["id"] for r in rows] == list(range(541)), "Invalid profile table")
        selected = set(range(len(rows))) if not ids else set(ids)
        require(selected <= set(range(len(rows))), "Unknown release index")
        for i in range(len(rows)):
            raw = f.readline()
            whole.update(raw)
            if i not in selected:
                continue
            profile = json.loads(raw)
            require(profile["id"] == rows[i]["id"], "Crossed profiles")
            files = {f["path"][3:].replace(chr(92), "/"):f for f in profile["files"]}
            for name, (kind, group, refs) in profile["native"].items():
                if kind != "PE":
                    continue
                entry = files[name]
                h = entry["sha256"]
                require(inv[h]["size"] == entry["size"], "Original image size disagreement")
                needed[h] = entry["size"]
                if group in DONOR or inv[h].get("truncated_sections"):
                    donor = canonical[DONOR.get(group, group)]
                    needed[donor] = inv[donor]["size"]
            if output:
                (output / f"{i}.json").write_bytes(raw)
        require(not f.read(1) and whole.hexdigest() == INDEX, "Changed profile metadata")
        catalog["releases"] = [rows[i] for i in sorted(selected)]
        if output:
            reduced = json.dumps(catalog, separators=(",", ":"), ensure_ascii=False).encode() + b"\n"
            (output / "catalog.json").write_bytes(first if not ids else reduced)
    return catalog["releases"], needed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--list", action="store_true", help="show release indexes and titles")
    modes.add_argument("--release", action="append", type=int, help="release index, may be repeated")
    modes.add_argument("--all", action="store_true", help="all 541 verified sets")
    parser.add_argument("--media", type=Path, action="append", default=[], help="extracted local folder, repeatable")
    args = parser.parse_args()
    args.media = [path.resolve() for path in args.media]
    os.chdir(ROOT)
    os.umask(0o077)
    if args.list:
        for r in select(None)[0]:
            print(r["id"], r["language"], r["issue"], r["title"], r["release"], r["player_sha256"][:16], sep="\t")
        return
    require(args.media, "Supply the extracted folder for each edition with --media")
    tree = Path(TREE)
    print("Verified public research", verify(tree, projection(frozen(tree))), flush=True)
    work = Path("work")
    require(not work.is_symlink() and not (work / "private").is_symlink(), "Invalid work root")
    for folder in (PROFILES_OUT, PRIVATE, work / "ghidra/packed"):
        require(not folder.exists() and not folder.is_symlink(), "Use a fresh checkout for this import")
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=work) as td:
        folder = Path(td)
        releases, needed = select(args.release, folder)
        print("Required PE inputs", len(needed), sum(needed.values()), "bytes", flush=True)
        found = locate(args.media, needed)
        missing = sorted(needed.keys() - found.keys())
        if missing:
            for h in missing:
                print("Missing", h, needed[h], "bytes", file=sys.stderr)
            raise SystemExit("Supply the required edition and any matching donor using additional --media paths")
        def store(h):
            copy(found[h], object_path(h), needed[h], h)
        for _ in parallel(store, needed):
            pass
        for record in read("native/packed/analysis-images.json"):
            if record["source_id"] == CURSOR and record["source_sha256"] in needed:
                cursor(record)
        folder.rename(PROFILES_OUT)
    print("Imported", len(needed), "native files for", len(releases), "edition(s)")


if __name__ == "__main__":
    main()
