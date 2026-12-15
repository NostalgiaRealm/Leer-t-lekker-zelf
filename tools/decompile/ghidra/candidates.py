"""Enumerate bounded 32-bit x86 flow candidates inside Ghidra's unclassified gaps.

Use re-python. This step only reads completed primary exports. It never follows
a speculative instruction into a recognized function or past the enclosing gap.
"""

import csv
import json
import re
import struct
import sys
from collections import Counter
from pathlib import Path

import capstone
import pefile
from batch import NATIVE, WORK, csvrows, digest, read, require, write

X86 = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
PAD = re.compile(b"(?:\xcc|\x90|\x8d\x40\x00|\x8d\x49\x00|\x8b\xc0|\x87\xdb)+")
BREAK = re.compile(b"(?:\xcc{2,}|\x90{2,})")
PROLOGUE = re.compile(
    rb"(?:\x55\x8b\xec|\x6a\xff\x68|\x64\xa1\x00\x00\x00\x00|\x53\x66\xbb|\x8b[\x44\x4c\x54]\x24|\xdb\x6c\x24|\xff\x25)"
)
FIRST = {
    "push",
    "pushal",
    "pushfd",
    "pop",
    "mov",
    "movsx",
    "movzx",
    "lea",
    "xor",
    "call",
    "test",
    "cmp",
    "fld",
    "fild",
    "sub",
    "add",
    "jmp",
    "or",
    "and",
    "xchg",
    "fnstsw",
    "sbb",
    "fldz",
    "cld",
    "inc",
    "dec",
    "neg",
    "not",
    "imul",
    "shl",
    "shr",
}
DENY = {
    "hlt",
    "cli",
    "sti",
    "ud2",
    "iret",
    "iretd",
    "retf",
    "int",
    "int3",
    "into",
    "out",
    "in",
    "insb",
    "insd",
    "outsd",
    "outsb",
    "xlatb",
    "bound",
    "arpl",
    "waitpause",
    "aas",
    "aaa",
    "aad",
    "aam",
    "das",
    "daa",
    "salc",
    "lds",
    "les",
    "lgdt",
    "lldt",
    "sgdt",
    "sldt",
    "ltr",
    "sidt",
    "lidt",
    "syscall",
    "sysenter",
}


def absolute(operand):
    if re.fullmatch("0x[0-9a-f]+", operand):
        return int(operand, 16)
    return None


def analyze(blob, base, offset, known, executable):
    """Follow both sides of branches, requiring every path to end or join known code."""
    stack = [offset]
    seen = {}
    occupied = set()
    returns = 0
    tails = 0
    calls = 0
    stackops = 0
    while stack:
        at = stack.pop()
        while at not in seen:
            if at < 0 or at >= len(blob):
                if base + at in known:
                    tails += 1
                    break
                return
            if len(seen) > 4096 or at in occupied:
                return
            row = next(X86.disasm_lite(blob[at : at + 15], base + at, 1), None)
            if not row:
                return
            _, n, op, arg = row
            if not seen and op not in FIRST:
                return
            if op in DENY or re.search(r"\b(?:cs|ds|ss|gs|cr\d|dr\d)\b", arg):
                return
            if blob[at : at + 2] == b"\0\0":
                return
            if occupied.intersection(range(at, at + n)):
                return
            seen[at] = row
            occupied.update(range(at, at + n))
            if "esp" in arg or "ebp" in arg or op in ("push", "pop"):
                stackops += 1
            if op in ("ret", "retn"):
                if arg and (int(arg, 0) > 1024 or int(arg, 0) % 4):
                    return
                returns += 1
                break
            if op == "call":
                target = absolute(arg)
                if target is not None and not any(l <= target < r for l, r in executable):
                    return
                calls += 1
            if op.startswith(("j", "loop")):
                target = absolute(arg)
                if target is None:
                    if op != "jmp":
                        return
                    tails += 1
                    break
                if target in known:
                    tails += 1
                elif 0 <= target - base < len(blob):
                    stack.append(target - base)
                else:
                    return
                if op == "jmp":
                    break
            at += n
    if not returns + tails:
        return
    if len(seen) < 2 and not blob.startswith(b"\xff\x25", offset):
        return
    if not stackops and not calls and (offset + base) % 4 != 0 and len(seen) < 5:
        return
    if (
        not stackops
        and not calls
        and len(seen) <= 3
        and blob[offset : offset + 2] not in (b"\x33\xc0", b"\x31\xc0", b"\xff\x25")
        and blob[offset] != 0xB8
    ):
        return
    return seen, occupied, returns, tails, calls


def ranges(values, origin):
    pairs = []
    for n in sorted(values):
        if pairs and pairs[-1][1] + 1 == n + origin:
            pairs[-1][1] = n + origin
        else:
            pairs.append([n + origin, n + origin])
    return ";".join(f"{a:08x}-{b:08x}" for a, b in pairs)


def handlers(index, pe, known):
    """Only trust missing handler slots after checking the actual initializer operand."""
    table = NATIVE.parent / "pe" / "native-functions.json"
    d = read(table)
    anchors = {}
    base = pe.OPTIONAL_HEADER.ImageBase
    for group in d["definitions"]:
        if group["player"] != index["id"]:
            continue
        require(d["inputs"][index["sha256"]] == index["id"], index["id"])
        for entry in group["entries"]:
            target = entry["handler"]
            if target in known:
                continue
            write_va = entry["handler_write_va"]
            raw = pe.get_data(write_va - base, 15)
            _, size, op, args = next(X86.disasm_lite(raw, write_va, 1))
            require(
                op == "mov"
                and args.startswith("dword ptr [")
                and args.endswith(f", {target:#x}")
                and raw[size - 4 : size] == struct.pack("<I", target),
                f"{write_va:08x} does not initialize {target:08x}",
            )
            name = entry["name"]
            require(re.fullmatch(r"[a-zA-Z0-9_]+", name), name)
            anchors[target] = (name, entry["token"], f"{write_va:08x}", raw[:size].hex())
    return anchors


def collect(out):
    index = read(out / "verified.json")
    sub = WORK / "candidates" / index["id"]
    sub.mkdir(parents=True, exist_ok=True)
    require(digest(Path(index["path"])) == index["sha256"], index["path"])
    pe = pefile.PE(index["path"], fast_load=True)
    base = pe.OPTIONAL_HEADER.ImageBase
    executable = [
        (
            base + x.VirtualAddress,
            base + x.VirtualAddress + max(x.Misc_VirtualSize, x.SizeOfRawData),
        )
        for x in pe.sections
        if x.Characteristics & 0x20000000
    ]
    known = {int(x["address"], 16) for x in csvrows(out / "functions.csv")}
    named = handlers(index, pe, known)
    seeds = []
    examined = Counter()
    for gap in csvrows(out / "code_gaps.csv"):
        origin = int(gap["start"], 16)
        n = int(gap["length"])
        targets = {a - origin: meta for a, meta in named.items() if origin <= a < origin + n}
        if (gap["classification"] != "undefined_bytes_ambiguous" and not targets) or n < 3:
            continue
        blob = pe.get_data(origin - base, n)
        if len(blob) != n or blob[:16].hex() != gap["first_bytes_hex"].lower():
            examined["mismatch"] += 1
            continue
        seen = set()
        if targets:
            candidates = {
                i: f"interpreter table {name} token {token} written at {va}"
                for i, (name, token, va, _) in targets.items()
            }
        else:
            candidates = {0: "isolated gap"}
            for m in BREAK.finditer(blob):
                candidates[m.end()] = "after compiler padding"
        for i, k in sorted(candidates.items()):
            if i >= n:
                continue
            while i < n:
                alignment = PAD.match(blob, i)
                if alignment:
                    i = alignment.end()
                    if i >= n:
                        break
                    k = "after compiler padding"
                if i in seen:
                    break
                if k == "isolated gap" and (origin + i) % 4 and not PROLOGUE.match(blob, i):
                    break
                if not PROLOGUE.match(blob, i) and k == "isolated gap" and (origin + i) % 16:
                    break
                result = analyze(blob, origin, i, known, executable)
                if not result:
                    break
                ins, covered, rets, tails, calls = result
                if covered.intersection(seen):
                    break
                if (
                    k != "after bounded flow"
                    and len(ins) < 4
                    and not PROLOGUE.match(blob, i)
                    and (origin + i) % 4
                ):
                    break
                seen.update(covered)
                first = ins[i]
                seeds.append(
                    (
                        f"{origin + i:08x}",
                        ranges(covered, origin),
                        k,
                        len(ins),
                        len(covered),
                        rets,
                        tails,
                        calls,
                        first[2] + " " + first[3],
                        gap["start"],
                        gap["end_inclusive"],
                        *targets.get(i, ("", "", "", "")),
                        ";".join(f"{row[0]:08x}" for _, row in sorted(ins.items())),
                    )
                )
                if targets:
                    examined["interpreter_targets"] += 1
                    break
                i = max(covered) + 1
                k = "after bounded flow"
        examined["ranges"] += 1
        examined["candidate_bytes"] += len(seen)
    require(examined["interpreter_targets"] == len(named), f"Missing handler: {named}")
    pe.close()
    with (sub / "seeds.tsv").open("w", newline="") as f:
        writer = csv.writer(f, delimiter="\t", lineterminator="\n")
        writer.writerow(
            [
                "address",
                "flow_ranges",
                "basis",
                "instructions",
                "bytes",
                "returns",
                "tail_exits",
                "calls",
                "first_instruction",
                "gap_start",
                "gap_end",
                "handler_name",
                "token",
                "handler_write_va",
                "handler_write_bytes",
                "instruction_addresses",
            ]
        )
        writer.writerows(sorted(seeds))
    stats = dict(id=index["id"], sha256=index["sha256"], candidates=len(seeds), **examined)
    write(sub / "candidates.json", stats)
    return stats


if __name__ == "__main__":
    targets = sys.argv[1:] or [p.parent.name for p in sorted(NATIVE.glob("*/verified.json"))]
    for code in targets:
        print(json.dumps(collect(NATIVE / code)), flush=True)
