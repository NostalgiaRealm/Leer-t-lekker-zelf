// Read ISO9660/Joliet directories without materializing the disc. A contiguous
// extent becomes a Blob slice. A raw CD extent carries its sector layout too.
const SECTOR = 2048;

function extent(file, lba, size, layout) {
  const { stride, header } = layout;
  const start = lba * stride + header;
  const end = start + size + Math.max(0, Math.ceil(size / SECTOR) - 1) * (stride - SECTOR);
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(size) ||
      size < 0 || end > file.size) throw new Error('Disc extent is outside the image');
  const bytes = file.slice(start, end);
  return stride === SECTOR ? bytes : { bytes, stride, size };
}

function rawSlice(entry, pos, len) {
  const gap = entry.stride - SECTOR;
  const start = pos + Math.floor(pos / SECTOR) * gap;
  const end = pos + len + Math.floor((pos + len - 1) / SECTOR) * gap;
  return entry.bytes.slice(start, end);
}

function unpack(entry, pos, len, data) {
  if (!entry.stride) return data;
  const result = new Uint8Array(len);
  let src = 0, dest = 0;
  while (dest < len) {
    const n = Math.min(len - dest, SECTOR - ((pos + dest) % SECTOR));
    result.set(data.subarray(src, src + n), dest);
    src += n + entry.stride - SECTOR;
    dest += n;
  }
  return result;
}

export async function readMedia(entry, pos, len) {
  if (len === 0) return new Uint8Array(0);
  const bytes = entry.stride ? rawSlice(entry, pos, len) : entry.slice(pos, pos + len);
  return unpack(entry, pos, len, new Uint8Array(await bytes.arrayBuffer()));
}

export function readMediaSync(reader, entry, pos, len) {
  if (len === 0) return new Uint8Array(0);
  const bytes = entry.stride ? rawSlice(entry, pos, len) : entry.slice(pos, pos + len);
  return unpack(entry, pos, len, new Uint8Array(reader.readAsArrayBuffer(bytes)));
}

const signature = (a, offset, n) => String.fromCharCode(...a.subarray(offset, offset + n));

function directoryRecord(data, pos, decoder) {
  const length = data[pos];
  if (length < 34 || pos + length > data.length || 33 + data[pos + 32] > length) {
    throw new Error('Invalid ISO directory entry');
  }
  const view = new DataView(data.buffer, data.byteOffset + pos, length);
  const lba = view.getUint32(2, true) + data[pos + 1];
  const size = view.getUint32(10, true);
  const directory = !!(data[pos + 25] & 2);
  const bytes = data.subarray(pos + 33, pos + 33 + data[pos + 32]);
  const name = bytes.length === 1 && bytes[0] <= 1 ? '' :
    decoder.decode(bytes).replace(/;\d+$/, '').replace(/\.$/, '');
  return { length, lba, size, directory, name };
}

export async function discFiles(file) {
  // Published CD copies include 2048-byte ISO blocks and 2352-byte raw
  // mode 1 or 2 sectors. Require a CD001 descriptor before reading any tree.
  const layout = [{ stride: SECTOR, header: 0 }, { stride: 2352, header: 16 },
                  { stride: 2352, header: 24 }];
  const head = new Uint8Array(await file.slice(0, 64 * 2352).arrayBuffer());
  const cd = layout.find(({ stride, header }) => signature(head, 16 * stride + header + 1, 5) === 'CD001');
  if (!cd) throw new Error('No ISO9660 data track found. Select the extracted issue folder.');
  let root = null, decoder;
  for (let j = 16; j < 64; j++) {
    const start = j * cd.stride + cd.header;
    const desc = head.subarray(start, start + SECTOR);
    if (signature(desc, 1, 5) !== 'CD001' || desc[0] === 255) break;
    const joliet = desc[0] === 2 && ['%/@', '%/C', '%/E'].includes(signature(desc, 88, 3));
    if (desc[0] !== 1 && !joliet) continue;
    if (desc[128] !== 0 || desc[129] !== 8) throw new Error('Unsupported logical sector size');
    decoder = new TextDecoder(joliet ? 'utf-16be' : 'windows-1252');
    root = directoryRecord(desc, 156, decoder);
    if (joliet) break;
  }
  if (!root?.directory) throw new Error('Missing ISO9660 root');
  const todo = [{ ...root, path: '' }], seen = new Set(), files = [];
  let directoryBytes = 0;
  while (todo.length) {
    const dir = todo.pop();
    if (seen.has(dir.lba)) continue;
    seen.add(dir.lba);
    directoryBytes += dir.size;
    if (dir.size > 8 * 1024 * 1024 || directoryBytes > 64 * 1024 * 1024 ||
        seen.size > 10000 || dir.path.length > 4096) throw new Error('Disc directory exceeds limits');
    const data = await readMedia(extent(file, dir.lba, dir.size, cd), 0, dir.size);
    for (let pos = 0; pos < data.length;) {
      if (!data[pos]) {
        pos += SECTOR - pos % SECTOR;
        continue;
      }
      const node = directoryRecord(data, pos, decoder);
      pos += node.length;
      if (!node.name || /[\\/\0]/.test(node.name) || node.name === '..') continue;
      const path = dir.path + '/' + node.name;
      if (node.directory) todo.push({ ...node, path });
      else {
        if (files.length >= 100000) throw new Error('Too many files in disc image');
        files.push({ path, size: node.size, get: () => extent(file, node.lba, node.size, cd) });
      }
    }
  }
  return files;
}
