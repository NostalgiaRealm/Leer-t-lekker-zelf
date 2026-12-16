// Exercise the page's actual input and shared-memory channels without loading a game.
import assert from 'node:assert/strict';
import { CTRL,allocate,fit,project,reader,writer,requestSkip,consumeSkip } from '../../source/web/protocol.js';
import {stageSize} from '../../source/host/stage.js';
import { bindInput } from '../../source/web/input.js';
assert.deepEqual(stageSize(381),{width:1024,height:768});
assert.deepEqual(stageSize(483),{width:640,height:480});
const sizes=[[320,568,2],[800,360,2],[360,800,2],[1920,1080,1.25],[1011,745,1.5],[800,360,2],[640,480,1],[3840,1080,1]];
for (const [width,height,dpr] of sizes) {
  const view=fit(width,height,dpr);
  const rect={left:0,top:0,width,height};
  assert.equal(view.w,Math.round(width*dpr));
  assert.equal(view.h,Math.round(height*dpr));
  assert.equal(view.sw*3,view.sh*4);
  assert(view.side?view.x/dpr>=52:view.y/dpr>=52);
  for (const [x,y] of [[0,0],[639,479],[320,240],[192,76],[527,467]]) {
    const clientX=(view.x+(x+.5)*view.sw/640)*width/view.w;
    const clientY=(view.y+(y+.5)*view.sh/480)*height/view.h;
    assert.deepEqual(project(view,rect,clientX,clientY),{x,y});
  }
  assert.equal(project(view,rect,-1,-1),null);
  assert.deepEqual(project(view,rect,-1,10000,true),{x:0,y:479});
}
for (const [width,height,dpr] of sizes) {
  const view=fit(width,height,dpr,0,0,0,0,1024,768);
  const rect={left:0,top:0,width,height};
  for (const [x,y] of [[0,0],[1023,767],[512,384],[830,686]]) {
    const clientX=(view.x+(x+.5)*view.sw/1024)*width/view.w;
    const clientY=(view.y+(y+.5)*view.sh/768)*height/view.h;
    assert.deepEqual(project(view,rect,clientX,clientY),{x,y});
  }
}
assert.equal(allocate(1024,768).pixels.byteLength,1024*768);
const shared=allocate(),ctrl=new Int32Array(shared.ctrl),ring=new Int32Array(shared.ring);
const push=writer(ctrl,ring),poll=reader(ctrl,ring);
Atomics.store(ctrl,CTRL.IN_WRITE,2147483640);
Atomics.store(ctrl,CTRL.IN_READ,2147483640);
for (let i=0;i<2000;i++) push(1,i,i);
assert(push(3,10,20,0));assert.equal(poll().at(-1).type,'up');
const view=fit(800,360,2),canvas=new EventTarget();
globalThis.HTMLButtonElement=class {};
globalThis.window=new EventTarget();
canvas.focus=()=>{};canvas.setPointerCapture=()=>{};
canvas.getBoundingClientRect=()=>({left:0,top:0,width:800,height:360});
const pad={mapping:'standard',connected:true,axes:[0,0],buttons:Array.from({length:17},()=>({pressed:false}))};
Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]}});
const input=bindInput({width:640,height:480,canvas,virtual:{style:{}},getView:()=>view,push,skip:()=>!!requestSkip(ctrl),active:()=>true,resume:()=>{},
  on:(target,type,fn)=>target.addEventListener(type,fn),codepage:1251});
const dispatch=(target,type,data)=>target.dispatchEvent(Object.assign(new Event(type),data));
const key=(type,repeat=false)=>dispatch(window,type,{code:'KeyE',key:'e',repeat});
const touch=(type,x=400,y=180)=>dispatch(canvas,type,{pointerType:'touch',pointerId:8,button:0,isPrimary:true,clientX:x,clientY:y});
const token=n=>Atomics.store(ctrl,CTRL.TALK,n);
token(1);key('keydown');assert(consumeSkip(ctrl,1));token(2);key('keydown',true);key('keyup');
assert(!consumeSkip(ctrl,2));assert.equal(poll(),null);
touch('pointerdown');assert(consumeSkip(ctrl,2));token(3);touch('pointermove',500);touch('pointerup');
assert(!consumeSkip(ctrl,3));assert.equal(poll(),null);
input.poll(0);pad.buttons[2].pressed=true;input.poll(16);assert(consumeSkip(ctrl,3));
token(4);input.poll(32);pad.buttons[2].pressed=false;input.poll(48);
assert(!consumeSkip(ctrl,4));assert.equal(poll(),null);
token(0);touch('pointerdown');touch('pointermove',799,0);touch('pointerup',799,0);
await new Promise(r=>setTimeout(r,150));
assert.deepEqual(poll(),[{type:'move',x:320,y:240},{type:'down',x:320,y:240,button:0},{type:'move',x:639,y:0},{type:'up',x:639,y:0,button:0}]);
dispatch(window,'keydown',{code:'KeyF',key:'а'});dispatch(window,'keyup',{code:'KeyF',key:'а'});
assert.deepEqual(poll(),[{type:'keydown',vk:70,ch:224,scan:33},{type:'keyup',vk:70,scan:33}]);
input.key(true,'Charг','г');
input.key(false,'Charг','г');
assert.deepEqual(poll(),[{type:'keydown',vk:195,ch:227,scan:0},{type:'keyup',vk:195,scan:0}]);
for (const [codepage,letter,vk,ch] of [[1253,'π',208,240],[1252,'ñ',209,241],[1252,'ç',199,231]]) {
  const keys=bindInput({width:640,height:480,canvas,virtual:{style:{}},getView:()=>view,push,skip:()=>false,active:()=>true,resume:()=>{},on:()=>{},codepage});
  keys.key(true,'Char'+letter,letter);
  keys.key(false,'Char'+letter,letter);
  keys.key(true,'Backspace');keys.key(false,'Backspace');
  assert.deepEqual(poll(),[{type:'keydown',vk,ch,scan:0},{type:'keyup',vk,scan:0},
    {type:'keydown',vk:8,ch:8,scan:14},{type:'keyup',vk:8,scan:14}]);
}
// Polish AltGr is sometimes reported as Control+Alt. In particular
// AltGr+L is a printable letter and AltGr+E must not skip the speech.
{
  const handlers={};
  let skips=0;
  bindInput({width:640,height:480,canvas,virtual:{style:{}},getView:()=>view,
    push,skip:()=>{skips++;return true;},active:()=>true,resume:()=>{},
    on:(target,type,fn)=>{if(target===window)handlers[type]=fn;},codepage:1250});
  const press=(code,key,ctrlKey,altKey,graph)=>{
    let prevented=false;
    const event={code,key,ctrlKey,altKey,getModifierState:m=>m==='AltGraph'&&graph,
      preventDefault(){prevented=true;}};
    handlers.keydown(event);
    if(prevented)handlers.keyup(event);
    return poll()||[];
  };
  for (const [code,key,ch,scan] of [['KeyL','ł',179,38],['KeyE','ę',234,18],['KeyA','ą',185,30]]) {
    for(const flags of [[true,true,true],[true,true,false],[false,true,true]]){
      const vk=code.charCodeAt(3);
      assert.deepEqual(press(code,key,...flags),[{type:'keydown',vk,ch,scan},{type:'keyup',vk,scan}]);
    }
  }
  assert.equal(skips,0);
  assert.deepEqual(press('KeyL','l',true,false,false),[]);
  assert.deepEqual(press('KeyE','e',false,false,false),[]);
  assert.equal(skips,1);
}
// Use a deterministic clock for arrivals, delayed presses and cancellation.
// Each poll below observes exactly what the worker would read.
{
  const timeSource=globalThis.performance,schedule=globalThis.setTimeout;
  let time=100;
  const timers=[];
  function advance(ms) {
    const until=time+ms;
    while (timers.length && timers[0].due<=until) {
      const job=timers.shift();
      time=job.due;
      job.fn();
    }
    time=until;
  }
  const pointer=(type,x=400,pointerType='mouse',button=0)=>dispatch(canvas,type,
    {pointerType,pointerId:10,button,isPrimary:true,clientX:x,clientY:180});
  const read=()=> (poll()||[]).map(e=>[e.type,e.x,e.y]);
  try {
    globalThis.performance={now:()=>time};
    globalThis.setTimeout=(fn,ms)=>{
      timers.push({fn,due:time+ms});
      timers.sort((a,b)=>a.due-b.due);
    };
    dispatch(canvas,'pointerleave',{});
    pointer('pointermove');
    advance(10);
    pointer('pointerdown');
    pointer('pointerup');
    pointer('lostpointercapture');
    advance(54);
    assert.deepEqual(read(),[['move',320,240],['move',320,240]]);
    advance(1);
    assert.deepEqual(read(),[['down',320,240]]);
    advance(40);
    assert.deepEqual(read(),[['up',320,240]]);

    // An established hover needs no delay, even on a short click.
    pointer('pointerdown');
    pointer('pointerup');
    assert.deepEqual(read(),[['move',320,240],['down',320,240],['up',320,240]]);

    // A drag that starts before rollover retains its endpoint. A second
    // click in the same interval gets its own target and ordered release.
    pointer('pointerdown',430);
    pointer('pointermove',460);
    pointer('pointerup',460);
    pointer('pointerdown',370);
    pointer('pointerup',370);
    advance(220);
    assert.deepEqual(read(),[['move',360,240],['down',360,240],['move',400,240],
      ['up',400,240],['move',280,240],['down',280,240],['up',280,240]]);

    pointer('pointerdown',400,'pen');
    advance(65);
    assert.deepEqual(read(),[['move',320,240],['down',320,240]]);
    pointer('pointerup',400,'pen');
    pointer('pointermove',430,'pen');
    advance(40);
    assert.deepEqual(read(),[['up',320,240],['move',360,240]]);

    for (const cancel of ['pointercancel','lostpointercapture','blur']) {
      pointer('pointerdown',490);
      if (cancel==='blur') dispatch(window,cancel,{});
      else pointer(cancel,490);
      const events=poll();
      assert.equal(events.at(-1).type,'cancel');
      advance(150);
      assert.equal(poll(),null);
    }
    pointer('pointerdown',460,'mouse',2);
    pointer('pointerup',460,'mouse',2);
    assert.deepEqual(read(),[['move',400,240],['down',400,240],['up',400,240]]);
    input.reset();
    poll();
  } finally {
    globalThis.performance=timeSource;
    globalThis.setTimeout=schedule;
  }
}

console.log('Fast mouse, pen, cancellation, Polish AltGr, projection, rollover, drag, Cyrillic, Greek and Western key bytes, E, Square and touch skip edges passed.');
