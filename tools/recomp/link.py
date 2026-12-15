"""Issue-specific PE data overlays and native DLL binding. No runtime x86 decoder."""
import base64
from collections import Counter
import csv
from hashlib import sha256
from pathlib import Path
import struct
from collection import (BAD_A4, BAD_WMF, XCURSOR, INVENTORY, raw_path, read,
                        safe_read, write, image_dir)
from recompile import Image


def data_changes(first, second, iat):
    """Emit the exact differences as small inline records. No edit may overlap code, IAT or relocations."""
    if (first.base, first.end, first.entry, first.iat, first.text_ranges, first.reloc_sites) != (
            second.base, second.end, second.entry, second.iat, second.text_ranges, second.reloc_sites):
        raise ValueError(f"Incompatible PE layout {second.sha256}")
    patches = []
    a, b = first.mem, second.mem
    for start in range(0, len(a), 4096):
        lo, hi = start, min(start + 4096, len(a))
        if a[lo:hi] == b[lo:hi]:
            continue
        while lo < hi:
            if a[lo] == b[lo]:
                lo += 1
                continue
            end = lo + 1
            while end < hi and (a[end] != b[end] or a[end:end+12] != b[end:end+12]):
                end += 1
            addr = first.base + lo
            for site in range(addr, first.base + end):
                if first.is_text(site) or any(t in iat or t in first.reloc_sites for t in range(site-3, site+1)):
                    raise ValueError(f"Unsafe data overlay in {second.sha256} at {site:#x}")
            patches.append([addr, base64.b64encode(b[lo:end]).decode("ascii")])
            lo = end
    test = bytearray(a)
    for addr, payload in patches:
        data = base64.b64decode(payload)
        test[addr-first.base:addr-first.base+len(data)] = data
    assert test == b
    return patches


def variants(plan, releases, inventory):
    """Check all used PEs, including damaged donor cases, before emitting any release."""
    used = {}
    for rel in releases:
        for record in [rel["player"], *rel["dlls"].values(), *rel["separate"]]:
            used[record["sha256"]] = record
    representatives = {}
    overlays = {}
    for digest, rec in sorted(used.items()):
        spec = plan["images"][rec["image"]]
        source = inventory[digest]
        variant = {}
        if source["overlay_size"]:
            variant.update(overlayOffset=source["overlay_offset"], overlaySize=source["overlay_size"],
                           overlaySha256=source["overlay_sha256"])
        if digest == spec["sha256"]:
            safe_read(digest)
        elif rec["group"] == XCURSOR:
            safe_read(digest)
            variant["expandedSha256"] = spec["sha256"]
        elif rec["group"] in (BAD_A4, BAD_WMF) or source.get("truncated_sections"):
            bad, good = safe_read(digest), safe_read(spec["sha256"])
            if source.get("truncated_sections"):
                if not good.startswith(bad):
                    raise ValueError("DLL donor mismatch")
                regions = [(len(bad), len(good))]
            else:
                regions = [(0x8800, len(good))] if rec["group"] == BAD_WMF else [(0x2800,0x4800), (0x7000,len(good))]
                checked = bytearray(bad)
                for lo, hi in regions:
                    if any(bad[lo:hi]):
                        raise ValueError(f"Nonzero donor region at {digest} + {lo:#x}")
                    checked[lo:hi] = good[lo:hi]
                if checked != good:
                    raise ValueError(f"Unmatched donor {digest}")
            variant["repair"] = dict(sha256=spec["sha256"], fileRanges=regions)
        else:
            if spec["relocate"]:
                raise ValueError(f"Unexpected variant of a DLL {digest}")
            if spec["id"] not in representatives:
                representatives[spec["id"]] = Image([spec])
            primary = representatives[spec["id"]]
            alt = Image([dict(spec, path=str(raw_path(digest)), sha256=digest)])
            if source["code_sha256"] != inventory[spec["sha256"]]["code_sha256"]:
                raise ValueError(f"Executable section mismatch {digest}")
            variant["patches"] = data_changes(primary, alt, primary.iat)
        overlays[digest] = variant
    return overlays


def resolve(modules, all_meta):
    """Use native targets when the issue actually supplies the DLL. Other IATs retain host thunks."""
    exports, dlls, missing = {}, {}, []
    for m in modules:
        if not m["isDll"]:
            continue
        key = m["file"].upper()
        if key in dlls:
            # Several dual-runtime discs have their own DIRECTOR/XTRAS subsystems.
            # Xtra discovery uses full paths. No duplicates are regular DLL imports.
            if not key.endswith(".X32") or any(label.startswith(key + "!")
                    for source in modules for label in all_meta[source["image"]]["iat"].values()):
                raise ValueError("Ambiguous native DLL basename " + key)
        dlls[key] = m
        entries = exports[key] = {}
        for ordinal, label, addr in m["exports"]:
            entries["#" + str(ordinal)] = addr
            if label:
                entries[label] = addr
    for m in modules:
        links, deps = [], []
        for slot, name in all_meta[m["image"]]["iat"].items():
            dll, label = name.split("!", 1)
            if dll not in dlls:
                continue
            addr = exports[dll].get(label)
            if addr is None:
                missing.append([m["path"], name])
                continue
            links.append([int(slot), addr])
            base = dlls[dll]["base"]
            if base not in deps:
                deps.append(base)
        if deps:
            m.update(dependencies=deps, links=links)
    return missing


def bind(dest, plan, rel, all_meta, variants, override=None):
    main = override or rel["player"]
    first = all_meta[main["image"]]
    result = {k: first[k] for k in ("source", "entry", "imageBase", "fpuPrecisionBits", "firstFreeThunk")}
    layout = result["layout"] = dict(first["layout"])
    modules = result["modules"] = []
    names = result["thunks"] = {}
    hooks = result["hooks"] = {}
    result["eh"] = {"stubs": {}, "guardBodies": {}}
    offset = 0
    side = sorted(rel["dlls"].values(), key=lambda r: plan["images"][r["image"]]["base"])
    if override and main["path"].casefold().endswith("comic32.exe"):
        side = []
    prev = 0
    for rec in [main] + side:
        key = rec["image"]
        local = all_meta[key]
        m = dict(local["modules"][0])
        if m["base"] < prev:
            raise ValueError(f"Overlapping modules for issue {rel['id']} at {rec['path']}")
        prev = m["base"] + m["size"]
        m.update(rec)
        m.update(variants[m["sha256"]])
        prefix = f"images/{key}/game"
        m.update(name=Path(m["path"]).stem, file=Path(m["path"]).name, tableBase=offset,
                 tableCount=local["tableCount"], wasm=prefix+".wasm", codeMap=prefix+".codemap.bin")
        modules.append(m)
        for k, v in local["thunks"].items():
            if k in names and names[k] != v:
                raise ValueError(f"Thunk conflict {k} / {v}")
            names[k] = v
        hooks.update(local["hooks"])
        result["eh"]["stubs"].update(local["eh"]["stubs"])
        result["eh"]["guardBodies"].update({str(k): v+offset for k,v in local["eh"]["guardBodies"].items()})
        offset += local["tableCount"]
    if offset > 65536:
        raise ValueError(f"Table exhausted at {offset} for issue {rel['id']}")
    result["release"] = rel["id"]
    result["tableCount"] = offset
    layout["IMAGE_END"] = prev
    missing = resolve(modules, all_meta)
    if missing:
        result["unresolvedImports"] = missing
    return result


def link(dest, plan, releases):
    all_meta, reports = {}, {}
    for k in plan["images"]:
        root = image_dir(dest, k)
        checks = read(root / "built.json")
        for f, digest in checks["files"].items():
            if sha256((root / f).read_bytes()).hexdigest() != digest:
                raise ValueError(f"Stale {f} at {root}")
        all_meta[k] = read(root / "game.meta.json")
        reports[k] = read(root / "report.json")["coverage"]
    inventory = {r["sha256"]:r for r in read(INVENTORY)}
    overlays = variants(plan, releases, inventory)
    print("Verified raw PE variants", len(overlays), flush=True)
    stats = Counter()
    for r in reports.values():
        stats.update(r["byStatus"])
    bindings, max_table, missing, repairs = [], 0, [], []
    for rel in releases:
        idx = rel["id"]
        result = bind(dest, plan, rel, all_meta, overlays)
        for n, other in enumerate(rel["separate"]):
            extra = bind(dest, plan, rel, all_meta, overlays, override=other)
            subpath = f"{idx}/aux-{n}.meta.json"
            write(dest / subpath, extra)
            result.setdefault("auxiliary", []).append(dict(path=other["path"], meta=subpath))
        for m in result["modules"]:
            bindings.append([idx, m["path"], m["sha256"], m["group"], m["image"],
                             f'{m["base"]:08x}', m["tableBase"], m["tableCount"]])
            if "repair" in m:
                repairs.append(dict(release=idx, path=m["path"], original=m["sha256"], **m["repair"]))
        if result.get("unresolvedImports"):
            missing.append([idx, result["unresolvedImports"]])
        max_table = max(max_table, result["tableCount"])
        write(dest / str(idx) / "game.meta.json", result)
    with (dest / "modules.tsv").open("w", newline="") as stream:
        writer = csv.writer(stream, delimiter="\t", lineterminator="\n")
        writer.writerow(["release", "path", "sha256", "source_group", "image", "base", "table_base", "table_count"])
        writer.writerows(bindings)
    summary = dict(releases=len(releases), bindings=len(bindings), images=len(plan["images"]),
                   rawVariants=len(overlays), peakTableSlots=max_table, byStatus=stats, repairs=repairs,
                   unresolvedImports=missing, imagesWithDirectGaps=sum(bool(r["potentialDirectGaps"]) for r in reports.values()),
                   interpreterTargets=sum(r["interpreterTargets"] for r in reports.values()))
    if any(i != r["id"] for i, r in enumerate(releases)):
        summary["releaseIds"] = [r["id"] for r in releases]
    write(dest / "summary.json", summary)
    write(dest / "coverage.json", reports)
    print("Linked", len(releases), "releases, peak table", max_table, "missing imports", len(missing), flush=True)
