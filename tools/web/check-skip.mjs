// Exercise original Dutch issue 1 through its real compiled player. Buttons in
// navigator.getGamepads are simulated by the test only. The game loop is untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const address=new URL(process.env.LEARNING_LAND_URL||'http://127.0.0.1:8641/');
assert(['localhost','127.0.0.1','[::1]'].includes(address.hostname));
address.search='?release=483&debug=1';
const dir='work/web-build/skip';
fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME});
const report=[];
try {
  for (const kind of (process.argv.length>2?process.argv.slice(2):['natural','key','square','touch'])) {
    assert(['key','square','touch','natural'].includes(kind));
    const page=await browser.newPage({viewport:{width:800,height:360},deviceScaleFactor:2,hasTouch:true,locale:'nl-NL'});
    const cdp=await page.context().newCDPSession(page);
    if (kind==='square') await page.addInitScript(()=>{
      const gp={connected:true,mapping:'standard',axes:[0,0],buttons:Array.from({length:17},()=>({pressed:false}))};
      Object.defineProperty(navigator,'getGamepads',{value:()=>[gp]});
      window.pressSquare=pressed=>{gp.buttons[2].pressed=pressed;};
    });
    const data={kind};
    report.push(data);
    try {
      page.on('pageerror',e=>console.error(e.message));
      await page.goto(address.href);
      await page.click('#guest');
      await page.click('#start');
      const start=Date.now();
      const state=()=>page.evaluate(()=>window.__game.state());
      const wait=async predicate=>{
        const until=Date.now()+60000;
        while (Date.now()<until) {
          const s=await page.evaluate(()=>window.__game?{...window.__game.state(),error:window.__game.lastError}:null);
          if (s?.error) throw Error(s.error);
          if (s && predicate(s)) return s;
          await page.waitForTimeout(35);
        }
        throw Error('Timed out '+predicate.toString());
      };
      async function press(down) {
        if (kind==='key') await page.keyboard[down?'down':'up']('e');
        if (kind==='square') await page.evaluate(on=>window.pressSquare(on),down);
        if (kind==='touch') await cdp.send('Input.dispatchTouchEvent',{type:down?'touchStart':'touchEnd',touchPoints:down?[{x:400,y:180}]:[]});
      }
      const mark=async event=>{
        const s=await state();
        data[event]={time:Date.now()-start,frame:s.frame,token:s.talk,playing:s.audio?.playing,
          resets:s.audio?.resets,submits:s.audio?.submits,videos:s.audio?.videos};
        console.log(kind,event,data[event].time,'ms',s.talk,s.audio?.playing);
      };
      const intro=await wait(s=>s.talk && s.audio?.videos?.[0]?.frame>=2);
      assert.equal(intro.view.w,1600);assert.equal(intro.view.h,720);
      assert.equal(intro.audio.context,'running');
      await mark('intro');
      await press(true);
      await wait(s=>s.talk!==intro.talk);
      await mark('introEnd');
      const speech=await wait(s=>s.talk && s.talk!==intro.talk && s.audio.playing>0);
      await mark('audio');
      if (kind==='key') await press(true); // repeat an already-held key
      await page.waitForTimeout(250);
      await press(false);
      await page.waitForTimeout(150);
      assert.equal((await state()).talk,speech.talk);
      await mark('held');
      await press(true);
      await wait(s=>s.talk!==speech.talk);
      await mark('audioEnd');
      await page.waitForTimeout(250);
      await press(false);
      await page.waitForTimeout(300);
      await mark('released');
      assert.equal((await state()).skip,0);
      await page.screenshot({path:dir+'/'+kind+'.png'});
      await page.click('#home');await page.click('#answers button:last-child');
      await page.waitForSelector('#chooser');
      assert.equal((await state()).running,false);
      data.exited=true;
    } catch (e) {data.error=String(e);console.error(kind,e.message);}
    finally {
      await page.close();
      fs.writeFileSync(dir+'/results.json',JSON.stringify(report,null,2));
    }
  }
  assert(report.every(r=>r.exited));
} finally {await browser.close();}
