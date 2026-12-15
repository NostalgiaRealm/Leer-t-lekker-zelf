// Local Playwright smoke check. No code, worker, movie or media requests are
// expected while browsing. An optional Dutch DVD exercises File + SHA import.
import assert from 'node:assert/strict';
import path from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const address=new URL(process.env.LEARNING_LAND_URL||'http://127.0.0.1:8641/');
assert(['localhost','127.0.0.1','[::1]'].includes(address.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME});
try {
  const page=await browser.newPage({viewport:{width:1350,height:828},deviceScaleFactor:2,hasTouch:true,locale:'nl-NL'});
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('request',req=>requests.push([req.method(),new URL(req.url()).pathname]));
  // Exercise retail import mode on the loopback server without a direct object mount.
  await page.route('**/dev.json',route=>route.fulfill({status:200,json:{}}));
  await page.goto(address.href);
  await page.waitForSelector('.issue',{timeout:10000});
  assert(await page.evaluate(()=>crossOriginIsolated));
  await page.evaluate(()=>document.fonts.ready);
  const c=await (await page.request.get(new URL('content/catalog.json',address).href)).json();
  const ids=new Set(c.releases.map(r=>r.id));
  const result=await page.evaluate(()=>{
    const $=id=>document.getElementById(id);
    const rec=[],counts={};
    for (const b of $('languages').children) {
      b.click();
      counts[b.lang]=0;
      for (;;) {
        for (const issue of $('issues').children) {
          counts[b.lang]++;
          issue.click();
          for (const variant of $('variants').options)
            rec.push([Number(variant.value),b.lang,issue.dataset.issue]);
          $('dismiss').click();
        }
        if ($('next').disabled) break;
        $('next').click();
      }
    }
    return {rec,counts};
  });
  for (const [id,language,issue] of result.rec) {
    assert(ids.delete(id),'Unknown or duplicate edition '+id);
    const r=c.releases.find(x=>x.id===id);
    assert.equal(language,r.language);assert.equal(String(r.issue),issue);
  }
  assert.equal(ids.size,0);
  assert.equal(result.counts.nl,58);
  console.log('Chrome',browser.version(),result.rec.length,'catalog releases',JSON.stringify(result.counts));
  assert(!requests.some(([,url])=>/\.(wasm|bin)|objects\/|content\/\d+\.json/.test(url)));
  await page.click('#languages [lang=en]');
  await page.fill('#search','03');
  assert.equal(await page.locator('.issue').count(),1);
  await page.click('.issue');
  await page.selectOption('#variants','315');
  assert(await page.isDisabled('#start'));
  assert(await page.isDisabled('#pickDisc'));
  await page.click('#dismiss');
  const displays=[[320,568],[390,844],[800,360],[480,800],[1024,768],[1600,900]];
  for (const [width,height] of displays) {
    await page.setViewportSize({width,height});
    const failures=await page.evaluate(()=>{
      const $=id=>document.getElementById(id);
      const failures=[];
      for (const option of $('language').options) {
        $('language').value=option.value;
        $('language').dispatchEvent(new Event('change'));
        if (document.documentElement.scrollWidth>innerWidth) failures.push(option.value+' overflow');
        const elements=[...document.querySelectorAll('#compact,#search,#issues .issue,#back,#next,#languages button')].map(e=>[e,e.getBoundingClientRect()]).filter(([,r])=>r.width>0);
        for (let i=0;i<elements.length;i++) {
          const [a,r]=elements[i];
          if (a.scrollWidth>a.clientWidth+2 && a.tagName==='BUTTON') failures.push(option.value+' text '+a.textContent);
          for (const [b,s] of elements.slice(i+1))
            if (r.x<s.right && s.x<r.right && r.y<s.bottom && s.y<r.bottom) failures.push(option.value+' overlap '+a.textContent+' / '+b.textContent);
        }
      }
      return failures;
    });
    assert.deepEqual(failures,[],width+'x'+height+' '+failures.join(', '));
  }
  console.log('Responsive layout OK at',JSON.stringify(displays));
  await page.setViewportSize({width:390,height:844});
  await page.selectOption('#language','nl');
  await page.fill('#search','speeltuin');
  await page.tap('.issue');
  assert.equal(await page.inputValue('#variants'),'483');
  assert(await page.isDisabled('#start'));
  await page.setInputFiles('#disc',{name:'not-a-disc.iso',mimeType:'application/octet-stream',buffer:Buffer.alloc(10)});
  await page.waitForFunction(()=>document.getElementById('feedback').textContent.length && document.getElementById('progress').hidden);
  assert(await page.isDisabled('#start'));
  if (process.argv[2]) {
    const t=Date.now();
    await page.setInputFiles('#disc',path.resolve(process.argv[2]));
    await page.waitForFunction(()=>document.getElementById('progress').hidden && (document.querySelector('#feedback.ok') || !document.getElementById('feedback').textContent.includes('controleren')),null,{timeout:120000});
    assert(await page.isEnabled('#start'),await page.textContent('#feedback'));
    console.log('Dutch 01 disc image verified in',Date.now()-t,'ms');
  }
  assert(requests.every(([m,url])=>m==='GET' && !url.includes('/objects/')));
  assert.deepEqual(errors,[]);
  console.log('No uploads, no title payload requested during browsing or import.');
} finally {await browser.close();}
