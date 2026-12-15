// Compare the physical layouts. verify.mjs separately reconstructs each file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [desktop,web]=process.argv.slice(2);
const json=(dir,file)=>JSON.parse(readFileSync(join(dir,file)));
const a=json(desktop,'runtime.json'),b=json(web,'runtime.json');
assert.equal(a.revision,b.revision);
assert.equal(a.version,b.version);
const common=m=>Object.fromEntries(Object.entries(m.files)
  .filter(([name])=>!/^content\/(?:\d+\.json|packs\/)/.test(name)));
assert.deepEqual(common(a),common(b));
function profile(dir,i) {
  const {packs,startup,ahead,...p}=json(dir,'runtime/content/'+i+'.json');
  assert.equal(p.id,i);
  for(const f of p.files) {
    if(dir===web)assert(f.packed&&!f.shared);
    delete f.shared;delete f.packed;
  }
  return p;
}
let paths=0;
for(let i=0;i<541;i++) {
  const entry=profile(desktop,i);
  assert.deepEqual(entry,profile(web,i));
  paths+=entry.files.length;
}
assert.equal(paths,a.paths);assert.equal(paths,b.paths);
console.log(JSON.stringify({version:a.version,revision:a.revision,identicalFiles:Object.keys(common(a)).length,profiles:541,paths,
  desktop:a.treeSha256,web:b.treeSha256}));
