// Optional and independently replaceable FFmpeg build. Only these two regional intro
// movies require it. See tools/web/build-codecs.sh and codecs/NOTICE.txt.
import { gatedFetch } from '../content/net.js';
const legacy=new Set([
  '1dded6c5af2b71b3c0ff11337752db72a3dfbeb4d9aa927437fd73dd53b9ac3e',
  'be0dc81dae158e60b4b34a54f9b7bf011cd9fd22bf9a70c7d012db1525360dd8'
]);
let module;
export async function loadCodecs(bytes) {
  if (module) return;
  if (bytes) module=await WebAssembly.compile(bytes);
  else {
    const response=await gatedFetch(new URL('./codecs/legacy-avi.wasm',import.meta.url));
    if (!response.ok) throw Error('Legacy AVI decoder HTTP '+response.status);
    module=await WebAssembly.compile(await response.arrayBuffer());
  }
}
export function prepareCodecs(profile) {
  if (profile.files.some(f=>legacy.has(f.sha256))) return loadCodecs();
}
export function createDecoder(type,align=0) {
  if (!module) throw Error('Missing legacy AVI module');
  // No files, environment, networking or other ambient host capabilities.
  const badfd=()=>8;
  const wasi={
    fd_close:badfd,fd_fdstat_get:badfd,fd_fdstat_set_flags:badfd,fd_prestat_get:badfd,
    fd_prestat_dir_name:badfd,fd_read:badfd,fd_seek:badfd,fd_write:badfd,path_open:badfd,
    environ_get:()=>0,
    environ_sizes_get(n,bytes) {
      const mem=new DataView(m.memory.buffer);
      mem.setUint32(n,0,true);mem.setUint32(bytes,0,true);
      return 0;
    },
    clock_time_get(id,precision,ptr) {
      new DataView(m.memory.buffer).setBigUint64(ptr,BigInt(Math.floor(performance.now()*1e6)),true);
      return 0;
    },
    proc_exit:code=>{throw Error('Decoder exit '+code);}
  };
  const m=new WebAssembly.Instance(module,{wasi_snapshot_preview1:wasi}).exports;
  m._initialize();
  const status=m.open_codec(type,align);
  if (status<0) throw Error('Decoder '+type+' failed to open ('+status+')');
  const input=m.input_ptr(),output=m.result_ptr();
  return {
    bytes:()=>m.memory.buffer.byteLength,
    decode(data) {
      if (!data.length || data.length>65536) throw Error('Unexpected packet length');
      new Uint8Array(m.memory.buffer,input,data.length).set(data);
      const n=m.decode_packet(data.length);
      if (n<0) throw Error('Decoder '+type+' rejected packet ('+n+')');
      return new Uint8Array(m.memory.buffer,output,n);
    }
  };
}
