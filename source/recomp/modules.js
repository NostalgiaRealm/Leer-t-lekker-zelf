// Side modules are immutable, build-time translations. A process owns the x86
// registers, linear memory and indirect function table. Nothing here decodes x86.
function normalized(name) {
  return String(name).replaceAll('\\', '/').replace(/^([a-z]:)?\/+|^\.\//i, '').toLowerCase();
}

/**
 * Attach after Machine.instantiate(playerWasm, playerCodeMap).
 * read(path) returns Uint8Array synchronously, relative to the recompilation URL.
 * The returned activate(moduleOrPathOrBase) maps the module and its dependencies.
 * DLL initialization and notifications belong to the Win32 loader. Its ordering
 * is available through activate.loaded, which appends dependencies first.
 */
export function attachModules(machine, read) {
  const { modules } = machine.meta;
  const { CODE_MAP, MAP_LO, IMAGE_END } = machine.layout;
  const exact = new Map(), aliases = new Map(), bases = new Map();
  const active = new Map();
  const loaded = [];
  for (const m of modules) {
    bases.set(m.base, m);
    for (const path of [m.path || m.file, ...(m.aliases || [])]) exact.set(normalized(path), m);
  }
  for (const [path, m] of [...exact].sort(([a], [b]) => a.split('/').length - b.split('/').length)) {
    const file = path.split('/').at(-1);
    for (const alias of [file, file.replace(/\.[^.]*$/, '')]) {
      if (!aliases.has(alias)) aliases.set(alias, m);
    }
  }

  function lookup(input) {
    if (typeof input === 'number') return bases.get(input);
    if (input && typeof input === 'object') return bases.get(input.base);
    const path = normalized(input);
    return exact.get(path) || aliases.get(path.split('/').at(-1));
  }

  function copyPatch(m, address, data) {
    const raw = atob(data);
    if (address < m.base || address + raw.length > m.base + m.size) {
      throw new Error('PE overlay exceeds image for ' + m.file);
    }
    for (let i = 0; i < raw.length; i++) machine.u8[address + i] = raw.charCodeAt(i);
  }

  function activate(input) {
    const m = lookup(input);
    if (!m) return null;
    if (active.has(m.base)) return m;
    let instance = machine.instance;
    if (m !== modules[0] && m.wasm) {
      const bytes = read(m.wasm);
      const binary = bytes instanceof WebAssembly.Module ? bytes : new WebAssembly.Module(bytes);
      const data = read(m.codeMap);
      if (data.byteLength % 8) throw new Error('Invalid code map for ' + m.file);
      const pairs = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const game = { ...machine.exports, tableBase: m.tableBase };
      instance = new WebAssembly.Instance(binary, { env: machine.env, game });
      for (let i = 0; i < pairs.byteLength; i += 8) {
        const addr = pairs.getUint32(i, true), index = pairs.getUint32(i + 4, true);
        if (addr < m.base || addr >= m.base + m.size || addr >= IMAGE_END ||
            index >= m.tableCount || m.tableBase + index > 65535) {
          throw new Error('Out-of-range code map entry in ' + m.file);
        }
        machine.u16[(CODE_MAP >>> 1) + addr - MAP_LO] = m.tableBase + index;
      }
    }
    for (const [address, data] of m.patches || []) copyPatch(m, address, data);
    // Mark mapped before descent so cycles and reentrant LoadLibrary calls work.
    active.set(m.base, instance);
    for (const base of m.dependencies || []) {
      if (!activate(base)) throw new Error('Missing native dependency of ' + m.file);
    }
    for (const [slot, address] of m.links || []) machine.view.setUint32(slot, address, true);
    loaded.push(m);
    return m;
  }
  activate.lookup = lookup;
  activate.loaded = loaded;
  activate.active = active;
  activate(modules[0]);
  return activate;
}
