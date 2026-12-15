// Fixed-width shared session channels. Only the page appends events. Only the worker removes them.
export const CTRL = { WAKE:0, IN_WRITE:1, IN_READ:2, PAUSED:3, FRAME:4, STOP:5, ANSWER:6, PALETTE:7, DIRTY:8, SKIP:9, TALK:10, PRINT:11 };
export const RING = 1024, REC = 6, W = 640, H = 480;
export function allocate(width=W,height=H) {
  return { ctrl:new SharedArrayBuffer(32*4), ring:new SharedArrayBuffer(RING*REC*4),
    pixels:new SharedArrayBuffer(width*height), palette:new SharedArrayBuffer(256*4) };
}
export function wake(ctrl) {
  Atomics.add(ctrl, CTRL.WAKE, 1);
  Atomics.notify(ctrl, CTRL.WAKE);
}
export function writer(ctrl, ring) {
  return function push(type, a=0, b=0, c=0, d=0) {
    const w=Atomics.load(ctrl,CTRL.IN_WRITE), n=(w-Atomics.load(ctrl,CTRL.IN_READ))>>>0;
    // Leave room for releases even if the player is busy reading media and a pointer generates many moves.
    if (n>=RING || (type===1 && n>=RING-32)) return false;
    const o=(w & (RING-1))*REC;
    ring[o]=type; ring[o+1]=a; ring[o+2]=b; ring[o+3]=c; ring[o+4]=d;
    Atomics.store(ctrl,CTRL.IN_WRITE,w+1);
    wake(ctrl);
    return true;
  };
}
export function reader(ctrl,ring) {
  return function poll() {
    let r=Atomics.load(ctrl,CTRL.IN_READ);
    const w=Atomics.load(ctrl,CTRL.IN_WRITE);
    if (w===r) return null;
    const out=[];
    while (r!==w) {
      const o=(r & (RING-1))*REC, t=ring[o], a=ring[o+1], b=ring[o+2], c=ring[o+3];
      if (t===1) out.push({type:'move',x:a,y:b});
      if (t===2 || t===3) out.push({type:t===2?'down':'up',x:a,y:b,button:c});
      if (t===4) out.push({type:'keydown',vk:a,ch:b,scan:c});
      if (t===5) out.push({type:'keyup',vk:a,scan:c});
      if (t===6) out.push({type:'cancel'});
      if (t===7) out.push({type:'close'});
      if (t===8) out.push({type:'command',hwnd:a,id:b});
      r=(r+1)|0;
    }
    Atomics.store(ctrl,CTRL.IN_READ,r);
    return out;
  };
}
export function requestSkip(ctrl) {
  const token=Atomics.load(ctrl,CTRL.TALK);
  if (token) {
    Atomics.store(ctrl, CTRL.SKIP, token);
    wake(ctrl);
  }
  return token;
}
export function consumeSkip(ctrl,token) {
  if (!token || Atomics.load(ctrl,CTRL.TALK)!==token) return false;
  return Atomics.compareExchange(ctrl,CTRL.SKIP,token,0)===token;
}
// Use the same physical rectangle for the compositor and inverse projection.
// Keep the original 4:3 image centered. Controls live in a free margin.
export function fit(width,height,dpr=1,left=0,top=0,right=0,bottom=0,stageWidth=W,stageHeight=H) {
  const w=Math.round(width*dpr), h=Math.round(height*dpr);
  const xRoom=w-2*Math.max(left,right)*dpr, yRoom=h-2*Math.max(top,bottom)*dpr;
  const side=xRoom*stageHeight>yRoom*stageWidth && yRoom>=208*dpr;
  const gutter=Math.round(52*dpr);
  const maxW=xRoom-(side ? 2*gutter : 0), maxH=yRoom-(side ? 0 : 2*gutter);
  const unit=Math.max(1,Math.floor(Math.min(maxW/4,maxH/3)));
  const sw=unit*4, sh=unit*3;
  return {w,h,x:Math.floor((w-sw)/2),y:Math.floor((h-sh)/2),sw,sh,side,stageWidth,stageHeight};
}
export function project(view,rect,clientX,clientY,drag=false) {
  const {stageWidth:W,stageHeight:H}=view;
  const x=((clientX-rect.left)*view.w/rect.width-view.x)*W/view.sw;
  const y=((clientY-rect.top)*view.h/rect.height-view.y)*H/view.sh;
  if (!drag && (x<0 || y<0 || x>=W || y>=H)) return null;
  return {x:Math.min(W-1,Math.max(0,Math.floor(x))),y:Math.min(H-1,Math.max(0,Math.floor(y)))};
}

// GDI's printer is a 32 bpp, top-down DIB. Canvas ImageData uses RGBA.
// Copy first so a later EndPage still sees the original BGRA device bytes.
export function printRgba(surface) {
  const rgba=surface.data.slice();
  for (let i=0;i<rgba.length;i+=4) {
    const blue=rgba[i];
    rgba[i]=rgba[i+2];
    rgba[i+2]=blue;
    rgba[i+3]=255; // A GDI DIB stores BGRX. Its reserved byte can be zero.
  }
  return rgba;
}
