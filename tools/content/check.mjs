// Static profile checks and read-only media probes. No original player is executed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { RangeReader, Vfs, normalizePath } from '../../source/host/vfs.js';
import { createAnsi } from '../../source/content/ansi.js';
import { openDisc, readProfile, mountNodeRelease } from '../../source/content/node.js';
import { prepareMedia } from '../../source/content/import-check.js';
import { readMedia, readMediaSync } from '../../source/content/disc.js';

const content = 'work/content';
const catalog = JSON.parse(readFileSync(join(content, 'catalog.json'))).releases;

function unit() {
  const block = Uint8Array.from({ length: 111 }, (_, i) => i);
  for (const limit of [1, 2, 4, 9]) {
    const reader = new RangeReader(block.length, (off, len) => block.subarray(off, off + len), 8, limit);
    for (const [pos, n] of [[0, 111], [2, 10], [64, 47], [110, 1], [111, 0]]) {
      const dst = new Uint8Array(n + 7);
      reader.read(pos, n, dst, 7);
      assert.deepEqual(dst.subarray(7), block.subarray(pos, pos + n));
      assert.ok(reader.blocks.size <= limit);
    }
    assert.throws(() => reader.read(110, 2, new Uint8Array(2)));
    assert.throws(() => reader.read(-1, 1, new Uint8Array(1)));
  }
  assert.throws(() => new RangeReader(2, () => new Uint8Array(1)).block(0));
  const vfs = new Vfs();
  vfs.add('C:\\Mixed.case', Uint8Array.of(1, 2, 3));
  vfs.add('D:\\Mixed.case', Uint8Array.of(4, 5, 6), { readOnly: true });
  assert.equal(vfs.find('C:\\*.*').length, 1);
  assert.equal(vfs.find('d:\\*.cas?')[0].name, 'Mixed.case');
  assert.equal(vfs.find('d:\\*Xcase').length, 0);
  assert.equal(vfs.remove('d:\\mixed.case'), false);
  assert.equal(vfs.create('d:\\mixed.case'), false);
  assert.equal(vfs.create('d:\\missing'), false);
  const st = vfs.stat('c:\\MIXED.case');
  vfs.truncate(st, 1);
  vfs.write(st, 3, Uint8Array.of(8));
  assert.deepEqual([...st.data.subarray(0, 4)], [1, 0, 0, 8]);
  assert.equal(normalizePath('..\\..\\a', 'd:\\folder'), 'D:\\A');
  assert.equal(normalizePath('\\src/./x', 'D:\\folder'), 'D:\\SRC\\X');
  for (const page of [1250, 1251, 1252, 1253]) {
    const ansi = createAnsi(page);
    const bytes = Uint8Array.from({length: 256}, (_, i) => i);
    assert.deepEqual(ansi.encode(ansi.decode(bytes)), bytes);
  }
  assert.equal(createAnsi(1253).lower(0xd3), 0xf3);
}

function saves() {
  const scratch = mkdtempSync(join(content, 'test-save-'));
  const player = readProfile(483).savePaths[0];
  const sample = Uint8Array.of(97, 13, 98, 13, 99);
  const run = (id, guest, present, change) => {
    const vfs = new Vfs();
    const m = mountNodeRelease(vfs, id, { guest, saveDir: scratch });
    try {
      assert.equal(!!vfs.stat(player), present);
      assert.equal(vfs.stat('C:\\TEMP\\scratch.tmp'), null);
      if (present) assert.deepEqual(vfs.stat(player).data, sample);
      if (change) {
        vfs.create(player);
        vfs.write(vfs.stat(player), 0, guest ? Uint8Array.of(10) : sample);
        vfs.create('C:\\TEMP\\scratch.tmp');
      }
    } finally { m.close(); }
  };
  try {
    run(483, false, false, true);
    run(483, false, true, false);
    run(484, false, false, false);
    run(483, true, false, true);
    run(483, true, false, false);
    run(483, false, true, false);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

function profiles() {
  assert.equal(catalog.length, 541);
  const preferred = new Set(), groups = new Set(), dutch = new Set(), languages = new Set();
  const allowed = new Set(readFileSync(join(content, 'objects.txt'), 'utf8').trim().split('\n'));
  const referenced = new Set();
  const counts = { releases: 0, paths: 0, bytes: 0, activityBranches: 0, probeBytes: 0 };
  for (const r of catalog) {
    const group = r.language + '/' + r.issue;
    languages.add(r.language);
    groups.add(group);
    if (r.preferred) {
      assert.ok(!preferred.has(group));
      preferred.add(group);
      if (r.language === 'nl') {
        assert.equal(r.id, r.issue === 39 ? 351 : 482 + r.issue);
        assert.equal(r.status, 'indexed');
        dutch.add(r.issue);
      }
    }
    const vfs = new Vfs();
    const m = mountNodeRelease(vfs, r.id, { guest: true });
    const p = m.profile;
    try {
      assert.equal(r.files, vfs.files.size);
      assert.equal(r.bytes, p.files.reduce((sum, f) => sum + f.size, 0));
      for (const f of p.files) {
        assert.ok(allowed.has(f.sha256));
        referenced.add(f.sha256);
        assert.equal(vfs.stat(f.path).size, f.size);
        assert.doesNotMatch(f.path, /\\(?:mycode\.txt|[^\\]*\.lld|player\d\.ini|IssueLog\.ini|LL7 ORIGINAL\.DAT)$/i);
      }
      assert.equal(m.stats().requests, 0);
      const exe = vfs.stat(p.player);
      const head = new Uint8Array(2);
      vfs.read(exe, 0, 2, head);
      assert.deepEqual(head, Uint8Array.of(0x4d, 0x5a));
      assert.equal(m.stats().filesRead, 1);
      counts.releases++;
      counts.paths += r.files;
      counts.bytes += r.bytes;
      counts.activityBranches += p.activities.length;
      counts.probeBytes += m.stats().bytesFetched;
      assert.equal(p.codepage, ({ el:1253, ru:1251, pl:1250 })[r.language] || 1252);
    } finally { m.close(); }
  }
  assert.deepEqual(preferred, groups);
  assert.equal(dutch.size, 58);
  assert.deepEqual(allowed, referenced);
  assert.deepEqual(catalog.filter(r=>!r.launchable).map(r=>r.id),
    [76,92,96,104,315,...Array.from({length:11},(_,i)=>472+i)]);
  assert.equal(catalog[521].alternate,351);
  assert.ok(catalog[521].launchWarning);
  for (const r of catalog.filter(r=>!r.launchable)) {
    assert.ok(r.inventoryReason);
    if (r.id!==475) {
      const alt=catalog[r.alternate];
      assert.ok(alt.launchable && alt.language===r.language && alt.issue===r.issue);
    }
  }
  return { ...counts, preferred: preferred.size, languages: [...languages].sort(), dutch: dutch.size,
           uniqueObjects: allowed.size };
}

async function discs() {
  const result = [];
  for (let issue = 1; issue <= 58; issue++) {
    const disc = 1 + [15, 27, 38, 48].filter(end => issue > end).length;
    const profile = readProfile(482 + issue);
    const [image] = globSync('work/nl/iso/' + disc + '/**/*.iso');
    result.push(await checkDisc(profile, image));
  }
  result.push(await checkDisc(readProfile(351), 'Original/language-editions/archive.org/llz-39jc/LLZ39.bin'));
  return result;
}

async function regions() {
  const inventory=JSON.parse(readFileSync('docs/edition-inventory.json')).issues;
  const report=[];
  for (const language of [...new Set(catalog.map(r=>r.language))].sort()) {
    const issues=catalog.filter(r=>r.language===language && r.preferred && r.launchable &&
      Number.isInteger(r.issue)).sort((a,b)=>a.issue-b.issue);
    for (const row of new Set([issues[0],issues.at(-1)])) {
      const {id,issue}=row;
      const p=readProfile(id), entry=inventory[id];
      const folder=p.files.map(f=>{
        const path=join(entry.root,f.path.slice(3).replaceAll('\\','/'));
        const size=statSync(path).size;
        return {name:path.split('/').at(-1),webkitRelativePath:path,size,
          slice(a,b) { return {async arrayBuffer() {
            const read=openDisc(path);
            try {return await read.slice(a,b).arrayBuffer();}
            finally {read.close();}
          }}; },
        };
      });
      const checked=await prepareMedia(p,folder);
      const image=[join('Original/language-editions',entry.release),entry.root.replace(/\.files$/,'')]
        .find(path=>/\.(iso|bin)$/i.test(path) && existsSync(path));
      const result={id,language,issue,paths:p.files.length,objects:checked.entries.size,
                    folder:true,image:false};
      if (image) {
        const details=await checkDisc(p,image);
        assert.equal(details.objects,result.objects);
        result.image=true;
      }
      report.push(result);
      console.log(id,language,issue,'folder',result.image?'and image':'');
    }
  }
  return report;
}

async function english55() {
  const profile=readProfile(404), donor=readProfile(405);
  assert.equal(profile.requiresIssue,56);
  const helpers=profile.files.filter(f=>f.donor);
  assert.equal(helpers.length,4);
  for (const f of helpers) {
    assert.equal(f.donor,405);
    assert.ok(donor.files.some(file=>f.sha256===file.sha256 && f.path===file.path));
  }
  const discs=[55,56].map(i=>openDisc(globSync('work/editions/myabandonware/'+i+'/**/*.iso')[0]));
  try {
    await assert.rejects(prepareMedia(profile,[discs[0]]),error=>{
      assert.deepEqual(error.missing.sort(),helpers.map(f=>f.path).sort());
      return true;
    });
    const projection=await prepareMedia(profile,discs);
    const isolated=await prepareMedia(profile,[...discs].reverse());
    assert.equal(projection.entries.size,isolated.entries.size);
    for (const helper of helpers) {
      assert.equal(projection.entries.get(helper.sha256).size,helper.size);
      assert.equal(isolated.entries.get(helper.sha256).size,helper.size);
    }
    return {id:404, donor:405, missingOnOriginal:helpers.map(f=>f.path),
            paths:profile.files.length, objects:projection.entries.size, reverseOrder:true};
  } finally {for(const d of discs)d.close();}
}

async function checkDisc(profile, path) {
  const input = openDisc(path);
  try { return await inspectDisc(profile,input); }
  finally { input.close(); }
}

async function inspectDisc(profile, input) {
  const result = await prepareMedia(profile, [input]);
  const player = result.entries.get(profile.player_sha256);
  const chunk = await readMedia(player, 2007, 8194);
  const f = profile.files.find(file => file.path === profile.player);
  const bytes = readFileSync(join('original-game-decompiled/inputs/objects', f.object));
  assert.deepEqual(chunk, new Uint8Array(bytes.subarray(2007, 2007 + 8194)));
  if (player.stride) {
    // The browser's FileReaderSync gets a contiguous raw slice first.
    const expected = player.bytes.slice(2007, 2007 + 8194 + 4 * (player.stride - 2048));
    const buffer = await expected.arrayBuffer();
    const sync = { readAsArrayBuffer: b => { assert.equal(b.size, buffer.byteLength); return buffer; } };
    assert.deepEqual(readMediaSync(sync, player, 2007, 8194), chunk);
  }
  console.log(profile.id, 'verified', result.entries.size, 'unique files');
  return { id: profile.id, objects: result.entries.size, paths: profile.files.length, bytes: profile.bytes };
}

async function importer() {
  const p = readProfile(483);
  const text = new File(['matching bytes'], 'Demo.bin');
  const hash = createHash('sha256').update('matching bytes').digest('hex');
  const path = 'D:\\Demo.dat';
  const descriptor = { path, size: text.size, sha256: hash, object: hash.slice(0, 2) + '/' + hash };
  const subset = { ...p, player: path, player_sha256: hash, files: [descriptor], bytes: text.size };
  const good = new File([text], 'DEMO.dat');
  const mapping = await prepareMedia(subset, [good]);
  assert.equal(mapping.entries.get(hash), good);
  await assert.rejects(prepareMedia(subset, [new File(['mismatching!!!'], 'Demo.dat')]));
  await assert.rejects(prepareMedia(subset, [new File(['matching bytes'], 'Other.dat')]));
}

unit();
saves();
await importer();
const result = profiles();
writeFileSync(join(content, 'checks.json'), JSON.stringify(result, null, 2) + '\n');
console.log(result);
if (process.argv.includes('--discs')) {
  const report = await discs();
  writeFileSync(join(content, 'disc-checks.json'), JSON.stringify(report, null, 2) + '\n');
}
if (process.argv.includes('--english55')) {
  const report=await english55();
  writeFileSync(join(content,'english55-checks.json'),JSON.stringify(report,null,2)+'\n');
  console.log(report);
}
if (process.argv.includes('--regions')) {
  const report=await regions();
  writeFileSync(join(content,'region-checks.json'),JSON.stringify(report,null,2)+'\n');
}
