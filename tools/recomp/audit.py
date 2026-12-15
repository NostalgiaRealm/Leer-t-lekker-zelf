"""Reconcile compiler output with the decompiled functions and public entry points."""
from collections import Counter, defaultdict, deque
import csv
from capstone.x86 import X86_OP_IMM


def address_map(dest, rec, ctx, handlers, failures, code_map, table, kept_bodies):
    img = rec.img
    public = defaultdict(list)
    for m in img.modules:
        if m["entry"]:
            public[m["entry"]].append("entry")
        for ordinal, label, addr in m["exports"]:
            public[addr].append(label or f"#{ordinal}")
    for addr, tokens in handlers.items():
        public[addr].append(f"interpreter:{tokens}")
    known = set(rec.ghidra) | set(rec.funcs) | set(rec.replacements) | set(rec.build_failures) | set(public)
    callers, edges = defaultdict(set), defaultdict(set)
    decoded = set()
    for addr, f in rec.funcs.items():
        for b in f.blocks.values():
            if b.kind == "tail":
                edges[addr].add(b.target)
            for i in b.insns:
                if i.addr not in decoded:
                    off = i.addr - img.base
                    if img.mem[off:off+i.size] != i.bytes:
                        raise ValueError(f"source bytes changed after decode at {i.addr:08x}")
                    decoded.add(i.addr)
                if i.mn == "call" and i.ops[0].type == X86_OP_IMM:
                    edges[addr].add(i.ops[0].imm & 0xffffffff)
        for t in edges[addr]:
            callers[t].add(addr)
            known.add(t)
    slots = dict(code_map)
    status = Counter()
    direct = {a: None for a in public}
    todo = deque(direct)
    while todo:
        a = todo.popleft()
        for t in sorted(edges[a]):
            if t not in direct:
                direct[t] = a
                todo.append(t)
    issues, blocked = [], []
    with (dest / "game.addresses.tsv").open("w", newline="") as out:
        writer = csv.writer(out, delimiter="\t", lineterminator="\n")
        writer.writerow(["image", "original_va", "linked_va", "slot", "wasm_function", "body_index", "status",
                         "entry", "label", "c_source", "c_line", "instructions", "callers", "problem"])
        for a in sorted(known):
            m = next((x for x in img.modules if x["base"] <= a < x["base"] + x["size"]), None)
            f = rec.funcs.get(a)
            row = rec.ghidra.get(a, {})
            r = rec.replacements.get(a, {})
            problem = failures.get(a, rec.build_failures.get(a, ""))
            if problem:
                state = "untranslated" if a in failures else "decode-failure"
            elif r.get("inline"):
                state = "inline"
            elif r.get("body"):
                state = "compiler-helper"
            elif f:
                state = "guarded" if r.get("hook") else "translated"
            elif a in public and not img.is_text(a):
                state = "data-export"
            elif a in public or callers[a]:
                state, problem = "unresolved", "no mapped function entry"
            else:
                state = "not-discovered"
            if problem:
                if a in public:
                    blocked.append(f"{a:08x} {','.join(public[a])} {problem}")
                if a in direct:
                    path = [a]
                    while direct[path[-1]] is not None:
                        path.append(direct[path[-1]])
                    issues.append(" -> ".join(f"{p:08x}" for p in path[::-1]) + " " + problem)
            slot = slots.get(a)
            index = table[slot] if slot is not None else ""
            status[state] += 1
            writer.writerow([m["id"] if m else "", f"{a-m['delta']:08x}" if m else "", f"{a:08x}",
                             slot, index, kept_bodies.get(a), state, ",".join(public.get(a, [])),
                             r.get("name", f.name if f else row.get("name", "")), row.get("source"),
                             row.get("c_line"), f.insn_count if f else 0,
                             ",".join(f"{t:08x}" for t in sorted(callers[a])), problem])
    return {"byStatus": dict(sorted(status.items())), "publicEntries": len(public),
            "interpreterTargets": len(handlers), "decodedInstructions": len(decoded),
            "unmappedPublic": blocked, "potentialDirectGaps": issues}
