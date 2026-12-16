import { decodeMsChunk, msFormat } from './adpcm.js';
// Authorware WinMM PCM queues, multimedia clock, timers and RIFF navigation.
export function installWinmm(m, host) {
  const { u8, u16, u32, i32 } = m;
  const W = 'WINMM.DLL!';
  const log = (s) => host.log(s);

  m.api(W + 'timeGetTime', 0, () => { host.pollAsync(); return host.nowMs() >>> 0; });
  m.api(W + 'timeBeginPeriod', 1, () => 0);
  m.api(W + 'timeEndPeriod', 1, () => 0);
  m.api(W + 'timeGetDevCaps', 2, (p, n) => { u32[p >> 2] = 1; u32[(p + 4) >> 2] = 1000000; return 0; });
  // Multimedia timers: callbacks run at the title's next wait or clock query, never re-entrantly.
  const timers = new Map();
  let nextTimer = 1;
  m.api(W + 'timeSetEvent', 5, (delay, res, proc, user, flags) => {
    const id = nextTimer++;
    timers.set(id, { due: host.nowMs() + delay, delay: Math.max(1, delay), proc, user, periodic: (flags & 1) !== 0, callbackFn: !(flags & 0x30) });
    if (host.traceAudio) log(`timeSetEvent ${delay} ms periodic=${flags & 1}`);
    return id;
  });
  m.api(W + 'timeKillEvent', 1, (id) => (timers.delete(id) ? 0 : 97));
  let inAsync = false;

  // --- waveOut -------------------------------------------------------------------
  const WOM_OPEN = 0x3BB, WOM_CLOSE = 0x3BC, WOM_DONE = 0x3BD;
  const devices = new Map();
  let nextDev = 0xA000;
  const notify = (d, msg, p1) => {
    const kind = d.flags & 0x70000;
    if (kind === 0x30000 && d.callback) m.call(d.callback, [d.h, msg, d.instance, p1, 0]);
    else if (kind === 0x10000 && d.callback) host.postMessage(d.callback, msg, d.h, p1);
  };
  m.api(W + 'waveOutGetDevCapsA', 3, (id, p, n) => {
    const tmp = new Uint8Array(52);
    const v = new DataView(tmp.buffer);
    v.setUint16(0, 1, true); v.setUint16(2, 1, true); v.setUint32(4, 0x0400, true);
    const name = 'Web Audio';
    for (let k = 0; k < name.length; k++) tmp[8 + k] = name.charCodeAt(k);
    v.setUint32(40, 0xFFF, true);        // all standard PCM formats
    v.setUint16(44, 2, true);
    v.setUint32(48, 0x0C, true);         // WAVECAPS_VOLUME | WAVECAPS_LRVOLUME
    u8.set(tmp.subarray(0, Math.min(n, 52)), p);
    return 0;
  });
  m.api(W + 'waveOutOpen', 6, (pH, id, pFmt, callback, instance, flags) => {
    const fmt = { tag: u16[pFmt >> 1], channels: u16[(pFmt + 2) >> 1], rate: u32[(pFmt + 4) >> 2], align: u16[(pFmt + 12) >> 1], bits: u16[(pFmt + 14) >> 1] };
    const codec=fmt.tag===2 ? msFormat(m.view,pFmt,fmt) : null;
    if (fmt.tag !== 1 && !codec) { if (host.traceAudio) log('waveOutOpen unsupported '+JSON.stringify(fmt)); return 32; }
    if (flags & 1) return 0;                           // WAVE_FORMAT_QUERY
    const h = nextDev;
    nextDev += 4;
    const d = { h, fmt, codec, callback, instance, flags, queue: [], queueEnd: 0, submitted: 0, paused: false };
    // A few dialogues start *before* a noninterruptible sprite. The
    // authored conditional response listens for a change of MediaPlaying
    // after that sprite. Ending the device early loses this edge. Silence
    // the voice immediately, but preserve its original device clock here.
    const path = host.pendingWavePath || '';
    host.pendingWavePath = null;
    // Some editions put the four-digit cue inside a speaker folder.
    // These waits precede a sprite, the saved-player selector or the
    // difficulty buttons. A premature WOM_DONE consumes the next click.
    const cue = path.replace(/\\/g, '/').replace(/([a-z0-9]{3})\/(\d{4}\.wav)$/i, '$1_$2');
    d.unnamed = !path;
    // This English recording ends 17 ms before the pizza animation's
    // SyncWait. Let the following voice wait subscribe before completion.
    d.shortPizza = host.profile.id === 250 && fmt.rate === 44100 && fmt.channels === 1 && /(?:^|\/)T16_0050\.WAV$/i.test(cue);
    d.timedAnimation = /(?:^|\/)(?:B[0O]3_(?:0100|0520)|B[0O]7_0100|B12_0860|S[0O]7_(?:0100|0175)|T26_0180|S[0O]9_(?:0130|0910)|B53_0060|F09_(?:0060|0140)|F15_0040|H07_(?:0030|0110|0170|0200)|H09_(?:0065|0140|0150|0210|0240|0250)|T[0O]9_(?:0140|0490|0530)|T1[0O]_(?:0050|0120|0130|0150|0170|0180|0190|1070|1075|1078)|T16_00[3568]0|T23_0020|T24_0235|M10_(?:01[67]0|0200|0570)|M21_1890|T33_0050|H17_01[2345]0|L25_0014|S22_0030|S25_0050|S29_(?:0080|0230)|HX1_(?:0150|0800)|T[O0]1_(?:0115|0200|0250|0260|0320)|L(?:[O0]1|02)_0130)\.WAV$/i.test(cue);
    // In the classroom, these lines start before a turn or other
    // animation. The following voice wait is only installed afterwards.
    // Muting a skipped line must still let the movie finish first.
    if (host.profile.issue === 8 &&
        /(?:^|\/)H[0O]8_(?:0040|0050|0060|0070|0075|0080|0100|0130|0210|0220|0240|0280|0340|0360|0400|0420|0440|0460|0490|0630|0650|0840)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // The birthday dialogue on return animates before the program
    // starts waiting for its completion. Honour a skip by muting it.
    if (host.profile.issue === 15 && /(?:^|\/)H15_(?:0490|0502)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // The farm hub only starts watching for completion after the
    // animation and a wait of one to 1.5 seconds. A toolbar click
    // cannot advance a stalled speech interaction on the stage.
    if (host.profile.issue === 10 && /(?:^|\/)H10_(?:0040|0190|0220|0280)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // Tim 36 starts a multiplication hint and changes screens
    // before waiting for that hint. Keep the complete sequence in sync.
    if (host.profile.issue === 36 && /(?:^|\/)T36_0(?:6[7-9]|[78]\d|90)0\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // The opening domino on each board can be dragged during the
    // spoken prompt. Preserve handoff to the answer check on skip.
    if (host.profile.issue === 5 && /(?:^|\/)T[0O]5_(?:022[345]|0230|0240)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // Milly's Hard pen demonstration waits eight seconds before it
    // starts listening for WOM_DONE. Dutch 10 stops at 7.885 seconds.
    d.shortPenCue = host.profile.issue === 10 && host.profile.language === 'nl' &&
      /(?:^|\/)M10_0200\.WAV$/i.test(cue) && fmt.rate === 44100 && fmt.bits === 16 && fmt.channels === 1;
    // These four players wait for Biff's intro audio after the
    // animation. The English recording ends before that wait begins.
    const biffIntro = host.profile.issue === 12 && [143, 209, 272, 475].includes(host.profile.id) &&
      /(?:^|\/)B12_0030\.WAV$/i.test(cue);
    if (biffIntro) d.timedAnimation = true;
    d.shortBiff = biffIntro && host.profile.id === 475 &&
      fmt.rate === 44100 && fmt.bits === 16 && fmt.channels === 1;
    // These versions of Sue's questions arm the audio completion
    // listener only after a timed animation. Keep the device running
    // when the user skips speech. Split recordings have no such wait.
    if (host.profile.issue === 15 && [146, 212, 249, 275, 328, 478, 497].includes(host.profile.id) &&
      /(?:^|\/)S15_(?:0180|0190|0260|0270|0300|0310|0340|0350|0380|0390|0420|0430|0460)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // Sue's two jumping animations can finish after a voice skip
    // and begin waiting for an event already consumed. The Dutch
    // versions only listen after Karl's jump, the second clip.
    if (host.profile.issue === 17 && (/(?:^|\/)S17_0015\.WAV$/i.test(cue) ||
        (host.profile.language !== 'nl' && /(?:^|\/)S17_0010\.WAV$/i.test(cue))))
      d.timedAnimation = true;
    // These players wait for the voice event after each pair of
    // movements during the repeat reward. Spanish and Portuguese
    // recordings can end before the corresponding listener is active.
    if (host.profile.issue === 17 && [20, 61, 76, 91, 92, 214, 251, 387, 430].includes(host.profile.id)) {
      const dance = /(?:^|\/)S17_(04[2345]0)\.WAV$/i.exec(cue);
      if (dance) {
        d.timedAnimation = true;
        if (fmt.rate === 22050 && fmt.channels === 1) {
          const lastFrames = host.profile.language === 'es'
            ? { '0420':57684, '0430':57684, '0450':45540 }
            : host.profile.id === 430 ? { '0420':43008, '0430':60416, '0450':43520 } : {};
          d.danceFrames = lastFrames[dance[1]];
          d.danceMinMs = dance[1] === '0450' ? 2900 : 3150;
        }
      }
    }
    // The rhythm train holds an arrow on screen until the recording
    // ends. Six issue 30 editions name this cue F31, also used elsewhere.
    // Two Russian jungle narrations use the playback clock for SyncWait.
    // Italian 35 waits for speech after a timed animation at each
    // of the four introductions. Deliver the event after the wait.
    if (host.profile.id === 170 && /(?:^|\/)M35_(?:0050|0070|0090|0110)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // Some opening sequences arm the voice wait after a timed movement.
    // The toolbar lies outside the continue region. Keep delivery of the
    // audio completion event aligned even if the player never clicks there.
    if (/(?:^|\/)(?:H11_(?:0080|0120|0130|0140|0160|0170|0180|0190|0210|0300|0310|0520|0540|0560|0580)|H12_(?:0090|0200|0300|0360)|H13_0060|H14_(?:0180|0630)|H17_(?:0160|0270|0450|0570|0660)|H18_(?:0060|0070|0090|0150|0300|0330|0380|0440|0515|0530|0540|0595|0610)|H20_(?:0030|0090|0180|0200|0230|0250|0400|0410)|H25_(?:0100|0260|0570|0690)|H35_(?:0190|0620)|H56_0170|H57_0200|H50_(?:0050|0100|0180|0230|0310|0370|0640))\.WAV$/i.test(cue))
      d.timedAnimation = true;
    if (host.profile.issue === 26 &&
        /(?:^|\/)H26_(?:0040|0050|0070|0090|0110|0130|0140|0150|0180|0190|0200|0270|0290|0295|0298)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    if (host.profile.id === 285 && /(?:^|\/)H25_(?:0100|0260)\.WAV$/i.test(cue)) d.timedAnimation = true;
    if (host.profile.issue === 30 && /(?:^|\/)F3[01]_0065\.WAV$/i.test(cue)) d.timedAnimation = true;
    // These translations split the demonstration of dragging the sun
    // into two lines. Both finish their motion before waiting for sound.
    if ([178,234,454].includes(host.profile.id) && /(?:^|\/)F41_(?:0080|0085)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // Biff in 8 and Tim in 11 wait for the movement before the
    // speech completion event. Preserve its time even after a skip.
    if ((host.profile.issue === 8 && /(?:^|\/)B[O0]8_00[156]0\.WAV$/i.test(cue)) ||
        (host.profile.issue === 11 && /(?:^|\/)T11_0105\.WAV$/i.test(cue)))
      d.timedAnimation = true;
    // The pool story waits for speech after navigating the sprites.
    // Keep completion after the lip movements even on a speech skip.
    if (host.profile.issue === 43 && /(?:^|\/)H43_(?:0495|0530|0655|0695)\.WAV$/i.test(cue))
      d.timedAnimation = true;
    // Several animal descriptions end before the animated lip sync has
    // registered its wait. Preserve the final device callback through that
    // point for both short recordings and deliberate narration skips.
    if (host.profile.issue === 8 && /(?:^|\/)B[O0]8_(?:0220|0510)\.WAV$/i.test(cue)) d.timedAnimation = true;
    if (host.profile.issue === 8 && host.profile.id !== 139) {
      const match = /(?:^|\/)B[O0]8_(01[3-9]0|0200|021[0246])\.WAV$/i.exec(cue);
      if (match) {
        d.timedAnimation = true;
        const bounds = {
          '0130': [[291456, 16130], [296000, 16130], [340480, 16130], [534318, 16130]],
          '0140': [[919492, 21030]],
          '0150': [[368800, 16830], [683459, 16830]],
          '0160': [[476606, 13330]],
          '0170': [[430567, 11830]],
          '0180': [[333056, 15330], [334400, 15330], [558273, 15330]],
          '0190': [[566201, 13830]],
          '0200': [[421512, 11830]],
          '0210': [[667945, 15830]],
          '0212': [[441333, 10330]],
          '0214': [[356864, 17330], [368000, 17330]],
          '0216': [[383193, 12330]]
        };
        d.coatFrames = bounds[match[1]];
      }
    }
    if (host.traceAudio && path) log('waveOut source ' + path + ' synchronized=' + d.timedAnimation);
    devices.set(h, d);
    host.audio.open(h, codec ? { ...fmt, tag:1, align:2*fmt.channels, bits:16 } : fmt);
    if (pH) u32[pH >> 2] = h;
    log(`waveOutOpen ${fmt.rate} Hz ${fmt.bits}-bit ${fmt.channels} ch`);
    notify(d, WOM_OPEN, 0);
    return 0;
  });
  m.api(W + 'waveOutPrepareHeader', 3, (h, p) => { u32[(p + 16) >> 2] |= 2; return 0; });
  m.api(W + 'waveOutUnprepareHeader', 3, (h, p) => {
    if (u32[(p + 16) >> 2] & 0x10) return 33;          // WAVERR_STILLPLAYING
    u32[(p + 16) >> 2] &= ~2;
    return 0;
  });
  m.api(W + 'waveOutWrite', 3, (h, p) => {
    const d = devices.get(h);
    if (!d) return 5;
    const data = u32[p >> 2];
    const len = u32[(p + 4) >> 2];
    // The scarecrow ladder is embedded in the presentation. Some players
    // submit the same sample as 20,480 + 20,480 + 13,568 bytes.
    if (d.unnamed && d.fmt.rate===11025 && d.fmt.bits===8 && d.fmt.channels===1) {
      d.queuedBytes=(d.queuedBytes||0)+len;
      if (d.queuedBytes===54528) d.timedAnimation=true;
    }
    u32[(p + 16) >> 2] = (u32[(p + 16) >> 2] | 0x10) & ~1;      // WHDR_INQUEUE, not DONE
    const now = host.nowMs();
    const samples=d.codec ? decodeMsChunk(d,u8.subarray(data,data+len)) : null;
    const frames=samples ? samples.byteLength/(d.fmt.channels*2) : len/d.fmt.align;
    const ms = frames * 1000 / d.fmt.rate;
    if (!d.token && !d.skipping) d.token=host.startMedia();
    const start = Math.max(now, d.queueEnd);
    d.submitted += ms;
    d.queueEnd = d.skipping && !d.timedAnimation ? now : start + ms;
    // Hold only the last header of each short recording. Keep the sample
    // count, playback position and already queued buffer times intact.
    const sentFrames = Math.round(d.submitted * d.fmt.rate / 1000);
    const coat = d.coatFrames?.find(([n]) => n === sentFrames);
    const extra = coat ? Math.max(0, coat[1] - d.submitted) :
      d.shortPizza && sentFrames === 288128 ? 230 :
      d.shortPenCue && sentFrames === 347740 ? 300 :
      d.shortBiff && sentFrames === 204212 ? 450 :
      d.danceFrames === sentFrames ? Math.max(0, d.danceMinMs - d.submitted) : 0;
    d.queue.push({ p, end: d.queueEnd + extra });
    // the samples are copied out now: the title may reuse the buffer once it is returned
    if (!d.skipping) host.audio.submit(h, samples ?? u8.slice(data, data + len), start - now);
    if (host.traceAudio) log(`waveOutWrite ${h.toString(16)} ${len} bytes (${ms.toFixed(1)} ms), queued ${d.queue.length}, ahead ${(d.queueEnd - now).toFixed(0)} ms`);
    return 0;
  });
  const finish = (d, upTo) => {
    while (d.queue.length && d.queue[0].end <= upTo) {
      const b = d.queue.shift();
      u32[(b.p + 16) >> 2] = (u32[(b.p + 16) >> 2] & ~0x10) | 1;
      notify(d, WOM_DONE, b.p);
    }
  };
  m.api(W + 'waveOutGetNumDevs', 0, () => 1);
  m.api(W + 'waveOutPause', 1, (h) => (devices.has(h) ? 0 : 5));
  m.api(W + 'waveOutRestart', 1, (h) => (devices.has(h) ? 0 : 5));
  m.api(W + 'waveOutReset', 1, (h) => {
    const d = devices.get(h);
    if (!d) return 5;
    if (host.traceAudio) log('waveOutReset ' + h.toString(16) + ' queued ' + d.queue.length);
    host.endMedia(d.token);
    d.token=0; d.skipping=false; d.tail=null; d.loopPacket=null;
    host.audio.reset(h);
    d.submitted = d.queueEnd = 0;
    d.queuedBytes=0;
    if (d.unnamed) d.timedAnimation=false;
    finish(d, Infinity);
    return 0;
  });
  m.api(W + 'waveOutClose', 1, (h) => {
    const d = devices.get(h);
    if (!d) return 5;
    if (d.queue.length) return 33;
    if (host.traceAudio) log('waveOutClose ' + h.toString(16));
    host.endMedia(d.token);
    host.audio.close(h);
    devices.delete(h);
    notify(d, WOM_CLOSE, 0);
    return 0;
  });
  m.api(W+'waveOutGetPosition',3,(h,p,n)=>{
    const d=devices.get(h);
    if(!d)return 5;
    if(n<8)return 11;
    const ms=Math.max(0,d.submitted-Math.max(0,d.queueEnd-host.nowMs()));
    const sample=Math.floor(ms*d.fmt.rate/1000+0.001);
    const kind=m.view.getUint32(p,true);
    if(kind!==2 && kind!==4)m.view.setUint32(p,1,true);
    m.view.setUint32(p+4,kind===4?Math.floor(sample*d.fmt.align/(d.codec?.samples ?? 1)):kind===2?sample:Math.floor(ms),true);
    return 0;
  });
  m.api(W+'waveOutGetID',2,(h,p)=>{if(!devices.has(h))return 5;m.view.setUint32(p,0,true);return 0;});
  m.api(W+'waveOutSetPlaybackRate',2,(h,rate)=>{
    if(!devices.has(h))return 5;
    return rate===65536?0:8;
  });
  m.api(W+'waveOutGetPlaybackRate',2,(h,p)=>{
    if(!devices.has(h))return 5;
    m.view.setUint32(p,65536,true);return 0;
  });
  let volume = 0xFFFFFFFF;
  m.api(W + 'waveOutGetVolume', 2, (h, p) => { u32[p >> 2] = volume; return 0; });
  m.api(W + 'waveOutSetVolume', 2, (h, v) => { volume = v >>> 0; host.audio.setVolume((v & 0xFFFF) / 0xFFFF, ((v >>> 16) & 0xFFFF) / 0xFFFF); return 0; });

  /** Delivers finished wave buffers and due timers. Called from the title's waits and clock reads. */
  host.pollAsync = () => {
    if (inAsync) return;
    if (!devices.size && !timers.size) return;
    inAsync = true;
    try {
      const now = host.nowMs();
      for (const d of devices.values()) {
        // A clip spans multiple WAVEHDRs. Notify the player for every buffer
        // including refills, so authored completion runs through its normal path.
        if (d.token && host.consumeSkip(d.token)) {
          host.endMedia(d.token);d.token=0;
          d.skipping=true;
          host.audio.reset(d.h);
          if (!d.timedAnimation) {
            d.queueEnd=now;
            for (const b of d.queue) b.end=now;
          }
        }
        if (d.queue.length && d.queue[0].end<=now) finish(d,now);
      }
      for (const [id, t] of timers) {
        if (t.due > now) continue;
        if (t.periodic) t.due = Math.max(t.due + t.delay, now - t.delay); else timers.delete(id);
        if (t.callbackFn) m.call(t.proc, [id, 0, t.user, 0, 0]);
      }
    } finally {
      inAsync = false;
    }
  };
  /** Earliest time something asynchronous is due, for blocking waits. */
  const earlierDue = host.nextAsyncDue;
  host.nextAsyncDue = () => {
    let due = earlierDue();
    for (const d of devices.values()) if (d.queue.length) due = Math.min(due, d.queue[0].end);
    for (const t of timers.values()) due = Math.min(due, t.due);
    return due;
  };

  // --- mmio ----------------------------------------------------------------------
  const files = new Map();
  let nextMmio = 0xB000;
  m.api(W + 'mmioOpenA', 3, (pName, pInfo, flags) => {
    const { vfs } = host;
    if (!pName) {
      // memory file: MMIOINFO.fccIOProc 'MEM ' with pchBuffer/cchBuffer
      if (pInfo && u32[(pInfo + 4) >> 2] === 0x204D454D) {
        const h = nextMmio; nextMmio += 4;
        files.set(h, { mem: u32[(pInfo + 24) >> 2], size: u32[(pInfo + 20) >> 2], pos: 0 });
        return h;
      }
      log('mmioOpen without a file name: unsupported I/O procedure');
      if (pInfo) u32[(pInfo + 12) >> 2] = 257;
      return 0;
    }
    const path = host.fullPath(m.cstr(pName));
    if (flags & 0x100) { m.writeCStr(pName, path, 128); return 1; }          // MMIO_PARSE
    let st = vfs.stat(path);
    if (flags & 0x4000) return st && !st.dir ? 1 : 0;                        // MMIO_EXIST
    if (flags & 0x200) return vfs.remove(path) ? 1 : 0;                      // MMIO_DELETE
    if (flags & 0x1000) { vfs.create(path); st = vfs.stat(path); }           // MMIO_CREATE
    if (!st || st.dir) {
      if (host.traceFiles) log('mmioOpen ' + path + ' -> not found');
      if (pInfo) u32[(pInfo + 12) >> 2] = 257;                               // MMIOERR_FILENOTFOUND
      return 0;
    }
    if ((flags & 3) && st.readOnly) { if (pInfo) u32[(pInfo + 12) >> 2] = 260; return 0; }
    const h = nextMmio;
    nextMmio += 4;
    files.set(h, { st, pos: 0, write: (flags & 3) !== 0 });
    if (path.endsWith('.WAV')) host.pendingWavePath = path;
    host.lastWav = path;            // the DirectSound Xtra opens a WAV, reads it, then makes its buffer (dsound.js names the buffer after it)
    if (host.traceFiles) log('mmioOpen ' + path + ' -> ' + h.toString(16));
    return h;
  });
  m.api(W + 'mmioClose', 2, (h) => {
    const f = files.get(h);
    if (!f) return 5;
    if (f.dirty) host.vfs.flush(f.st);
    files.delete(h);
    return 0;
  });
  m.api(W + 'mmioRead', 3, (h, buf, n) => {
    const f = files.get(h);
    if (!f) return -1;
    n |= 0;
    const size = f.st ? host.vfs.size(f.st) : f.size;
    const got = Math.max(0, Math.min(n, size - f.pos));
    if (got) { if (f.st) host.vfs.read(f.st, f.pos, got, u8, buf); else u8.copyWithin(buf, f.mem + f.pos, f.mem + f.pos + got); }
    f.pos += got;
    return got;
  });
  m.api(W + 'mmioWrite', 3, (h, buf, n) => {
    const f = files.get(h);
    if (!f || !f.st || !f.write) return -1;
    host.vfs.write(f.st, f.pos, u8.subarray(buf, buf + n));
    f.pos += n;
    f.dirty = true;
    return n;
  });
  m.api(W + 'mmioSeek', 3, (h, off, origin) => {
    const f = files.get(h);
    if (!f) return -1;
    const size = f.st ? host.vfs.size(f.st) : f.size;
    const np = (origin === 0 ? 0 : origin === 1 ? f.pos : size) + (off | 0);
    if (np < 0) return -1;
    f.pos = np;
    return np;
  });
  // RIFF chunk navigation (the DirectSound Xtra reads WAVE files with mmioDescend/mmioAscend).
  const rd32 = (f, pos) => { const b = new Uint8Array(4); const size = f.st ? host.vfs.size(f.st) : f.size; if (pos + 4 > size) return null; if (f.st) host.vfs.read(f.st, pos, 4, b, 0); else b.set(u8.subarray(f.mem + pos, f.mem + pos + 4)); return (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0; };
  m.api(W + 'mmioDescend', 4, (h, pck, pParent, flags) => {
    const f = files.get(h);
    if (!f) return 5;
    const size = f.st ? host.vfs.size(f.st) : f.size;
    const end = pParent ? u32[(pParent + 12) >> 2] + u32[(pParent + 4) >> 2] : size;
    const want = u32[pck >> 2], wantType = u32[(pck + 8) >> 2];
    const RIFF = 0x46464952, LIST = 0x5453494C;
    for (;;) {
      if (f.pos + 8 > end) return 265;                       // MMIOERR_CHUNKNOTFOUND
      const id = rd32(f, f.pos), len = rd32(f, f.pos + 4);
      if (id === null || len === null) return 265;
      let dataOff = f.pos + 8, type = 0;
      if (id === RIFF || id === LIST) { type = rd32(f, dataOff) || 0; }
      const match = flags & 0x20 ? id === RIFF && type === wantType
        : flags & 0x40 ? id === LIST && type === wantType
        : flags & 0x10 ? id === want : true;
      if (match) {
        u32[pck >> 2] = id; u32[(pck + 4) >> 2] = len; u32[(pck + 8) >> 2] = type; u32[(pck + 12) >> 2] = dataOff; u32[(pck + 16) >> 2] = 0;
        f.pos = dataOff + (type ? 4 : 0);
        return 0;
      }
      f.pos = dataOff + len + (len & 1);
    }
  });
  m.api(W + 'mmioAscend', 3, (h, pck) => {
    const f = files.get(h);
    if (!f) return 5;
    const len = u32[(pck + 4) >> 2];
    f.pos = u32[(pck + 12) >> 2] + len + (len & 1);
    return 0;
  });
  m.api(W + 'mmioGetInfo', 3, (h, p) => {
    const f = files.get(h);
    if (!f) return 5;
    u8.fill(0, p, p + 72);
    u32[(p + 4) >> 2] = f.st ? 0x20534F44 : 0x204D454D;       // 'DOS ' / 'MEM '
    // Unbuffered file: the current position is lBufOffset + (pchNext - pchBuffer), which is how
    // the player computes its 'tell'.
    i32[(p + 40) >> 2] = f.pos;
    i32[(p + 44) >> 2] = f.pos;
    u32[(p + 68) >> 2] = h;
    return 0;
  });

  // --- MCI and MIDI: no such devices ---------------------------------------------------
  // MCI: source/host/mci.js
  m.api(W + 'midiOutOpen', 5, () => { log('midiOutOpen: no MIDI device'); return 6; });   // MMSYSERR_NODRIVER
  m.api(W + 'midiOutClose', 1, () => 5);
  m.api(W + 'midiOutShortMsg', 2, () => 5);
  m.api(W + 'DefDriverProc', 5, () => 0);
}
