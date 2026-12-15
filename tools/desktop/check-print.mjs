// No print service or native dialogs. All paths are scoped to a test directory.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { printHandler } from './shell/main.mjs';

const root=resolve('work/printing/desktop');
await mkdir(root,{recursive:true});
const dir=await mkdtemp(join(root,'checks-'));
try {
  const page=Buffer.from('%PDF-1.7\n% Testing desktop transfer\n%%EOF\n');
  let printers=[],result='cancelled',selected=null;
  const calls=[];
  const mainFrame={url:'learningland://game/?release=483'};
  const contents={mainFrame,
    getPrintersAsync:async()=>printers===null ? Promise.reject(Error()) : printers,
    print(options,callback){
      calls.push({type:'print',options});
      callback(result==='printed',result==='cancelled'?'Print job canceled':'Printer failed');
    },
  };
  const window={webContents:contents,isDestroyed:()=>false};
  const event={sender:contents,senderFrame:mainFrame};
  const dialog={async showSaveDialog(owner,options){
    assert.equal(owner,window);
    calls.push({type:'pdf',options});
    return selected ? {canceled:false,filePath:selected}:{canceled:true};
  }};
  const handle=printHandler(window,dialog);
  const send=(kind,data=page,name='Test.pdf',wide=false)=>handle(event,kind,data,name,wide);
  const error={status:'error'};
  assert.deepEqual(await handle({...event,sender:{}},'pdf',page),error);
  assert.deepEqual(await handle({...event,senderFrame:{url:mainFrame.url}},'pdf',page),error);
  mainFrame.url='https://invalid.invalid/';
  assert.deepEqual(await send('pdf'),error);
  mainFrame.url='learningland://game/';
  assert.deepEqual(await send('pdf',Buffer.from('bad')),error);
  assert.deepEqual(await send('pdf',Buffer.from('%PDF-1.7\nincomplete')),error);
  assert.deepEqual(await send('other'),error);
  assert.equal(calls.length,0);

  assert.deepEqual(await send('pdf',page,'../folder\\name.pdf'),{status:'cancelled'});
  assert(!/[\\/]/.test(calls.at(-1).options.defaultPath));
  assert.deepEqual(await readdir(dir),[]);
  selected=join(dir,'worksheet.pdf');
  const bytes=new Uint8Array(page);
  assert.deepEqual(await send('print',bytes.buffer,'NUL.pdf'),{status:'saved'});
  assert.equal(calls.at(-1).options.defaultPath,'Learning-Land.pdf');
  assert.deepEqual(await readFile(selected),page);

  printers=null; // no spooler
  selected=join(dir,'χωρίς εκτυπωτή');
  assert.deepEqual(await send('print',bytes),{status:'saved'});
  assert.deepEqual(await readFile(selected+'.pdf'),page);
  assert.deepEqual(await send('pdf',bytes),error); // suffix added without an overwrite prompt
  assert.deepEqual(await readFile(selected+'.pdf'),page);
  printers=[{name:'Dialog only'}];
  result='printed';
  assert.deepEqual(await send('print',page,'File.pdf',true),{status:'printed'});
  assert.deepEqual(calls.at(-1),{type:'print',options:{silent:false,printBackground:true,landscape:true}});
  result='cancelled';
  assert.deepEqual(await send('print'),{status:'cancelled'});
  assert.equal(calls.at(-1).options.landscape,false);
  result='failed';
  assert.deepEqual(await send('print'),error);
  selected=join(dir,'worksheet.pdf');
  assert.deepEqual(await send('pdf',bytes),{status:'saved'});
  assert.equal(calls.at(-1).type,'pdf');
  assert.deepEqual(await readFile(selected),page);
  assert.equal((await readdir(dir)).length,2);
  const slow=send('print');
  assert.deepEqual(await send('pdf'),error);
  await slow;
  console.log('Desktop output checks passed. Cancellation, byte identity, dialog-only printing, no-printer fallback and origin checks.');
} finally {await rm(dir,{recursive:true,force:true});}
