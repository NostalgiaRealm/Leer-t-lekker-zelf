// Verify every referenced object using the exact decoder and packed reader
// inside the candidate, independently of any research checkout or CD.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,statSync,openSync,readSync,closeSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const dir=resolve(process.argv[2]), root=join(dir,'runtime');
const json=f=>JSON.parse(readFileSync(f));
const manifest=json(join(dir,'runtime.json'));
const {addresses,decoder,unpackRanges,BLOCK}=await import(pathToFileURL(join(root,'content/blocks.js')));
const {checkProfile}=await import(pathToFileURL(join(root,'content/mount.js')));
const decode=decoder(new WebAssembly.Module(readFileSync(join(root,'web/codecs/blocks.wasm'))));
const catalog=json(join(root,'content/catalog.json'));
const all=new Map(), locations=new Map(), packs=new Map();
const ids=new Map();
function extent(hash,bytes,at,n,raw) {
  if(!packs.has(hash)) packs.set(hash,{bytes,spans:new Map()});
  const pack=packs.get(hash);
  assert.equal(bytes,pack.bytes);
  const old=pack.spans.get(at);
  if(old)assert(old.n===n && old.raw===raw);
  else pack.spans.set(at,{n,raw});
}
const profiles=[], choices=new Set(),preferred=new Set();
let count=0,logical=0;
assert.equal(catalog.releases.length,541);
assert.equal(catalog.version,manifest.version);
assert(catalog.bundled);
for (const row of catalog.releases) {
  const id=row.id;
  const p=json(join(root,'content',id+'.json'));
  const m=json(join(root,'recomp',String(id),'game.meta.json'));
  checkProfile(p);
  assert(row.launchable && p.launchable && !m.localData);
  assert.equal(p.player_sha256,row.player_sha256);
  assert.equal(m.modules[0].sha256,p.player_sha256);
  assert.equal(p.id,id);assert.equal(p.id,m.release);
  assert.equal(p.files.length,row.files);
  assert.equal(row.language,p.language);assert.equal(p.issue,row.issue);
  for(const image of m.modules) {
    for(const part of [image.wasm,image.codeMap])assert(manifest.files['recomp/'+part]);
  }
  const key=p.language+'/'+p.issue;
  choices.add(key);
  if(p.preferred) {assert(!preferred.has(key));preferred.add(key);}
  for(const [slot,val] of Object.entries(p.packs)) {
    assert.deepEqual(ids.get(slot)??val,val);
    ids.set(slot,val);
  }
  const index=addresses(p);
  for(const f of p.files) {
    const spec=index.get(f.sha256);
    if(all.has(f.sha256)) {
      const was=all.get(f.sha256);
      assert.equal(was.size,f.size);
      assert.deepEqual(was.shared??was.packed,f.shared??f.packed);
    } else {
      if(spec.a) {
        const a=spec.a;
        for(let i=0;i<a.length;i+=4)extent(...p.packs[a[i]],a[i+1],a[i+2],a[i+3]);
      } else {
        const {hash,size,offsets}=spec;
        for(let i=1;i<offsets.length;i++)
          extent(hash,size,offsets[i-1],offsets[i]-offsets[i-1],Math.min(BLOCK,f.size-(i-1)*BLOCK));
      }
      all.set(f.sha256,f); locations.set(f.sha256,spec);
    }
    count++;logical+=f.size;
  }
  profiles.push({id,language:p.language,issue:p.issue,paths:p.files.length,wasm:m.modules.length});
}
assert.deepEqual(choices,preferred);
assert.equal(choices.size,335);
assert.equal(manifest.paths,count);
assert.equal(manifest.objects,all.size);
assert.equal(manifest.packs,packs.size);
const pathDigest=createHash('sha256');
let frames=0,uniqueBytes=0,packedBytes=0,finished=0;
const fds=new Map();
const scratch=Buffer.allocUnsafe(2**21);
for(const [hash,{bytes,spans}] of packs){
  const name='content/packs/'+hash+'.llp';
  const file=join(root,name);
  assert.equal(statSync(file).size,bytes);
  assert.deepEqual(manifest.files[name],{size:bytes,sha256:hash});
  let pos=0;
  for(const at of [...spans.keys()].sort((a,b)=>a-b)){
    assert.equal(pos,at,'Gap or partial overlap in '+name);
    pos+=spans.get(at).n;
    frames++;
  }
  assert.equal(pos,bytes);
  const fd=openSync(file,'r');
  fds.set(hash,fd);
  const digest=createHash('sha256');
  for(let i=0;i<bytes;i+=scratch.length) {
    const n=Math.min(bytes-i,scratch.length);
    assert.equal(readSync(fd,scratch,0,n,i),n);
    digest.update(scratch.subarray(0,n));
  }
  assert.equal(digest.digest('hex'),hash);
  packedBytes+=bytes;
  if(++finished%10===0)console.log(finished,'packs',packedBytes,'bytes');
}
const read=unpackRanges(locations,decode,(spec,at,n)=>{
  const fd=fds.get(spec.hash);
  assert(fd!==undefined && at>=0 && at+n<=spec.size);
  const b=Buffer.allocUnsafe(n);
  assert.equal(readSync(fd,b,0,n,at),n);
  return b;
});
finished=0;
for(const f of all.values()){
  const sha=createHash('sha256');
  for(let i=0;i<f.size;i+=BLOCK*8)sha.update(read(f,i,Math.min(f.size-i,BLOCK*8)));
  assert.equal(sha.digest('hex'),f.sha256);
  pathDigest.update(f.sha256+'\n');
  uniqueBytes+=f.size;
  if(++finished%20000===0)console.log(finished,'objects',uniqueBytes,'decoded bytes');
}
for(const fd of fds.values())closeSync(fd);
const summary={version:manifest.version,tree:manifest.treeSha256,packs:packs.size,packedBytes,frames,uniqueBytes,logicalBytes:logical,objects:all.size,orderedSha256:pathDigest.digest('hex'),paths:count,issues:choices.size,entries:profiles.length};
console.log(summary);
writeFileSync(process.argv[3],JSON.stringify({...summary,profiles},null,2)+'\n');
