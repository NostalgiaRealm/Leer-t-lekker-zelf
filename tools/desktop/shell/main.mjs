// Self-contained desktop edition. Media stream from the installed application.
// The renderer has no shell access. A sandboxed preload exposes only print and save PDF.
import { mkdirSync } from 'node:fs';
import { open, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { dirname, extname, isAbsolute, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const title = 'Learning Land';
const scheme = 'learningland';
const home = scheme+'://game/';
const release = process.argv.find(arg=>/^--release=\d{1,4}$/.test(arg));
const target = home + (release ? '?' + release.slice(2) : '');
const mime = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.json':'application/json','.css':'text/css; charset=utf-8','.svg':'image/svg+xml',
  '.txt':'text/plain; charset=utf-8','.otf':'font/otf','.wasm':'application/wasm',
  '.bin':'application/octet-stream','.llp':'application/octet-stream',
};
const headers = {
  'Cross-Origin-Opener-Policy':'same-origin',
  'Cross-Origin-Embedder-Policy':'require-corp',
  'Cross-Origin-Resource-Policy':'same-origin',
  'X-Content-Type-Options':'nosniff',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; " +
    "worker-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; " +
    "style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src blob:; base-uri 'none'",
};
// A single request addresses one run of a single pack. Keep offsets as
// JavaScript safe integers throughout, including ranges above 2 GiB.
function bytesRange(header,size) {
  const match=/^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || !size || (!match[1] && !match[2])) return null;
  let start=Number(match[1]),end=match[2]?Number(match[2]):size-1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  if (!match[1]) {start=Math.max(0,size-end);end=size-1;}
  if (start>end || start>=size) return null;
  return [start,Math.min(end,size-1)];
}

export async function desktopResponse(root,request) {
  const url = new URL(request.url);
  const name = url.pathname==='/' ? 'index.html' : url.pathname.slice(1);
  const extension = extname(name), type=mime[extension];
  if (url.protocol!==scheme+':' || url.host!=='game' || url.username || url.password ||
      !['GET','HEAD'].includes(request.method) || !type ||
      (extension==='.llp' && !/^content\/(?:packs\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*\.llp$/.test(name)) ||
      !name.split('/').every(part=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(part))) {
    return new Response(null,{status:403});
  }
  let handle;
  try {
    const file=await realpath(join(root,name));
    const rel=relative(await realpath(root),file);
    if (rel.startsWith('..') || isAbsolute(rel)) return new Response(null,{status:403});
    handle=await open(file,'r');
    const info=await handle.stat();
    if (!info.isFile() || !Number.isSafeInteger(info.size)) return new Response(null,{status:404});
    const {size}=info;
    const h={...headers,'Content-Type':type,'Accept-Ranges':'bytes','Cache-Control':'no-store'};
    const range=request.headers.get('Range');
    const spans=range===null?[0,size-1]:bytesRange(range,size);
    if (!spans) return new Response(null,{status:416,headers:{...h,'Content-Range':'bytes */'+size}});
    const [start,end]=spans, length=end-start+1;
    if (range!==null) h['Content-Range']='bytes '+start+'-'+end+'/'+size;
    h['Content-Length']=String(length);
    const options={status:range===null?200:206,headers:h};
    if (request.method==='HEAD' || !length) return new Response(null,options);
    if (length<=1024*1024) {
      // Synchronous game-worker reads are typically one 128 KiB block.
      const bytes=Buffer.alloc(length);
      let pos=0;
      while (pos<length) {
        const {bytesRead}=await handle.read(bytes,pos,length-pos,start+pos);
        if (!bytesRead) throw Error('Short application resource');
        pos+=bytesRead;
      }
      return new Response(bytes,options);
    }
    const stream=handle.createReadStream({start,end,autoClose:true,highWaterMark:128*1024});
    handle=null;
    return new Response(Readable.toWeb(stream,{strategy:{highWaterMark:2}}),options);
  } catch { return new Response(null,{status:404}); }
  finally {await handle?.close();}
}

// The renderer may suggest a name. Only an OS dialog can select the output path.
function suggestedPdf(name) {
  const clean=typeof name==='string' ? name
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g,'-')
    .replace(/\.pdf$/i,'').replace(/^\s*[. ]+|[. ]+$/g,'').trim() : '';
  return (clean && !/^(?:con|nul|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(clean)
    ? Array.from(clean).slice(0,64).join('') : 'Learning-Land')+'.pdf';
}

async function savePdf(window,dialog,pdf,filename) {
  const {canceled,filePath}=await dialog.showSaveDialog(window,{
    defaultPath:suggestedPdf(filename),
    filters:[{name:'PDF',extensions:['pdf']}],
    properties:['showOverwriteConfirmation','createDirectory'],
  });
  if (canceled || !filePath) return 'cancelled';
  if (!isAbsolute(filePath)) return 'error';
  if (!/\.pdf$/i.test(filePath)) {
    // When the platform omits the extension the resulting pathname has not
    // appeared in an overwrite prompt. Never replace an existing file here.
    await writeFile(filePath+'.pdf',pdf,{flag:'wx',mode:0o600});
  } else {
    const temp=join(dirname(filePath),'.learning-land-'+randomUUID()+'.tmp');
    try {
      await writeFile(temp,pdf,{flag:'wx',mode:0o600});
      await rename(temp,filePath);
    } finally {await unlink(temp).catch(()=>{});}
  }
  return 'saved';
}

// Deny every permission except fullscreen. Electron routes the toolbar's
// requestFullscreen() through the permission handler, and a blanket denial left
// that button without effect in every desktop package up to 1.1.5 (F11 worked).
export const allowPermission = permission => permission==='fullscreen';

// Wine sets both variables for the programs it starts; Windows itself never does.
export const underWine = (platform=process.platform,env=process.env) =>
  platform==='win32' && !!env.WINELOADER && !!env.WINECONFIGDIR;

export function printHandler(window,dialog) {
  const contents=window.webContents;
  let busy=false;
  return async (event,kind,data,filename,landscape=false) => {
    try {
      if (busy || window.isDestroyed() || event.sender!==contents ||
          !event.senderFrame || event.senderFrame!==contents.mainFrame ||
          !event.senderFrame.url.startsWith(home) || !['print','pdf'].includes(kind))
        return {status:'error'};
      if (!(data instanceof Uint8Array || data instanceof ArrayBuffer) ||
          data.byteLength<12 || data.byteLength>256*1024*1024) return {status:'error'};
      const pdf=data instanceof ArrayBuffer ? Buffer.from(data)
        : Buffer.from(data.buffer,data.byteOffset,data.byteLength);
      if (pdf.toString('ascii',0,5)!=='%PDF-' ||
          !pdf.subarray(-1024).toString('ascii').trimEnd().endsWith('%%EOF'))
        return {status:'error'};
      busy=true;
      try {
        if (kind==='print') {
          // A missing spooler or a machine without configured printers must
          // still be able to keep the very same worksheet as a PDF.
          const printers=await Promise.race([
            Promise.resolve().then(()=>contents.getPrintersAsync()).catch(()=>[]),
            delay(5000,[],{ref:false}),
          ]);
          if (printers.length) {
            const status=await new Promise(resolve=>{
              contents.print({silent:false,printBackground:true,landscape:landscape===true},
                (ok,reason)=>resolve(ok?'printed':/cancel/i.test(reason)?'cancelled':'error'));
            });
            return {status};
          }
        }
        return {status:await savePdf(window,dialog,pdf,filename)};
      } finally {busy=false;}
    } catch {return {status:'error'};}
  };
}


if (process.versions.electron) {
const {app, BrowserWindow, Menu, dialog, protocol, session, ipcMain}=await import('electron');
const root=join(process.resourcesPath,'runtime');
protocol.registerSchemesAsPrivileged([{ scheme, privileges:{
  standard:true,secure:true,supportFetchAPI:true,stream:true,corsEnabled:true,
}}]);
app.setName(title);
const profile = process.env.LEARNING_LAND_USER_DATA || join(app.getPath('appData'),title);
if (!isAbsolute(profile)) throw Error('Expected an absolute profile directory');
mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);
app.setPath('sessionData',profile);

function handleClose(window) {
  let final=false, pending=false;
  async function close() {
    const run = script => Promise.race([
      window.webContents.executeJavaScript(script,true),
      delay(2500,null,{ref:false}).then(()=>{throw Error('Application response timeout');}),
    ]);
    const finish = ()=>{
      final=true;
      session.defaultSession.flushStorageData();
      window.close();
    };
    try {
      await run("window.dispatchEvent(new Event('learningland-close'))");
      const deadline=Date.now()+15000;
      do {
        if (window.isDestroyed()) return;
        if (await run("document.getElementById('game')?.hidden ?? true")) {finish();return;}
        await delay(100);
      } while (Date.now()<deadline);
    } catch (error) { console.warn(error.message); }
    if (window.isDestroyed()) return;
    const answer=await dialog.showMessageBox(window,{
      type:'question',title,message:'The game is still closing.',
      detail:'Closing now could lose unsaved progress.',buttons:['Keep playing','Close now'],
      defaultId:0,cancelId:0,noLink:true,
    });
    if (answer.response===1) finish();
  }
  window.on('close',event=>{
    if (final) return;
    event.preventDefault();
    if (pending) return;
    pending=true;
    close().catch(console.error).finally(()=>{pending=false;});
  });
}

async function start() {
  const ses=session.defaultSession;
  ses.setPermissionRequestHandler((_contents,permission,done)=>done(allowPermission(permission)));
  ses.setPermissionCheckHandler((_contents,permission)=>allowPermission(permission));
  protocol.handle(scheme,request=>desktopResponse(root,request));
  const window = new BrowserWindow({
    title, width:1120,height:800,minWidth:480,minHeight:400,show:false,
    icon:join(process.resourcesPath,'icon.png'),backgroundColor:'#66c4f4',
    webPreferences:{preload:fileURLToPath(new URL('./preload.cjs',import.meta.url)),sandbox:true,contextIsolation:true,nodeIntegration:false,
      webSecurity:true,webviewTag:false,allowRunningInsecureContent:false},
  });
  const contents=window.webContents;
  ipcMain.handle('learning-land:output',printHandler(window,dialog));
  contents.setWindowOpenHandler(()=>({action:'deny'}));
  for (const event of ['will-navigate','will-redirect','will-attach-webview'])
    contents.on(event,e=>e.preventDefault());
  window.on('page-title-updated',e=>e.preventDefault());
  const mac=process.platform==='darwin';
  const actions=[{role:'togglefullscreen',accelerator:mac?'Control+Command+F':'F11'},
                 {label:'Quit',accelerator:mac?'Command+Q':'Alt+F4',click:()=>window.close()}];
  Menu.setApplicationMenu(Menu.buildFromTemplate([{label:title,submenu:[
    {role:'about'},{type:'separator'},...actions,
  ]}]));
  if (!mac) {window.setAutoHideMenuBar(true);window.setMenuBarVisibility(false);}
  // Under Wine, Chromium's output can keep showing a black window after a size or
  // fullscreen change until the page draws again (a still game screen does not), as
  // F11 already showed in 1.1.5. Repaint a few times after each change. Wine only:
  // both variables are set for programs started by Wine and never on Windows itself.
  if (underWine()) {
    const repaint=()=>{for (const ms of [50,250,750,1500,3000])
      setTimeout(()=>{if (!contents.isDestroyed()) contents.invalidate();},ms).unref();};
    for (const event of ['resize','enter-full-screen','leave-full-screen','enter-html-full-screen','leave-html-full-screen'])
      window.on(event,repaint);
  }
  handleClose(window);
  window.once('ready-to-show',()=>window.show());
  await window.loadURL(target);
}
app.on('window-all-closed',()=>app.quit());
app.whenReady().then(start).catch(error=>{dialog.showErrorBox(title,error.message);app.exit(1);});
}
