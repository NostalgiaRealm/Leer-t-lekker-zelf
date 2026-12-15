// Runs in the private, network-isolated test namespace. It controls only the
// packaged application launched here, via the namespace's loopback interface.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
const args=['E:\\LearningLand.exe','--release=483','--remote-debugging-port=9330',
  '--enable-logging=stderr','--enable-features=NetworkServiceInProcess2',
  '--disable-direct-composition','--disable-gpu','--no-sandbox'];
const log=fs.openSync('application.log','a');
const report={args,checks:[]};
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
  console.log('wine',args.join(' '));
  child=spawn('wine',args,{stdio:['ignore',log,log]});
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
    const {id,result,error}=JSON.parse(event.data), call=calls.get(id);
    if (call) { calls.delete(id); if(error)call.fail(Error(error.message));else call.ok(result); }
  };
  await wait(1200);
  const state=await inspect("({isolation:crossOriginIsolated,lang:document.documentElement.lang,issues:document.querySelectorAll('.issue').length,open:!!document.querySelector('#picker[open]')})");
  console.log(state);
  if (!state.isolation || !state.open) throw Error('Launcher did not initialize');
  report.launch=state;
  await capture('launcher');
  const {root}=await send('DOM.getDocument');
  const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'#disc'});
  await send('DOM.setFileInputFiles',{nodeId,files:['D:\\LL01.iso']});
  let feedback;
  for (let i=0;i<90;i++) {
    await wait(500);
    feedback=await inspect("({disabled:document.getElementById('start').disabled,text:document.getElementById('feedback').textContent})");
    if (i%10===0 || !feedback.disabled) console.log(feedback);
    if (!feedback.disabled) break;
  }
  await capture('import');
  if (feedback.disabled) throw Error('Disc rejected');
  await send('Runtime.evaluate',{expression:"document.getElementById('start').click()",userGesture:true});
  await wait(3500);
  await capture('intro');
  const status=await inspect("({playing:!document.getElementById('game').hidden,error:document.getElementById('feedback').textContent,canvas:document.getElementById('screen').getBoundingClientRect().toJSON()})");
  console.log(status);
  if (!status.playing) throw Error('Launch failed');
  return status.canvas;
}
try {
  const view=await openGame();
  for(let i=0;i<1200;i++){
    await wait(1000);
    if(child.exitCode!==null)break;
    if(i===20)await capture('menu');
    if(fs.existsSync('finish')) {fs.unlinkSync('finish');break;}
  }
  report.exit=child.exitCode;
} finally {
  fs.writeFileSync('wine-test.json',JSON.stringify(report,null,2)+'\n');
  socket?.close();
  if (child?.exitCode===null) execFileSync('wineserver',['-k']);
}
