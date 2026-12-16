// Compare the staged player with the CD bytes, including reads spanning a
// repair boundary. Uses the shipped decoder, mount and file system. No saves.
// Run with node tools/content/check-players.mjs RUNTIME [EDITION ...]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {closeSync, fstatSync, openSync, readFileSync, readSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [root, ...selection] = process.argv.slice(2);
if (!root) throw Error('Expected the staged runtime directory');
const dir = resolve(root);
const load = name => import(pathToFileURL(join(dir, name)));
const {mountRelease} = await load('content/mount.js');
const {toolbarPages} = await load('content/toolbar-pages.js');
const {addresses, decoder, unpackRanges} = await load('content/blocks.js');
const {Vfs} = await load('host/vfs.js');
const decode = decoder(new WebAssembly.Module(readFileSync(join(dir,'web/codecs/blocks.wasm'))));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const ids = selection.length ? selection.map(Number) : Array.from({length:541}, (_, n) => n);
const seen = new Set(), rows = [];
const catalog = JSON.parse(readFileSync(join(dir,'content/catalog.json'))).releases;
for (const id of ids) {
  assert(Number.isInteger(id) && id >= 0 && id < 541);
  const p = JSON.parse(readFileSync(join(dir, 'content', id + '.json')));
  assert.equal(p.id, id);
  const cd = p.files.find(f => f.path === p.player);
  assert.equal(cd.sha256, p.player_sha256);
  const request = (spec, pos, len) => {
    const fd = openSync(join(dir,'content/packs',spec.hash+'.llp'), 'r');
    try {
      assert.equal(fstatSync(fd).size, spec.size);
      const data = Buffer.allocUnsafe(len);
      assert.equal(readSync(fd, data, 0, len, pos), len);
      return data;
    } finally { closeSync(fd); }
  };
  const read = unpackRanges(addresses(p), decode, request);
  const original = read(cd, 0, cd.size);
  assert.equal(sha(original), cd.sha256, 'Unexpected raw player in edition ' + id);
  const expected = Buffer.from(original);
  const cuts = new Set([0, 1, cd.size - 1, cd.size]);
  const entry = catalog.find(r => r.id === id);
  assert.equal(entry.playerFix, p.playerFix);
  if (p.playerFix) {
    assert.match(p.playerFix,/^[0-9a-f]{64}$/);
    const data = readFileSync(join(dir,'content/controls',p.playerFix+'.json'));
    assert.equal(sha(data), p.playerFix);
    const fix = JSON.parse(data);
    assert.equal(fix.player, cd.sha256);
    assert(fix.pages.length);
    p.playerPages = fix.pages;
  }
  const pages = [...(p.playerPages ?? toolbarPages[cd.sha256] ?? [])].sort(([a],[b]) => a-b);
  let stop = 0;
  for (const [pos, encoded] of pages) {
    const page = Buffer.from(encoded, 'base64');
    assert(Number.isSafeInteger(pos) && pos >= stop && page.length > 0);
    stop = pos + page.length;
    assert(stop <= cd.size);
    page.copy(expected, pos);
    for (const n of [pos-1, pos+1, stop-1, stop+1]) if (n>0 && n<cd.size) cuts.add(n);
  }
  const vfs = new Vfs();
  const drive = mountRelease(vfs, p, read, {guest:true});
  try {
    assert.equal(drive.stats().requests, 0);
    const st = vfs.stat(p.player);
    assert(st.readOnly);
    assert.equal(st.size, cd.size);
    const all = Buffer.alloc(cd.size + 2, 0x5a);
    const sorted = [...cuts].sort((a,b) => a-b);
    for (let k=sorted.length-1;k>0;k--) {
      const start = sorted[k-1], length = sorted[k] - start;
      vfs.read(st, start, length, all, start+1);
    }
    assert.equal(all[0], 0x5a);
    assert.equal(all.at(-1), 0x5a);
    assert(all.subarray(1,-1).equals(expected), 'Split reads failed in edition ' + id);
    vfs.read(st, 0, cd.size, all);
    assert(all.subarray(0,cd.size).equals(expected), 'Whole read failed in edition ' + id);
    assert.equal(sha(original), cd.sha256);
    seen.add(cd.sha256);
    rows.push({id, original:cd.sha256, mounted:sha(expected), repairs:pages.length, reads:sorted.length-1});
  } finally { drive.close(); }
}
if (!selection.length) {
  for (const key of Object.keys(toolbarPages)) assert(seen.has(key), 'Unused repairs for ' + key);
}
console.log(JSON.stringify({editions:rows.length, programs:seen.size,
  withRepairs:rows.filter(r=>r.repairs).length, rows}, null, 2));
