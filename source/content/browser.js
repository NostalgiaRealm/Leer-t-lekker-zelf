import { checkProfile, mountRelease } from './mount.js';
import { packedReader } from './packed.js';
import { saveFamily, importSaves, guestSave, persistSave, coalesceDeletes } from './saves.js';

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

async function saveStore(profile) {
  const group = saveFamily(profile);
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('learning-land-v1', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const saves = new Map();
  let key;
  try {
    await new Promise((resolve, reject) => {
      // The marker, imports and routes commit atomically. An empty shared
      // roster after a deliberate deletion must never re-import a legacy slot.
      const tx = db.transaction('files','readwrite');
      const store = tx.objectStore('files');
      const marker = [group.key,'routes'];
      const bank = index => group.key + '-' + index;
      function readBank(routes) {
        key = bank(routes[group.saveKey] ?? 0);
        const req = store.openCursor(IDBKeyRange.bound([key,''],[key,'\uffff']));
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          const path = cursor.key[1];
          saves.set(path,guestSave(group,path,cursor.value));
          cursor.continue();
        };
      }
      const init = store.get(marker);
      init.onsuccess = () => {
        if (init.result) return readBank(init.result);
        const legacy = new Map();
        const req = store.openCursor(IDBKeyRange.bound([group.prefix],[group.prefix+'\uffff']));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            const [oldKey,path] = cursor.key;
            if (group.accepts(oldKey)) {
              if (!legacy.has(oldKey)) legacy.set(oldKey,new Map());
              legacy.get(oldKey).set(path,cursor.value);
            }
            cursor.continue();
          } else {
            const {routes,banks} = importSaves(group,legacy);
            banks.forEach((files,i) => {
              for (const [path,data] of files) store.put(data,[bank(i),path]);
            });
            store.put(routes,marker);
            readBank(routes);
          }
        };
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
    const id = [key,path];
    if (data === null) store.delete(id);
    else {
      const current = store.get(id);
      current.onsuccess = () => store.put(persistSave(group,path,current.result,data),id);
    }
    pending++;
    tx.oncomplete = tx.onabort = () => {
      failure ||= tx.error;
      if (--pending === 0) finish?.();
    };
  }
  const updates = coalesceDeletes(onPersist);
  return { saves, onPersist:updates.onPersist, async close() {
    updates.close();
    db.close();
    if (pending) await new Promise(resolve => { finish = resolve; });
    if (failure) throw failure;
  } };
}

export async function prepareBrowserRelease(profile, options = {}) {
  checkProfile(profile);
  const {guest = false,objectBase} = options;
  const range = profile.packs ? await packedReader(profile,options.ahead) : objectReader(objectBase);
  const store = guest ? null : await saveStore(profile);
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
