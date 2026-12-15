// Fresh-profile, release-only smoke test. Use the same visible controls online
// and in a local stage. No debug URL, mounted files, game memory or save edits.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const address=new URL(process.env.LEARNING_LAND_URL||'http://127.0.0.1:8656/');
const loopback=['localhost','127.0.0.1','[::1]'].includes(address.hostname);
assert(loopback || address.href==='https://games.nostalgiarealm.com/leertlekkerzelf/');
assert(!address.search && !address.hash,'Start at the plain launcher URL');
const name=process.argv[2]||((loopback?'stage':'public')+'-play');
assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name));
const output='work/oneclick/web/'+name;
fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME});
const page=await browser.newPage({locale:'nl-NL',viewport:{width:800,height:480},deviceScaleFactor:1,hasTouch:true,serviceWorkers:'block'});
const report={url:address.href,chrome:browser.version(),errors:[],scenes:[],requests:0,ranges:0,packBytes:0,profiles:[]};
const start=Date.now();
page.on('pageerror',e=>report.errors.push(String(e)));
page.on('filechooser',()=>report.errors.push('Unexpected file chooser'));
page.on('request',req=>{
  report.requests++;
  const u=new URL(req.url());
  if (!['GET','HEAD'].includes(req.method())) report.errors.push('Unexpected upload');
  if (u.pathname.includes('/objects/')) report.errors.push('Development data route');
  if (/\/content\/\d+\.json$/.test(u.pathname)) report.profiles.push(u.pathname.split('/').at(-1));
});
page.on('response',resp=>{
  if (/\.llp$/.test(new URL(resp.url()).pathname) && resp.request().method()==='GET') {
    const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(resp.headers()['content-range']);
    if (resp.status()!==206 || !m || Number(m[2])>=Number(m[3])) report.errors.push('Invalid pack response '+resp.status());
    else {report.ranges++;report.packBytes+=Number(m[2])-Number(m[1])+1;}
  }
});
try {
  // Branch a read-only analyser from the same node that feeds the speakers.
  // Leave the original connection, volume, timeline and sample data intact.
  await page.addInitScript(()=>{
    const connect=AudioNode.prototype.connect;
    const monitor={peak:0,active:0,state:'none',time:0};
    window.outputMeter=monitor;
    AudioNode.prototype.connect=function(destination,...args){
      const result=connect.call(this,destination,...args);
      if (destination===this.context.destination && !monitor.attached) {
        monitor.attached=true;
        const analyser=this.context.createAnalyser();
        connect.call(this,analyser);
        const samples=new Float32Array(analyser.fftSize);
        setInterval(()=>{
          monitor.state=this.context.state;
          monitor.time=this.context.currentTime;
          analyser.getFloatTimeDomainData(samples);
          let peak=0;
          for (const n of samples) peak=Math.max(peak,Math.abs(n));
          if (peak>.01) monitor.active++;
          monitor.peak=Math.max(monitor.peak,peak);
        },32);
      }
      return result;
    };
  });
  const scene=async name=>{
    const audio=await page.evaluate(()=>({...window.outputMeter}));
    report.scenes.push({name,ms:Date.now()-start,audio});
    console.log(name,Date.now()-start,'ms, audio',audio.state,audio.active,'active samples');
    await page.screenshot({path:output+'/'+name+'.png'});
    return audio;
  };
  const observe=()=>page.evaluate(()=>{
    const failure=document.querySelector('#failure[open] #feedback');
    if (failure) throw Error(failure.textContent);
    const c=document.getElementById('screen');
    if (c.width!==800 || c.height!==480 || document.getElementById('game').hidden)
      throw Error('Unexpected game geometry');
    const ctx=c.getContext('2d');
    const rgb=(x,y)=>{
      const p=ctx.getImageData(80+x,y,1,1).data;
      return (p[0]<<16)|(p[1]<<8)|p[2];
    };
    const blue=rgb(12,12)===0x0033ff;
    const yellow=rgb(12,12)===0xffff00;
    let screen='transition';
    if (blue && rgb(450,146)===0xffffff) screen='name';
    if (rgb(12,12)===0xff0000 && rgb(355,141)===0x0033ff) screen='badge';
    if (rgb(12,12)===0x00ccff && rgb(441,448)===0xff0000) screen='playground';
    if (yellow && rgb(225,170)===0x3333ff) screen='difficulty';
    if (yellow && [178,276,376,474,571].every(x=>rgb(x,45)===0xffffff)) screen='matching';
    return {screen,skip:!document.getElementById('skip').disabled};
  });
  const awaitScene=async name=>{
    const until=Date.now()+100000;
    let stable=0,last,nextRetry=Date.now()+4500;
    while (Date.now()<until) {
      last=await observe();
      if (last.skip) {
        stable=0;
        await page.keyboard.press('e');
        await delay(240);
      } else if (last.screen===name) {
        if (!stable) stable=Date.now();
        if (Date.now()-stable>(name==='matching'?4800:name==='playground'?2800:850)) return scene(name);
      } else {
        stable=0;
        // The playground appears while its characters are still arriving.
        // The first click can advance an invitation instead of opening the slide.
        if (name==='difficulty' && last.screen==='playground' && Date.now()>nextRetry) {
          await tap(188,168);
          nextRetry=Date.now()+4500;
        }
      }
      await delay(140);
    }
    throw Error('Expected '+name+', saw '+JSON.stringify(last));
  };
  const tap=async(x,y)=>{
    await page.touchscreen.tap(80+x,y);
    await delay(340);
  };
  await page.goto(address.href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('.issue[data-release="483"]',{timeout:60000});
  assert(await page.evaluate(()=>crossOriginIsolated));
  assert.equal(await page.locator('input[type=file]').count(),0);
  assert(!await page.isChecked('#guest'));
  await scene('chooser');
  await page.tap('.issue[data-release="483"]');
  await page.waitForSelector('#game');
  await page.waitForSelector('#skip:enabled,#failure[open]',{timeout:150000});
  if (await page.isVisible('#unlock')) await page.tap('#unlock');
  await delay(900);
  await scene('intro');
  const login=await awaitScene('name');
  await tap(48,44);
  await delay(900);
  const a=await scene('letter');
  assert(a.active>login.active,'No new audio after the first letter');
  await tap(241,43);await delay(900);await tap(48,44);await delay(900);
  await scene('typed');
  await tap(439,262);await awaitScene('badge');
  await tap(462,48);await delay(800);
  for (let n=0;n<12 && (await observe()).skip;n++) {await page.keyboard.press('e');await delay(450);}
  await delay(480);
  await tap(441,259);await awaitScene('playground');
  await tap(188,168);await awaitScene('difficulty');
  await tap(235,172);
  const board=await awaitScene('matching');
  await tap(178,84);
  await page.waitForFunction(count=>window.outputMeter.active>count,board.active,{timeout:8000});
  await delay(180);
  const card=await scene('first-card');
  assert(card.active>board.active && card.state==='running' && card.peak>.01,'No rendered audio from the matching activity');
  await page.click('#home');await page.click('#answers button:last-child');
  await page.waitForSelector('#chooser',{timeout:15000});
  await scene('returned');
  assert(report.ranges>0 && report.packBytes>0,'Expected packaged content ranges');
  assert.deepEqual([...new Set(report.profiles)],['483.json']);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} catch(e) {
  report.errors.push(String(e));
  await page.screenshot({path:output+'/error.png'}).catch(()=>{});
  throw e;
} finally {
  fs.writeFileSync(output+'/check.json',JSON.stringify(report,null,2)+'\n');
  await browser.close();
}
