// Headless development adapter. Never resolve a Windows path on the host filesystem.
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync,
         readSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkProfile, mountRelease } from './mount.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

// Node 24 openAsBlob reports the low 32 bits of files over 4 GiB. Keep
// 53-bit positions through every slice and read only the requested span.
export function openDisc(path) {
  const fd = openSync(path, 'r');
  const size = fstatSync(fd).size;
  const part = (at, count) => ({
    size: count,
    slice(start, end = count) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) {
        throw new RangeError('Bad disc slice');
      }
      return part(at + Math.min(start, count), Math.max(0, Math.min(end, count) - start));
    },
    async arrayBuffer() {
      const data = new Uint8Array(count);
      let n = 0;
      while (n < count) {
        const got = readSync(fd, data, n, count - n, at + n);
        if (!got) throw new Error('Short disc range');
        n += got;
      }
      return data.buffer;
    }
  });
  return { ...part(0, size), name: path, close: () => closeSync(fd) };
}

export function readProfile(id, base = join(root, 'work/content')) {
  if (!Number.isSafeInteger(id) || id < 0) throw new RangeError('Invalid release id');
  const profile = JSON.parse(readFileSync(join(base, id + '.json'), 'utf8'));
  if (profile.id !== id) throw new Error('Profile number mismatch');
  // Diagnostic control for the original incomplete EN55 image. Use alongside
  // --disable COVER.U32,MFONT.U32,A4VFW32.XMO,A5VFW32.XMO in the test runner.
  if (id===404 && process.env.LEARNING_LAND_UNSUPPLEMENTED==='1') {
    for (const f of profile.files.filter(f=>f.donor)) delete profile.native[f.path.slice(3)];
    profile.files=profile.files.filter(f=>!f.donor);
    profile.bytes=profile.files.reduce((n,f)=>n+f.size,0);
  }
  checkProfile(profile);
  return profile;
}

export function mountNodeRelease(vfs, id, options = {}) {
  const profile = typeof id === 'number' ? readProfile(id, options.profileDir) : id;
  checkProfile(profile);
  const { guest = false, objectDir = join(root, 'original-game-decompiled/inputs/objects'),
          saveDir = join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'),
                         'learning-land', 'saves') } = options;
  const file = join(saveDir, profile.saveKey + '.json');
  const saves = new Map();
  if (!guest && existsSync(file)) {
    for (const [path, bytes] of JSON.parse(readFileSync(file, 'utf8'))) {
      saves.set(path, Buffer.from(bytes, 'base64'));
    }
  }
  const descriptors = new Map();
  function readRange(f, offset, length) {
    let fd = descriptors.get(f.sha256);
    if (fd === undefined) {
      fd = openSync(join(objectDir, f.object), 'r');
      if (fstatSync(fd).size !== f.size) {
        closeSync(fd);
        throw new Error('Unexpected original size for ' + f.path);
      }
    } else descriptors.delete(f.sha256);
    descriptors.set(f.sha256, fd);
    if (descriptors.size > 24) {
      const oldest = descriptors.keys().next().value;
      closeSync(descriptors.get(oldest));
      descriptors.delete(oldest);
    }
    const data = Buffer.allocUnsafe(length);
    let at = 0;
    while (at < length) {
      const n = readSync(fd, data, at, length - at, offset + at);
      if (!n) throw new Error('Unexpected EOF for ' + f.path);
      at += n;
    }
    return data;
  }
  function onPersist(path, data) {
    if (data === null) saves.delete(path);
    else saves.set(path, Buffer.from(data));
    mkdirSync(saveDir, { recursive: true, mode: 0o700 });
    const text = JSON.stringify([...saves].map(([key, value]) => [key, value.toString('base64')]));
    const tmp = file + '.' + process.pid + '.tmp';
    writeFileSync(tmp, text, { mode: 0o600 });
    renameSync(tmp, file);
  }
  const mount = mountRelease(vfs, profile, readRange, { ...options, saves, onPersist });
  return { ...mount, close() {
    try { mount.close(); }
    finally {
      for (const fd of descriptors.values()) closeSync(fd);
      descriptors.clear();
    }
  } };
}
