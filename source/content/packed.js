// The translated process needs synchronous reads in its dedicated worker.
// Preload only the selected issue's measured startup ranges. Further reads
// fetch the exact frame span from the same immutable pack on web and desktop.
import {addresses,decoder,unpackRanges} from './blocks.js';
import {gatedFetch,gatedXhr} from './net.js';

const urlFor=hash=>new URL('packs/'+hash+'.llp',import.meta.url).href;
const range=(at,n)=>'bytes='+at+'-'+(at+n-1);
const expected=(spec,at,n)=>'bytes '+at+'-'+(at+n-1)+'/'+spec.size;
// The game worker can be inside synchronous guest code for several seconds.
// The UI thread streams a bounded set of the next reads in parallel during
// intro playback. A missed prediction falls through to the normal path.
export function readAhead(profile,signal) {
  const ranges=profile.ahead;
  if(!ranges?.length)return null;
  let length=0,next=0;
  const jobs=ranges.map(([slot,at,n],index)=>{
    const [hash,size]=profile.packs[slot];
    const start=length;
    if(!Number.isSafeInteger(at)||!Number.isSafeInteger(n)||at<0||n<=0||at+n>size||n>1048576||
       !/^[a-f0-9]{64}$/.test(hash)||(length+=n)>5*1048576)throw Error('Invalid read-ahead extent');
    return {hash,size,start,at,n,index};
  });
  const data=new Uint8Array(new SharedArrayBuffer(length));
  const flags=new Int32Array(new SharedArrayBuffer(jobs.length*4));
  async function load() {
    while(!signal.aborted && next<jobs.length) {
      const job=jobs[next++];
      const {hash,start,at,n,index}=job;
      Atomics.store(flags,index,2);
      let result=-1;
      try {
        const url=urlFor(hash);
        const res=await gatedFetch(url,{headers:{Range:range(at,n)},signal},{quiet:true});
        if(res.status!==206 || res.url!==url || res.headers.get('Content-Range')!==expected(job,at,n)) {
          await res.body?.cancel();continue;
        }
        const bytes=new Uint8Array(await res.arrayBuffer());
        if(bytes.length===n) {data.set(bytes,start);result=1;}
      } catch { /* a normal read remains available */ }
      finally {Atomics.store(flags,index,result);Atomics.notify(flags,index);}
    }
  }
  return {buffers:{data,flags},start(){for(let i=0;i<4;i++)void load();}};
}
export async function packedReader(profile,planned) {
  const map=addresses(profile);
  const ahead=new Map();
  if(planned) {
    let pos=0;
    profile.ahead.forEach(([slot,at,n],index)=>{
      const [hash]=profile.packs[slot];
      if(!ahead.has(hash))ahead.set(hash,[]);
      ahead.get(hash).push({at,data:planned.data.subarray(pos,pos+n),index});
      pos+=n;
    });
  }
  const module=gatedFetch(new URL('../web/codecs/blocks.wasm',import.meta.url))
    .then(async r=>{
      if(!r.ok) throw Error('Could not load the game data decoder');
      return WebAssembly.compile(await r.arrayBuffer());
    });
  const hot=[...(profile.startup||[])];
  async function prepare(){
    while(hot.length) {
      const [pack,at,n]=hot.shift();
      const [hash,size]=profile.packs[pack];
      if(!Number.isSafeInteger(at)||!Number.isSafeInteger(n)||at<0||n<=0||at+n>size||n>2**20)throw Error('Invalid startup extent');
      const url=urlFor(hash);
      try {
        const res=await gatedFetch(url,{headers:{Range:range(at,n)}},{quiet:true});
        if(res.status!==206 || res.headers.get('Content-Range')!==expected({size},at,n)){
          await res.body?.cancel();continue;
        }
        const data=new Uint8Array(await res.arrayBuffer());
        if (data.length===n) {
          if(!ahead.has(hash))ahead.set(hash,[]);
          ahead.get(hash).push({at,data});
        }
      } catch { /* a missing prefetched span is retried at its first live read */ }
    }
  }
  const [compiled]=await Promise.all([module,...Array.from({length:5},prepare)]);
  function request(spec, at, n) {
    const ready=ahead.get(spec.hash)?.find(b=>at>=b.at && at+n<=b.at+b.data.length);
    if(ready) {
      if(ready.index===undefined)return ready.data.subarray(at-ready.at,at-ready.at+n);
      if(Atomics.load(planned.flags,ready.index)===2)Atomics.wait(planned.flags,ready.index,2,900);
      if(Atomics.load(planned.flags,ready.index)===1)return ready.data.subarray(at-ready.at,at-ready.at+n);
    }
    const url=urlFor(spec.hash);
    // A range host answers 206 with the exact interval. A host that ignores
    // ranges sends the whole immutable pack with 200; take the interval from it.
    // A repeated request has an addition to its address (net.js, askAgain).
    const same=xhr=>xhr.responseURL.replace(/[?&]retry=\w+$/,'')===url;
    const exact=xhr=>xhr.status===206 && xhr.response?.byteLength===n &&
      xhr.getResponseHeader('Content-Range')===expected(spec,at,n) && same(xhr);
    const whole=xhr=>xhr.status===200 && xhr.response?.byteLength===spec.size && same(xhr);
    const xhr=gatedXhr(url,{setup:x=>x.setRequestHeader('Range',range(at,n)),accept:x=>exact(x)||whole(x)});
    return exact(xhr)?new Uint8Array(xhr.response):new Uint8Array(xhr.response,at,n).slice();
  }
  return unpackRanges(map,decoder(compiled),request);
}
