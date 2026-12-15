// Optional loopback-only bandwidth/latency fixture. The shared clock limits the
// total transfer rate across page, worker, range reads and concurrent requests.
import {createBrotliCompress,createGzip,constants} from 'node:zlib';
import {setTimeout as delay} from 'node:timers/promises';

export function network({cache=false,mbps=0,latencyMs=0}={}) {
  const capacity=mbps*125; // bytes per millisecond, decimal Mbit/s
  let next=0;
  async function* meter(source,{signal}) {
    for await (const chunk of source) {
      for (let i=0;i<chunk.length;i+=16384) {
        const part=chunk.subarray(i,i+16384);
        const now=performance.now();
        next=Math.max(next,now)+part.length/capacity;
        if (next>now) await delay(next-now,null,{signal});
        yield part;
      }
    }
  }
  return {
    latency:latencyMs>0?latencyMs:0,
    channels(req,res,url,size) {
      const result=[];
      if (cache && !url.startsWith('/objects/')) {
        const html=url==='/' || url==='/index.html';
        res.setHeader('Cache-Control',html?'private, no-cache':'private, max-age=3600');
        const accepts=(req.headers['accept-encoding']||'').split(',').map(p=>p.trim().toLowerCase().split(';')[0]);
        if (size>1024 && /\.(wasm|bin|json|js|css|svg|otf|html)$/.test(url)) {
          res.setHeader('Vary','Accept-Encoding');
          if (!req.headers.range && accepts.includes('br')) {
            res.setHeader('Content-Encoding','br');
            result.push(createBrotliCompress({params:{[constants.BROTLI_PARAM_QUALITY]:5}}));
          } else if (!req.headers.range && accepts.includes('gzip')) {
            res.setHeader('Content-Encoding','gzip');
            result.push(createGzip({level:6}));
          }
        }
      }
      if (!result.length) res.setHeader('Content-Length',size);
      if (capacity>0) result.push(meter);
      return result;
    }
  };
}
