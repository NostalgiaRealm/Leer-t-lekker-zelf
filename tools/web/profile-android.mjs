// Run from the project root after node tools/web/android.mjs start.
// This measures the staged runtime, without providing any local game files.
import fs from 'node:fs';
import {availableParallelism,loadavg} from 'node:os';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {adb,checkDevice,connect,rotate,tapControl,touch} from './android.mjs';

checkDevice();
const mbps=Number(process.env.MBPS||4),latency=Number(process.env.LATENCY_MS||100),cpu=Number(process.env.CPU||8);
const cache=process.env.CACHE==='1',runs=Number(process.env.RUNS||2),port=Number(process.env.PORT||8647);
const label=process.argv[2]||String(Date.now());
assert(/^[a-zA-Z0-9._-]+$/.test(label) && !label.startsWith('.'));
const root='work/oneclick/web/'+label;
fs.mkdirSync(root,{recursive:true});
const release=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const manifest='work/release/'+release+'/runtime.json';
const stage=()=>JSON.parse(fs.readFileSync(manifest,'utf8')).treeSha256;
const result={mbps,latency,cpu,cache,release,stage:stage(),hostCpus:availableParallelism(),hostLoad:loadavg(),
  build:adb('shell','getprop','ro.build.fingerprint'),
  chrome:adb('shell','dumpsys','package','com.android.chrome').match(/versionName=[\d.]+/)?.[0],
  runs:[]};
const records=[];
const server=spawn(process.execPath,['tools/serve.mjs'],{env:{...process.env,PORT:String(port),
    STAGED:'1',PROFILE:'1',MBPS:String(mbps),LATENCY_MS:String(latency),CACHE:cache?'1':'0'},
    stdio:['ignore','pipe','inherit']});
let pending='';
server.stdout.on('data',chunk=>{
  pending+=chunk;
  const lines=pending.split('\n');pending=lines.pop();
  for (const line of lines) if (line.startsWith('{')) records.push(JSON.parse(line));
});
await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server exited');})]);
let link;
const save=()=>fs.writeFileSync(root+'/profile.json',JSON.stringify(result,null,2));
try {
  rotate('portrait');
  link=await connect(port);
  const {ip,page,cdp}=link;
  page.on('pageerror',e=>console.error('page error',e.message));
  page.on('console',m=>{if (m.type()==='error') console.error(m.text().slice(0,320));});
  await cdp.send('Network.clearBrowserCache');
  await page.addInitScript(()=>{
    const trace=window.launchProbe={};
    const stamp=key=>{trace[key]=performance.now();};
    for (const kind of ['pointerdown','pointerup','click'])
      addEventListener(kind,()=>stamp(kind),{capture:true,once:true});
    document.addEventListener('DOMContentLoaded',()=>stamp('dom'),{once:true});
    if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
      new PerformanceObserver(set=>{
        for (const task of set.getEntries()) if (task.startTime<12000)
          (trace.longTasks??=[]).push([task.startTime,task.duration]);
      }).observe({type:'longtask',buffered:true});
  });
  const calibrate=()=>page.evaluate(()=>{
    const samples=[];
    let x=123;
    for (let k=0;k<8;k++) {
      const t=performance.now();
      for (let i=0;i<2000000;i++) x=Math.imul(x^i,1664525)+1013904223|0;
      samples.push(performance.now()-t);
    }
    return {median:samples.slice(2).sort((a,b)=>a-b)[3],samples,x};
  });
  const a=await calibrate();
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpu});
  const b=await calibrate();
  result.calibration={a,b,ratio:b.median/a.median};
  console.log('JS loop before / after throttle',a.median,b.median);
  for (let run=0;run<runs;run++) {
    const name=run?'warm'+run:'cold';
    const report={name,markers:[],checkpoints:[],requests:[]};
    result.runs.push(report);
    const begin=Date.now(),first=records.length;
    const mark=(event,data={})=>{
      const ms=Date.now()-begin;
      report.markers.push({event,ms,...data});
      report.requests=records.slice(first);
      const bytes=report.requests.reduce((sum,r)=>sum+r.bytes,0);
      console.log(name,event,ms,'ms',report.requests.length,'requests',bytes,'bytes');
      save();
    };
    const shot=async n=>page.screenshot({path:root+'/'+name+'-'+n+'.png',timeout:30000});
    const state=()=>page.evaluate(()=>({state:window.__game?.state(),memory:window.__game?.memory?.(),
      error:window.__game?.lastError||document.querySelector('#failure[open] #feedback')?.textContent,
      width:innerWidth,height:innerHeight,dpr:devicePixelRatio,now:performance.now()}));
    const point=async key=>{
      const info=await state();
      report.checkpoints.push({key,...info});
      mark(key);
      if (info.error && !info.state?.running) throw Error(info.error);
      return info;
    };
    await page.goto(ip+'?lang=nl&debug=1&guest=1&run='+run,{waitUntil:'domcontentloaded'});
    const issue='.issue[data-release="483"]';
    await page.waitForSelector(issue);
    mark('tile-in-dom');
    // On a fresh software-rendered AVD the DOM is often ready well before
    // the first frame reaches the screen. Do not count this as game loading.
    await page.waitForFunction(()=>performance.getEntriesByName('first-contentful-paint').length>0);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.locator('input[type=file]').count(),0);
    assert(await page.isChecked('#guest'));
    mark('chooser');
    // Read the already visible tile directly. Playwright's first accessibility
    // scroll can spend seconds setting up on a throttled Android Chromium.
    const [x,y]=await page.evaluate(selector=>{
      const r=document.querySelector(selector).getBoundingClientRect();
      return [r.x+r.width/2,r.y+r.height/2];
    },issue);
    mark('start');
    await touch(cdp,x,y);
    mark('tap-end');
    await page.waitForSelector('#game');
    const waitFor=async(condition,timeout=120000)=>{
      const deadline=Date.now()+timeout;
      while (Date.now()<deadline) {
        const sample=await state();
        if (sample.error && !sample.state?.running) throw Error(sample.error);
        if (condition(sample)) return sample;
        await delay(120);
      }
      throw Error('Timed out '+condition.toString());
    };
    await waitFor(s=>s.state?.running);
    await point('worker');
    report.launchProbe=await page.evaluate(()=>({
      ...window.launchProbe,
      paints:performance.getEntriesByType('paint').map(e=>[e.name,e.startTime]),
      profileRequest:performance.getEntriesByType('resource').find(e=>e.name.endsWith('/content/483.json'))?.startTime
    }));
    if (await page.isVisible('#unlock')) await tapControl(page,cdp,'#unlock');
    const firstLine=await waitFor(s=>s.state?.talk);
    const intro=await point('intro');
    assert.equal(intro.state.audio.context,'running');
    await delay(650);
    await shot('portrait');
    const sceneTap=async(x,y)=>{
      const {state:{view},width,height}=await state();
      await touch(cdp,(view.x+(x+.5)*view.sw/view.stageWidth)*width/view.w,(view.y+(y+.5)*view.sh/view.stageHeight)*height/view.h);
    };
    await sceneTap(320,210);
    await waitFor(s=>s.state?.talk!==firstLine.state.talk);
    await point('intro-skip');
    rotate('landscape');
    await waitFor(s=>s.width>s.height);
    await delay(800);
    await point('landscape');
    await shot('landscape');
    if (!await page.evaluate(()=>!!document.fullscreenElement)) await tapControl(page,cdp,'#full');
    await delay(1000);
    const full=await point('fullscreen');
    if (full.width!==800 || full.height!==360 || full.dpr!==2) console.warn('Unexpected fullscreen viewport',full.width,full.height,full.dpr);
    await shot('fullscreen');
    const route=process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3])):[['wait',5000]];
    let measuring,currentRate=cpu;
    for (const [action,v,w] of route) {
      if (action==='rate') {
        currentRate=v;
        await cdp.send('Emulation.setCPUThrottlingRate',{rate:v});
        await delay(500);
      }
      if (action==='motion') {
        const {state:{view},width,height}=await state();
        const [left,right,y]=w==='name'?[39,591,43]:[166,586,84];
        const start=performance.now();
        let events=0;
        // Sweep the nine letter targets or the five top-row cards.
        // Coordinates come from the original screen and use the same path
        // and wall-clock velocity for normal and throttled runs.
        while (performance.now()-start<v) {
          const elapsed=performance.now()-start;
          const phase=(elapsed%600)/300;
          const x=left+(right-left)*(phase>1?2-phase:phase);
          await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',pointerType:'mouse',
            x:(view.x+x*view.sw/view.stageWidth)*width/view.w,
            y:(view.y+y*view.sh/view.stageHeight)*height/view.h});
          events++;
          await delay(Math.max(0,1000/60-(performance.now()-start-elapsed)));
        }
        report.motion=(report.motion||[]).concat({events,ms:performance.now()-start,rate:currentRate,target:w});
      }
      if (action==='visible') {
        // On slower connections speech arrives at different times. Check the
        // actual blue choice or white card faces before sending a scene tap.
        const deadline=Date.now()+45000;
        const probes=v==='difficulty'?[[225,170]]:[[178,45],[276,45],[376,45],[474,45],[571,45]];
        let last=0;
        for (;;) {
          const s=await state();
          const seen=await page.evaluate(({probes,view})=>{
            const c=document.querySelector('#screen'),g=c.getContext('2d');
            return probes.every(([x,y])=>{
              const [r,gc,b]=g.getImageData(view.x+x*view.sw/view.stageWidth,view.y+y*view.sh/view.stageHeight,1,1).data;
              return probes.length===1 ? r<95 && gc<105 && b>180 : Math.min(r,gc,b)>240;
            });
          },{probes,view:s.state.view});
          if (seen && !s.state.talk) break;
          if (Date.now()>deadline) throw Error('Timed out waiting for '+v);
          if (s.state.talk && s.state.talk!==last) {
            last=s.state.talk;
            await sceneTap(300,190);
            (report.speechSkips??=[]).push([last,Date.now()-begin]);
          }
          await delay(400);
        }
      }
      if (action==='inspect') {
        // Board order is randomized by the original. Use three observed,
        // zero-based card indices (first, mismatch, match) for this run only.
        const selection=root+'/'+name+'-tiles.json';
        const deadline=Date.now()+120000;
        console.log('Reading the visible board in '+root+'/'+name+'-board.png');
        while (!fs.existsSync(selection) && Date.now()<deadline) await delay(500);
        const indices=JSON.parse(fs.readFileSync(selection));
        assert(indices.length===3 && new Set(indices).size===3);
        assert(indices.every(i=>Number.isInteger(i)&&i>=0&&i<10));
        report.indices=indices;
      }
      if (action==='tile') {
        const i=report.indices[v];
        await sceneTap([178,276,376,474,571][i%5],i<5?84:210);
      }
      if (action==='begin') {
        measuring=await point('measure-start');
        adb('shell','dumpsys','gfxinfo','com.android.chrome','reset');
      }
      if (action==='wait') await delay(v);
      if (action==='speech') {
        const deadline=Date.now()+v,skipped=[];
        let last=0;
        while (Date.now()<deadline) {
          const s=await state();
          if (!s.state?.running) throw Error(s.error||'Player exited');
          if (s.state.talk && s.state.talk!==last) {
            last=s.state.talk;
            await sceneTap(300,190);
            skipped.push([last,Date.now()-begin]);
          }
          await delay(350);
        }
        report.speechSkips=(report.speechSkips||[]).concat(skipped);
      }
      if (action==='tap') await sceneTap(v,w);
      if (action==='until') {
        // The Dutch issue 1 opening uses token 12 for its last instruction.
        // Match live tokens and confirm a change before issuing another tap.
        let last=firstLine.state.talk;
        while (last<v) {
          const line=await waitFor(s=>s.state?.talk>last,30000);
          last=line.state.talk;
          assert(last<=v,'Unexpected media sequence');
          await sceneTap(300,190);
          (report.speechSkips??=[]).push([last,Date.now()-begin]);
          await waitFor(s=>s.state?.talk!==last,5000);
          await delay(240);
        }
        await point('last-instruction');
      }
      if (action==='hear') {
        await waitFor(s=>s.state?.talk===v,5000);
        await point(w||'letter-audio');
      }
      if (action==='skip') {
        const line=await waitFor(s=>s.state?.talk,v||30000);
        await sceneTap(320,180);
        await waitFor(s=>s.state?.talk!==line.state.talk);
      }
      if (action==='shot') {await point(v);await shot(v);}
      if (action==='rotate') {rotate(v);await waitFor(s=>(s.width>s.height)===(v==='landscape'));await delay(400);}
      if (action==='control') await tapControl(page,cdp,'#'+v);
      if (action==='measure') {
        const start=measuring||await point('measure-start');
        if (!measuring) adb('shell','dumpsys','gfxinfo','com.android.chrome','reset');
        measuring=null;
        await delay(v);
        const end=await point('measure-end');
        const {timings,raf}=await page.evaluate(()=>({timings:window.__game.timings,raf:window.__game.raf||[]}));
        const paints=raf.filter(t=>t>=start.now && t<end.now);
        const delta=paints.slice(1).map((t,i)=>t-paints[i]).sort((a,b)=>a-b);
        const costs=timings.filter(([time])=>time>=start.now && time<end.now).map(row=>row[2]).sort((a,b)=>a-b);
        const gaps=timings.filter(([time])=>time>=start.now && time<end.now).map(([time])=>time);
        const dt=gaps.slice(1).map((t,i)=>t-gaps[i]).sort((a,b)=>a-b);
        report.frameStats={samples:gaps.length,elapsed:end.now-start.now,
          key:w||'sample',rate:currentRate,hostLoad:loadavg(),
          viewport:[start.width,start.height,start.dpr,start.state.view.w,start.state.view.h],
          rendererHz:1000*paints.length/(end.now-start.now),rendererP50:delta[Math.floor(delta.length*.50)],
          rendererP95:delta[Math.floor(delta.length*.95)],rendererMax:delta.at(-1),
          renderCostP50:costs[Math.floor(costs.length*.5)],renderCostP95:costs[Math.floor(costs.length*.95)],
          drawsPerSecond:1000*(end.state.draws-start.state.draws)/(end.now-start.now),
          playerPresentsPerSecond:1000*(end.state.frame-start.state.frame)/(end.now-start.now),
          p50:dt[Math.floor(dt.length*.5)],p95:dt[Math.floor(dt.length*.95)],max:dt.at(-1)};
        report.samples=(report.samples||[]).concat(report.frameStats);
        const sample=name+'-'+(w||'sample');
        fs.writeFileSync(root+'/'+sample+'-gfx.txt',adb('shell','dumpsys','gfxinfo','com.android.chrome','framestats'));
        fs.writeFileSync(root+'/'+sample+'-meminfo.txt',adb('shell','dumpsys','meminfo','com.android.chrome'));
        fs.writeFileSync(root+'/'+sample+'-frames.json',JSON.stringify({timings,raf}));
      }
    }
    await point('last');
    await shot('last');
    await page.evaluate(()=>window.dispatchEvent(new Event('learningland-close')));
    await page.waitForSelector('#chooser',{timeout:15000});
    mark('returned');
    const packs=report.requests.filter(r=>/\.llp$/.test(r.url));
    assert(!report.requests.some(r=>r.url.startsWith('/objects/')),'Development objects in release');
    assert(packs.every(r=>r.status===206 || r.status===304 || (r.status===200 && !r.bytes)),'Whole or broken pack response');
    if (!run) assert(packs.some(r=>r.status===206 && r.bytes>0),'No packaged media ranges read');
    const ms=key=>report.markers.find(m=>m.event===key).ms;
    const profile=report.requests.find(r=>r.url==='/content/483.json');
    assert(profile,'Missing issue profile timing');
    report.timingMs={chooser:ms('chooser'),tap:ms('start'),firstProfileRequest:profile.begin-begin,
      tapToIntro:ms('intro')-ms('start'),profileToIntro:ms('intro')-(profile.begin-begin)};
    if (report.markers.some(m=>m.event==='first-letter'))
      report.timingMs.skipToFirstLetter=ms('first-letter')-ms('intro-skip');
    report.packSummary={requests:packs.length,bytes:packs.reduce((n,r)=>n+r.bytes,0)};
    report.finalStage=stage();
    if (report.finalStage!==result.stage) console.warn('Runtime changed during profile');
    save();
    rotate('portrait');
    await delay(700);
  }
} catch (e) {
  result.error=String(e);result.requests=records;
  if (link) {
    await link.page.screenshot({path:root+'/error.png',timeout:5000}).catch(()=>{});
    result.debug=await link.page.evaluate(()=>[window.__game?.state(),window.__game?.log.slice(-8)]).catch(()=>null);
  }
  throw e;
} finally {
  save();
  server.kill();
  if (link) await link.close();
}
