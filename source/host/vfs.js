// Based on the owner's RedCat Kleuter and Maisy's Playhouse host VFS.
// Windows paths are case-insensitive. Directory listings retain the original spelling.
export function normalizePath(path, cwd = 'C:\\') {
  let s = String(path).replaceAll('/', '\\');
  if (/^[A-Za-z]:/.test(s)) {
    if (s[2] !== '\\') s = s.slice(0, 2) + '\\' + s.slice(2);
  } else if (s.startsWith('\\')) s = cwd.slice(0, 2) + s;
  else s = cwd.replace(/\\$/, '') + '\\' + s;
  const parts = [];
  for (const part of s.slice(3).split('\\')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return (s.slice(0, 2) + '\\' + parts.join('\\')).toUpperCase();
}

function checkBounds(size, offset, length) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) ||
      length < 0 || offset + length > size) throw new RangeError('read past end of file');
}

export class Vfs {
  constructor() {
    this.drives = {
      C: { type: 3, label: '', serial: 0x20001219 },
      D: { type: 5, label: '', serial: 0 },
    };
    this.files = new Map();
    this.dirs = new Set(['C:\\', 'D:\\']);
    this.display = new Map();
    this.onPersist = null;
    this.dirty = new Set();
  }

  _remember(path, directory) {
    const parts = path.replaceAll('/', '\\').split('\\').filter(Boolean);
    let prefix = parts[0].toUpperCase();
    for (let i = 1; i < parts.length; i++) {
      prefix += '\\' + parts[i].toUpperCase();
      if (!this.display.has(prefix)) this.display.set(prefix, parts[i]);
      if (directory || i < parts.length - 1) this.dirs.add(prefix);
    }
  }

  mount(path, size, reader) {
    const key = normalizePath(path);
    this.files.set(key, { path: key, size, reader, readOnly: true });
    this._remember(path, false);
  }

  add(path, data, { readOnly = false, persist = false } = {}) {
    const key = normalizePath(path);
    this.files.set(key, { path: key, size: data.length, data, readOnly, persist });
    this._remember(path, false);
  }

  mkdir(path) {
    const key = normalizePath(path);
    this.dirs.add(key);
    this._remember(path, true);
  }

  stat(path) {
    const key = normalizePath(path);
    const file = this.files.get(key);
    if (file) return file;
    if (this.dirs.has(key)) return { path: key, dir: true, size: 0 };
    return null;
  }

  size(st) { return st.size; }

  read(st, pos, n, dst, dstOff = 0) {
    checkBounds(st.size, pos, n);
    checkBounds(dst.length, dstOff, n);
    if (st.data) dst.set(st.data.subarray(pos, pos + n), dstOff);
    else st.reader.read(pos, n, dst, dstOff);
  }

  create(path) {
    const key = normalizePath(path);
    if (!key.startsWith('C:\\') || this.dirs.has(key) || this.files.get(key)?.readOnly) return false;
    this.add(key, new Uint8Array(0), { persist: true });
    this.display.set(key, path.replaceAll('/', '\\').split('\\').pop());
    this.dirty.add(key);
    return true;
  }

  write(st, pos, bytes) {
    if (st.readOnly || !st.data) return false;
    if (!Number.isSafeInteger(pos) || pos < 0) throw new RangeError('invalid write offset');
    const end = pos + bytes.length;
    if (end > st.data.length) {
      const grown = new Uint8Array(Math.max(end, st.data.length * 2, 256));
      grown.set(st.data.subarray(0, st.size));
      st.data = grown;
    }
    if (pos > st.size) st.data.fill(0, st.size, pos);
    st.data.set(bytes, pos);
    st.size = Math.max(end, st.size);
    this.dirty.add(st.path);
    return true;
  }

  truncate(st, size) {
    if (st.readOnly || !st.data) return false;
    if (!Number.isSafeInteger(size) || size < 0) throw new RangeError('invalid size');
    if (size > st.size) this.write(st, size, new Uint8Array(0));
    st.size = size;
    this.dirty.add(st.path);
    return true;
  }

  flush(st) {
    if (st.persist && this.onPersist && this.files.get(st.path) === st) {
      this.onPersist(st.path, st.data.slice(0, st.size));
    }
    this.dirty.delete(st.path);
  }

  flushAll() {
    for (const path of this.dirty) {
      const entry = this.files.get(path);
      if (entry) this.flush(entry);
    }
  }

  remove(path) {
    const key = normalizePath(path);
    const st = this.files.get(key);
    if (!st || st.readOnly) return false;
    this.files.delete(key);
    this.dirty.delete(key);
    this.display.delete(key);
    if (st.persist && this.onPersist) this.onPersist(key, null);
    return true;
  }

  rename(from, to) {
    const a = normalizePath(from);
    const b = normalizePath(to);
    const st = this.files.get(a);
    if (!st || st.readOnly || !b.startsWith('C:\\') || this.dirs.has(b) || this.files.get(b)?.readOnly) return false;
    this.files.delete(a);
    this.dirty.delete(a);
    this.display.delete(a);
    st.path = b;
    this.files.set(b, st);
    this._remember(to, false);
    if (a !== b && st.persist && this.onPersist) this.onPersist(a, null);
    this.flush(st);
    return true;
  }

  find(pattern) {
    const key = normalizePath(pattern);
    const k = key.lastIndexOf('\\');
    const dir = key.slice(0, k);
    const mask = key.slice(k + 1);
    const rx = new RegExp('^' + mask.replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    const loose = mask === '*.*' || mask === '*';
    const out = [];
    const seen = new Set();
    const consider = (path, entry) => {
      const kk = path.lastIndexOf('\\');
      if (path.slice(0, kk) !== dir) return;
      const name = path.slice(kk + 1);
      if (!name || seen.has(name)) return;
      if (loose || rx.test(name)) {
        seen.add(name);
        out.push({ name: this.display.get(path) || name, size: entry ? entry.size : 0, dir: !entry });
      }
    };
    for (const [path, f] of this.files) consider(path, f);
    for (const d of this.dirs) consider(d, null);
    return out;
  }
}

// A release shares a cache across media, so hundreds of small WAVs cannot
// each retain an independent cache. The first four arguments preserve the old API.
export class RangeReader {
  constructor(size, fetch, blockSize = 1 << 18, maxBlocks = 48, blocks = new Map(), prefix = '') {
    if (!Number.isSafeInteger(size) || size < 0 || !Number.isInteger(blockSize) || blockSize < 1 ||
        !Number.isInteger(maxBlocks) || maxBlocks < 1) throw new RangeError('invalid range reader');
    this.size = size;
    this.fetch = fetch;
    this.blockSize = blockSize;
    this.maxBlocks = maxBlocks;
    this.blocks = blocks;
    this.prefix = prefix;
    this.bytesFetched = 0;
    this.requests = 0;
    this.last = -2;
  }

  key(k) { return this.prefix ? this.prefix + ':' + k : k; }

  block(k) {
    const key = this.key(k);
    const cached = this.blocks.get(key);
    if (cached) {
      this.blocks.delete(key);
      this.blocks.set(key, cached);
      this.last = k;
      return cached;
    }
    const off = k * this.blockSize;
    checkBounds(this.size, off, 1);
    // Read ahead after sequential access is established. Random header reads stay small.
    const limit = this.last + 1 === k ? Math.min(4, this.maxBlocks) : 1;
    let run = 1;
    while (run < limit && !this.blocks.has(this.key(k + run)) &&
           (k + run) * this.blockSize < this.size) run++;
    const len = Math.min(run * this.blockSize, this.size - off);
    const data = this.fetch(off, len);
    if (!(data instanceof Uint8Array) || data.byteLength !== len) throw new Error('incomplete media range');
    this.bytesFetched += len;
    this.requests++;
    this.last = k;
    for (let j = 0; j < run; j++) {
      // Copy blocks individually to avoid retaining a full run after a partial eviction.
      const piece = new Uint8Array(data.subarray(j * this.blockSize, Math.min((j + 1) * this.blockSize, len)));
      this.blocks.set(this.key(k + j), piece);
    }
    while (this.blocks.size > this.maxBlocks) this.blocks.delete(this.blocks.keys().next().value);
    return this.blocks.get(key);
  }

  read(pos, n, dst, dstOff = 0) {
    checkBounds(this.size, pos, n);
    checkBounds(dst.length, dstOff, n);
    while (n > 0) {
      const k = Math.floor(pos / this.blockSize);
      const o = pos - k * this.blockSize;
      const b = this.block(k);
      const take = Math.min(n, b.length - o);
      dst.set(b.subarray(o, o + take), dstOff);
      pos += take;
      dstOff += take;
      n -= take;
    }
  }
}
