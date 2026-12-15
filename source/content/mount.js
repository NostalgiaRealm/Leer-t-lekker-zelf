// Runtime profiles contain only paths, object digests and interpreted metadata.
import { RangeReader, normalizePath } from '../host/vfs.js';
import { mountPrintFiles } from './print-files.js';

export function checkProfile(profile) {
  if (profile?.schema !== 1 || !Array.isArray(profile.files) ||
      !/^[a-zA-Z0-9-]+-[0-9a-f]{64}$/.test(profile.saveKey)) throw new Error('Invalid release profile');
  const seen = new Set();
  for (const file of profile.files) {
    const key = normalizePath(file.path);
    if (!/^[0-9a-f]{64}$/.test(file.sha256) ||
        file.object !== file.sha256.slice(0, 2) + '/' + file.sha256 ||
        !Number.isSafeInteger(file.size) || file.size < 0 ||
        !file.path.startsWith('D:\\') || key !== file.path.toUpperCase() ||
        seen.has(key)) throw new Error('Invalid CD file descriptor');
    seen.add(key);
  }
  if (!profile.files.some(f => f.path === profile.player && f.sha256 === profile.player_sha256)) {
    throw new Error('Player missing from CD map');
  }
}

export function mountRelease(vfs, profile, readRange, options = {}) {
  checkProfile(profile);
  const { guest = false, saves = [], onPersist = null,
          blockSize = 128 * 1024, maxBlocks = 96 } = options;
  const blocks = new Map();
  const readers = new Map();
  const savePaths = new Set();
  const started = Date.now();
  vfs.drives.D.serial = Number.parseInt(profile.player_sha256.slice(0, 8), 16);
  vfs.drives.D.label = profile.volume || '';
  for (const file of profile.files) {
    let reader = readers.get(file.sha256);
    if (!reader) {
      reader = new RangeReader(file.size, (off, len) => readRange(file, off, len),
                               blockSize, maxBlocks, blocks, file.sha256);
      readers.set(file.sha256, reader);
    }
    vfs.mount(file.path, file.size, reader);
  }
  mountPrintFiles(vfs, profile);
  for (const dir of ['C:\\WINDOWS', 'C:\\WINDOWS\\SYSTEM', 'C:\\WINDOWS\\FONTS',
                     'C:\\WINDOWS\\TEMP', 'C:\\TEMP', 'C:\\Program Files']) vfs.mkdir(dir);
  for (const path of profile.savePaths) {
    // The Polish CC: typo is original data. Only valid C: paths can persist.
    if (!/^C:\\/i.test(path)) continue;
    savePaths.add(normalizePath(path));
    vfs.mkdir(path.slice(0, path.lastIndexOf('\\')));
  }
  if (!guest) {
    for (const [path, data] of saves) {
      const key = normalizePath(path);
      if (savePaths.has(key) && data instanceof Uint8Array) {
        vfs.add(key, new Uint8Array(data), { persist: true });
      }
    }
  }
  vfs.onPersist = guest || !onPersist ? null : (path, data) => {
    if (savePaths.has(path)) onPersist(path, data);
  };
  return {
    profile,
    stats() {
      let bytesFetched = 0, requests = 0, filesRead = 0, cachedBytes = 0;
      for (const reader of readers.values()) {
        bytesFetched += reader.bytesFetched;
        requests += reader.requests;
        if (reader.requests) filesRead++;
      }
      for (const block of blocks.values()) cachedBytes += block.byteLength;
      return { bytesFetched, requests, filesRead, cachedBytes, cachedBlocks: blocks.size,
               maxBytes: blockSize * maxBlocks, elapsedMs: Date.now() - started };
    },
    close() {
      vfs.onClose?.();
      vfs.flushAll();
      vfs.onPersist = null;
      blocks.clear();
    }
  };
}
