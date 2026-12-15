// Remove every active data payload produced by tools/recomp/wasmgen.py.
// A custom section contains offset and relocation tables only. The import
// checker below round-trips each canonical module and checks every overlay.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, openSync, readSync, closeSync } from 'node:fs';
import { fillSegments, requiredInput } from '../../source/content/restore.js';

export const hash = data => createHash('sha256').update(data).digest('hex');
const raw = digest => (process.env.LEARNING_LAND_OBJECTS || 'original-game-decompiled/inputs/objects')
  + '/' + digest.slice(0,2) + '/' + digest;
export const imagePath = spec => spec.id==='8312d6f36eae26e0'
  ? process.env.LEARNING_LAND_XCURSOR || spec.path
  : process.env.LEARNING_LAND_OBJECTS ? raw(spec.sha256) : spec.path;

function uleb(n) {
  const result = [];
  do {
    result.push((n & 127) | (n > 127 ? 128 : 0));
    n >>>= 7;
  } while (n);
  return Buffer.from(result);
}

function activeSegments(wasm, mod) {
  let pos = 8, found = 0;
  const segments = [];
  function leb() {
    let n = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const b = wasm.readUInt8(pos++);
      n |= (b & 127) << shift;
      if (!(b & 128)) return n >>> 0;
    }
    throw new Error('Bad Wasm integer');
  }
  while (pos < wasm.length) {
    const id = wasm.readUInt8(pos++);
    const size = leb(), end = pos + size;
    assert(end <= wasm.length);
    if (id === 11) {
      found++;
      const count = leb();
      for (let i=0; i<count; i++) {
        assert.equal(leb(), 0); // Active data at an i32.const offset
        assert.equal(wasm[pos++], 0x41);
        const rva = leb() - mod.base;
        assert.equal(wasm[pos++], 0x0b);
        const length = leb();
        assert(rva >= 0 && rva + length <= mod.size && pos + length <= end);
        segments.push([pos,rva,length]);
        pos += length;
      }
      assert.equal(pos,end);
    }
    pos = end;
  }
  assert.equal(found, 1);
  assert(segments.length);
  return segments;
}

function sectionsOf(pe, mod) {
  const u32 = at => pe.readUInt32LE(at);
  const u16 = at => pe.readUInt16LE(at);
  const nt = u32(60);
  assert.equal(pe.subarray(nt,nt+4).toString(),'PE\0\0');
  assert.equal(mod.size,u32(nt+24+56));
  assert.equal(mod.preferredBase,u32(nt+24+28));
  const sections = [[0,0,u32(nt+24+60)]];
  for (let i=0; i<u16(nt+6); i++) {
    const at = nt + 24 + u16(nt+20) + i*40;
    const length = Math.min(u32(at+16),u32(at+8) || u32(at+16));
    if (length) sections.push([u32(at+20),u32(at+12),length]);
  }
  const fileBytes = Math.max(...sections.map(([file,,n])=>file+n));
  return { sections, fileBytes };
}

function sectionMap(pe, meta, image, wasm) {
  const mod = meta.modules[0];
  const {sections,fileBytes} = sectionsOf(pe,mod);
  const u32 = at => pe.readUInt32LE(at);
  const nt = u32(60);
  const delta = mod.base - mod.preferredBase;
  const relocations = [];
  if (delta) {
    const temp = Buffer.alloc(mod.size);
    for (const [file,rva,n] of sections) pe.copy(temp,rva,file,file+n);
    const dir = nt + 24 + 96 + 5*8;
    let pos = u32(dir);
    const end = pos + u32(dir+4);
    while (pos < end) {
      const page = temp.readUInt32LE(pos), size = temp.readUInt32LE(pos+4);
      if (size < 8) break;
      for (let p = pos + 8; p < pos + size; p+=2) {
        const val = temp.readUInt16LE(p);
        if (val >>> 12 === 3) relocations.push(page+(val&4095));
        else assert.equal(val >>> 12,0);
      }
      pos += size;
    }
  }
  const thunks = new Map(Object.entries(meta.thunks).map(([id,name])=>[name,Number(id)]));
  const imports = Object.entries(meta.iat).map(([address,name])=>{
    const target = meta.layout.THUNK_BASE + thunks.get(name);
    assert(Number.isSafeInteger(target));
    return [Number(address)-mod.base,target];
  });
  const segments = activeSegments(wasm,mod);
  return { schema:1, image, base:mod.base, size:mod.size, bytes:wasm.length, sections, fileBytes,
           delta, relocations, imports, segments };
}

export function stripImage(spec,meta,wasm) {
  const pe = readFileSync(imagePath(spec));
  assert.equal(hash(pe),spec.sha256);
  assert.equal(meta.modules[0].sha256,spec.sha256);
  const map = sectionMap(pe,meta,spec.id,wasm);
  const bare = Buffer.from(wasm);
  let removed = 0;
  for (const [file,,n] of map.segments) {
    bare.fill(0,file,file+n);
    removed += n;
  }
  const name = Buffer.from('local-map');
  const json = Buffer.from(JSON.stringify(map));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(json.length);
  const custom = Buffer.concat([uleb(name.length),name,json,size]);
  const input = Buffer.concat([bare,Buffer.of(0),uleb(custom.length),custom]);
  assert(WebAssembly.validate(input), 'Invalid stripped Wasm ' + spec.id);
  const mod = {...meta.modules[0], image:spec.id};
  const output = fillSegments(mod,Buffer.from(input),n=>pe.subarray(0,n));
  assert.equal(hash(output),hash(wasm),'Reassembly failed for ' + spec.id);
  return {input, removed, map};
}

function source(digest,n) {
  const fd = openSync(raw(digest),'r');
  try {
    const b = Buffer.alloc(n);
    assert.equal(readSync(fd,b,0,n,0),n);
    return b;
  } finally { closeSync(fd); }
}

export function stripVariant(mod) {
  const result = {...mod};
  if (mod.patches) {
    // Alternate .rsrc virtual lengths can expose more bytes from the same
    // physical section. The offset map must follow the actual imported file.
    result.localSections=sectionsOf(source(mod.sha256,4096),mod);
    result.localPatches = mod.patches.map(([at,data])=>[at,Buffer.from(data,'base64').length]);
    delete result.patches;
  }
  return result;
}

export function verifyVariant(mod,stripped,map,wasm) {
  const variant = stripVariant(mod);
  const out = fillSegments(variant,Buffer.from(stripped),n=>source(requiredInput(mod),n));
  // Restore every active run then check that the only differences from
  // the canonical Wasm are exactly the compiler's verified variant patches.
  const ranges = mod.patches.map(([at,text],i)=>{
    const data = Buffer.from(text,'base64');
    assert.equal(hash(Buffer.from(variant.patches[i][1],'base64')),hash(data),
                 'PE data differs for ' + mod.file + ' at ' + at.toString(16));
    return [at-mod.base,at-mod.base+data.length,data];
  });
  const expected = Buffer.from(wasm);
  for (const [file,rva,n] of map.segments) {
    for (const [start,end,data] of ranges) {
      const first = Math.max(rva,start), last = Math.min(rva+n,end);
      if (first < last) data.copy(expected,file+first-rva,first-start,last-start);
    }
  }
  assert.equal(hash(out),hash(expected),'Variant restoration mismatch ' + mod.sha256);
}
