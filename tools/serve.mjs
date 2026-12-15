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
const stage=process.env.STAGED==='1'?path.join(root,'work/release',JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version+(process.env.STAGED_WEB==='1'?'-web':''),'runtime'):null;
const net=network({cache:process.env.CACHE==='1',mbps:Number(process.env.MBPS||0),latencyMs:Number(process.env.LATENCY_MS||0)});
const allowed=stage?null:new Set(fs.readFileSync(path.join(root,'work/content/objects.txt'),'utf8').trim().split(/\s+/));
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
  const range=req.headers.range;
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
