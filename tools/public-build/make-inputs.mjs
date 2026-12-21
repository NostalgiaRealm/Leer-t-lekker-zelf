// Maintainer step: turn the two verified release stages into the public build
// inputs. Writes tools/public-build/inputs.json and the numbered parts to --out.
//   node tools/public-build/make-inputs.mjs --desktop work/release/X --web work/release/X-web \
//     --out DIR --url https://github.com/OWNER/REPO/releases/download/vX/
// Files copied unchanged from source/ are not included: the build takes them
// from the checkout. Every other runtime file is stored once, by SHA-256.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../..',import.meta.url)));
const args=process.argv.slice(2);
const option=name=>{const i=args.indexOf(name);assert(i>=0,'Missing '+name);return args[i+1];};
const load=file=>JSON.parse(readFileSync(file));
const hash=data=>createHash('sha256').update(data).digest('hex');
const version=load('package.json').version;
const partSize=Number(args.includes('--part-size')?option('--part-size'):2_000_000_000);
assert(partSize<2**31,'GitHub release assets must stay below 2 GiB');
// --manifest-only: the data files are unchanged; keep the published parts and
// refresh only the layouts (for example after a program source change).
const manifestOnly=args.includes('--manifest-only');
const out=manifestOnly?null:option('--out');
if (out) {assert(!existsSync(out),'Use a new output folder');mkdirSync(out,{recursive:true});}

const where=new Map(), sizes=new Map(), layouts={};
for (const [name,stage] of [['desktop',option('--desktop')],['web',option('--web')]]) {
  const manifest=load(join(stage,'runtime.json'));
  assert.equal(manifest.version,version);
  const {schema,version:_v,revision,treeSha256,shellSha256,preloadSha256,files,...summary}=manifest;
  const sources={}, derived={};
  for (const [path,{size,sha256}] of Object.entries(files)) {
    const src=join('source',path);
    if (path!=='content/toolbar-pages.js' && existsSync(src) && hash(readFileSync(src))===sha256) sources[path]=sha256;
    else {
      derived[path]=sha256;
      if (!where.has(sha256)) where.set(sha256,join(stage,'runtime',path));
      assert(!sizes.has(sha256) || sizes.get(sha256)===size);
      sizes.set(sha256,size);
    }
  }
  layouts[name]={treeSha256,summary,order:Object.keys(files),sources,files:derived};
  console.log(name,Object.keys(sources).length,'source files,',Object.keys(derived).length,'data files');
}
const blobs=[...where.keys()].map(sha=>[sha,sizes.get(sha)]);
let parts=[];
if (manifestOnly) {
  const old=load('tools/public-build/inputs.json');
  assert.deepEqual(blobs,old.blobs,'The data files changed: build new parts');
  parts=old.parts;
}
let fd=null, written=0, sha=null;
const name=i=>'learning-land-data-'+version+'.'+String(i).padStart(3,'0');
function open() {fd=openSync(join(out,name(parts.length+1)),'w');written=0;sha=createHash('sha256');}
function close() {closeSync(fd);parts.push({name:name(parts.length+1),size:written,sha256:sha.digest('hex')});fd=null;console.log(parts.at(-1).name,written);}
const buf=Buffer.allocUnsafe(2**22);
for (const [blob,size] of manifestOnly?[]:blobs) {
  const input=openSync(where.get(blob),'r'), check=createHash('sha256');
  for (let pos=0;pos<size;) {
    const n=readSync(input,buf,0,Math.min(buf.length,size-pos),pos);
    assert(n>0);
    check.update(buf.subarray(0,n));
    for (let off=0;off<n;) {
      if (fd===null) open();
      const take=Math.min(n-off,partSize-written);
      writeSync(fd,buf,off,take);sha.update(buf.subarray(off,off+take));
      written+=take;off+=take;
      if (written===partSize) close();
    }
    pos+=n;
  }
  closeSync(input);
  assert.equal(check.digest('hex'),blob,'Stage file changed: '+where.get(blob));
}
if (fd!==null) close();
const inputs={schema:1,version,
  note:'Game data for the public build. The numbered parts are one stream of the listed files back to back. See docs/building.md.',
  urls:manifestOnly?load('tools/public-build/inputs.json').urls:[option('--url')],
  partSize:manifestOnly?load('tools/public-build/inputs.json').partSize:partSize,parts,blobs,layouts};
writeFileSync('tools/public-build/inputs.json',JSON.stringify(inputs,null,1)+'\n');
console.log({parts:parts.length,files:blobs.length,bytes:blobs.reduce((a,[,s])=>a+s,0)});
