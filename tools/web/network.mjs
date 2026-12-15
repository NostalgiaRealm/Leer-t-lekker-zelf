// Optional loopback-only bandwidth/latency fixture. The shared clock limits the
// total transfer rate across page, worker, range reads and concurrent requests.
import {createBrotliCompress,createGzip,constants} from 'node:zlib';
import {setTimeout as delay} from 'node:timers/promises';

function accepts(req) {
  const values=(req.headers['accept-encoding']||'').toLowerCase().split(',').map(s=>s.trim());
  const enabled=values.filter(s=>!/(?:^|;)\s*q=0(?:\.0*)?$/.test(s)).map(s=>s.split(';')[0].trim());
  return enabled.includes('br')?'br':enabled.includes('gzip')?'gzip':'identity';
}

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
    revalidated(req,res,url,info) {
      if (!cache || url.startsWith('/objects/')) return false;
      // Model the HTTP server's no-cache policy. A warm visit revalidates
      // retrieved bodies. Strong ETags also allow sparse range reuse.
      const compressible=info.size>1024 && /\.(wasm|bin|json|js|css|svg|otf|html)$/.test(url);
      const encoding=compressible && !req.headers.range ? accepts(req) : 'identity';
      if (compressible) res.setHeader('Vary','Accept-Encoding');
      const etag='"'+[Math.trunc(info.mtimeMs).toString(16),info.size.toString(16),encoding].join('-')+'"';
      res.setHeader('Cache-Control','no-cache');
      res.setHeader('ETag',etag);
      const validators=(req.headers['if-none-match']||'').split(',').map(s=>s.trim().replace(/^W\//,''));
      return validators.includes('*') || validators.includes(etag);
    },
    channels(req,res,url,size) {
      const result=[];
      if (cache && !url.startsWith('/objects/')) {
        const encoding=accepts(req);
        if (size>1024 && /\.(wasm|bin|json|js|css|svg|otf|html)$/.test(url)) {
          res.setHeader('Vary','Accept-Encoding');
          if (!req.headers.range && encoding==='br') {
            res.setHeader('Content-Encoding','br');
            result.push(createBrotliCompress({params:{[constants.BROTLI_PARAM_QUALITY]:5}}));
          } else if (!req.headers.range && encoding==='gzip') {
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
