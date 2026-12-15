"""Verify recovered listings, index them, and link XCursor's seven dispatch cases to the Italian flowline."""

import csv
import gzip
import json
import re
import struct
from collections import Counter
from pathlib import Path

import pefile
from audit import analyze
from batch import NATIVE, csvrows, digest, read, require, write
from lookup import lookup
from screensaver import CURSOR, PUBLIC

IT28 = "a98a86663dccb58cfdfb586cefa6396aa3c53c6dd9af5ba3ac171503f564728d"


def xcursor(image, entries):
    project = NATIVE.parent / "authorware" / "projects" / (IT28 + ".json.gz")
    with gzip.open(project) as stream:
        flow = json.load(stream)
    icon = next(
        dict(zip(flow["icon_columns"], row, strict=True)) for row in flow["icons"] if row[0] == 6078
    )
    tag, offset, size, index = next(x for x in icon["fields"] if x[0] == 1001)
    expr = flow["expressions"][index]
    require(size == len(bytes.fromhex(expr["code"])) and index == 900, icon["id"])
    calls = list(csvrows(PUBLIC / image["id"] / "calls.csv"))
    jump_sites = [c for c in calls if c["caller"] == "100020e0"]
    with pefile.PE(image["path"], fast_load=True) as pe:
        registration = pe.get_data(0xC75C, 724).decode("ascii")
        names = re.findall(r"^\* (XC_\w+)", registration, flags=re.MULTILINE)
        cases = list(struct.unpack("<7I", pe.get_data(0x2180, 28)))
        require(pe.get_data(0x20F1, 7) == bytes.fromhex("ff248d80210010"), "jump table location")
        require(len(names) == len(cases) == len(jump_sites) == 7, "XCursor dispatch")
    dispatch = []
    for number, (name, case, call) in enumerate(
        zip(names, cases, jump_sites, strict=True), start=1
    ):
        site = int(call["call_site"], 16)
        require(case <= site < (cases[number] if number < len(cases) else 0x10002178), name)
        address = call["target"]
        source, _, line, _ = entries[address]
        windows = {
            r["call_site"]: r["target_name"]
            for r in calls
            if r["caller"] == address and "::" in r["target_name"]
        }
        exposed = [key for key, v in flow["imports"].items() if v == name]
        for slot in exposed:
            require(flow["plugins"][slot] == "XXCursor" and name + "(" in expr["text"], name)
        dispatch.append(
            {
                "method": name,
                "selector": number,
                "case": f"{case:08x}",
                "call_site": call["call_site"],
                "handler": address,
                "source": source,
                "c_line": line,
                "windows": windows,
                "authorware_slots": exposed,
            }
        )
    require(
        [slot for row in dispatch for slot in row["authorware_slots"]] == ["49", "48"],
        "XCursor imports",
    )
    write(
        PUBLIC / "xcursor.json",
        {
            "source_sha256": image["source_sha256"],
            "analysis_id": image["id"],
            "registration": "1000c75c",
            "dispatcher": "100020e0",
            "jump_table": "10002180",
            "methods": dispatch,
            "project": str(project),
            "carrier": IT28,
            "icon": icon["id"],
            "title": icon["title"],
            "tag": tag,
            "expression": index,
            "record": flow["pages"][icon["id"] // 256][1],
            "offset_in_record": icon["property_offset"] + offset,
            "expression_bytes": size,
            "text": expr["text"],
        },
    )


def main():
    saved = read(PUBLIC / "saved" / "coverage.json")
    references = {row["id"]: row for row in saved["modules"]}
    sources = Counter()
    counts = Counter()
    audit = []
    images = read(PUBLIC / "analysis-images.json")
    with (PUBLIC / "lookup.tsv").open("w", newline="") as out:
        fn = csv.writer(out, delimiter="\t", lineterminator="\n")
        fn.writerow(["image", "address", "source", "name", "c_line", "body_ranges"])
        for img in images:
            key = img["id"]
            entry = read(PUBLIC / key / "verified.json")
            require(
                digest(Path(img["source_path"])) == img["source_sha256"]
                and entry["sha256"] == img["sha256"],
                key,
            )
            funcs = lookup(entry, references[key], PUBLIC)
            if img["source_id"] == CURSOR:
                xcursor(img, funcs)
            for item in img["exports"]:
                require(item["address"] in funcs, item["address"])
            for addr, fields in sorted(funcs.items()):
                fn.writerow([key, addr, *fields])
                sources[fields[0]] += 1
            verification = analyze(key, PUBLIC)
            row = verification["counts"]
            require(
                verification["status"] == "decompiled"
                and not row["primary_mismatch"]
                and not row.get("supplement_mismatch"),
                key,
            )
            counts.update(row)
            audit.append(verification)
    counts.update(
        entries=sum(sources.values()),
        saved_project_entries=sum(sources.values()) - sources["supplement"],
        images=len(images),
    )
    files = [
        "payloads.json",
        "flashjester.json",
        "analysis-images.json",
        "coverage.json",
        "lookup.tsv",
        "xcursor.json",
        "saved/coverage.json",
        "supplements/coverage.json",
    ]
    write(
        PUBLIC / "lookup.json",
        {
            "totals": counts,
            "sources": sources,
            "modules": audit,
            "sha256": {p: digest(PUBLIC / p) for p in files},
        },
    )
    print(counts, sources)


if __name__ == "__main__":
    main()
