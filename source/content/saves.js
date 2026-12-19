// The numbered discs read the same six files on C:. Older hosts isolated
// each pressing by saveKey. Keep those originals as immutable migration inputs.
import { normalizePath } from '../host/vfs.js';

const locales = {
  en:1252, es:1252, el:1253, it:1252, nl:1252, pl:1250,
  'pt-PT':1252, 'pt-BR':1252, ru:1251,
};
const folders = {
  learning: 'C:\\LEARNINGLAND\\LL_DATA\\',
  nl: 'C:\\LEER_T_LEKKER_ZELF\\LL_DATA\\',
  it: 'C:\\GIOCOEIMPARO\\LL_DATA\\',
  pl: 'C:\\PROGRAM FILES\\KRAINAWIEDZY\\KW_DATA\\',
};

export function saveFamily(profile) {
  const {language, codepage, issue, saveKey} = profile;
  const paths = profile.savePaths.filter(p => /^C:\\/i.test(p)).map(p => normalizePath(p));
  const folder = Object.keys(folders).find(k => paths[0]?.startsWith(folders[k]));
  const ext = folder === 'pl' ? '.INI' : '.LLD';
  const numbered = n => Number.isInteger(n) && n >= 1 && n <= 58;
  const shared = numbered(issue) && locales[language] === codepage && folder &&
    paths.length === 7 && paths.every((p,i) =>
      p === folders[folder] + (i === 6 ? 'ISSUELOG' : 'PLAYER' + (i+1)) + ext);
  // Christmas has no issue log. Unknown schemas remain private, too.
  const key = 'll2-' + (shared ? language + '-' + folder : 'private-' + saveKey);
  const prefix = shared ? language + '-' : saveKey;
  function accepts(oldKey) {
    if (!shared) return oldKey === saveKey;
    if (typeof oldKey !== 'string' || !oldKey.startsWith(prefix)) return false;
    const match = /^(\d+)-[0-9a-f]{64}$/.exec(oldKey.slice(prefix.length));
    return !!match && numbered(Number(match[1]));
  }
  return {key,prefix,saveKey,paths,shared,accepts,language,issue};
}

// Use a byte-preserving representation. A Russian or Greek name is already
// encoded in the player's ANSI code page. A Unicode decode/encode can lose it.
function raw(bytes) {
  if (!bytes || bytes.length > 8192) return null;
  return String.fromCharCode(...bytes);
}
const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0));
// The last two puzzles search the save for adjacent markers such as
// "58c|58c". A merge can leave another character between two earned pieces.
// Preserve the first occurrence, all counts, and the optional initial zero.
function groupPairs(row) {
  if (!/5[78][a-d]\|/.test(row)) return row;
  const prefix = row.startsWith('0') ? '0' : '';
  const tokens = row.slice(prefix.length,-1).split('|');
  const counts = new Map();
  for (const token of tokens) {
    if (/^5[78][a-d]$/.test(token)) counts.set(token,(counts.get(token) || 0)+1);
  }
  let result = prefix;
  for (const token of tokens) {
    result += (token+'|').repeat(counts.get(token) ?? 1);
    if (counts.has(token)) counts.set(token,0);
  }
  return result;
}

function lines(data) {
  const text = raw(data);
  if (!text?.endsWith('\r\n')) return null;
  const rows = text.slice(0,-2).split('\r\n');
  if (rows.length < 15 || rows.length > 17 || !rows[0] || !rows[1]) return null;
  // Empty and "0" are original empty rows. Some players append the first
  // token directly to "0", producing e.g. "014b|". Leave unknown layouts
  // out of migration merges so two malformed records keep distinct slots.
  if (rows.slice(2).some(row => !/^0?(?:(?:[1-9]|[1-4]\d|5[0-8])[a-d]\|)*$/.test(row))) return null;
  for (let i=2;i<rows.length;i++) rows[i] = groupPairs(rows[i]);
  return rows;
}
const encode = rows => bytes(rows.join('\r\n') + '\r\n');

// The non-Italian #58 uses line 16 for 57–58, skipping 53–56. In storage
// that final row always belongs to line 17. Shorter players see their own
// layout, and saving in one does not erase the longer player's extra rows.
const skips53 = (group,issue) => group.language !== 'it' && issue === 58;
const short54 = (group,issue) => issue === 54 && ['nl','pt-PT'].includes(group.language);
function stored(group,issue,data) {
  // The corrected 15-row writers use their last line for the active
  // puzzle. Original saves have 49–52 here and must keep those markers.
  if (short54(group,issue)) {
    const rows = lines(data);
    if (rows?.length === 15 && /^0?(?:5[3-6][a-d]\|)+$/.test(rows[14])) {
      rows.splice(14,0,'0');
      return encode(rows);
    }
  }
  if (skips53(group,issue)) {
    const rows = lines(data);
    if (rows?.length === 16) {
      rows.splice(15,0,'0');
      return encode(rows);
    }
  }
  return data;
}

export function guestSave(group,path,data) {
  if (!group.shared || path === group.paths[6]) return data;
  const rows = lines(data);
  if (!rows) return data;
  if (rows.length === 15) return encode(rows);
  const {issue} = group;
  if (skips53(group,issue)) rows.splice(15,1);
  else if (issue <= 52) rows.length = 15;
  else if (issue <= 54) rows.length = 16;
  return encode(rows);
}

// Retain the greater multiplicity of each marker across the two records.
function combine(left,right,pieces=false) {
  if (!left || left === '0') return right || left;
  if (!right || right === '0' || left === right) return left;
  // A row's leading zero is not part of a piece ID. Keep the existing
  // prefix on disk and compare the IDs that follow it. Issue logs have their
  // own delimiter conventions and never pass through this normalization.
  const prefix = pieces && left.startsWith('0') ? '0' : '';
  left = left.slice(prefix.length);
  if (pieces && right.startsWith('0')) right = right.slice(1);
  const counts = new Map();
  for (const token of left.split('|')) counts.set(token,(counts.get(token) || 0)+1);
  for (const token of right.split('|')) {
    if (!token || token === '0') continue;
    if (counts.get(token)) counts.set(token,counts.get(token)-1);
    else left += (left.endsWith('|') ? '' : '|') + token + '|';
  }
  return pieces ? groupPairs(prefix+left) : left;
}
function mergePlayer(existing,incoming) {
  const a = lines(existing), b = lines(incoming);
  if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) return null;
  for (let i=2;i<b.length;i++) a[i] = combine(a[i],b[i],true);
  return encode(a);
}

export function persistSave(group,path,previous,data) {
  if (!group.shared || !data?.length || path === group.paths[6]) return data;
  const canonical = stored(group,group.issue,data);
  return mergePlayer(previous,canonical) ?? canonical;
}

// Build a deterministic six-slot bank. A matching original slot, exact name
// and badge identify returning players. Identical names in two different slots
// stay distinct. If a pressing cannot fit, keep its whole roster in a second
// bank and route it there on every launch. No legacy bytes are overwritten.
function addPressing(group,bank,key,files) {
  const saves = new Map(bank.saves), origins = new Map(bank.origins);
  const players = group.paths.slice(0,6), log = group.paths[6];
  const issue = Number(key.slice(group.prefix.length).split('-')[0]);
  const displaced = [];
  for (const path of players) {
    if (!files.has(path)) continue;
    const data = stored(group,issue,files.get(path));
    if (!data.length) {
      if (!saves.has(path)) saves.set(path,data);
      continue;
    }
    const match = players.find(p => origins.get(p) === path && mergePlayer(saves.get(p),data));
    if (match) saves.set(match,mergePlayer(saves.get(match),data));
    else if (!saves.get(path)?.length) {
      saves.set(path,data);
      origins.set(path,path);
    } else displaced.push([path,data]);
  }
  for (const [origin,data] of displaced) {
    const slot = players.find(p => !saves.get(p)?.length);
    if (!slot) return null;
    saves.set(slot,data);
    origins.set(slot,origin);
  }
  if (files.has(log)) {
    const a = raw(saves.get(log)), b = raw(files.get(log));
    if (saves.get(log)?.length && (a === null || b === null || /[^0-9|]/.test(a+b))) return null;
    saves.set(log, a ? bytes(combine(a,b)) : files.get(log));
  }
  return {saves,origins};
}

export function importSaves(group,legacy) {
  const routes = {}, banks = [{saves:new Map(),origins:new Map()}];
  for (const key of [...legacy.keys()].filter(group.accepts).sort()) {
    const files = new Map();
    for (const [path,data] of legacy.get(key)) {
      const p = normalizePath(path);
      if (group.paths.includes(p) && data instanceof Uint8Array) files.set(p,data);
    }
    if (!files.size) continue;
    if (!group.shared) { banks[0].saves = files; break; }
    let i=0;
    for (;;i++) {
      if (i === banks.length) banks.push({saves:new Map(),origins:new Map()});
      const next = addPressing(group,banks[i],key,files);
      if (next) { banks[i]=next; break; }
    }
    if (i) routes[key]=i;
  }
  return {routes,banks:banks.map(b => b.saves)};
}

// Authorware's WriteExtFile deletes an existing file immediately before it
// creates the replacement. Treat this as one update, so the shorter writer
// can retain extension rows from the prior value. A deletion with no matching
// replacement is committed when the VFS closes.
export function coalesceDeletes(write) {
  const removed = new Set();
  return {
    onPersist(path,data) {
      if (data === null) removed.add(path);
      else {
        removed.delete(path);
        write(path,data);
      }
    },
    close() {
      for (const path of removed) write(path,null);
      removed.clear();
    }
  };
}
