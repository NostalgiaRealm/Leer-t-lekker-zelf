// One gate for every game download on the page and in the game worker.
// A 429 or 503 from the server pauses all downloads together until the
// server's Retry-After (or a short backoff) has passed, then they continue.
// Desktop builds read files in-process and never see these statuses.
export const WAITS=[1,2,4,8,16,30];
export const CAP=60, ATTEMPTS=8;
const shared=typeof SharedArrayBuffer==='function' && globalThis.crossOriginIsolated!==false;
// [0] pause until (Unix ms), [1] retry generation set by the page after a failure.
let state=new BigInt64Array(shared?new SharedArrayBuffer(16):new ArrayBuffer(16));
let reporter=()=>{}, check=()=>{}, waited=0;
const sleeper=new Int32Array(new SharedArrayBuffer(4));

export const gateBuffer=()=>state.buffer;
export function joinGate(buffer) {if (buffer) state=new BigInt64Array(buffer);}
// report({state:'waiting'|'ok'|'failed', name, status, seconds})
export function onGate(fn) {reporter=fn||(()=>{});}
// Called while a synchronous read waits. It may throw to abandon the read.
export function checkGate(fn) {check=fn||(()=>{});}
// Time the calling context spent waiting for a refusing server.
export const waitedMs=()=>waited;
export function retryNow() {
  Atomics.store(state,0,0n);
  Atomics.add(state,1,1n);
  if (shared) Atomics.notify(state,1);
}
export const refused=status=>status===429||status===503;
export function retryAfter(value,attempt,now=Date.now()) {
  const text=String(value??'').trim();
  if (/^\d+$/.test(text)) return Math.min(CAP,Number(text));
  if (text) {
    const at=Date.parse(text);
    if (!Number.isNaN(at)) return Math.min(CAP,Math.max(0,(at-now)/1000));
  }
  return WAITS[Math.min(attempt,WAITS.length-1)];
}
export function pauseFor(seconds) {
  const until=BigInt(Math.ceil(Date.now()+seconds*1000));
  for (;;) {
    const current=Atomics.load(state,0);
    if (current>=until) return;
    if (Atomics.compareExchange(state,0,current,until)===current) return;
  }
}
const remaining=()=>Number(Atomics.load(state,0))-Date.now();
const label=url=>{
  try {return new URL(url,location.href).pathname.replace(/^.*?\/(content|recomp|web)\//,'$1/');}
  catch {return String(url);}
};
export class DownloadError extends Error {
  constructor(name,status) {
    super('Could not download '+name+' (HTTP '+(status||'network error')+')');
    this.file=name;this.status=status;
  }
}
async function settle(signal) {
  for (let left=remaining();left>0;left=remaining()) {
    if (signal?.aborted) throw signal.reason??new DOMException('Aborted','AbortError');
    await new Promise(resolve=>setTimeout(resolve,Math.min(left,1000)));
  }
}
// Asynchronous reads. quiet: give up after the first refusal without telling
// the player (optional prefetches that fall back to a normal read later).
export async function gatedFetch(url,init={},{name=label(url),tries=ATTEMPTS,quiet=false}={}) {
  const signal=init.signal;
  for (let attempt=0;;attempt++) {
    await settle(signal);
    let res=null,status=0;
    try {res=await fetch(url,init);status=res.status;}
    catch (err) {if (signal?.aborted || quiet) throw err;}
    if (res && !refused(status)) {
      if (attempt && !quiet) reporter({state:'ok',name});
      return res;
    }
    const seconds=res?retryAfter(res.headers.get('Retry-After'),attempt):WAITS[Math.min(attempt,WAITS.length-1)];
    try {await res?.body?.cancel();} catch { /* already closed */ }
    if (res) pauseFor(seconds);
    if (quiet || attempt+1>=tries) {
      if (!quiet) reporter({state:'failed',name,status});
      throw new DownloadError(name,status);
    }
    reporter({state:'waiting',name,status,seconds});
    if (!res) {
      const until=Date.now()+seconds*1000;
      while (Date.now()<until) {
        if (signal?.aborted) throw signal.reason;
        await new Promise(resolve=>setTimeout(resolve,Math.min(until-Date.now(),1000)));
      }
    }
  }
}
// A reader returns this when a good answer ended early.
export const SHORT=Symbol('short');
// A whole file, as read(response) makes of its body. A body that ends early
// waits like a refusal and is asked again past the browser's cache, which may
// have kept it. The browser reports nothing if the server announced no length.
export async function gatedBody(url,read,init={}) {
  const name=label(url);
  for (let attempt=0;;attempt++) {
    const res=await gatedFetch(url,attempt?{...init,cache:'reload'}:init,{name});
    if (!res.ok) throw Error(name+' HTTP '+res.status);
    let body=SHORT;
    try {body=await read(res);}
    catch (err) {if (init.signal?.aborted || !(err instanceof TypeError)) throw err;}
    if (body!==SHORT) {
      if (attempt) reporter({state:'ok',name});
      return body;
    }
    if (attempt+1>=ATTEMPTS) {
      reporter({state:'failed',name,status:res.status});
      throw new DownloadError(name,res.status);
    }
    const seconds=WAITS[Math.min(attempt,WAITS.length-1)];
    pauseFor(seconds);
    reporter({state:'waiting',name,status:res.status,seconds});
  }
}
// whole(bytes): false when part of a file of unknown length is missing.
export const readBytes=whole=>async res=>{
  const data=await res.arrayBuffer();
  if (!res.headers.get('Content-Encoding') && data.byteLength<Number(res.headers.get('Content-Length'))) return SHORT;
  return whole && !whole(new Uint8Array(data))?SHORT:data;
};
export async function readJson(res) {
  const text=await res.text();
  try {return JSON.parse(text);} catch {return SHORT;}
}
// Never compile while the program arrives (compileStreaming). Firefox gives no
// answer at all when it ends early.
export async function readProgram(res) {
  const data=await res.arrayBuffer();
  try {return await WebAssembly.compile(data);}
  catch (err) {if (err instanceof WebAssembly.CompileError) return SHORT;throw err;}
}
function block(ms) {
  const begin=performance.now();
  for (let left=ms;left>0;left=ms-(performance.now()-begin)) {
    check();
    Atomics.wait(sleeper,0,0,Math.min(left,250));
  }
  waited+=performance.now()-begin;
}
/**
 * The address for asking again after a short answer: a synchronous request cannot pass the cache in every browser
 * (WebKit and Firefox may hand back the short body they kept), another address does. Servers ignore the addition.
 */
const askAgain = (url) => `${url}${String(url).includes('?') ? '&' : '?'}retry=${Date.now().toString(36)}`;

// Synchronous reads in the game worker. accept(xhr) decides whether a
// non-refused response is usable. After the attempts run out the read waits
// for the player's Retry instead of failing, so the game keeps its progress.
export function gatedXhr(url,{setup,accept,name=label(url)}={}) {
  for (let attempt=0,again=false;;again=true) {
    const left=remaining();
    if (left>0) block(left);
    const xhr=new XMLHttpRequest();
    xhr.open('GET',again?askAgain(url):url,false);
    xhr.responseType='arraybuffer';
    setup?.(xhr);
    let status=0;
    try {xhr.send();status=xhr.status;} catch { /* network error */ }
    if (status && !refused(status)) {
      if (attempt) reporter({state:'ok',name});
      if (!accept || accept(xhr)) return xhr;
    }
    attempt++;
    if (attempt>=ATTEMPTS) {
      reporter({state:'failed',name,status});
      const generation=Atomics.load(state,1);
      const begin=performance.now();
      while (Atomics.load(state,1)===generation) {
        check();
        Atomics.wait(state,1,generation,250);
      }
      waited+=performance.now()-begin;
      attempt=0;
      continue;
    }
    const seconds=refused(status)?retryAfter(xhr.getResponseHeader('Retry-After'),attempt-1):WAITS[Math.min(attempt-1,WAITS.length-1)];
    if (refused(status)) pauseFor(seconds);
    reporter({state:'waiting',name,status,seconds});
    if (!refused(status)) block(seconds*1000);
  }
}
