import { languages,translateNote,audioCaveat } from './languages.js';
import { gatedFetch,onGate } from '../content/net.js';
import { showNet } from './netstatus.js';
// Static, so the launcher loads every page module up front. Chromium never
// refetches a dynamic import that a busy server refused once.
import { play } from './player.js';
import { prepareCodecs } from './codecs.js';

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const debug=local && query.get('debug')==='1';
const pageSize=6;
let releases=[],groups=[],compiled,objectBase=null,lang,t,page=0,session;
const compiledFor=r=>!compiled || compiled.has(r.id);
const canPlay=r=>r.launchable && compiledFor(r);
const readPreference=()=>{try{return localStorage.getItem('ll-language');}catch{return null;}};
const savePreference=()=>{try{localStorage.setItem('ll-language',lang);}catch{}};
const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/gi,'l').toLowerCase().replace(/ς/g,'σ');
const label=n=>Number.isInteger(n)? t.issue+' '+n : n;
const title=r=>r.title||r.topic||label(r.issue);
const setLabel=(node,value)=>{node.title=value;node.setAttribute('aria-label',value);};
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
async function json(url,signal) {
  const res=await gatedFetch(url,{signal});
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
  for (const [id,key] of Object.entries({search:'search',language:'language',back:'previous',next:'next',dismiss:'close',home:'home'}))
    setLabel($(id),t[key]);
  $('series').textContent=t.series;
  $('search').placeholder=t.search;
  $('search').value='';
  $('guestLabel').textContent=t.guest;
  $('unlock').querySelector('span').textContent=t.unlock;
  $('dismissError').textContent=t.close;
  $('retry').textContent=t.retry;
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
function status(r) {
  if (!r.launchable) return t.unavailable;
  if (!compiledFor(r)) return t.unbuilt;
  if (audioCaveat(r)) return audioCaveat(r);
  if (r.repaired) return t.restored;
  return t[r.status]||'';
}
function notes(r) {
  const raw=[r.repairNote,!r.repaired && r.launchWarning,!r.repaired && r.inventoryReason,...(r.notes||[])].filter(Boolean);
  return [...new Set(raw.map(text=>translateNote(r,text)).filter(Boolean))];
}
function tile(group) {
  const r=group[0],wrap=el('div','tile');
  const card=button('issue','',()=>launch(r));
  card.dataset.issue=r.issue;
  card.dataset.release=r.id;
  const badge=el('span','playmark'),details=el('span','summary');
  details.append(el('small','',label(r.issue)),el('b','',title(r)));
  if (status(r)) details.append(el('i',r.repaired && !audioCaveat(r)?'restored':'',status(r)));
  card.append(badge,details);
  card.disabled=!canPlay(r);
  wrap.append(card);
  if (group.length>1 || status(r) || notes(r).length) {
    const many=group.length>1;
    const more=button('editions',null,()=>showEditions(group));
    more.dataset.issue=r.issue;
    more.dataset.label=many?t.editions:t.details;
    more.append(el('span',many?'layers':'info',many?String(group.length):'i'));
    more.setAttribute('aria-haspopup','dialog');
    setLabel(more,[label(r.issue),title(r),many?t.editions+' ('+group.length+')':t.details].join(' · '));
    wrap.append(more);
  }
  return wrap;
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
  $('issues').replaceChildren(...found.slice(page*pageSize,page*pageSize+pageSize).map(tile));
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
function showEditions(group) {
  $('number').textContent=label(group[0].issue);
  $('selected').textContent=title(group[0]);
  $('variants').replaceChildren(...group.map(r=>{
    const edition=r.release.replace(/^Edition\b/,t.edition);
    const kind=r.mediaType==='collection'?t.collection+(r.disc?' '+r.disc:''):r.mediaType==='folder'?t.digital:t.cd;
    const box=el('div','variant');
    const start=button('version','',()=>launch(r));
    start.dataset.release=r.id;
    start.disabled=!canPlay(r);
    const info=el('span');
    info.append(el('strong','',[edition,kind].join(' · ')));
    const detail=[r.preferred && group.length>1?t.recommended:'',status(r)].filter(Boolean);
    if (detail.length) info.append(el('small','',detail.join(' · ')));
    start.append(info);
    if (canPlay(r)) start.append(el('span','playmark'));
    box.append(start);
    const messages=notes(r);
    if (messages.length) {
      const description=el('p','',messages.join('\n'));
      description.id='notes-'+r.id;
      start.setAttribute('aria-describedby',description.id);
      box.append(description);
    }
    return box;
  }));
  $('editionList').showModal();
}
function report(message,retry) {
  $('failed').textContent=t.problem;
  $('feedback').textContent=message;
  $('retry').hidden=!retry;
  $('retry').onclick=()=>{$('failure').close();retry?.();};
  $('failure').showModal();
}
function address(r) {
  const url=new URL(location.href);
  if (r) url.searchParams.set('release',r.id);
  else url.searchParams.delete('release');
  url.searchParams.delete('issue');
  url.searchParams.set('lang',lang);
  if (/^#(?:release[=:/-]?)?\d+$/.test(url.hash)) url.hash='';
  history.replaceState(null,'',url);
}
async function profileFor(r,signal) {
  const key=r.playerFix;
  if (key && !/^[0-9a-f]{64}$/.test(key)) throw Error('Invalid controls for edition '+r.id);
  const [profile,fix]=await Promise.all([
    json('content/'+r.id+'.json',signal),
    key ? json('content/controls/'+key+'.json',signal) : null,
  ]);
  if (profile.id!==r.id || profile.player_sha256!==r.player_sha256 || profile.language!==r.language ||
      profile.playerFix!==key || (key && (fix?.player!==profile.player_sha256 || !Array.isArray(fix.pages))))
    throw Error('Edition mismatch ('+r.id+')');
  if (fix) profile.playerPages=fix.pages;
  return profile;
}
async function launch(r) {
  if (session) return;
  if (!canPlay(r)) {
    address(null);
    showEditions(groups.find(g=>g.includes(r)));
    return;
  }
  $('editionList').close();
  const task=session=new AbortController();
  const {signal}=task;
  let context;
  const done=error=>{
    if (session!==task) return;
    session=null;
    task.abort();
    context?.close().catch(()=>{});
    $('unlock').hidden=true;
    $('game').hidden=true;
    $('chooser').hidden=false;
    address(null);
    const card=Array.from(document.querySelectorAll('#issues .issue')).find(node=>node.dataset.issue===String(r.issue));
    card?.focus({preventScroll:true});
    if (error) {
      console.error(error);
      const text=error.file?t.download.replace('{file}',error.file).replace('{status}',String(error.status||'—')):error.message||String(error);
      report([title(r),text].join('\n'),()=>launch(r));
    }
  };
  const cancel=()=>done();
  try {
    address(r);
    $('chooser').hidden=true;
    $('game').hidden=false;
    $('game').classList.add('starting');
    $('loading').textContent=t.loading;
    $('loading').hidden=false;
    $('nowPlaying').textContent=label(r.issue)+' · '+title(r);
    $('editionTip').textContent=[status(r),!r.repaired && r.launchWarning].filter(Boolean).join(' · ');
    $('editionTip').hidden=!$('editionTip').textContent;
    $('home').addEventListener('click',cancel,{signal});
    window.addEventListener('learningland-close',cancel,{signal});
    if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer==='undefined') throw Error('Learning Land requires cross-origin isolation (COOP / COEP).');
    // Call resume in the original activation task, before the first fetch.
    // Deep links can load and run while the browser waits for one gesture.
    context=new AudioContext();
    const unlock=()=>context.resume().then(()=>{if (!signal.aborted) $('unlock').hidden=true;}).catch(()=>{});
    unlock();
    $('unlock').addEventListener('click',unlock,{signal});
    context.addEventListener('statechange',()=>{if (context.state==='running') $('unlock').hidden=true;},{signal});
    const profile=await profileFor(r,signal);
    if (signal.aborted) return;
    await prepareCodecs(profile);
    if (signal.aborted) return;
    $('unlock').hidden=context.state==='running';
    $('home').removeEventListener('click',cancel);
    window.removeEventListener('learningland-close',cancel);
    $('game').classList.remove('starting');
    play({profile,objectBase,context,t,debug,guest:$('guest').checked,done});
  } catch(e) {done(e);}
}
async function init() {
  const [catalog,dev]=await Promise.all([json('content/catalog.json'), local?json('dev.json').catch(()=>null):null]);
  if (catalog.schema!==1) throw Error('Unknown catalog version');
  releases=catalog.releases;
  const available=dev?.compiled??catalog.compiled;
  if (available) compiled=new Set(available);
  if (local && dev?.objectBase) objectBase=dev.objectBase;
  const switchTo=k=>{chooseLanguage(k);savePreference();address(null);};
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
  $('dismiss').onclick=()=>$('editionList').close();
  $('guest').checked=query.get('guest')==='1';
  const id=query.get('release')??location.hash.match(/^#(?:release[=:/-]?)?(\d+)$/)?.[1];
  const r=releases.find(rec=>String(rec.id)===id);
  const initial=[r?.language,query.get('lang'),readPreference(),navigator.language,navigator.language.split('-')[0],'nl'].find(k=>Object.hasOwn(languages,k));
  chooseLanguage(initial);
  const issue=r?.issue??query.get('issue');
  if (id!=null && !r) {address(null);report(t.absent);return;}
  if (issue!=null) {
    const index=groups.findIndex(([a])=>String(a.issue)===String(issue) || Number(a.issue)===Number(issue));
    if (index<0) {address(null);report(t.absent);return;}
    page=Math.floor(index/pageSize);render();
    launch(r||groups[index][0]);
  }
}
$('dismissError').onclick=()=>$('failure').close();
// Page downloads that run out of attempts end in the normal error dialog.
onGate(r=>showNet(t||languages[navigator.language.split('-')[0]]||languages.en,r.state==='failed'?{state:'ok'}:r));
init().catch(e=>{
  console.error(e);
  t=languages[navigator.language.split('-')[0]]||languages.en;
  $('dismissError').textContent=t.close;
  $('retry').textContent=t.retry;
  $('notice').textContent=e.message;
  report(e.message,()=>location.reload());
});
