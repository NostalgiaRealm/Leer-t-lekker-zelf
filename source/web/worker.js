// Adapted from RedCat Kleuter's Win32 worker. The original executable owns its event loop.
import { fontRevision, fontCellScale, fontFamily } from '../content/fonts.js';
import { createGame } from '../host/runtime.js';
import { prepareBrowserRelease } from '../content/browser.js';
import { stageSize } from '../host/stage.js';
import { CTRL, reader, wake, consumeSkip, printRgba } from './protocol.js';
import { gatedBody, readBytes, readJson, readProgram, gatedXhr, joinGate, onGate, checkGate, waitedMs } from '../content/net.js';

const post=(msg,transfer=[])=>self.postMessage(msg,transfer);
const log=s=>post({t:'log',s:String(s)});
const stop=Symbol('close');
// --- text: canvas fonts stand in for the Windows font mapper --------------------------
const textCanvas = new OffscreenCanvas(8, 8);
const textCtx = textCanvas.getContext('2d', { willReadFrequently: true });
const FACE = { 'system': 'Arial, Helvetica, sans-serif', 'ms sans serif': 'Arial, Helvetica, sans-serif', 'courier new': '"Courier New", Courier, monospace', 'courier': '"Courier New", Courier, monospace', 'arial': 'Arial, Helvetica, sans-serif', 'times new roman': '"Times New Roman", Times, serif', 'fixedsys': '"Courier New", monospace', 'terminal': '"Courier New", monospace' };
const fontCache = new Map();
let seenRevision=fontRevision;
const cssFont = (f) => {
  if (fontRevision!==seenRevision) {fontCache.clear();seenRevision=fontRevision;}
  const key = f.h;
  let c = fontCache.get(key);
  if (c && c.height === f.height && c.face === f.face && c.weight === f.weight) return c;
  // lfHeight < 0 asks for a character height (em); > 0 for a cell height (em + internal leading)
  const em = Math.max(4, Math.round(f.cell ? f.height * fontCellScale(f) : f.height));
  const family = FACE[f.face.toLowerCase()] || `"${fontFamily(f)}", ${(f.pitch & 3) === 1 ? 'monospace' : 'sans-serif'}`;
  const css = `${f.italic ? 'italic ' : ''}${f.weight >= 600 ? 'bold ' : ''}${em}px ${family}`;
  textCtx.font = css;
  const mm = textCtx.measureText('Mgjpqy|Ä');
  const ascent = Math.ceil(mm.fontBoundingBoxAscent || em * 0.9);
  const descent = Math.ceil(mm.fontBoundingBoxDescent || em * 0.25);
  c = { css, em, ascent, descent, height: f.height, face: f.face, weight: f.weight, ave: Math.round(textCtx.measureText('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ').width / 52), max: Math.ceil(textCtx.measureText('W').width) };
  if (fontCache.size>=256) fontCache.clear();
  fontCache.set(key, c);
  return c;
};
const text = {
  metrics: (f) => { const c = cssFont(f); return { height: c.ascent + c.descent, ascent: c.ascent, descent: c.descent, internalLeading: Math.max(0, c.ascent + c.descent - c.em), aveWidth: c.ave, maxWidth: c.max }; },
  width: (f, s) => { const c = cssFont(f); textCtx.font = c.css; return Math.round(textCtx.measureText(s).width); },
  abc: (f, s) => {
    textCtx.font = cssFont(f).css;
    const glyph = textCtx.measureText(s);
    const left = -Math.ceil(glyph.actualBoundingBoxLeft);
    const ink = Math.max(0, Math.ceil(glyph.actualBoundingBoxRight) - left);
    return [left, ink, Math.round(glyph.width) - left - ink];
  },
  raster: (f, s) => {
    const c = cssFont(f);
    textCtx.font = c.css;
    const w = Math.max(1, Math.ceil(textCtx.measureText(s).width) + 2);
    const h = c.ascent + c.descent;
    if (textCanvas.width < w || textCanvas.height < h) { textCanvas.width = Math.max(textCanvas.width, w); textCanvas.height = Math.max(textCanvas.height, h); }
    textCtx.clearRect(0, 0, w, h);
    textCtx.font = c.css;
    textCtx.fillStyle = '#fff';
    textCtx.textBaseline = 'alphabetic';
    textCtx.fillText(s, 0, c.ascent);
    const d = textCtx.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let k = 0; k < w * h; k++) alpha[k] = d[k * 4 + 3];
    return { w, h, alpha };
  },
};

const resource=(base,suffix,read)=>gatedBody(new URL(suffix,base),read);
// A code map (address, table index) ends with one of the module's last two
// table entries. One that ended early does not.
const wholeMap=count=>map=>{
  if (!map.length || map.length%8) return false;
  return !count || new DataView(map.buffer,map.byteOffset).getUint32(map.length-4,true)>=count-2;
};

async function start(init) {
  const {width:W,height:H}=stageSize(init.profile.id);
  const ctrl=new Int32Array(init.ctrl), ring=new Int32Array(init.ring);
  const pixels=new Uint8Array(init.pixels), palette=new Uint32Array(init.palette);
  const settings=new Map(init.settings), poll=reader(ctrl,ring);
  // Share the page's download gate. A refusing server pauses the game clock
  // like the pause button, and Home still ends a read that is waiting.
  joinGate(init.gate);
  onGate(report=>post({t:'net',...report}));
  checkGate(()=>{if (Atomics.load(ctrl,CTRL.STOP)) throw stop;});
  const token=()=>Atomics.load(ctrl,CTRL.TALK);
  const base=new URL('../recomp/',import.meta.url), dir=init.profile.id+'/';
  const moduleUrl=path=>{
    const url=new URL(path,base);
    if (!url.href.startsWith(base.href)) throw Error('Invalid module path');
    return url.href;
  };
  const requested=new Set(),prefetched=new Map();
  const readModule=path=>{
    if (prefetched.has(path)) {
      const loaded=prefetched.get(path);
      prefetched.delete(path);
      return loaded;
    }
    if (path.endsWith('.wasm')) {requested.add(path);post({t:'loading',n:requested.size,total:meta.modules.length});}
    const mod=meta.modules.find(m=>m.codeMap===path);
    const whole=path.endsWith('.wasm')?WebAssembly.validate:mod?wholeMap(mod.tableCount):()=>true;
    const xhr=gatedXhr(moduleUrl(path),{accept:x=>x.status===200 && whole(new Uint8Array(x.response))});
    return new Uint8Array(xhr.response);
  };
  const meta=await resource(base,dir+'game.meta.json',readJson);
  const player=meta.modules[0];
  const playerPath=player.wasm??dir+'game.wasm';
  const playerUrl=moduleUrl(playerPath);
  requested.add(playerPath);
  const executable=resource(base,playerUrl,readProgram);
  // A verified, staged edition loads the plug-ins in its own XTRAS directory
  // on startup. Overlap their network round trips. The original LoadLibrary
  // still controls activation, relocation, DllMain and order of all effects.
  // Leave optional helpers (including printing) to their original callers.
  async function preparePlugins() {
    if (!init.profile.packs) return;
    const queue=meta.modules.slice(1).filter(mod=>mod.wasm && /^XTRAS\/[^/]+\.X32$/i.test(mod.path||''));
    const next=async()=>{
      while (queue.length) {
        const mod=queue.shift();
        try {
          const [binary,map]=await Promise.all([resource(base,moduleUrl(mod.wasm),readProgram),
            resource(base,moduleUrl(mod.codeMap),readBytes(wholeMap(mod.tableCount)))]);
          prefetched.set(mod.wasm,binary);
          prefetched.set(mod.codeMap,new Uint8Array(map));
          requested.add(mod.wasm);
          post({t:'loading',n:requested.size,total:meta.modules.length});
        } catch {
          // A temporary fetch failure or missing optional source gets one
          // ordinary on-demand attempt if the game actually asks for it.
        }
      }
    };
    await Promise.all(Array.from({length:4},next));
  }
  const [wasm,codeMap,mount]=await Promise.all([
    executable,
    resource(base,moduleUrl(player.codeMap??dir+'game.codemap.bin'),readBytes(wholeMap(player.tableCount))),
    prepareBrowserRelease(init.profile,{ahead:init.ahead,objectBase:init.objectBase,guest:init.guest}),
    preparePlugins()
  ]);
  let origin=performance.now(), idleMs=0, statsAt=-Infinity, game, media;
  const nowMs=()=>performance.now()-origin-waitedMs();
  const guard=()=>{
    if (Atomics.load(ctrl,CTRL.PAUSED)) {
      const t=performance.now();
      while (Atomics.load(ctrl,CTRL.PAUSED) && !Atomics.load(ctrl,CTRL.STOP))
        Atomics.wait(ctrl,CTRL.PAUSED,1,500);
      origin+=performance.now()-t;
    }
    if (Atomics.load(ctrl,CTRL.STOP)) throw stop;
    if (game && nowMs()-statsAt>=500) {
      statsAt=nowMs();
      const h=game.host.heap, L=game.m.layout, files=media.stats();
      const memory=h && L ? { heapInUse:h.bytesInUse, heapTop:h.bump-L.HEAP_BASE,
        pages:h.limit-h.pageBump, headroom:h.pageBump-h.bump, minHeadroom:h.minHeadroom, heapHighWater:h.highWater-L.HEAP_BASE,
        wasmMemory:L.MEM_PAGES*65536 } : {};
      post({t:'stats',stats:{...memory,files,idleMs,elapsedMs:statsAt}});
    }
  };
  const wait=(ms,allowInput)=>{
    guard();
    const end=nowMs()+ms;
    while (ms>0) {
      const seq=Atomics.load(ctrl,CTRL.WAKE), active=token();
      if (active && Atomics.load(ctrl,CTRL.SKIP)===active) break;
      if (allowInput && Atomics.load(ctrl,CTRL.IN_READ)!==Atomics.load(ctrl,CTRL.IN_WRITE)) break;
      if (!Atomics.load(ctrl,CTRL.PAUSED) && !Atomics.load(ctrl,CTRL.STOP)) {
        const t=performance.now();
        Atomics.wait(ctrl,CTRL.WAKE,seq,ms);
        idleMs+=performance.now()-t;
      }
      guard();
      if (allowInput) break;
      ms=end-nowMs();
    }
  };
  const platform={
    readModule,log,nowMs,wallClockMs:()=>Date.now(),
    sleep:ms=>wait(ms,false),idle:()=>wait(1,true),waitForInput:ms=>wait(ms,true),wake:()=>wake(ctrl),
    setSkippable(n) {
      const old=Atomics.exchange(ctrl,CTRL.TALK,n);
      if (old!==n && old) Atomics.compareExchange(ctrl,CTRL.SKIP,old,0);
    },
    consumeSkip:n=>consumeSkip(ctrl,n),
    screen:{width:W,height:H,pixels,palette,markDirty:()=>{},
      caret:rect=>post({t:'caret',rect}),
      present:()=>Atomics.add(ctrl,CTRL.FRAME,1),
      paletteChanged:()=>{Atomics.add(ctrl,CTRL.PALETTE,1);Atomics.add(ctrl,CTRL.FRAME,1);}},
    input:{ poll:()=>{guard();return poll();} },
    audio: {
      open: (h, fmt) => post({ t: 'audio', op: 'open', h, fmt }),
      submit: (h, pcm, delayMs) => post({ t: 'audio', op: 'submit', token: token(), h, pcm, delayMs }, [pcm.buffer]),
      reset: (h) => post({ t: 'audio', op: 'reset', h }),
      close: (h) => post({ t: 'audio', op: 'close', h }),
      setVolume: (l, r) => post({ t: 'audio', op: 'volume', l, r }),
    },
    dsound: {
      data: (id, bytes, fmt) => post({ t: 'ds', m: { t: 'data', id, bytes, fmt } }, [bytes.buffer]),
      alias: (id, of) => post({ t: 'ds', m: { t: 'alias', id, of } }),
      play: (id, loop, offset) => post({ t: 'ds', m: { t: 'play', token: token(), id, loop, offset } }),
      stop: (id) => post({ t: 'ds', m: { t: 'stop', id } }),
      volume: (id, v) => post({ t: 'ds', m: { t: 'volume', id, v } }),
      pan: (id, v) => post({ t: 'ds', m: { t: 'pan', id, v } }),
      frequency: (id, hz) => post({ t: 'ds', m: { t: 'frequency', id, hz } }),
      free: (id) => post({ t: 'ds', m: { t: 'free', id } }),
    },
    video: (msg) => post({ t: 'video', m: { ...msg, token:token() } }, msg.bytes ? [msg.bytes.buffer] : []),
    text,
    settings,
    saveSettings: () => post({ t: 'settings', entries: [...settings] }),
    persistFile: () => {},
    messageBox: (textStr, caption, type) => {
      // modal: the game thread waits for the answer, its clock stopped, as a real MessageBox would block it
      Atomics.store(ctrl, CTRL.ANSWER, 0);
      post({ t: 'messagebox', text: textStr, caption, type });
      const t = performance.now();
      while (!Atomics.load(ctrl, CTRL.ANSWER)) { if (Atomics.load(ctrl, CTRL.STOP)) throw stop; Atomics.wait(ctrl, CTRL.ANSWER, 0, 500); }
      origin += performance.now() - t;
      return Atomics.load(ctrl, CTRL.ANSWER);
    },
    beep: () => post({ t: 'beep' }),
    showHelp: (file) => post({ t: 'help', file }),
    canPrint: () => true,
    printJob: op=>{
      if(op!=='end'){post({t:'print',op});return;}
      Atomics.store(ctrl,CTRL.PRINT,1);
      const start=performance.now();
      post({t:'print',op});
      while(Atomics.load(ctrl,CTRL.PRINT)){
        if(Atomics.load(ctrl,CTRL.STOP))throw stop;
        Atomics.wait(ctrl,CTRL.PRINT,1,500);
      }
      origin+=performance.now()-start;
    },
    printPage: (s, name, n) => { const rgba = printRgba(s); post({ t: 'print', w: s.w, h: s.h, rgba, name, n }, [rgba.buffer]); },
    showDialog: (spec) => post({ t: 'dialog', spec }),
    hideDialog: (hwnd) => post({ t: 'dialog', close: hwnd }),
    cursorChanged: (c, visible) => {
      if (!c || !visible) post({ t: 'cursor', none: !visible });
      else if (c.css) post({ t: 'cursor', css: c.css });
      else post({ t: 'cursor', key: c.key, w: c.w, h: c.h, hx: c.hx, hy: c.hy, rgba: c.sent ? null : c.rgba });
      if (c && c.rgba) c.sent = true;
    },
  };
  let code=0;
  try {
    game=await createGame({ wasm,meta,codeMap:new Uint8Array(codeMap),platform,
      options:{skip:true,readModule},mount:vfs=>(media=mount(vfs)) });
    if (game.host.unbound.length) log('unbound imports: '+game.host.unbound.join(' '));
    if (init.debug) self.game=game;
    origin=performance.now()-waitedMs();
    guard();
    post({t:'running'});
    code=game.run();
  } catch(e) {
    if (e!==stop) throw e;
  } finally {
    if (media) await media.close();
  }
  post({t:'exit',code});
}
self.onmessage=({data})=>{
  if (data.t==='start') start(data).catch(e=>post({t:'crash',message:e.message||String(e),stack:String(e.stack||'')}));
};
