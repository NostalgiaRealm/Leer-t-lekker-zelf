import { checkProfile, mountRelease } from './mount.js';
import { packedReader } from './packed.js';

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
  const {guest = false,objectBase} = options;
  const range = profile.packs ? await packedReader(profile,options.ahead) : objectReader(objectBase);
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
