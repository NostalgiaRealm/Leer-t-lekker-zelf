"""Cross-reference authored SWF payloads, native Flash Xtra version resources and properties."""

import re
from collections import defaultdict
from pathlib import Path

import pefile
from data import OUT, bytes_for, files, read, relpath, rows, store

NATIVE = OUT.parent / "native"
S = OUT / "swf"
PROPERTIES = (
    "playbackMode",
    "pausedAtStart",
    "fixedRate",
    "frameRate",
    "eventPassMode",
    "buttonsEnabled",
    "actionsEnabled",
    "clickMode",
    "frameReady",
    "frameCount",
    "hold",
    "rewind",
    "stop",
    "play",
    "mouseOverButton",
    "goToFrame",
    "hitTest",
    "frame",
    "streamMode",
    "linked",
    "pathName",
)


def info(h):
    b = bytes_for(h)
    pe = pefile.PE(data=b)

    def address(off):
        return "%08x" % (pe.OPTIONAL_HEADER.ImageBase + pe.get_rva_from_offset(off))

    metadata = [
        {k.decode("latin-1"): v.decode("latin-1") for k, v in item.entries.items()}
        for entry in getattr(pe, "FileInfo", [])
        for t in entry
        if hasattr(t, "StringTable")
        for item in t.StringTable
    ]
    markers = []
    for prop in ["FLLK", *PROPERTIES]:
        for match in re.finditer(rb"(?<![a-zA-Z])" + prop.encode() + rb"(?=\x00)", b):
            markers.append(
                {"literal": prop, "offset": match.start(), "address": address(match.start())}
            )
    exports = [
        {
            "name": s.name.decode() if s.name else None,
            "ordinal": s.ordinal,
            "address": "%08x" % (pe.OPTIONAL_HEADER.ImageBase + s.address),
        }
        for s in pe.DIRECTORY_ENTRY_EXPORT.symbols
    ]
    root = NATIVE / h[:16]
    lines = (root / "decompiled.c").read_text(errors="replace").splitlines()
    source = defaultdict(list)
    evidence = []
    current = None
    for i, line in enumerate(lines, 1):
        func = re.search(r"^/\* ==== .*? @ ([0-9a-f]{8}) ", line)
        if func:
            current = func[1]
        if "0x4b4c4c46" in line or any(
            "DAT_" + m["address"] in line for m in markers if m["literal"] == "FLLK"
        ):
            evidence.append({"function": current, "line": i, "text": line.strip()})
        for prop in PROPERTIES:
            if "s_" + prop + "_" in line:
                source[prop].append({"function": current, "line": i, "text": line.strip()})
    settings = []
    for hit in read(S / "signatures.json"):
        if hit["file"] != h or hit.get("kind") != "CWS" or "movie" not in hit:
            continue
        pos = hit["offset"]
        pointer = address(pos)
        raw = (S / hit["movie"] / "movie.swf").read_bytes()
        assert b[pos : pos + len(raw)] == raw
        refs = []
        current = None
        for i, line in enumerate(lines, 1):
            func = re.search(r"^/\* ==== .*? @ ([0-9a-f]{8}) ", line)
            if func:
                current = func[1]
            if "&DAT_" + pointer in line:
                refs.append({"function": current, "line": i, "text": line.strip()})
                assert hex(len(raw)) in line
        assert refs
        settings.append(
            {
                "movie": hit["movie"],
                "offset": pos,
                "address": pointer,
                "compressedLength": len(raw),
                "uses": refs,
            }
        )
    pe.close()
    return {
        "native": str(root),
        "version": metadata,
        "exports": exports,
        "markers": markers,
        "propertyCalls": source,
        "linkMarkerUses": evidence,
        "settings": settings,
        "copies": [],
    }


def main():
    selected = {}
    for h, v in files().items():
        p = Path(v[1])
        if p.suffix.lower() != ".x32":
            continue
        b = bytes_for(h)
        if b"Flash Asset" in b or b"FlashAst" in b or b"FLLK" in b:
            selected[h] = info(h)
    for source, r in rows():
        if r["sha256"] in selected:
            selected[r["sha256"]]["copies"].append(str(relpath(source, r)))
    for h, entry in selected.items():
        print(
            h[:16],
            entry["version"][0]["FileVersion"],
            len(entry["copies"]),
            len(entry["propertyCalls"]),
            len(entry["settings"]),
        )
    store(S / "xtras.json", selected)


if __name__ == "__main__":
    main()
