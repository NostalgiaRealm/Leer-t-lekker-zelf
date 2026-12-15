"""Reconcile Ghidra instruction bytes and entry points with staged PE files.

Use re-python in the project root. A subset audit takes module IDs and only
prints results. The full audit writes native/audit.json with remaining warnings.
"""

import json
import re
import sys
from collections import Counter
from pathlib import Path

import pefile
from batch import INDEX, NATIVE, WORK, csvrows, digest, now, read, require, write

LINE = re.compile(rb"^([0-9a-f]{8})  ([0-9a-f]{2,30})( +)\S")
LOG_FLAGS = {
    "osgi_cache": ("Unable to cache bundle info", "to bundle archive."),
    "java_deprecation": ("sun.misc.Unsafe", "reporting this to the maintainers"),
    "ghidra_noreturn_names": ("Ignoring leading '_' chars on no-return name",),
    "decompiler": ("Decompiling ",),
    "missing_function": ("Invalid or missing function",),
    "mingw": ("MinGW pseudo-relocation",),
    "invalid_png": ("Invalid PNG data",),
    "export_match": ("Existing exports file",),
    "section_after_eof": ("begins after end of file!",),
    "dialog_resource": ("buffer error: null (DialogResourceDataType)",),
}


def compare(path, image, base, supplement=False):
    mismatches = []
    count = size = 0
    prev = 0
    with path.open("rb") as f:
        for line in f:
            m = LINE.match(line)
            if not m:
                continue
            va, raw, space = m.groups()
            if len(space) != (2 if supplement else max(1, 21 - len(raw))) or len(raw) % 2:
                continue
            address = int(va, 16)
            if not supplement:
                require(address >= prev, f"{path} overlapping instruction {va!r}")
            op = bytes.fromhex(raw.decode("ascii"))
            prev = address + len(op)
            offset = address - base
            actual = image[offset : offset + len(op)]
            if op != actual:
                mismatches.append(
                    {"va": va.decode("ascii"), "ghidra": op.hex(), "image": actual.hex()}
                )
            count += 1
            size += len(op)
    return count, size, mismatches


def analyze(key, native=NATIVE):
    out = native / key
    rec = read(out / "verified.json")
    path = Path(rec["path"])
    summary = rec["summary"]
    require(key == rec["id"] and digest(path) == rec["sha256"], key)
    funcs = {x["address"]: x for x in csvrows(out / "functions.csv")}
    entry = rec["entry_address"]
    call_types = Counter()
    for c in csvrows(out / "calls.csv"):
        target = c["target"]
        if not target:
            kind = "indirect_or_unresolved"
        elif target.startswith("EXTERNAL:"):
            kind = "external"
        elif target in funcs:
            kind = "local_entry"
        else:
            kind = "other"
        call_types[kind] += 1
    flags = Counter()
    diagnostics = Counter()
    recovery = {}
    logfile = WORK / "logs" / (key + ".log")
    for line in logfile.read_text(errors="replace").splitlines():
        if line.startswith("INFO  RecoverGaps.java> RECOVERGAPS "):
            recovery.update({k: int(v) for k, v in re.findall(r"([a-z_]+)=(\d+)", line)})
        if line.startswith(("ERROR", "WARN")):
            kind = next((k for k, v in LOG_FLAGS.items() if any(tag in line for tag in v)), "other")
            flags[kind] += 1
            if kind in {"decompiler", "missing_function", "invalid_png", "mingw"}:
                pcs = re.findall(r"\b[0-9a-f]{8}\b", line)
                diagnostics[" ".join([kind, *pcs])] += 1
    counts = Counter(
        c_lines_with_warnings=sum(
            b"WARNING:" in line for line in (out / "decompiled.c").read_bytes().splitlines()
        )
    )
    with pefile.PE(str(path), fast_load=True) as image:
        base = image.OPTIONAL_HEADER.ImageBase
        mapped = image.get_memory_mapped_image()
        require(base + image.OPTIONAL_HEADER.AddressOfEntryPoint == int(entry, 16), key)
        primary, size, mismatch = compare(out / "disassembly.asm", mapped, base)
        require(
            primary == summary["instructions"],
            f"{key} listing {primary} vs summary {summary['instructions']}",
        )
        counts.update(
            primary_instructions=primary,
            primary_instruction_bytes=size,
            primary_mismatch=len(mismatch),
        )
        side = native / "supplements" / key
        more = []
        if (side / "verified.json").is_file():
            extra, extent, more = compare(side / "disassembly.asm", mapped, base, True)
            verified = read(side / "verified.json")
            require(
                extra == verified["counts"].get("instructions", 0)
                and extent == verified["counts"].get("candidate_bytes", 0),
                key,
            )
            counts.update(
                supplement_instructions=extra,
                supplement_instruction_bytes=extent,
                supplement_mismatch=len(more),
            )
        if entry in funcs:
            status = funcs[entry]["status"]
        elif image.OPTIONAL_HEADER.AddressOfEntryPoint == 0:
            status = "no_entry"
        else:
            status = "unresolved"
    return {
        "id": key,
        "sha256": rec["sha256"],
        "entry": entry,
        "status": status,
        "counts": counts,
        "call_types": call_types,
        "log_flags": flags,
        "log_sha256": digest(logfile),
        "recovery": recovery,
        "diagnostic_addresses": diagnostics,
        "first_differences": (mismatch + more)[:10],
    }


def main():
    subset = sys.argv[1:]
    keys = subset or [r["id"] for r in read(INDEX / "pe-batch.json")]
    if not subset:
        require(
            (NATIVE / "supplements" / "coverage.json").is_file(),
            "Run the supplemental analysis first",
        )
    rows = []
    totals = Counter()
    statuses = Counter()
    call_types = Counter()
    log_flags = Counter()
    for key in keys:
        row = analyze(key)
        rows.append(row)
        totals.update(row["counts"])
        statuses[row["status"]] += 1
        log_flags.update(row["log_flags"])
        call_types.update(row["call_types"])
        print(json.dumps(row), flush=True)
    stats = {
        "totals": totals,
        "entry_status": statuses,
        "call_types": call_types,
        "log_flags": log_flags,
    }
    print(json.dumps(stats))
    if not subset:
        write(NATIVE / "audit.json", dict(at=now(), **stats, modules=rows))
    return int(
        bool(totals["primary_mismatch"] or totals["supplement_mismatch"] or statuses["unresolved"])
    )


if __name__ == "__main__":
    raise SystemExit(main())
