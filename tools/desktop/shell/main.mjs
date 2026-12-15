// Desktop edition of the same offline media-import client as the web release.
// The renderer has no Node bridge, shell access, or access to a local web server.
import { app, BrowserWindow, Menu, dialog, protocol, session } from 'electron';
import { mkdirSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { extname, isAbsolute, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const title = 'Learning Land';
const scheme = 'learningland';
const home = scheme+'://game/';
const root = join(process.resourcesPath,'runtime');
const release = process.argv.find(arg=>/^--release=\d{1,4}$/.test(arg));
const target = home + (release ? '?' + release.slice(2) : '');
const mime = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.json':'application/json','.css':'text/css; charset=utf-8','.svg':'image/svg+xml',
  '.txt':'text/plain; charset=utf-8','.otf':'font/otf','.wasm':'application/wasm',
  '.bin':'application/octet-stream',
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
protocol.registerSchemesAsPrivileged([{ scheme, privileges:{
  standard:true,secure:true,supportFetchAPI:true,stream:true,corsEnabled:true,
}}]);
app.setName(title);
const profile = process.env.LEARNING_LAND_USER_DATA || join(app.getPath('appData'),title);
if (!isAbsolute(profile)) throw Error('Expected an absolute profile directory');
mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);
app.setPath('sessionData',profile);

async function serve(request) {
  const url = new URL(request.url);
  const name = url.pathname==='/' ? 'index.html' : url.pathname.slice(1);
  const type = mime[extname(name)];
  if (url.protocol!==scheme+':' || url.host!=='game' || url.username || url.password ||
      !['GET','HEAD'].includes(request.method) || !type ||
      !name.split('/').every(part=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(part))) {
    return new Response(null,{status:403});
  }
  try {
    const file=await realpath(join(root,name));
    const rel=relative(await realpath(root),file);
    if (rel.startsWith('..') || isAbsolute(rel)) return new Response(null,{status:403});
    const data=await readFile(file);
    return new Response(request.method==='HEAD'?null:data,{
      headers:{...headers,'Content-Type':type,'Content-Length':String(data.byteLength)},
    });
  } catch { return new Response(null,{status:404}); }
}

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
  ses.setPermissionRequestHandler((_contents,_permission,done)=>done(false));
  ses.setPermissionCheckHandler(()=>false);
  protocol.handle(scheme,serve);
  const window = new BrowserWindow({
    title, width:1120,height:800,minWidth:480,minHeight:400,show:false,
    icon:join(process.resourcesPath,'icon.png'),backgroundColor:'#66c4f4',
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,
      webSecurity:true,webviewTag:false,allowRunningInsecureContent:false},
  });
  const contents=window.webContents;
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
  handleClose(window);
  window.once('ready-to-show',()=>window.show());
  await window.loadURL(target);
}
app.on('window-all-closed',()=>app.quit());
app.whenReady().then(start).catch(error=>{dialog.showErrorBox(title,error.message);app.exit(1);});
