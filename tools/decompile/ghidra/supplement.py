"""Reconcile Capstone candidates with independent Ghidra instruction and body checks.

Run with re-python at the project root after the primary batch. All sessions use
temporary database copies and leave the verified projects intact.
"""

import argparse
import csv
import fcntl
import os
import shutil
import subprocess
import tempfile
import time
from collections import Counter
from pathlib import Path

from batch import (
    GHIDRA,
    NATIVE,
    SCRIPTS,
    WORK,
    digest,
    ghpath,
    jvm_options,
    now,
    read,
    require,
    write,
)
from candidates import collect


def tsv(path):
    with path.open(newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


def verify(key, out, native):
    base = read(native / key / "verified.json")
    require((out / "source.sha256").read_text().strip() == base["sha256"], key)
    seeds = tsv(out / "seeds.tsv")
    functions = tsv(out / "functions.tsv")
    require(len(seeds) == len(functions), key)
    methods = Counter()
    counts = Counter()
    cfile = (out / "decompiled.c").read_text(errors="replace")
    asm = (out / "disassembly.asm").read_text(errors="replace")
    instructions = {
        line.split()[0]: line.split()[1]
        for line in asm.splitlines()
        if line and not line.startswith(";")
    }
    coverage = set()
    for proposed, actual in zip(seeds, functions, strict=True):
        addr = proposed["address"]
        require(
            all(
                actual[k] == proposed[k]
                for k in ("address", "flow_ranges", "instructions", "bytes")
            ),
            addr,
        )
        status = actual["status"]
        methods[status] += 1
        if proposed["handler_name"]:
            require(
                status == "decompiled" and f"/* {addr} {proposed['handler_name']} " in cfile, addr
            )
            counts["interpreter_targets"] += 1
        if status == "unresolved":
            continue
        require(f"/* {addr} " in cfile and addr in instructions, addr)
        for span in actual["flow_ranges"].split(";"):
            first, last = (int(x, 16) for x in span.split("-"))
            pc = first
            while pc <= last:
                require(pc not in coverage, addr)
                coverage.add(pc)
                pc += len(bytes.fromhex(instructions[f"{pc:08x}"]))
            require(pc == last + 1, addr)
        counts["candidate_bytes"] += int(actual["bytes"])
        counts["instructions"] += int(actual["instructions"])
    require(len(coverage) == len(instructions) == counts["instructions"], key)
    items = {
        p.name: {"sha256": digest(p), "size": p.stat().st_size}
        for p in sorted(out.iterdir())
        if p.is_file() and p.name != "verified.json"
    }
    return {
        "id": key,
        "sha256": base["sha256"],
        "proposed": len(seeds),
        "counts": dict(counts),
        "status": dict(methods),
        "artifacts": items,
    }


def run_batch(entries, native):
    destination = native / "supplements"
    with tempfile.TemporaryDirectory(prefix="candidates-", dir=WORK) as tmp:
        stage = Path(tmp).relative_to(Path.cwd()) if Path(tmp).is_absolute() else Path(tmp)
        queue = []
        for entry in entries:
            key = entry["id"]
            project = stage / key / "project"
            shutil.copytree(native / key / "project", project)
            out = stage / key / "evidence"
            out.mkdir()
            shutil.copy2(WORK / "candidates" / key / "seeds.tsv", out / "seeds.tsv")
            queue.append(
                [entry["sha256"], ghpath(project), key, entry["summary"]["program"], ghpath(out)]
            )
        tasks = stage / "jobs.tsv"
        tasks.write_text("".join("\t".join(row) + "\n" for row in queue))
        log = WORK / "logs" / ("candidates-" + queue[0][2] + "-" + str(time.time_ns()) + ".log")
        cmd = [
            str(GHIDRA),
            queue[0][1],
            queue[0][2],
            "-process",
            queue[0][3],
            "-readOnly",
            "-noanalysis",
            "-max-cpu",
            "2",
            "-scriptPath",
            ghpath(SCRIPTS / "supplement"),
            "-postScript",
            "ExportCandidates.java",
            ghpath(tasks),
        ]
        env = dict(
            os.environ,
            GHIDRA_HEADLESS_MAXMEM="1900M",
            GHIDRA_HEADLESS_JAVA_OPTIONS=jvm_options(2, "supplement"),
        )
        print(now(), "candidate analysis", ",".join(row[2] for row in queue), flush=True)
        with log.open("wb") as stream:
            res = subprocess.run(cmd, env=env, stdout=stream, stderr=subprocess.STDOUT, check=False)
        failed = []
        for entry in entries:
            key = entry["id"]
            partial = stage / key / "evidence"
            if not (partial / "source.sha256").is_file():
                failed.append(entry)
                continue
            try:
                summary = verify(key, partial, native)
            except (OSError, ValueError, KeyError, csv.Error):
                partial.rename(
                    WORK / "attempts" / ("supplement-" + key + "-" + str(time.time_ns()))
                )
                raise
            write(partial / "verified.json", summary)
            partial.rename(destination / key)
            print(now(), key, summary["status"], flush=True)
        if failed:
            require(
                len(failed) < len(entries) or len(entries) > 1,
                f"Candidate analysis failed for {failed[0]['id']}, see {log}",
            )
            for item in failed:
                run_batch([item], native)
        elif res.returncode != 0:
            raise ValueError(f"Ghidra exit {res.returncode}, see {log}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--block", type=int, default=10)
    parser.add_argument("--only", nargs="*")
    parser.add_argument("--packed", action="store_true")
    args = parser.parse_args()
    native = NATIVE / "packed" if args.packed else NATIVE
    destination = native / "supplements"
    require(args.block > 0, "Invalid group size")
    lock = (WORK / "supplement.lock").open("a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    destination.mkdir(exist_ok=True)
    records = read(native / "analysis-images.json" if args.packed else WORK / "scheduled.json")
    if args.only:
        records = [r for r in records if r["id"] in args.only]
    todo = []
    summary = []
    for rec in records:
        key = rec["id"]
        primary = native / key
        require((primary / "verified.json").is_file(), f"Primary pending for {key}")
        if (destination / key / "verified.json").is_file():
            require(
                verify(key, destination / key, native) == read(destination / key / "verified.json"),
                key,
            )
            continue
        result = collect(primary)
        if result["candidates"]:
            todo.append(read(primary / "verified.json"))
        else:
            summary.append({"id": key, "sha256": rec["sha256"], "proposed": 0})
    for i in range(0, len(todo), args.block):
        run_batch(todo[i : i + args.block], native)
    if not args.only:
        summary.extend(read(p) for p in sorted(destination.glob("*/verified.json")))
        require(len(summary) == len(records), "Supplement reconciliation")
        totals = Counter()
        for row in summary:
            totals.update(row.get("counts", {}))
            totals.update(row.get("status", {}))
            totals["proposed"] += row["proposed"]
        write(destination / "coverage.json", {"at": now(), "totals": totals, "modules": summary})
        print(now(), totals, flush=True)


if __name__ == "__main__":
    main()
