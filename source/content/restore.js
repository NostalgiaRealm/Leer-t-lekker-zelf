// Release Wasm files carry the translated instructions and an offset map.
// Every active data segment is zeroed on disk. Copy verified, local data into
// those slots before compilation. No executable instructions are translated here.
import { readMediaSync } from './disc.js';

export function requiredInput(mod) {
  return mod.expandedSha256 || mod.repair?.sha256 || mod.sha256;
}

function readMap(input) {
  const size = new DataView(input.buffer, input.byteOffset, input.byteLength)
    .getUint32(input.byteLength - 4, true);
  const start = input.byteLength - 4 - size;
  if (start < 8 || size === 0) throw new Error('Invalid local module map');
  const map = JSON.parse(new TextDecoder().decode(input.subarray(start, start + size)));
  if (map.schema !== 1 || map.bytes >= start || !map.fileBytes) throw new Error('Bad module layout');
  return map;
}

function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
}

// Also used by staging to check each alternate PE against its compiled image.
export function fillSegments(mod, input, readSource) {
  const map = readMap(input);
  if (mod.image !== map.image || mod.base !== map.base ||
      mod.size !== map.size) throw new Error('Wrong module for ' + mod.file);
  const {sections,fileBytes} = mod.localSections || map;
  const data = readSource(fileBytes);
  if (data.length !== fileBytes) throw new Error('Incomplete file for ' + mod.file);
  const memory = new Uint8Array(map.size);
  for (const [file, rva, n] of sections) memory.set(data.subarray(file, file + n), rva);
  const view = new DataView(memory.buffer);
  const u32 = at => view.getUint32(at, true);
  const put = (at, value) => view.setUint32(at, value, true);
  // All relocation sites and import addresses were resolved at build time.
  for (const rva of map.relocations) put(rva, u32(rva) + map.delta);
  for (const [rva, target] of map.imports) put(rva, target);
  // Some releases share all translated code but have different PE resources,
  // including sparse ranges absent from the reference module's active segments.
  if (mod.localPatches) mod.patches = mod.localPatches.map(([address, n]) => {
    const start = address - map.base;
    if (start < 0 || start + n > memory.length) throw new Error('Resource exceeds PE image');
    return [address, base64(memory.subarray(start, start + n))];
  });
  const wasm = input.subarray(0, map.bytes);
  for (const [file, rva, n] of map.segments) wasm.set(memory.subarray(rva, rva+n), file);
  return wasm;
}

export function restoreModule(meta, media, path, input) {
  if (!meta.localData || !path.endsWith('.wasm')) return input;
  const mod = meta.modules.find(m => m.wasm === path);
  if (!mod) throw new Error('Unknown local module ' + path);
  const file = media?.entries?.get(requiredInput(mod));
  if (!file) {
    const kind = mod.expandedSha256 ? 'expanded copy' : mod.repair ? 'intact copy' : 'original';
    throw new Error('This edition needs a verified ' + kind + ' of ' + mod.file + '.');
  }
  return fillSegments(mod, input, size => readMediaSync(new FileReaderSync(), file, 0, size));
}
