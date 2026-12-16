// Compare the indexed StretchDIBits path against the COLORONCOLOR
// sampling rule observed in Wine. The issue 9 puzzle uses both axes.
import assert from 'node:assert/strict';
import {installGdi32} from '../../source/host/gdi32.js';

const storage = new ArrayBuffer(65536);
const calls = new Map();
const m = {
  api(name, count, fn) { calls.set(name.split('!')[1], fn); },
  u8: new Uint8Array(storage), u16: new Uint16Array(storage),
  i32: new Int32Array(storage), u32: new Uint32Array(storage), view: new DataView(storage)
};
const palette = Uint32Array.from({length:256}, (_, i) => i * 0x010101);
const host = {vfs:{}, profile:{issue:9}, screen:{
  width:640, height:480, pixels:new Uint8Array(640 * 480), palette
}};
installGdi32(m,host);
for (let i=0;i<256;i++) palette[i] = i * 0x010101;
const bmi = 64, bits = 2048;
m.u32.set(palette,(bmi + 40) / 4);
const sample = i => (i * 37 + 9) % 251 + 1;
let enlarged = 0, reduced = 0, same = 0, compared = 0;
function test(src,dst,vertical,topDown,clip) {
  const pw = vertical ? 4 : src, ph = vertical ? src : 4;
  const pitch = (pw + 3) & ~3;
  const w = vertical ? 4 : dst - 2*clip, h = vertical ? dst - 2*clip : 4;
  const surface = {kind:'ddb8', w, h, stride:w, bpp:8, colors:palette,
                   topDown:true, data:new Uint8Array(w*h)};
  const dc = host.newDC(surface);
  m.i32.set([40,pw,topDown ? -ph : ph],bmi / 4);
  m.u16.set([1,8],(bmi + 12) / 2);
  for (let y=0;y<ph;y++) for (let x=0;x<pw;x++)
    m.u8[bits + (topDown ? y : ph-1-y)*pitch + x] = sample(vertical ? y : x);
  calls.get('SetStretchBltMode')(dc,3);
  assert.equal(calls.get('StretchDIBits')(dc,vertical ? 0 : -clip,vertical ? -clip : 0,
    vertical ? 4 : dst,vertical ? dst : 4,0,0,pw,ph,bits,bmi,0,0xcc0020),ph);
  for (let k=clip;k<dst-clip;k++) {
    const index = src <= dst ? Math.ceil((k + 0.5) * src / dst) - 1 :
      vertical ? Math.round(k * src / dst) : Math.round((k + 1) * src / dst) - 1;
    const expected = sample(index);
    const got = surface.data[vertical ? (k-clip)*w + 1 : w + k-clip];
    assert.equal(got,expected,JSON.stringify({src,dst,k,vertical,topDown,clip}));
    compared++;
  }
  calls.get('DeleteDC')(dc);
  if (src===dst) same++;
  else if (src>dst) reduced++;
  else enlarged++;
}
for (const vertical of [false,true]) for (const topDown of [false,true]) {
  for (let src=2;src<=19;src++) for (let dst=2;dst<=19;dst++)
    test(src,dst,vertical,topDown,0);
  for (const [src,dst] of [[640,643],[420,421],[420,483],[420,420],[110,111],
                            [999,1000],[640,800],[90,180],[13,71],[31,31],
                            [641,640],[104,103],[681,383],[960,640],[180,90],[1200,801]])
    for (const clip of [0,2]) test(src,dst,vertical,topDown,clip);
}
assert.equal(enlarged,676);
assert.equal(same,88);
assert.equal(reduced,660);
assert.equal(compared,67888);

// Test the two separate calls used by the sprite compositor. Use independent
// rounded cell boundaries to predict the exact mask and color at each pixel.
let spritePixels = 0;
function sprite(sw,sh,w,h,depth) {
  const pitch = (sw * (depth / 8) + 3) & ~3;
  const surface = (w,h) => ({kind:'ddb8', w, h, stride:w, bpp:8, colors:palette,
                            topDown:true, data:new Uint8Array(w*h)});
  const mask=surface(sw,sh), dst=surface(w,h);
  const dc=host.newDC(dst), src=host.newDC(mask);
  dst.data.fill(0x24);
  m.i32.set([40,sw,-sh,depth*65536 + 1,0,0,0,0,0,0],bmi / 4);
  const at = (x,y) => sample(x + 3*y);
  for (let y=0;y<sh;y++) for (let x=0;x<sw;x++) {
    mask.data[y*sw+x]=at(y,x);
    const p = bits + y*pitch + x*depth/8;
    m.u8.fill(at(x,y),p,p+depth/8);
  }
  calls.get('SetStretchBltMode')(dc,1);
  assert.equal(calls.get('StretchBlt')(dc,0,0,w,h,src,0,0,sw,sh,0xbb0226),1);
  function range(i,src,dst) {
    if (src>dst) return [Math.round(i*src/dst),Math.round((i+1)*src/dst)-1];
    const nearest=Math.ceil((i+0.5)*src/dst)-1;
    return [nearest,nearest];
  }
  const cover = new Uint8Array(w*h);
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const [left,right]=range(x,sw,w), [top,bottom]=range(y,sh,h);
    let value = 255;
    for (let v=top;v<=bottom;v++) for (let u=left;u<=right;u++) value &= at(v,u);
    cover[y*w+x]=0x24 | (255 ^ value);
    assert.equal(dst.data[y*w+x],cover[y*w+x]);
  }
  calls.get('SetStretchBltMode')(dc,3);
  assert.equal(calls.get('StretchDIBits')(dc,0,0,w,h,0,0,sw,sh,bits,bmi,0,0x8800c6),sh);
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const sx=range(x,sw,w)[1], sy=range(y,sh,h)[0];
    assert.equal(dst.data[y*w+x],cover[y*w+x] & at(sx,sy));
    spritePixels++;
  }
  calls.get('DeleteDC')(src);
  calls.get('DeleteDC')(dc);
}
for (const dims of [[97,59,63,40,24],[79,37,68,37,8],[70,90,42,51,8],
                    [82,88,85,72,24],[82,88,85,58,24],[174,48,104,36,8],
                    [9,7,5,12,8],[13,21,5,8,24]]) sprite(...dims);
console.log(JSON.stringify({enlarged,reduced,same,compared,spritePixels}));
