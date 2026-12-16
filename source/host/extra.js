// Additional Win32 services, including the shared support imported by U32s.
export function installExtra(m, host) {
  const { u8, u16, u32 } = m;
  const K = 'KERNEL32.DLL!';
  const handles = host.handles;
  const U = 'USER32.DLL!', G = 'GDI32.DLL!';
  const locale=host.locale;
  m.api(U+'GetKeyboardLayout',1,()=>locale | (locale<<16));
  m.api(U+'GetKeyboardLayoutList',2,(n,p)=>{if(n && p)m.view.setUint32(p,locale | (locale<<16),true);return 1});
  m.api(U+'ActivateKeyboardLayout',2,()=>locale | (locale<<16));
  m.api(U+'GetKeyboardLayoutNameA',1,p=>{m.writeCStr(p,locale.toString(16).padStart(8,'0'));return 1});
  m.api(K + 'IsBadStringPtrA',2,(p,n)=>{
    if (p<0x10000 || p>=u8.length) return 1;
    return n<=u8.length-p || u8.indexOf(0,p)!==-1 ? 0 : 1;
  });
  m.api(K + 'FileTimeToDosDateTime',3,(file,date,time)=>{
    if(!file || !date || !time)return 0;
    const t=new Date(Number(m.view.getBigUint64(file,true)/10000n)-11644473600000);
    if(t.getUTCFullYear()<1980 || t.getUTCFullYear()>2107)return 0;
    u16[date>>>1]=((t.getUTCFullYear()-1980)<<9)|((t.getUTCMonth()+1)<<5)|t.getUTCDate();
    u16[time>>>1]=t.getUTCHours()<<11|t.getUTCMinutes()<<5|t.getUTCSeconds()>>>1;return 1;
  });
  let oleDepth=0;
  m.api('OLE32.DLL!OleInitialize',1,()=>oleDepth++ ? 1:0);
  m.api('OLE32.DLL!OleUninitialize',0,()=>{if(oleDepth)oleDepth--;return 0});
  m.api(G+'GetSystemPaletteUse',1,()=>1);
  m.api(U+'CharPrevA',2,(first,current)=>Math.max(first,current-1));
  m.api(U+'IsCharLowerA',1,c=>{const s=String.fromCharCode(c&255);return +(s.toUpperCase()!==s);});
  m.api(U+'GetUpdateRect',3,(hwnd,p,erase)=>{
    const rect=host.windows.get(hwnd)?.update;
    if(!rect)return 0;
    if(p)m.i32.set(rect,p>>>2);
    return 1;
  });
  m.api(U+'EnumWindows',2,(proc,param)=>{
    for (const w of [...host.user.desktop.children]) if (!m.call(proc,[w.hwnd,param]))return 0;
    return 1;
  });
  m.api(U+'GetWindowThreadProcessId',2,(hwnd,p)=>{
    if(!host.windows.has(hwnd))return 0;
    if(p)u32[p>>>2]=0xfff1;
    return 1;
  });
  m.api(U+'UnionRect',3,(out,a,b)=>{
    const rect=p=>[0,4,8,12].map(i=>m.view.getInt32(p+i,true));
    const valid=q=>q[0]<q[2] && q[1]<q[3];
    let x=rect(a),y=rect(b);
    if(!valid(x))x=y;
    if(!valid(y))y=x;
    (valid(x)?x.map((v,k)=>(k<2?Math.min:Math.max)(v,y[k])):[0,0,0,0]).forEach((v,k)=>m.view.setInt32(out+k*4,v,true));
    return +valid(x);
  });
  m.api('MPR.DLL!WNetOpenEnumA',5,()=>1222); // ERROR_NO_NETWORK
  m.api('MPR.DLL!WNetEnumResourceA',4,()=>259);
  m.api('MPR.DLL!WNetCloseEnum',1,()=>6);
  m.api('SHELL32.DLL!SHAppBarMessage',2,()=>0);
  const profile = new Map();
  // Some releases read WIN.INI before converting authored wait labels.
  // A period default turns the Dutch music rests from "0,03" into three
  // seconds. Authorware also recognizes periods in mixed-language scripts.
  const {language,issue} = host.profile || {};
  if ((language==='nl' && [2,8].includes(issue)) ||
      (language==='ru' && [6,41,49].includes(issue)) ||
      (language==='it' && issue>=19 && issue<=58 && issue!==44)) {
    profile.set('intl|sdecimal', ',');
    profile.set('intl|sthousand', '.');
  }
  // PRNT.U32 reads [windows] Device and Authorware's fallback reads device.
  // Both need the same case-insensitive WIN.INI device as PrintDlgA.
  const profileKey = (section, key) => ((section ? m.cstr(section) : '') + '|' + (key ? m.cstr(key) : '')).toLowerCase();

  // --- kernel32 -----------------------------------------------------------------
  m.api(K + 'GlobalCompact', 1, () => 16 << 20);
  m.api(K + 'GetCurrentProcessId', 0, () => 0x0000FFF1);
  m.api(K + 'FreeResource', 1, () => 0);
  m.api(K + 'OutputDebugStringA', 1, (p) => { if (host.traceDebug) host.log('debug: ' + m.cstr(p)); });
  m.api(K + 'IsDBCSLeadByte', 1, () => 0);
  m.api(K + 'lstrlenW', 1, (p) => { if (!p) return 0; let n = 0; while (u16[(p >> 1) + n]) n++; return n; });
  m.api(K + 'GetProfileStringA', 5, (sec, key, def, buf, n) => {
    const name = profileKey(sec, key);
    const v = profile.get(name) ?? (name === 'windows|device' && host.canPrint() ? 'Browser printer,WINSPOOL,LPT1:' : undefined);
    return m.writeCStr(buf, v !== undefined ? v : (def ? m.cstr(def) : ''), n);
  });
  m.api(K + 'GetProfileIntA', 3, (sec, key, def) => def);
  m.api(K + 'WriteProfileStringA', 3, (sec, key, val) => {
    profile.set(profileKey(sec, key), val ? m.cstr(val) : '');
    return 1;
  });
  m.api(K + 'GetDateFormatA', 6, (lcid, flags, pst, fmt, buf, n) => {
    const t = new Date(host.wallClockMs());
    const s = String(t.getUTCDate()).padStart(2, '0') + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') + '-' + String(t.getUTCFullYear() % 100).padStart(2, '0');
    if (!n) return s.length + 1;
    return m.writeCStr(buf, s, n) + 1;
  });
  m.api(K + 'OpenProcess', 3, () => 0);
  m.api(K + 'ReadProcessMemory', 5, () => 0);
  m.api(K + 'CreateSemaphoreA', 4, (sec, initial, max) => host.newHandle({ type: 'semaphore', count: initial, max }));
  m.api(K + 'ReleaseSemaphore', 3, (h, n, prev) => {
    const s = handles.get(h);
    if (!s) return 0;
    if (prev) u32[prev >> 2] = s.count;
    s.count = Math.min(s.max, s.count + n);
    return 1;
  });

  // --- ole32 ------------------------------------------------------------------------
  // CoCreateInstance is asked for CLSID_ShellLink (00021401-..., resolving .lnk paths, 0x508890 and
  // 0x4bbffe) and for class e78f7620-96cb-11cf-a00b-444553540000 (MacroMix, 0x51e64b, 0x51e9ba).
  // Neither is needed to play the title from its own folder: both are answered "class not
  // registered", after which the callers take their fallback paths.
  const O = 'OLE32.DLL!';
  m.api(O + 'CoInitialize', 1, () => 0);
  m.api(O + 'CoUninitialize', 0, () => 0);
  m.api(O + 'CoCreateInstance', 5, (clsid, outer, ctx, iid, ppv) => {
    if (ppv) u32[ppv >> 2] = 0;
    if (host.traceWin) host.log('CoCreateInstance ' + guid(clsid) + ' -> REGDB_E_CLASSNOTREG');
    return 0x80040154 | 0;
  });
  const guid = (p) => {
    const h = (v, n) => (v >>> 0).toString(16).padStart(n, '0');
    let s2 = h(u32[p >> 2], 8) + '-' + h(u16[(p + 4) >> 1], 4) + '-' + h(u16[(p + 6) >> 1], 4) + '-';
    for (let k = 8; k < 16; k++) s2 += (k === 10 ? '-' : '') + h(u8[p + k], 2);
    return s2;
  };
  host.guid = guid;

  // --- msvfw32 / version ------------------------------------------------------------------
  // ordinal 2 is VideoForWindowsVersion: Windows 95 ships Video for Windows 1.1 (0x010A0000);
  // the projector then sets its "digital video available" flag (0x40edde -> 0x52f73a).
  m.api('MSVFW32.DLL!#2', 0, () => 0x010A0000);
  m.api('MSVFW32.DLL!ICClose', 1, () => 0);
  m.api('MSVFW32.DLL!ICGetDisplayFormat', 6, () => 0);
  m.api('VERSION.DLL!GetFileVersionInfoSizeA', 2, (p, ph) => { if (ph) u32[ph >> 2] = 0; return 0; });
  m.api('VERSION.DLL!GetFileVersionInfoA', 4, () => 0);
  m.api('VERSION.DLL!VerQueryValueA', 4, () => 0);
  m.api(O+'CoTaskMemAlloc',1,n=>host.heap.alloc(n));
  m.api(O+'CoTaskMemFree',1,p=>{if(p)host.heap.release(p);return 0});
  m.api(O+'IsEqualGUID',2,(a,b)=>+u8.subarray(a,a+16).every((v,k)=>v===u8[b+k]));
  m.api('COMCTL32.DLL!InitCommonControls',0,()=>0);
  m.api(O+'ReleaseStgMedium',1,p=>{
    const kind=u32[p>>>2], handle=u32[(p+4)>>>2], owner=u32[(p+8)>>>2];
    const release=owner||((kind===4||kind===8)&&handle);
    if(release)m.call(u32[(u32[release>>>2]+8)>>>2],[release]);
    else if(handle&&kind===1)host.globalFree(handle);
    else if(handle&&kind===2)host.heap.release(handle);
    else if(handle&&kind===16)host.gdi.delete(handle);
    else if(kind&&handle)host.log('ReleaseStgMedium unknown '+kind);
    u32[p>>>2]=0;
    return 0;
  });
  m.defineInterface('IMalloc',[
    ['QueryInterface',2,(self,iid,out)=>{
      if(!out)return 0x80004003;
      const supported=/^0000000[02]-0000-0000-c000-000000000046$/.test(guid(iid));
      u32[out>>>2]=supported?self.addr:0;
      if(supported)self.refs++;
      return supported?0:0x80004002;
    }],
    ['AddRef',0,self=>++self.refs],
    ['Release',0,self=>--self.refs],
    ['Alloc',1,(_,size)=>host.heap.alloc(size)],
    ['Realloc',2,(_,p,size)=>{
      if(!p)return host.heap.alloc(size);
      if(!size){host.heap.release(p);return 0}
      return host.heap.realloc(p,size);
    }],
    ['Free',1,(_,p)=>{host.heap.release(p);return 0}],
    ['GetSize',1,(_,p)=>host.heap.valid(p)?host.heap.sizeOf(p):-1],
    ['DidAlloc',1,(_,p)=>+host.heap.valid(p)],
    ['HeapMinimize',0,()=>0]
  ]);
  const allocator={};
  m.newObject('IMalloc',allocator);
  m.api(O+'CoGetMalloc',2,(_,out)=>{
    if(!out)return 0x80070057;
    allocator.refs++;
    u32[out>>>2]=allocator.addr;return 0;
  });
}
