"""Static SWF recovery, comparing each tag census and action boundary with Ruffle."""

import ast
import gzip
import json
import lzma
import re
import shutil
import subprocess
import zlib
from collections import Counter, defaultdict
from pathlib import Path

from data import OUT, WORK, at, digest, files, from_ext, hits, path, read, store, write
from movie import Movie, walk_actions
from reference import PIN

ROOT = OUT / "swf"
AW = OUT.parent / "authorware"
RUFFLE = WORK / "ruffle/target/debug/examples/probe"


def take(container, pos, data, store_movies):
    try:
        m = Movie(data)
    except (ValueError, lzma.LZMAError, zlib.error) as e:
        container["rejected"] = str(e)
        return
    key = m.header["sha256"]
    container["movie"] = key
    if key not in store_movies:
        store_movies[key] = (m, [])
    store_movies[key][1].append(container)


def search():
    movies = {}
    sightings = []
    references = []
    for h, pos, k in hits():
        if k.startswith("swf-ref"):
            offset = max(pos - 84, 0)
            context = at(h, offset, 164)
            references.append(
                {
                    "file": h,
                    "offset": pos,
                    "kind": k,
                    "contextStart": offset,
                    "contextHex": context.hex(),
                }
            )
            continue
        if k not in ("FWS", "CWS", "ZWS"):
            continue
        row = {"file": h, "offset": pos, "location": "file", "kind": k}
        size = int.from_bytes(at(h, pos + 4, 4), "little")
        row["declared"] = size
        n = (
            8
            if size > 64 * 1024 * 1024
            else size
            if k == "FWS"
            else min(size * 2 + 1024, 64 * 1024 * 1024)
        )
        # In a raw CD track the SWF may span multiple 2048-byte user sectors.
        if k == "FWS" and path(h).suffix.lower() == ".bin" and pos % 2352 in (16, 24):
            physical = at(h, pos, (n + 2047) // 2048 * 2352)
            logical = b"".join(physical[i : i + 2048] for i in range(0, len(physical), 2352))[:n]
            assert digest(logical) in files()
            row.update(location="discSectors", stride=2352, sectorPayload=2048)
            take(row, pos, logical, movies)
        else:
            take(row, pos, at(h, pos, n), movies)
        sightings.append(row)
    for carrier in read(AW / "containers.json"):
        if not carrier.get("signatures"):
            continue
        h = carrier["sha256"]
        with gzip.open(AW / "records" / (h + ".json.gz")) as stream:
            details = json.load(stream)
        for rid, rt, pos, magic, declared, record in carrier["signatures"]:
            b = (Path("work/authorware/flash") / (record + ".bin")).read_bytes()
            r = next(r for r in details["records"] if r[0] == rid)
            assert r[1] == rt and digest(b) == record == r[-1]
            assert b[pos : pos + 4].hex() == magic
            row = {
                "file": h,
                "location": "decodedRecord",
                "record": rid,
                "recordType": rt,
                "recordSha256": record,
                "fileOffset": r[2],
                "storedBytes": r[3],
                "decodedBytes": r[4],
                "zlib": bool(r[5]),
                "offset": pos,
                "kind": b[pos : pos + 3].decode(),
                "declared": declared,
            }
            take(row, pos, b[pos:], movies)
            sightings.append(row)
    # The Spanish extra is a zlib-wrapped FlashJester projector, named independently of its installer.
    packed = OUT.parent / "native/packed"
    saver = read(packed / "flashjester.json")
    installer = read(packed / "payloads.json")
    member = next(v for v in installer["records"] if v["sha256"] == saver["sha256"])
    rec = next(v for v in saver["records"] if "swf" in v)
    exe = zlib.decompress(at(saver["sha256"], rec["payload_offset"], rec["compressed"]))
    assert len(exe) == rec["bytes"] and digest(exe) == rec["sha256"]
    addr = rec["swf"]["projector_offset"]
    payload = exe[addr:-8]
    assert exe[-8:-4] == bytes.fromhex("563412fa") and int.from_bytes(exe[-4:], "little") == len(
        payload
    )
    assert digest(payload) == rec["swf"]["sha256"]
    row = {
        "file": saver["sha256"],
        "location": "projector",
        "offset": addr,
        "kind": "FWS",
        "fileOffset": rec["payload_offset"],
        "storedBytes": rec["compressed"],
        "decodedBytes": rec["bytes"],
        "zlib": True,
        "projector": rec["sha256"],
        "declared": len(payload),
        "installer": installer["sha256"],
        "installerMember": member["name"],
    }
    take(row, addr, payload, movies)
    sightings.append(row)
    for h, rid, rt, pos, context in read(Path("work/authorware/swf-links.json")):
        references.append(
            {
                "file": h,
                "record": rid,
                "recordType": rt,
                "offset": pos,
                "contextHex": context,
                "kind": "decodedRecord",
            }
        )
    store(ROOT / "signatures.json", sightings)
    store(ROOT / "references.json", references)
    assert from_ext({".swf"}) <= {s["file"] for s in sightings if "movie" in s and s["offset"] == 0}
    return movies


def export(m, dst):
    scratch = WORK / "decompile" / m.header["sha256"]
    scratch.mkdir(parents=True, exist_ok=True)
    for fmt in ("as", "pcodehex"):
        d = scratch / fmt
        if d.exists():
            shutil.rmtree(d)
        cmd = [
            "java",
            "-Xmx1g",
            "-Djava.awt.headless=true",
            "-Duser.home=" + str((WORK / "java-home").resolve()),
            "-jar",
            WORK / "ffdec/ffdec.jar",
            "-format",
            "script:" + fmt,
            "-export",
            "script",
            d,
            dst / "movie.swf",
        ]
        with (scratch / (fmt + ".log")).open("wb") as f:
            subprocess.run(cmd, stdout=f, stderr=subprocess.STDOUT, check=True)
    matches = defaultdict(list)
    for p in sorted((scratch / "pcodehex/scripts").rglob("*.pcode")):
        key = p.relative_to(scratch / "pcodehex/scripts")
        source = (scratch / "as/scripts" / key.with_suffix(".as")).read_bytes()
        raw = bytes.fromhex("".join(re.findall("^; ([0-9a-fA-F ]+)$", p.read_text(), re.MULTILINE)))
        assert source and raw
        matches[raw].append(str(key.with_suffix(".as")))
        write(dst / "jpexs" / key, p.read_bytes())
        write(dst / "jpexs" / key.with_suffix(".as"), source)
    assert Counter({b: len(a) for b, a in matches.items()}) == Counter(
        m.data[k : v["end"]] for k, v in m.blocks.items()
    )
    opcodes = Counter()
    for k, v in m.blocks.items():
        raw = m.data[k : v["end"]]
        v["matchingExports"] = matches[raw]
        p = dst / "avm1" / (f"{k:08x}.avm1")
        write(p, raw)
        # Ruffle returns nested actions in bytecode order, with function bodies included in each parent's length.
        independent = ast.literal_eval(
            subprocess.check_output([RUFFLE, p], text=True).split("\t")[1]
        )
        decoded = [(a["offset"] - k, a["end"] - k, a["opcode"]) for a in walk_actions(v["actions"])]
        assert independent == decoded, (p, len(independent), len(decoded))
        addresses = {k + a[0] for a in decoded} | {v["end"]}
        for a in walk_actions(v["actions"]):
            opcodes[a["op"]] += 1
            if "target" in a:
                assert a["target"] in addresses
        store(p.with_suffix(".json"), v)
    m.header.update(
        instructions=sum(opcodes.values()),
        opcodes=opcodes,
        uniqueBlocks=len(matches),
        origins=Counter(v["origin"]["kind"] for v in m.blocks.values()),
        actionIndex={k: v["origin"] for k, v in m.blocks.items()},
    )


def check(m, dst):
    _path, version, frames, fps, counts = (
        subprocess.check_output([RUFFLE, dst / "movie.swf"], text=True).strip().split("\t")
    )
    expected = [sum(m.counts.values()) - m.counts["End"]] + [
        m.counts[k] for k in ("ShowFrame", "DoAction", "DefineSprite", "PlaceObject2")
    ]
    assert (int(version), int(frames), float(fps), json.loads(counts)) == (
        m.version,
        m.header["frames"],
        m.header["fps"],
        expected,
    )
    return {
        "commit": PIN,
        "version": int(version),
        "frames": int(frames),
        "fps": float(fps),
        "tagsWithoutEnd": expected[0],
        "showFrame": expected[1],
        "doAction": expected[2],
        "defineSprite": expected[3],
        "placeObject": expected[4],
        "verifiedInstructions": m.header.get("instructions", 0),
    }


def main():
    movies = search()
    ids = {}
    checks = {}
    for h, (m, sightings) in sorted(movies.items()):
        dst = ROOT / h
        write(dst / "movie.swf", m.raw)
        if m.raw != m.data:
            write(dst / "logical.fws", m.data)
        if m.blocks:
            export(m, dst)
        checks[h] = check(m, dst)
        store(dst / "header.json", m.header)
        store(dst / "tags.json", m.tags)
        ids[h] = {
            k: v
            for k, v in m.header.items()
            if k not in ("symbols", "framesByTimeline", "actionIndex")
        }
        ids[h].update(
            sources=sightings,
            role="screensaver"
            if sightings[0]["location"] == "projector"
            else "Xtra settings"
            if m.blocks
            else "issue timeline",
        )
    store(ROOT / "items.json", ids)
    store(ROOT / "ruffle.json", checks)
    print(
        len(movies),
        "movies",
        sum(i["actionBlocks"] for i in ids.values()),
        "script blocks",
        sum(i.get("instructions", 0) for i in ids.values()),
        "instructions",
    )


if __name__ == "__main__":
    main()
