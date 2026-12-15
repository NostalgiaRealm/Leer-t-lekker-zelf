"""Index supplied script text, help, templates, INI files and original launch/media links."""

import re
import struct
from collections import Counter, defaultdict
from pathlib import Path, PureWindowsPath

from data import OUT, bytes_for, digest, read, relpath, rows, store, write

ROOT = OUT / "ancillary"
REPORT = Path("work/decompile/script-exclusions.json")
TEXTNAMES = {"mycode.txt", "fontmap.txt", "fileio.txt", "activex.txt", "dir.txt", "inhoud.txt"}
EXTS = {
    ".ini",
    ".lld",
    ".mpf",
    ".mbk",
    ".map",
    ".html",
    ".htm",
    ".txt",
    ".rsr",
    ".fdf",
    ".rtf",
    ".sea",
    ".inf",
    ".js",
    ".vbs",
    ".bat",
    ".as",
    ".abc",
    ".swf",
    ".fla",
    ".csp",
}


def html(b):
    def text(v):
        return v.decode("latin-1")

    titles = re.findall(rb"<title\b[^>]*>(.*?)</title>", b, re.IGNORECASE | re.DOTALL)
    blocks = []
    for m in re.finditer(rb"<script\b([^>]*)>(.*?)</script\s*>", b, re.IGNORECASE | re.DOTALL):
        script = m[2]
        h = digest(script)
        write(ROOT / "javascript" / (h + ".js.txt"), script)
        blocks.append(
            {"offset": m.start(2), "bytes": len(script), "sha256": h, "header": text(m[1])}
        )
    handlers = []
    refs = []
    for m in re.finditer(
        rb"""\b(on[a-z]+|href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", b, re.IGNORECASE
    ):
        name = text(m[1]).lower()
        ix = next(i for i in range(2, 5) if m[i] != None)
        item = {"offset": m.start(ix), "attribute": name, "value": text(m[ix])}
        if name.startswith("on"):
            handlers.append(item)
        else:
            refs.append(item)
    assert len(blocks) == len(re.findall(rb"<script\b", b, re.IGNORECASE))
    assert len(handlers) == len(re.findall(rb"\bon[a-z]+\s*=", b, re.IGNORECASE))
    return {
        "titles": list(map(text, titles)),
        "blocks": blocks,
        "handlers": handlers,
        "references": refs,
    }


def lines(b):
    pos = 0
    for raw in b.splitlines(True):
        line = raw.rstrip(b"\r\n")
        if line.strip():
            yield pos, line
        pos += len(raw)


def config(b):
    groups = []
    group = ""
    other = []
    for pos, line in lines(b):
        if line.startswith(b"[") and line.endswith(b"]"):
            group = line[1:-1].decode("cp1252", "replace")
        elif b"=" in line:
            k, v = line.split(b"=", 1)
            groups.append(
                [pos, group, k.decode("cp1252", "replace"), v.decode("cp1252", "replace")]
            )
        else:
            other.append([pos, line.hex()])
    return {"entries": groups, "other": other}


def printcode(b):
    calls = []
    redacted = []
    template = None
    for off, line in lines(b):
        m = re.fullmatch(rb"\s*(tMs\w+)\((.*)\)\s*", line)
        assert m
        name, args = m[1].decode(), m[2].decode("cp1252")
        if name == "tMsRegisterMPrint":
            redacted.append(
                {
                    "offset": off + m.start(2),
                    "bytes": len(m[2]),
                    "kind": "MPrint registration argument",
                }
            )
            args = "<registration omitted>"
        elif name == "tMsCreateReport":
            template = re.fullmatch(r'fileLocation\^"([^"]+)"', args, re.IGNORECASE)[1]
        calls.append({"offset": off + m.start(1), "call": name, "arguments": args})
    assert template and redacted
    return {"calls": calls, "template": template}, redacted


def resources(b):
    """Classic Mac resource directory. Neither resources nor projectors are executed."""
    data, mapp, ndata, nmap = struct.unpack_from(">4I", b)
    assert data + ndata <= len(b) and mapp + nmap <= len(b)
    table, names = struct.unpack_from(">HH", b, mapp + 24)
    table += mapp
    names += mapp
    count = 1 + struct.unpack_from(">h", b, table)[0]
    items = []
    for i in range(count):
        raw, n, ptr = struct.unpack_from(">4shH", b, table + 2 + i * 8)
        kind = raw.decode("mac_roman")
        for j in range(n + 1):
            ident, name, p = struct.unpack_from(">hhI", b, table + ptr + 12 * j)
            pos = data + (p & 0xFFFFFF)
            size = struct.unpack_from(">I", b, pos)[0]
            assert pos + 4 + size <= data + ndata
            title = (
                None
                if name == -1
                else b[names + name + 1 : names + name + 1 + b[names + name]].decode("mac_roman")
            )
            items.append(
                {
                    "type": kind,
                    "id": ident,
                    "name": title,
                    "offset": pos + 4,
                    "bytes": size,
                    "sha256": digest(b[pos + 4 : pos + 4 + size]),
                }
            )
    return {"resources": items}


def dda(b):
    # DiskDoubler directory only. Check every member boundary without decoding art.
    assert b[:4] == b"DDA2" and int.from_bytes(b[36:40], "big") == len(b)
    pos = int.from_bytes(b[4:6], "big")
    members = []
    while True:
        assert b[pos : pos + 4] == b"DDA2"
        tag = b[pos + 4]
        if tag == 187:
            break
        n = b[pos + 6]
        assert n <= 31
        row = {"offset": pos, "name": b[pos + 7 : pos + 7 + n].decode("mac_roman"), "tag": tag}
        if tag == 144:
            pos += 88
        else:
            assert tag == 80
            sizes = struct.unpack_from(">4I", b, pos + 60)
            row.update(
                type=b[pos + 88 : pos + 92].decode("latin-1"),
                creator=b[pos + 92 : pos + 96].decode("latin-1"),
                forkLengths=sizes,
            )
            pos += 140 + sizes[1] + sizes[3]
        members.append(row)
    return {"directory": members, "trailerOffset": pos}


def origins():
    editions = read(Path("docs/edition-inventory.json"))["issues"]
    roots = defaultdict(list)
    for x in editions:
        roots[Path(x["root"])].append(
            {k: x.get(k) for k in ("language", "region", "issue", "release", "player_sha256")}
        )
    selected = (
        set(read(OUT / "director/items.json"))
        | set(read(OUT / "menu/items.json"))
        | set(read(OUT / "fla/items.json"))
    )
    selected |= {s["file"] for s in read(OUT / "swf/signatures.json") if "movie" in s}
    selected |= {s["installer"] for s in read(OUT / "swf/signatures.json") if "installer" in s}
    selected |= {
        r["file"] for r in read(OUT / "swf/references.json") if r["kind"] == "decodedRecord"
    }
    selected |= {s["sha256"] for s in read(OUT / "menu/buttons.json") if "sha256" in s}
    selected |= {s["loader"] for s in read(OUT / "menu/items.json").values()}
    cand = defaultdict(list)
    kinds = defaultdict(set)
    allpaths = {}
    extensions = Counter()
    for source, r in rows():
        p = relpath(source, r)
        h = r["sha256"]
        ext = p.suffix.lower()
        name = p.name.lower()
        extensions[ext] += 1
        allpaths[str(p).casefold()] = (str(p), h)
        if ext in EXTS and (ext != ".txt" or name in TEXTNAMES):
            k = name if ext == ".txt" else ext[1:]
            kinds[h].add(k)
        elif h not in selected:
            continue
        parent = next((x for x in p.parents if x in roots), None)
        item = {"path": str(p)}
        if parent:
            item.update(root=str(parent))
        cand[h].append(item)
    store(
        OUT / "sources.json.gz", {"origins": cand, "roots": {str(k): v for k, v in roots.items()}}
    )
    store(OUT / "extensions.json", extensions)
    return cand, kinds, allpaths


def resolve(p, name, paths):
    f = Path(p).parent
    child = f.joinpath(*PureWindowsPath(name.strip('" ')).parts)
    if str(child).casefold() in paths:
        path, key = paths[str(child).casefold()]
        return {"path": path, "sha256": key}


def links(cand, allpaths):
    result = []
    for row in read(OUT / "swf/references.json"):
        if row["kind"] != "decodedRecord":
            continue
        b = bytes.fromhex(row["contextHex"])
        match = re.search(rb"([ -~]+?\.swf)", b, re.IGNORECASE)
        if not match:
            match = re.search(rb"([ -~]+?\.swf)", b.replace(b"\x00", b""), re.IGNORECASE)
        item = {k: row[k] for k in ("file", "record", "recordType", "offset")}
        if match:
            name = match[1].decode()
            item.update(literal=name, basename=PureWindowsPath(name).name)
            item["resolutions"] = [
                {"origin": p["path"], "match": resolve(p["path"], item["basename"], allpaths)}
                for p in cand[row["file"]]
            ]
        result.append(item)
    store(OUT / "swf/decoded-links.json", result)


def main():
    cand, kinds, allpaths = origins()
    links(cand, allpaths)
    refs = {}
    exclusions = {}
    bindings = []
    for key, types in sorted(kinds.items()):
        if types <= {"csp", "swf", "fla"}:
            continue
        b = bytes_for(key)
        info = {"types": sorted(types), "bytes": len(b)}
        if types & {"html", "htm"}:
            content = html(b)
            info.update(
                titles=content["titles"],
                blocks=len(content["blocks"]),
                handlers=len(content["handlers"]),
            )
        elif types & {"mycode.txt"}:
            content, redacted = printcode(b)
            exclusions[key] = redacted
            info["template"] = content["template"]
            for row in cand[key]:
                bindings.append(
                    {
                        "script": key,
                        "path": row["path"],
                        "template": info["template"],
                        "resolved": resolve(row["path"], info["template"], allpaths),
                    }
                )
        elif types & {"lld"}:
            content = {"lineSizes": [[offset, len(line)] for offset, line in lines(b)]}
            if b:
                exclusions[key] = [
                    {"offset": 0, "bytes": len(b), "kind": "pre-existing player or issue history"}
                ]
        elif types & {"ini"} and b.startswith(b"--"):
            content = {
                "lingo": [
                    {"offset": off, "text": line.decode("cp1252")}
                    for off, line in lines(b)
                    if not line.strip().startswith(b"--")
                ]
            }
        elif types & {"ini"} and b.startswith(b"\xff\xfe"):
            content = {"text": b.decode("utf-16")}
        elif types & {"mpf", "mbk", "inf", "ini"}:
            content = config(b)
            if types & {"mbk", "mpf"}:
                info["images"] = [
                    v for _, s, k, v in content["entries"] if k.upper() == "IMAGEFILE"
                ]
            if types & {"inf", "ini"}:
                info["targets"] = [
                    v
                    for _, s, k, v in content["entries"]
                    if k.strip().upper() in ("OPEN", "RUN", "SHELLEXECUTE")
                ]
        elif types & {"rsr"}:
            content = resources(b)
        elif types & {"sea"}:
            content = dda(b)
        elif types & {"fdf"}:
            content = {
                "header": b[:8].hex(),
                "firstName": b[8:80].split(b"\0")[0].decode("latin-1"),
            }
        else:
            content = {"encoding": "Windows-1252 view", "text": b.decode("cp1252", "replace")}
        if key not in exclusions and "sea" not in types:
            write(ROOT / "bytes" / (key + ".bin"), b)
        store(ROOT / "decoded" / (key + ".json"), content)
        refs[key] = info
    packed = read(OUT.parent / "native/packed/payloads.json")
    nested = []
    for r in packed["records"]:
        if not r["name"].lower().endswith((".ini", ".lng", ".txt")):
            continue
        b = Path(r["path"]).read_bytes()
        assert digest(b) == r["sha256"]
        entry = {
            "name": r["name"],
            "installer": packed["sha256"],
            "recordOffset": r["record_offset"],
            "sha256": r["sha256"],
        }
        if r["name"].lower().endswith(".ini"):
            entry.update(config(b))
        else:
            entry["text"] = b.decode("cp1252", "replace")
        nested.append(entry)
        write(ROOT / "bytes" / (r["sha256"] + ".bin"), b)
    store(ROOT / "screensaver-installer.json", nested)
    store(ROOT / "items.json", refs)
    store(ROOT / "printing.json", bindings)
    store(
        REPORT,
        {k: {"ranges": v, "paths": [s["path"] for s in cand[k]]} for k, v in exclusions.items()},
    )
    review = read(REPORT)
    carriers = read(Path("work/authorware/registration.json"))
    carrier_paths = {
        r["sha256"]: r["sources"] for r in read(OUT.parent / "authorware/containers.json")
    }
    store(
        REPORT.with_name("script-review.json"),
        {
            "files": review,
            "registration": carriers,
            "carriers": {h: carrier_paths[h] for h in {v["sha256"] for v in carriers}},
            "notes": [
                "Offset ranges in files are raw bytes, with exclusive upper bound offset+bytes.",
                "Each registration item locates one call in a decoded Authorware expression. Its carrier record may be compressed.",
                "Inspect all copies of the input, embedded resources and generated exports before publishing. Do not initialize a new profile from saved player files.",
            ],
        },
    )
    print(
        "Sources",
        len(cand),
        "ancillary",
        len(refs),
        "private",
        len(exclusions),
        "bindings",
        len(bindings),
        "missing",
        sum(not b["resolved"] for b in bindings),
    )


if __name__ == "__main__":
    main()
