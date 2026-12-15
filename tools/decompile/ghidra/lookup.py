"""Join primary, saved, reviewed and supplemental Ghidra exports by image and address.

Independently verify every recorded interpreter handler assignment against the input
instructions, including those which move function pointers by way of a register.
"""

import csv
import re
from collections import Counter

import capstone
import pefile
from batch import INDEX, NATIVE, csvrows, digest, read, require, write
from capstone.x86_const import X86_OP_IMM, X86_OP_MEM, X86_OP_REG
from supplement import tsv

X86 = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
X86.detail = True
ALIASES = {
    name: group[0]
    for group in (
        ("eax", "ax", "al", "ah"),
        ("ebx", "bx", "bl", "bh"),
        ("ecx", "cx", "cl", "ch"),
        ("edx", "dx", "dl", "dh"),
        ("esi", "si"),
        ("edi", "di"),
        ("ebp", "bp"),
        ("esp", "sp"),
    )
    for name in group
}
C_HEADER = re.compile(rb"^/\* ([0-9a-f]{8}) (.+?) \| ")
SAVED = NATIVE / "saved"
SUPPLEMENT = NATIVE / "supplements"
REVIEW = NATIVE / "review"


def writes(entry, group):
    start = group["initializer_va"]
    expected = {row["handler_write_va"]: row["handler"] for row in group["entries"]}
    stop = max(expected)
    result = {}
    constants = {}
    with pefile.PE(entry["path"], fast_load=True) as image:
        raw = image.get_data(start - image.OPTIONAL_HEADER.ImageBase, stop - start + 15)
        for ins in X86.disasm(raw, start):
            pc = ins.address
            if pc > stop:
                break
            op = ins.mnemonic
            args = ins.operands
            require(op in ("mov", "sub", "push", "lea", "call", "xor"), (pc, op))
            if pc in expected:
                require(op == "mov" and args[0].type == X86_OP_MEM and args[0].size == 4, (pc, op))
                target = expected[pc]
                if args[1].type == X86_OP_REG:
                    kind = ins.reg_name(args[1].reg)
                    resolved, origin = constants[kind]
                else:
                    require(args[1].type == X86_OP_IMM, pc)
                    kind = "immediate"
                    resolved = args[1].imm
                    origin = pc
                require(
                    resolved == target,
                    f"Incorrect handler {pc:08x}, {resolved:08x} != {target:08x}",
                )
                result[pc] = (ins.bytes.hex(), kind, f"{origin:08x}")
            if op == "call":
                constants.clear()
            for reg in ins.regs_access()[1]:
                name = ins.reg_name(reg)
                constants.pop(ALIASES.get(name, name), None)
            if (
                op == "mov"
                and args[0].type == X86_OP_REG
                and args[0].size == 4
                and args[1].type == X86_OP_IMM
            ):
                constants[ins.reg_name(args[0].reg)] = (args[1].imm, pc)
    require(expected.keys() == result.keys(), entry["id"])
    return result


def positions(path):
    found = {}
    with path.open("rb") as f:
        for i, line in enumerate(f, 1):
            m = C_HEADER.match(line)
            if m:
                address, name = (item.decode() for item in m.groups())
                require(address not in found, address)
                found[address] = (name, i)
    return found


def lookup(entry, saved_record, native=NATIVE):
    key = entry["id"]
    root = native / key
    funcs = {}
    for row in csvrows(root / "functions.csv"):
        method = "primary"
        if row["status"] == "assembly_only":
            review = native / "review" / key
            rec = read(review / "verified.json")
            require(rec["function"] == row["address"] and entry["sha256"] == rec["sha256"], key)
            require(all(digest(review / p) == sha for p, sha in rec["artifacts"].items()), key)
            require("Inlined function: pow_x87" in (review / "decompiled.c").read_text(), key)
            method = "review"
        funcs[row["address"]] = (
            method,
            row["name"],
            1 if method == "review" else int(row["c_line_start"]),
            row["body_ranges"],
        )
    saved = native / "saved" / key
    if saved_record["artifacts"]:
        require(all(digest(saved / p) == sha for p, sha in saved_record["artifacts"].items()), key)
        pos = positions(saved / "decompiled.c")
        for row in tsv(saved / "functions.tsv"):
            a = row["address"]
            require(row["status"] == "decompiled" and a in pos, a)
            if row["change"] == "added":
                require(a not in funcs, a)
            else:
                require(row["change"] == "resized" and funcs[a][-1] == row["primary_ranges"], a)
            funcs[a] = ("saved", *pos[a], row["saved_ranges"])
    extra = native / "supplements" / key
    if (extra / "verified.json").is_file():
        pos = positions(extra / "decompiled.c")
        for row in tsv(extra / "functions.tsv"):
            a = row["address"]
            if row["status"] == "unresolved":
                require(funcs[a][0] == "saved" and funcs[a][-1] == row["flow_ranges"], a)
                continue
            require(row["status"] == "decompiled" and a not in funcs and a in pos, a)
            funcs[a] = ("supplement", *pos[a], row["flow_ranges"])
    require(entry["entry_address"] in funcs, key)
    return funcs


def main():
    primary = read(NATIVE / "coverage.json")
    saved = read(SAVED / "coverage.json")
    extra = read(SUPPLEMENT / "coverage.json")
    audit = read(NATIVE / "audit.json")
    expected = read(INDEX / "pe-batch.json")
    table = NATIVE.parent / "pe" / "native-functions.json"
    interpreter = read(table)
    require(not primary["errors"] and not interpreter["errors"], "Input report errors")
    keys = {r["id"]: r["sha256"] for r in expected}
    for doc in (primary, saved, extra, audit):
        require(keys == {r["id"]: r["sha256"] for r in doc["modules"]}, "Inconsistent module sets")
    require(
        audit["entry_status"] == {"decompiled": len(keys)}
        and not audit["totals"]["primary_mismatch"]
        and not audit["totals"]["supplement_mismatch"],
        "Incomplete byte audit",
    )
    per_saved = {r["id"]: r for r in saved["modules"]}
    handlers = {r["player"]: r for r in interpreter["definitions"]}
    require(handlers.keys() <= keys.keys(), "Missing player")
    methods = Counter()
    handler_kinds = Counter()
    totals = Counter()
    rows = []
    functions = NATIVE / "lookup.tsv"
    scripts = NATIVE / "handlers.tsv"
    with functions.open("w", newline="") as a, scripts.open("w", newline="") as b:
        fn = csv.writer(a, delimiter="\t", lineterminator="\n")
        hd = csv.writer(b, delimiter="\t", lineterminator="\n")
        fn.writerow(
            ["image", "address", "source", "name", "c_line", "body_ranges", "interpreter_tokens"]
        )
        hd.writerow(
            [
                "image",
                "token",
                "name",
                "target",
                "write_va",
                "write_bytes",
                "operand",
                "constant_source_va",
                "source",
                "c_line",
            ]
        )
        for entry in primary["modules"]:
            key = entry["id"]
            group = handlers.get(key)
            funcs = lookup(entry, per_saved[key])
            tokens = {}
            if group:
                require(interpreter["inputs"][entry["sha256"]] == key, key)
                proof = writes(entry, group)
                for slot in group["entries"]:
                    addr = f"{slot['handler']:08x}"
                    src, _, line, _ = funcs[addr]
                    pc = slot["handler_write_va"]
                    raw, kind, origin = proof[pc]
                    hd.writerow(
                        [
                            key,
                            slot["token"],
                            slot["name"],
                            addr,
                            f"{pc:08x}",
                            raw,
                            kind,
                            origin,
                            src,
                            line,
                        ]
                    )
                    handler_kinds[kind] += 1
                    tokens.setdefault(addr, []).append(str(slot["token"]))
            sources = Counter()
            for addr, fields in sorted(funcs.items()):
                fn.writerow([key, addr, *fields, ",".join(tokens.get(addr, []))])
                sources[fields[0]] += 1
                if fields[0] == "supplement":
                    totals["anchored_supplement" if addr in tokens else "heuristic_supplement"] += 1
            methods.update(sources)
            totals["distinct_handler_entries"] += len(tokens)
            rows.append(
                {
                    "id": key,
                    "program": entry["summary"]["program"],
                    "sha256": entry["sha256"],
                    "entry": entry["entry_address"],
                    "sources": sources,
                    "handler_entries": len(tokens),
                }
            )
    totals.update(
        entries=sum(methods.values()),
        saved_project_entries=sum(methods.values()) - methods["supplement"],
        handler_slots=sum(handler_kinds.values()),
        images=len(keys),
        members=sum(len(r["members"]) for r in expected),
    )
    require(
        totals["entries"]
        == primary["totals"]["functions"]
        + saved["totals"]["added"]
        + extra["totals"]["decompiled"],
        totals,
    )
    receipts = [
        NATIVE / "coverage.json",
        NATIVE / "audit.json",
        SUPPLEMENT / "coverage.json",
        SAVED / "coverage.json",
        functions,
        scripts,
        table,
        INDEX / "pe-batch.json",
    ]
    write(
        NATIVE / "lookup.json",
        {
            "totals": totals,
            "sources": methods,
            "handler_operands": handler_kinds,
            "sha256": {str(p.relative_to(NATIVE.parent)): digest(p) for p in receipts},
            "modules": rows,
        },
    )
    print(totals, methods, handler_kinds)


if __name__ == "__main__":
    main()
