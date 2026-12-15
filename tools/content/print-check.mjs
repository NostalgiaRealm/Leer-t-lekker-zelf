// Check read-only print paths against a staged web or desktop release.
// Usage: node tools/content/print-check.mjs work/release/1.1.0/runtime
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {packedDrive} from '../packs/node-reader.mjs';
import {Vfs} from '../../source/host/vfs.js';
import {mountPrintFiles} from '../../source/content/print-files.js';

const dir = process.argv[2];
if (!dir) throw Error('Expected the staged runtime directory');
const aliases = new Map([
  [355, ['B43_Printout.mpf', 'B43_Printout.bmp']],
  [499, ['T17_print.mpf', 'T17_numbers.bmp']],
  [501, ['T19_printing.mpf', 'T19_train.bmp', 'B19_printout.mpf',
         'B19_animals.bmp', 'S19_printing.mpf', 'S19_recipe.bmp']],
  [525, ['B43_Printout.mpf', 'B43_Printout.bmp']],
]);
const extra = new Map([
  [262, [['T02_printing.mpf', ['T02_recipe1', 'T02_recipe2', 'T02_recipe3']],
         ['M02_printing.mpf', ['M02_Certificate', 'Name']]]],
  [263, [['S03_printing.mpf', ['S03_certificate']]]],
]);
const total = { releases: 0, layouts: 0, bitmaps: 0, shortened: 0, absolute: 0, generated: 0 };
function read(vfs, st) {
  assert(st?.readOnly);
  const bytes = Buffer.alloc(st.size);
  const first = Math.min(7, bytes.length);
  vfs.read(st, 0, first, bytes);
  vfs.read(st, first, st.size - first, bytes, first);
  return bytes;
}
for (let id = 0; id < 541; id++) {
  const vfs = new Vfs();
  const drive = packedDrive(vfs, dir, id);
  try {
    assert.equal(drive.stats().requests, 0, 'Print aliases must leave startup I/O unchanged');
    const original = new Map(drive.profile.files.map(f => [f.path.toUpperCase(), f.sha256]));
    for (const [path, hash] of original) {
      if (!/^D:\\(?:IMAGES\\)?[^\\]+\.(?:BMP|MPF)$/.test(path)) continue;
      const st = vfs.stat(path);
      const bytes = read(vfs, st);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
      if (path.endsWith('.BMP')) {
        const name = path.split('\\').at(-1);
        assert.equal(vfs.stat('D:\\' + name).reader, vfs.stat('D:\\IMAGES\\' + name).reader);
        total.bitmaps++;
      } else {
        total.layouts++;
        for (const [, absolute] of bytes.toString('latin1').matchAll(/^IMAGEFILE=(C:\\[^\r\n]+\.bmp)\r?$/gmi)) {
          // A superseded S57 template refers to the previous issue's B52 image.
          // Its two active successors have separate, complete paths.
          const original = vfs.stat('D:\\' + absolute.split('\\').at(-1));
          if (!original) {
            assert.equal(path, 'D:\\S57_PRINTOUT.MPF');
            assert(!vfs.stat(absolute));
            continue;
          }
          const target = vfs.stat(absolute);
          assert(target && target.readOnly && target.reader === original.reader, 'Absolute bitmap alias in release ' + id);
          assert.equal(vfs.create(absolute), false);
          assert.equal(vfs.remove(absolute), false);
          total.absolute++;
        }
        for (const [, folder] of bytes.toString('latin1').matchAll(/^IMAGEFILELOCATION=(C:\\[^\r\n]+)\r?$/gmi)) {
          const base = id === 493 || id === 324 ? 'B11_Peacock.bmp' : '';
          assert(base && vfs.stat(folder + '\\' + base)?.reader === vfs.stat('D:\\' + base)?.reader);
        }
      }
    }
    for (const name of aliases.get(id) || []) {
      const path = 'D:\\' + name;
      const short = path.toUpperCase().replace('_', '').replace(/^(.{11})[^.]+/, '$1');
      assert(!original.has(path.toUpperCase()));
      assert(original.has(short));
      const target = vfs.stat(path);
      assert(target?.readOnly && target.reader === vfs.stat(short)?.reader, name);
      total.shortened++;
    }
    for (const [name, fields] of extra.get(id) || []) {
      const path = 'D:\\' + name;
      assert(!original.has(path.toUpperCase()));
      const text = read(vfs, vfs.stat(path)).toString('ascii');
      assert(text.startsWith('[RSTYLES]\r\n'));
      assert(text.includes('ORIENTATION=1\r\n'));
      for (const field of fields) assert(text.includes('\r\nNAME=' + field + '\r\n'));
      assert.equal(vfs.remove(path), false);
      total.generated++;
    }
    total.releases++;
  } finally { drive.close(); }
}
assert.equal(total.shortened, 12);
assert.equal(total.generated, 3);
assert.equal(total.absolute, 111);

// Absolute paths are confined to old bitmap references in the virtual drive.
const vfs = new Vfs();
const image = { read() {} };
vfs.mount('D:\\demo.bmp', 4, image);
const protectedPaths = ['C:\\WINDOWS\\SYSTEM\\demo.bmp', 'C:\\abc\\..\\demo.bmp',
                        'C:\\USERS\\child\\demo.bmp', 'C:\\TMP\\sub\\other.bmp'];
const fake = Buffer.from(protectedPaths.map(p => 'IMAGEFILE=' + p + '\r\n').join(''));
vfs.mount('D:\\test.mpf', fake.length, { read(pos, len, dst, off = 0) {
  dst.set(fake.subarray(pos, pos + len), off);
} });
mountPrintFiles(vfs, {id: 42, files: [{path: 'D:\\demo.bmp'}, {path: 'D:\\test.mpf'}]});
read(vfs, vfs.stat('D:\\test.mpf'));
for (const path of protectedPaths) assert.equal(vfs.stat(path), null);
console.log(JSON.stringify(total));
