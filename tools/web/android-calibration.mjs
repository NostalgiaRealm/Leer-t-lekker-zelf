// Confirm what Android Chrome's page throttle actually slows on this emulator.
// This is an isolated CPU probe, never attached to a live game.
import {connect} from './android.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';
const link=await connect(8648);
try {
  const {page,cdp}=link;
  const measurements=[];
  for (const rate of [1,8,1]) {
    await cdp.send('Emulation.setCPUThrottlingRate',{rate});
    const result=await page.evaluate(async()=>{
      function timeLoop() {
        const times=[];
        let x=123;
        for (let k=0;k<12;k++) {
          const t=performance.now();
          for (let i=0;i<8000000;i++) x=Math.imul(x^i,1664525)+1013904223|0;
          times.push(performance.now()-t);
        }
        return {median:times.slice(3).sort((a,b)=>a-b)[4],times,x};
      }
      const main=timeLoop();
      const url=URL.createObjectURL(new Blob(['postMessage(('+timeLoop+')());'],{type:'text/javascript'}));
      const child=new Worker(url);
      const worker=await new Promise((resolve,reject)=>{
        child.onmessage=event=>resolve(event.data);
        child.onerror=event=>reject(Error(event.message));
      });
      child.terminate();
      URL.revokeObjectURL(url);
      if (worker.x!==main.x) throw Error('CPU probe mismatch');
      return {main,worker};
    });
    measurements.push({rate,...result});
    console.log(rate,'main thread median',result.main.median,'dedicated worker median',result.worker.median);
  }
  mkdirSync('work/oneclick/web',{recursive:true});
  writeFileSync('work/oneclick/web/calibration.json',JSON.stringify(measurements,null,2));
} finally { await link.close(); }
