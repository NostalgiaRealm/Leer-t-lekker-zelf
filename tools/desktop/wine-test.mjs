// Runs in the private, network-isolated test namespace. It controls only the
// packaged application launched here, via the namespace's loopback interface.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
const platform=process.argv[2],wine=platform==='wine';
const smoke=process.argv.includes('--smoke');
const release=process.argv.find(arg=>/^--release=\d{1,4}$/.test(arg));
const args=['--remote-debugging-port=9330','--enable-logging=stderr'];
if(release)args.push(release);
if(wine){
  args.unshift('E:\\LearningLand.exe');
  args.push('--enable-features=NetworkServiceInProcess2','--disable-direct-composition',
    '--disable-gpu','--no-sandbox');
}else args.push('--ozone-platform=x11');
const bin=wine?'wine':'/app/learningland';
const log=fs.openSync('application.log','a');
const report={platform,args,checks:[],externalRequests:[]};
let child, socket, sequence=0;
const calls=new Map();
async function send(method,params={}) {
  const id=++sequence;
  socket.send(JSON.stringify({id,method,params}));
  return Promise.race([
    new Promise((ok,fail)=>calls.set(id,{ok,fail})),
    wait(20000,null,{ref:false}).then(()=>{throw Error(method+' timeout');}),
  ]);
}
async function inspect(expression) {
  const {result,exceptionDetails}=await send('Runtime.evaluate',
    {expression,returnByValue:true,awaitPromise:true});
  if (exceptionDetails) throw Error(exceptionDetails.text);
  return result.value;
}
async function capture(name) {
  const {data}=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync('shots/'+name+'.png',Buffer.from(data,'base64'));
  report.checks.push({name,at:Date.now()});
  console.log(name);
}
async function openGame() {
  console.log(bin,args.join(' '));
  child=spawn(bin,args,{stdio:['ignore',log,log]});
  let tab;
  for (let i=0;i<60;i++) {
    await wait(1000);
    if (child.exitCode!==null) break;
    try {
      const tabs=await fetch('http://127.0.0.1:9330/json/list',{signal:AbortSignal.timeout(1000)}).then(r=>r.json());
      tab=tabs.find(t=>t.url.startsWith('learningland:'));
      if (tab) break;
    } catch {}
  }
  if (!tab) throw Error('No launcher detected');
  socket=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{socket.onopen=ok;socket.onerror=fail;});
  socket.onmessage=event=>{
    const {id,result,error,method,params}=JSON.parse(event.data), call=calls.get(id);
    if(method==='Network.requestWillBeSent' && /^https?:/.test(params.request.url))
      report.externalRequests.push(params.request.url.split('?')[0]);
    if (call) { calls.delete(id); if(error)call.fail(Error(error.message));else call.ok(result); }
  };
  await send('Network.enable');
  await wait(1200);
  const state=await inspect("({isolation:crossOriginIsolated,lang:document.documentElement.lang,issues:document.querySelectorAll('.issue').length,import:!!document.querySelector('input[type=file]'),playing:!document.getElementById('game').hidden})");
  console.log(state);
  if (!state.isolation || state.import || !state.issues) throw Error('Launcher did not initialize');
  report.launch=state;
  report.output=await inspect("({save:typeof window.learningLandDesktop?.savePdf,print:typeof window.learningLandDesktop?.print,node:typeof window.require})");
  if (report.output.save!=='function'||report.output.print!=='function'||report.output.node!=='undefined')
    throw Error('Sandboxed print bridge check failed');
  if (!release) {
    await capture('launcher');
    await send('Runtime.evaluate',{expression:"document.querySelector('#languages button[lang=nl]').click()",userGesture:true});
    await capture('dutch');
    const card=await inspect(`document.querySelector('.issue[data-release="483"]').getBoundingClientRect().toJSON()`);
    const x=card.x+card.width/2,y=card.y+card.height/2;
    for(const type of ['mousePressed','mouseReleased'])
      await send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,x,y});
  }
  for(let i=0;i<120;i++){
    await wait(500);
    const status=await inspect("({playing:!document.getElementById('game').hidden,ready:document.getElementById('loading').hidden,error:document.getElementById('feedback').textContent,canvas:document.getElementById('screen').getBoundingClientRect().toJSON(),release:new URL(location.href).searchParams.get('release')})");
    if(!status.playing || i===119) throw Error('Launch failed '+JSON.stringify(status));
    if(status.ready){
      report.game=status;
      console.log(status);
      await capture('intro');
      return;
    }
  }
}
try {
  await openGame();
  for(let i=0;i<1200;i++){
    if(child.exitCode!==null)break;
    if(i===20)await capture('menu');
    if((smoke&&i>=21) || fs.existsSync('finish')){
      fs.rmSync('finish',{force:true});
      await send('Runtime.evaluate',{expression:"setTimeout(()=>window.close(),50)",userGesture:true});
      for(let j=0;j<90&&child.exitCode===null;j++)await wait(250);
      break;
    }
    await wait(1000);
  }
  report.exit=child.exitCode;
  if(report.exit!==0 || report.externalRequests.length)throw Error('Exit or network check failed');
} finally {
  fs.writeFileSync('wine-test.json',JSON.stringify(report,null,2)+'\n');
  socket?.close();
  if (child?.exitCode===null) {
    if(wine) execFileSync('wineserver',['-k']); else child.kill();
  }
}
