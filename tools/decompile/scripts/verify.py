"""Cross-check disk sectors, decoded media records, plugin links and script outputs."""

import gzip
import json
import re
import zlib
from collections import Counter, defaultdict
from pathlib import Path, PureWindowsPath

from data import OUT, at, digest, files, read, store
from flash import AW, check
from movie import Movie, walk_actions

S = OUT / "swf"


def check_linked(sources, movies):
    plugins = read(AW / "plugins.json")
    physical = defaultdict(list)
    for h, rows in sources.items():
        for r in rows:
            p = Path(r["path"])
            if p.suffix.lower() == ".swf":
                physical[r["root"]].append((p, h))
    literal = {(r["file"], r["record"], r["offset"]): r for r in read(S / "decoded-links.json")}
    records = {}
    embedded = {
        (x["file"], x["record"]): h
        for h, item in movies.items()
        for x in item["sources"]
        if x["location"] == "decodedRecord"
    }
    selected = []
    counter = Counter()
    for icon in plugins:
        if icon["plugin"] != "flash":
            continue
        row = dict(icon)
        h = icon["sha256"]
        rid = icon["media_record"]
        if h not in records:
            with gzip.open(AW / "records" / (h + ".json.gz")) as stream:
                records[h] = {r[0]: r for r in json.load(stream)["records"]}
        r = records[h][rid]
        b = at(h, r[2], r[3])
        if r[5]:
            b = zlib.decompress(b)
        assert (
            r[1] == 59
            and digest(b) == r[-1] == icon["media_sha256"]
            and len(b) == r[4] == icon["media_bytes"]
        )
        assert r[2] == icon["media_file_offset"]
        name = json.loads(icon["filename_expression"])
        row["originalName"] = name
        basename = PureWindowsPath(name).name.casefold()
        prefix = [
            x
            for (c, i, off), x in literal.items()
            if c == h
            and i == icon["property_record"]
            and off >= icon["property_offset"]
            and x.get("basename", "").casefold() == basename
        ]
        assert prefix, (h, icon)
        row["pathOffset"] = min(x["offset"] for x in prefix)
        if b == b"\x00\x00\x00\x08FLLK":
            row["storage"] = "external"
        else:
            assert b[12:15] == b"FWS" and int.from_bytes(b[8:12], "big") + 12 == len(b)
            movie = embedded.pop((h, rid))
            assert digest(b[12:]) == movie
            row.update(storage="embedded", movie=movie)
        row["copies"] = []
        for location in sources[h]:
            root = location["root"]
            options = physical[root]
            origin = Path(location["path"])
            entry = {"path": str(origin), "root": root}
            if row["storage"] == "external":
                expected = origin.parent.joinpath(*PureWindowsPath(name).parts)
                options_found = [
                    (str(p), k) for p, k in options if str(p).casefold() == str(expected).casefold()
                ]
                method = "relative"
                if not options_found:
                    options_found = [
                        (str(p), k) for p, k in options if p.name.casefold() == basename
                    ]
                    method = "same issue basename"
                if not options_found and origin.parent.name.lower().endswith(".zip.files"):
                    candidate = origin.parent.parent.joinpath(*PureWindowsPath(name).parts)
                    options_found = [
                        (str(p), k)
                        for group in physical.values()
                        for p, k in group
                        if str(p).casefold() == str(candidate).casefold()
                    ]
                    method = "outside nested zip, matching relative path on enclosing media"
                assert len(options_found) == 1, (icon, entry, options_found)
                filename, movie = options_found[0]
                entry.update(match=method, mediaPath=filename, movie=movie)
                assert movie in movies
                counter[method] += 1
            else:
                entry["identicalLooseCopies"] = [str(p) for p, k in options if k == row["movie"]]
                counter["embedded"] += 1
            row["copies"].append(entry)
        selected.append(row)
    assert not embedded
    assert len(literal) == len(selected)
    assert len({(i["sha256"], i["property_record"], i["pathOffset"]) for i in selected}) == len(
        selected
    )
    store(S / "bindings.json", selected)
    return {"icons": Counter(x["storage"] for x in selected), "copies": counter}


def frame_sequence(h, tags):
    # Compare actual compressed bitmap bodies referenced by shape styles, in PlaceObject order.
    images = {x["character"]: x["remaining"][2] for x in tags if x["code"] in (20, 35, 36)}
    shapes = {
        x["character"]: [
            images[f["bitmap"]]
            for s in x["shape"]["styles"]
            for f in s["fills"]
            if f.get("bitmap") in images
        ]
        for x in tags
        if "shape" in x
    }
    return [
        {"frame": t["frame"], "offset": t["offset"], "bitmap": h}
        for t in tags
        if t["code"] == 26
        for h in shapes.get(t.get("character"), [])
    ]


def verify_movies(items):
    checks = read(S / "ruffle.json")
    sequences = {}
    actions = 0
    blocks = 0
    counts = Counter()
    for h, info in items.items():
        d = S / h
        m = Movie((d / "movie.swf").read_bytes())
        assert digest(m.raw) == h and check(m, d)["tagsWithoutEnd"] == checks[h]["tagsWithoutEnd"]
        assert m.tags == read(d / "tags.json")
        if info["role"] == "issue timeline":
            assert not m.blocks
            assert not (
                {"DefineButton", "DefineButton2", "DoAction", "DoInitAction", "DoABC"}
                & set(m.counts)
            )
            sequences[h] = frame_sequence(h, m.tags)
            counts.update(m.counts)
        for k, r in m.blocks.items():
            blocks += 1
            p = d / "avm1" / (f"{k:08x}.avm1")
            assert m.data[k : r["end"]] == p.read_bytes()
            row = read(p.with_suffix(".json"))
            assert row["actions"] == r["actions"]
            actions += sum(1 for _ in walk_actions(row["actions"]))
            for name in row["matchingExports"]:
                a = d / "jpexs" / name
                assert a.stat().st_size > 0 and "decompilation error" not in a.read_text().lower()
                text = a.with_suffix(".pcode").read_text()
                raw = bytes.fromhex("".join(re.findall("^; ([0-9a-fA-F ]+)$", text, re.MULTILINE)))
                assert digest(raw) == r["sha256"]
        for hit in info["sources"]:
            if hit["location"] == "decodedRecord":
                continue
            n = len(m.raw)
            if hit["location"] == "projector":
                exe = zlib.decompress(at(hit["file"], hit["fileOffset"], hit["storedBytes"]))
                assert digest(exe) == hit["projector"]
                b = exe[hit["offset"] : hit["offset"] + n]
            elif hit["location"] == "discSectors":
                b = at(hit["file"], hit["offset"], (n + 2047) // 2048 * 2352)
                b = b"".join(b[i : i + 2048] for i in range(0, len(b), 2352))[:n]
            else:
                b = at(hit["file"], hit["offset"], n)
            assert m.raw == b
    comparisons = {}
    for h, sequence in sequences.items():
        hashes = [s["bitmap"] for s in sequence]
        related = []
        for k, other in sequences.items():
            if k == h:
                continue
            different = [s["bitmap"] for s in other]
            common = len(set(hashes) & set(different))
            if common:
                related.append(
                    {
                        "movie": k,
                        "common": common,
                        "reversed": hashes == different[::-1],
                        "sameOrder": hashes == different,
                    }
                )
        comparisons[h] = {"placements": sequence, "related": related}
    store(S / "bitmap-order.json", comparisons)
    assert sum(r["verifiedInstructions"] for r in checks.values()) == actions
    return {
        "unique": len(items),
        "roles": Counter(r["role"] for r in items.values()),
        "gameTimelines": len(sequences),
        "gameTags": counts,
        "actionBlocks": blocks,
        "instructions": actions,
        "physical": Counter(s["location"] for i in items.values() for s in i["sources"]),
    }


def main():
    report = {}
    inv = files()
    report["distinctInputs"] = len(inv)
    report["inventoryBytes"] = sum(r[2] for r in inv.values())
    report["occurrences"] = sum(r[3] for r in inv.values())
    with gzip.open(OUT / "sources.json.gz") as stream:
        sources = json.load(stream)["origins"]
    items = read(S / "items.json")
    report["links"] = check_linked(sources, items)
    report["flash"] = verify_movies(items)
    media = read(OUT / "director/items.json")
    for h, i in media.items():
        assert not i["scripts"] and not i["scriptIds"] and not i["nonemptyScriptSource"]
        assert not {"Lctx", "Lnam", "Lscr"}.intersection(i["chunkCounts"])
        assert digest((OUT / "director" / h / "source.rifx").read_bytes()) == h
        assert all(w["kind"] == "missingFinalPad" for w in i["issues"])
    report["director"] = {
        "movies": len(media),
        "cast": sum(r["castCount"] for r in media.values()),
        "missingFinalPad": sum(bool(r["issues"]) for r in media.values()),
    }
    directory = OUT / "ancillary"
    anc = read(directory / "items.json")
    private = read(Path("work/decompile/script-exclusions.json"))
    origins = Counter()
    for h, item in anc.items():
        origins.update(
            {
                k: sum(Path(s["path"]).suffix.lower() == "." + k for s in sources[h])
                for k in item["types"]
            }
        )
        if h not in private and "sea" not in item["types"]:
            assert digest((directory / "bytes" / (h + ".bin")).read_bytes()) == h
    html = [r for r in anc.values() if "titles" in r]
    report["help"] = {
        "distinctPages": len(html),
        "copies": origins["html"] + origins["htm"],
        "blocks": sum(v["blocks"] for v in html),
        "handlers": sum(v["handlers"] for v in html),
        "uniqueScripts": len(list((directory / "javascript").glob("*.js.txt"))),
    }
    report["print"] = {
        "templates": sum(bool({"mpf", "mbk"} & set(v["types"])) for v in anc.values()),
        "templateCopies": origins["mpf"] + origins["mbk"],
        "scripts": sum("mycode.txt" in v["types"] for v in anc.values()),
        "copies": len(read(directory / "printing.json")),
        "unresolved": sum(not r["resolved"] for r in read(directory / "printing.json")),
    }
    buttons = read(OUT / "menu/buttons.json")
    assert len([b for b in buttons if b["event"] == "OnClick" and b.get("resolved")]) == 58
    report["menu"] = {
        "projects": len(read(OUT / "menu/items.json")),
        "events": Counter(b["event"] for b in buttons),
        "unresolved": sum("resolved" not in b for b in buttons),
    }
    store(OUT / "verification.json", report)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
