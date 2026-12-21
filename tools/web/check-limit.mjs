// Request-limit test against a LOCAL server only (docs/hosting.md#request-limits).
// Start tools/serve.mjs with LIMIT_CONTROL=1 (plus LIMIT/LIMIT_STATUS/LIMIT_RETRY_AFTER
// for the limited runs), then: node tools/web/check-limit.mjs NAME SCENARIO
//   count         no limit: request counts for a cold start and an issue change
//   limit         play Dutch issue 1 through a low limit (refusals happen throughout)
//   refuse-launch refuse everything while the issue loads, then Retry in the error dialog
//   refuse-play   refuse everything in the activity, then Retry in the notice
//   noranges      server without range support (NO_RANGES=1): start issue 1
// Every pack range the game accepted is compared byte for byte with the release file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const address=new URL(process.env.LEARNING_LAND_URL||'http://127.0.0.1:8656/');
assert(['localhost','127.0.0.1'].includes(address.hostname),'Never test limits on a public host');
const [name,scenario]=process.argv.slice(2);
assert(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name||'') && ['count','limit','refuse-launch','refuse-play','noranges'].includes(scenario));
const runtime=process.env.LEARNING_LAND_RUNTIME;
assert(runtime && fs.existsSync(path.join(runtime,'content/catalog.json')),'Set LEARNING_LAND_RUNTIME to the served runtime folder');
const output=path.join(process.env.LEARNING_LAND_OUT||'work/oneclick/limit',name);
fs.mkdirSync(output,{recursive:true});
const control=async action=>(await fetch(new URL('__limit/'+action,address))).json();
const browser=await chromium.launch({executablePath:process.env.CHROME});
const page=await browser.newPage({locale:'nl-NL',viewport:{width:800,height:480},deviceScaleFactor:1,hasTouch:true,serviceWorkers:'block'});
const report={url:address.href,scenario,chrome:browser.version(),errors:[],milestones:[],refused:{},compared:0,comparedBytes:0,
  mismatches:0,fullPacks:0,notices:[],passed:false};
const start=Date.now();
const checks=[];
page.on('pageerror',e=>report.errors.push(String(e)));
page.on('response',resp=>{
  const u=new URL(resp.url());
  const kind=u.pathname.split('/').slice(-2,-1)[0]+'/'+path.extname(u.pathname);
  if (resp.status()===429||resp.status()===503) {report.refused[kind]=(report.refused[kind]||0)+1;return;}
  if (!/\.llp$/.test(u.pathname) || resp.request().method()!=='GET') return;
  const file=path.join(runtime,'content/packs',path.basename(u.pathname));
  checks.push(resp.body().then(body=>{
    if (resp.status()===200) {report.fullPacks++;assert.equal(body.length,fs.statSync(file).size);return;}
    const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(resp.headers()['content-range']||'');
    assert(resp.status()===206 && m,'Unexpected pack response '+resp.status());
    const at=Number(m[1]),n=Number(m[2])-at+1;
    const fd=fs.openSync(file,'r'),ref=Buffer.alloc(n);
    fs.readSync(fd,ref,0,n,at);fs.closeSync(fd);
    report.compared++;report.comparedBytes+=n;
    if (!ref.equals(body)) report.mismatches++;
  }).catch(e=>{
    // Chromium does not keep the bodies of whole 384 MiB packs for inspection.
    if (resp.status()===200 && /No data found|navigated away/.test(String(e))) {report.fullPacks++;return;}
    if (!/Target|closed|No resource/.test(String(e))) report.errors.push('Compare: '+e);
  }));
});
const mark=async label=>{
  const stats=await control('stats');
  const accepted=stats.log.filter(r=>!r[3]).length;
  report.milestones.push({label,ms:Date.now()-start,requests:stats.requests,accepted,refused:stats.refused});
  console.log(label,Date.now()-start,'ms',stats.requests,'requests',stats.refused,'refused');
  await page.screenshot({path:path.join(output,label+'.png')});
  return stats;
};
const observe=()=>page.evaluate(()=>{
  const failure=document.querySelector('#failure[open] #feedback');
  const c=document.getElementById('screen');
  const ctx=c.getContext('2d');
  const rgb=(x,y)=>{const p=ctx.getImageData(80+x,y,1,1).data;return (p[0]<<16)|(p[1]<<8)|p[2];};
  const blue=rgb(12,12)===0x0033ff, yellow=rgb(12,12)===0xffff00;
  let screen='transition';
  if (blue && rgb(450,146)===0xffffff) screen='name';
  if (rgb(12,12)===0xff0000 && rgb(355,141)===0x0033ff) screen='badge';
  if (rgb(12,12)===0x00ccff && rgb(441,448)===0xff0000) screen='playground';
  if (yellow && rgb(225,170)===0x3333ff) screen='difficulty';
  if (yellow && [178,276,376,474,571].every(x=>rgb(x,45)===0xffffff)) screen='matching';
  const notice=document.getElementById('netwait');
  return {screen,skip:!document.getElementById('skip').disabled,failure:failure?.textContent||null,
    notice:!notice||notice.hidden?null:{text:notice.textContent,retry:!notice.disabled}};
});
const tap=async(x,y)=>{await page.touchscreen.tap(80+x,y);await delay(340);};
const awaitScene=async(name,limitMs=240000)=>{
  const until=Date.now()+limitMs;
  let stable=0,last,nextRetry=Date.now()+4500;
  while (Date.now()<until) {
    last=await observe();
    if (last.failure) throw Error('Error dialog: '+last.failure);
    if (last.notice && !report.notices.includes(last.notice.text)) report.notices.push(last.notice.text);
    if (last.skip) {stable=0;await page.keyboard.press('e');await delay(240);}
    else if (last.screen===name) {
      if (!stable) stable=Date.now();
      if (Date.now()-stable>(name==='matching'?4800:name==='playground'?2800:850)) return mark(name);
    } else {
      stable=0;
      if (name==='difficulty' && last.screen==='playground' && Date.now()>nextRetry) {await tap(188,168);nextRetry=Date.now()+4500;}
    }
    await delay(140);
  }
  throw Error('Expected '+name+', saw '+JSON.stringify(last));
};
const launch=async (id,wait=true)=>{
  await page.tap(`.issue[data-release="${id}"]`);
  if (wait) await page.waitForSelector('#game');
};
try {
  await control('reset');
  await page.goto(address.href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('.issue[data-release="483"]',{timeout:120000});
  assert(await page.evaluate(()=>crossOriginIsolated));
  await mark('chooser');
  if (scenario==='refuse-launch') {
    await control('refuse');
    await launch(483,false);
    await page.waitForSelector('#failure[open]',{timeout:240000});
    const text=await page.textContent('#feedback');
    report.notices.push(text);
    await mark('launch-failed');
    assert(/HTTP 429/.test(text),'Failure must name the status: '+text);
    assert(await page.isVisible('#retry'),'Retry offered');
    await control('open');
    await page.click('#retry');
  } else await launch(483);
  await page.waitForSelector('#skip:enabled,#failure[open]',{timeout:300000});
  if (await page.isVisible('#unlock')) await page.tap('#unlock');
  const login=await awaitScene('name');
  if (scenario==='noranges') {report.passed=true;throw 'done';}
  await tap(48,44);await delay(900);await tap(241,43);await delay(900);await tap(48,44);await delay(900);
  await tap(439,262);await awaitScene('badge');
  await tap(462,48);await delay(800);
  for (let n=0;n<12 && (await observe()).skip;n++) {await page.keyboard.press('e');await delay(450);}
  await delay(480);
  await tap(441,259);await awaitScene('playground');
  if (scenario==='refuse-play') {
    await control('refuse');
    await tap(188,168);
    const until=Date.now()+300000;
    let seen;
    while (Date.now()<until) {
      seen=(await observe()).notice;
      if (seen && !report.notices.includes(seen.text)) report.notices.push(seen.text);
      if (seen?.retry) break;
      await delay(500);
    }
    await mark('play-failed');
    assert(seen?.retry && /HTTP 429/.test(seen.text),'Expected a Retry notice naming the status: '+JSON.stringify(seen));
    await control('open');
    await page.click('#netwait');
  }
  await awaitScene('difficulty');
  await tap(235,172);
  await awaitScene('matching');
  await tap(178,84);
  await delay(1500);
  await mark('first-card');
  await page.click('#home');await page.click('#answers button:last-child');
  await page.waitForSelector('#chooser:not([hidden])',{timeout:60000});
  await mark('returned');
  if (scenario==='count') {
    await control('reset');
    await launch(484);
    await page.waitForSelector('#skip:enabled',{timeout:120000});
    await delay(3000);
    await mark('issue-2-started');
  }
  report.passed=true;
} catch(e) {
  if (e!=='done') {report.errors.push(String(e?.stack||e));await page.screenshot({path:path.join(output,'error.png')}).catch(()=>{});}
} finally {
  await Promise.allSettled(checks);
  const stats=await control('stats').catch(()=>null);
  if (stats) fs.writeFileSync(path.join(output,'server-log.json'),JSON.stringify(stats.log)+'\n');
  if (report.mismatches) report.errors.push(report.mismatches+' pack ranges differ from the release file');
  if (report.errors.length) report.passed=false;
  report.seconds=Math.round((Date.now()-start)/1000);
  fs.writeFileSync(path.join(output,'check.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({passed:report.passed,refused:report.refused,compared:report.compared,fullPacks:report.fullPacks,notices:report.notices,errors:report.errors},null,1));
  await browser.close();
  process.exitCode=report.passed?0:1;
}
