// Use only the public controls of the player. No player instrumentation, no physical print jobs.
// LEARNING_LAND_URL points at the staged web or desktop layout on loopback.
import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const address=new URL(process.env.LEARNING_LAND_URL||'http://127.0.0.1:8656/');
const local=['127.0.0.1','localhost','[::1]'].includes(address.hostname);
assert(local || address.href==='https://games.nostalgiarealm.com/leertlekkerzelf/');
const args=process.argv.slice(2);
const dest=process.env.PRINT_RESULTS||'work/printing/web';
const catalog=await (await fetch(new URL('content/catalog.json',address))).json();
assert(catalog.bundled&&catalog.releases.length===541);
const ids=args.length?args.map(Number):catalog.releases.map(r=>r.id);
const workers=Math.min(ids.length,local?Math.min(8,Number(process.env.PRINT_JOBS||4)):1);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
fs.mkdirSync(dest,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME});
const common=await browser.newContext({locale:'en-GB',hasTouch:true,viewport:{width:800,height:480},acceptDownloads:true});
const detailed=new Set([483,540,351,313,107,475,381,...Object.values(Object.fromEntries(catalog.releases.map(r=>[r.language,r.id])))]);
async function check(id) {
  const page=await common.newPage(),errors=[];
  const row=catalog.releases[id];
  const proof=join(dest,String(id));
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('filechooser',()=>errors.push('Unexpected file chooser'));
  const ready=async()=>{
    await page.waitForSelector('#print:enabled',{timeout:45000});
    if(await page.isVisible('#unlock')) await page.tap('#unlock');
    await page.waitForFunction(()=>{
      const c=document.querySelector('#screen'),ctx=c.getContext('2d');
      const p=ctx.getImageData(0,0,c.width,c.height).data;
      const view=new Uint32Array(p.buffer);
      for(let i=15;i<view.length;i+=263)if(view[i]!==view[0]&&view[i]!==0xff000000)return true;
      return false;
    },null,{timeout:30000,polling:150});
  };
  try{
    await page.goto(address.href+'?release='+id+'&guest=1',{waitUntil:'domcontentloaded'});
    // A cut between intro frames can leave a completely black scene between
    // the readiness check and the toolbar tap. Only sample a visible frame.
    for(let i=0;i<5;i++){
      await ready();
      await page.tap('#print');
      await page.waitForSelector('#printPreview[open]',{timeout:10000});
      const visible=await page.evaluate(()=>{
        const c=document.querySelector('#printPages canvas');
        const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        const v=new Uint32Array(p.buffer);
        for(let i=1;i<v.length;i+=7)if(v[i]!==v[0])return true;
        return false;
      });
      if(visible||i===4)break;
      await page.tap('#closePrint');
      await page.waitForTimeout(500);
    }
    const result=await page.evaluate(async()=>{
      const c=document.querySelector('#printPages canvas'),{width,height}=c;
      const p=c.getContext('2d').getImageData(0,0,width,height).data;
      const rgb=new Uint8Array(width*height*3);
      let colors=new Set();
      for(let i=0,k=0;i<p.length;i+=4){
        rgb[k++]=p[i];rgb[k++]=p[i+1];rgb[k++]=p[i+2];
        if(colors.size<256)colors.add((p[i]<<16)+(p[i+1]<<8)+p[i+2]);
      }
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',rgb));
      return {width,height,colors:colors.size,rgb:Array.from(digest,x=>x.toString(16).padStart(2,'0')).join(''),
        language:document.documentElement.lang,action:document.getElementById('sendPrint').textContent};
    });
    assert.equal(result.language,row.language);
    assert(result.action&&result.colors>=2);
    assert.equal(result.width,row.language==='ru'?1024:640);
    assert.equal(result.height,row.language==='ru'?768:480);
    const incoming=page.waitForEvent('download',{timeout:10000});
    await page.tap('#savePdf');
    const pdf=await incoming;
    assert.equal(await pdf.failure(),null);
    const filename=pdf.suggestedFilename();
    assert.equal(filename,'Learning-Land-'+row.language+'-'+row.issue+'.pdf');
    const data=fs.readFileSync(await pdf.path());
    const mark=data.indexOf(Buffer.from('stream\n')),head=data.subarray(0,mark).toString('latin1');
    assert(head.startsWith('%PDF-1.4')&&head.includes('/Count 1 ')&&head.includes('/MediaBox [0 0 842 595]'));
    assert(head.includes('/Width '+result.width+' /Height '+result.height));
    const length=Number(head.match(/\/Length (\d+)/)[1]);
    const bytes=data.subarray(mark+7,mark+7+length);
    assert.equal(hash(head.includes('FlateDecode')?inflateSync(bytes):bytes),result.rgb);
    await pdf.delete();
    if(detailed.has(id)||ids.length===1){
      fs.writeFileSync(proof+'.pdf',data);
      await page.screenshot({path:proof+'.png'});
      await page.pdf({path:proof+'-paper.pdf',preferCSSPageSize:true,printBackground:true});
    }
    await page.tap('#closePrint');
    assert.equal(await page.locator('#printPages canvas,#proofs canvas').count(),0);
    assert.equal(await page.locator('#printPreview[open]').count(),0);
    if(detailed.has(id)){
      await page.keyboard.press('Control+p');
      await page.waitForSelector('#printPreview[open]');
      await page.keyboard.press('Escape');
      await page.waitForSelector('#printPreview',{state:'hidden'});
    }
    assert.deepEqual(errors,[]);
    const check={id,issue:row.issue,...result,filename,pdf:hash(data),bytes:data.length};
    fs.writeFileSync(proof+'.json',JSON.stringify(check)+'\n');return check;
  }catch(e){
    await page.screenshot({path:proof+'-failure.png'}).catch(()=>{});
    console.log('Failure',id,e.message,errors);
    throw e;
  }finally{await page.close();}
}
let cursor=0,count=0;
const final=[],failed=[];
try{
  async function next(){
    while(cursor<ids.length){
      const id=ids[cursor++];
      let result;
      for(let i=0;i<2&&!result;i++){try{result=await check(id);}catch(e){if(i)failed.push(id);}}
      if(result){final.push(result);count++;if(ids.length<20||count%20===0)console.log(count,'of',ids.length,'last',result.id,result.language,result.colors);}
    }
  }
  await Promise.all(Array.from({length:workers},next));
  const summary={version:catalog.version,browser:browser.version(),passed:count,failed,results:final.sort((a,b)=>a.id-b.id)};
  fs.writeFileSync(join(dest,'results.json'),JSON.stringify(summary,null,2)+'\n');
  console.log('Print tests',count,'passed, failures',failed);
  assert.equal(count,ids.length);
}finally{await browser.close();}
