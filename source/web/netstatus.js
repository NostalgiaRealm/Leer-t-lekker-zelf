// The page's notice while downloads wait for a refusing server (HTTP 429/503).
// A worker read that ran out of attempts waits here for the player's Retry,
// so the game keeps its state and progress.
import { retryNow } from '../content/net.js';

export function showNet(t,report) {
  const box=document.getElementById('netwait');
  if (!box || !t) return;
  if (report.state==='waiting') {
    box.textContent=t.server;box.disabled=true;box.hidden=false;
  } else if (report.state==='failed') {
    box.textContent=t.download.replace('{file}',report.name||'').replace('{status}',String(report.status||'—'))+' '+t.retry;
    box.disabled=false;box.hidden=false;
    box.onclick=()=>{box.disabled=true;box.textContent=t.server;retryNow();};
  } else box.hidden=true;
}
