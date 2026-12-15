// Construct and link every issue-specific process without executing game or DLL entrypoints.
// A separate test exercises the isolated 190-byte fill routine with sentinel boundaries.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Machine } from '../../source/host/machine.js';
import { attachModules } from '../../source/recomp/modules.js';

const root = path.resolve(process.argv[2] || 'work/recomp/all');
const cache = new Map(), active = new Set(), digests = new Set();
const raw = f => fs.readFileSync(path.join(root, f));
function read(f) {
  if (!cache.has(f)) cache.set(f, f.endsWith('.wasm') ? new WebAssembly.Module(raw(f)) : raw(f));
  return cache.get(f);
}
const summary = JSON.parse(raw('summary.json'));
const handlers = new Map();
for (const line of fs.readFileSync('original-game-decompiled/native/handlers.tsv','utf8').trim().split('\n').slice(1)) {
  const [id, token, , addr] = line.split('\t');
  const group = handlers.get(id) || [];
  group.push([token, parseInt(addr, 16)]);
  handlers.set(id, group);
}
const checks = { releases: 0, auxiliary: 0, images: 0, patches: 0, links: 0, bindings: 0, slots: 0, fill: 0, interpreter: 0 };
function fillTest(m) {
  const sp = m.layout.STACK_TOP - 16;
  for (const flags of [8, 24]) {
    for (let skew=0;skew<8;skew++) {
      const buf = m.layout.HEAP_BASE + 4096 + skew;
      m.u32[0x500d14>>>2] = flags;
      m.u8.fill(0x55, buf-1, buf+191);
      m.u32[(sp+4)>>>2] = buf;
      assert.equal(m.__call(0x482f30,sp,0,0,0),buf);
      assert.equal(m.u8[buf-1],0x55);
      assert.equal(m.u8[buf+190],0x55);
      assert(!m.u8.subarray(buf,buf+190).some(Boolean));
      checks.fill++;
    }
  }
}
async function inspect(meta, auxiliary) {
  const main = meta.modules[0];
  const m = await new Machine(meta).instantiate(read(main.wasm),read(main.codeMap));
  const activate = attachModules(m,read);
  const slot = addr => m.u16[(meta.layout.CODE_MAP>>>1) + addr - meta.layout.MAP_LO];
  for (const mod of meta.modules) {
    assert.equal(activate(mod.path), mod, mod.path);
    assert.equal(activate(mod.base), mod);
    for (const alias of mod.aliases) assert.equal(activate(alias),mod);
    for (const [site, expected] of mod.links || []) {
      assert.equal(m.view.getUint32(site,true),expected);
      if (!auxiliary) checks.links++;
    }
    for (const [site, encoded] of mod.patches || []) {
      const bytes = Buffer.from(encoded,'base64');
      assert(bytes.equals(m.u8.subarray(site,site+bytes.length)));
      if (!auxiliary) checks.patches++;
    }
    if (mod.entry) assert.equal(typeof m.exports.table.get(slot(mod.entry)),'function');
    if (!active.has(mod.image)) {
      const map = read(mod.codeMap);
      for (let i=0;i<map.length;i+=8) {
        const addr = map.readUInt32LE(i), target = map.readUInt32LE(i+4) + mod.tableBase;
        assert.equal(slot(addr),target);
        assert.equal(typeof m.exports.table.get(target),'function');
        checks.slots++;
      }
      for (const [token,addr] of handlers.get(mod.image) || []) {
        assert(slot(addr)>0,mod.image+' interpreter '+token);
        checks.interpreter++;
      }
      active.add(mod.image);
    }
    digests.add(mod.sha256);
    if (!auxiliary) checks.bindings++;
  }
  assert.equal(activate.loaded.length,meta.modules.length);
  assert.equal(activate.active.size,meta.modules.length);
  assert.equal(activate('a-nonexistent-library.dll'),null);
  if (!auxiliary && meta.release===483) fillTest(m);
}
for (const id of summary.releaseIds || Array.from({length:summary.releases}, (_,i)=>i)) {
  const meta = JSON.parse(raw(id+'/game.meta.json'));
  assert.equal(meta.release,id);
  await inspect(meta,false);
  checks.releases++;
  for (const other of meta.auxiliary || []) {
    const aux = JSON.parse(raw(other.meta));
    assert.equal(aux.modules[0].path,other.path);
    digests.add(aux.modules[0].sha256);
    if (!active.has(aux.modules[0].image)) {
      await inspect(aux,true);
      checks.auxiliary++;
    }
  }
  if ((id%32)===0) global.gc?.();
}
checks.images=active.size;
checks.rawVariants=digests.size;
for (const k of ['releases','images','bindings','rawVariants']) assert.equal(checks[k],summary[k],k);
fs.writeFileSync(path.join(root,'checks.json'),JSON.stringify(checks,null,2)+'\n');
console.log(checks);
