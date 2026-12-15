"""Decompile the checked analysis images separately from the packed inputs."""

import argparse
import fcntl
from pathlib import Path

import pefile
from audit import compare
from batch import WORK, csvrows, digest, now, read, require, run_one, write
from screensaver import PUBLIC


def analyze(rec, audit):
    require(digest(Path(rec["source_path"])) == rec["source_sha256"], rec["source_id"])
    item = run_one(rec, audit, PUBLIC)
    key = rec["id"]
    folder = PUBLIC / key
    with pefile.PE(rec["path"], fast_load=True) as image:
        ins, extent, differences = compare(
            folder / "disassembly.asm", image.get_memory_mapped_image(), rec["base"]
        )
        require(not differences and ins == item["summary"]["instructions"], key)
    funcs = {f["address"]: f for f in csvrows(folder / "functions.csv")}
    targets = [item["entry_address"], *(e["address"] for e in rec["exports"])]
    missing = [a for a in targets if a not in funcs]
    result = {
        "source_id": rec["source_id"],
        "analysis_id": key,
        "program": item["summary"]["program"],
        "summary": item["summary"],
        "rows": item["rows"],
        "entry": item["entry_address"],
        "export_entries": targets[1:],
        "missing": missing,
        "matched_instruction_bytes": extent,
    }
    print(now(), key, "missing", missing, "matches", extent, flush=True)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audit", action="store_true")
    args = parser.parse_args()
    lock = (WORK / "packed.lock").open("a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    entries = read(PUBLIC / "analysis-images.json")
    results = [analyze(rec, args.audit) for rec in entries]
    write(PUBLIC / "coverage.json", {"images": results})
    return int(any(x["missing"] or x["summary"]["assembly_only"] for x in results))


if __name__ == "__main__":
    raise SystemExit(main())
