import { attachKeys } from './touch-keys.js';
import { printer } from './printing.js';
import { readAhead } from '../content/packed.js';
import { stageSize } from '../host/stage.js';
import { CTRL,allocate,fit,requestSkip,wake,writer } from './protocol.js';
import { bindInput } from './input.js';
import { mediaOutput } from './media.js';
import { gateBuffer, WAITS, ATTEMPTS } from '../content/net.js';
import { showNet } from './netstatus.js';

const $=id=>document.getElementById(id);
function label(button,name) {
  button.title=name;
  button.setAttribute('aria-label',name);
}
export function play({profile,objectBase,context,t,debug,guest,done}) {
  const {width:W,height:H}=stageSize(profile.id);
  const shared=allocate(W,H),ctrl=new Int32Array(shared.ctrl),ring=new Int32Array(shared.ring);
  const pixels=new Uint8Array(shared.pixels),palette=new Uint32Array(shared.palette),pal=new Uint32Array(256);
  const canvas=$('screen'),ctx=canvas.getContext('2d',{alpha:false}),stage=$('game'),controls=$('controls');
  const src=document.createElement('canvas');
  src.width=W;src.height=H;
  const srcCtx=src.getContext('2d',{alpha:false});
  const image=srcCtx.createImageData(W,H),words=new Uint32Array(image.data.buffer);
  let worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'}),workerLoads=1,workerHeard=false;
  const av=mediaOutput(context,W,H), abort=new AbortController(),cursorImages=new Map();
  const plan=readAhead(profile,abort.signal);
  const on=(el,type,callback)=>el.addEventListener(type,callback,{signal:abort.signal});
  const push=writer(ctrl,ring);
  const log=[],timings=[],raf=[];
  let caret=null,caretStart=0,caretVisible=false;
  let view,renderId=0,frame=-1,dirty=true,started=false,muted=false,paused=false,closing=false,ended=false;
  let hidden=document.hidden,modal=false,ownsFullscreen=false,timeout,stats={},cursor={},draws=0,prevDpr=0,firstDraw=null;
  const active=()=>started && !paused && !hidden && !modal && !closing;
  const resume=()=>{if (active() && context.state==='suspended') context.resume().catch(()=>{});};
  const skip=()=>{
    if (!active()) return false;
    const token=requestSkip(ctrl);
    if (token) av.skip(token);
    return !!token;
  };
  const input=bindInput({width:W,height:H,canvas,virtual:$('virtual'),getView:()=>view,push,skip,active,resume,on,codepage:profile.codepage});
  const resetKeys=attachKeys({profile,stage,key:input.key,active,signal:abort.signal});
  function setPause() {
    const frozen=paused || hidden || modal;
    av.pause(frozen);
    if (frozen) {resetKeys?.();input.reset();}
    Atomics.store(ctrl,CTRL.PAUSED,Number(frozen));
    Atomics.notify(ctrl,CTRL.PAUSED);wake(ctrl);
    if (frozen) context.suspend().catch(()=>{});else resume();
    label($('pause'),paused?t.resume:t.pause);
    $('pause').setAttribute('aria-pressed',String(paused));
    $('pause').querySelector('path').setAttribute('d',paused?'M6 4l13 8-13 8Z':'M8 5v14m8-14v14');
  }
  const printing=printer({profile,t,source:src,overlay:av.composite,signal:abort.signal,
    freeze:value=>{modal=value;setPause();},
    acknowledge:()=>{Atomics.store(ctrl,CTRL.PRINT,0);Atomics.notify(ctrl,CTRL.PRINT);}
  });
  function applyCursor() {
    if (cursor.none || cursor.css || !cursor.key) {canvas.style.cursor=cursor.none?'none':cursor.css||'default';return;}
    const orig=cursorImages.get(cursor.key);
    if (!orig) {canvas.style.cursor='default';return;}
    const scale=Math.max(1,Math.min(3,Math.floor(128/Math.max(orig.w,orig.h)),Math.round(view.sw/(W*prevDpr))));
    if (orig.scale!==scale) {
      const temp=document.createElement('canvas'),out=document.createElement('canvas');
      temp.width=orig.w;temp.height=orig.h;
      temp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(orig.rgba),orig.w,orig.h),0,0);
      out.width=orig.w*scale;out.height=orig.h*scale;
      const g=out.getContext('2d');
      g.imageSmoothingEnabled=false;
      g.drawImage(temp,0,0,out.width,out.height);
      orig.url=out.toDataURL();orig.scale=scale;
    }
    canvas.style.cursor='url('+orig.url+') '+orig.hx*scale+' '+orig.hy*scale+', default';
  }
  function layout() {
    const style=getComputedStyle(stage);
    prevDpr=window.devicePixelRatio || 1;
    view=fit(stage.clientWidth,stage.clientHeight,prevDpr,...['Left','Top','Right','Bottom'].map(s=>parseFloat(style['padding'+s])||0),W,H);
    canvas.width=view.w;canvas.height=view.h;
    controls.classList.toggle('side',view.side);
    applyCursor();
    dirty=true;
  }
  function draw(time) {
    if (ended) return;
    try {
      if (devicePixelRatio!==prevDpr) layout();
      if (debug) {
        raf.push(time);
        if (raf.length>5400) raf.splice(0,900);
      }
      input.poll(time);
      const n=Atomics.load(ctrl,CTRL.FRAME);
      const disabled=!active() || !Atomics.load(ctrl,CTRL.TALK);
      if ($('skip').disabled!==disabled) $('skip').disabled=disabled;
      const changed=av.changed();
      const blink=!!caret && active() && Math.floor(Math.max(0,time-caretStart)/530)%2===0;
      if (blink!==caretVisible) {caretVisible=blink;dirty=true;}
      if (dirty || n!==frame || changed) {
        const begin=performance.now();
        if (n!==frame) {
          frame=n;
          for (let k=0;k<256;k++) {
            const c=palette[k];
            pal[k]=0xff000000|((c&255)<<16)|(c&65280)|((c>>16)&255);
          }
          for (let i=0;i<words.length;i++) words[i]=pal[pixels[i]];
          srcCtx.putImageData(image,0,0);
          if (n && !firstDraw) {firstDraw=begin;printing.ready();$('loading').hidden=true;}
        }
        ctx.imageSmoothingEnabled=view.sw<W;
        ctx.drawImage(src,view.x,view.y,view.sw,view.sh);
        av.composite(ctx,view);
        if (caretVisible) {
          const sx=view.sw/W,sy=view.sh/H;
          ctx.save();
          ctx.globalCompositeOperation='difference';
          ctx.fillStyle=caret.gray?'#808080':'white';
          ctx.fillRect(view.x+Math.round(caret.x*sx),view.y+Math.round(caret.y*sy),
            Math.max(1,Math.round(caret.width*sx)),Math.max(1,Math.round(caret.height*sy)));
          ctx.restore();
        }
        dirty=false;draws++;
        if (debug) {
          timings.push([time,n,performance.now()-begin]);
          if (timings.length>3600) timings.splice(0,600);
        }
      }
      renderId=requestAnimationFrame(draw);
    } catch (e) {finish(e);}
  }
  function finish(error) {
    if (ended) return;
    ended=true;started=false;
    clearTimeout(timeout);
    abort.abort();observer.disconnect();
    cancelAnimationFrame(renderId);
    av.close();worker.terminate();
    $('message').close();$('answers').replaceChildren();$('virtual').hidden=true;
    canvas.width=W;canvas.height=H;canvas.style.cursor='';
    if (ownsFullscreen && document.fullscreenElement) document.exitFullscreen().catch(()=>{});
    if (debug) {
      // Retain a diagnostic snapshot only. Do not retain a worker or decoded samples.
      const last={log:[...log],timings:[...timings],lastError:error?.message||null,stats};
      window.__game={...last,state:()=>({running:false})};
    }
    showNet(t,{state:'ok'});
    done(error);
  }
  function leave() {
    if (closing) return;
    closing=true;
    input.reset();
    Atomics.store(ctrl,CTRL.STOP,1);
    Atomics.store(ctrl,CTRL.PAUSED,0);
    Atomics.notify(ctrl,CTRL.PAUSED);Atomics.notify(ctrl,CTRL.ANSWER);Atomics.notify(ctrl,CTRL.PRINT);wake(ctrl);
    $('loading').textContent=t.loading;$('loading').hidden=false;
    timeout=setTimeout(()=>finish(new Error('The player did not respond. Recent saves may be incomplete.')),10000);
  }
  function dialog(title,text,buttons,answer,freeze=true) {
    const box=$('message');
    modal=freeze;
    if (freeze) setPause();
    $('caption').textContent=title;
    $('body').textContent=text;
    $('answers').replaceChildren(...buttons.map(({label,id,disabled,isDefault})=>{
      const b=document.createElement('button');
      b.textContent=label||'OK';
      b.disabled=!!disabled;
      if (isDefault) b.className='primary';
      b.onclick=()=>{box.close();modal=false;answer(id);setPause();canvas.focus();};
      return b;
    }));
    box.showModal();
  }
  function messageBox(msg) {
    const names=['','OK',t.cancel,'Abort',t.retry,'Ignore',t.yes,t.no,'Close','Help',t.retry,t.resume];
    const ids=[[1],[1,2],[3,4,5],[6,7,2],[6,7],[4,2],[2,10,11]][msg.type&15]||[1];
    dialog(msg.caption,msg.text,ids.map((id,i)=>({label:names[id],id,isDefault:i===((msg.type>>8)&3)})),id=>{
      Atomics.store(ctrl,CTRL.ANSWER,id);
      Atomics.notify(ctrl,CTRL.ANSWER);
    });
  }
  const settingsKey='learning-land-settings-'+profile.saveKey;
  function handle(msg) {
    switch (msg.t) {
      case 'running':plan?.start();started=true;setPause();canvas.focus();break;
      case 'loading':if (!firstDraw) $('loading').textContent=t.loading+' '+msg.n+' / '+msg.total;break;
      case 'stats':stats=msg.stats;break;
      case 'net':showNet(t,msg);break;
      case 'exit':finish();break;
      case 'crash':if (debug) console.error(msg.stack);finish(new Error(msg.message));break;
      case 'caret':caret=msg.rect;caretStart=performance.now();dirty=true;break;
      case 'cursor':cursor=msg;if (msg.rgba) cursorImages.set(msg.key,msg);applyCursor();break;
      case 'log':
        if (debug) {log.push(msg.s);if (log.length>512) log.shift();}
        break;
      case 'audio':av.audio(msg);break;
      case 'ds':av.direct(msg.m);break;
      case 'video':av.video(msg.m);break;
      case 'messagebox':messageBox(msg);break;
      case 'dialog':
        if ('close' in msg) {$('message').close();break;}
        dialog(msg.spec.title,msg.spec.texts.join('\n'),msg.spec.buttons,id=>push(8,msg.spec.hwnd,id),false);
        break;
      case 'beep':av.beep();break;
      case 'print':printing.message(msg);break;
      case 'help':dialog(t.series,msg.file,[{label:'OK',id:1}],()=>{});break;
      case 'settings':
        if (!guest) try {localStorage.setItem(settingsKey,JSON.stringify(msg.entries));}catch{}
        break;
    }
  }
  // A busy server can refuse one of the worker's own module files. The browser
  // reports that only as a worker error before the worker says anything. Start
  // a fresh worker (which loads its files again) after a pause, like the gate.
  function listen(w) {
    on(w,'message',e=>{
      if (!workerHeard && workerLoads>1) showNet(t,{state:'ok'});
      workerHeard=true;
      try {handle(e.data);} catch (err) {finish(err);}
    });
    on(w,'error',e=>{
      if (!workerHeard && !closing && workerLoads<ATTEMPTS) {
        e.preventDefault?.();
        w.terminate();
        showNet(t,{state:'waiting'});
        setTimeout(()=>{
          if (closing) return;
          worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
          workerLoads++;listen(worker);start();
        },WAITS[Math.min(workerLoads-1,WAITS.length-1)]*1000);
        return;
      }
      finish(new Error(e.message||'The game worker could not start.'));
    });
  }
  listen(worker);
  on(document,'visibilitychange',()=>{hidden=document.hidden;setPause();});
  on(document,'fullscreenchange',layout);
  on(window,'resize',layout);
  on(window,'learningland-close',leave);
  if (window.visualViewport) on(window.visualViewport,'resize',layout);
  on($('message'),'cancel',e=>e.preventDefault());
  for (const id of ['home','pause','skip','sound','full']) label($(id),t[id]);
  $('sound').setAttribute('aria-pressed','false');
  $('skip').disabled=true;
  $('full').hidden=!document.fullscreenEnabled;
  on($('home'),'click',()=>{
    if (!started) {leave();return;}
    dialog(profile.title,t.quit,[{label:t.no,id:0,isDefault:true},{label:t.yes,id:1}],answer=>{if(answer) leave();});
  });
  on($('pause'),'click',()=>{paused=!paused;setPause();canvas.focus();});
  on($('sound'),'click',()=>{muted=!muted;av.mute(muted);$('sound').setAttribute('aria-pressed',String(muted));resume();canvas.focus();});
  on($('skip'),'click',()=>{resume();skip();canvas.focus();});
  on($('full'),'click',()=>{
    ownsFullscreen=!document.fullscreenElement;
    const action=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
    action.catch(()=>{});canvas.focus();
  });
  const observer=new ResizeObserver(layout);
  observer.observe(stage);
  layout();setPause();
  if (debug) window.__game={
    pushInput:push,requestSkip:skip,log,timings,raf,
    memory:()=>({...stats,page:av.stats()}),
    state:()=>({running:started,paused,draws,firstDraw,view,frame:Atomics.load(ctrl,CTRL.FRAME),
      talk:Atomics.load(ctrl,CTRL.TALK),skip:Atomics.load(ctrl,CTRL.SKIP),audio:av.stats()})
  };
  let settings=[];
  if (!guest) try {settings=JSON.parse(localStorage.getItem(settingsKey)||'[]');}catch{}
  renderId=requestAnimationFrame(draw);
  const start=()=>worker.postMessage({t:'start',...shared,ahead:plan?.buffers,gate:gateBuffer(),profile,objectBase,settings,guest,debug});
  start();
}
