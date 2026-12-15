"""Reconcile saved projects with all primary function boundaries and overlapping candidates."""

import argparse
import fcntl
import os
import shutil
import subprocess
import tempfile
import time
from collections import Counter
from pathlib import Path

import pefile
from audit import compare
from batch import (
    GHIDRA,
    NATIVE,
    SCRIPTS,
    WORK,
    csvrows,
    digest,
    ghpath,
    jvm_options,
    now,
    read,
    require,
    write,
)
from supplement import tsv


def overlap(first, second):
    return any(
        a <= d and c <= b
        for a, b in (s.split("-") for s in first.split(";") if s)
        for c, d in (s.split("-") for s in second.split(";") if s)
    )


def check(entry, folder, native):
    key = entry["id"]
    source, identical, new, resized, removed = (
        (folder / "finished.tsv").read_text().strip().split("\t")
    )
    require(source == entry["sha256"], key)
    counts = Counter(
        unchanged=int(identical), added=int(new), resized=int(resized), removed=int(removed)
    )
    out = folder / "evidence"
    changed = tsv(out / "functions.tsv")
    require(
        counts["unchanged"] + counts["removed"] + counts["resized"]
        == entry["summary"]["functions"],
        key,
    )
    require(len(changed) == sum(counts[k] for k in ("added", "resized", "removed")), key)
    counts.update(f["status"] for f in changed)
    covered = []
    ref = native / "supplements" / key / "functions.tsv"
    if ref.is_file():
        for candidate in tsv(ref):
            if candidate["status"] != "unresolved":
                continue
            owners = [
                x["address"]
                for x in changed
                if overlap(x["saved_ranges"], candidate["flow_ranges"])
            ]
            covered.append(
                {
                    "candidate": candidate["address"],
                    "saved_functions": owners,
                    "same_extent": any(
                        candidate["flow_ranges"] == x["saved_ranges"] for x in changed
                    ),
                }
            )
            counts["overlap_candidates"] += 1
            if owners:
                counts["overlaps_identified"] += 1
    artifacts = {}
    if changed:
        with pefile.PE(entry["path"], fast_load=True) as pe:
            ins, nbytes, mismatch = compare(
                out / "disassembly.asm",
                pe.get_memory_mapped_image(),
                pe.OPTIONAL_HEADER.ImageBase,
                True,
            )
            require(not mismatch and ins == sum(int(c["instructions"]) for c in changed), key)
            counts.update(listed_instructions=ins, listed_bytes=nbytes)
        artifacts = {p.name: digest(p) for p in sorted(out.iterdir())}
        out.rename(native / "saved" / key)
    return {
        "id": key,
        "sha256": source,
        "counts": dict(counts),
        "overlaps": covered,
        "artifacts": artifacts,
    }


def batch(entries, native):
    with tempfile.TemporaryDirectory(prefix="saved-", dir=WORK) as tmp:
        stage = Path(tmp).resolve().relative_to(Path.cwd())
        queue = []
        for entry in entries:
            key = entry["id"]
            project = stage / key / "project"
            shutil.copytree(native / key / "project", project)
            evidence = stage / key / "evidence"
            evidence.mkdir()
            (stage / key / "primary.tsv").write_text(
                "".join(
                    f"{r['address']}\t{r['body_ranges']}\n"
                    for r in csvrows(native / key / "functions.csv")
                )
            )
            queue.append(
                [
                    entry["sha256"],
                    ghpath(project),
                    key,
                    entry["summary"]["program"],
                    ghpath(evidence),
                ]
            )
        tasks = stage / "jobs.tsv"
        tasks.write_text("".join("\t".join(row) + "\n" for row in queue))
        log = WORK / "logs" / ("saved-" + queue[0][2] + "-" + str(time.time_ns()) + ".log")
        args = [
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
            ghpath(SCRIPTS / "saved"),
            "-postScript",
            "ExportSaved.java",
            ghpath(tasks),
        ]
        with log.open("wb") as stream:
            subprocess.run(
                args,
                env=dict(
                    os.environ,
                    GHIDRA_HEADLESS_MAXMEM="1900M",
                    GHIDRA_HEADLESS_JAVA_OPTIONS=jvm_options(2, "saved"),
                ),
                stdout=stream,
                stderr=subprocess.STDOUT,
                check=True,
            )
        require("SAVED BATCH COMPLETE" in log.read_text(errors="replace"), log)
        for entry in entries:
            result = check(entry, stage / entry["id"], native)
            print(now(), entry["id"], result["counts"], flush=True)
            write(WORK / "saved" / (entry["id"] + ".json"), result)
            yield result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--packed", action="store_true")
    args = parser.parse_args()
    native = NATIVE / "packed" if args.packed else NATIVE
    destination = native / "saved"
    lock = (WORK / "saved.lock").open("a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    destination.mkdir(exist_ok=True)
    (WORK / "saved").mkdir(exist_ok=True)
    records = (
        [read(native / r["id"] / "verified.json") for r in read(native / "analysis-images.json")]
        if args.packed
        else read(native / "coverage.json")["modules"]
    )
    require(
        len(records) == len(read(native / "supplements" / "coverage.json")["modules"]),
        "Complete primary and supplement first",
    )
    summary = []
    pending = []
    for rec in records:
        key = rec["id"]
        receipt = WORK / "saved" / (key + ".json")
        if receipt.is_file():
            obj = read(receipt)
            require(
                rec["sha256"] == obj["sha256"]
                and all(
                    digest(destination / key / p) == value for p, value in obj["artifacts"].items()
                ),
                key,
            )
            summary.append(obj)
        else:
            pending.append(rec)
    for i in range(0, len(pending), 22):
        summary.extend(batch(pending[i : i + 22], native))
    totals = Counter()
    for rec in summary:
        totals.update(rec["counts"])
    print(now(), totals, flush=True)
    write(
        destination / "coverage.json",
        {"at": now(), "totals": totals, "modules": sorted(summary, key=lambda x: x["id"])},
    )


if __name__ == "__main__":
    main()
