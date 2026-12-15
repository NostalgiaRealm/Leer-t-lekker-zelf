// Isolated sparse files, no original media or network required.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { desktopResponse } from './shell/main.mjs';

const scratch=process.env.LEARNING_LAND_DESKTOP_WORK||'work/oneclick/desktop';
mkdirSync(scratch,{recursive:true});
const temp=mkdtempSync(scratch+'/ranges-'),root=temp+'/runtime';
const size=2**32+45;
const path='content/packs/part0001.llp';
const request=(range,method='GET',file=path,authority='game')=>
  desktopResponse(root,new Request('learningland://'+authority+'/'+file,{
    method,headers:range===null?{}:{Range:range},
  }));
try {
  mkdirSync(root+'/content/packs',{recursive:true});
  writeFileSync(root+'/index.html','offline');
  writeFileSync(root+'/content/core.llp','0123456789');
  writeFileSync(temp+'/outside.json','outside');
  symlinkSync('../../outside.json',root+'/content/alias.json');
  const handle=await open(root+'/'+path,'w');
  await handle.truncate(size);
  await handle.write(Buffer.from('local'),0,5,size-5);
  await handle.write(Buffer.from('edge'),0,4,2**31-1);
  await handle.close();
  assert.equal(await (await request(null,'GET','')).text(),'offline');
  assert.equal((await request(null,'GET','content/alias.json')).status,403);
  for (const [file,host] of [['content/%2e%2e%2foutside.json'],['content\\bad.llp'],
                              ['outside.llp'],['content/.private.llp'],[path,'other']])
    assert.equal((await request(null,'GET',file,host)).status,403);
  assert.equal((await request(null,'POST')).status,403);
  const head=await request(null,'HEAD');
  assert.equal(head.status,200);
  assert.equal(head.headers.get('Content-Length'),String(size));
  assert.equal(head.body,null);
  for (const value of ['bytes=-0','bytes=-','bytes=2-1','bytes=0-4,9-20',
                       'bytes='+size+'-','items=4-','bytes=9007199254740992-']) {
    const bad=await request(value);
    assert.equal(bad.status,416);
    assert.equal(bad.headers.get('Content-Range'),'bytes */'+size);
  }
  for(const [range,start,out] of [['bytes=-5',size-5,'local'],['bytes=2147483647-2147483650',2**31-1,'edge'],
                                 ['bytes='+(size-5)+'-9999999999',size-5,'local']]) {
    const r=await request(range);
    assert.equal(r.status,206);
    assert.equal(r.headers.get('Content-Range'),'bytes '+start+'-'+(start+out.length-1)+'/'+size);
    assert.equal(await r.text(),out);
  }
  const stream=await request('bytes='+(size-2**21)+'-');
  assert.equal(stream.status,206);
  const bytes=Buffer.from(await stream.arrayBuffer());
  assert.equal(bytes.length,2**21);
  assert.equal(bytes.subarray(-5).toString(),'local');
  const all=await request(null);
  assert.equal(all.headers.get('Accept-Ranges'),'bytes');
  await all.body.cancel();
  assert.equal(await (await request('bytes=4-6','GET','content/core.llp')).text(),'456');
  console.log('Desktop range checks passed, including offsets above 4 GiB.');
} finally {rmSync(temp,{force:true,recursive:true});}
