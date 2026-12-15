"""Common inputs and indexed evidence writer. All paths relative to project root."""

import gzip
import hashlib
import json
from functools import lru_cache
from pathlib import Path

from probe import OUT, WORK, read, relpath, rows, store

__all__ = [
    "OUT",
    "WORK",
    "at",
    "bytes_for",
    "digest",
    "files",
    "from_ext",
    "hits",
    "path",
    "read",
    "relpath",
    "rows",
    "store",
    "write",
]


def digest(b):
    return hashlib.sha256(b).hexdigest()


@lru_cache(maxsize=1)
def files():
    assert not read(WORK / "missing.json")
    with gzip.open(WORK / "inventory.json.gz") as stream:
        return json.load(stream)


def hits():
    paths = sorted(WORK.glob("scan?_?.hits"))
    assert len(paths) == 16
    for p in paths:
        for line in p.read_text().splitlines():
            h, offset, kind = line.split()
            yield h, int(offset), kind


def path(h):
    return Path(files()[h][1])


def at(h, pos, n):
    with path(h).open("rb") as f:
        f.seek(pos)
        return f.read(n)


def bytes_for(h):
    b = path(h).read_bytes()
    assert h == digest(b)
    return b


def write(p, b):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b)


def from_ext(ext):
    return {h for h, r in files().items() if Path(r[1]).suffix.lower() in ext}
