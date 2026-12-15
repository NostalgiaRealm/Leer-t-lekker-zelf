#!/usr/bin/env python3
"""Restartable headless Ghidra export. Invoke at the Learning Land project root."""

import argparse
import concurrent.futures
import csv
import fcntl
import hashlib
import json
import os
import re
import subprocess
import threading
import time
from datetime import datetime
from pathlib import Path

ROOT = Path.cwd()
ANALYSIS = Path("original-game-decompiled")
INDEX = ANALYSIS / "index"
NATIVE = ANALYSIS / "native"
WORK = Path("work/ghidra")
SCRIPTS = Path("tools/decompile/ghidra")
GHIDRA = Path(os.environ.get(
    "GHIDRA_HEADLESS", "work/ghidra_12.1.4_PUBLIC/support/analyzeHeadless"
)).resolve()
ISSUE1 = "4c4550366a811e53"
TABLES = (
    "analysis_errors",
    "calls",
    "code_gaps",
    "data_refs",
    "exports",
    "failed_functions",
    "functions",
    "imports",
    "instructions_outside_functions",
    "noreturn_functions",
    "sections",
    "strings",
    "symbols",
    "unreachable_after_noreturn",
)


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def write(path, doc):
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(doc, indent=2, ensure_ascii=True) + "\n")
    temp.replace(path)


def read(path):
    return json.loads(path.read_bytes())


def plan(index):
    rows = read(index)
    if index.name == "pe-representatives.json":
        all_inputs = {r["id"]: r for r in read(INDEX / "native-inventory.json")}
        first = {}
        for row in rows:
            key = row["code_sha256"]
            if key not in first or all_inputs[first[key]["id"]].get("truncated_sections"):
                first[key] = row
        rows = list(first.values())
    require(len(rows) == len({r["id"] for r in rows}), "Duplicate representative")
    for r in rows:
        path = Path(r["path"])
        require(re.fullmatch("[a-f0-9]{64}", r["sha256"]) and r["id"] == r["sha256"][:16], r)
        require(
            not path.is_absolute()
            and ".." not in path.parts
            and path.resolve().is_relative_to(ROOT),
            r,
        )
    return sorted(
        rows,
        key=lambda r: (
            r["id"] != ISSUE1,
            not r["path"].startswith("work/nl/files/1/1/"),
            -r.get("code_bytes", 0),
        ),
    )


def ghpath(p):
    # Ghidra's ProjectLocator forbids commas, including the ones in our project root.
    return str(Path("/proc/self/cwd") / p)


def jvm_options(cores, slot):
    # Ghidra uses a writable OSGi bundle cache inside application.settingsdir.
    # A separate directory per concurrent worker prevents cache races.
    settings = WORK / "settings" / slot
    settings.mkdir(parents=True, exist_ok=True)
    return f"-XX:ActiveProcessorCount={cores} -Dapplication.settingsdir={ghpath(settings)}"


def launch(r, out, log, retry):
    key = r["id"]
    threads = 5 if not retry else 3
    heap = "2600M" if not retry else "3000M"
    args = [
        "systemd-run",
        "--user",
        "--quiet",
        "--collect",
        "--wait",
        "--unit=learningland-ghidra-" + key,
        "--working-directory=" + str(ROOT),
        "--property=MemoryMax=4352M",
        "--property=MemorySwapMax=0",
        "--property=RuntimeMaxSec=5400",
        "--property=StandardOutput=append:" + str(ROOT / log),
        "--property=StandardError=inherit",
        "--setenv=GHIDRA_HEADLESS_MAXMEM=" + heap,
        "--setenv=GHIDRA_HEADLESS_JAVA_OPTIONS="
        + jvm_options(threads, threading.current_thread().name),
        str(GHIDRA),
        ghpath(out / "project"),
        key,
        "-import",
        ghpath(Path(r["path"])),
        "-max-cpu",
        str(threads),
        "-scriptPath",
        ghpath(SCRIPTS),
        "-postScript",
        "RecoverGaps.java",
        ghpath(out),
        "0",
        "-postScript",
        "ExportModule.java",
        ghpath(out),
        "0",
        str(threads),
    ]
    write(WORK / "commands" / (key + ".json"), {"started": now(), "argv": args})
    subprocess.run(args, check=True)


def csvrows(path):
    with path.open(newline="") as f:
        yield from csv.DictReader(f)


def verify(r, out, log):
    key = r["id"]
    summary = read(out / "summary.json")
    require(
        summary["ghidra_version"] == "12.1.4" and summary["language"] == "x86:LE:32:default",
        summary,
    )
    require(
        summary["program"] == Path(r["path"]).name and int(summary["image_base"], 16) == r["base"],
        summary,
    )
    logfile = log.read_text(errors="replace")
    for msg in (
        "RECOVERGAPS seeds=",
        "EXPORT COMPLETE functions=",
        "REPORT: Save succeeded for:",
        "REPORT: Import succeeded",
    ):
        require(msg in logfile, "Missing log marker " + msg)
    project = out / "project"
    require(
        (project / (key + ".gpr")).is_file()
        and (project / (key + ".rep")).is_dir()
        and not list(project.glob("*.lock*")),
        project,
    )
    for name in (
        *[k + ".csv" for k in TABLES],
        "recovered_functions.tsv",
        "disassembly.asm",
        "decompiled.c",
    ):
        require((out / name).stat().st_size > 0, name)
    functions = list(csvrows(out / "functions.csv"))
    require(
        len(functions) == summary["functions"] == summary["decompiled"] + summary["assembly_only"],
        key,
    )
    require(len(functions) == len({f["address"] for f in functions}), "duplicate function entry")
    require(sum(f["status"] == "assembly_only" for f in functions) == summary["assembly_only"], key)
    text = (out / "decompiled.c").read_bytes().split(b"\n")
    end = 0
    for func in functions:
        i, j = int(func["c_line_start"]), int(func["c_line_end"])
        require(
            i > end
            and j <= len(text)
            and b" @ " + func["address"].encode() + b" ==== " in text[i - 1],
            str((key, i, func)),
        )
        end = j
    counts = {
        k: sum(1 for _ in csvrows(out / (k + ".csv")))
        for k in (
            "exports",
            "imports",
            "calls",
            "data_refs",
            "symbols",
            "strings",
            "failed_functions",
            "analysis_errors",
        )
    }
    require(
        counts["failed_functions"] == summary["assembly_only"]
        and counts["strings"] == summary["strings"]
        and counts["analysis_errors"] == summary["error_bookmarks"],
        counts,
    )
    require(
        sum(int(f["length"]) for f in csvrows(out / "code_gaps.csv"))
        == summary["executable_bytes_without_instructions"],
        key,
    )
    with (out / "disassembly.asm").open("rb") as f:
        listed = sum(1 for line in f if re.match(rb"^[0-9a-f]{8}  [0-9a-f]{2,30} +", line))
    require(listed >= summary["instructions"], f"Listing count {listed} below instruction count")
    gaps = summary["executable_bytes_without_instructions"]
    mixed = (
        gaps
        - summary["gap_padding_bytes"]
        - summary["gap_defined_data_bytes"]
        - summary["gap_ambiguous_bytes"]
    )
    require(mixed >= 0, key)
    files = {
        str(p.relative_to(out)): {"size": p.stat().st_size, "sha256": digest(p)}
        for p in sorted(out.rglob("*"))
        if p.is_file() and p.name != "verified.json"
    }
    require(any(k.endswith(".gbf") for k in files), "Missing Ghidra database")
    receipt = {
        "verified": now(),
        "id": key,
        "path": r["path"],
        "sha256": r["sha256"],
        "code_sha256": r["code_sha256"],
        "mapped_sha256": r["mapped_sha256"],
        "entry_address": f"{r['base'] + r['entry_rva']:08x}",
        "summary": summary,
        "rows": counts,
        "gap_defined_in_mixed_ranges": mixed,
        "artifacts": files,
    }
    write(out / "verified.json", receipt)
    return receipt


def active(key):
    return (
        subprocess.run(
            [
                "systemctl",
                "--user",
                "is-active",
                "--quiet",
                "learningland-ghidra-" + key + ".service",
            ],
            check=False,
        ).returncode
        == 0
    )


def run_one(r, audit, native=NATIVE):
    key = r["id"]
    out = native / key
    log = WORK / "logs" / (key + ".log")
    require(digest(Path(r["path"])) == r["sha256"], "Input digest mismatch " + r["path"])
    while active(key):
        time.sleep(5)
    receipt = out / "verified.json"
    if receipt.is_file():
        record = read(receipt)
        require(record["sha256"] == r["sha256"] and record["code_sha256"] == r["code_sha256"], key)
        for k, v in record["artifacts"].items():
            file = out / k
            require(
                file.is_file()
                and file.stat().st_size == v["size"]
                and (not audit or digest(file) == v["sha256"]),
                f"Changed artifact {file}",
            )
        return record
    if (
        (out / "summary.json").is_file()
        and log.is_file()
        and "REPORT: Import succeeded" in log.read_text(errors="replace")
    ):
        return verify(r, out, log)
    require(not audit, "Missing output " + key)
    for attempt in range(2):
        prior = WORK / "attempts" / (key + "-" + str(time.time_ns()))
        if out.exists() or log.exists():
            prior.mkdir(parents=True)
            if out.exists():
                out.rename(prior / "output")
            if log.exists():
                log.rename(prior / "ghidra.log")
        (out / "project").mkdir(parents=True)
        start = time.monotonic()
        print(now(), "start", key, r["path"], flush=True)
        try:
            launch(r, out, log, attempt)
        except subprocess.CalledProcessError:
            if attempt == 0:
                continue
            raise
        if not (out / "summary.json").is_file() and attempt == 0:
            continue
        result = verify(r, out, log)
        print(
            now(),
            "verified",
            key,
            result["summary"]["functions"],
            "functions",
            round(time.monotonic() - start, 1),
            "seconds",
            flush=True,
        )
        return result
    raise RuntimeError(key)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index", type=Path, default=INDEX / "pe-batch.json")
    parser.add_argument("--workers", type=int, choices=range(1, 5), default=4)
    parser.add_argument("--audit", action="store_true")
    args = parser.parse_args()
    require((SCRIPTS / "batch.py").resolve() == Path(__file__).resolve(), "Start in project root")
    for d in (WORK / "logs", WORK / "commands", WORK / "attempts", NATIVE):
        d.mkdir(parents=True, exist_ok=True)
    lock = (WORK / "batch.lock").open("a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    rows = plan(args.index)
    write(WORK / "scheduled.json", rows)
    print(now(), "representatives", len(rows), "workers", args.workers, flush=True)
    good = {}
    errors = {}
    with concurrent.futures.ThreadPoolExecutor(args.workers) as pool:
        futures = {pool.submit(run_one, r, args.audit): r["id"] for r in rows}
        for fut in concurrent.futures.as_completed(futures):
            key = futures[fut]
            try:
                entry = fut.result()
                good[key] = {k: v for k, v in entry.items() if k != "artifacts"}
            except (
                OSError,
                ValueError,
                RuntimeError,
                subprocess.SubprocessError,
                csv.Error,
                KeyError,
            ) as exc:
                errors[key] = str(exc)
                print(now(), "failed", key, str(exc), flush=True)
            write(
                WORK / "status.json",
                {
                    "at": now(),
                    "scheduled": len(rows),
                    "verified": len(good),
                    "errors": errors,
                    "completed": sorted(good),
                },
            )
    totals = {
        k: sum(e["summary"][k] for e in good.values())
        for k in (
            "functions",
            "decompiled",
            "assembly_only",
            "instructions",
            "executable_bytes",
            "gap_ambiguous_bytes",
            "error_bookmarks",
        )
    }
    report = {
        "at": now(),
        "input_index": str(args.index),
        "representatives": len(rows),
        "verified": len(good),
        "errors": errors,
        "totals": totals,
        "modules": [good[r["id"]] for r in rows if r["id"] in good],
    }
    write(NATIVE / "coverage.json", report)
    print(now(), "completed", len(good), "errors", len(errors), totals, flush=True)
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
