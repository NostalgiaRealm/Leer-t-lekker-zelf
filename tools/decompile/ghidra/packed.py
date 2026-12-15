"""Static analysis views for four packed records in the Learning Land media.

The only emulated bytes are a hash-checked, self-contained numerical decoder
from the three FlashJester support files. No process, PE entry point, system
library, installer, game or network access is emulated.
"""

import hashlib
import struct
import subprocess
import tempfile
from pathlib import Path

import pefile
from batch import digest, require, write
from screensaver import CURSOR, DEST, INSTALLER, PUBLIC, ROOT, original
from unicorn import (
    UC_ARCH_X86,
    UC_MODE_32,
    UC_PROT_EXEC,
    UC_PROT_READ,
    UC_PROT_WRITE,
    Uc,
)
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_EIP, UC_X86_REG_ESP

KNOWN = {
    INSTALLER: "2cc1428e33eed63f835c28ed890493266cd9d0e51d65c2c18f3d8dbfceef0f64",
    CURSOR: "d2ec62089c28968d949b777f9d6c9ed91566bc83cc14474d3e044ef8ca34df0f",
    "272ea3e07f9ef893": "272ea3e07f9ef893411b453ad109699b7f63a09a825206e43a1de579292cb06b",
    "c4e2c4b98be86e0a": "c4e2c4b98be86e0a9fa56c6d640fc499fbe486d5bfef9217a5d78ad6148e1b36",
}
DECODER = "232e4e4c2dcdf53204dbf56e0a9f886176655b9acf9a9bd3e364c9d0a44f250b"


def sha(blob):
    return hashlib.sha256(blob).hexdigest()


def expand(decoder, source, length):
    """Fixed four-argument LH-style decoder from the FlashJester records."""
    require(
        sha(decoder) == DECODER and len(source) == length and length <= 0x64800, "decoder boundary"
    )
    code = 0x100000
    src = 0x200000
    dst = 0x300000
    scratch = 0x400000
    stack = 0x500000
    stop = code + 0xFF0
    size = (length + 0x110E) & ~0xFFF
    vm = Uc(UC_ARCH_X86, UC_MODE_32)
    vm.mem_map(code, 0x1000, UC_PROT_READ | UC_PROT_EXEC)
    vm.mem_write(code + 0x54C, decoder)
    vm.mem_map(src, size, UC_PROT_READ)
    vm.mem_write(src, source)
    for addr, extent in [(dst, size), (scratch, 0x2000), (stack, 0x10000)]:
        vm.mem_map(addr, extent, UC_PROT_READ | UC_PROT_WRITE)
    sp = stack + 0xF000
    vm.mem_write(sp, struct.pack("<5I", stop, src, dst, length, scratch))
    vm.reg_write(UC_X86_REG_ESP, sp)
    vm.emu_start(code + 0x54C, stop, timeout=15000000, count=85000000)
    require(
        vm.reg_read(UC_X86_REG_EIP) == stop and vm.reg_read(UC_X86_REG_EAX) == length,
        "incomplete record",
    )
    return bytearray(vm.mem_read(dst, length))


def delphi(pe):
    stub = pe.sections[-2].get_data()
    require(
        stub[0x2C] == 0 and stub[0x23F:0x244] == bytes.fromhex("e808030000"), "unsupported record"
    )
    decoder = stub[0x54C:0xE23]
    mapped = bytearray(pe.get_memory_mapped_image())
    table = []
    for offset in range(0xDA, 0x130, 8):
        rva, size = struct.unpack_from("<II", stub, offset)
        if not rva:
            break
        require(rva + size <= len(mapped), "section overrun")
        raw = expand(decoder, bytes(mapped[rva : rva + size]), size)
        if not table:
            # Relative operand storage of the first packed block, from the
            # original copy loop at offsets 0x264 through 0x298.
            pos = 0
            while pos < len(raw) - 6:
                if raw[pos] in (0xE8, 0xE9):
                    val = struct.unpack_from("<I", raw, pos + 1)[0]
                    struct.pack_into("<I", raw, pos + 1, (val - pos) & 0xFFFFFFFF)
                    pos += 5
                else:
                    pos += 1
        table.append({"rva": rva, "bytes": size, "sha256": sha(raw)})
        mapped[rva : rva + size] = raw
    entry = struct.unpack_from("<I", stub, 0xCE)[0]
    imports = struct.unpack_from("<I", stub, 0xCA)[0]
    return mapped, entry, imports, table


def cursor(pe, path):
    """Use the installed ClamAV content decoder on the original cursor Xtra."""
    with tempfile.TemporaryDirectory(dir=ROOT) as td:
        log = ROOT / "xcursor-clam.log"
        with log.open("wb") as stream:
            subprocess.run(
                [
                    "clamscan",
                    "--leave-temps=yes",
                    "--force-to-disk=yes",
                    f"--tempdir={Path(td).resolve()}",
                    "--gen-json=yes",
                    "--debug",
                    str(path),
                ],
                stdout=stream,
                stderr=subprocess.STDOUT,
                check=True,
            )
        require("Aspack: successfully rebuilt" in log.read_text(errors="replace"), log)
        parts = list(Path(td).rglob("*.tmp"))
        require(len(parts) == 1, parts)
        with pefile.PE(str(parts[0]), fast_load=True) as clone:
            image = clone.get_memory_mapped_image()
            entry = clone.OPTIONAL_HEADER.AddressOfEntryPoint
    stub = pe.sections[-2].get_data()
    require(entry == struct.unpack_from("<I", stub, 0x39B)[0] == 0x283A, "entry offset")
    table = []
    for offset in range(0x57C, 0x5AC, 8):
        rva, size = struct.unpack_from("<II", stub, offset)
        if not rva:
            break
        require(rva + size <= len(image), rva)
        table.append({"rva": rva, "bytes": size, "sha256": sha(image[rva : rva + size])})
    require(len(table) == 4 and pe.get_data(0xA000, 0x2000) == image[0xA000:0xC000], table)
    # The uncompressed .rdata holds the normal import descriptors and the
    # export table. The packed file's directory points to its loader imports.
    return image, entry, 0xAEBC, table


def imports_size(image, offset):
    for i in range(64):
        entry = struct.unpack_from("<5I", image, offset + 20 * i)
        if not any(entry):
            return (i + 1) * 20
        name = entry[3]
        require(b".dll" in image[name : name + 48].split(b"\0")[0].lower(), entry)
    raise ValueError("Missing import table end")


def reloc_size(block):
    i = 0
    while i + 8 <= len(block):
        rva, n = struct.unpack_from("<2I", block, i)
        if rva == n == 0:
            break
        require(rva % 0x1000 == 0 and n % 2 == 0 and n >= 8 and i + n <= len(block), (i, rva, n))
        i += n
    return i


def view(pe, image, entry, imports, key):
    """Restore addresses for disassembly, with a separate non-distributed analysis header."""
    sections = pe.sections[:-2]
    base = pe.OPTIONAL_HEADER.ImageBase
    raw = bytearray(pe.__data__[: pe.OPTIONAL_HEADER.SizeOfHeaders])

    def put(field, name, value, fmt="<I"):
        struct.pack_into(fmt, raw, field.get_field_absolute_offset(name), value)

    def directory(index, rva=0, length=0):
        d = pe.OPTIONAL_HEADER.DATA_DIRECTORY[index]
        put(d, "VirtualAddress", rva)
        put(d, "Size", length)

    put(pe.FILE_HEADER, "NumberOfSections", len(sections), "<H")
    put(pe.OPTIONAL_HEADER, "AddressOfEntryPoint", entry)
    put(pe.OPTIONAL_HEADER, "SizeOfImage", pe.sections[-2].VirtualAddress)
    put(pe.OPTIONAL_HEADER, "CheckSum", 0)
    directory(1, imports, imports_size(image, imports))
    directory(5)
    directory(9)
    original_sections = []
    for section in sections:
        name = section.Name.rstrip(b"\0").decode("ascii")
        rva = section.VirtualAddress
        length = section.Misc_VirtualSize
        content = bytes(image[rva : rva + length]).ljust(length, b"\0")
        require(rva % 4096 == length % 4096 == 0, (name, rva, length))
        code = name in ("CODE", ".text")
        if name == ".reloc":
            n = reloc_size(content)
            if n:
                directory(5, rva, n)
        if name == ".rdata" and key != CURSOR:
            require(content[:24] == pe.sections[-2].get_data()[0x14:0x2C], "TLS")
            directory(9, rva, 24)
        if code:
            require(rva <= entry < rva + length, entry)
        flags = (
            0x60000020
            if code
            else (0xC0000040 if name in (".data", "DATA", "BSS", ".tls", ".idata") else 0x40000040)
        )
        put(section, "Characteristics", flags)
        put(section, "SizeOfRawData", length)
        put(section, "PointerToRawData", len(raw))
        original_sections.append(
            {
                "section": name,
                "rva": rva,
                "va": f"{base + rva:08x}",
                "bytes": length,
                "analysis_file_offset": len(raw),
                "sha256": sha(content),
            }
        )
        raw.extend(content)
    for section in pe.sections[-2:]:
        start = section.get_file_offset()
        raw[start : start + 40] = bytes(40)
    return bytes(raw), original_sections


def prepare(path):
    source = digest(path)
    key = source[:16]
    require(KNOWN[key] == source, key)
    with pefile.PE(str(path)) as pe:
        if key == CURSOR:
            image, entry, imports, blocks = cursor(pe, path)
        else:
            image, entry, imports, blocks = delphi(pe)
        raw, sections = view(pe, image, entry, imports, key)
    folder = ROOT / key
    folder.mkdir(exist_ok=True, parents=True)
    file = folder / (path.stem + ".analysis.bin")
    file.write_bytes(raw)
    with pefile.PE(str(file)) as result:
        base = result.OPTIONAL_HEADER.ImageBase
        filesha = digest(file)
        for part in sections:
            require(sha(result.get_data(part["rva"], part["bytes"])) == part["sha256"], part)
        libs = [
            {"dll": x.dll.decode(), "entries": len(x.imports)}
            for x in result.DIRECTORY_ENTRY_IMPORT
        ]
        exports = [
            {
                "name": x.name.decode() if x.name else None,
                "ordinal": x.ordinal,
                "address": f"{base + x.address:08x}",
            }
            for x in getattr(getattr(result, "DIRECTORY_ENTRY_EXPORT", None), "symbols", [])
        ]
        code = [s for s in result.sections if s.Characteristics & 0x20000000]
        require(len(code) == 1 and libs, "Missing code or import information")
        rec = {
            "id": filesha[:16],
            "sha256": filesha,
            "path": str(file),
            "base": base,
            "entry_rva": entry,
            "code_sha256": sha(code[0].get_data()),
            "mapped_sha256": sha(result.get_memory_mapped_image()),
            "source_sha256": source,
            "source_path": str(path),
            "source_id": key,
            "decoder": "ClamAV 1.4.7" if key == CURSOR else DECODER,
            "sections": sections,
            "expanded_blocks": blocks,
            "imports": libs,
            "exports": exports,
        }
    print(
        key,
        filesha[:16],
        f"{base + entry:08x}",
        sum(x["entries"] for x in libs),
        "imports",
        len(exports),
        "exports",
        flush=True,
    )
    return rec


def projector():
    path = ROOT / "saver" / "LL_screen_saver.exe"
    source = digest(path)
    require(source == "213cb695b91280cb8bec626b0ce7592d6a78aeb80e0317d2b2a938cba3f0a78d", source)
    with pefile.PE(str(path)) as pe:
        base = pe.OPTIONAL_HEADER.ImageBase
        require(pe.get_overlay_data_start_offset() == 286720, path)
        return {
            "id": source[:16],
            "sha256": source,
            "path": str(path),
            "base": base,
            "entry_rva": pe.OPTIONAL_HEADER.AddressOfEntryPoint,
            "code_sha256": sha(pe.sections[0].get_data()),
            "mapped_sha256": sha(pe.get_memory_mapped_image()),
            "source_sha256": source,
            "source_path": str(path),
            "source_id": source[:16],
            "decoder": "FlashJester zlib record, original PE layout",
            "sections": [
                {
                    "section": x.Name.rstrip(b"\0").decode(),
                    "rva": x.VirtualAddress,
                    "va": f"{base + x.VirtualAddress:08x}",
                    "bytes": x.SizeOfRawData,
                    "analysis_file_offset": x.PointerToRawData,
                    "sha256": sha(x.get_data()),
                }
                for x in pe.sections
            ],
            "expanded_blocks": [],
            "imports": [
                {"dll": x.dll.decode(), "entries": len(x.imports)}
                for x in pe.DIRECTORY_ENTRY_IMPORT
            ],
            "exports": [],
        }


if __name__ == "__main__":
    entries = [
        prepare(p)
        for p in (
            original(CURSOR),
            original(INSTALLER),
            DEST / "install.exe",
            DEST / "jesterss.dll",
        )
    ]
    entries.append(projector())
    write(PUBLIC / "analysis-images.json", entries)
