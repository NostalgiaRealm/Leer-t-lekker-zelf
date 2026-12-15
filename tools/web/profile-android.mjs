// Run from the project root after node tools/web/android.mjs start.
// This measures the staged runtime, including restoration from the imported CD.
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {adb,checkDevice,connect,importDisc,rotate,tapControl,touch} from './android.mjs';

checkDevice();
const mbps=Number(process.env.MBPS||4),latency=Number(process.env.LATENCY_MS||100),cpu=Number(process.env.CPU||8);
const cache=process.env.CACHE==='1',runs=Number(process.env.RUNS||2),port=Number(process.env.PORT||8647);
const label=process.argv[2]||String(Date.now());
assert(/^[a-zA-Z0-9._-]+$/.test(label) && !label.startsWith('.'));
const root='work/android/'+label;
fs.mkdirSync(root,{recursive:true});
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
const result={mbps,latency,cpu,cache,
  build:adb('shell','getprop','ro.build.fingerprint'),
  chrome:adb('shell','dumpsys','package','com.android.chrome').match(/versionName=[\d.]+/)?.[0],
  runs:[]};
let link;
const save=()=>fs.writeFileSync(root+'/profile.json',JSON.stringify(result,null,2));
try {
  rotate('portrait');
  link=await connect(port);
  const {ip,page,cdp}=link;
  page.on('pageerror',e=>console.error('page error',e.message));
  page.on('console',m=>{if (m.type()==='error') console.error(m.text().slice(0,320));});
  await cdp.send('Network.clearBrowserCache');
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
      error:window.__game?.lastError||document.querySelector('#picker[open] #feedback')?.textContent,
      width:innerWidth,height:innerHeight,dpr:devicePixelRatio,now:performance.now()}));
    const point=async key=>{
      const info=await state();
      report.checkpoints.push({key,...info});
      mark(key);
      if (info.error && !info.state?.running) throw Error(info.error);
      return info;
    };
    await page.goto(ip+'?lang=nl&debug=1&run='+run,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('[data-issue="1"]');
    mark('chooser');
    await tapControl(page,cdp,'[data-issue="1"]');
    await page.waitForSelector('#picker[open]');
    assert.equal(await page.inputValue('#variants'),'483');
    mark('picker');
    await importDisc(page,cdp);
    mark('imported');
    if (await page.isChecked('#guest')===false) {
      await delay(400);
      await tapControl(page,cdp,'#guestMode');
      await page.waitForFunction(()=>document.querySelector('#guest').checked,null,{timeout:5000});
    }
    await tapControl(page,cdp,'#start');
    mark('start');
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
    const firstLine=await waitFor(s=>s.state?.talk);
    await point('intro');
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
    await point('fullscreen');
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
          key:w||'sample',rate:currentRate,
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
