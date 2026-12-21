// Loaded by index.html. The launcher's own files load before its download gate exists. If a busy
// server refuses one (HTTP 429/503), wait and load the page again.
const waits=[1,2,4,8,16,30,30,30];
const text={nl:'Wachten op de server…',en:'Waiting for the server…',es:'Esperando al servidor…',it:'In attesa del server…',
  ru:'Ожидание сервера…',el:'Αναμονή για τον διακομιστή…',pl:'Oczekiwanie na serwer…',pt:'A aguardar o servidor…'};
let tries=0;
try {tries=Number(sessionStorage.getItem('ll-boot'))||0;} catch {}
const remember=n=>{try {n?sessionStorage.setItem('ll-boot',n):sessionStorage.removeItem('ll-boot');} catch {}};
try {
  if (!document.querySelector('link[rel=stylesheet]').sheet?.cssRules.length) throw Error('web/style.css');
  await import('./main.js');
  remember(0);
} catch (err) {
  const notice=document.getElementById('notice');
  if (tries<waits.length) {
    remember(tries+1);
    notice.textContent=text[navigator.language.slice(0,2)]||text.en;
    setTimeout(()=>location.reload(),waits[tries]*1000);
  } else {
    remember(0);
    notice.textContent=String(err.message||err);
  }
}
