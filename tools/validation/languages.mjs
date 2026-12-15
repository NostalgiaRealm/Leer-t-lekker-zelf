// Drive the same local build through each language and return via the Home button.
// Observe PCM en route to Web Audio without altering its timing, source or samples.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const address=new URL(process.env.LEARNING_LAND_URL||'http://127.0.0.1:8641/');
assert(['localhost','127.0.0.1','[::1]'].includes(address.hostname));
address.search='debug=1';
const dir='work/browser/languages/';
fs.mkdirSync(dir,{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex');
const browser=await chromium.launch({executablePath:process.env.CHROME});
const args=process.argv.slice(2).map(Number);
const targets=args.length?args:[483,313,115,162,198,197,381,107,407];
try {
  const page=await browser.newPage({viewport:{width:960,height:680}});
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(()=>{
    window.chunks=[];
    window.Worker=class ObservedWorker extends Worker {
      constructor(...a) {
        super(...a);
        this.addEventListener('message',({data})=>{
          if(data.t==='audio'&&data.op==='submit')chunks.push(data.pcm.slice());
        });
      }
    };
  });
  let media=new Set();
  page.on('response',r=>{if(r.ok())media.add(r.url().split('/').pop())});
  await page.goto(address.href);
  for(const id of targets) {
    const profile=JSON.parse(fs.readFileSync('work/content/'+id+'.json'));
    const cue=profile.files.find(f=>id===107?/LO3_0020\.WAV$/i.test(f.path):/LO1[_\\]0010\.WAV$/i.test(f.path));
    assert(cue,'No cue for '+id);
    const original=fs.readFileSync(['original-game-decompiled/inputs/objects/','work/private/objects/'].map(s=>s+cue.object).find(f=>fs.existsSync(f)));
    assert.equal(sha(original),cue.sha256);
    const head=original.indexOf('data');
    assert(head>0);
    const codec=original.readUInt16LE(original.indexOf('fmt ')+8);
    const pcm=codec===1?original.subarray(head+8,head+8+original.readUInt32LE(head+4)):
      execFileSync('ffmpeg',['-loglevel','error','-i','pipe:0','-f','s16le','pipe:1'],{input:original});
    if(await page.isVisible('#language'))await page.selectOption('#language',profile.language);else await page.click('#languages button[lang="'+profile.language+'"]');
    await page.locator('#search').fill(String(profile.issue));
    await page.locator('[data-issue="'+profile.issue+'"]').click();
    await page.selectOption('#variants',String(id));
    await page.evaluate(()=>chunks.length=0);
    media.clear();
    await page.click('#start');
    await page.waitForFunction(()=>window.__game?.state().running);
    const start=Date.now();
    let token=0,cueAt=null,last=null;
    while(Date.now()-start<55000) {
      const now=Date.now(),state=await page.evaluate(()=>window.__game.state());
      if(!state.running)break;
      if(media.has(cue.sha256)&&!cueAt)cueAt=now;
      if(state.talk && state.talk!==token && (!cueAt || now-cueAt>4200)){
        token=state.talk;
        await page.keyboard.press('e',{delay:75});
        await page.waitForTimeout(140);
      }
      if(state.talk)last=now;
      if(cueAt && now-cueAt>5200 && now-last>3200)break;
      await page.waitForTimeout(100);
    }
    await page.screenshot({path:dir+id+'.png'});
    const actual=await page.evaluate(async()=> {
      const reader=new FileReader();
      reader.readAsDataURL(new Blob(chunks));
      return new Promise(res=>reader.onload=()=>res(reader.result.split(',')[1]));
    });
    const data=Buffer.from(actual,'base64');
    const result={id,language:profile.language,issue:profile.issue,title:profile.title,ms:Date.now()-start,
      file:cue.path,sha256:cue.sha256,codec,pcmSha256:sha(pcm),bytes:pcm.length,pcmOffset:data.indexOf(pcm),bytesSubmitted:data.length,
      obtained:Boolean(cueAt),prefixOffset:data.indexOf(pcm.subarray(0,20000)),errors:errors.splice(0),
      state:await page.evaluate(()=>__game.state()),memory:await page.evaluate(()=>__game.memory?.())};
    console.log(id,profile.language,result.pcmOffset,result.prefixOffset,result.obtained,result.ms,result.state.running,result.errors);
    await page.click('#home',{timeout:4000});
    await page.click('#answers>button:last-child',{timeout:4000});
    await page.waitForSelector('#chooser:visible');
    assert.equal(await page.locator('#language').inputValue(),profile.language);
    result.returned=true;
    assert(result.obtained && result.pcmOffset>=0 && !result.errors.length && result.state.running, "Cue or menu verification failed in "+profile.language);
    fs.writeFileSync(dir+id+'.json',JSON.stringify(result,null,2)+'\n');
  }
} finally {await browser.close()}
