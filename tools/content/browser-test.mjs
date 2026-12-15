// Run isolated Chrome against a loopback test fixture. --fonts invokes MFONT
// through the recompiled loader. No game entry point or original x86 runs.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readProfile } from '../../source/content/node.js';

const xcursor = process.argv.includes('--xcursor');
const staged = xcursor || process.argv.includes('--staged');
const fonts = staged || process.argv.includes('--fonts');
const version = JSON.parse(readFileSync('package.json')).version;
const source = staged ? 'work/release/' + version + '/runtime' : 'source';
const compiled = staged ? source + '/recomp/' : 'work/recomp/all/';
const page = `<!doctype html><meta charset="utf-8"><title>Local media test</title>
<script type="module">
import {prepareMedia} from '/content/import-check.js';
function finish(report) {
  return fetch('/done', { method:'POST', body:JSON.stringify(report) });
}
try {
  const full = await fetch('/profile').then(r=>r.json());
  const file = full.files.find(f=>f.path===full.player);
  const bytes = await fetch('/original').then(r=>r.blob());
  const files=[file], sources=[new File([bytes], file.path.slice(3))];
  if (${staged}) {
    for (const extra of full.files.filter(f=>/\\\\(mfont\.u32|ll_fonts\.fdf)$/i.test(f.path))) {
      files.push(extra);
      const blob=await fetch('/import/'+extra.sha256).then(r=>r.blob());
      sources.push(new File([blob],extra.path.slice(3)));
    }
  }
  const small = {...full,files,bytes:files.reduce((n,f)=>n+f.size,0)};
  const media = await prepareMedia(small,sources);
  const worker = new Worker('/worker.js',{type:'module'});
  worker.onmessage = event => finish(event.data);
  worker.onerror = event => finish({error:event.message});
  worker.postMessage({media,small,full});
} catch(error) {finish({error:String(error)})}
</script>`;

const worker = `
import {prepareBrowserRelease} from '/content/browser.js';
import {Vfs} from '/host/vfs.js';
const assert=(ok,n)=>{ if(!ok)throw new Error(n) };
async function run({media,small,full}) {
  const profile = small;
  const path = profile.savePaths[0];
  const store = async (guest,has,write) => {
    const vfs = new Vfs();
    const mount = (await prepareBrowserRelease(profile,{media,guest}))(vfs);
    assert(!mount.stats().requests,'mount must be lazy');
    const data=new Uint8Array(4);
    vfs.read(vfs.stat(profile.player),0x161400,4,data);
    assert(String.fromCharCode(...data)==='PCRS','bad Blob range');
    assert(!!vfs.stat(path)===has,'wrong save namespace');
    if(has) assert(vfs.stat(path).data[0]===0x54,'bad save content');
    if(write) {
      vfs.create(path);
      vfs.write(vfs.stat(path),0,new Uint8Array([0x51]));
      vfs.flush(vfs.stat(path));
      vfs.write(vfs.stat(path),0,new Uint8Array([0x54]));
    }
    await mount.close();
    assert(mount.stats().cachedBytes===0,'close did not release blocks');
  };
  await store(false,false,true);
  await store(true,false,true);
  await store(true,false,false);
  await store(false,true,false);
  const first=new Vfs();
  const remote=(await prepareBrowserRelease(full,{guest:true,objectBase:'/objects/'}))(first);
  const data=new Uint8Array(4);
  first.read(first.stat(full.player),0x161400,4,data);
  assert(String.fromCharCode(...data)==='PCRS','bad XHR range');
  first.read(first.stat(full.player),0x161400,4,data);
  assert(remote.stats().requests===1,'repeat request missed the block cache');
  const stats=remote.stats();
  await remote.close();
  const report = {blob:true,sha256:true,saves:true,guest:true,range:true,cache:true,stats};
  if (${fonts}) {
    const {createGame} = await import('/host/runtime.js');
    const {probeFonts,probePlatform} = await import('/probe.mjs');
    const {restoreModule} = await import('/content/restore.js');
    const meta = await fetch('/meta').then(r=>r.json());
    assert(!!meta.localData===${staged},'Incorrect staging mode');
    const main = meta.modules[0];
    function readModule(path) {
      const req = new XMLHttpRequest();
      req.open('GET','/recomp/' + path,false);
      req.responseType = 'arraybuffer';
      req.send();
      assert(req.status===200,'Missing compiled file ' + path);
      return restoreModule(meta,media,path,new Uint8Array(req.response));
    }
    const game = await createGame({
      wasm:await WebAssembly.compile(readModule(main.wasm)), meta, codeMap:readModule(main.codeMap),
      platform:probePlatform(), options:{readModule},
      mount:meta.localData ? await prepareBrowserRelease(small,{guest:true,media}) :
        await prepareBrowserRelease(full,{guest:true,objectBase:'/objects/'}),
    });
    try { report.fonts=probeFonts(game); } finally { await game.drives.close(); }
    report.localData=!!meta.localData;
    if (${xcursor}) {
      const {mod,hash,profile}=await fetch('/cursor.json').then(r=>r.json());
      const {prepareMedia}=await import('/content/import-check.js');
      const packed=await fetch('/cursor-input').then(r=>r.blob());
      const staged=await fetch('/cursor-wasm').then(r=>r.arrayBuffer());
      const digest=async input=>{
        const out=new Uint8Array(await crypto.subtle.digest('SHA-256',input));
        return Array.from(out,n=>n.toString(16).padStart(2,'0')).join('');
      };
      assert(await digest(await packed.arrayBuffer())===mod.sha256,'Wrong packed XCursor');
      const meta159={modules:[mod],localData:1};
      const data=await fetch('/cursor-player').then(r=>r.blob());
      const files=profile.files.map(file=>{
        const blob=file.sha256===mod.sha256?packed:data;
        const entry=new File([blob],file.path.split('\\\\').at(-1));
        Object.defineProperty(entry,'webkitRelativePath',{value:file.path.slice(3)});
        return entry;
      });
      const local=await prepareMedia(profile,files);
      assert(local.entries.get(mod.expandedSha256)?.size===99840,'Expanded XCursor missing');
      const restored=restoreModule(meta159,local,mod.wasm,new Uint8Array(staged));
      assert(await digest(restored)===hash && WebAssembly.validate(restored),'XCursor reconstruction mismatch');
      report.xcursor={id:159,bytes:restored.byteLength,sha256:hash};
    }
  }
  return report;
}
onmessage = e => run(e.data).then(postMessage.bind(self),error=>postMessage({error:String(error),stack:error.stack}));
`;

const profile = staged ? readProfile(483,source+'/content') : readProfile(483);
const exe = profile.files.find(f => f.path === profile.player);
const object = 'original-game-decompiled/inputs/objects/' + exe.object;
const resources = new Set(['/content/browser.js', '/content/mount.js', '/content/disc.js', '/host/vfs.js']);
const files = new Map([['/objects/' + exe.object, exe]]);
const binaries = new Map();
let cursor;
if (xcursor) {
  const {modules}=JSON.parse(readFileSync(compiled+'159/game.meta.json'));
  const mod=modules.find(m=>m.expandedSha256);
  const digest=mod.sha256;
  const raw='original-game-decompiled/inputs/objects/'+digest.slice(0,2)+'/'+digest;
  const hash=createHash('sha256').update(readFileSync('work/recomp/all/'+mod.wasm)).digest('hex');
  const profile=readProfile(159,source+'/content');
  profile.files=profile.files.filter(f=>f.sha256===mod.sha256 || f.path===profile.player);
  profile.bytes=profile.files.reduce((sum,f)=>sum+f.size,0);
  cursor={mod,hash,profile};
  const player=profile.files.find(f=>f.path===profile.player);
  binaries.set('/cursor-player','original-game-decompiled/inputs/objects/'+player.object);
  binaries.set('/cursor-input',raw);
  binaries.set('/cursor-wasm',compiled+mod.wasm);
}
if (fonts) {
  const fdf = profile.files.find(f=>/\\ll_fonts\.fdf$/i.test(f.path));
  files.set('/objects/' + fdf.object, fdf);
  if (staged) {
    for (const file of [fdf, profile.files.find(f=>/\\mfont\.u32$/i.test(f.path))])
      binaries.set('/import/'+file.sha256,'original-game-decompiled/inputs/objects/'+file.object);
  }
  const meta = compiled + '483/game.meta.json';
  binaries.set('/meta', meta);
  const { modules } = JSON.parse(readFileSync(meta));
  for (const mod of [modules[0], modules.find(m=>/^mfont\.u32$/i.test(m.file))]) {
    for (const path of [mod.wasm,mod.codeMap,mod.patch].filter(Boolean)) binaries.set('/recomp/'+path,compiled+path);
  }
}
let resolve;
const report = new Promise(done => { resolve = done; });
const server = createServer((req, res) => {
  const send = (type, data) => { res.writeHead(200, { 'Content-Type': type }); res.end(data); };
  if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end();
  if (req.url === '/') return send('text/html', page);
  if (cursor && req.url === '/cursor.json') return send('application/json',JSON.stringify(cursor));
  if (resources.has(req.url) || (fonts && /^\/(host|content|recomp)\/[a-z0-9-]+\.js$/.test(req.url))) {
    return send('text/javascript', readFileSync(source + req.url));
  }
  if (fonts && req.url === '/probe.mjs') return send('text/javascript', readFileSync('tools/content/font-probe.mjs'));
  if (binaries.has(req.url)) return createReadStream(binaries.get(req.url)).pipe(res);
  if (req.url === '/worker.js') return send('text/javascript', worker);
  if (req.url === '/profile') return send('application/json', JSON.stringify(profile));
  if (req.url === '/original') return createReadStream(object).pipe(res);
  if (files.has(req.url)) {
    const file = files.get(req.url);
    const match = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    if (!match) return res.writeHead(416).end();
    const [, start, end] = match.map(Number);
    res.writeHead(206, { 'Content-Range': 'bytes ' + start + '-' + end + '/' + file.size,
                        'Content-Length': end + 1 - start });
    return createReadStream('original-game-decompiled/inputs/objects/'+file.object, { start, end }).pipe(res);
  }
  if (req.method === 'POST' && req.url === '/done') {
    let text = '';
    req.on('data', chunk => { text += chunk; });
    req.on('end', () => { res.end(); resolve(JSON.parse(text)); });
    return;
  }
  res.writeHead(404).end();
});
const dir = mkdtempSync(process.cwd() + '/work/content/test-chrome-');
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const processChrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
  '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-sync',
  '--disable-background-networking', '--user-data-dir=' + dir,
  'http://127.0.0.1:' + server.address().port + '/'
], { stdio:'ignore' });
const exited = once(processChrome, 'exit');
const timer = setTimeout(() => resolve({error:'Chrome test timed out'}), 45000);
try {
  const result = await Promise.race([report, exited.then(() => ({ error: 'Chrome exited early' }))]);
  if (result.error) throw new Error(result.error + '\n' + (result.stack || ''));
  console.log(result);
  writeFileSync(staged ? 'work/content/staged-checks.json' : 'work/content/browser-checks.json',
                JSON.stringify(result, null, 2) + '\n');
} finally {
  clearTimeout(timer);
  server.close();
  processChrome.kill();
  await exited;
  rmSync(dir, {recursive:true,force:true,maxRetries:3});
}
