"""Run the emitted list comparisons on tagged integer and real records using Node."""
import base64
import subprocess
from types import SimpleNamespace as Record

from capstone.x86 import X86_REG_ESP
from lift import FnLifter, _LIST_EXTREMA, list_extremum
from recompile import LOCALS_DECL, L_ESP
from wasmgen import Code, Module

mod = Module()
mod.mem_pages = 1
mod.exports.append(('memory', 2, 0))
sig = mod.add_type([], [])
loops = sorted(_LIST_EXTREMA)
assert len(loops) == 4
for index, loop in enumerate(loops):
    for changed in (False, True):
        # A nonmatching call site with an identical floating load must stay untouched.
        region = bytearray(loop)
        if changed:
            region[11] ^= 1
        image = Record(base=0x400000, mem=region)
        address = image.base + 13
        assert list_extremum(image, address) == (not changed)
        ctx = Record(rec=Record(img=image), rt={})
        fn = FnLifter(ctx, Record(blocks={}))
        code = fn.c = Code()
        # Choose an unaligned base. No live guest, filesystem or CD is needed.
        code.i32(29)
        code.set(L_ESP)
        operand = Record(size=8, base=X86_REG_ESP, disp=region[16], seg=0, index=0)
        fn.x87(Record(addr=address, bytes=region[13:17], mn='fld', ops=[operand]), 0)
        ref = mod.add_func(sig, LOCALS_DECL, code.b)
        mod.exports.append((('control' if changed else 'loop') + str(index), 0, ref))

test = r"""
const assert = require('node:assert/strict');
const bytes = Buffer.from(process.argv[1], 'base64');
const {exports:e} = new WebAssembly.Instance(new WebAssembly.Module(bytes));
const mem = Buffer.from(e.memory.buffer);
const slot = 29 + 32;
let checks = 0;
for(let i = 0; i < 4; ++i) {
  // Values include Tim's 3–3–2 tie and the stale upper word observed on the CD.
  for(const a of [-2147483648, -9, 0, 1, 2, 3, 4, 2147483647]) {
    for(const high of [0, 0x3ee80050, 0x7ff00000, 0xffffffff]) {
      mem.fill(0x5a);
      mem[slot + 1] = 1;
      mem.writeInt32LE(a, slot + 2);
      mem.writeUInt32LE(high, slot + 6);
      const expected = Buffer.from(mem);
      e['control' + i]();
      assert(mem.equals(expected));
      e['loop' + i]();
      expected[slot + 1] = 2;
      expected.writeDoubleLE(a, slot + 2);
      assert(mem.equals(expected));
      checks += 2;
    }
  }
  for(const tag of [0, 2, 3, 7]) {
    mem.fill(0x6a);
    mem[slot + 1] = tag;
    mem.writeDoubleLE(-1.25, slot + 2);
    const before = Buffer.from(mem);
    e['loop' + i]();
    assert(mem.equals(before));
    checks++;
  }
}
console.log('List comparisons passed', checks, 'memory checks');
"""
subprocess.run(['node', '-e', test, base64.b64encode(mod.encode()).decode('ascii')], check=True)
