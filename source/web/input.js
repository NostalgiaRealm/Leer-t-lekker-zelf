import { project } from './protocol.js';
import { createAnsi } from '../content/ansi.js';

// Win32 VK mapping follows RedCat Kleuter. Key characters use the player's ANSI page.
const vk={Space:32,Enter:13,NumpadEnter:13,Escape:27,Backspace:8,Tab:9,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,ShiftLeft:16,ShiftRight:16,ControlLeft:17,ControlRight:17,AltLeft:18,AltRight:18,Home:36,End:35,PageUp:33,PageDown:34,Insert:45,Delete:46,CapsLock:20};
function keyOf(e) {
  if (vk[e.code]) return vk[e.code];
  if (/^Key[A-Z]$/.test(e.code)) return e.code.charCodeAt(3);
  if (/^Digit\d$/.test(e.code)) return e.code.charCodeAt(5);
  if (/^F\d+$/.test(e.code)) return 111+Number(e.code.slice(1));
  if (/^Numpad\d$/.test(e.code)) return 96+Number(e.code.slice(6));
  return e.keyCode&255;
}
const scans={Escape:1,Backspace:14,Tab:15,Enter:28,ControlLeft:29,ShiftLeft:42,ShiftRight:54,AltLeft:56,Space:57,
  Home:71,ArrowUp:72,PageUp:73,ArrowLeft:75,ArrowRight:77,End:79,ArrowDown:80,PageDown:81,Insert:82,Delete:83};
for (const [s,start] of [['1234567890',2],['QWERTYUIOP',16],['ASDFGHJKL',30],['ZXCVBNM',44]])
  for (let i=0;i<s.length;i++) scans[(/[0-9]/.test(s[i])?'Digit':'Key')+s[i]]=start+i;

export function bindInput({width:W,height:H,canvas,virtual,getView,push,skip,active,resume,on,codepage}) {
  const ansi=createAnsi(codepage);
  let pointer=null,front=null,hover=null;
  const held=new Set();
  const pad={x:W/2,y:H/2,buttons:null,last:0,down:false};
  const hide=()=>{virtual.hidden=true;};
  // The original player chooses its target on rollover. If a click and
  // arrival are polled together it can highlight the letter but ignore the
  // click. Only wait for the unused part of the rollover interval.
  function move(pos) {
    if (!hover || pos.x!==hover.x || pos.y!==hover.y) hover={...pos,since:performance.now()};
    push(1,pos.x,pos.y);
  }
  function arrive(p) {
    front=p;
    if (p.touch) hover=null;
    move(p.start);
    const wait=p.button===0?65-(performance.now()-hover.since):0;
    p.delayed=wait>0;
    if (p.delayed) setTimeout(()=>press(p),Math.ceil(wait));
    else press(p);
  }
  function press(p) {
    if (front!==p) return;
    p.down=performance.now();
    push(2,p.start.x,p.start.y,p.button);
    if (p.latest) move(p.latest);
    if (p.end) releaseAt(p);
  }
  function releaseAt(p) {
    if (front!==p) return;
    const wait=p.delayed?40-(performance.now()-p.down):0;
    if (wait>0) {setTimeout(()=>releaseAt(p),Math.ceil(wait));return;}
    push(3,p.end.x,p.end.y,p.button);
    if (p.end.x!==hover?.x || p.end.y!==hover?.y) hover=null;
    if (p.next) arrive(p.next);
    else {
      front=pointer=null;
      if (p.after) move(p.after);
    }
  }
  const point=(e,drag)=>project(getView(),canvas.getBoundingClientRect(),e.clientX,e.clientY,drag);
  function reset() {
    pointer=front=hover=null;pad.down=false;held.clear();
    push(6);
  }
  on(window,'blur',reset);
  on(canvas,'pointerleave',()=>{hover=null;});
  on(canvas,'contextmenu',e=>e.preventDefault());
  on(canvas,'pointerdown',e=>{
    e.preventDefault();
    if (!active() || (pointer && (!pointer.end || pointer.id!==e.pointerId)) || pad.down || !e.isPrimary) return;
    const pos=point(e,false);
    if (!pos) return;
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    hide();resume();
    const touch=e.pointerType==='touch';
    const p={id:e.pointerId,button:e.button,skip:touch && !pointer && skip(),touch,start:pos};
    // A second fast click can start before the first release reaches the
    // guest. Keep the two pairs in order without losing the second target.
    const previous=pointer;
    pointer=p;
    if (p.skip) return;
    if (previous) previous.next=p;
    else arrive(p);
  });
  on(canvas,'pointermove',e=>{
    if (!active() || !e.isPrimary || pad.down || pointer?.skip ||
        (pointer && pointer.id!==e.pointerId) || (e.pointerType==='touch' && !pointer)) return;
    const pos=point(e,!!pointer);
    if (pos) {
      hide();
      if (pointer?.end) {pointer.after=pos;return;}
      if (pointer && pointer.down===undefined) pointer.latest=pos;
      else move(pos);
    }
  });
  function release(e) {
    if (pointer?.id!==e.pointerId) return;
    if (pointer.end) return; // lostpointercapture after a normal release
    if (pointer.skip) {pointer=null;return;}
    if (e.type!=='pointerup') {reset();return;}
    pointer.end=point(e,true);
    if (pointer.down!==undefined) releaseAt(pointer);
  }
  for (const kind of ['pointerup','pointercancel','lostpointercapture']) on(canvas,kind,release);
  on(window,'keydown',e=>{
    if (held.has(e.code)) {e.preventDefault();return;}
    // AltGr can arrive as Ctrl+Alt on Windows. Only accept that
    // fallback when a layout actually supplied a non-ASCII character.
    const altGraph=e.key?.length===1 && (e.getModifierState?.('AltGraph') ||
      (e.ctrlKey && e.altKey && e.key.charCodeAt(0)>127));
    if (!active() || e.metaKey || e.code==='F11' || e.code==='F12' ||
        (e.ctrlKey && !altGraph && ['KeyR','KeyL','KeyT','KeyW'].includes(e.code))) return;
    if (e.target instanceof HTMLButtonElement && ['Enter','Space','Tab'].includes(e.code)) return;
    e.preventDefault();
    resume();
    if (!e.repeat && !altGraph && e.code==='KeyE' && skip()) {held.add(e.code);return;}
    const ch=e.ctrlKey && !altGraph?0:e.key.length===1?ansi.byte(e.key):({Enter:13,Escape:27,Backspace:8,Tab:9}[e.key]||0);
    push(4,keyOf(e),ch,scans[e.code]||0);
  });
  on(window,'keyup',e=>{
    if (held.delete(e.code)) {e.preventDefault();return;}
    if (!active() || e.metaKey || e.target instanceof HTMLButtonElement) return;
    push(5,keyOf(e),0,scans[e.code]||0);
  });
  function key(down,code,letter='') {
    resume();
    const ch=letter?ansi.byte(letter):({Space:32,Enter:13,Backspace:8}[code]||0);
    push(down?4:5,keyOf({code,keyCode:ansi.upper(ch)}),down?ch:0,scans[code]||0);
  }
  return {reset,key,poll(time) {
    const gp=navigator.getGamepads?.()?.find?.(g=>g && g.connected && g.mapping==='standard');
    if (!gp) {
      if (pad.down) reset();
      pad.buttons=null;hide();return;
    }
    const dt=Math.min(.05,(time-pad.last)/1000);
    pad.last=time;
    const now=gp.buttons.map(b=>b.pressed),prev=pad.buttons;
    pad.buttons=now;
    if (!prev || !active() || pointer) return;
    if (now[2] && !prev[2]) {resume();skip();}
    const dead=x=>Math.abs(x)<.18?0:Math.sign(x)*(Math.abs(x)-.18)/.82;
    const dx=dead(gp.axes[0]||0)+Number(now[15])-Number(now[14]);
    const dy=dead(gp.axes[1]||0)+Number(now[13])-Number(now[12]);
    if (dx || dy || now[0]) {
      pad.x=Math.min(W-1,Math.max(0,pad.x+dx*dt*H*.75));
      pad.y=Math.min(H-1,Math.max(0,pad.y+dy*dt*H*.75));
      virtual.hidden=false;
      hover=null;
      push(1,pad.x,pad.y);
    }
    if (!virtual.hidden) {
      const v=getView();
      virtual.style.left=(v.x+pad.x*v.sw/W)/v.w*100+'%';
      virtual.style.top=(v.y+pad.y*v.sh/H)/v.h*100+'%';
    }
    if (now[0] && !prev[0]) {resume();push(2,pad.x,pad.y,0);pad.down=true;}
    if (!now[0] && pad.down) {push(3,pad.x,pad.y,0);pad.down=false;}
    if (now[1]!==prev[1]) push(now[1]?4:5,27,27,1);
  }};
}
