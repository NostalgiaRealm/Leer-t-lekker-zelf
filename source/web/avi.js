import {createDecoder} from './codecs.js';

// RIFF/AVI decoder for this collection's Microsoft Video 1 (CRAM), BI_RGB and PCM.
// Images are decoded into one reusable RGBA32 buffer. Old delta frames are never cached.
const rgba=(r,g,b)=>(0xff000000|(b<<16)|(g<<8)|r)>>>0;
const expand=x=>(x<<3)|(x>>>2);
const rgb555=x=>rgba(expand((x>>10)&31),expand((x>>5)&31),expand(x&31));

function cram(data,offset,length,image,w,h,palette) {
  const end=offset+length, cols=w/4, count=w*h/16, colors=new Uint32Array(8);
  const next=()=> {
    const n=data[offset++];
    return palette?n:n|(data[offset++]<<8);
  };
  const rgbaOf=n=>palette?palette[n]:rgb555(n);
  for (let k=0;k<count;) {
    if (offset+2>end) throw Error('Truncated CRAM frame');
    const a=data[offset++],b=data[offset++];
    if ((b&252)===132) {
      const blocks=a+((b&3)<<8);
      if (!blocks) throw Error('Invalid CRAM skip');
      k+=blocks;
      continue;
    }
    const base=(h-1-4*Math.floor(k/cols))*w+(k%cols)*4;
    k++;
    if (b<128 || (palette && b>=144)) {
      let mask=a|(b<<8);
      const first=next(), eight=palette? b>=144 : (first&32768)!==0;
      colors[0]=rgbaOf(first);
      for (let i=1;i<(eight?8:2);i++) colors[i]=rgbaOf(next());
      for (let y=0;y<4;y++) for (let x=0;x<4;x++) {
        const pair=eight? ((y&2)<<1)+(x&2) : 0;
        image[base-y*w+x]=colors[pair+((mask&1)^1)];
        mask>>>=1;
      }
    } else {
      const color=rgbaOf(palette?a:a|(b<<8));
      for (let j=base;j>base-w*4;j-=w) image[j]=image[j+1]=image[j+2]=image[j+3]=color;
    }
  }
  if (offset>end) throw Error('Truncated CRAM color');
}

function raw(data,offset,length,image,w,h,bits,palette,topDown) {
  const stride=(Math.ceil(w*bits/8)+3)&~3;
  if (length<stride*h) throw Error('Truncated bitmap');
  for (let y=0;y<h;y++) {
    let dst=(topDown?y:h-1-y)*w;
    for (let x=0,p=offset+y*stride;x<w;x++,p+=bits/8) {
      image[dst++]=bits===8?palette[data[p]]:bits===16?rgb555(data[p]|(data[p+1]<<8)):rgba(data[p+2],data[p+1],data[p]);
    }
  }
}

export function parseAvi(bytes) {
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u32=p=>dv.getUint32(p,true),u16=p=>dv.getUint16(p,true);
  const tag=p=>String.fromCharCode(bytes[p],bytes[p+1],bytes[p+2],bytes[p+3]);
  if (tag(0)!=='RIFF' || tag(8)!=='AVI ') throw Error('Expected AVI');
  const frames=[], audio=[],streams=[];
  let fmt,video,pcmBytes=0,adpcm=false;
  function walk(start,end,stream=null,depth=0) {
    if (depth>6) throw Error('Invalid RIFF nesting');
    for (let p=start;p+8<=end;) {
      const id=tag(p),size=u32(p+4),off=p+8;
      if (off+size>end) throw Error('Truncated '+id);
      p=off+size+(size&1);
      if (id==='LIST') {
        const kind=tag(off);
        if (kind==='strl') {
          const s={index:streams.length};
          streams.push(s);
          walk(off+4,off+size,s,depth+1);
        } else if (['hdrl','movi','rec '].includes(kind)) walk(off+4,off+size,null,depth+1);
      } else if (stream && id==='strh') {
        stream.type=tag(off);stream.scale=u32(off+20);stream.rate=u32(off+24);
      } else if (stream && id==='strf') {
        if (stream.type==='vids') {
          const w=u32(off+4),height=dv.getInt32(off+8,true),h=Math.abs(height),bits=u16(off+14);
          const codec=u32(off+16)===0?'raw':tag(off+16).toUpperCase();
          if (!['raw','CRAM','MSVC','WHAM','CVID','IV50'].includes(codec)) throw Error('Unsupported AVI codec '+codec);
          if (!w || !h || w*h>4096*4096 || !stream.scale || !stream.rate ||
              (!['raw','CVID','IV50'].includes(codec) && (w%4 || h%4 || ![8,16].includes(bits))) ||
              ![8,16,24,32].includes(bits)) throw Error('Invalid AVI frame format');
          const palette=bits===8 ? new Uint32Array(256) : null;
          if (palette) {
            for (let i=0,q=off+u32(off);i<256 && q+4<=off+size;i++,q+=4)
              palette[i]=rgba(bytes[q+2],bytes[q+1],bytes[q]);
          }
          video={w,h,bits,codec,palette,topDown:height<0,fps:stream.rate/stream.scale};
        } else if (stream.type==='auds') {
          fmt={channels:u16(off+2),rate:u32(off+4),align:u16(off+12),bits:u16(off+14)};
          if (u16(off)===2 && fmt.channels===2 && fmt.rate===22050 && fmt.bits===4 && fmt.align===1024) adpcm=true;
          else if (u16(off)!==1 || ![8,16].includes(fmt.bits) || fmt.align*8!==fmt.channels*fmt.bits) throw Error('Unsupported AVI audio');
        }
      } else {
        const type=streams[Number(id.slice(0,2))]?.type;
        if (type==='vids' && /^\d\dd[bc]$/i.test(id)) frames.push([off,size]);
        if (type==='auds' && id.endsWith('wb')) {audio.push([off,size]);pcmBytes+=size;}
      }
    }
  }
  walk(12,Math.min(bytes.length,8+u32(4)));
  if (!video || !frames.length) throw Error('No AVI frames');
  const {w,h,bits,codec,palette,topDown}=video;
  const decoderType=codec==='CVID'?1:codec==='IV50'?2:0;
  if (decoderType && (w!==640 || h!==480)) throw Error('Unexpected legacy movie dimensions');
  let decoder=decoderType?createDecoder(decoderType):null;
  const pixels=new Uint32Array(w*h);
  let pcm=new Uint8Array(pcmBytes);
  let frame=-1,audioAt=0;
  for (const [off,size] of audio) {pcm.set(bytes.subarray(off,off+size),audioAt);audioAt+=size;}
  if (adpcm) {
    const sound=createDecoder(3,fmt.align);
    if (pcm.length%fmt.align) throw Error('Short MS ADPCM block');
    const decoded=new Uint8Array(pcm.length/fmt.align*(fmt.align-12)*4);
    let at=0;
    for (let p=0;p<pcm.length;p+=fmt.align) {
      const part=sound.decode(pcm.subarray(p,p+fmt.align));
      decoded.set(part,at);at+=part.length;
    }
    pcm=decoded.subarray(0,at);
    fmt={...fmt,bits:16,align:4};
  }
  return {
    get decoderBytes(){return decoder?.bytes()||0;},
    ...video,frames:frames.length,pixels,fmt,pcm,bytes:bytes.length,
    get frame(){return frame;},
    decode(n) {
      const target=Math.min(frames.length-1,Math.max(0,Math.floor(n)));
      if (target<frame) {frame=-1;pixels.fill(0);if (decoderType) decoder=createDecoder(decoderType);}
      while (frame<target) {
        const [off,size]=frames[++frame];
        if (!size) continue;
        if (decoder) new Uint8Array(pixels.buffer).set(decoder.decode(bytes.subarray(off,off+size)));
        else if (codec==='raw') raw(bytes,off,size,pixels,w,h,bits,palette,topDown);
        else cram(bytes,off,size,pixels,w,h,palette);
      }
      return pixels;
    }
  };
}
