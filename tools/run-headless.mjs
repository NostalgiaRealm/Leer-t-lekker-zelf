#!/usr/bin/env node
// Runs the recompiled player without a browser, on a virtual clock, with scripted input.
// Uses the same host code as the browser worker. For development and smoke checks only.
//
//   node tools/run-headless.mjs [--seconds N] [--shots t1,t2,...] [--script file.json] [--trace api,msg,win,files,blt,audio,palette]
//     --script: [{"t": ms, "type": "move|down|up|keydown|keyup", "x":..,"y":..,"vk":..}, ...]
//     --out dir: where screenshots (PNG) and audio.pcm go (default work/test)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createGame } from '../source/host/runtime.js';
import { mountNodeRelease } from '../source/content/node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const k = args.indexOf('--' + name); return k >= 0 ? args[k + 1] : def; };
const seconds = Number(opt('seconds', 20));
const shots = String(opt('shots', '')).split(',').filter(Boolean).map(Number);
const outDir = path.resolve(opt('out', path.join(ROOT, 'work/test')));
const shotPrefix = opt('prefix', 'shot');
const trace = new Set(String(opt('trace', '')).split(',').filter(Boolean));
const script = opt('script', null) ? JSON.parse(fs.readFileSync(opt('script'), 'utf8')) : [];
const clicks = String(opt('clicks', '')).split(';').filter(Boolean).map((s) => s.split(',').map(Number));   // t,x,y
for (const [t, x, y] of clicks) script.push({ t: t - 60, type: 'move', x, y }, { t, type: 'down', x, y, button: 0 }, { t: t + 90, type: 'up', x, y, button: 0 });
for (const [t, vk] of String(opt('keys', '')).split(';').filter(Boolean).map((q) => q.split(',').map(Number))) script.push({ t, type: 'keydown', vk, ch: vk >= 65 && vk <= 90 ? vk+32 : vk === 32 ? 32 : 0 }, { t: t + 80, type: 'keyup', vk });
const quiet = args.includes('--quiet');
script.sort((a, b) => a.t - b.t);
fs.mkdirSync(outDir, { recursive: true });

function png(w, h, rgba) {
  const crcTable = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (buf) => { let c = -1; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

import { stageSize } from '../source/host/stage.js';
const release = Number(opt('release', 483));
const {width:W, height:H}=stageSize(release);
const pixels = new Uint8Array(W * H);
const palette = new Uint32Array(256);
let vt = 0;                 // virtual milliseconds
let presents = 0, dirtyCount = 0;
let scriptPos = 0;
let nextShot = 0;
const audioChunks = [];
let audioFmt = null;
const answered = new Set();
const stats = { audioBytes: 0, audioSubmits: 0, messageBoxes: [], cursor: null };

const saveShot = (label) => {
  const rgba = new Uint8Array(W * H * 4);
  for (let k = 0; k < W * H; k++) { const c = palette[pixels[k]]; rgba[k * 4] = c >> 16; rgba[k * 4 + 1] = (c >> 8) & 255; rgba[k * 4 + 2] = c & 255; rgba[k * 4 + 3] = 255; }
  const f = path.join(outDir, `${shotPrefix}-${label}.png`);
  fs.writeFileSync(f, png(W, H, rgba));
  const used = new Set(pixels).size;
  console.log(`[shot] ${f} at ${vt.toFixed(0)} ms, ${used} distinct indices, presents=${presents}`);
};
class Stop extends Error {}
// --stats seconds: one line of memory figures per interval of virtual time (heap, pages, handles, GDI objects, windows)
const statsEvery = Number(opt('stats', 0)) * 1000;
let nextStats = statsEvery, statsHook = null;
const advance = (ms) => {
  vt += ms;
  if (statsEvery && statsHook && vt >= nextStats) { nextStats += statsEvery; statsHook(); }
  while (nextShot < shots.length && vt >= shots[nextShot] * 1000) { saveShot(String(shots[nextShot]).replace('.', '_')); nextShot++; }
  if (vt >= seconds * 1000) throw new Stop();
};
const nextEventTime = () => (scriptPos < script.length ? script[scriptPos].t : Infinity);

// a crude fixed-cell text rasteriser: the real one (browser) uses canvas fonts
const text = {
  metrics: (f) => { const h = f.height || 16; const cell = f.cell ? h : Math.round(h * 1.15); return { height: cell, ascent: Math.round(cell * 0.8), descent: cell - Math.round(cell * 0.8), internalLeading: cell - h > 0 ? cell - h : 0, aveWidth: Math.round(h * 0.5), maxWidth: h }; },
  width: (f, s) => s.length * Math.round((f.height || 16) * 0.5),
  raster: (f, s, X, Y) => {
    if(trace.has('text') && s.trim()) platform.log('text '+X+','+Y+' '+JSON.stringify(s));
    const m2 = text.metrics(f); const cw = Math.round((f.height || 16) * 0.5); const w = Math.max(1, s.length * cw);
    const alpha = new Uint8Array(w * m2.height);
    for (let k = 0; k < s.length; k++) if (s[k] !== ' ') for (let y = 2; y < m2.height - 2; y++) for (let x = 1; x < cw - 1; x++) if (((x + y + s.charCodeAt(k)) % 3) === 0) alpha[y * w + k * cw + x] = 255;
    return { w, h: m2.height, alpha };
  },
};

const settingsFile = path.join(outDir, 'settings.json');
const savedDir = path.join(outDir, 'saved');
const fresh = args.includes('--fresh');
const settings = new Map(fresh || !fs.existsSync(settingsFile) ? [] : JSON.parse(fs.readFileSync(settingsFile, 'utf8')));
const platform = {
  log: (s) => {
    console.log(`[${(vt / 1000).toFixed(3)}] ${s}`);
  },
  nowMs: () => { advance(0.05); return vt; },
  wallClockMs: () => { vt += 0.05; return Date.UTC(2000, 11, 19, 12, 0, 0) + vt; },   // advances like nowMs: the projector spins on the clock (0x4fccb0)
  sleep: (ms) => advance(Math.max(ms, 1)),
  waitForInput: (ms) => advance(Math.max(0.5, Math.min(ms, nextEventTime() - vt))),
  idle: () => advance(1),
  wake: () => {},
  screen: { width: W, height: H, pixels, palette, markDirty: () => { dirtyCount++; }, present: () => { presents++; }, paletteChanged: () => { presents++; } },
  input: {
    poll: () => {
      if (scriptPos >= script.length || script[scriptPos].t > vt) return null;
      const out = [];
      while (scriptPos < script.length && script[scriptPos].t <= vt) { const e = script[scriptPos++]; if (!quiet) console.log(`[${(vt / 1000).toFixed(3)}] input ${JSON.stringify(e)}`); out.push(e); }
      return out;
    },
  },
  audio: {
    open: (h, fmt) => { audioFmt = fmt; },
    submit: (h, pcm) => { stats.audioBytes += pcm.length; stats.audioSubmits++; if (!args.includes('--no-pcm') && stats.audioBytes <= 64 << 20) audioChunks.push(Buffer.from(pcm)); },   // audio.pcm keeps the first 64 MB (~50 min)
    reset: () => {}, close: () => {}, setVolume: () => {},
  },
  text,
  settings,
  saveSettings: () => fs.writeFileSync(settingsFile, JSON.stringify([...settings])),
  persistFile: (p, data) => {
    console.log(`[persist] ${p} ${data ? data.length + ' bytes' : 'deleted'}`);
    const f = path.join(savedDir, encodeURIComponent(p));
    if (data) { fs.mkdirSync(savedDir, { recursive: true }); fs.writeFileSync(f, data); } else fs.rmSync(f, { force: true });
  },
  messageBox: (t, c, type) => { console.log(`[MessageBox] ${c}: ${t} (type ${type})`); stats.messageBoxes.push(t); return 1; },
  beep: () => {},
  showHelp: (f) => console.log('[help] ' + f),
  canPrint: () => true,
  printPage: (s, name, n) => {
    // save a quarter-size copy so the printed picture can be looked at
    const k = 4, w = Math.floor(s.w / k), h = Math.floor(s.h / k);
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * k * s.w + x * k) * 4; rgba[(y * w + x) * 4] = s.data[o + 2]; rgba[(y * w + x) * 4 + 1] = s.data[o + 1]; rgba[(y * w + x) * 4 + 2] = s.data[o]; rgba[(y * w + x) * 4 + 3] = 255; }
    const f = path.join(outDir, `${shotPrefix}-print-${n}.png`);
    fs.writeFileSync(f, png(w, h, rgba));
    console.log(`[print] page ${n} of "${name}" ${s.w}x${s.h} -> ${f}`);
  },
  showDialog: (spec) => {
    console.log(`[dialog] "${spec.title}": ${spec.texts.join(' / ')} [${spec.buttons.map((b) => b.id + '=' + b.label).join(', ')}]`);
    stats.dialog = spec;
    // --dialog-answer label: press that button a second later
    const want = opt('dialog-answer', null);
    const b = want && spec.buttons.find((x) => x.label.toLowerCase() === want.toLowerCase());
    if (b && !answered.has(spec.hwnd)) { answered.add(spec.hwnd); script.splice(scriptPos, 0, { t: vt + 1000, type: 'command', hwnd: spec.hwnd, id: b.id }); }
  },
  hideDialog: (hwnd) => console.log(`[dialog] closed ${hwnd.toString(16)}`),
  cursorChanged: (c, visible) => { stats.cursor = c ? (c.css || c.key) : null; if (trace.has('win')) console.log(`[cursor] ${stats.cursor} visible=${visible}`); },
};
const stageDir=opt('runtime',null), recordRanges=args.includes('--ranges'), ranges=[];
const {packedDrive}=stageDir?await import('./packs/node-reader.mjs'):{};
const all=stageDir?path.join(stageDir,'recomp'):path.join(ROOT,'work/recomp/all');
const gameDir = path.resolve(opt('game', path.join(stageDir||fs.existsSync(path.join(all, String(release),'game.meta.json'))?all:path.join(ROOT,'work/recomp'), String(release))));
const readModule = file => new Uint8Array(fs.readFileSync(path.join(path.dirname(gameDir),file)));
platform.readModule=readModule;
const meta = JSON.parse(fs.readFileSync(path.join(gameDir,'game.meta.json')));
const wasm = await WebAssembly.compile(meta.modules[0].wasm?readModule(meta.modules[0].wasm):fs.readFileSync(path.join(gameDir,'game.wasm')));
const codeMap = meta.modules[0].codeMap?readModule(meta.modules[0].codeMap):new Uint8Array(fs.readFileSync(path.join(gameDir,'game.codemap.bin')));
const skips = String(opt('skips','')).split(',').filter(Boolean).map(Number);
let mediaToken=0;
platform.setSkippable = n => { mediaToken=n; if(trace.has('skip'))platform.log('skippable '+n); };
platform.consumeSkip = n => {
  if(!n || n!==mediaToken || !skips.length || skips[0]>vt)return false;
  const time=skips.shift();return vt-time<250;
};
platform.video = event => { if(trace.has('video')) platform.log('video '+JSON.stringify({...event,bytes:event.bytes?.length})); };
const game=await createGame({wasm, meta, codeMap, platform, options:{readModule,disabled:new Set(opt('disable','').toUpperCase().split(','))}, mount:vfs=>stageDir?packedDrive(vfs,stageDir,release,recordRanges?(h,off,n)=>ranges.push([Math.round(vt),h,off,n]):null):mountNodeRelease(vfs,release,{guest:!args.includes('--persist'),saveDir:savedDir})});
const {m,host,drives} = game;
if(stageDir && !drives.profile.packs)throw Error('Missing content packs');
console.log('release',release,drives.profile.player,'total thunks',Object.keys(meta.thunks).length,'missing',host.unbound.length);
fs.writeFileSync(path.join(outDir,'unbound.json'),JSON.stringify(host.unbound.sort(),null,2));
for(const flag of ['Files','Win','Audio','Msg','Mci','Blt','Eh','Mem','Palette']) host['trace'+flag]=trace.has(flag.toLowerCase());
const max=Number(opt('max-calls', 3000000)),at=Number(opt('from',0)),recent=[],counts=new Map();
let calls=0;
const hex=a=>a.toString(16);
m.traceApi=(id,esp)=>{
  const name=m.thunkNames[id],ret=m.u32[esp>>>2];
  if(trace.has('strings') && name==='MSVCRT.DLL!sscanf')console.log('scan',m.cstr(m.u32[(esp>>>2)+1]).slice(0,90),m.cstr(m.u32[(esp>>>2)+2]));
  if(trace.has('strings') && /IsBadStringPtrA|OpenFile|LoadLibraryA|lstrlenA/.test(name) && vt>=at)console.log('str',hex(ret),JSON.stringify(m.cstr(m.u32[(esp>>>2)+1],256)));
  const old=counts.get(name)||0;counts.set(name,old+1);
  calls++;
  if (!args.includes('--fast')) recent[(calls-1)%32]=[name,hex(ret),hex(esp),...Array.from(m.u32.subarray((esp>>>2)+1,(esp>>>2)+5),hex)];
  if (trace.has('api')&&vt>=at)console.log(vt.toFixed(1),recent[(calls-1)%32].join(' '));
  if (calls>=max)throw new Error('call budget exceeded');
};
m.onTrace=(a,sp,ax,cx,dx)=>{if(trace.has('x86')&&vt>=at)console.log('trace',...[a,sp,ax,cx,dx].map(hex))};
const heapStats=()=>({ms:Math.round(vt),calls,presents,dirtyCount,heap:host.heap.bytesInUse,peakAddress:host.heap.highWater,top:host.heap.pageBump,handles:host.handles.size});
statsHook=()=>console.log('usage',JSON.stringify(heapStats()));
let complete=false,exitCode;
const started=performance.now();
try {
  exitCode=game.run();
  complete=true;
} catch(e) {
  if(e instanceof Stop)complete=true;
  else {
    process.exitCode=1;Error.stackTraceLimit=60;
    console.error('last calls',recent.slice(calls%32).concat(recent.slice(0,calls%32)).map(r=>r.join(' ')).join('\n'));
    if(e instanceof WebAssembly.RuntimeError){const a=m.exports.g_a.value>>>0;const mod=m.meta.modules.find(x=>a>=x.base && a<x.base+x.size);console.error('target',hex(a),mod?.file,mod?hex(a-mod.base+mod.preferredBase):'',Array.from(m.u8.subarray(a,a+18),hex).join(' '));}
    console.error('failed',e.stack);
  }
} finally {
  statsHook();
  if(recordRanges)fs.writeFileSync(path.join(outDir,'ranges.json'),JSON.stringify(ranges));
  const report={packReads:ranges.length,bundled:!!drives.profile.packs,complete,colors:new Set(pixels).size,exitCode,release,elapsed:performance.now()-started,...heapStats(),...stats,io:drives.stats(),api:Object.fromEntries([...counts.entries()].sort((a,b)=>b[1]-a[1]))};
  fs.writeFileSync(path.join(outDir,'result.json'),JSON.stringify(report,null,2));
  if(!args.includes('--no-final'))saveShot('final');
  if(audioChunks.length)fs.writeFileSync(path.join(outDir,'audio.pcm'),Buffer.concat(audioChunks));
  drives.close();
}
