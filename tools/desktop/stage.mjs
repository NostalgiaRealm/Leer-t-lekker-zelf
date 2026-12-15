// Runtime-only staging for web and desktop. No upload or deployment.
import assert from 'node:assert/strict';
import {
  linkSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {addresses, BLOCK} from '../../source/content/blocks.js';
const hash=data=>createHash('sha256').update(data).digest('hex');
async function hashFile(file){
  const sha=createHash('sha256');
  for await (const bytes of createReadStream(file,{highWaterMark:2**21})) sha.update(bytes);
  return sha.digest('hex');
}
import { checkProfile } from '../../source/content/mount.js';


const root = fileURLToPath(new URL('../..',import.meta.url));
process.chdir(root);
const load = path => JSON.parse(readFileSync(path));
const json = value => JSON.stringify(value) + '\n';
const version = load('package.json').version;
assert(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version));
const web=process.argv.includes('--web');
const dest = process.env.LEARNING_LAND_STAGE || 'work/release/' + version + (web?'-web':'');
mkdirSync(dest,{recursive:true});
const next = mkdtempSync(dest+'/candidate-');
const files = {}, compiled='work/recomp/all/';
const summary = { images:0, variants:0, bindings:0, packs:0, objects:0, profiles:0, paths:0, repaired:0, supplements:[] };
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
  for (const name of ['ansi','blocks','browser','fonts','mount','packed','print-files']) copy('content/'+name+'.js');
  copy('recomp/modules.js');
  for (const dir of ['host','web','web/codecs']) {
    for (const file of readdirSync('source/'+dir).sort()) {
      if (dir==='web' && (file==='codecs'||file==='import-worker.js')) continue;
      const path=dir+'/'+file;
      if (dir==='web/codecs') {
        assert(['blocks.wasm','Zstandard-BSD.txt','legacy-avi.wasm','FFmpeg-license.txt','LGPL-2.1.txt','NOTICE.txt',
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
  const bundle='work/oneclick/', packed=bundle+(web?'web-packs/':'packs/'), fixed=bundle+'repairs/';
  const packageIndex=load(packed+'index.json');
  const {locations,packs,shared={}}=packageIndex;
  assert.equal(packageIndex.blockSize,BLOCK);
  const repairs=load(fixed+'repairs.json');
  const plan=web?packed:bundle;
  const startup=load(plan+'startup.json');
  const ahead=load(plan+'ahead.json');
  const catalog=load('work/content/catalog.json');
  const used=new Set(),variants=new Set(),seen=new Set(),ids=[];
  const excluded=/(?:^|[\\/])(?:desktop (?:db|df)|finder\.dat|desktop\.ini|thumbs\.db|\.ds_store|file_id\.diz|mycode\.txt|ll7 original\.dat|(?:player\d+|issuelog)\.ini|[^\\/]*\.(?:gid|reg|lld|tmp|zip|rar|7z|lnk|iso|nrg|mdf))$/i;
  const extras=/^(?:[A-Z]:[\\/])?GFX[\\/]|(?:^|[\\/])[^\\/]+\.(?:zip|rar|7z|iso|nrg|mdf)\.files(?:[\\/]|$)|\.(?:a[4-7]p|ai|eps|psd|fla|sea|doc|docx|rtf|pk|sfk|scc)$/i;
  for(const row of catalog.releases) {
    const id=row.id;
    assert.equal(id,ids.length);
    const info=repairs[id];
    const meta=load((info?fixed+'recomp/':compiled)+id+'/game.meta.json');
    const profile=load((info?fixed:'work/')+'content/'+id+'.json');
    assert.equal(meta.release,id);
    assert.equal(profile.id,id);
    assert.equal(profile.language,row.language);
    assert.equal(profile.issue,row.issue);
    assert.equal(meta.modules[0].sha256,profile.player_sha256);
    assert(profile.launchable,'Unresolved issue '+id);
    profile.files=profile.files.filter(f=>!excluded.test(f.path) && !extras.test(f.path));
    profile.packs={};
    for (const f of profile.files){
      const ext=locations[f.sha256];
      assert(ext||shared[f.sha256],'Missing packed resource '+id+' '+f.path+' '+f.sha256);
      seen.add(f.sha256);
      delete f.blocks;
      if (ext) {
        f.packed=ext;
        profile.packs[ext[0]]=packs[ext[0]];
      } else {
        const a=f.shared=shared[f.sha256];
        for(let i=0;i<a.length;i+=4)profile.packs[a[i]]=packs[a[i]];
      }
    }
    const hashes=new Set(profile.files.map(f=>f.sha256));
    for (const mod of meta.modules) {
      assert(hashes.has(mod.sha256) || (mod.repair && hashes.has(mod.repair.sha256)),'Unknown input for '+id+' '+mod.file);
      assert.equal(mod.wasm,'images/'+mod.image+'/game.wasm');
      assert.equal(mod.codeMap,'images/'+mod.image+'/game.codemap.bin');
      used.add(mod.image);
      if(mod.patches) variants.add(mod.sha256);
      summary.bindings++;
    }
    profile.bytes=profile.files.reduce((sum,f)=>sum+f.size,0);
    if(info){
      profile.repaired=true;profile.repairNote=info.note;
      summary.repaired++;
    }
    if(id===404&&!info) {
      profile.repaired=true;profile.repairNote='Four startup helpers restored from English issue 56.';
      profile.status='indexed';profile.notes=[profile.repairNote];summary.repaired++;
    }
    if(profile.repaired) for (const target of [profile,row]) {
      for(const field of ['inventoryReason','alternate','launchWarning','requiresIssue'])delete target[field];
      target.launchable=true;
    }
    for (const k of ['notes','status','repairNote','repaired','player_sha256','launchable','bytes']) row[k]=profile[k];
    row.files=profile.files.length;
    summary.paths+=row.files;
    delete profile.blockSize;
    if(startup[id]) {
      const byName=new Map(Object.entries(profile.packs).map(([k,[h]])=>[h,+k]));
      for(const [field,rows] of [['startup',startup[id]],['ahead',ahead[id]||[]]]) {
        profile[field]=rows.map(([h,a,n])=>{
          assert(byName.has(h));
          const slot=byName.get(h);
          assert(a>=0 && n>0 && n<=1048576 && a+n<=profile.packs[slot][1]);
          return [slot,a,n];
        });
      }
    }
    checkProfile(profile);
    addresses(profile);
    assert(!meta.localData);
    const metadata=json(meta);
    assert(!metadata.includes('/home/'));
    write('recomp/'+id+'/game.meta.json',metadata);
    write('content/'+id+'.json',json(profile));
    ids.push(id);
  }
  assert.equal(ids.length,541);
  summary.profiles=ids.length;
  summary.objects=seen.size;
  assert.equal(seen.size,Object.keys(locations).length+Object.keys(shared).length,'Reassemble packs to drop unused media');
  write('content/catalog.json',json({...catalog,compiled:ids,version,bundled:true}));
  for(const image of [...used].sort()){
    const stem='images/'+image+'/game.';
    const wasm=readFileSync(compiled+stem+'wasm');
    assert(WebAssembly.validate(wasm));
    write('recomp/'+stem+'wasm',wasm);
    write('recomp/'+stem+'codemap.bin',readFileSync(compiled+stem+'codemap.bin'));
    summary.images++;
  }
  summary.variants=variants.size;
  mkdirSync(join(next,'content/packs'),{recursive:true});
  for(const [sha256,size] of packs){
    assert(/^[a-f0-9]{64}$/.test(sha256));
    const input=packed+sha256+'.llp';
    const name='content/packs/'+sha256+'.llp';
    const target=join(next,name);
    assert(lstatSync(input).isFile() && lstatSync(input).size===size);
    try { linkSync(input,target); }
    catch (err) { if(err.code!=='EXDEV')throw err;copyFileSync(input,target); }
    files[name]={size,sha256};
    summary.packs++;
  }
}
try {
  runtimeSources();
  mapReleases();
  const paths = readdirSync(next,{recursive:true}).map(p=>p.replaceAll('\\','/'))
    .filter(p=>lstatSync(join(next,p)).isFile()).sort();
  assert.deepEqual(paths,Object.keys(files).sort());
  for (const file of paths) {
    assert.equal(await hashFile(join(next,file)),files[file].sha256,file);
  }
  const treeSha256=hash(json(paths.map(p=>[p,files[p].size,files[p].sha256])));
  const git=spawnSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'});
  const revision=git.status===0 && relative(root,git.stdout.trim())==='' ?
    spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout.trim() || null : null;
  const shellSha256=hash(readFileSync('tools/desktop/shell/main.mjs'));
  const preloadSha256=hash(readFileSync('tools/desktop/shell/preload.cjs'));
  const manifest={schema:1,version,revision,treeSha256,shellSha256,preloadSha256,...summary,files};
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
