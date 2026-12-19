// node tools/content/save-test.mjs [--node-only]
// Exercise the same synthetic six-slot rosters in Node and in a new Chrome
// worker profile. No user save directory or existing browser profile is used.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {readProfile,mountNodeRelease} from '../../source/content/node.js';
import {Vfs} from '../../source/host/vfs.js';
import * as saves from '../../source/content/saves.js';

const profiles={};
for(const id of [1,197,254,256,313,314,321,378,381,483,484,485,486,487,511,323,367,467,535,536,537,539,540]){
  const p=readProfile(id);
  p.files=p.files.filter(f=>f.path===p.player); // No optical data required.
  profiles[id]=p;
}

async function exercise({seed,verify,open},profiles) {
  let checks=0;
  const assert=(ok,what)=>{ if(!ok)throw Error(what); checks++; };
  const enc=s=>Uint8Array.from(s,c=>c.charCodeAt(0));
  const dec=b=>b&&String.fromCharCode(...b);
  const player=(name,first='',extra=[],badge='rocket')=>
    [name,badge,first,...Array(12).fill('0'),...extra,''].join('\r\n');
  const files=(id,slots,log)=>Object.entries({...slots,...(log===undefined?{}:{7:log})})
    .map(([n,s])=>[profiles[id].saveKey,profiles[id].savePaths[n-1].toUpperCase(),enc(s)]);
  // The regional 54 writer has space for only 15 rows. The last row
  // is the new progress. Older files may still use it for issues 49–52.
  for(const id of [323,367,467,536]) {
    const group=saves.saveFamily(profiles[id]);
    const stored=(r15,r16,r17)=>enc(['Ada','rocket',...Array(12).fill('0'),
      ...[r15,r16,r17].filter(s=>s!==undefined),''].join('\r\n'));
    assert(group.shared,'numbered 54 '+id);
    for(const slot of group.paths.slice(0,6)) {
      const put=(a,b)=>saves.persistSave(group,slot,a,b);
      const old=stored('051d|'),prior=stored('051d|','053b|','57c|57c|');
      const incoming=stored('054a|54c|');
      assert(dec(put(null,old))===dec(old),'54 legacy rows');
      assert(dec(put(null,incoming))===dec(stored('0','054a|54c|')),'54 first write');
      const after=put(prior,incoming);
      assert(dec(after)===dec(stored('051d|','053b|54a|54c|','57c|57c|')),'54 keeps previous tails');
      assert(dec(put(after,incoming))===dec(after),'54 repeat save');
      assert(dec(saves.guestSave(group,slot,after))===dec(stored('051d|','053b|54a|54c|')),'54 read back');
      assert(dec(put(prior,stored('0')))===dec(prior),'54 empty write keeps progress');
    }
  }
  // Real issue 14 players append the first earned piece to a literal "0".
  // Preserve the stored prefix and order, including both 58a completions.
  {
    const group=saves.saveFamily(profiles[483]), [slot,other]=group.paths;
    const merge=(a,b)=>dec(saves.persistSave(group,slot,enc(player('Ada',a)),enc(player('Ada',b))));
    for (const [a,b,result] of [
      ['014b|','014a|14b|','014b|14a|'],
      ['014a|14b|','014b|','014a|14b|'],
      ['14a|14b|','014b|14d|','14a|14b|14d|'],
      ['014b|','14b|','014b|'],
      ['0','014b|','014b|'],
      ['058a|58b|','58a|58a|','058a|58a|58b|'],
      ['58a|58a|','058a|58b|','58a|58a|58b|'],
    ]) {
      assert(merge(a,b)===player('Ada',result),'merge pieces '+a+' plus '+b);
      assert(merge(result,b)===player('Ada',result),'idempotent pieces '+result);
    }
    const original=enc(player('Ada','014b|'));
    const record=(id,data)=>[profiles[id].saveKey,[[slot,data]]];
    for (const text of ['14b','0014b|','14b||','14e|','59a|','14b|0','14b!']) {
      const bad=enc(player('Ada',text));
      for(const [a,b] of [[original,bad],[bad,original]]){
        const {banks:[bank]}=saves.importSaves(group,new Map([record(484,b),record(483,a)]));
        assert(dec(bank.get(slot))===dec(a)&&dec(bank.get(other))===dec(b),'malformed row isolated '+text);
      }
    }
    const legacy14=[record(483,original),record(484,enc(player('Ada','014a|14b|')))];
    for(const entries of [legacy14,[...legacy14].reverse()]){
      const {banks:[bank]}=saves.importSaves(group,new Map(entries));
      assert(dec(bank.get(slot))===player('Ada','014b|14a|')&&!bank.get(other),'legacy order independent');
    }
    assert(dec(original)===player('Ada','014b|'),'unchanged original bytes');
  }
  // Jiggle finds a complete character by searching for two consecutive
  // markers. Merging or reopening a split pair must retain both awards.
  for (const id of [539,540]) {
    const group=saves.saveFamily(profiles[id]), [slot]=group.paths;
    const bank=row=>enc(player('Ada','',['0',row]));
    const other=id===539?'58a|58a|':'57a|57a|';
    for (const character of 'abcd') {
      const marker=group.issue+character+'|';
      for (const prefix of ['', '0']) {
        const first=prefix+marker+other, full=prefix+marker+marker+other;
        const split=bank(first+marker);
        const expected=player('Ada','',id===539?['0',full]:[full]);
        const joined=saves.persistSave(group,slot,bank(first),bank(marker+marker));
        assert(dec(joined)===dec(bank(full)),'join earned pair '+first);
        assert(dec(saves.persistSave(group,slot,joined,split))===dec(joined),'stable pair '+first);
        assert(dec(saves.guestSave(group,slot,split))===expected,'read split pair '+first);
        assert(dec(saves.guestSave(group,slot,bank(first)))===player('Ada','',
          id===539?['0',first]:[first]),'single marker preserved '+first);
        const entries=[[profiles[539].saveKey,new Map([[slot,bank(first)]])],
          [profiles[540].saveKey,new Map([[slot,bank(marker+marker)]])]];
        const {banks:[merged]}=saves.importSaves(group,new Map(entries));
        assert(dec(merged.get(slot))===dec(bank(full)),'import pair '+first);
        assert(dec(split)===dec(bank(first+marker)),'original bytes unchanged '+first);
      }
    }
  }
  // First issue has two distinct same-name, same-badge players. The first
  // player's second issue log belongs in slot 1, never in the lookalike's slot.
  const legacy=[
    ...files(483,{1:player('Ada','1a|1b|'),2:player('Ada','1c|'),3:player('Tim'),4:''},'1|'),
    ...files(484,{1:player('Ada','1a|2b|'),2:player('Ben'),3:player('Tim','',[],'bell')},'2|'),
    ...files(485,{1:player('Chi')},'3|'),
    ...files(486,{1:player('Dan')},'4|'),
    ...files(511,{1:player('Other')},'29|'),
    ...files(535,{1:player('Ada','',['53a|'])},'53|'),
    ...files(540,{1:player('Ada','',['58a|58a|'])},'58|'),
    ...files(254,{1:player('English')},'1|'),
    ...files(256,{1:player('Christmas')}),
    ...files(381,{1:player('\xc0\xe4\xe0')},'1|'),
  ];
  await seed(legacy);
  async function visit(id,fn,guest=false) {
    const p=profiles[id], {vfs,close}=await open(p,guest);
    const path=n=>p.savePaths[n-1];
    const get=n=>dec(vfs.stat(path(n))?.data);
    const put=(n,s)=>{
      // Win32 WriteExtFile deletes the old file before CREATE_ALWAYS.
      if(vfs.stat(path(n)))assert(vfs.remove(path(n)),'pre-write delete');
      assert(vfs.create(path(n)),'create slot');
      vfs.write(vfs.stat(path(n)),0,enc(s));
    };
    try {fn(get,put,n=>vfs.remove(path(n)));} finally {await close();}
  }
  await visit(483,(get,put)=>{
    assert(!get(1)&&!get(7),'guest sees no roster');
    put(1,player('guest'));
  },true);
  await visit(484,(get,put)=>{
    assert(get(1)===player('Ada','1a|1b|2b|'),'slot 1 merged once');
    assert(get(2)===player('Ada','1c|'),'identical name in slot 2 remains distinct');
    assert(get(3)===player('Tim'),'slot 3 preserved');
    assert(get(4)===player('Ben'),'conflicting slot 2 displaced');
    assert(get(5)===player('Tim','',[],'bell'),'different badge displaced');
    assert(get(6)===player('Chi'),'sixth slot');
    assert(get(7)==='1|2|3|53|58|','issue log');
    put(1,player('Ada','1a|1b|2b|2c|'));
    put(4,player('Ben','2c|'));
    put(7,'|1|2|3|53|58||5|');
  });
  await visit(321,get=>{
    assert(get(1)===player('Ada','1a|1b|2b|2c|'),'return to issue 1');
    assert(get(4)===player('Ben','2c|'),'reopen displaced');
    assert(get(7)==='|1|2|3|53|58||5|','exact authored log');
  });
  await visit(483,get=>assert(get(2)===player('Ada','1c|'),'reopen second slot'));
  await visit(486,(get,put)=>{
    assert(get(1)===player('Dan')&&!get(2)&&get(7)==='4|','overflow bank');
    put(1,player('Dan','4a|'));
  });
  await visit(486,get=>assert(get(1)===player('Dan','4a|'),'overflow reopens'));
  await visit(535,get=>assert(get(1)===player('Ada','1a|1b|2b|2c|',['53a|']),'53-56 view'));
  await visit(537,(get,put)=>{
    assert(get(1)===player('Ada','1a|1b|2b|2c|',['53a|','58a|58a|']),'extended layout');
    put(1,player('Ada','1a|1b|2b|2c|',['53a|55b|','0']));
  });
  await visit(540,(get,put)=>{
    assert(get(1)===player('Ada','1a|1b|2b|2c|',['58a|58a|']),'58a twice on line 16');
    put(1,player('Ada','1a|1b|2b|2c|',['58a|58a|58b|']));
  });
  await visit(539,get=>assert(get(1)===player('Ada','1a|1b|2b|2c|',['53a|55b|','58a|58a|58b|']),'tails restored'));
  await visit(511,get=>assert(get(1)===player('Other'),'different C: folder isolated'));
  await visit(256,get=>assert(get(1)===player('Christmas'),'Christmas isolated'));
  await visit(314,get=>assert(get(1)===player('English'),'same regional edition'));
  await visit(313,get=>assert(get(1)===player('English'),'alternate pressing'));
  await visit(381,get=>assert(get(1)===player('\xc0\xe4\xe0'),'CP1251 byte identity'));
  await visit(1,(get,put)=>{
    assert(!get(1)&&!get(7),'Spanish fresh despite shared C: path');
    put(2,player('Dos'));
  });
  await visit(1,get=>assert(!get(1)&&get(2)===player('Dos'),'fresh second slot'));
  await visit(197,(get,put)=>put(1,player('Polish')));
  await visit(378,get=>assert(get(1)===player('Polish'),'Polish CC: typo ignored'));
  await visit(487,(get,put,remove)=>assert(remove(2),'slot deletion'));
  await visit(484,get=>assert(!get(2)&&get(1)===player('Ada','1a|1b|2b|2c|'),'no resurrection or duplicate'));
  assert(await verify(legacy),'all legacy records byte-identical');
  return {checks,legacyFiles:legacy.length};
}

async function nodeTest(dir){
  const archive=new Map();
  return exercise({
    seed(entries){
      const files=new Map();
      for(const [key,path,data] of entries){
        if(!files.has(key)) files.set(key,[]);
        files.get(key).push([path,Buffer.from(data).toString('base64')]);
      }
      for(const [key,slots] of files){
        const file=join(dir,key+'.json'),text=JSON.stringify(slots);
        archive.set(file,text);
        writeFileSync(file,text);
      }
    },
    verify(){return [...archive].every(([file,text])=>readFileSync(file,'utf8')===text);},
    open(profile,guest){
      const vfs=new Vfs();
      const mounted=mountNodeRelease(vfs,profile,{guest,saveDir:dir});
      return {vfs,close:()=>mounted.close()};
    }
  },profiles);
}

async function chrome(dir) {
  const worker=String.raw`
import {prepareBrowserRelease} from '/content/browser.js';
import {Vfs} from '/host/vfs.js';
import * as saves from '/content/saves.js';
const exercise=${exercise.toString()};
async function test(){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('learning-land-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('files');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  function access(run) {
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('files','readwrite');
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
      run(tx.objectStore('files'));
    });
  }
  try {
    return await exercise({
      seed:entries=>access(store=>{for(const [k,p,d] of entries)store.put(d,[k,p]);}),
      async verify(entries){
        let correct=true;
        await access(store=>{
          for(const [k,p,d] of entries){
            const req=store.get([k,p]);
            req.onsuccess=()=>{correct &&= req.result instanceof Uint8Array && String(req.result)===String(d);};
          }
        });
        return correct;
      },
      async open(profile,guest) {
        const vfs=new Vfs();
        const mounted=(await prepareBrowserRelease(profile,{guest,objectBase:'/unused/'}))(vfs);
        return {vfs,close:()=>mounted.close()};
      }
    },await fetch('/profiles').then(r=>r.json()));
  }finally{db.close();}
}
test().then(postMessage.bind(self),error=>postMessage({error:String(error),stack:error.stack}));
`;
  let done;
  const result=new Promise(resolve=>{done=resolve;});
  const server=createServer((req,res)=>{
    const send=(type,text)=>{res.writeHead(200,{'Content-Type':type});res.end(text);};
    if(req.headers.host!=='127.0.0.1:'+server.address().port)return res.writeHead(403).end();
    if(req.url==='/')return send('text/html',"<script>const w=new Worker('/worker.js',{type:'module'});const done=o=>fetch('/done',{method:'POST',body:JSON.stringify(o)});w.onmessage=e=>done(e.data);w.onerror=e=>done({error:e.message||'worker startup'});</script>");
    if(req.url==='/worker.js')return send('text/javascript',worker);
    if(req.url==='/profiles')return send('application/json',JSON.stringify(profiles));
    if(/^\/(?:content\/(?:browser|saves|mount|print-files|toolbar-pages|packed|blocks)|host\/vfs)\.js$/.test(req.url))
      return send('text/javascript',readFileSync('source'+req.url));
    if(req.url==='/done'&&req.method==='POST'){
      let text='';
      req.on('data',s=>{text+=s;}).on('end',()=>{res.end();done(JSON.parse(text));});
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const child=spawn(process.env.CHROME_BIN || 'google-chrome',[
    '--headless','--disable-gpu','--disable-background-networking','--disable-sync',
    '--no-first-run','--no-default-browser-check','--user-data-dir='+dir,
    'http://127.0.0.1:'+server.address().port+'/'
  ],{stdio:'ignore'});
  const exited=once(child,'exit');
  const timeout=setTimeout(()=>done({error:'Chrome save test timed out'}),30000);
  try{
    const reply=await Promise.race([result,exited.then(()=>({error:'Browser exited'}))]);
    if(reply.error)throw Error(reply.error+'\n'+reply.stack);
    return reply;
  }finally{
    clearTimeout(timeout);
    server.close();
    child.kill();
    await exited;
  }
}

mkdirSync('work/content',{recursive:true});
const temp=mkdtempSync(process.cwd()+'/work/content/save-check-');
try {
  const node=await nodeTest(temp);
  const browser=process.argv.includes('--node-only')?null:await chrome(join(temp,'chrome'));
  console.log(JSON.stringify({node,browser}));
} finally {
  rmSync(temp,{recursive:true,force:true,maxRetries:5});
}
