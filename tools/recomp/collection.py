#!/usr/bin/env python3
"""Build once per PE code group and link each issue to its own data and side modules."""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from hashlib import sha256
from pathlib import Path
import argparse
import csv
import gzip
import json
import os
import struct
import subprocess
import sys
import time

from recompile import Image, DLL_BASE
from replacements import find_eh

TOOLS = Path(__file__).parent
ROOT = TOOLS.resolve().parents[1]
DECOMP = Path("original-game-decompiled")
BATCH = DECOMP / "index/pe-batch.json"
INVENTORY = DECOMP / "index/native-inventory.json"
PACKED = DECOMP / "native/packed/analysis-images.json"
BAD_WMF, GOOD_WMF = "bd515ee1c12401ba", "11b4650f290b4e7a"
BAD_A4, GOOD_A4 = "0d8db2501e7b755a", "9afaed5f4fa0b6bf"
XCURSOR = "d2ec62089c28968d"
FIRST = ["426e48a49692cc24", "b4df52cfd0cbd353", "4ac435ea8c74ea1b", "9afaed5f4fa0b6bf"]
PAGE = 65536


def raw_path(digest):
    return Path(os.environ.get("LEARNING_LAND_OBJECTS", DECOMP / "inputs/objects")) / digest[:2] / digest


def read(path):
    return json.loads(Path(path).read_bytes())


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n")
    tmp.replace(path)


def safe_read(digest):
    blob = raw_path(digest).read_bytes()
    if sha256(blob).hexdigest() != digest:
        raise ValueError(f"Object failed verification {digest}")
    return blob


def layout(used, sizes):
    """Reuse a VA only where the two DLLs never occur together, preserving NL1 addresses."""
    conflicts = defaultdict(set)
    for ids in used:
        for i in ids:
            conflicts[i].update(ids)
    span = {i: (sizes[i] + PAGE - 1) & -PAGE for i in conflicts}
    slots = {}
    order = [i for i in FIRST if i in span] + sorted(set(span) - set(FIRST), key=lambda k: (-span[k], -len(conflicts[k]), k))
    for k in order:
        address = DLL_BASE
        for other in sorted(conflicts[k].intersection(slots), key=slots.get):
            lo = slots[other]
            hi = lo + span[other]
            if address + span[k] <= lo:
                break
            address = max(address, hi)
        if address + span[k] > 0x1100000:
            raise ValueError(f"Image exceeds layout {k} at {address:x}")
        slots[k] = address
    return slots


def prepare(dest, local_media=False):
    groups = {r["id"]: r for r in read(BATCH)}
    inv = {r["sha256"]: r for r in read(INVENTORY)}
    members = {x["sha256"]: k for k, g in groups.items() for x in g["members"]}
    expanded = next(x for x in read(PACKED) if x["source_id"] == XCURSOR)
    releases = []
    dll_sets = []
    selected = set()
    catalog = {r["id"] for r in read("work/content/catalog.json")["releases"]} if local_media else None
    local_players = defaultdict(set)
    for rel in read(DECOMP / "inputs/releases.json"):
        idx = rel["index"]
        if catalog is not None and idx not in catalog:
            continue
        profile = read(f"work/content/{idx}.json")
        files = {f["path"][3:].replace(chr(92), "/"): f["sha256"] for f in profile["files"]}
        player = profile["player"][3:].replace(chr(92), "/")
        if files[player] != rel["player_sha256"] or profile["nativeGroup"] != members[files[player]]:
            raise ValueError(f"Profile #{idx} does not match decompiled launch")
        main, addons, others = None, {}, []
        for path, (kind, group, refs) in profile["native"].items():
            if kind != "PE":
                continue
            digest = files[path]
            if members[digest] != group:
                raise ValueError(f"Profile #{idx}: wrong PE group at {path}")
            image = {BAD_WMF: GOOD_WMF, BAD_A4: GOOD_A4, XCURSOR: expanded["id"]}.get(group, group)
            rec = dict(path=path, image=image, group=group, sha256=digest, aliases=[])
            selected.add(image)
            if path == player:
                main = rec
                local_players[group].add(digest)
            elif not inv[digest]["characteristics"] & 0x2000:
                others.append(rec)
            elif image in addons:
                if addons[image]["sha256"] != digest:
                    raise ValueError(f"Incompatible aliases in release {idx} for {image}")
                addons[image]["aliases"].append(path)
            else:
                addons[image] = rec
        if main is None:
            raise ValueError(f"No native player for {idx}")
        dll_sets.append(set(addons))
        releases.append(dict(id=idx, player=main, dlls=addons, separate=others))
    if not releases or (catalog is not None and len(catalog) != len(releases)):
        raise ValueError("Invalid local profile selection")
    print("Profiles", len(releases), "native images", len(selected), flush=True)
    groups[expanded["id"]] = expanded
    sizes = {k: inv[g["sha256"]]["image_size"] for k, g in groups.items() if k in selected and g is not expanded}
    sizes[expanded["id"]] = max(s["rva"] + s["bytes"] for s in expanded["sections"])
    slots = layout(dll_sets, sizes)
    print("DLL layout end", hex(max(a + sizes[k] for k, a in slots.items())), flush=True)
    images, imports = {}, set()
    for k in sorted(selected):
        g = groups[k]
        packed = g is expanded
        digest = g["sha256"]
        # With partial media the particular research representative may be absent.
        # Use only an independently hashed member of the same proven player family.
        if local_media and k in local_players and digest not in local_players[k]:
            alt = min(local_players[k])
            if members[alt] != k or inv[alt]["code_sha256"] != g["code_sha256"]:
                raise ValueError("Player is outside its original analysis group")
            digest = alt
        path = Path(g["path"]) if packed else raw_path(digest)
        file = Path(g.get("source_path", g["path"])).name
        spec = dict(id=k, name=Path(file).stem, file=file, path=str(path), sha256=digest,
                    base=slots.get(k, g["base"]), relocate=k in slots,
                    delphi=not packed and any(s["name"] == "CODE" for s in inv[digest]["sections"]))
        img = Image([spec], first_dll_base=spec["base"])
        mod = img.modules[0]
        if mod["size"] > sizes[k] and not packed:
            raise ValueError(f"PE size mismatch {k}")
        if mod["base"] + mod["size"] > (0x1100000 if spec["relocate"] or file.casefold() == "comic32.exe" else DLL_BASE):
            raise ValueError(f"module does not fit {k}")
        imports.update(img.iat.values())
        spec["hookCount"] = len(find_eh(img)[3])
        images[k] = spec
    by_name = {v: i for i, v in enumerate(sorted(imports))}
    next_id = len(by_name)
    for spec in images.values():
        spec["hookBase"] = next_id
        next_id += spec["hookCount"]
        spec["hookEnd"] = next_id
    plan = dict(images=images, imports=by_name, firstFreeThunk=next_id)
    print("Host thunk count", len(imports), "reserved guards", next_id - len(imports), flush=True)
    write(dest / "plan.json", plan)
    write(dest / "bindings.json", releases)
    return plan, releases


def image_dir(dest, ident):
    return dest / "images" / ident


def compile_all(args, plan, releases):
    """Independent, bounded headless compiles with per-translation logs and resumable receipts."""
    dest = args.out
    logs = dest / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    includes = [TOOLS / f for f in ("audit.py", "build.py", "lift.py", "recompile.py", "replacements.py", "wasmgen.py")]
    common = sha256(b"".join(p.read_bytes() for p in includes))
    common.update((dest / "plan.json").read_bytes())
    common.update((DECOMP / "native/lookup.tsv").read_bytes())
    common.update((DECOMP / "native/packed/lookup.tsv").read_bytes())
    common.update(str(args.no_names).encode())
    key = common.hexdigest()
    def compile_image(k):
        folder = image_dir(dest, k)
        done = folder / "built.json"
        if args.resume and done.is_file() and read(done).get("compiler") == key:
            previous = read(done)
            if all((folder / f).is_file() and sha256((folder / f).read_bytes()).hexdigest() == d
                   for f, d in previous["files"].items()):
                return "cached"
        command = [sys.executable, "-B", "-u", str(TOOLS / "build.py"), "--plan", str(dest / "plan.json"),
                   "--image", k, "--out", str(folder)]
        if args.no_names:
            command.append("--no-names")
        with (logs / (k + ".log")).open("wb") as stream:
            for cmd in [command, ["wasm-validate", str(folder / "game.wasm")]]:
                run = subprocess.run(cmd, stdout=stream, stderr=subprocess.STDOUT)
                if run.returncode:
                    raise ValueError(f"compile or validation failed {k} ({run.returncode})")
        files = {f: sha256((folder / f).read_bytes()).hexdigest() for f in
                 ("game.wasm", "game.meta.json", "game.addresses.tsv", "game.codemap.bin", "report.json")}
        write(done, dict(compiler=key, files=files))
        return "compiled"
    names = plan["images"]
    first = next((r for r in releases if r["id"] == 483), releases[0])
    order = list(dict.fromkeys([first["player"]["image"]] + [k for k in FIRST if k in names] +
                              [r["player"]["image"] for r in releases] + list(first["dlls"]) + sorted(names)))
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        futures = {pool.submit(compile_image, k): k for k in order if not args.only or k in args.only}
        results = Counter()
        for f in as_completed(futures):
            k = futures[f]
            try:
                status = f.result()
            except Exception as err:
                print(err, flush=True)
                status = "failed"
            results[status] += 1
            if status != "cached":
                print(sum(results.values()), k, names[k]["file"], status, flush=True)
    print(results, flush=True)
    if results["failed"]:
        raise SystemExit(1)


def main():
    os.chdir(ROOT)
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=Path("work/recomp/all"))
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--local-media", action="store_true",
                    help="compile only the verified editions selected by tools/public-source/prepare.py")
    ap.add_argument("--only", nargs="+", help="rebuild selected image IDs without relinking")
    ap.add_argument("--no-names", action="store_true")
    ap.add_argument("--step", choices=("plan", "compile", "link", "all"), default="all")
    args = ap.parse_args()
    if args.local_media:
        os.environ.setdefault("LEARNING_LAND_OBJECTS", "work/private/objects")
    if args.step in ("plan", "all"):
        plan, releases = prepare(args.out, args.local_media)
    else:
        plan, releases = read(args.out / "plan.json"), read(args.out / "bindings.json")
    if args.step in ("compile", "all"):
        compile_all(args, plan, releases)
    if not args.only and args.step in ("link", "all"):
        from link import link
        link(args.out, plan, releases)


if __name__ == "__main__":
    main()
