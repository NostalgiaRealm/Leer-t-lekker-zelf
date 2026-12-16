// MSVCRT exports used by Authorware's AWIML, input method and image plug-ins.
// CRT callers pop arguments themselves, unlike stdcall Windows APIs.
export function installCrt(m,host) {
  const {heap}=host, {u8,u32}=m;
  const bind=(name,count,fn)=>{
    const key='MSVCRT.DLL!'+name;
    if(!m._ids.has(key))return;
    m.bound.add(key);
    m.bindRaw(key,0,esp=>fn(...u32.subarray((esp>>>2)+1,(esp>>>2)+count+1)));
  };
  // The Flash Xtra restores the CRT startup mode after drawing. The
  // translator keeps FPU stack depths statically and exposes the control
  // word as the shared g_cw global. Match the startup value in build.py.
  bind('_fpreset',0,()=>{m.gCw.value=0x027f;return 0;});
  const alloc=n=>heap.alloc(n);
  const release=p=>{heap.release(p);return 0;};
  for(const name of ['malloc','??2@YAPAXI@Z'])bind(name,1,alloc);
  for(const name of ['free','??3@YAXPAX@Z'])bind(name,1,release);
  bind('calloc',2,(n,k)=>heap.alloc(n*k,true));
  bind('realloc',2,(p,n)=>p?(n?heap.realloc(p,n):release(p)):alloc(n));
  bind('_initterm',2,(first,last)=>{
    for(let i=first;i<last;i+=4){const p=u32[i>>>2];if(p)m.call(p,[]);}
    return 0;
  });
  const str=p=>m.cstr(p);
  const copy=(d,s,n)=>{u8.copyWithin(d,s,s+n);return d;};
  const cmp=(a,b,n,cstr,lower)=>{
    for(let k=0;k<n;k++){
      const x=lower?m.ansi.lower(u8[a+k]):u8[a+k],y=lower?m.ansi.lower(u8[b+k]):u8[b+k];
      if(x!==y)return x-y;
      if(cstr&&!x)return 0;
    }
    return 0;
  };
  bind('memcpy',3,copy);
  bind('memmove',3,copy);
  bind('memset',3,(d,c,n)=>{u8.fill(c,d,d+n);return d;});
  bind('memcmp',3,(a,b,n)=>cmp(a,b,n,false,false));
  for (const name of ['strlen','_mbslen'])bind(name,1,p=>str(p).length);
  bind('strcpy',2,(d,s)=>copy(d,s,str(s).length+1));
  bind('strncpy',3,(d,s,n)=>{const l=Math.min(n,str(s).length);copy(d,s,l);u8.fill(0,d+l,d+n);return d;});
  bind('strcat',2,(d,s)=>{copy(d+str(d).length,s,str(s).length+1);return d;});
  for(const name of ['strcmp','strncmp','_stricmp','_strnicmp'])bind(name,name.includes('n')?3:2,(a,b,n)=>cmp(a,b,n??u8.length,true,name.includes('i')));
  bind('strchr',2,(s,c)=>{const i=(str(s)+'\0').indexOf(m.ansi.char(c));return i===-1?0:s+i});
  bind('strrchr',2,(s,c)=>{const i=(str(s)+'\0').lastIndexOf(m.ansi.char(c));return i===-1?0:s+i});
  bind('strstr',2,(a,b)=>{const i=str(a).indexOf(str(b));return i===-1?0:a+i});
  bind('sprintf',16,(out,fmt,...args)=>m.writeCStr(out,host.format(str(fmt),()=>args.shift())));
  bind('sscanf',16,(input,fmt,...args)=>{
    let read=0, data=str(input), pattern=str(fmt);
    while(pattern.length) {
      if(/^\s/.test(pattern)){pattern=pattern.trimStart();data=data.trimStart();continue}
      if(pattern[0]!=='%'){
        if(!data.startsWith(pattern[0]))break;
        pattern=pattern.slice(1);data=data.slice(1);continue;
      }
      const spec=pattern.match(/^%(\*)?(\d+)?(h|l)?([diuxX])/);
      if(!spec)throw Error('Unsupported sscanf conversion '+pattern);
      const base=/[xX]/.test(spec[4])?16:10;
      data=data.trimStart();
      const digits=data.slice(0,Number(spec[2])||data.length).match(base===16?/^[+-]?(?:0x)?[0-9a-f]+/i:/^[+-]?\d+/);
      if(!digits)break;
      if(!spec[1]){
        const n=parseInt(digits[0],base), p=args.shift();
        if(spec[3]==='h')m.view.setInt16(p,n,true);
        else m.view.setInt32(p,n,true);
        read++;
      }
      data=data.slice(digits[0].length);pattern=pattern.slice(spec[0].length);
    }
    return read;
  });
  let nextToken=0;
  bind('strtok',2,(s,delims)=>{
    if(s)nextToken=s;
    if(!nextToken)return 0;
    const set=new Set(m.ansi.encode(str(delims)));
    while(u8[nextToken]&&set.has(u8[nextToken]))nextToken++;
    if(!u8[nextToken]){nextToken=0;return 0}
    const start=nextToken;
    while(u8[nextToken]&&!set.has(u8[nextToken]))nextToken++;
    if(u8[nextToken])u8[nextToken++]=0;
    else nextToken=0;
    return start;
  });
  bind('strpbrk',2,(p,chars)=>{
    const set=new Set(m.ansi.encode(str(chars)));
    while(u8[p]){if(set.has(u8[p]))return p;p++}
    return 0;
  });
  bind('toupper',1,n=>n<256?m.ansi.upper(n):n);
  bind('abs',1,n=>Math.abs(n|0));
  bind('atol',1,p=>parseInt(str(p),10)||0);
  bind('getenv',1,()=>0);
  bind('_access',2,(p,mode)=>{const f=host.vfs.stat(host.fullPath(str(p)));return f&&(!(mode&2)||!f.readOnly)?0:-1});
  for(const name of ['?_set_new_handler@@YAP6AHI@ZP6AHI@Z@Z','?set_terminate@@YAP6AXXZP6AXXZ@Z','?set_unexpected@@YAP6AXXZP6AXXZ@Z']) {
    let current=0;bind(name,1,p=>{const prev=current;current=p;return prev;});
  }
}
