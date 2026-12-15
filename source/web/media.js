import { parseAvi } from './avi.js';
import { createDsoundSink } from './dsound-sink.js';


function pcmBuffer(context,fmt,bytes) {
  const count=Math.floor(bytes.length/fmt.align);
  if (!count) return null;
  const buffer=context.createBuffer(fmt.channels,count,fmt.rate);
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  for (let c=0;c<fmt.channels;c++) {
    const out=buffer.getChannelData(c);
    if (fmt.bits===8) for (let n=0;n<count;n++) out[n]=(bytes[n*fmt.align+c]-128)/128;
    else for (let n=0;n<count;n++) out[n]=dv.getInt16(n*fmt.align+2*c,true)/32768;
  }
  return buffer;
}

// The original MCI device owns the position, duration, pauses and completion callbacks.
// Web Audio supplies the shared audio/video presentation clock.
export function mediaOutput(context,W,H) {
  const master=context.createGain(), wave=context.createGain();
  wave.connect(master);master.connect(context.destination);
  const dsound=createDsoundSink(()=>context,()=>master);
  const devices=new Map(), movies=new Map(), directTokens=new Map(), skipped=new Set();
  const totals={submits:0,resets:0,seconds:0,videoOpens:0,videoDraws:0};
  let dirty=false,pausedAt=null,pausedMs=0;
  // Browser autoplay rules can hold the AudioContext until a gesture. Use the
  // same pause-aware time base as the original worker even in a muted debug start.
  const movieClock=()=>(pausedAt??performance.now())-pausedMs;
  const position=v=>v.playing?Math.min(v.end,v.position+movieClock()-v.since):v.position;
  function playMovieSound(item) {
    if (!item.avi.pcm.length || context.state!=='running' || item.src || !item.playing) return;
    const pos=position(item);
    if (pos>=item.end) return;
    item.sound??=pcmBuffer(context,item.avi.fmt,item.avi.pcm);
    const source=context.createBufferSource();
    source.buffer=item.sound;source.connect(master);
    source.start(0,pos/1000,(item.end-pos)/1000);
    item.src=source;
  }
  const audioReady=()=>{for(const movie of movies.values()) playMovieSound(movie);};
  context.addEventListener('statechange',audioReady);
  function resetDevice(d,token=0) {
    if (!d) return;
    for (const [source,key] of d.sources) if (!token || token===key) {
      source.onended=null;
      source.stop();source.disconnect();
      d.sources.delete(source);
    }
    if (!d.sources.size) d.next=0;
  }
  function audio(msg) {
    const {h,op,token}=msg;
    const d=devices.get(h);
    if (op==='open') {
      resetDevice(d);
      devices.set(h,{fmt:msg.fmt,sources:new Map(),next:0});
    } else if (op==='volume') wave.gain.value=(msg.l+msg.r)/2;
    else if (op==='close') {resetDevice(d);devices.delete(h);}
    else if (op==='reset') {totals.resets++;resetDevice(d);}
    else if (op==='submit' && d && !skipped.has(token)) {
      const buf=pcmBuffer(context,d.fmt,msg.pcm);
      if (!buf) return;
      const source=context.createBufferSource();
      source.buffer=buf;source.connect(wave);
      const when=Math.max(context.currentTime+0.006,d.next);
      d.next=when+buf.duration;
      d.sources.set(source,token);
      source.onended=()=>{d.sources.delete(source);source.disconnect();};
      source.start(when);
      totals.submits++;totals.seconds+=buf.duration;
    }
  }
  function stopVideo(movie,posMs) {
    if (movie.src) {movie.src.stop();movie.src.disconnect();movie.src=null;}
    movie.playing=false;
    movie.position=posMs;
    dirty=true;
  }
  function video(m) {
    const {op,id,token}=m;
    const item=movies.get(id);
    if (op==='open') {
      if (item) stopVideo(item,0);
      const avi=parseAvi(m.bytes);
      const canvas=document.createElement('canvas');
      canvas.width=avi.w;canvas.height=avi.h;
      movies.set(id,{avi,canvas,ctx:canvas.getContext('2d',{alpha:false}),visible:false,
        image:new ImageData(new Uint8ClampedArray(avi.pixels.buffer),avi.w,avi.h),
        x:0,y:0,w:avi.w,h:avi.h,position:0,playing:false,token:0,name:m.name});
      totals.videoOpens++;
      return;
    }
    if (!item) return;
    if (op==='place') {Object.assign(item,{x:m.x,y:m.y,w:m.w,h:m.h,visible:m.visible});dirty=true;}
    if (op==='stop' || op==='close') {
      stopVideo(item,m.posMs||0);
      if (op==='close') movies.delete(id);
    }
    if (op==='play') {
      stopVideo(item,m.posMs);
      if (skipped.has(token)) return;
      item.token=token;
      item.position=m.posMs||0;
      item.end=m.toMs??(item.avi.frames*1000/item.avi.fps);
      item.playing=true;
      item.since=movieClock();
      playMovieSound(item);
    }
  }
  function changed() {
    for (const item of movies.values()) {
      if (!item.visible) continue;
      const time=position(item);
      const n=Math.max(0,Math.min(item.avi.frames-1,Math.floor(time*item.avi.fps/1000)));
      if (n===item.avi.frame) continue;
      item.avi.decode(n);
      item.ctx.putImageData(item.image,0,0);
      totals.videoDraws++;
      dirty=true;
    }
    const redraw=dirty;
    dirty=false;
    return redraw;
  }
  function composite(ctx,view) {
    if (!movies.size) return;
    ctx.save();
    ctx.beginPath();ctx.rect(view.x,view.y,view.sw,view.sh);ctx.clip();
    for (const {canvas,visible,x,y,w,h} of movies.values()) if (visible && w>0 && h>0)
      ctx.drawImage(canvas,view.x+x*view.sw/W,view.y+y*view.sh/H,w*view.sw/W,h*view.sh/H);
    ctx.restore();
  }
  function skip(token) {
    if (!token) return;
    skipped.add(token);
    if (skipped.size>32) skipped.delete(skipped.values().next().value);
    for (const d of devices.values()) resetDevice(d,token);
    for (const item of movies.values()) if (item.token===token && item.playing) {
      stopVideo(item,item.end);
      item.visible=false;
    }
    for (const [id,key] of directTokens) if (key===token) {
      dsound.handle({t:'stop',id});
      directTokens.delete(id);
    }
  }
  return {
    skip,changed,composite,audio,video,
    pause(value) {
      if (value && pausedAt===null) pausedAt=performance.now();
      if (!value && pausedAt!==null) {pausedMs+=performance.now()-pausedAt;pausedAt=null;}
    },
    direct(m) {
      if (m.t==='play') {
        if (skipped.has(m.token)) return;
        directTokens.set(m.id,m.token);
      } else if (m.t==='free' || m.t==='stop') directTokens.delete(m.id);
      dsound.handle(m);
    },
    mute(value){master.gain.value=value?0:1;},
    beep(){
      const osc=context.createOscillator(), gain=context.createGain();
      gain.gain.value=.08;osc.connect(gain);gain.connect(master);
      osc.start();osc.stop(context.currentTime+.12);
    },
    stats(){
      let waveBytes=0,videoBytes=0,playing=0;
      for (const d of devices.values()) for (const src of d.sources.keys()) {
        playing++;
        waveBytes+=src.buffer.length*src.buffer.numberOfChannels*4;
      }
      const videos=[];
      for (const v of movies.values()) {
        videoBytes+=v.avi.decoderBytes+v.avi.bytes+v.avi.pcm.length+v.avi.pixels.byteLength*2+(v.sound?v.sound.length*v.sound.numberOfChannels*4:0);
        videos.push({name:v.name,frame:v.avi.frame,visible:v.visible,playing:v.playing});
      }
      return {...totals,waveBytes,videoBytes,playing,videos,dsound:dsound.stats(),context:context.state};
    },
    close(){
      context.removeEventListener('statechange',audioReady);
      for (const d of devices.values()) resetDevice(d);
      for (const v of movies.values()) stopVideo(v,0);
      dsound.reset();devices.clear();movies.clear();master.disconnect();
    }
  };
}
