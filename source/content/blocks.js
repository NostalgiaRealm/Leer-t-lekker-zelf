// Every stored frame is independently compressed, checksummed and addressable.
// A shared decoder has at most 4 MiB memory. Its output is consumed synchronously.
export const BLOCK = 131072;
export function decoder(module) {
  const {exports: codec}=new WebAssembly.Instance(module,{});
  codec._initialize();
  const base=codec.compressed();
  return (data, size) => {
    if(data.length>BLOCK+1024 || size<1 || size>BLOCK) throw Error('Invalid compressed block');
    new Uint8Array(codec.memory.buffer,base,data.length).set(data);
    const ptr=codec.expand(data.length,size);
    if (!ptr) throw Error('Damaged game data');
    return new Uint8Array(codec.memory.buffer,ptr,size);
  };
}
export function addresses(profile) {
  const map=new Map();
  for(const file of profile.files) {
    if (map.has(file.sha256)) continue;
    if(file.shared) {
      // Runs may start anywhere in an original file. Each tuple names a
      // complete frame. Different issue files can point at the same run.
      const a=file.shared, ends=[];
      if(file.packed || !Array.isArray(a) || !a.length || a.length%4)throw Error('Invalid shared directory');
      let raw=0;
      for(let j=0;j<a.length;j+=4) {
        const slot=a[j],at=a[j+1],n=a[j+2],len=a[j+3];
        const [hash,size]=profile.packs[slot]||[];
        if(!Number.isInteger(slot) || !/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(size) ||
          !Number.isSafeInteger(at) || at<0 || !Number.isInteger(n) || n<6 || n>BLOCK+1024 ||
          at+n>size || !Number.isInteger(len) || len<1 || len>BLOCK)throw Error('Invalid shared extent');
        ends.push(raw+=len);
      }
      if(raw!==file.size)throw Error('Incomplete file map');
      map.set(file.sha256,{a,ends,packs:profile.packs});
      continue;
    }
    const [pack,start,...lengths]=file.packed;
    const [hash,size]=profile.packs[pack];
    if(!/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(size) ||
       !Number.isSafeInteger(start) || start<0 || lengths.length!==Math.ceil(file.size/BLOCK))
      throw Error('Invalid pack directory');
    const offsets=[start];
    let pos=start;
    for(const n of lengths) {
      if(!Number.isInteger(n) || n<6 || n>BLOCK+1024 || (pos+=n)>size) throw Error('Invalid pack extent');
      offsets.push(pos);
    }
    map.set(file.sha256, {hash,size,offsets});
  }
  return map;
}

// Merge physically adjacent runs before touching disk or opening an HTTP
// request. Offsets in the original file remain completely independent.
function readShared({a,ends,packs},offset,length,decode,request) {
  const out=new Uint8Array(length);
  let i=0,hi=ends.length;
  while(i<hi) {
    const mid=(i+hi)>>>1;
    if(ends[mid]<=offset)i=mid+1;else hi=mid;
  }
  let pos=i?ends[i-1]:0;
  const stop=offset+length;
  while(pos<stop) {
    const slot=a[i*4],at=a[i*4+1];
    let last=i+1,n=a[i*4+2];
    while(last<ends.length && ends[last-1]<stop && a[last*4]===slot &&
      at+n===a[last*4+1] && n+a[last*4+2]<=1048576)n+=a[last++*4+2];
    const [hash,size]=packs[slot];
    const data=request({hash,size},at,n);
    if(data.length!==n)throw Error('Short shared read');
    for(let start=0;i<last;i++) {
      const len=a[i*4+2];
      const bytes=decode(data.subarray(start,start+len),a[i*4+3]);
      out.set(bytes.subarray(Math.max(0,offset-pos),Math.min(stop,ends[i])-pos),Math.max(0,pos-offset));
      pos=ends[i];
      start+=len;
    }
  }
  return out;
}

export function unpackRanges(map,decode,request) {
  return (file,offset,length) => {
    const spec=map.get(file.sha256);
    if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<0||
       offset+length>file.size)throw Error('Invalid media span');
    if(spec.a)return readShared(spec,offset,length,decode,request);
    const block=offset/BLOCK, end=block+Math.ceil(length/BLOCK);
    if (!Number.isInteger(block) || block<0 || end>=spec.offsets.length ||
        (length%BLOCK && offset+length!==file.size)) throw Error('Unaligned media read');
    const start=spec.offsets[block], size=spec.offsets[end]-start;
    const bytes=request(spec,start,size);
    if(bytes.length!==size)throw Error('Short pack read');
    const out=new Uint8Array(length);
    for(let i=block;i<end;i++) {
      const part=bytes.subarray(spec.offsets[i]-start,spec.offsets[i+1]-start);
      out.set(decode(part,Math.min(BLOCK,file.size-i*BLOCK)),(i-block)*BLOCK);
    }
    return out;
  };
}
