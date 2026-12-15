// Run from the project root. Compare each actual decoded frame and audio sample to FFmpeg.
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {parseAvi} from '../../source/web/avi.js';
import {loadCodecs} from '../../source/web/codecs.js';
await loadCodecs(fs.readFileSync('source/web/codecs/legacy-avi.wasm'));
const records=['1dded6c5','be0dc81d','c097e98f','cc2e1430','64cd16a8','9bf9ff70','c6a46e08','342c9db5','3f69a7b2','c2b9cc54','7ec9a84d'];
// The 16-bit Cdcat2.avi has leftover data after the RIFF and index. Read the
// declared container only. Otherwise FFmpeg scans the unrelated tail as packets.
async function* reference(bytes,args) {
  const cmd=spawn('ffmpeg',['-v','error','-cpuflags','0','-i','pipe:0',...args,'pipe:1'],{stdio:['pipe','pipe','inherit']});
  cmd.stdin.end(bytes.subarray(0,bytes.readUInt32LE(4)+8));
  const exit=new Promise(done=>cmd.on('close',done));
  for await (const chunk of cmd.stdout) yield chunk;
  assert.equal(await exit,0);
}
for (const name of (process.argv.length>2?process.argv.slice(2):records)) {
  const dir='original-game-decompiled/inputs/objects/'+name.slice(0,2)+'/';
  const file=fs.existsSync(name)?name:dir+fs.readdirSync(dir).find(h=>h.startsWith(name));
  const bytes=fs.readFileSync(file),a=parseAvi(bytes);
  let n=0,offset=0;
  const frame=Buffer.alloc(a.w*a.h*4);
  for await (const chunk of reference(bytes,[...(a.codec==='IV50'?['-vf','fps=500000/33333:round=up']:[]),'-fps_mode','passthrough','-pix_fmt','rgba','-f','rawvideo'])) {
    for (let i=0;i<chunk.length;) {
      const bytes=Math.min(frame.length-offset,chunk.length-i);
      chunk.copy(frame,offset,i,i+bytes);offset+=bytes;i+=bytes;
      if (offset!==frame.length) continue;
      const decoded=Buffer.from(a.decode(n).buffer);
      if (!frame.equals(decoded)) {
        const first=frame.findIndex((v,i)=>decoded[i]!==v)&~3;
        throw Error(name+' frame '+n+' pixel '+(first/4)+' expected '+frame.subarray(first,first+4).toString('hex')+' actual '+decoded.subarray(first,first+4).toString('hex'));
      }
      n++;offset=0;
    }
  }
  assert.equal(n,a.frames);
  assert.equal(offset,0);
  if (a.pcm.length) {
    for await (const chunk of reference(bytes,['-vn','-f',a.fmt.bits===16?'s16le':'u8'])) {
      assert(chunk.equals(a.pcm.subarray(offset,offset+chunk.length)));
      offset+=chunk.length;
    }
    assert.equal(a.pcm.length,offset);
  }
  console.log(name,n,'frames',a.pcm.length,'PCM bytes');
}
