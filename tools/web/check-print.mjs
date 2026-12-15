import assert from 'node:assert/strict';
import {installGdi32} from '../../source/host/gdi32.js';
import {printRgba} from '../../source/web/protocol.js';
const funcs=new Map(),storage=new ArrayBuffer(4096);
const m={api:(name,argc,fn)=>funcs.set(name,fn),u8:new Uint8Array(storage),u16:new Uint16Array(storage),
  u32:new Uint32Array(storage),i32:new Int32Array(storage)};
let rgba,original;
const host={vfs:{},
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
assert.equal(rgba.length,2400*3150*4);
console.log('Printer DC → EndPage → RGBA red, green, blue and asymmetric RGB passed.');
