// Exercise the real chooser and translated Dutch issue 1 with a clean browser.
// Pass LEARNING_LAND_URL for a staged, loopback-only server.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const address=new URL(process.env.LEARNING_LAND_URL||'http://127.0.0.1:8641/');
assert(['localhost','127.0.0.1','[::1]'].includes(address.hostname));
address.search='?lang=nl&debug=1';
const browser=await chromium.launch({executablePath:process.env.CHROME});
const errors=[],requests=[];
const watch=page=>{
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('filechooser',()=>errors.push('Unexpected file chooser'));
  page.on('request',req=>requests.push([req.method(),new URL(req.url()).pathname]));
  page.on('response',resp=>{
    if (/\.llp$/.test(new URL(resp.url()).pathname) && resp.request().method()==='GET' && resp.status()===200)
      errors.push('Expected range response, got '+resp.status()+' for '+resp.url());
  });
};
const waitReady=async page=>{
  await page.waitForFunction(()=>window.__game?.state().talk || document.querySelector('#failure[open]'),null,{timeout:150000});
  assert(!(await page.isVisible('#failure')),await page.textContent('#feedback'));
  assert(await page.isVisible('#game'));
  if (await page.isVisible('#unlock')) await page.click('#unlock');
  await page.waitForFunction(()=>window.__game?.state().audio?.context==='running',null,{timeout:5000});
};
const leave=async page=>{
  await page.click('#home');
  await page.click('#answers button:last-child');
  await page.waitForSelector('#chooser',{timeout:15000});
  assert(!new URL(page.url()).searchParams.has('release'));
};
try {
  const page=await browser.newPage({viewport:{width:1350,height:828},deviceScaleFactor:2,hasTouch:true,locale:'nl-NL'});
  watch(page);
  await page.goto(address.href);
  await page.waitForSelector('.issue',{timeout:10000});
  assert(await page.evaluate(()=>crossOriginIsolated));
  assert.equal(await page.locator('input[type=file]').count(),0);
  assert(!await page.isChecked('#guest'));
  await page.evaluate(()=>document.fonts.ready);
  const c=await (await page.request.get(new URL('content/catalog.json',address).href)).json();
  const ids=new Map(c.releases.map(r=>[r.id,r]));
  const result=await page.evaluate(()=>{
    const $=id=>document.getElementById(id);
    const rec=[],counts={};
    for (const b of $('languages').children) {
      b.click();
      counts[b.lang]=0;
      for (;;) {
        for (const tile of $('issues').children) {
          counts[b.lang]++;
          const issue=tile.querySelector('.issue'),more=tile.querySelector('.editions');
          if (more) more.click();
          const buttons=more?Array.from($('variants').querySelectorAll('button')):[issue];
          if (buttons[0].dataset.release!==issue.dataset.release) throw Error('Inconsistent preferred edition');
          for (const option of buttons) rec.push([Number(option.dataset.release),b.lang,issue.dataset.issue,option.disabled]);
          if (more) $('dismiss').click();
        }
        if ($('next').disabled) break;
        $('next').click();
      }
    }
    return {rec,counts};
  });
  for (const [id,language,issue,disabled] of result.rec) {
    const r=ids.get(id);
    assert(r,'Unknown or duplicate edition '+id);
    ids.delete(id);
    assert.equal(language,r.language);assert.equal(String(r.issue),issue);
    assert.equal(disabled,!r.launchable || !!c.compiled && !c.compiled.includes(id));
  }
  assert.equal(ids.size,0);
  assert.equal(result.counts.nl,58);
  console.log('Chrome',browser.version(),result.rec.length,'catalog releases',JSON.stringify(result.counts));
  assert(!requests.some(([,url])=>/\.(wasm|bin|llp)|objects\/|content\/\d+\.json/.test(url)));
  await page.click('#languages [lang=en]');
  await page.fill('#search','03');
  assert.equal(await page.locator('.issue').count(),1);
  await page.click('.editions');
  assert.equal(await page.locator('#variants button[data-release="315"]').count(),1);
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
        const elements=[...document.querySelectorAll('#compact,#search,.issue,.editions,#back,#next,#languages button,#guestMode')].map(e=>[e,e.getBoundingClientRect()]).filter(([,r])=>r.width>0);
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
  await page.check('#guest');
  assert.equal(await page.getAttribute('.issue','data-release'),'483');
  // Drop one profile request. A retry should reach the first playable media.
  await page.route('**/content/483.json',route=>route.fulfill({status:503,body:''}),{times:1});
  await page.tap('.issue');
  await page.waitForSelector('#failure[open]');
  assert.match(await page.textContent('#feedback'),/503/);
  await page.tap('#retry');
  await waitReady(page);
  await leave(page);
  assert.equal(await page.inputValue('#search'),'speeltuin');
  if (c.version && requests.some(([,path])=>/\.llp$/.test(path))) {
    // Drop complete pack reads, including the worker's synchronous retry.
    // The launcher must remain recoverable without asking for local data.
    const packs='**/content/packs/*.llp';
    await page.route(packs,route=>route.fulfill({status:503,body:''}));
    await page.tap('.issue');
    await page.waitForSelector('#failure[open]',{timeout:30000});
    assert.match(await page.textContent('#feedback'),/503/);
    await page.unroute(packs);
    await page.tap('#retry');
    await waitReady(page);
    await leave(page);
    console.log('Missing content pack and retry passed');
  }
  await page.tap('.editions');
  const alternate=await page.locator('#variants button:enabled:not([data-release="483"])').first().getAttribute('data-release');
  await page.tap('#variants button[data-release="'+alternate+'"]');
  await waitReady(page);
  assert.equal(new URL(page.url()).searchParams.get('release'),alternate);
  await leave(page);
  console.log('Profile failure, retry, return and alternate',alternate,'passed');
  if (c.releases.some(r=>r.id===475 && r.launchable)) {
    await page.selectOption('#language','en');
    await page.fill('#search','12');
    const card='.issue[data-release="475"]';
    assert.match(await page.textContent(card),/Dutch and Greek/);
    await page.tap('.editions[data-issue="12"]');
    assert.match(await page.textContent('#variants'),/original|restored/i);
    await page.tap('#dismiss');
    await page.tap(card);
    await waitReady(page);
    assert.equal(new URL(page.url()).searchParams.get('release'),'475');
    await leave(page);
    console.log('Repaired English issue 12, mixed speech notice, audio and return passed');
  }
  // Verify a fresh direct link starts without clicking a tile or a Play dialog.
  const link=await browser.newPage({locale:'en-GB'});
  watch(link);
  const url=new URL(address);
  url.search='?release=483&guest=1&debug=1';
  await link.goto(url.href);
  await waitReady(link);
  assert.equal(await link.locator('html').getAttribute('lang'),'nl');
  await leave(link);
  await link.goto(address.href+'#release=483');
  await waitReady(link);
  await leave(link);
  assert(requests.every(([m])=>m==='GET'||m==='HEAD'));
  assert.deepEqual(errors,[]);
  console.log('Both direct link forms, audio activation and return passed. No file pickers or uploads.');
} finally {await browser.close();}
