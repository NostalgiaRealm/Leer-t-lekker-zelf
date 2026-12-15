// Exercise the original MFONT.U32 exports rather than emulating its GFIF reader.
export function probeFonts(game, trace = false) {
  const {m, host, vfs} = game;
  const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
  host.traceFiles = trace;
  const text = s => {
    const p = m.lowAlloc(s.length + 1);
    m.writeCStr(p, s);
    return p;
  };
  const path = text('D:\\Mfont.u32');
  const lib = m.meta.modules.find(r => /^mfont\.u32$/i.test(r.file));
  const module = m.call(m.layout.THUNK_BASE + m.thunkId('KERNEL32.DLL!LoadLibraryA'), [path]);
  assert(lib && module === lib.base, 'MFONT module load failed');
  const call = (name, args) => m.call(lib.exports.find(e => e[1] === name)[2], args);
  const family = text('Comic Sans MS'), regular = text('Regular'), bold = text('Bold');
  const temp = text('LL_tempfonts');
  const installed = () => [regular, bold].map(style => call('IsFontInstalled', [family, style]));
  const widths = () => {
    if (!globalThis.OffscreenCanvas) return null;
    const ctx = new OffscreenCanvas(400, 64).getContext('2d');
    return [400, 700].map(weight => {
      const current = [...host.fontResources.values()][0];
      ctx.font = weight + ' 24px ' + (current ? '"' + current.cssName + '", ' : '') + 'monospace';
      return ctx.measureText('Learning Land 123!').width;
    });
  };
  const before = installed();
  const initialWidths = widths();
  const created = call('CreateFonts', [text('LL_fonts.fdf'), temp, 0]);
  const faces = [...host.fontResources.values()].map(({family,style,face,units,cell,original}) =>
    ({family, style, status:face?.status || 'virtual', units, cell, bytes:vfs.stat(original)?.size}));
  const during = installed();
  const fontWidths = widths();
  call('RemoveFonts', [temp,0]);
  const after = installed();
  const finalWidths = widths();
  const report = { before, created, faces, during, after, remaining: host.fontResources.size,
                   initialWidths, fontWidths, finalWidths };
  if (trace) console.log(report);
  assert(before.every(n => n === 0), 'Font already active');
  assert(faces.length === 2, 'Expected both font faces, got ' + JSON.stringify(report));
  assert(during.every(n => n === 1), 'Font lookup failed');
  assert(after.every(n => n === 0) && !report.remaining, 'Font still active');
  if (initialWidths) {
    assert(faces.every(f => f.status === 'loaded'), 'Worker font unavailable: ' + JSON.stringify(report));
    assert(initialWidths.every((n,i) => n === finalWidths[i]), 'Worker font still active after removal');
    assert(initialWidths.every((n,i) => n !== fontWidths[i]), 'Worker text did not switch to disc fonts ' + JSON.stringify(report));
    assert(fontWidths[0] !== fontWidths[1], 'Regular and bold text unexpectedly identical');
  }
  return report;
}

export function probePlatform() {
  const noop = () => {};
  return {
    log: console.log, nowMs: () => 1, wallClockMs: () => 0, sleep: noop, idle: noop,
    settings: new Map(), saveSettings: noop, screen:{width:640,height:480,
      pixels:new Uint8Array(640 * 480),palette:new Uint32Array(256),markDirty:noop,present:noop},
    messageBox: () => 1, cursorChanged: noop,
    text: {metrics:()=>({height:16,ascent:12,descent:4,aveWidth:8,maxWidth:16,internalLeading:0})},
    input: {poll: () => []},
  };
}
