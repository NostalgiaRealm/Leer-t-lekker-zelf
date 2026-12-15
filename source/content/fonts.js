// Font resources in the active game are supplied only by the mounted disc.
// Worker text caches use this live binding to invalidate metrics on changes.
export let fontRevision = 0;
const loaded = new Set();

export function fontFamily(font) {
  for (const info of loaded) {
    if (info.family.toLowerCase() === font.face.toLowerCase()) return info.cssName;
  }
  return font.face;
}

export function fontCellScale(font) {
  const family = font.face.toLowerCase();
  for (const info of loaded) {
    if (info.family.toLowerCase() === family && !!font.italic === info.italic &&
        (font.weight >= 600) === (info.weight >= 600) && info.units && info.cell) {
      return info.units / info.cell;
    }
  }
  return 0.87;
}

import { normalizePath } from '../host/vfs.js';

// SFNT directory and Windows Unicode name entries. The original MFONT.U32
// performs the GFIF decoding into its own temporary file before reaching GDI.
function parseFont(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = at => view.getUint16(at);
  const u32 = at => view.getUint32(at);
  if (![0x00010000, 0x4f54544f].includes(u32(0))) throw new Error('Unsupported font');
  const tables = new Map();
  for (let i = 0; i < u16(4); i++) {
    const row = 12 + i * 16;
    const tag = String.fromCharCode(...data.subarray(row, row + 4));
    const offset = u32(row + 8), length = u32(row + 12);
    if (offset + length > data.length) throw new Error('Truncated font table');
    tables.set(tag, { offset, length });
  }
  if (!tables.has('head') || !tables.has('name') || !tables.has('cmap')) {
    throw new Error('Missing font tables');
  }
  const { offset: names, length } = tables.get('name');
  const base = names + u16(names + 4);
  const strings = new Map();
  const utf16 = new TextDecoder('utf-16be');
  const mac = new TextDecoder('macintosh');
  for (let i = 0; i < u16(names + 2); i++) {
    const row = names + 6 + i * 12;
    const platform = u16(row), lang = u16(row + 4), id = u16(row + 6);
    if (![1, 2, 4].includes(id) || ![0, 1, 3].includes(platform)) continue;
    const start = base + u16(row + 10), end = start + u16(row + 8);
    if (end > names + length) throw new Error('Invalid font name');
    const text = (platform === 1 ? mac : utf16).decode(data.subarray(start, end)).replace(/\0/g, '').trim();
    const priority = platform === 3 && lang === 0x409 ? 3 : platform === 1 ? 1 : 2;
    if (text && priority > (strings.get(id)?.priority || 0)) strings.set(id, { priority, text });
  }
  const family = strings.get(1)?.text;
  if (!family) throw new Error('Anonymous font');
  const style = strings.get(2)?.text || 'Regular';
  const fullName = strings.get(4)?.text || family;
  const os2 = tables.get('OS/2');
  const weight = os2?.length >= 6 ? u16(os2.offset + 4) : /bold/i.test(style) ? 700 : 400;
  const italic = /italic|oblique/i.test(style);
  const head = tables.get('head').offset;
  const units = u16(head + 18);
  const cell = os2?.length >= 78 ? u16(os2.offset + 74) + u16(os2.offset + 76) : 0;
  return { family, style, fullName, weight, italic, units, cell };
}

export function installFontResources(m, host) {
  const api = (name, count, fn) => m.api('GDI32.DLL!' + name, count, fn);
  const { vfs } = host;
  const live = host.fontResources = new Map();
  const resolve = p => normalizePath(m.cstr(p), host.profile.cwd);
  const log = line => { if (host.traceFiles) host.log(line); };
  function bytesOf(path) {
    const source = vfs.stat(path);
    if (!source || source.dir || !source.size || source.size > 16 * 1024 * 1024) return null;
    const data = new Uint8Array(source.size);
    vfs.read(source, 0, source.size, data);
    return data;
  }

  api('CreateScalableFontResourceA', 4, (hidden, out, file, dir) => {
    const path = resolve(out);
    const original = normalizePath(m.cstr(file), dir ? m.cstr(dir) : host.profile.cwd);
    if (vfs.stat(path) || !vfs.stat(original) || !vfs.create(path)) return 0;
    // The title passes this resource name back to AddFontResourceA then
    // deletes it. A virtual handle suffices, with no external .FOT output.
    vfs.stat(path).fontSource = original;
    log('CreateScalableFontResource ' + path + ' -> ' + original);
    return 1;
  });

  api('AddFontResourceA', 1, p => {
    const path = resolve(p);
    const active = live.get(path);
    if (active) {
      active.refs++;
      return 1;
    }
    const original = vfs.stat(path)?.fontSource || path;
    const data = bytesOf(original);
    if (!data) return 0;
    let face, info;
    try {
      info = parseFont(data);
      info.cssName = 'LL Disc ' + info.family;
      if (typeof FontFace === 'function' && globalThis.fonts) {
        face = new FontFace(info.cssName, data, { weight: String(info.weight),
          style: info.italic ? 'italic' : 'normal' });
        if (face.status === 'error') {
          face.loaded.catch(() => {});
          throw new Error('Font rejected by browser');
        }
        globalThis.fonts.add(face);
        face.loaded.then(() => { fontRevision++; }, () => {
          globalThis.fonts.delete(face);
          if (live.get(path)?.face === face) {
            loaded.delete(live.get(path));
            live.delete(path);
          }
          fontRevision++;
        });
      }
    } catch (error) {
      log('AddFontResource failed ' + path + ' ' + error.message);
      return 0;
    }
    live.set(path, { ...info, face, original, refs: 1 });
    loaded.add(live.get(path));
    fontRevision++;
    log('AddFontResource ' + info.family + ' ' + info.style);
    return 1;
  });

  function remove(path, all = false) {
    const info = live.get(path);
    if (!info) return 0;
    if (!all && --info.refs > 0) return 1;
    if (info.face) globalThis.fonts.delete(info.face);
    loaded.delete(info);
    live.delete(path);
    fontRevision++;
    log('RemoveFontResource ' + info.family + ' ' + info.style);
    return 1;
  }
  api('RemoveFontResourceA', 1, p => remove(resolve(p)));
  vfs.onClose = () => { for (const path of live.keys()) remove(path, true); };

  function enumerate(hdc, family, callback, context, extended = false) {
    if (!callback) return 0;
    const filter = family ? m.cstr(family).toLowerCase() : '';
    const records = [...live.values()];
    for (const name of ['System', 'MS Sans Serif', 'Arial', 'Times New Roman', 'Courier New']) {
      records.push({ family:name, style:'Regular', fullName:name, weight:400, italic:false });
    }
    const seen = new Set();
    let result = 1;
    const p = host.heap.alloc(288, true);
    if (!p) return 0;
    try {
      for (const f of records) {
        const name = f.family.toLowerCase();
        if (filter ? filter !== name : seen.has(name)) continue;
        seen.add(name);
        // ENUMLOGFONTA = LOGFONTA (60) + full name (64) + style (32).
        // MFONT's cbFontInstalled checks the style at +0x7c explicitly.
        m.u8.fill(0, p, p + 288);
        m.i32[p >> 2] = 16;
        m.i32[(p + 16) >> 2] = f.weight;
        m.u8[p + 20] = Number(f.italic);
        m.u8[p + 27] = 0x22;
        m.writeCStr(p + 28, f.family, 32);
        m.writeCStr(p + 60, f.fullName, 64);
        m.writeCStr(p + 124, f.style, 32);
        const metrics = host.text.metrics({ height:16, cell:true, face:f.family, weight:f.weight, italic:f.italic });
        // ENUMLOGFONTEXA appends elfScript[32]. TMS_MP requests DEFAULT_CHARSET.
        if (extended) m.writeCStr(p + 156, 'Western', 32);
        const metric = p + (extended ? 188 : 156);
        m.i32.set([metrics.height, metrics.ascent, metrics.descent, metrics.internalLeading,
                   0, metrics.aveWidth, metrics.maxWidth, f.weight, 0, 96, 96], metric >> 2);
        m.u8.set([32, 255, 31, 32, Number(f.italic), 0, 0, 0x25, 0], metric + 44);
        if (extended) {
          m.i32[(metric + 72) >> 2] = 1; // Latin basic range
          m.i32[(metric + 88) >> 2] = 1; // Western code page
        }
        result = m.call(callback, [p, metric, 4, context]);
        if (!result) break;
      }
    } finally { host.heap.release(p); }
    return result;
  }
  api('EnumFontFamiliesA', 4, enumerate);
  api('EnumFontsA', 4, enumerate);
  api('EnumFontFamiliesExA', 5, (dc, font, proc, param) =>
    enumerate(dc, font ? font + 28 : 0, proc, param, true));
}
