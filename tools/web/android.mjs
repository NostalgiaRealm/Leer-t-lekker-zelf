// Isolated Android Chrome fixture. Never use a personal AVD, change its settings
// or address an arbitrary adb device. The emulator process stays attached.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';

const sdk=process.env.ANDROID_SDK_ROOT||process.env.ANDROID_HOME||path.join(os.homedir(),'Android/Sdk');
// QEMU treats commas in absolute paths as drive-option separators. Use
// this launcher's cwd alias for the lifetime of the attached child process.
const root=process.platform==='linux' && process.cwd().includes(',')?
  '/proc/'+process.pid+'/cwd/work/android':path.resolve('work/android');
const name='LearningLandTest35';
const avd=path.join(root,'avd'),config=path.join(avd,name+'.avd'),port=5588;
const serial='emulator-'+port, adbPort='5047';
const adbExe=path.join(sdk,'platform-tools/adb');
const emulator=process.env.EMULATOR_BIN||path.join(sdk,'emulator/emulator');
const androidEnv={...process.env,ANDROID_SDK_ROOT:sdk,ANDROID_HOME:sdk,ANDROID_AVD_HOME:avd,
  HOME:path.join(root,'home'),ANDROID_USER_HOME:path.join(root,'home','.android'),ANDROID_EMULATOR_HOME:path.join(root,'home','.android'),
  ANDROID_ADB_SERVER_PORT:adbPort,ADB_MDNS_AUTO_CONNECT:'',ADB_SERVER_SOCKET:'tcp:127.0.0.1:'+adbPort,
  XDG_CACHE_HOME:path.join(root,'cache')};
const call=(...args)=>execFileSync(adbExe,['-P',adbPort,...args],{env:androidEnv,maxBuffer:32<<20,timeout:30000,encoding:'utf8'}).trim();
export const adb=(...args)=>call('-s',serial,...args);

export function checkDevice() {
  assert(fs.existsSync(path.join(config,'config.ini')),'No isolated AVD');
  assert(fs.existsSync(path.join(root,'running.pid')),'Isolated launcher is not running');
  process.kill(Number(fs.readFileSync(path.join(root,'running.pid'),'utf8')),0);
  assert.equal(adb('emu','avd','name').split('\n')[0].trim(),name,'Unexpected AVD identity');
  assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
}
function prepare() {
  const img='system-images/android-35/google_apis_playstore/x86_64/';
  assert(fs.existsSync(path.join(sdk,img,'system.img')),'Install SDK Android 35 Play x86_64 image first');

  for (const dir of [avd,config,androidEnv.HOME,androidEnv.ANDROID_USER_HOME,androidEnv.ANDROID_EMULATOR_HOME,androidEnv.XDG_CACHE_HOME])
    fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(avd,name+'.ini'),['avd.ini.encoding=UTF-8','path='+config,'target=android-35',''].join('\n'));
  fs.writeFileSync(path.join(config,'config.ini'),[
    'AvdId='+name,'avd.ini.displayname='+name,'avd.ini.encoding=UTF-8','abi.type=x86_64','hw.cpu.arch=x86_64',
    'hw.cpu.ncore=4','hw.ramSize=4096','vm.heapSize=384','disk.dataPartition.size=6G','hw.device.name=LearningLand',
    'hw.keyboard=yes','hw.lcd.height=1600','hw.lcd.width=720','hw.lcd.density=320','hw.initialOrientation=Portrait',
    'hw.gpu.enabled=yes','hw.gpu.mode=swiftshader','hw.camera.front=none','hw.camera.back=none','hw.audioInput=no',
    'hw.audioOutput=no','hw.sdCard=no','fastboot.forceColdBoot=yes','showDeviceFrame=no','skin.dynamic=yes',
    'image.sysdir.1='+img,'tag.id=google_apis_playstore','tag.display=Google Play','PlayStore.enabled=true',''
  ].join('\n'));
}
async function free(p) {
  await new Promise((ok,fail)=>{
    const server=net.createServer();
    server.once('error',fail);
    server.listen(+p,'127.0.0.1',()=>server.close(ok));
  });
}
async function start() {
  await Promise.all([free(port),free(port+1),free(adbPort)]);
  prepare();
  const log=fs.openSync(path.join(root,'adb.log'),'w');
  const server=spawn(adbExe,['-P',adbPort,'--one-device',serial,'server','nodaemon'],{env:androidEnv,stdio:['ignore',log,log]});
  fs.writeFileSync(path.join(root,'running.pid'),String(process.pid));
  try {
    await delay(1000);
    if (server.exitCode!==null) throw Error('Private adb service could not start');
    await boot();
  } finally {server.kill('SIGTERM');fs.closeSync(log);fs.rmSync(path.join(root,'running.pid'),{force:true});}
}
async function boot() {
  const out=fs.openSync(path.join(root,'emulator.log'),'w');
  const child=spawn(emulator,['-avd',name,'-ports',port+','+(port+1),'-no-window','-no-snapshot','-no-boot-anim',
    '-no-audio','-gpu','swiftshader','-accel','on','-no-metrics'],{env:androidEnv,stdio:['ignore',out,out]});
  const exit=new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});
  const deadline=Date.now()+150000;
  try {
    while (Date.now()<deadline) {
      if (child.exitCode!==null || child.signalCode) throw Error('Emulator exited. See work/android/emulator.log');
      let ready=false;
      try {ready=call('devices').includes(serial+'\tdevice') && adb('shell','getprop','sys.boot_completed')==='1';}
      catch { /* adb reconnects once during boot */ }
      if (ready) {
        checkDevice();
        // Decline any host debugging request from outside the fixture.
        const tree=adb('exec-out','uiautomator','dump','/dev/tty');
        if (/Allow USB debugging/.test(tree)) {
          const cancel=tree.match(/resource-id="android:id\/button2"[^>]+bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
          if (cancel) {
            const [x,y,a,b]=cancel.slice(1).map(Number);
            adb('shell','input','tap',String((x+a)>>1),String((y+b)>>1));
          }
        }
        console.log('Ready',serial,adb('shell','getprop','ro.build.version.release'),adb('shell','wm','size'));
        await exit;
        return;
      }
      await delay(1500);
    }
    throw Error('Timed out waiting for '+name);
  } finally {if (child.exitCode===null && !child.signalCode) child.kill('SIGTERM');fs.closeSync(out);}
}
export async function connect(devicePort=8641) {
  checkDevice();
  const {_android}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
  const devices=await _android.devices({host:'127.0.0.1',port:Number(adbPort),omitDriverInstall:true});
  assert.equal(devices.length,1);
  const device=devices[0];
  assert.equal(device.serial(),serial);
  device.setDefaultTimeout(20000);
  const ip='http://127.0.0.1:'+devicePort+'/';
  let context;
  const close=async()=>{
    try {if(context) await context.close();}
    finally {
      await device.close();
      adb('shell','am','clear-debug-app');
      adb('reverse','--remove','tcp:'+devicePort);
    }
  };
  adb('reverse','tcp:'+devicePort,'tcp:'+devicePort);
  try {
    adb('shell','am','set-debug-app','--persistent','com.android.chrome');
    context=await device.launchBrowser();
    const page=context.pages()[0]||await context.newPage();
    const cdp=await context.newCDPSession(page);
    return {ip,close,context,page,cdp};
  } catch(e) {await close();throw e;}
}
export function rotate(orientation) {
  checkDevice();
  assert(['landscape','portrait'].includes(orientation));
  adb('shell','cmd','window','user-rotation','lock',orientation==='landscape'?'1':'0');
}
if (path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)) {
  const cmd=process.argv[2];
  if (cmd==='start') await start();
  else if (cmd==='prepare') prepare();
  else {
    checkDevice();
    if (cmd==='stop') adb('emu','kill');
    else if (cmd==='open') adb('shell','am','start','-W','-a','android.intent.action.VIEW','-d','about:blank','com.android.chrome');
    else if (cmd==='tree') console.log(adb('exec-out','uiautomator','dump','/dev/tty'));
    else if (cmd==='device') console.log(adb('shell','getprop','ro.build.fingerprint'),adb('shell','dumpsys','package','com.android.chrome').match(/versionName=[\d.]+/)?.[0]);
    else if (cmd==='rotate') rotate(process.argv[3]);
    else throw Error('Use prepare, start, stop, device, open, tree or rotate portrait/landscape.');
  }
}
export async function touch(cdp,x,y) {
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
export async function tapControl(page,cdp,selector) {
  const button=page.locator(selector);
  await button.scrollIntoViewIfNeeded();
  const r=await button.boundingBox();
  assert(r && r.width && r.height,selector+' unavailable');
  await touch(cdp,r.x+r.width/2,r.y+r.height/2);
}
export function tapAndroidLabel(label) {
  checkDevice();
  const tree=adb('exec-out','uiautomator','dump','/dev/tty');
  const items=tree.match(/<node [^>]+>/g)||[];
  const item=items.find(n=>n.includes('text="'+label+'"')||n.includes('content-desc="'+label+'"'));
  if (!item) throw Error('Missing '+label+' in '+tree.match(/(?:text|content-desc)="[^"]+"/g)?.join(' '));
  const box=item.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  assert(box);
  const [x,y,a,b]=box.slice(1).map(Number);
  adb('shell','input','tap',String((x+a)>>1),String((y+b)>>1));
}
export async function importDisc(page,cdp) {
  await tapControl(page,cdp,'#pickDisc');
  await delay(700);
  let downloads=false;
  try {tapAndroidLabel('Show roots');}
  catch (e) {if (e.message.includes('LLZ1.bin')) downloads=true;else throw e;}
  if (!downloads) {
    await delay(450);tapAndroidLabel('Downloads');
    await delay(450);
  }
  tapAndroidLabel('LLZ1.bin');
  await page.waitForFunction(()=>document.querySelector('#feedback.ok') || (document.getElementById('progress').hidden && document.getElementById('feedback').textContent.length>0),null,{timeout:120000});
  assert(await page.isEnabled('#start'),await page.textContent('#feedback'));
}
