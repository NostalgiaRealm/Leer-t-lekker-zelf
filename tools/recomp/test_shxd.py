"""Regression check: SHRD/SHLD with an immediate count set CF to the last bit shifted out.

Flash fixed-point code (FlashAst.x32, FixedMul at 6a21378a) rounds with `imul ebx; shrd eax,edx,16; adc eax,0`.
Before the fix the lifter left the flags of the preceding IMUL in place, so the rounding carry was lost and
every transformed Flash coordinate could come out one unit low. The lifted code runs in Node and is compared
with x86 semantics computed here.
"""
import base64
import subprocess
from types import SimpleNamespace as Record

from capstone import Cs, CS_ARCH_X86, CS_MODE_32

from lift import FnLifter
from recompile import (LOCALS_DECL, FUNC_PARAMS, FUNC_RESULTS, L_ESP, L_EAX, L_EBX, L_ECX, L_EDX, FC, FZ, FS, FO, FP, Insn, flag_effect)
from wasmgen import Code, Module, I32_STORE

cs = Cs(CS_ARCH_X86, CS_MODE_32)
cs.detail = True


def insns(code):
    return [Insn(x) for x in cs.disasm(code, 0x1000)]


# imul ebx ; shrd eax,edx,16 ; adc eax,0 ; adc ecx,0   (ecx collects the carry of the adc)
FIXMUL = bytes.fromhex('f7eb' '0facd010' '83d000')
# shld edx,eax,12 ; adc ecx,0  (carry = bit 20 of the old edx)
SHLD = bytes.fromhex('0fa4c20c' '83d100')

for i in insns(FIXMUL)[1:2] + insns(SHLD)[:1]:
    assert flag_effect(i)[1] & FC, i.text

mod = Module()
mod.mem_pages = 1
mod.exports.append(('memory', 2, 0))
sig = mod.add_type(FUNC_PARAMS, FUNC_RESULTS)   # the locals layout of translated functions
mask = 0xFFFFFFFF


def build(name, program, live, regs, out):
    fn = Record(blocks={}, mode_b=True, name=name, mmx=False)
    lifter = FnLifter(Record(rec=Record(img=None), rt={}), fn)
    c = lifter.c = Code()
    for reg, value in regs.items():
        c.i32(value - (1 << 32) if value & 0x80000000 else value)
        c.set(reg)
    for k, i in enumerate(program):
        lifter.insn(i, live[k], None, k)
    for slot, reg in enumerate(out):
        c.i32(slot * 4)
        c.get(reg)
        c.mem(I32_STORE, 0)
    c.get(L_ESP)
    c.get(L_EAX)
    mod.exports.append((name, 0, mod.add_func(sig, LOCALS_DECL, c.b)))


def s32(v):
    return v - (1 << 32) if v & 0x80000000 else v


cases = []
values = [0, 1, 0x7FFF, 0x8000, 0x18000, 0x10000, 0x12345678, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF, 0xFFFF8000, 0x00C80000, 0x0001A000]
n = 0
fix = insns(FIXMUL)
for a in values:
    for b in values:
        p = s32(a) * s32(b)
        lo, hi = p & mask, (p >> 32) & mask
        eax = ((lo >> 16) | (hi << 16)) & mask
        eax = (eax + ((lo >> 15) & 1)) & mask
        name = 'f%d' % n
        n += 1
        build(name, fix, [FC | FO, FC, 0], {L_EAX: a, L_EBX: b, L_EDX: 0, L_ECX: 0}, [L_EAX])
        cases.append((name, [eax]))
sh = insns(SHLD)
for a in values:
    for d in values:
        edx = ((d << 12) | (a >> 20)) & mask
        cf = (d >> 20) & 1
        name = 'g%d' % n
        n += 1
        build(name, sh, [FC, 0], {L_EAX: a, L_EDX: d, L_ECX: 0}, [L_EDX, L_ECX])
        cases.append((name, [edx, cf]))

test = r"""
const assert = require('node:assert/strict');
const bytes = Buffer.from(process.argv[1], 'base64');
const cases = JSON.parse(process.argv[2]);
const {exports:e} = new WebAssembly.Instance(new WebAssembly.Module(bytes));
const mem = new Uint32Array(e.memory.buffer);
for (const [name, want] of cases) {
  mem.fill(0x5a5a5a5a, 0, 4);
  e[name](0, 0, 0, 0);
  assert.deepEqual(Array.from(mem.subarray(0, want.length)), want, name);
}
console.log('SHRD/SHLD carry checks passed', cases.length);
"""
import json
subprocess.run(['node', '-e', test, base64.b64encode(mod.encode()).decode('ascii'), json.dumps(cases)], check=True)
