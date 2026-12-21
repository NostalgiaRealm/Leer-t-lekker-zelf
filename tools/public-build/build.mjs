// Build the released browser game and desktop packages from a public checkout.
//   node tools/public-build/build.mjs restore [--parts DIR] [--keep-parts]
//   node tools/public-build/build.mjs stage [--web] [--out DIR]
//   node tools/public-build/build.mjs desktop [win-x64 linux-x64 mac-x64 mac-arm64]
// See docs/building.md. The game data comes from the versioned, hash-checked
// parts listed in tools/public-build/inputs.json. No CD, private files or
// credentials are needed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  closeSync, copyFileSync, createReadStream, existsSync, linkSync, mkdirSync, openSync,
  readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeSync, writeFileSync, lstatSync
} from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../..',import.meta.url));
process.chdir(root);
const args=process.argv.slice(2);
const command=args[0];
const option=name=>{const i=args.indexOf(name);return i<0?null:args[i+1];};
const flag=name=>args.includes(name);
const load=file=>JSON.parse(readFileSync(file));
const hash=data=>createHash('sha256').update(data).digest('hex');
const inputs=load('tools/public-build/inputs.json');
const version=load('package.json').version;
const work=resolve(process.env.LEARNING_LAND_INPUTS||'work/public-build');
const blobs=join(work,'blobs');
assert.equal(inputs.schema,1,'Unknown inputs.json schema');

async function hashFile(file) {
  const sha=createHash('sha256');
  for await (const chunk of createReadStream(file,{highWaterMark:2**22})) sha.update(chunk);
  return sha.digest('hex');
}
const done=sha=>existsSync(join(blobs,sha));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// One request at a time. 429/503 wait for Retry-After (or 1-30 s), other
// failures stop with a message. Partial downloads resume with Range.
async function download(part,target) {
  const urls=[...(process.env.LEARNING_LAND_DATA_URL?[process.env.LEARNING_LAND_DATA_URL]:[]),...inputs.urls];
  const waits=[1,2,4,8,16,30];
  let lastError;
  for (const base of urls) {
    const url=base.replace(/\/?$/,'/')+part.name;
    for (let attempt=0;attempt<12;attempt++) {
      const have=existsSync(target)?statSync(target).size:0;
      if (have===part.size) return;
      if (have>part.size) rmSync(target);
      let res;
      try {
        res=await fetch(url,{headers:have?{Range:'bytes='+have+'-'}:{},redirect:'follow'});
      } catch (err) {
        lastError=err;await sleep(waits[Math.min(attempt,5)]*1000);continue;
      }
      if (res.status===429||res.status===503) {
        const after=res.headers.get('Retry-After');
        const seconds=/^\d+$/.test(after||'')?Number(after):
          (after&&!Number.isNaN(Date.parse(after))?Math.max(0,(Date.parse(after)-Date.now())/1000):waits[Math.min(attempt,5)]);
        await res.body?.cancel();
        console.log(`  server busy (HTTP ${res.status}), waiting ${Math.ceil(seconds)} s`);
        await sleep(Math.min(seconds,600)*1000);continue;
      }
      const resumed=res.status===206 && res.headers.get('Content-Range')?.startsWith('bytes '+have+'-');
      if (!(res.ok && (res.status===200 || resumed))) {
        await res.body?.cancel();
        lastError=Error(url+' HTTP '+res.status);
        break;
      }
      const fd=openSync(target,resumed?'a':'w');
      let got=resumed?have:0, shown=0;
      try {
        for await (const chunk of res.body) {
          writeSync(fd,chunk);got+=chunk.length;
          if (got-shown>=256*2**20) {shown=got;process.stdout.write(`\r  ${part.name} ${(got/2**30).toFixed(2)} / ${(part.size/2**30).toFixed(2)} GiB`);}
        }
      } catch (err) {lastError=err;}
      finally {closeSync(fd);process.stdout.write('\n');}
      if (got===part.size) return;
    }
  }
  throw Error('Could not download '+part.name+': '+(lastError?.message||'unknown error')+
    '\nDownload it manually from '+inputs.urls[0]+' into a folder and pass --parts FOLDER.');
}

async function restore() {
  const local=option('--parts');
  const keep=flag('--keep-parts')||!!local;
  const store=local?resolve(local):join(work,'parts');
  mkdirSync(blobs,{recursive:true});mkdirSync(store,{recursive:true});
  // Stream layout: blobs back to back, cut into fixed-size parts.
  let at=0;
  const spans=inputs.blobs.map(([sha,size])=>{const s={sha,size,start:at};at+=size;return s;});
  assert.equal(at,inputs.parts.reduce((a,p)=>a+p.size,0),'inputs.json parts and blobs disagree');
  let partStart=0, pending=spans.filter(s=>!done(s.sha)).length;
  console.log(`${inputs.blobs.length} files in ${inputs.parts.length} parts; ${pending} still to restore into ${relative(root,blobs)||blobs}`);
  for (const part of inputs.parts) {
    const begin=partStart, end=partStart+part.size;
    partStart=end;
    const touched=spans.filter(s=>s.start<end && s.start+s.size>begin && !done(s.sha));
    if (!touched.length) continue;
    const file=join(store,part.name);
    if (!local) await download(part,file);
    assert(existsSync(file),'Missing '+file);
    assert.equal(statSync(file).size,part.size,'Wrong size: '+file);
    console.log('Checking '+part.name);
    assert.equal(await hashFile(file),part.sha256,'Damaged download: '+part.name+'. Delete it and run restore again.');
    const fd=openSync(file,'r');
    try {
      for (const s of touched) {
        const from=Math.max(begin,s.start), to=Math.min(end,s.start+s.size);
        const partial=join(blobs,s.sha+'.partial');
        const out=openSync(partial,existsSync(partial)?'r+':'w');
        try {
          const buf=Buffer.allocUnsafe(2**22);
          for (let pos=from;pos<to;) {
            const n=Math.min(buf.length,to-pos);
            const read=readSyncAt(fd,buf,n,pos-begin);
            writeSync(out,buf,0,read,pos-s.start);
            pos+=read;
          }
        } finally {closeSync(out);}
        if (s.start+s.size<=end) {
          assert.equal(statSync(partial).size,s.size,'Incomplete '+s.sha);
          assert.equal(await hashFile(partial),s.sha,'Damaged file '+s.sha);
          renameSync(partial,join(blobs,s.sha));
          pending--;
        }
      }
    } finally {closeSync(fd);}
    if (!keep) rmSync(file);
  }
  assert.equal(inputs.blobs.filter(([sha])=>!done(sha)).length,0,'Some files are still missing');
  console.log('All game data restored and verified.');
}
function readSyncAt(fd,buf,n,position) {
  let total=0;
  while (total<n) {
    const r=readSync(fd,buf,total,n-total,position+total);
    if (!r) throw Error('Unexpected end of part');
    total+=r;
  }
  return total;
}

const json=value=>JSON.stringify(value)+'\n';
async function stage() {
  const web=flag('--web');
  const layout=inputs.layouts[web?'web':'desktop'];
  const dest=resolve(option('--out')||join('dist',web?'web':'desktop'));
  const runtime=join(dest,'runtime');
  if (existsSync(runtime)) rmSync(runtime,{recursive:true});
  mkdirSync(runtime,{recursive:true});
  const files={};
  for (const path of layout.order) {
    const target=join(runtime,path);
    mkdirSync(dirname(target),{recursive:true});
    if (Object.hasOwn(layout.sources,path)) {
      const data=readFileSync(join('source',path));
      writeFileSync(target,data);
      files[path]={size:data.length,sha256:hash(data)};
      continue;
    }
    const sha=layout.files[path];
    assert(sha,'No input for '+path);
    const blob=join(blobs,sha);
    assert(done(sha),'Missing game data. Run: node tools/public-build/build.mjs restore');
    if (path==='content/catalog.json' && version!==inputs.version) {
      // The catalogue records the release version; a local version bump changes only that field.
      const data=Buffer.from(json({...load(blob),version}));
      writeFileSync(target,data);
      files[path]={size:data.length,sha256:hash(data)};
      continue;
    }
    try {linkSync(blob,target);} catch (err) {
      if (!['EXDEV','EPERM','ENOTSUP'].includes(err.code)) throw err;
      copyFileSync(blob,target);
    }
    files[path]={size:statSync(blob).size,sha256:sha};
  }
  const paths=readdirSync(runtime,{recursive:true}).map(p=>p.replaceAll('\\','/'))
    .filter(p=>lstatSync(join(runtime,p)).isFile()).sort();
  assert.deepEqual(paths,Object.keys(files).sort());
  const treeSha256=hash(json(paths.map(p=>[p,files[p].size,files[p].sha256])));
  const git=spawnSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'});
  const revision=git.status===0 && relative(root,git.stdout.trim())==='' ?
    spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout.trim() || null : null;
  const shellSha256=hash(readFileSync('tools/desktop/shell/main.mjs'));
  const preloadSha256=hash(readFileSync('tools/desktop/shell/preload.cjs'));
  const manifest={schema:1,version,revision,treeSha256,shellSha256,preloadSha256,...layout.summary,files};
  writeFileSync(join(dest,'runtime.json'),JSON.stringify(manifest,null,2)+'\n');
  const same=treeSha256===layout.treeSha256;
  const changed=Object.keys(layout.sources).filter(p=>files[p].sha256!==layout.sources[p]);
  console.log(JSON.stringify({dest:relative(root,dest),files:paths.length,
    bytes:paths.reduce((a,p)=>a+files[p].size,0),treeSha256,
    release:same?'identical to the published '+inputs.version+' tree':'differs from the published '+inputs.version+' tree',
    changedSources:changed},null,2));
}

function desktop() {
  const dest=resolve(option('--out')||'dist/desktop');
  assert(existsSync(join(dest,'runtime.json')),'Run: node tools/public-build/build.mjs stage');
  const targets=args.slice(1).filter(a=>!a.startsWith('--') && a!==option('--out'));
  const run=spawnSync(process.execPath,['tools/desktop/build.mjs',...targets],
    {stdio:'inherit',env:{...process.env,LEARNING_LAND_STAGE:dest}});
  process.exit(run.status??1);
}

const commands={restore,stage,desktop};
if (!commands[command]) {
  console.error('Usage: node tools/public-build/build.mjs restore|stage|desktop  (see docs/building.md)');
  process.exit(2);
}
await commands[command]();
