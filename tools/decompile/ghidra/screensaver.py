"""Read the two SPIS/LH5 archives in the Spanish screen saver installer.

Use a temporary level 0 LHA header to feed the original payload to 7-Zip.
Check SPIS file lengths, additive checksums, region boundaries, and loose copies.
"""

import struct
import subprocess
import tempfile
import zlib
from pathlib import Path

from batch import NATIVE, WORK, digest, read, require, write

ROOT = WORK / "packed"
DEST = ROOT / "members"
PUBLIC = NATIVE / "packed"
INSTALLER = "2cc1428e33eed63f"
CURSOR = "d2ec62089c28968d"
SCR = "fbc685e0f4de317a"


def original(key):
    r = read(NATIVE / key / "verified.json")
    path = Path(r["path"])
    require(digest(path) == r["sha256"], key)
    return path


def lh5(payload, length, checksum):
    name = b"record"
    head = (
        b"-lh5-"
        + struct.pack("<IIIBBB", len(payload), length, 0, 0x20, 0, len(name))
        + name
        + struct.pack("<H", checksum)
    )
    return bytes([len(head), sum(head) & 0xFF]) + head + payload + b"\x00"


def expand(payload, length, expected_sum):
    require(length <= 2000000, "record bound")
    with tempfile.TemporaryDirectory(dir=ROOT) as td:
        arc = Path(td) / "record.lha"
        arc.write_bytes(lh5(payload, length, 0))
        first = subprocess.run(["7z", "x", "-so", str(arc)], capture_output=True, check=False)
        require(
            first.returncode in (0, 2)
            and len(first.stdout) == length
            and sum(first.stdout) == expected_sum,
            "SPIS size/checksum",
        )
        crc = 0
        for char in first.stdout:
            crc ^= char
            for _ in range(8):
                crc = (crc >> 1) ^ (0xA001 if crc & 1 else 0)
        arc.write_bytes(lh5(payload, length, crc))
        data = subprocess.run(["7z", "x", "-so", str(arc)], capture_output=True, check=True).stdout
        require(data == first.stdout, "LHA roundtrip")
        return data


def extract():
    root = original(INSTALLER)
    source = root.read_bytes()
    DEST.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    offset = source.index(b"GpI_!")
    packed_a, packed_b, repeat = struct.unpack_from("<3I", source, offset + 5)
    first = offset + 17
    second = first + packed_a
    require(packed_b == repeat and second + packed_b == len(source), root)
    records = []
    seen = set()
    for start, limit in [(first, second), (second, len(source))]:
        require(source[start : start + 8] == b"SPIS\x1aLH5", root)
        pos = start + 21
        total = 0
        while pos < limit:
            chars, stamp, attributes, size, packed, method, checksum, reserved = struct.unpack_from(
                "<HIHIIBII", source, pos
            )
            require(method == 4 and reserved == 0 and 0 < chars < 256, pos)
            data_start = pos + 25 + chars
            name = source[pos + 25 : data_start].decode("ascii").replace("\\", "/")
            leaf = Path(name).name
            require(
                leaf not in seen
                and leaf
                in {
                    "install.ini",
                    "readme.txt",
                    "english.lng",
                    "install.exe",
                    "learning_land.scr",
                    "jesterss.dll",
                },
                name,
            )
            seen.add(leaf)
            data = expand(source[data_start : data_start + packed], size, checksum)
            path = DEST / leaf
            path.write_bytes(data)
            row = {
                "name": name,
                "path": str(path),
                "record_offset": pos,
                "payload_offset": data_start,
                "compressed": packed,
                "bytes": size,
                "sha256": digest(path),
                "sum32": f"{checksum:08x}",
                "dos_time": f"{stamp:08x}",
                "attributes": attributes,
            }
            if leaf == "learning_land.scr":
                require(data == original(SCR).read_bytes(), leaf)
                row["same_as"] = SCR
            if leaf == "readme.txt":
                row["same_as_loose_readme"] = data == (root.parent / "ReadMe.txt").read_bytes()
            records.append(row)
            total += size
            pos = data_start + packed
        require(pos == limit and total == struct.unpack_from("<I", source, start + 8)[0], start)
    require(len(records) == 6, records)
    write(
        PUBLIC / "payloads.json",
        {"source": str(root), "sha256": digest(root), "offset": offset, "records": records},
    )
    for rec in records:
        print(rec["name"], rec["bytes"], rec["sha256"])


def checked_header(block):
    # The routine at 004367e0 updates the accumulator as 3*x+byte.
    require(
        block.startswith(bytes.fromhex("a3614a6a")) and block.endswith(bytes.fromhex("0dbff98c")),
        "FlashJester signature",
    )
    value = 0
    for char in block[:-8]:
        value = (3 * value + char) & 0xFFFFFFFF
    require(
        value == struct.unpack_from("<I", block, len(block) - 8)[0], "FlashJester header checksum"
    )
    return f"{value:08x}"


def saver():
    path = original(SCR)
    data = path.read_bytes()
    target = ROOT / "saver"
    target.mkdir(exist_ok=True, parents=True)
    records = []
    footer = data[-0xDC:]
    checked = checked_header(footer)
    offset, total, count = struct.unpack_from("<3I", footer, 4)
    require(offset + total + len(footer) == len(data) and count == 2, "FlashJester footer")
    for expected in ("LL_screen_saver.exe", "background_256.bmp"):
        head = data[offset : offset + 0x31C]
        checksum = checked_header(head)
        name = head[5 : 5 + head[4]].decode("ascii")
        require(name == expected, name)
        length, compressed = struct.unpack_from("<2I", head, 0x304)
        require(length <= 2000000, name)
        first = offset + len(head)
        payload = data[first : first + compressed]
        z = zlib.decompressobj()
        decoded = z.decompress(payload, length + 1)
        require(
            z.eof and len(decoded) == length and not z.unconsumed_tail and not z.unused_data, name
        )
        out = target / name
        out.write_bytes(decoded)
        descriptor = {
            "name": name,
            "path": str(out),
            "record_offset": offset,
            "header_checksum": checksum,
            "payload_offset": first,
            "compressed": compressed,
            "bytes": length,
            "sha256": digest(out),
            "adler32": f"{zlib.adler32(decoded):08x}",
        }
        if expected.endswith(".exe"):
            magic, size = struct.unpack_from("<II", decoded, len(decoded) - 8)
            start = len(decoded) - 8 - size
            movie = decoded[start:-8]
            require(
                magic == 0xFA123456
                and start == 286720
                and movie.startswith(b"FWS")
                and struct.unpack_from("<I", movie, 4)[0] == size,
                "Flash projector footer",
            )
            swf = target / "LL_screen_saver.swf"
            swf.write_bytes(movie)
            descriptor["swf"] = {
                "path": str(swf),
                "projector_offset": start,
                "version": movie[3],
                "bytes": size,
                "sha256": digest(swf),
            }
        records.append(descriptor)
        offset = first + compressed
    require(offset == len(data) - len(footer), "FlashJester records")
    write(
        PUBLIC / "flashjester.json",
        {
            "source": str(path),
            "sha256": digest(path),
            "footer_offset": offset,
            "footer_checksum": checked,
            "read_function": "00436914",
            "checksum_function": "004367e0",
            "records": records,
        },
    )


if __name__ == "__main__":
    extract()
    saver()
