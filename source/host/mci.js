// WinMM digital video for Authorware A4VFW32 and its VFW movie devices.
// The device keeps MCI's state and clock here, on the game thread: mode, position, the time format
// and the MM_MCINOTIFY that ends a PLAY ... NOTIFY. What MCIAVI drew into its own child window is
// drawn by the page (platform.video): it gets the file once at OPEN and is told where the window
// is, whether it shows, and from where and when the film plays. See docs/recompiler.md, "MCI video".
//
// MCI constants: mmsystem.h / digitalv.h.

const MCI_OPEN = 0x803, MCI_CLOSE = 0x804, MCI_PLAY = 0x806, MCI_SEEK = 0x807, MCI_STOP = 0x808,
  MCI_PAUSE = 0x809, MCI_INFO = 0x80A, MCI_GETDEVCAPS = 0x80B, MCI_SET = 0x80D, MCI_STATUS = 0x814,
  MCI_CUE = 0x830, MCI_REALIZE = 0x840, MCI_WINDOW = 0x841, MCI_PUT = 0x842, MCI_WHERE = 0x843,
  MCI_UPDATE = 0x854, MCI_RESUME = 0x855, MCI_SIGNAL = 0x81D, MCI_CONFIGURE = 0x87A, MCI_SETAUDIO = 0x873,
  MCI_SETVIDEO = 0x876;
const MCI_NOTIFY = 1, MCI_WAIT = 2, MCI_FROM = 4, MCI_TO = 8, MCI_TEST = 0x20;
const MCI_OPEN_ELEMENT = 0x200, MCI_OPEN_ALIAS = 0x400, MCI_OPEN_TYPE = 0x2000, MCI_OPEN_TYPE_ID = 0x1000;
const MCI_DGV_OPEN_PARENT = 0x20000;
const MCI_SEEK_TO_START = 0x100, MCI_SEEK_TO_END = 0x200;
const MCI_SET_TIME_FORMAT = 0x400;
const MCI_STATUS_ITEM = 0x100;
const MCI_WINDOW_HWND = 0x10000, MCI_WINDOW_STATE = 0x40000;
const MCI_RECT_SOURCE = 0x20000, MCI_RECT_DEST = 0x40000;
const MM_MCINOTIFY = 0x3B9, NOTIFY_SUCCESSFUL = 1, NOTIFY_SUPERSEDED = 2, NOTIFY_ABORTED = 4;
const MODE_STOP = 525, MODE_PLAY = 526, MODE_PAUSE = 529;
const FORMAT_MS = 0, FORMAT_FRAMES = 3;
const ERR_FILE_NOT_FOUND = 275, ERR_INVALID_DEVICE = 257, ERR_UNSUPPORTED = 274, ERR_NO_DEVICE = 306;

/** RIFF AVI header fields the device needs (avih, the video strh/strf); the page parses the rest. */
export function aviInfo(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (b.length < 64 || tag(0) !== 'RIFF' || tag(8) !== 'AVI ') return null;
  const info = { usPerFrame: 0, frames: 0, width: 0, height: 0, fourcc: '' };
  const walk = (o, end) => {
    while (o + 8 <= end) {
      const id = tag(o), size = dv.getUint32(o + 4, true);
      if (id === 'LIST') { const kind = tag(o + 8); if (kind === 'hdrl' || kind === 'strl') walk(o + 12, o + 8 + size); }
      else if (id === 'avih') { info.usPerFrame = dv.getUint32(o + 8, true); info.frames = dv.getUint32(o + 24, true); info.width = dv.getUint32(o + 40, true); info.height = dv.getUint32(o + 44, true); }
      else if (id === 'strh' && tag(o + 8) === 'vids') info.fourcc = tag(o + 12);
      o += 8 + size + (size & 1);
    }
  };
  walk(12, b.length);
  return info.frames && info.usPerFrame ? info : null;
}

export function installMci(m, host) {
  const { u8, u32 } = m;
  const W = 'WINMM.DLL!';
  const { vfs } = host;
  const video = host.videoSink || null;           // platform.video: the page's player, or none (headless)
  const trace = (s) => { if (host.traceMci) host.log(`mci ${s}`); };
  const devices = new Map();
  let nextId = 1;

  const lengthMs = (d) => Math.round(d.frames * d.usPerFrame / 1000);
  /** The position now, in milliseconds from the start of the film. */
  const posMs = (d) => {
    if (d.mode !== MODE_PLAY) return d.pos;
    const p = d.pos + (host.nowMs() - d.since);
    return Math.min(p, d.toMs);
  };
  const toUnits = (d, ms) => (d.format === FORMAT_FRAMES ? Math.min(d.frames, Math.floor(ms * 1000 / d.usPerFrame)) : Math.round(ms));
  const fromUnits = (d, v) => (d.format === FORMAT_FRAMES ? Math.round(v * d.usPerFrame / 1000) : v);
  const notify = (d, code) => {
    if (!d.notifyHwnd) return;
    const hwnd = d.notifyHwnd;
    d.notifyHwnd = 0;
    trace(`notify ${code} -> hwnd ${hwnd.toString(16)}`);
    host.postMessage(hwnd, MM_MCINOTIFY, code, d.id);
  };
  const tell = (d, op, extra = {}) => { if (video && d.file) video({ op, id: d.id, ...extra }); };
  /** Where the film shows on the 640x480 screen: the parent window's client origin plus the PUT rectangle. */
  const place = (d) => {
    const [ox, oy] = host.clientOrigin ? host.clientOrigin(d.parent) : [0, 0];
    const r = d.dest || { l: 0, t: 0, r: d.width, b: d.height };
    tell(d, 'place', { x: ox + r.l, y: oy + r.t, w: r.r - r.l, h: r.b - r.t, visible: d.visible });
  };
  const stopAt = (d, ms, mode) => { host.endMedia(d.token); d.pos = ms; d.mode = mode; tell(d, 'stop', { posMs: ms }); };

  // PLAY ... NOTIFY ends when the clock passes the end: checked at the game's waits and clock reads
  const prevPoll = host.pollAsync;
  host.pollAsync = () => {
    prevPoll();
    for (const d of devices.values()) {
      if (d.mode === MODE_PLAY && (host.consumeSkip(d.token) || host.nowMs() - d.since + d.pos >= d.toMs)) {
        stopAt(d, d.toMs, MODE_STOP);
        trace(`#${d.id} reached ${d.toMs} ms`);
        notify(d, NOTIFY_SUCCESSFUL);
      }
    }
  };
  const prevDue = host.nextAsyncDue;
  host.nextAsyncDue = () => {
    let due = prevDue();
    for (const d of devices.values()) if (d.mode === MODE_PLAY) due = Math.min(due, d.since + d.toMs - d.pos);
    return due;
  };

  const close = (d) => {
    if (d.mode === MODE_PLAY) notify(d, NOTIFY_ABORTED);
    host.endMedia(d.token);
    tell(d, 'close');
    devices.delete(d.id);
  };

  const commands = {
    [MCI_OPEN]: (_, flags, p) => {
      const type = flags & MCI_OPEN_TYPE && !(flags & MCI_OPEN_TYPE_ID) ? m.cstr(u32[(p + 8) >> 2]) : '';
      const element = flags & MCI_OPEN_ELEMENT ? m.cstr(u32[(p + 12) >> 2]) : '';
      trace(`open type=${type} element=${element} flags=${flags.toString(16)}`);
      if (type && !/^(avivideo|digitalvideo)$/i.test(type)) return ERR_NO_DEVICE;
      // A4VFW32 opens an empty device to query capabilities before opening the file.
      if (!element) {
        if (!type) return ERR_NO_DEVICE;
        const id = nextId++;
        devices.set(id, {id, file:'', frames:0, usPerFrame:1, mode:MODE_STOP, pos:0, format:FORMAT_FRAMES});
        u32[(p + 4) >> 2] = id;
        return 0;
      }
      const st = vfs.stat(host.fullPath ? host.fullPath(element) : element);
      if (!st) return ERR_FILE_NOT_FOUND;
      const n = vfs.size(st);
      const bytes = new Uint8Array(n);
      vfs.read(st, 0, n, bytes, 0);
      const info = aviInfo(bytes);
      if (!info) return 296;                                   // MCIERR_INVALID_FILE
      const d = { id: nextId++, file: element, ...info, mode: MODE_STOP, pos: 0, since: 0, toMs: 0, format: FORMAT_FRAMES,
        parent: flags & MCI_DGV_OPEN_PARENT ? u32[(p + 24) >> 2] : 0, dest: null, visible: true, notifyHwnd: 0 };
      d.toMs = lengthMs(d);
      devices.set(d.id, d);
      u32[(p + 4) >> 2] = d.id;
      if (video) video({ op: 'open', id: d.id, name: element, bytes: bytes.slice() });
      place(d);
      return 0;
    },
    [MCI_CLOSE]: (d) => { close(d); return 0; },
    [MCI_PLAY]: (d, flags, p) => {
      if (d.mode === MODE_PLAY) notify(d, NOTIFY_SUPERSEDED);
      const from = flags & MCI_FROM ? fromUnits(d, u32[(p + 4) >> 2]) : (d.pos >= lengthMs(d) ? lengthMs(d) : d.pos);
      d.toMs = flags & MCI_TO ? Math.min(lengthMs(d), fromUnits(d, u32[(p + 8) >> 2])) : lengthMs(d);
      d.pos = from; d.since = host.nowMs(); d.mode = MODE_PLAY; d.token = host.startMedia();
      tell(d, 'play', { posMs: from, toMs: d.toMs });
      return 0;
    },
    [MCI_SEEK]: (d, flags, p) => {
      if (d.mode === MODE_PLAY) notify(d, NOTIFY_ABORTED);
      const to = flags & MCI_SEEK_TO_START ? 0 : flags & MCI_SEEK_TO_END ? lengthMs(d) : flags & MCI_TO ? fromUnits(d, u32[(p + 4) >> 2]) : d.pos;
      stopAt(d, Math.max(0, Math.min(lengthMs(d), to)), MODE_STOP);
      return 0;
    },
    [MCI_STOP]: (d) => { if (d.mode === MODE_PLAY) notify(d, NOTIFY_ABORTED); stopAt(d, posMs(d), MODE_STOP); return 0; },
    [MCI_PAUSE]: (d) => { if (d.mode === MODE_PLAY) notify(d, NOTIFY_ABORTED); stopAt(d, posMs(d), MODE_PAUSE); return 0; },
    [MCI_RESUME]: (d) => { if (d.mode === MODE_PAUSE) { d.since = host.nowMs(); d.mode = MODE_PLAY; d.token = host.startMedia(); tell(d, 'play', { posMs: d.pos, toMs: d.toMs }); } return 0; },
    [MCI_CUE]: () => 0,
    [MCI_REALIZE]: () => 0,
    [MCI_UPDATE]: () => 0,
    [MCI_SIGNAL]: () => 0,
    [MCI_CONFIGURE]: () => 0,
    [MCI_SETAUDIO]: () => 0,
    [MCI_SETVIDEO]: () => 0,
    [MCI_SET]: (d, flags, p) => { if (flags & MCI_SET_TIME_FORMAT) d.format = u32[(p + 4) >> 2]; return 0; },
    [MCI_STATUS]: (d, flags, p) => {
      if (!(flags & MCI_STATUS_ITEM)) return ERR_UNSUPPORTED;
      const item = u32[(p + 8) >> 2];
      let v;
      switch (item) {
        case 1: v = toUnits(d, lengthMs(d)); break;                    // MCI_STATUS_LENGTH
        case 2: v = toUnits(d, posMs(d)); break;                       // MCI_STATUS_POSITION
        case 3: v = 1; break;                                          // NUMBER_OF_TRACKS
        case 4: v = d.mode; break;                                     // MODE
        case 5: v = d.file ? 1 : 0; break; case 7: v = 1; break;                                  // MEDIA_PRESENT, READY
        case 6: v = d.format; break;                                   // TIME_FORMAT
        case 8: v = 1; break;                                          // CURRENT_TRACK
        case 0x4001: v = d.parent; break;                              // MCI_DGV_STATUS_HWND
        case 0x4003: v = 1000; break;                                  // MCI_DGV_STATUS_SPEED: normal
        case 0x400e: v = Math.round(1e9 / d.usPerFrame); break;        // MCI_DGV_STATUS_FRAME_RATE, frames per 1000 s
        case 0x4014: v = 0x80000001; break;                            // MCI_DGV_STATUS_AUDIO: MAKEMCIRESOURCE(MCI_ON, MCI_ON_S)
        case 0x4018: v = 0x80000001; break;                            // MCI_DGV_STATUS_VIDEO: on
        case 0x4019: v = 1000; break;                                  // MCI_DGV_STATUS_VOLUME: normal
        default: trace(`#${d.id} status item ${item.toString(16)} unsupported`); return ERR_UNSUPPORTED;
      }
      u32[(p + 4) >> 2] = v >>> 0;
      return 0;
    },
    [MCI_GETDEVCAPS]: (d, flags, p) => {
      const item = u32[(p + 8) >> 2];
      // CAN_RECORD 1, HAS_AUDIO 2, HAS_VIDEO 3, DEVICE_TYPE 4 (MCI_DEVTYPE_DIGITAL_VIDEO 0x20A), USES_FILES 5, COMPOUND 6, CAN_EJECT 7, CAN_PLAY 8, CAN_SAVE 9
      const v = { 1: 0, 2: 1, 3: 1, 4: 0x20A, 5: 1, 6: 1, 7: 0, 8: 1, 9: 0 }[item];
      if (v === undefined) return ERR_UNSUPPORTED;
      u32[(p + 4) >> 2] = v;
      return 0;
    },
    [MCI_INFO]: (d, flags, p) => {
      const out = u32[(p + 4) >> 2], max = u32[(p + 8) >> 2];
      const s = d.file.slice(0, Math.max(0, max - 1));
      for (let k = 0; k < s.length; k++) u8[out + k] = s.charCodeAt(k) & 0xFF;
      if (max) u8[out + s.length] = 0;
      return 0;
    },
    [MCI_WINDOW]: (d, flags, p) => {
      if (flags & MCI_WINDOW_HWND) { const h = u32[(p + 4) >> 2]; d.parent = h || d.parent; }
      if (flags & MCI_WINDOW_STATE) d.visible = u32[(p + 8) >> 2] !== 0;   // SW_HIDE = 0
      place(d);
      return 0;
    },
    [MCI_PUT]: (d, flags, p) => {
      if (flags & MCI_RECT_DEST) {
        // MCI_DGV_RECT: left, top, width, height
        const l = u32[(p + 4) >> 2] | 0, t = u32[(p + 8) >> 2] | 0, w = u32[(p + 12) >> 2] | 0, h = u32[(p + 16) >> 2] | 0;
        d.dest = { l, t, r: l + w, b: t + h };
        place(d);
      }
      return 0;
    },
    [MCI_WHERE]: (d, flags, p) => {
      const r = flags & MCI_RECT_DEST && d.dest ? d.dest : { l: 0, t: 0, r: d.width, b: d.height };
      u32[(p + 4) >> 2] = r.l; u32[(p + 8) >> 2] = r.t; u32[(p + 12) >> 2] = r.r - r.l; u32[(p + 16) >> 2] = r.b - r.t;
      return 0;
    },
  };

  m.api(W + 'mciSendCommandA', 4, (id, msg, flags, p) => {
    const fn = commands[msg];
    let r;
    if (!fn) r = ERR_UNSUPPORTED;
    else if (msg === MCI_OPEN) r = fn(null, flags, p);
    else if (id === 0xFFFF && msg === MCI_CLOSE) { for (const d of [...devices.values()]) close(d); r = 0; }
    else {
      const d = devices.get(id);
      if (!d) r = ERR_INVALID_DEVICE;
      else if (flags & MCI_TEST && msg !== MCI_STATUS && msg !== MCI_WHERE && msg !== MCI_GETDEVCAPS && msg !== MCI_INFO) r = 0;   // digitalv.h MCI_TEST: only asks whether the command would work
      else {
        r = fn(d, flags, p);
        if (!r && flags & MCI_NOTIFY && p) {
          const cb = u32[p >> 2];
          if (msg === MCI_PLAY && d.mode === MODE_PLAY) d.notifyHwnd = cb;        // sent when the film ends
          else host.postMessage(cb, MM_MCINOTIFY, NOTIFY_SUCCESSFUL, d.id);
        }
      }
    }
    if (msg !== MCI_STATUS || host.traceMci > 1) trace(`cmd ${msg.toString(16)} dev ${id} flags ${flags.toString(16)} -> ${r}`);
    return r;
  });
  m.api(W + 'mciGetDeviceIDA', 1, (p) => { const a = m.cstr(p).toLowerCase(); for (const d of devices.values()) if (d.file.toLowerCase() === a) return d.id; return 0; });
  m.api(W + 'mciGetErrorStringA', 3, (err, p, n) => {
    const s = `MCI error ${err}`;
    for (let k = 0; k < Math.min(s.length, n - 1); k++) u8[p + k] = s.charCodeAt(k);
    if (n) u8[p + Math.min(s.length, n - 1)] = 0;
    return 1;
  });
  m.api(W + 'mciSendStringA', 4, (p) => { trace(`string "${m.cstr(p)}" unsupported`); return ERR_UNSUPPORTED; });
}
