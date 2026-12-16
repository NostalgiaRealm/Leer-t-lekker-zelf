#!/usr/bin/env python3
"""Stage a fresh reviewed source projection. No Git writes or remote access."""
import argparse
from collections import defaultdict
import gzip
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from frozen import (OBJECTS, PIN, TREE, clean, copy, digest, files,
                    frozen, parallel, require, verify)
from policy import projection

ROOT = Path(__file__).resolve().parents[2]
LEDGER = "tools/public-source/export-checks.json"
PROFILES = "tools/public-source/profiles.jsonl.gz"
TOOLS = ("tools/decompile", "tools/recomp", "tools/public-source")
# Individually reviewed files outside the complete tool trees. Include only
# the network limiter used by the pinned tool fetchers, never private intake.
DOCS = ("docs/source-restore.md", "docs/recompiler.md", "tools/acquisition/download_limits.py")
EXT = {".py", ".cpp", ".rs", ".java", ".md", ".mjs", ".lock", ".txt"}


def secrets():
    """Private preflight against the complete sensitive call and file review."""
    review = json.loads((ROOT / "work/decompile/script-review.json").read_bytes())
    grouped = defaultdict(list)
    for row in review["registration"]:
        grouped[row["sha256"]].append(row)
    require(len(grouped) == 233 and len(review["registration"]) == 659
            and len(review["files"]) == 39, "Review scope changed")
    result = set()
    for h, rows in grouped.items():
        name = ROOT / TREE / "authorware/projects" / (h + ".json.gz")
        with gzip.open(name) as f:
            expr = json.load(f)["expressions"]
        for row in rows:
            text = expr[row["expression_index"]]["text"]
            args = re.findall(re.escape(row["function"]) + r"\s*\(([^)]*)\)", text)
            require(bool(args), "Recheck a registration site")
            for arg in args:
                key = arg.strip().strip('"').strip()
                require(len(key) >= 8, "Unexpected registration argument")
                result.add(key.encode("utf-8"))
    for h, row in review["files"].items():
        raw = (ROOT / TREE / OBJECTS / h[:2] / h).read_bytes()
        for region in row["ranges"]:
            offset = region["offset"]
            chunk = raw[offset:offset+region["bytes"]]
            require(len(chunk) == region["bytes"], "Private range changed")
            if len(chunk) >= 8:
                result.add(chunk.strip().strip(b'"'))
    return result


def protect(data, deny, name):
    """Check all staged plain text, including decompressed data. Never print a match."""
    if any(v in data for v in deny):
        raise ValueError(f"Sensitive material detected in {name}")
    if any(b"/" + name + b"/" in data for name in (b"home", b"mnt")) or b"BEGIN OPENSSH " + b"PRIVATE KEY" in data:
        raise ValueError(f"Local path or credential detected in {name}")
    if b"@" in data and re.search(rb"@[\w.-]+\.(?:com|org|net|nl|it|fr|pl|ru|es|br|pt|uk|gr)\b",data,re.I):
        raise ValueError(f"Check contact details in {name}")


def profiles(target, deny):
    """One bounded JSON record per profile. No local paths, file bodies or registration data."""
    directory = ROOT / "work/content"
    catalog = json.loads((directory / "catalog.json").read_bytes())
    require([r["id"] for r in catalog["releases"]] == list(range(541)), "Incomplete CD inventory")
    # Keep the byte-identical line from the verified profile builder.
    with target.open("xb") as f, gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0, compresslevel=5) as z:
        def add(name):
            raw = (directory / name).read_bytes()
            require(raw.endswith(b"\n") and raw.count(b"\n") == 1, "Expected one profile line")
            protect(raw, deny, name)
            z.write(raw)
            return json.loads(raw)
        add("catalog.json")
        for r in catalog["releases"]:
            profile = add(str(r["id"]) + ".json")
            require(all((len(profile[k]) if k == "files" else profile[k]) == v for k,v in r.items()),
                    "Profile mismatch")
            for member in profile["files"]:
                h = member["sha256"]
                require(set(member) <= {"sha256", "size", "object", "path", "blocks", "donor"}
                        and ("donor" not in member or (r["id"], member["donor"]) == (404, 405))
                        and member["object"] == h[:2] + "/" + h
                        and member["path"].startswith("D:\\"),
                        "Unexpected media manifest data")


def tool_files():
    expected = set((ROOT / "tools/public-source/TOOLS.txt").read_text().splitlines())
    for tool in TOOLS:
        for name in sorted(files(ROOT / tool)):
            if "__pycache__" in Path(name).parts or name.endswith(".pyc"):
                continue
            path = tool + "/" + name
            require(path in expected and clean(path) and Path(name).suffix in EXT,
                    "Review additional tool file before export")
            expected.remove(path)
            yield path
    require(not expected, "Missing reviewed source files")
    yield from DOCS


def stage_research(checkout, rows, deny):
    dest = checkout / TREE
    if dest.exists():
        verify(dest, rows)
        return
    with TemporaryDirectory(prefix="stage-", dir=checkout) as temp:
        tree = Path(temp) / TREE
        def stage(p):
            src = ROOT / TREE / p
            data = gzip.decompress(src.read_bytes()) if p.endswith(".gz") else src.read_bytes()
            protect(data, deny, p)
            copy(src, tree / p, *rows[p])
        for _ in parallel(stage, rows):
            pass
        print("Verified staged research", verify(tree, rows), flush=True)
        tree.rename(dest)


def stage_tools(checkout, deny):
    with TemporaryDirectory(prefix="tools-", dir=checkout) as temp:
        out = Path(temp)
        members = sorted(tool_files())
        for p in members:
            src = ROOT / p
            data = src.read_bytes()
            protect(data, deny, p)
            copy(src, out / p, len(data), digest(src))
        profiles(out / PROFILES, deny)
        ledger = {"schema": 1, "frozen": PIN,
                  "files": {p:[(out / p).stat().st_size, digest(out / p)] for p in [*members, PROFILES]}}
        (out / LEDGER).write_text(json.dumps(ledger, indent=2, sort_keys=True) + "\n", encoding="ascii")
        for p in (*TOOLS, *DOCS):
            require(not (checkout / p).exists() and not (checkout / p).is_symlink(), "Use a fresh export")
        for p in (*TOOLS, *DOCS):
            (checkout / p).parent.mkdir(parents=True, exist_ok=True)
            (out / p).rename(checkout / p)
        print("Staged source inventory", len(ledger["files"]), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkout", type=Path, required=True)
    parser.add_argument("--step", choices=("research", "tools", "all"), default="all")
    args = parser.parse_args()
    checkout = args.checkout.resolve()
    require(checkout != ROOT and not checkout.is_relative_to(ROOT / TREE), "Use a separate release checkout")
    checkout.mkdir(parents=True, exist_ok=True)
    require(not any((checkout / p).is_symlink() for p in ("tools", "docs", TREE)), "Unsafe export root")
    deny = secrets()
    print("Private review loaded", flush=True)
    rows = projection(frozen(ROOT / TREE))
    if args.step != "tools":
        stage_research(checkout, rows, deny)
    if args.step != "research":
        if args.step == "tools":
            verify(checkout / TREE, rows)
        stage_tools(checkout, deny)


if __name__ == "__main__":
    main()
