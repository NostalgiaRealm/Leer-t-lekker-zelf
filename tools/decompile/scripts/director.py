"""Parse Director memory maps, cast metadata and script dumps. Only static tools run."""

import os
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path

import olefile
from data import (
    OUT,
    WORK,
    at,
    bytes_for,
    digest,
    from_ext,
    hits,
    path,
    read,
    store,
    write,
)

PROJECT = Path(os.environ.get("PROJECTORRAYS", "work/scripts/ProjectorRays/build/projectorrays")).resolve()


def normalize(data, little):
    return (data[::-1] if little else data).decode("latin-1")


def director(h, root):
    b = bytes_for(h)
    work = WORK / "director" / h
    out = work / "dump"
    work.mkdir(parents=True, exist_ok=True)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir()
    original = work / "source.dir"
    original.write_bytes(b)
    dst = root / h
    write(dst / "source.rifx", b)
    proc = subprocess.run(
        [PROJECT, "decompile", original, "-o", str(out) + "/", "--dump-json", "--dump-scripts"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        check=False,
    )
    (work / "log.txt").write_bytes(proc.stdout)
    if proc.returncode:
        raise ValueError((h, proc.stdout[:320]))
    chunks = out / "source/chunks"
    m = read(next(chunks.glob("mmap-*.json")))
    configfiles = list(chunks.glob("DRCF-*.json")) + list(chunks.glob("VWCF-*.json"))
    cfg = read(configfiles[0]) if configfiles else {}
    mmap = []
    issues = []
    little = b.startswith(b"XFIR")
    order = "little" if little else "big"
    n = int.from_bytes(b[4:8], order) + 8
    for index, c in enumerate(m["mapArray"][: m["chunkCountUsed"]]):
        at = c["offset"]
        size = c["len"]
        tag = c["fourCC"]
        if tag in ("free", "junk"):
            continue
        real = normalize(b[at : at + 4], little)
        length = int.from_bytes(b[at + 4 : at + 8], order)
        if real != tag or length != size or at + 8 + size > len(b):
            issues.append([index, tag, size, real, length])
        mmap.append(
            {
                "index": index,
                "kind": tag,
                "offset": at,
                "length": size,
                "payloadSha256": digest(b[at + 8 : at + 8 + size]),
            }
        )
    cast = []
    for f in sorted(chunks.glob("CASt-*.json")):
        item = read(f)
        info = item.get("info") or {}
        cast.append(
            {
                "index": int(f.stem.split("-")[1]),
                "type": item["type"],
                "id": info.get("scriptId"),
                "name": info.get("name"),
                "source": info.get("scriptSrcText"),
            }
        )
    chunks_count = Counter(r["kind"] for r in mmap)
    scripts = sorted(
        str(p.relative_to(out / "source"))
        for p in (out / "source").rglob("*")
        if p.is_file() and p.suffix != ".json"
    )
    exported = [p for p in (out / "source").rglob("*") if p.is_file()]
    for p in exported:
        write(dst / "projectorrays" / p.relative_to(out / "source"), p.read_bytes())
    final = max(mmap[1:], key=lambda c: c["offset"] + c["length"])
    missing_pad = (
        n == len(b) + 1
        and final["kind"] == "BITD"
        and final["length"] % 2 == 1
        and final["offset"] + 8 + final["length"] == len(b)
    )
    if missing_pad:
        assert issues == [[0, "RIFX", n - 8, "RIFX", n - 8]]
        issues = [{"kind": "missingFinalPad", "offset": len(b), "lastChunk": final["index"]}]
    summary = {
        "physicalBytes": len(b),
        "declaredBytes": n,
        "byteOrder": order,
        "config": cfg,
        "chunkCounts": chunks_count,
        "castCount": len(cast),
        "nonemptyScriptSource": sum(bool(c["source"]) for c in cast),
        "scriptIds": sorted({c["id"] for c in cast if c["id"]}),
        "scripts": scripts,
        "issues": issues,
    }
    store(dst / "directory.json", dict(**summary, chunks=mmap, cast=cast))
    return summary


def flash_authoring(h, root):
    dst = root / h
    b = bytes_for(h)
    write(dst / "source.ole", b)
    streams = []
    with olefile.OleFileIO(str(path(h))) as obj:
        for index, key in enumerate(obj.listdir()):
            data = obj.openstream(key).read()
            symbols = [[m.start(), m[0].decode("ascii")] for m in re.finditer(rb"[ -~]{4,}", data)]
            streams.append(
                {
                    "id": index,
                    "name": key,
                    "bytes": len(data),
                    "sha256": digest(data),
                    "ascii": symbols,
                }
            )
            write(dst / f"{index}.bin", data)
    store(dst / "streams.json", streams)
    return streams


def main():
    root = OUT / "director"
    index = {}
    candidates = []
    for h, pos, k in hits():
        if k not in ("XFIR", "RIFX", "RMMP"):
            continue
        head = at(h, pos, 12)
        four = normalize(head[8:12], k == "XFIR")
        item = {"file": h, "offset": pos, "header": head.hex(), "kind": four}
        if four in ("MV93", "FGDM", "APPL", "MC95", "FGDC", "RMMP"):
            assert pos == 0, h
            index[h] = director(h, root)
            item["director"] = True
        candidates.append(item)
    fla = {h: flash_authoring(h, OUT / "fla") for h in sorted(from_ext({".fla"}))}
    store(root / "items.json", index)
    store(root / "probe.json", candidates)
    store(
        root / "tool.json",
        {
            "git": subprocess.check_output(
                ["git", "-C", str(PROJECT.parent), "rev-parse", "HEAD"], text=True
            ).strip(),
            "binarySha256": digest(PROJECT.read_bytes()),
        },
    )
    store(OUT / "fla/items.json", fla)
    print("Director", len(index), "FLA", len(fla))
    print(Counter(k for i in index.values() for k in i["chunkCounts"]))
    print(
        "warnings",
        sum(bool(i["issues"]) for i in index.values()),
        "scripts",
        sum(len(i["scripts"]) for i in index.values()),
    )


if __name__ == "__main__":
    main()
