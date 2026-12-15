"""Local byte checks for the 15 December 2026 research freeze. Python 3.11+."""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import re
import shutil
import stat
from concurrent.futures import ThreadPoolExecutor
from itertools import islice
from pathlib import Path

TREE = "original-game-decompiled"
MANIFEST = "manifest.sha256.gz"
PIN = "bf4ca1b599a2853f9ea8c9ce352a907a7bbdc7e21ccb9e578871b539293fbcc5"
COUNT, SIZE = 236077, 85434689120
OBJECTS = "inputs/objects/"
CHUNK = 64 * 1024**2
HEX = re.compile(r"[a-f0-9]{64}")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def regular(path):
    return stat.S_ISREG(path.lstat().st_mode)


def clean(path):
    return bool(path and path.isascii() and re.fullmatch(r"[a-zA-Z0-9~.,() _/-]+", path)
                and all(part not in ("", ".", "..", ".git") and not part.endswith((".", " "))
                        for part in path.split("/")))


def frozen(directory):
    """Authenticate paths before using any of them to read or create a file."""
    manifest = directory / MANIFEST
    require(regular(manifest) and digest(manifest) == PIN, "Unrecognized research manifest")
    with gzip.open(manifest) as f:
        rows = json.load(f)
    require(len(rows) == COUNT and sum(n for _, n, _ in rows) == SIZE, "Freeze totals changed")
    result = {}
    for p, n, h in rows:
        require(clean(p) and n >= 0 and HEX.fullmatch(h), "Unsafe manifest row")
        if p.startswith(OBJECTS):
            require(p == OBJECTS + h[:2] + "/" + h, "Bad content address")
        result[p] = n, h
    require(len({p.lower() for p in result}) == COUNT and MANIFEST not in result, "Name collision")
    result[MANIFEST] = manifest.stat().st_size, PIN
    return result


def files(directory):
    """Reject symlinks, special files and inaccessible subdirectories."""
    def fail(err):
        raise err

    require(directory.is_dir() and not directory.is_symlink(), f"Not a local directory: {directory}")
    for parent, dirs, names in os.walk(directory, onerror=fail):
        parent = Path(parent)
        for sub in dirs:
            require(not (parent / sub).is_symlink(), "Symbolic directory in managed files")
        for name in names:
            path = parent / name
            require(regular(path), "Non-regular file in managed files")
            yield path.relative_to(directory).as_posix()


def parallel(fn, rows, jobs=4):
    # Bound outstanding futures on the 236k-member freeze.
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        it = iter(rows)
        while chunk := list(islice(it, 2048)):
            yield from pool.map(fn, chunk)


def check(path, n, h):
    require(regular(path) and path.stat().st_size == n and digest(path) == h,
            f"Missing or changed member, expected {h} ({n} bytes)")


def verify(directory, expected):
    missing = set(expected)
    for p in files(directory):
        require(p in missing, f"Extra or duplicate file in {directory.name}")
        missing.remove(p)
    require(not missing, f"{len(missing)} files absent from {directory.name}")

    def one(name):
        check(directory / name, *expected[name])

    for _ in parallel(one, expected):
        pass
    return len(expected), sum(n for n, _ in expected.values())


def copy(src, dest, n, h):
    """Fresh, independent local copy. Prefer CoW. Never hard-link live research."""
    require(regular(src) and src.stat().st_size == n, f"Wrong source size for {h}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with src.open("rb") as source, dest.open("xb") as target:
        try:
            import fcntl
            fcntl.ioctl(target.fileno(), getattr(fcntl, "FICLONE", 0x40049409), source.fileno())
        except (ImportError, OSError):
            source.seek(0)
            target.seek(0)
            target.truncate()
            shutil.copyfileobj(source, target, 1024**2)
    check(dest, n, h)


def split(src, storage, n, h):
    """Adapt A2 Racer 4's 64 MiB pieces for a *private* offline store."""
    require(HEX.fullmatch(h) and n > CHUNK, "Only oversized files may be split")
    check(src, n, h)
    folder = storage / h
    folder.mkdir(parents=True, exist_ok=False)
    hashes = []
    with src.open("rb") as f:
        while piece := f.read(CHUNK):
            name = f"part-{len(hashes):05d}"
            (folder / name).write_bytes(piece)
            hashes.append(hashlib.sha256(piece).hexdigest())
            check(folder / name, len(piece), hashes[-1])
    (folder / "parts.json").write_text(json.dumps(hashes) + "\n", encoding="ascii")


def join(storage, dest, n, h):
    require(HEX.fullmatch(h) and n > CHUNK, "Invalid split member")
    folder = storage / h
    count = (n + CHUNK - 1) // CHUNK
    names = [f"part-{i:05d}" for i in range(count)]
    require(set(files(folder)) == {"parts.json", *names}, f"Incorrect pieces for {h}")
    parts = json.loads((folder / "parts.json").read_bytes())
    require(len(parts) == count, "Wrong piece count")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("xb") as output:
        for i, name in enumerate(names):
            src = folder / name
            check(src, min(n - CHUNK*i, CHUNK), parts[i])
            with src.open("rb") as f:
                shutil.copyfileobj(f, output, 1024**2)
    check(dest, n, h)


def locate(media, wanted):
    """Match only known lengths and SHA-256. Paths on a user's disc are never trusted."""
    sizes = set(wanted.values())
    found = {}

    def parse(path):
        size = path.stat().st_size
        if size in sizes:
            h = digest(path)
            if wanted.get(h) == size:
                return h, path

    for folder in media:
        for item in parallel(parse, (folder / p for p in files(folder))):
            if item:
                found.setdefault(*item)
        if len(found) == len(wanted):
            break
    return found
