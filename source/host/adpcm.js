// The Microsoft ADPCM variant in WAVEFORMATEX, tag 2. Keep the guest's block
// geometry for byte positions. Only the audio sink sees interleaved PCM16.
const factor=[230,230,230,230,307,409,512,614,768,614,512,409,307,230,230,230];
const standard=[[256,0],[512,-256],[0,0],[192,64],[240,0],[460,-208],[392,-232]];
export function msFormat(view,offset,fmt) {
  const {channels:c,align,bits}=fmt;
  if ((c!==1 && c!==2) || bits!==4 || align<7*c) return null;
  const samples=2+(align-7*c)*2/c;
  const extra=view.getUint16(offset+16,true);
  const count=view.getUint16(offset+20,true);
  const pairs=extra>=4+4*count && count>0 && count<=256 && view.getUint16(offset+18,true)===samples ?
    Array.from({length:count},(_,i)=>[view.getInt16(offset+22+i*4,true),view.getInt16(offset+24+i*4,true)]) : standard;
  return {samples,pairs};
}
export function decodeMs(bytes,fmt,codec) {
  const {channels:c,align}=fmt;
  const src=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const result=new Int16Array(Math.ceil(bytes.length/align)*codec.samples*c);
  let at=0;
  const prev=[],older=[],delta=[],coef=[];
  function append(k,n) {
    const prediction=Math.trunc((coef[k][0]*prev[k]+coef[k][1]*older[k])/256);
    const v=Math.max(-32768,Math.min(32767,prediction+(n>=8?n-16:n)*delta[k]));
    delta[k]=Math.max(16,Math.floor(delta[k]*factor[n]/256));
    older[k]=prev[k]; prev[k]=v;
    result[at++]=v;
  }
  for (let b=0;b+7*c<=bytes.length;b+=align) {
    for(let k=0;k<c;k++) {
      coef[k]=codec.pairs[bytes[b+k]];
      if (!coef[k]) throw new Error('Invalid Microsoft ADPCM predictor');
      delta[k]=src.getInt16(b+c+2*k,true);
      prev[k]=src.getInt16(b+3*c+2*k,true);
      older[k]=src.getInt16(b+5*c+2*k,true);
      result[at+k]=older[k]; result[at+c+k]=prev[k];
    }
    at+=2*c;
    const end=Math.min(b+align,bytes.length);
    for(let i=b+c*7;i<end;i++) {
      append(0,bytes[i]>>4);
      append(c-1,bytes[i]&15);
    }
  }
  return new Uint8Array(result.buffer,0,at*2);
}
