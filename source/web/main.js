import { languages } from './languages.js';

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const debug=local && query.get('debug')==='1';
const pageSize=6;
let importing;
let releases=[], groups=[], compiled, objectBase=null, selected, imported, lang, t, page=0, revision=0, currentProfile;
const compiledFor=r=>!compiled || compiled.has(r.id);
const canPlay=r=>r.launchable && compiledFor(r);
const readPreference=()=>{try{return localStorage.getItem('ll-language');}catch{return null;}};
const savePreference=()=>{try{localStorage.setItem('ll-language',lang);}catch{}};
const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/gi,'l').toLowerCase().replace(/ς/g,'σ');
const label=n=>Number.isInteger(n)? t.issue+' '+n : n;
const setLabel=(el,value)=>{el.title=value; el.setAttribute('aria-label',value);};
const el=(tag,cls,text)=>{
  const out=document.createElement(tag);
  if (cls) out.className=cls;
  if (text) out.textContent=text;
  return out;
};
const button=(cls,text,click)=>{
  const node=el('button',cls,text);
  node.onclick=click;
  return node;
};
async function json(url) {
  const res=await fetch(url);
  if (!res.ok) throw Error(url+' HTTP '+res.status);
  return res.json();
}
function chooseLanguage(next) {
  lang=next;
  t=languages[next];
  document.documentElement.lang=lang;
  document.title=lang==='en'?t.series:t.series+' · Learning Land';
  $('language').value=lang;
  $('flag').className='flag '+lang;
  for (const b of $('languages').children) b.setAttribute('aria-pressed',String(b.lang===lang));
  for (const [id,key] of Object.entries({search:'search',language:'language',back:'previous',next:'next',dismiss:'close',variants:'edition'})) setLabel($(id),t[key]);
  $('series').textContent=t.series;
  $('search').placeholder=t.search;
  $('search').value='';
  $('pickFolder').textContent=t.folder;
  $('pickDisc').textContent=t.disc+' (ISO / BIN)';
  $('guestLabel').textContent=t.guest;
  $('start').querySelector('span').textContent=t.play;
  const list=new Map();
  for (const r of releases) if (r.language===lang) {
    if (!list.has(r.issue)) list.set(r.issue,[]);
    list.get(r.issue).push(r);
  }
  groups=Array.from(list.values()).sort(([a],[b])=>(Number(a.issue)||Infinity)-(Number(b.issue)||Infinity));
  for (const group of groups) group.sort((a,b)=>Number(canPlay(b))-Number(canPlay(a)) || Number(b.preferred)-Number(a.preferred) || a.id-b.id);
  page=0;
  render();
}
function render() {
  const q=fold($('search').value.trim());
  const found=groups.filter(g=>!q || g.some(r=>/^\d+$/.test(q)? r.issue===Number(q) :
    fold([r.title,r.topic,label(r.issue)].join(' ')).includes(q)));
  const pages=Math.ceil(found.length/pageSize);
  page=Math.max(0,Math.min(pages-1,page));
  $('count').textContent=t.issues+' · '+(q?found.length+' / ':'')+groups.length;
  $('notice').hidden=found.length>0;
  $('notice').textContent=found.length?'':t.none;
  $('issues').replaceChildren(...found.slice(page*pageSize,page*pageSize+pageSize).map(group=>{
    const r=group[0], card=button('issue','',()=>openIssue(group,r));
    card.dataset.issue=r.issue;
    const disk=el('span','disk'), details=el('span');
    details.append(el('small','',label(r.issue)),el('b','',r.title||r.topic||label(r.issue)));
    if (!r.launchable || t[r.status]) details.append(el('i','',r.launchable?t[r.status]:t.unavailable));
    card.append(disk,details);
    return card;
  }));
  $('nav').hidden=pages<2;
  $('back').disabled=page===0;
  $('next').disabled=page>=pages-1;
  $('pages').replaceChildren(...Array.from({length:pages},(_,i)=>{
    const b=button('',String(i+1),()=>{page=i;render();$('pages').children[i].focus();});
    b.setAttribute('aria-label',(i+1)+' / '+pages);
    if (i===page) b.setAttribute('aria-current','page');
    return b;
  }));
}
function stopImport() {
  revision++;
  importing?.terminate();
  importing=null;
}
function refreshPicker() {
  stopImport();
  currentProfile=null;
  selected=releases.find(r=>r.id===Number($('variants').value));
  const r=selected, matched=imported?.id===r.id;
  $('number').textContent=label(r.issue);
  $('selected').textContent=r.title||r.topic||label(r.issue);
  const secondary=r.requiresIssue?'Select both disc images. Issue '+r.issue+' also needs files from issue '+r.requiresIssue+'.':'';
  $('status').textContent=[t[r.status],!r.launchable?t.unavailable:!compiledFor(r)?t.unbuilt:null,
    r.inventoryReason,r.launchWarning,secondary].filter(Boolean).join(' · ');
  $('details').textContent=(r.bytes/1048576).toLocaleString(lang,{maximumFractionDigits:1})+' MiB · '+r.files.toLocaleString(lang)+' '+t.files;
  $('details').title=r.notes.join('\n');
  $('how').textContent=t.choose;
  $('feedback').textContent=matched?t.verified:'';
  $('feedback').className=matched?'ok':'';
  $('progress').hidden=true;
  $('pickDisc').disabled=$('pickFolder').disabled=!r.launchable;
  $('start').disabled=!canPlay(r) || !(objectBase || matched);
  $('folder').value=$('disc').value='';
}
function openIssue(group,r) {
  $('variants').replaceChildren(...group.map(a=>{
    const name=a.release.replace(/^Edition\b/,t.edition);
    const kind=a.mediaType==='collection'?t.collection+(a.disc?' '+a.disc:''):a.mediaType==='folder'?t.directory:t.cd;
    const option=new Option([name,'·',kind,a.preferred?'★':'',t[a.status],!a.launchable?t.unavailable:''].filter(Boolean).join(' '),a.id);
    return option;
  }));
  $('variants').value=String(r.id);
  refreshPicker();
  $('picker').showModal();
}
async function profileFor(r) {
  if (currentProfile?.id===r.id) return currentProfile;
  const profile=await json('content/'+r.id+'.json');
  if (profile.id!==r.id || profile.player_sha256!==r.player_sha256 || profile.language!==r.language) throw Error('CD profile mismatch');
  if (selected===r) currentProfile=profile;
  return profile;
}
async function verify(event) {
  const files=Array.from(event.target.files);
  if (!files.length) return;
  event.target.value='';
  stopImport();
  const rev=revision,r=selected;
  imported=null;
  $('start').disabled=true;
  $('feedback').className='';
  $('feedback').textContent=t.checking;
  $('progress').hidden=false;
  $('progress').value=0;
  const finish=message=>{
    if (rev!==revision) return;
    $('progress').hidden=true;
    $('feedback').textContent=message;
    stopImport();
  };
  try {
    const worker=importing=new Worker(new URL('./import-worker.js',import.meta.url),{type:'module'});
    worker.onerror=e=>finish(e.message||t.unavailable);
    worker.onmessage=({data})=>{
      if (rev!==revision) return;
      if (data.error) {finish(data.error);return;}
      if (data.media) {
        imported=data.media;
        $('feedback').className='ok';
        $('start').disabled=!canPlay(r);
        finish(t.verified);
        return;
      }
      const {checked,total,bytes,totalBytes}=data;
      $('progress').value=totalBytes?bytes/totalBytes:checked/total;
      $('feedback').textContent=t.checking+' '+checked+' / '+total;
    };
    const profile=await profileFor(r);
    if (rev!==revision) return;
    worker.postMessage({profile,files});
    // Load only the shared UI support modules while the selected CD is being verified.
    import('./player.js').catch(()=>{});
  } catch(e) {finish(e.message);}
}

async function launch() {
  if ($('start').disabled) return;
  const r=selected, media=imported?.id===r.id?imported:null;
  $('start').disabled=true;
  const context=new AudioContext();
  context.resume().catch(()=>{});
  $('picker').close();
  $('chooser').hidden=true;
  $('game').hidden=false;
  $('loading').textContent=t.loading;
  $('loading').hidden=false;
  const done=error=>{
    context.close().catch(()=>{});
    $('game').hidden=true;
    $('chooser').hidden=false;
    const card=Array.from($('issues').children).find(el=>el.dataset.issue===String(r.issue));
    card?.focus({preventScroll:true});
    if (error) {
      console.error(error);
      openIssue(groups.find(g=>g.includes(r)),r);
      $('feedback').className='';
      $('feedback').textContent=error.message||String(error);
    }
  };
  try {
    if (!crossOriginIsolated || typeof SharedArrayBuffer==='undefined') throw Error('Learning Land requires cross-origin isolation (COOP / COEP).');
    const [profile,{play},{prepareCodecs}]=await Promise.all([profileFor(r),import('./player.js'),import('./codecs.js')]);
    await prepareCodecs(profile);
    play({profile,media,objectBase,context,t,debug,guest:$('guest').checked,done});
  } catch(e) {done(e);}
}
async function init() {
  const [catalog,dev]=await Promise.all([json('content/catalog.json'), local?json('dev.json').catch(()=>null):null]);
  if (catalog.schema!==1) throw Error('Unknown catalog version');
  releases=catalog.releases;
  const available=dev?.compiled??catalog.compiled;
  if (available) compiled=new Set(available);
  if (local && dev?.objectBase) objectBase=dev.objectBase;
  const switchTo=k=>{chooseLanguage(k);savePreference();};
  for (const [key,label] of Object.entries(languages)) {
    const langButton=button('',label.name,()=>switchTo(key));
    langButton.lang=key;
    langButton.prepend(el('span','flag '+key));
    $('languages').append(langButton);
    const option=new Option(label.name,key);
    option.lang=key;
    $('language').append(option);
  }
  $('language').onchange=e=>switchTo(e.target.value);
  $('search').oninput=()=>{page=0;render();};
  $('back').onclick=()=>{page--;render();};
  $('next').onclick=()=>{page++;render();};
  $('dismiss').onclick=()=>$('picker').close();
  $('picker').onclose=()=>{if (!$('picker').open) stopImport();};
  $('variants').onchange=refreshPicker;
  $('pickFolder').onclick=()=>$('folder').click();
  $('pickDisc').onclick=()=>$('disc').click();
  $('folder').onchange=$('disc').onchange=verify;
  $('start').onclick=launch;
  const r=query.has('release')?releases.find(rec=>String(rec.id)===query.get('release')):null;
  const initial=[r?.language,query.get('lang'),readPreference(),navigator.language,navigator.language.split('-')[0],'nl'].find(k=>Object.hasOwn(languages,k));
  chooseLanguage(initial);
  const issue=r?.issue??query.get('issue');
  const index=groups.findIndex(([a])=>String(a.issue)===String(issue));
  if (index!==-1) {
    page=Math.floor(index/pageSize);render();
    const group=groups[index];
    openIssue(group,r||group[0]);
    if (local && query.get('autostart')==='1') launch();
  }
}
init().catch(e=>{console.error(e);$('notice').hidden=false;$('notice').textContent=e.message;});
