// Local development only. No raw intake archives, analysis paths or account data.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pipeline} from 'node:stream';
import {network} from './web/network.mjs';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const port=Number(process.env.PORT||process.argv[2]||8641);
const builds=path.join(root,'work/recomp');
// RUNTIME=dist/web/runtime serves a public build (docs/building.md).
const stage=process.env.RUNTIME?path.resolve(process.env.RUNTIME):process.env.STAGED==='1'?path.join(root,'work/release',JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version+(process.env.STAGED_WEB==='1'?'-web':''),'runtime'):null;
const net=network({cache:process.env.CACHE==='1',mbps:Number(process.env.MBPS||0),latencyMs:Number(process.env.LATENCY_MS||0)});
const allowed=stage?null:new Set(fs.readFileSync(path.join(root,'work/content/objects.txt'),'utf8').trim().split(/\s+/));
// Simulated request limit for the local test only (docs/hosting.md#request-limits).
// LIMIT=requests per LIMIT_WINDOW seconds (default 10), LIMIT_STATUS=429|503,
// LIMIT_RETRY_AFTER=seconds, date:seconds (HTTP date) or empty for none.
// LIMIT_CONTROL=1 adds /__limit/{stats,refuse,open,reset} on loopback.
const limit={max:Number(process.env.LIMIT||0),window:Number(process.env.LIMIT_WINDOW||10)*1000,
  status:Number(process.env.LIMIT_STATUS||429),retry:process.env.LIMIT_RETRY_AFTER??'',
  control:process.env.LIMIT_CONTROL==='1',refuseAll:false,hits:[],requests:0,refused:0,log:[]};
function limited(req,res,url){
  if(limit.control&&url.startsWith('/__limit/')){
    const action=url.slice(9);
    if(action==='refuse')limit.refuseAll=true;
    else if(action==='open')limit.refuseAll=false;
    else if(action==='reset'){limit.requests=0;limit.refused=0;limit.log=[];limit.hits=[];}
    else if(action!=='stats'){res.writeHead(404);res.end();return true;}
    res.setHeader('Content-Type','application/json');
    res.writeHead(200);
    res.end(JSON.stringify({requests:limit.requests,refused:limit.refused,refuseAll:limit.refuseAll,log:limit.log}));
    return true;
  }
  if(!limit.max&&!limit.refuseAll&&!limit.control)return false;
  const now=Date.now();
  limit.requests++;
  limit.hits=limit.hits.filter(t=>now-t<limit.window);
  const refuse=limit.refuseAll||(limit.max&&limit.hits.length>=limit.max);
  limit.log.push([now,url,req.headers.range||'',refuse?limit.status:0]);
  if(!refuse){limit.hits.push(now);return false;}
  limit.refused++;
  const r=limit.retry;
  if(r.startsWith('date:'))res.setHeader('Retry-After',new Date(now+Number(r.slice(5))*1000).toUTCString());
  else if(r)res.setHeader('Retry-After',r);
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.writeHead(limit.status);
  res.end('<!doctype html><title>Too many requests</title>');
  return true;
}
const types={json:'application/json',html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',wasm:'application/wasm',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2',otf:'font/otf',txt:'text/plain; charset=utf-8',ico:'image/x-icon'};
function compiled(){
  let list=[];
  for(const p of [builds,path.join(builds,'all')])if(fs.existsSync(p)){
    for(const dir of fs.readdirSync(p)){
      if(/^\d+$/.test(dir)&&fs.existsSync(path.join(p,dir,'game.meta.json'))) list.push(Number(dir));
    }
  }
  return [...new Set(list)].sort((a,b)=>a-b);
}
function getFile(url){
  if(url==='/')url='/index.html';
  if(!/^\/[A-Za-z0-9._/-]+$/.test(url)||url.split('/').slice(1).some(part=>!part||part.startsWith('.')))return;
  if(stage){
    if(/^\/(?:index\.html|(?:web|host|content|recomp)\/[A-Za-z0-9._/-]+)$/.test(url))return path.join(stage,url);
    return;
  }
  const object=/^\/objects\/([a-f0-9]{2})\/([a-f0-9]{64})$/.exec(url);
  if(object){
    const [,prefix,h]=object;
    if(h.startsWith(prefix)&&allowed.has(h))return path.join(root,'original-game-decompiled/inputs/objects',prefix,h);
    return;
  }
  if(/^\/content\/(?:[0-9]+|catalog)\.json$/.test(url))return path.join(root,'work',url);
  if(url.startsWith('/recomp/')&&/\.(?:wasm|bin|json|dat)$/.test(url)){
    if(url.endsWith('/report.json'))return;
    const relative=url.slice(8);
    const first=path.join(builds,'all',relative);
    return fs.existsSync(first)?first:path.join(builds,relative);
  }
  if(/^\/(?:index\.html|(?:web|host|content|recomp)\/[A-Za-z0-9._/-]+)$/.test(url))
    return path.join(root,'source',url);
}
const service=http.createServer((req,res)=>{
  if(process.env.PROFILE==='1'){
    const begin=Date.now();
    let bytes=0;
    const write=res.write.bind(res),end=res.end.bind(res);
    res.write=(data,...args)=>{if(data)bytes+=Buffer.byteLength(data);return write(data,...args);};
    res.end=(data,...args)=>{if(data && typeof data!=='function')bytes+=Buffer.byteLength(data);return end(data,...args);};
    res.once('close',()=>console.log(JSON.stringify({url:req.url.split('?')[0],begin,end:Date.now(),bytes,
      status:res.statusCode,encoding:res.getHeader('Content-Encoding')||'identity',aborted:!res.writableFinished})));
  }
  if(net.latency)setTimeout(()=>{if(!res.destroyed)serve(req,res);},net.latency);
  else serve(req,res);
});
function serve(req,res){
  function finish(code,body=''){res.writeHead(code);res.end(body);}
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  if(!['GET','HEAD'].includes(req.method))return finish(405);
  if(!['localhost','127.0.0.1'].includes((req.headers.host||'').split(':')[0]))return finish(403);
  let url;
  try {url=decodeURIComponent(req.url.split('?')[0]);} catch{return finish(400);}
  if(limited(req,res,url))return;
  if(url==='/dev.json'){
    res.setHeader('Content-Type','application/json');
    return finish(200,JSON.stringify(stage?{}:{objectBase:'/objects/',compiled:compiled()}));
  }
  const file=getFile(url);
  const info=file&&fs.lstatSync(file,{throwIfNoEntry:false});
  if(!info?.isFile())return finish(404);
  const size=info.size;
  if(net.revalidated?.(req,res,url,info))return finish(304);
  let start=0,end=size-1;
  // NO_RANGES=1 imitates a host without range support (local test only).
  const range=process.env.NO_RANGES==='1'?null:req.headers.range;
  res.setHeader('Accept-Ranges','bytes');
  if(range){
    const match=/^bytes=(\d*)-(\d*)$/i.exec(range);
    if(match&&match[1]){start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
    else if(match&&match[2])start=Math.max(0,size-Number(match[2]));
    else start=size;
    if(start>end||start>=size||!Number.isSafeInteger(start)){
      res.setHeader('Content-Range','bytes */'+size);
      return finish(416);
    }
    res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`);
  }
  res.setHeader('Content-Type',types[path.extname(file).slice(1)]||'application/octet-stream');
  const filters=net.channels(req,res,url,end-start+1);
  res.writeHead(range?206:200);
  if(req.method==='HEAD'||!size)return res.end();
  pipeline(fs.createReadStream(file,{start,end}),...filters,res,()=>{});
}
service.listen(port,'127.0.0.1',()=>console.log('Local collection on http://127.0.0.1:'+port+'/'));
