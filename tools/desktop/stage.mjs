// Runtime-only staging for web and desktop. No upload or deployment.
import assert from 'node:assert/strict';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { stripImage, stripVariant, verifyVariant, hash, imagePath } from './local-data.mjs';
import { checkProfile } from '../../source/content/mount.js';
import { requiredInput } from '../../source/content/restore.js';

const root = fileURLToPath(new URL('../..',import.meta.url));
process.chdir(root);
const load = path => JSON.parse(readFileSync(path));
const json = value => JSON.stringify(value) + '\n';
const version = load('package.json').version;
assert(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version));
const dest = 'work/release/' + version;
mkdirSync(dest,{recursive:true});
const next = mkdtempSync(dest+'/candidate-');
const files = {}, compiled='work/recomp/all/';
const summary = { images:0, variants:0, bindings:0, zeroedBytes:0, overlayBytes:0, supplements:[] };
function write(path, data) {
  assert(/^[a-zA-Z0-9_.\/-]+$/.test(path) && !path.includes('..') && !path.startsWith('/'));
  assert(!Object.hasOwn(files,path),'Two inputs for '+path);
  const target = join(next,path);
  mkdirSync(dirname(target),{recursive:true});
  writeFileSync(target,data);
  files[path] = { size:Buffer.byteLength(data), sha256:hash(data) };
}
function copy(file) {
  const name = 'source/'+file;
  assert(lstatSync(name).isFile());
  write(file,readFileSync(name));
}
function runtimeSources() {
  copy('index.html');
  for (const name of ['ansi','browser','disc','fonts','mount','restore']) copy('content/'+name+'.js');
  copy('recomp/modules.js');
  for (const dir of ['host','web','web/codecs']) {
    for (const file of readdirSync('source/'+dir).sort()) {
      if (dir==='web' && file==='codecs') continue;
      const path=dir+'/'+file;
      if (dir==='web/codecs') {
        assert(['legacy-avi.wasm','FFmpeg-license.txt','LGPL-2.1.txt','NOTICE.txt',
          'Zig-WASI-licenses.txt'].includes(file),'Review before packaging '+path);
      } else {
        assert(/^[a-zA-Z0-9-]+\.js$/.test(file) ||
          ['web/Comfortaa-Bold.otf','web/Comfortaa-OFL.txt','web/style.css',
            'web/hills.svg','web/icon.svg','web/sky.svg','web/title.svg'].includes(path),
          'Review before packaging '+path);
      }
      copy(path);
    }
  }
  assert(WebAssembly.validate(readFileSync(join(next,'web/codecs/legacy-avi.wasm'))));
}
function mapReleases() {
  const catalog=load('work/content/catalog.json');
  const plan=load(compiled+'plan.json');
  const variants = new Map(), used = new Set();
  const compiledIds = [];
  for (const row of catalog.releases) {
    const name=row.id+'/game.meta.json';
    const meta=load(compiled+name);
    const profile=load('work/content/'+row.id+'.json');
    assert.equal(meta.release,row.id);
    assert.equal(profile.id,row.id);
    checkProfile(profile);
    assert.equal(meta.modules[0].sha256,profile.player_sha256);
    const permitted = new Set(profile.files.map(f=>f.sha256));
    for (const m of meta.modules) {
      assert(permitted.has(m.sha256),'Unknown input for '+m.file);
      assert.equal(m.wasm,'images/'+m.image+'/game.wasm');
      assert.equal(m.codeMap,'images/'+m.image+'/game.codemap.bin');
      used.add(m.image);
      if (m.patches) variants.set(m.sha256,m);
      if (m.expandedSha256) {
        assert.equal(row.id,159);
        assert(files['host/xcursor.js'],'Missing Italian cursor decoder');
        assert.equal(m.sha256,'d2ec62089c28968d949b777f9d6c9ed91566bc83cc14474d3e044ef8ca34df0f');
        assert.equal(m.expandedSha256,'8312d6f36eae26e093661c22bfbb6bad43a175c50ce18f149bcceaea54c66844');
        assert.equal(lstatSync(imagePath(plan.images[m.image])).size,99840);
        profile.xcursor={packed:m.sha256,expanded:m.expandedSha256};
      }
      if (m.repair) {
        const sha256=requiredInput(m);
        const spec=plan.images[m.image];
        assert.equal(sha256,spec.sha256);
        const name=m.file;
        const extra={ name, sha256, size:lstatSync(imagePath(spec)).size };
        (profile.supplements ||= []).push(extra);
        summary.supplements.push({ id:row.id,...extra });
      }
      summary.bindings++;
    }
    meta.modules=meta.modules.map(stripVariant);
    meta.localData=1;
    const text=json(meta);
    assert(!text.includes('"patches":') && !text.includes('/home/'));
    write('recomp/'+name,text);
    write('content/'+row.id+'.json',json(profile));
    compiledIds.push(row.id);
  }
  assert.equal(compiledIds.length,catalog.releases.length);
  assert.equal(new Set(compiledIds).size,catalog.releases.length);
  write('content/catalog.json',json({...catalog,compiled:compiledIds,version}));
  for (const image of [...used].sort()) {
    const stem='images/'+image+'/game.';
    const meta=load(compiled+stem+'meta.json');
    const wasm=readFileSync(compiled+stem+'wasm');
    const {input,removed,map}=stripImage(plan.images[image],meta,wasm);
    summary.images++;
    summary.zeroedBytes+=removed;
    for (const mod of variants.values()) {
      if (mod.image!==image) continue;
      verifyVariant(mod,input,map,wasm);
      summary.overlayBytes += mod.patches.reduce((n,[,b])=>n+Buffer.from(b,'base64').length,0);
      summary.variants++;
    }
    write('recomp/'+stem+'wasm',input);
    write('recomp/'+stem+'codemap.bin',readFileSync(compiled+stem+'codemap.bin'));
  }
  assert.equal(summary.variants,variants.size);
}
try {
  runtimeSources();
  mapReleases();
  const paths = readdirSync(next,{recursive:true}).map(p=>p.replaceAll('\\','/'))
    .filter(p=>lstatSync(join(next,p)).isFile()).sort();
  assert.deepEqual(paths,Object.keys(files).sort());
  for (const file of paths) {
    assert.equal(hash(readFileSync(join(next,file))),files[file].sha256);
  }
  const treeSha256=hash(json(paths.map(p=>[p,files[p].size,files[p].sha256])));
  const git=spawnSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'});
  const revision=git.status===0 && relative(root,git.stdout.trim())==='' ?
    spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout.trim() || null : null;
  const shellSha256=hash(readFileSync('tools/desktop/shell/main.mjs'));
  const manifest={schema:1,version,revision,treeSha256,shellSha256,...summary,files};
  const old=dest+'/runtime.preceding';
  if (existsSync(old)) rmSync(old,{recursive:true});
  if (existsSync(dest+'/runtime')) renameSync(dest+'/runtime',old);
  renameSync(next,dest+'/runtime');
  writeFileSync(dest+'/runtime.json',JSON.stringify(manifest,null,2)+'\n');
  if (existsSync(old)) rmSync(old,{recursive:true});
  console.log({dest,revision,treeSha256,files:paths.length,bytes:paths.reduce((a,p)=>a+files[p].size,0),
               ...summary,supplements:summary.supplements.map(x=>x.id)});
} finally {
  rmSync(next,{recursive:true,force:true});
}
