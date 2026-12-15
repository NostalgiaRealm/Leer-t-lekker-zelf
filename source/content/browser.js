// File and disc import stays on the user's device. Only the chosen release's
// expected names, sizes and digests can become accessible to the game.
import { checkProfile, mountRelease } from './mount.js';
import { discFiles, readMedia, readMediaSync } from './disc.js';

const hex = Array.from({ length: 256 }, (_, n) => n.toString(16).padStart(2, '0'));
const canonical = path => path.replaceAll('\\', '/').normalize('NFC').toUpperCase();

async function verify(entry, file, blockSize) {
  if (entry.size !== file.size) return false;
  const blocks = file.blocks || [file.sha256];
  const step = file.blocks ? blockSize : Math.max(file.size, 1);
  if (!Number.isSafeInteger(step) || step <= 0 ||
      blocks.length !== Math.max(1, Math.ceil(file.size / step))) throw new Error('Bad profile block count');
  for (let i = 0; i < blocks.length; i++) {
    const start = i * step;
    const bytes = await readMedia(entry, start, Math.min(step, file.size - start));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(hash, b => hex[b]).join('') !== blocks[i]) return false;
  }
  return true;
}

export async function prepareMedia(profile, files, onProgress = null) {
  checkProfile(profile);
  if (!globalThis.crypto?.subtle) throw new Error('Local verification requires HTTPS or localhost.');
  const selected = Array.from(files);
  const candidates = new Map(), entries = new Map();
  const total = profile.files.length, totalBytes = profile.bytes;
  let checked = 0, bytes = 0;
  const missing = [];
  function add(record) {
    const full = '/' + canonical(record.path).replace(/^\/+/, '');
    const key = record.size + '/' + full.slice(full.lastIndexOf('/') + 1);
    let list = candidates.get(key);
    if (!list) candidates.set(key, list = []);
    list.push({ full, get: record.get });
  }
  const images=selected.length && selected.every(f=>!f.webkitRelativePath && /\.(iso|bin)$/i.test(f.name));
  if (images) {
    for (const file of selected) {
      for (const record of await discFiles(file)) add(record);
    }
  } else {
    for (const file of selected) add({
      path: file.webkitRelativePath || file.name, size: file.size, get: () => file,
    });
  }
  // Prefer one real issue directory. A multi-issue DVD can repeat both the
  // same filenames and many identical WAVs. The SHA-256 comparison is decisive.
  let issueRoot = '';
  const player = profile.files.find(f => f.path === profile.player);
  async function check(file) {
    const path = canonical(file.path.slice(2));
    const key = file.size + '/' + path.slice(path.lastIndexOf('/') + 1);
    let entry = entries.get(file.sha256);
    if (!entry) {
      const list = (candidates.get(key) || []).filter(r => r.full.endsWith(path));
      // Some discs store underscores in ISO9660 but the full names on a
      // separate filesystem. Only accept this alias with an exact checksum.
      const iso=images && path.replace(/[ &]/g,'_');
      if (iso && iso!==path) {
        const other=file.size+'/'+iso.slice(iso.lastIndexOf('/')+1);
        list.push(...(candidates.get(other) || []).filter(r=>r.full.endsWith(iso)));
      }
      if (issueRoot) list.sort((a, b) => Number(b.full === issueRoot + path) - Number(a.full === issueRoot + path));
      for (const candidate of list) {
        const input = candidate.get();
        if (await verify(input, file, profile.blockSize)) {
          entry = input;
          entries.set(file.sha256, entry);
          if (file === player) issueRoot = candidate.full.slice(0, -path.length);
          break;
        }
      }
    }
    if (!entry) {
      missing.push(file.path);
      return;
    }
    checked++;
    bytes += file.size;
    onProgress?.({ checked, total, bytes, totalBytes, path: file.path });
  }
  // Resolve the player's directory before scheduling other reads. Batch
  // small WAVs to avoid one event-loop round trip per file on mobile. Each
  // large file verifies one 4 MiB block at a time, with 8 MiB per batch.
  await check(player);
  if (!missing.length) {
    let batch=[], budget=0;
    for (const file of profile.files) {
      if (file===player) continue;
      const size=Math.min(file.size,profile.blockSize);
      if (batch.length>=8 || budget+size>8*1024*1024) {
        await Promise.all(batch);
        batch=[]; budget=0;
      }
      batch.push(check(file));
      budget+=size;
    }
    await Promise.all(batch);
  }
  if (missing.length) {
    const error = new Error('Missing or different original files: ' + missing.slice(0, 3).join(', ') +
                            (missing.length > 3 ? ' (+' + (missing.length - 3) + ')' : ''));
    error.missing = missing;
    throw error;
  }
  // Only Italian issue 28 uses this exact packed Xtra. The original verified
  // file remains visible on the CD. Keep the second image private to the loader.
  if (profile.xcursor) {
    const {packed,expanded}=profile.xcursor;
    const source=entries.get(packed);
    if (profile.id!==159 || source?.size!==43008 ||
        packed!=='d2ec62089c28968d949b777f9d6c9ed91566bc83cc14474d3e044ef8ca34df0f' ||
        expanded!=='8312d6f36eae26e093661c22bfbb6bad43a175c50ce18f149bcceaea54c66844') {
      throw new Error('Unrecognized Italian cursor resource');
    }
    const {decodeXCursor}=await import('../host/xcursor.js');
    const image=new Blob([decodeXCursor(await readMedia(source,0,source.size))]);
    if (!await verify(image,{size:99840,sha256:expanded},profile.blockSize)) {
      throw new Error('Cursor resource did not match the translated version');
    }
    entries.set(expanded,image);
  }
  // A few archived discs have a truncated plug-in. Accept only the named,
  // independently verified supplementary copy when present.
  for (const extra of profile.supplements || []) {
    const key = extra.size + '/' + canonical(extra.name);
    for (const candidate of candidates.get(key) || []) {
      const input = candidate.get();
      if (await verify(input, extra, profile.blockSize)) {
        entries.set(extra.sha256, input);
        break;
      }
    }
  }
  return { id: profile.id, entries };
}

function objectReader(base) {
  const root = new URL(String(base).replace(/\/?$/, '/'), location.href);
  if (root.origin !== location.origin ||
      !['localhost', '127.0.0.1', '[::1]'].includes(root.hostname)) {
    throw new Error('Direct object access is restricted to local development.');
  }
  return (file, offset, length) => {
    const end = offset + length - 1;
    const xhr = new XMLHttpRequest();
    const url = new URL(file.object, root);
    xhr.open('GET', url.href, false);
    xhr.responseType = 'arraybuffer';
    xhr.setRequestHeader('Range', 'bytes=' + offset + '-' + end);
    xhr.send();
    const full = xhr.status === 200 && offset === 0 && length === file.size;
    const exact = xhr.status === 206 && xhr.getResponseHeader('Content-Range') ===
      'bytes ' + offset + '-' + end + '/' + file.size;
    if ((!full && !exact) || xhr.response?.byteLength !== length || xhr.responseURL !== url.href) {
      throw new Error('Invalid local media range for ' + file.path + ' (HTTP ' + xhr.status + ')');
    }
    return new Uint8Array(xhr.response);
  };
}

async function saveStore(key) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('learning-land-v1', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const saves = new Map();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('files');
      const req = tx.objectStore('files').openCursor(IDBKeyRange.bound([key, ''], [key, '\uffff']));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          saves.set(cursor.key[1], cursor.value);
          cursor.continue();
        }
      };
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  } catch (error) {
    db.close();
    throw error;
  }
  let pending = 0, failure = null, finish = null;
  function onPersist(path, data) {
    // Begin every transaction immediately, even while the worker is in a
    // synchronous Wasm game loop. Writes on this store are ordered by IndexedDB.
    const tx = db.transaction('files', 'readwrite');
    const store = tx.objectStore('files');
    if (data === null) store.delete([key, path]);
    else store.put(data, [key, path]);
    pending++;
    tx.oncomplete = tx.onabort = () => {
      failure ||= tx.error;
      if (--pending === 0) finish?.();
    };
    tx.commit?.();
  }
  return { saves, onPersist, async close() {
    db.close();
    if (pending) await new Promise(resolve => { finish = resolve; });
    if (failure) throw failure;
  } };
}

export async function prepareBrowserRelease(profile, options = {}) {
  checkProfile(profile);
  const { guest = false, media, objectBase } = options;
  let range;
  if (media) {
    if (media.id !== profile.id || !(media.entries instanceof Map) ||
        profile.files.some(f => media.entries.get(f.sha256)?.size !== f.size)) {
      throw new Error('Selected media does not match this edition.');
    }
    const reader = new FileReaderSync();
    range = (file, offset, length) => readMediaSync(reader, media.entries.get(file.sha256), offset, length);
  } else if (objectBase) {
    range = objectReader(objectBase);
  } else throw new Error('Select original media for this edition.');
  const store = guest ? null : await saveStore(profile.saveKey);
  return vfs => {
    const mounted = mountRelease(vfs, profile, range, {
      ...options, saves: store?.saves, onPersist: store?.onPersist,
    });
    let closed;
    return { ...mounted, close() {
      if (!closed) {
        mounted.close();
        closed = store ? store.close() : Promise.resolve();
      }
      return closed;
    } };
  };
}

export async function mountBrowserRelease(vfs, profile, options) {
  return (await prepareBrowserRelease(profile, options))(vfs);
}
