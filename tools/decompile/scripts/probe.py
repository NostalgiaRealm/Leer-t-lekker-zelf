"""Static inventory and signature search. Run from the project root."""

import gzip
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

WORK = Path("work/scripts")
SRC = Path("Original/language-editions")
OUT = Path("original-game-decompiled/scripts")
BASE = Path(__file__).parent
SCRIPT = {
    ".swf",
    ".fla",
    ".flv",
    ".as",
    ".abc",
    ".dir",
    ".dcr",
    ".dxr",
    ".cct",
    ".cst",
    ".htm",
    ".html",
    ".js",
    ".vbs",
    ".ini",
    ".inf",
    ".map",
    ".bat",
    ".cmd",
    ".hta",
    ".lsl",
    ".ls",
    ".lingo",
    ".xml",
    ".css",
}


def read(path):
    return json.loads(path.read_bytes())


def store(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(value, ensure_ascii=True, indent=2, sort_keys=True) + "\n"
    if path.suffix == ".gz":
        path.write_bytes(gzip.compress(data.encode(), compresslevel=3, mtime=0))
    else:
        path.write_text(data)


def relpath(source, r):
    p = Path(r["path"])
    if source == "dutch":
        return p
    if p.parts[0] == "pt-collection":
        return SRC / p
    if "parent" in r:
        return Path("work/editions") / p
    return SRC / p


def rows():
    for source in ("dutch", "edition"):
        with gzip.open("docs/" + source + "-files.jsonl.gz") as f:
            for r in map(json.loads, f):
                yield source, r


def inventory():
    files = {}
    missing = []
    for source, r in rows():
        path = relpath(source, r)
        if not path.is_file() or path.stat().st_size != r["size"]:
            missing.append(str(path))
            continue
        h = r["sha256"]
        ext = path.suffix.lower()
        priority = (
            0
            if ext in SCRIPT
            else 1
            if ext.startswith(".a") or ext in {".exe", ".dll", ".x32", ".rsr", ".dat", ".u32"}
            else 3
            if ext in {".wav", ".bin", ".iso", ".nrg", ".state", ".subcode"}
            else 2
        )
        if h not in files:
            files[h] = [priority, str(path), r["size"], 1]
        else:
            files[h][3] += 1
            if priority < files[h][0]:
                files[h][:2] = [priority, str(path)]
    store(WORK / "missing.json", missing)
    if missing:
        print("Not found at inventory paths", len(missing), ascii(missing[:3]), flush=True)
    return files


def scan(records):
    name, items = records
    rows = b"".join(h.encode() + b" " + os.fsencode(p) + b"\0" for h, p in items)
    with (WORK / f"{name}.hits").open("wb") as out:
        subprocess.run([str(WORK / "probe")], input=rows, stdout=out, check=True)
    print(name, len(items), "files checked", flush=True)


def main():
    WORK.mkdir(exist_ok=True, parents=True)
    subprocess.run(
        [
            "g++",
            "-O3",
            "-std=c++17",
            str(BASE / "probe.cpp"),
            "-lcrypto",
            "-o",
            str(WORK / "probe"),
        ],
        check=True,
    )
    files = inventory()
    store(WORK / "inventory.json.gz", files)
    tasks = {f"scan{i}_{j}": [] for i in range(4) for j in range(4)}
    for h, (i, p, _, _) in files.items():
        tasks[f"scan{i}_{int(h[:6], 16) % 4}"].append((h, p))
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(scan, tasks.items()))
    print("Total distinct files", len(files), "bytes", sum(v[2] for v in files.values()))


if __name__ == "__main__":
    main()
