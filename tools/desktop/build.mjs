// Build the same previously staged runtime on all desktop targets.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash } from './local-data.mjs';
import { mkdtempSync, symlinkSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root=fileURLToPath(new URL('../..',import.meta.url));
process.chdir(root);
const load=file=>JSON.parse(readFileSync(file));
const {version}=load('package.json');
assert(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version));
const dest=resolve('work/release',version);
const runtime=join(dest,'runtime');
const recipe=load(join(dest,'runtime.json'));
assert.equal(recipe.version,version);
assert.equal(recipe.shellSha256,hash(readFileSync('tools/desktop/shell/main.mjs')),'Restage modified shell');
const tools=resolve('tools/desktop'), scratch=resolve('work/desktop');
const packages=join(dest,'packages');
const builds=join(dest,'unpacked');
for (const path of [packages,builds,scratch]) mkdirSync(path,{recursive:true});
const env={
  ...process.env,CSC_IDENTITY_AUTO_DISCOVERY:'false',CSC_LINK:'',CSC_KEY_PASSWORD:'',
  WIN_CSC_LINK:'',WIN_CSC_KEY_PASSWORD:'',WINEPREFIX:join(scratch,'builder-prefix'),
  WINEDEBUG:'-all',WINEDLLOVERRIDES:'mscoree,mshtml=',
};
function run(cmd,args,cwd=root) {
  execFileSync(cmd,args,{cwd,env,stdio:'inherit'});
}
function compare(dir) {
  const paths=readdirSync(dir,{recursive:true}).map(p=>p.replaceAll('\\','/'))
    .filter(p=>lstatSync(join(dir,p)).isFile()).sort();
  assert.deepEqual(paths,Object.keys(recipe.files).sort());
  for (const p of paths) {
    assert.equal(hash(readFileSync(join(dir,p))),recipe.files[p].sha256,'Runtime mismatch '+p);
  }
  assert.equal(hash(JSON.stringify(paths.map(p=>[p,recipe.files[p].size,recipe.files[p].sha256]))+'\n'),
               recipe.treeSha256);
}

compare(runtime);
const icon=join(scratch,'icon.png');
run('magick',['-background','none','-size','1024x1024',join(runtime,'web/icon.svg'),
              '-resize','1024x1024','-strip','PNG32:'+icon]);
const config={
  appId:'com.nostalgiarealm.learningland',productName:'Learning Land',asar:true,
  npmRebuild:false,buildDependenciesFromSource:false,extraMetadata:{version},
  directories:{output:builds,buildResources:scratch},
  files:['shell/main.mjs','package.json','!node_modules/**'],
  extraResources:[{from:runtime,to:'runtime',filter:['**/*']},{from:icon,to:'icon.png'}],
  win:{executableName:'LearningLand',signExecutable:false,icon},
  linux:{executableName:'learningland',category:'Game',icon},
  mac:{identity:null,notarize:false,hardenedRuntime:true,category:'public.app-category.games',icon},
};
const settings=join(scratch,'builder.json');
const archs=['win-x64','linux-x64','mac-x64','mac-arm64'];
const selected=process.argv.length>2 ? process.argv.slice(2) : archs;
assert(selected.every(x=>archs.includes(x)), 'Targets: '+archs.join(', '));

function sign(bundle) {
  const tool=execFileSync('python3',[join(tools,'fetch-codesign.py')],{encoding:'utf8'}).trim();
  const ent=join(tools,'entitlements.mac.plist');
  const args=['--config-file','/dev/null','sign','--timestamp-url','none',
              '--code-signature-flags','runtime','--entitlements-xml-file',ent];
  for (const name of readdirSync(bundle,{recursive:true}).sort()) {
    if (!name.endsWith('.app') || !lstatSync(join(bundle,name)).isDirectory()) continue;
    args.push('--code-signature-flags',name+':runtime','--entitlements-xml-file',name+':'+ent);
  }
  run(tool,[...args,bundle]);
}

for (const target of selected) {
  const [os,arch]=target.split('-');
  const mac=os==='mac';
  // electron-builder rejects an apostrophe in the absolute Mac output path.
  // A temporary link keeps the generated app under the project build folder.
  const tmp=mac ? mkdtempSync(join(tmpdir(),'learningland-')) : null;
  const link=tmp && join(tmp,'output');
  if (tmp) symlinkSync(builds,link,'dir');
  try {
    config.directories.output=link || builds;
    writeFileSync(settings,JSON.stringify(config,null,2)+'\n');
    run(process.execPath,[join(tools,'node_modules/electron-builder/out/cli/cli.js'),
        '--config',settings,'--'+os,'--'+arch,'--dir','--publish','never'],tools);
  } finally { if (tmp) { unlinkSync(link); rmdirSync(tmp); } }
  const base=mac ? 'mac'+(arch==='arm64'?'-arm64':'') : os+'-unpacked';
  const dir=join(builds,base);
  const bundle='Learning Land.app';
  if (mac) sign(join(dir,bundle));
  const resources=mac ? join(dir,bundle,'Contents/Resources') : join(dir,'resources');
  compare(join(resources,'runtime'));
  assert(existsSync(join(resources,'app.asar')));
  const name='Learning-Land-'+version+'-'+target;
  const file=join(packages,name+(os==='linux'?'.tar.gz':'.zip'));
  rmSync(file,{force:true});
  if (os==='linux') {
    run('tar',['--sort=name','--owner=0','--group=0','--numeric-owner',
      '--transform=s,^linux-unpacked,'+name+',','-czf',file,'linux-unpacked'],builds);
  } else {
    run('zip',['-q','-r','-y',file,mac?bundle:'.'],dir);
  }
  console.log('Checking '+file);
  run('python3',[join(tools,'verify.py'),target]);
}
if (selected.length===archs.length) run('python3',[join(tools,'verify.py'),'--manifest']);
