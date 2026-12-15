"""Reconcile initial executable gaps and orphan instructions with later evidence."""

from collections import Counter, defaultdict

import pefile
from batch import NATIVE, csvrows, digest, read, require, write
from screensaver import CURSOR, original
from supplement import tsv


def spans(rows, head, tail):
    return {i for row in rows for i in range(int(row[head], 16), int(row[tail], 16) + 1)}


def analyze(folder, key, rows):
    root = folder / key
    rec = read(root / "verified.json")
    summary = rec["summary"]
    orphan = spans(csvrows(root / "instructions_outside_functions.csv"), "start", "end_inclusive")
    noreturn = spans(csvrows(root / "unreachable_after_noreturn.csv"), "region_start", "region_end")
    gaps = list(csvrows(root / "code_gaps.csv"))
    first = min((int(g["start"], 16) for g in gaps), default=0)
    last = max((int(g["end_inclusive"], 16) for g in gaps), default=0)
    require(last - first < 100000000, key)
    current = bytearray(last - first + 1)
    for row in rows:
        for span in row["body_ranges"].split(";"):
            lo, hi = (int(x, 16) for x in span.split("-"))
            if row["source"] == "saved":
                orphan_range = range(lo, hi + 1)
            else:
                orphan_range = ()
            if orphan_range:
                for i in orphan.intersection(orphan_range):
                    orphan.remove(i)
            lo = max(lo, first)
            hi = min(hi, last)
            if lo <= hi:
                tag = b"S" if row["source"] == "supplement" else b"F"
                current[lo - first : hi - first + 1] = tag * (hi - lo + 1)
    counts = Counter(outside_primary=summary["instruction_bytes_outside_functions"])
    counts["outside_reassigned"] = counts["outside_primary"] - len(orphan)
    counts["outside_after_noreturn"] = len(orphan & noreturn)
    orphan.difference_update(noreturn)
    if key == "6e7de8d96b3f37ea":
        proof = read(NATIVE / "review" / key / "verified.json")
        require(proof["decompiled_sha256"] == digest(NATIVE / "review" / key / "decompiled.c"), key)
        require(
            orphan
            == set(range(int(proof["alternate_entry"], 16), int(proof["primary_fragment"], 16))),
            key,
        )
        counts["outside_reviewed_boundary"] = len(orphan)
        orphan.clear()
    if key == CURSOR:
        with pefile.PE(str(original(CURSOR)), fast_load=True) as image:
            require(image.get_data(0x19001, 13) == bytes.fromhex("60e803000000e9eb045d4555c3"), key)
        require(orphan == {0x1001900A}, key)
        counts["outside_packed_overlap"] = len(orphan)
        orphan.clear()
    require(not orphan, (key, orphan))
    totals = Counter()
    for gap in gaps:
        kind = gap["classification"]
        start = int(gap["start"], 16) - first
        end = start + int(gap["length"])
        if kind == "padding":
            totals["padding"] += end - start
            continue
        name = {
            "partly_defined_data": "mixed",
            "defined_data": "defined",
            "undefined_bytes_ambiguous": "ambiguous",
        }[kind]
        for tag, suffix in ((0, "remaining"), (83, "supplement"), (70, "saved")):
            totals[name + "_" + suffix] += current.count(tag, start, end)
    require(sum(totals.values()) == summary["executable_bytes_without_instructions"], key)
    require(
        sum(n for k, n in totals.items() if k.startswith("defined_"))
        == summary["gap_defined_data_bytes"],
        key,
    )
    unknown = summary["gap_ambiguous_bytes"] - sum(
        n for k, n in totals.items() if k.startswith("ambiguous_")
    )
    require(0 <= unknown <= sum(n for k, n in totals.items() if k.startswith("mixed_")), key)
    counts["original_mixed_undefined"] = unknown
    counts.update(totals)
    return {"id": key, "counts": counts}


def main():
    for folder in (NATIVE, NATIVE / "packed"):
        groups = defaultdict(list)
        for row in tsv(folder / "lookup.tsv"):
            groups[row["image"]].append(row)
        totals = Counter()
        findings = []
        for key, rows in groups.items():
            entry = analyze(folder, key, rows)
            findings.append(entry)
            totals.update(entry["counts"])
        write(folder / "gaps.json", {"totals": totals, "modules": findings})
        print(folder, totals)


if __name__ == "__main__":
    main()
