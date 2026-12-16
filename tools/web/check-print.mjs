import assert from 'node:assert/strict';
import {installGdi32} from '../../source/host/gdi32.js';
import {printRgba} from '../../source/web/protocol.js';
const funcs=new Map(),storage=new ArrayBuffer(4096);
const m={api:(name,argc,fn)=>funcs.set(name,fn),u8:new Uint8Array(storage),u16:new Uint16Array(storage),
  u32:new Uint32Array(storage),i32:new Int32Array(storage),view:new DataView(storage)};
let rgba,original;
const host={vfs:{},profile:{issue:25,language:'pt-PT'},
  screen:{width:640,height:480,pixels:new Uint8Array(640*480),palette:new Uint32Array(256)},
  printPage:s=>{rgba=printRgba(s);original=s.data;}
};
installGdi32(m,host);
const hdc=host.createPrinterDC();
const api=s=>funcs.get('GDI32.DLL!'+s);
api('StartPage')(hdc);
const colors=[0x0000ff,0x00ff00,0xff0000,0x785634];
colors.forEach((value,i)=>api('SetPixel')(hdc,i,0,value));
api('EndPage')(hdc);
assert.deepEqual([...original.slice(0,16)],[0,0,255,255,0,255,0,255,255,0,0,255,120,86,52,255]);
assert.deepEqual([...rgba.slice(0,16)],[255,0,0,255,0,255,0,255,0,0,255,255,52,86,120,255]);
assert.equal(rgba.length,2480*3508*4);
console.log('Printer DC → EndPage → RGBA red, green, blue and asymmetric RGB passed.');

// PRNT.U32 in Portuguese issue 25 requests a 38 by 36 inch image. A tiny
// 4:3 test bitmap with distinct corner pixels must fit on one A4 page.
const bmi=64,bits=256;
m.i32.set([40,4,-3],bmi>>2);
m.u16[(bmi+12)>>1]=1;
m.u16[(bmi+14)>>1]=32;
m.u32.set([0xff0000,0,0,0x00ff00,0,0,0,0,0x0000ff,0,0,0xff00ff],bits>>2);
api('StartPage')(hdc);
assert.equal(api('StretchDIBits')(hdc,30,30,11400,10800,0,0,4,3,bits,bmi,0,0xcc0020),3);
api('EndPage')(hdc);
const pixel=(x,y)=>Array.from(rgba.slice((2480*y+x)*4,(2480*y+x+1)*4));
assert.deepEqual(pixel(30,30),[255,0,0,255]);
assert.deepEqual(pixel(2449,30),[0,255,0,255]);
assert.deepEqual(pixel(30,1844),[0,0,255,255]);
assert.deepEqual(pixel(2449,1844),[255,0,255,255]);
assert.deepEqual(pixel(2450,1844),[255,255,255,255]);
console.log('Oversized PRNT bitmap fitted to A4, all four corners preserved.');

// PrintScreen hands back two colour indices per byte. Exercise odd scan-line
// widths, an aligned bottom-up source and scaling into a top-down printer.
m.i32.set([40,3,2,0x40001,0,8,0,0,16,0],bmi>>2);
m.u32.set([0,0xff0000,0x00ff00,0x0000ff],(bmi+40)>>2);
m.u8.set([0x32,0x10,0,0,0x12,0x30,0,0],bits);
api('StartPage')(hdc);
assert.equal(api('StretchDIBits')(hdc,0,0,9,6,0,0,3,2,bits,bmi,0,0xcc0020),2);
api('EndPage')(hdc);
for(let x=0;x<9;x++){
  const c=[255,0,0,255],d=[0,255,0,255],e=[0,0,255,255];
  assert.deepEqual(pixel(x,0),x<3?c:x<6?d:e);
  assert.deepEqual(pixel(x,5),x<3?e:x<6?d:c);
}
console.log('Packed 4-bit PrintScreen rows and odd-width stretching passed.');
