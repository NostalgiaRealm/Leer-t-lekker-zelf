// Runtime-only staging for web and desktop. No upload or deployment.
import assert from 'node:assert/strict';
import {
  linkSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {addresses, BLOCK} from '../../source/content/blocks.js';
const hash=data=>createHash('sha256').update(data).digest('hex');
async function hashFile(file){
  const sha=createHash('sha256');
  for await (const bytes of createReadStream(file,{highWaterMark:2**21})) sha.update(bytes);
  return sha.digest('hex');
}
import { checkProfile } from '../../source/content/mount.js';
import { beachSound, toolbarPages } from '../../source/content/toolbar-pages.js';


const root = fileURLToPath(new URL('../..',import.meta.url));
process.chdir(root);
const load = path => JSON.parse(readFileSync(path));
const json = value => JSON.stringify(value) + '\n';
const version = load('package.json').version;
assert(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version));
const web=process.argv.includes('--web');
const dest = process.env.LEARNING_LAND_STAGE || 'work/release/' + version + (web?'-web':'');
mkdirSync(dest,{recursive:true});
const next = mkdtempSync(dest+'/candidate-');
const files = {}, compiled='work/recomp/all/';
const summary = { images:0, variants:0, bindings:0, packs:0, objects:0, profiles:0, paths:0, repaired:0, supplements:[] };
function write(path, data) {
  assert(/^[a-zA-Z0-9_.\/-]+$/.test(path) && !path.includes('..') && !path.startsWith('/'));
  assert(!Object.hasOwn(files,path),'Two inputs for '+path);
  const target = join(next,path);
  mkdirSync(dirname(target),{recursive:true});
  writeFileSync(target,data);
  files[path] = { size:Buffer.byteLength(data), sha256:hash(data) };
}
function copy(file) {
  const name = 'source/'+file;
  assert(lstatSync(name).isFile());
  write(file,readFileSync(name));
}
function runtimeSources() {
  copy('index.html');
  for (const name of ['ansi','blocks','browser','saves','fonts','mount','net','packed','print-files']) copy('content/'+name+'.js');
  // Individual releases need only their own corrections. Keep one copy
  // per patch set and load it in parallel with the selected CD map.
  write('content/toolbar-pages.js',
    'export const toolbarPages = {};\nexport const beachSound = '+JSON.stringify(beachSound)+';\n');
  copy('recomp/modules.js');
  for (const dir of ['host','web','web/codecs']) {
    for (const file of readdirSync('source/'+dir).sort()) {
      if (dir==='web' && (file==='codecs'||file==='import-worker.js')) continue;
      const path=dir+'/'+file;
      if (dir==='web/codecs') {
        assert(['blocks.wasm','Zstandard-BSD.txt','legacy-avi.wasm','FFmpeg-license.txt','LGPL-2.1.txt','NOTICE.txt',
          'Zig-WASI-licenses.txt'].includes(file),'Review before packaging '+path);
      } else {
        assert(/^[a-zA-Z0-9-]+\.js$/.test(file) ||
          ['web/Comfortaa-Bold.otf','web/Comfortaa-OFL.txt','web/style.css',
            'web/hills.svg','web/icon.svg','web/sky.svg','web/title.svg'].includes(path),
          'Review before packaging '+path);
      }
      copy(path);
    }
  }
  assert(WebAssembly.validate(readFileSync(join(next,'web/codecs/legacy-avi.wasm'))));
}
function mapReleases() {
  const bundle='work/oneclick/', packed=bundle+(web?'web-packs/':'packs/'), fixed=bundle+'repairs/';
  const packageIndex=load(packed+'index.json');
  const {locations,packs,shared={}}=packageIndex;
  assert.equal(packageIndex.blockSize,BLOCK);
  const repairs=load(fixed+'repairs.json');
  const plan=web?packed:bundle;
  const startup=load(plan+'startup.json');
  const ahead=load(plan+'ahead.json');
  const catalog=load('work/content/catalog.json');
  const used=new Set(),variants=new Set(),seen=new Set(),ids=[];
  // The missing prompts are already in the game packs. Alias only
  // verified recordings, in the same language, on the affected CDs.
  // Stage before assigning pack slots so both package layouts work.
  function addPrompts(profile) {
    const {id,files}=profile;
    const addPrompt=(name, donor, original, digest)=>{
      const source=donor===id ? profile :
        load((repairs[donor]?fixed:'work/')+'content/'+donor+'.json');
      // Issue 9 uses the same nonverbal laughter in multiple regions.
      // Only this verified sound effect can come from a different language.
      if (name!=='S09_1050' || digest!=='2681d2b94d642c4ad4474f729d3bc95a4d659873ea07eba5ac01edb36d7ee5ad')
        assert.equal(source.language,profile.language);
      const path='D:\\AUDIO\\'+name+'.WAV';
      if(files.some(f=>f.path.toUpperCase()===path)) return;
      const voice=source.files.find(f=>f.path.toUpperCase()==='D:\\AUDIO\\'+original+'.WAV');
      assert.equal(voice?.sha256,digest,'Unexpected prompt for '+id+' '+name);
      files.push({...voice,path,donor});
    };
    // Jiggle Help still uses the original issue number after localization.
    if ([36,67,124,394].includes(id))
      addPrompt('J13_0190',id,'J21_0190','fb49ec4c430e83fcc7f0917ae147ba942bd0780836f1ea16a3e3b522cabcf534');
    if ([36,67,124,394].includes(id))
      addPrompt('J13_0200',id,'J21_0200','9ee59080b18d70b47f7db446b0ecc25b8720257f37b368461808a98b97c38556');
    if ([36,67,124,394].includes(id))
      addPrompt('J13_0220',id,'J21_0220','83b576c9b3f1adb4623f5b76eff8ef6bdbb446082d5946f316ab4a1c4fcb48b7');
    if (id===429)
      addPrompt('J13_0190',id,'J16_0190','7566c7e4e068fb12dc49b0917a409e14cd9c9e99b1fbed4588510fa39f9fa1e5');
    if (id===431)
      addPrompt('J17_0190',id,'J18_0190','31310fee01742e3a69ee47add47c2707cfc8862ce63a7d9ef5c914df800eebb4');
    // Round three needs a direction to place another domino.
    if ([6,29,49,119].includes(id))
      addPrompt('T05_0275',id,'T05_0260','a584372bf54f7e18557523d84113cac4a176bf013a92b089c5b997d008dda01e');
    if ([11,482].includes(id))
      addPrompt('T05_0275',id,'T05_0260','9ffb14b3c573e9617c99bf13bfffbe44c49f9f7aa8c9bb63da53bab10a18866d');
    if (id===136)
      addPrompt('T05_0275',id,'T05_0260','e1a17c5dd7009eac19548d3a32691189a43d7f65ac34f346c607e04b04379533');
    if (id===202)
      addPrompt('T05_0275',id,'T05_0260','1d5d04042fae13af35dac76dfab430efa8dd262d9b7f9f0b211c39d2aa4e2513');
    if (id===265)
      addPrompt('T05_0275',id,'T05_0260','f6d83f591940258fb84b4db828a0613759cef34c38771611c80a919b34632fa8');
    if (id===317)
      addPrompt('T05_0275',id,'T05_0260','ca16705470bc6614f34ec2ba55acde4621f5f9182971c570253e9ca3e31d02e8');
    if ([372,487].includes(id))
      addPrompt('T05_0275',id,'T05_0260','649c14fd4de4edbcfab2a77b6f51269d95a0258ad98ce3a0e4e7a755e6a8bef1');
    if ([411,418].includes(id))
      addPrompt('T05_0275',id,'T05_0260','64d1e78b1060c068d4a5f6abe57ba4ac250397fb92b79e58067ff78f3d460e3e');
    // The Dutch recording filenames have an O in place of zero or an extra dot.
    if ([324,493].includes(id))
      addPrompt('H11_0390',id,'H11_039O','72003647aa48226c624ebf84b3984ad3b49782fa999f0c4e801af0f612957028');
    if ([335,504].includes(id))
      addPrompt('T22_0355',id,'T22_.0355','ee87bacd0516f7547cea82e0ccc9e05a704707d8942a67ddd30eb81f029bb150');
    // An idle prompt uses the timer condition as its name instead of 1070.
    if ([155,195].includes(id))
      addPrompt('T24_SYSTEMSECONDS-LL_TIMER>30',id,'T24_1070','d4a8c37435a3bbe84e089ecc31c7358a3dfaade2528c03a51fe42de90cd220a8');
    if (id===284)
      addPrompt('T24_SYSTEMSECONDS-LL_TIMER>30',id,'T24_1070','ab6678ee6645dcbbb5120910f407b32bb89cc7d8c38b28d2684738f12e5ffda5');
    // Restore Help and an equivalent reply from the same random response list.
    if (id===450)
      addPrompt('T37_0061',id,'T37_0060','5c20dee95637f085b7b64193a11a910eb322104ebc3a6f0404de22cd88642b05');
    if (id===172)
      addPrompt('S38_0410',id,'S38_0420','ea5abc836741d829f5cc54a53a9ddabe39c5943bfd55b90e8d01e107cfe32b11');
    if (id===298)
      addPrompt('S38_0410',id,'S38_0420','ad9ff7e50d432f1a97a6127f4f15460c61463608ff911cab99d90df6dea452b0');
    if ([10,33,44,53,114,422].includes(id))
      addPrompt('S09_1050',140,'S09_1050','2681d2b94d642c4ad4474f729d3bc95a4d659873ea07eba5ac01edb36d7ee5ad');
    // The hidden teddy squeaks during the pause. Reuse the shared toy sound from issue 32.
    if ([38,69,101,126,396].includes(id))
      addPrompt('F25_0440',27,'SQUEAK','7706bd38313918b5fb64afe8e063b9a872db06fe234ec7483d86a60543e1cf57');
    if ([156,196].includes(id))
      addPrompt('F25_0440',167,'SQUEAK','7706bd38313918b5fb64afe8e063b9a872db06fe234ec7483d86a60543e1cf57');
    if (id===285)
      addPrompt('F25_0440',292,'SQUEAK','7706bd38313918b5fb64afe8e063b9a872db06fe234ec7483d86a60543e1cf57');
    if ([338,507].includes(id))
      addPrompt('F25_0440',514,'SQUEAK','7706bd38313918b5fb64afe8e063b9a872db06fe234ec7483d86a60543e1cf57');
    if (id===438)
      addPrompt('F25_0440',445,'SQUEAK','7706bd38313918b5fb64afe8e063b9a872db06fe234ec7483d86a60543e1cf57');
    // The example between the matching-cat instructions uses a meow from this same board.
    if ([39,70,102,127,157,286,339,397,439,508].includes(id))
      addPrompt('F26_0035',id,'F26_1000','f24e3ec3de0f79b4c23d5d2f796937ea1cc0a3971000108a6a15f87143a1615e');
    // After printing, return through the localized Funstation welcome-back line.
    if ([35,66,98,123,393].includes(id))
      addPrompt('F22_2361',id,'F22_0040','f957a7954daaacde2a47ebeb2a1dcea210e13e3e97c6d22b128636d5af13c27b');
    if (id===153)
      addPrompt('F22_2361',id,'F22_0040','bffa0a1463cba133720a99fe67a1e0a9eafa57f96681f9a82899b3cdb947d6c9');
    if (id===219)
      addPrompt('F22_2361',id,'F22_0040','9f5cee7417d9ef9a5d22289ae2c98eb427263a00d5d67199417728efd5c4e6e8');
    if (id===255)
      addPrompt('F22_2361',id,'F22_0040','fe2eae1bb9d8bc9b24e03878225a0a2f5f6cb8ef224320f0b9d9309d020b4492');
    if (id===282)
      addPrompt('F22_2361',id,'F22_0040','e9fc65772e47620b0ddab35d41a9e9347f4aa07ff07006ce0b849cdb0e8c249a');
    if ([335,504].includes(id))
      addPrompt('F22_2361',id,'F22_0040','cb2b2fbeab78238d97c93984406a6752fbeba90f39bd592e0538bffd37c02ec0');
    if (id===435)
      addPrompt('F22_2361',id,'F22_0040','39738673e7a2e7eca2ffc5014a4850707fbb11f4cfd5a68eff74de619d3c3837');
    // The final drawing step has only the take also used in Help in three editions.
    if ([335,504].includes(id))
      addPrompt('F22_0481',id,'F22_0480','42262fc794b041c6ad00ae0e2e3018b41a123ed52cb45193024651290c228ebe');
    if (id===435)
      addPrompt('F22_0481',id,'F22_0480','91d44e9548d558e2dedc85c525c191ff2874b0fe18e1d054787c4ffe291e3808');
    // The Portuguese Help branch still asks for the previous issue when showing the arrow keys.
    if ([96,433].includes(id))
      addPrompt('F19_0160',id,'F20_0160','7590c36a7787a20f77e09f6b2e98b6db91acf5f7d18e40152592f24800f58126');
    // The third incidental after finding Mickey and Tess uses the unused deputy line.
    if (id===168)
      addPrompt('F33_0440',id,'F33_0420','93f18b645b561faa992d46587affe0937bf13dba8320452850f118f209a8baea');
    if (id===226)
      addPrompt('F33_0440',id,'F33_0420','3854e1c5d2e87794fbc014a69bfa41ba32d4864060adf2390d31f3e74392e75b');
    if (id===293)
      addPrompt('F33_0440',id,'F33_0420','0567215f070978320d380cea95dc765c79aba48eac686f7da29ef004f378e998');
    if ([346,515].includes(id))
      addPrompt('F33_0440',id,'F33_0420','e3e4d97eb31381e5ae25e572335e693043234d1a7eed45d72d3dc9412cd9edb1');
    if (id===446)
      addPrompt('F33_0440',id,'F33_0420','ca993a59a64d93253db21e602756ed2a0b3c6f1709052ce69527fc95e2335901');
    // After 30 idle seconds, repeat how to use the banknote buttons.
    if (id===183)
      addPrompt('F48_0175',id,'F48_0130','6ba676f0d36ccef4eef0cc5f0e43c1d7e4694a46359cddeef83c778ee6052889');
    if (id===241)
      addPrompt('F48_0175',id,'F48_0130','bae6d16472bb892d0b1f3f5aa273e9614d739a360821ae28f4bbe0ba362221b9');
    if (id===308)
      addPrompt('F48_0175',id,'F48_0130','d4d381ec7dfcf8f9150d22821a66bfc6f2c33e563ea7c904c0809191bb95eb66');
    if ([360,530].includes(id))
      addPrompt('F48_0175',id,'F48_0130','3c90add9146f28583c400914a8ba0989c3d4bebd5c51b5fee6eff5447402543a');
    if (id===461)
      addPrompt('F48_0175',id,'F48_0130','95358a881d6d3e03d72ab8b303bb5e2c02b5914b6bee5d13d826734a38f75bf5');
    // Replay the local question and its first proposed choice when the shorter Help-only recording is absent.
    if ([376,491].includes(id))
      addPrompt('B09_0141',id,'B09_0140','e0ef5fa88daa908b2a163fc4530e1a6dc09d9120741f37c3113fdfa4ee6dcbc0');
    if ([376,491].includes(id))
      addPrompt('B09_0151',id,'B09_0150','7fb9ac78eeae61f3d695c79fc3a7bb418c4a1b0445c7c0ed4050643ae1b987b3');
    if ([376,491].includes(id))
      addPrompt('B09_0161',id,'B09_0160','5aad6550cde73dac1f0498bb8ea283babfee9fe9f72ef5e5356870fd18171e4b');
    if ([376,491].includes(id))
      addPrompt('B09_0171',id,'B09_0170','60613bed23c156ea5a62525f0bfb5adc3567e43ce8d973640535e4da629b64ab');
    if ([376,491].includes(id))
      addPrompt('B09_0181',id,'B09_0180','849175f4b92b562a092ae82b3c95c1584073cf13ce8c5acf3a9ca1b5b8a38311');
    if ([376,491].includes(id))
      addPrompt('B09_0191',id,'B09_0190','522783d014d953ee8e2b2fbc7a8153212ebabec42d3faffa7671489b2540ef5d');
    if ([376,491].includes(id))
      addPrompt('B09_0201',id,'B09_0200','a547888dfe47d1a9b96ffd95e71b424549dc4166011ed90dbff843adc55b5ad1');
    if ([376,491].includes(id))
      addPrompt('B09_0211',id,'B09_0210','da7a38cc96dbc88ca29693f680b1056270bc3b27af4a2936ed2b9a05d6bc2843');
    if ([376,491].includes(id))
      addPrompt('B09_0221',id,'B09_0220','9e8ad95f42e9c59b1fc76a905b0068f020e3b5acbfd103db8c59e2b869b90925');
    if ([376,491].includes(id))
      addPrompt('B09_0231',id,'B09_0230','29c5720e09829b3b727db66ee9253b722ebe9733b6d8f371be8ab55d4eef0d5c');
    if ([376,491].includes(id))
      addPrompt('B09_0241',id,'B09_0240','acb2ffc4f5fbf33048fecc8bb0e216e5e0888178e7f2d14fe7b151ee73acca7f');
    if ([376,491].includes(id))
      addPrompt('B09_0251',id,'B09_0250','b1cde6eb4ff25b317f891abb8e7a3942d43cc840c431d1fa9aa5ad25e1c97f77');
    if ([376,491].includes(id))
      addPrompt('B09_0261',id,'B09_0260','dc2febef6a1dc6d09bb2ff8daff796ce46ab13e46504881d980809c205b10891');
    if ([376,491].includes(id))
      addPrompt('B09_0271',id,'B09_0270','85de3209ff052952e670d469b9276b3ff8da49f31450aeb31278f16a80b962e7');
    if ([376,491].includes(id))
      addPrompt('B09_0281',id,'B09_0280','b4f8a17fd22c1df288086fe1a5579a31074b22c9443d8c23a8cc891600a5c2ab');
    if ([10,33,53,114].includes(id))
      addPrompt('B09_0271',id,'B09_0270','aeadc68eef5407870fb9edc5a763ccc2114fa0018d52828352c750020c9cc93c');
    if ([44,422].includes(id))
      addPrompt('B09_0271',id,'B09_0270','fd38dd9869921cad2dff784079250a8a5c8714bee5d54926c047113a260d1fc1');
    if (id===206)
      addPrompt('B09_0271',id,'B09_0270','da4042a77a5fbe3bdd4e1ecfc5be8744c245ec219864821d5ddf404b8d9e1d30');
    if ([252,261].includes(id))
      addPrompt('B09_0271',id,'B09_0270','0818bca2c3767e36cc5db3f2a95139b640e725ec9d59a8c5412386bd38a87bad');
    if (id===269)
      addPrompt('B09_0271',id,'B09_0270','fb85f71c8726c7807e24029b8963e9f90460de80ad8ca6c2def5dc5e7c485165');
    // On an already selected picture, use the local invitation to try again. The Dutch start prompt has an alternate ending.
    if ([17,58,87,384].includes(id))
      addPrompt('B14_0605',id,'B14_0600','b6bf0aad43fe784eb572feeefea28d56120771250ae8fc21650b5051da7efd43');
    if ([327,496].includes(id))
      addPrompt('B14_0605',id,'B14_0600','79a40f2b9c59a30d7170bd0206a2f7070cae9f8306fb1f6552a1641c59358ba6');
    if (id===427)
      addPrompt('B14_0605',id,'B14_0600','0d6d9d524b78fe792dc4a504a00ef34deba2d072b6fd83d216183be351c2013f');
    if ([327,496].includes(id))
      addPrompt('B14_0161',id,'B14_0160','3c7969fcfd84ca82cb1cfcf1bb8921b732c3634254947ed00d7b20ebed9d9030');
    // Reuse the same introductory response before announcing the elephant.
    if ([346,515].includes(id))
      addPrompt('B33_0285_ALT',id,'B33_0285','46bf5d6973d81d5747974c1041ab6927b96f0f622477ad141c1d51a5032336fe');
    if (id===446)
      addPrompt('B33_0285_ALT',id,'B33_0285','483f529c8b817da9d1acd34641ebbe7df887b076f9e91370d1e533af1f1dc8dc');
    // Use the other Dutch retry prompt and the corresponding Portuguese animal names before their spoken facts.
    if ([347,517].includes(id))
      addPrompt('B35_0416',id,'B35_0415','22b83b61e2c9996c46f2fe48b9df722cd0ba08d79a43e57a690fee4d1779f21b');
    if (id===448)
      addPrompt('B35_0610_A',id,'B35_0330','eb48bd2a47707674f9b02710e30a0f612875bd29977ada1dd363320ef4353237');
    if (id===448)
      addPrompt('B35_0620_A',id,'B35_0340','27861ca2ffd6e2dd6caa331cd5a727ff4a70ccdba6199ceb969d92b2d35526a6');
    if (id===448)
      addPrompt('B35_0630_A',id,'B35_0345','f88a55925e9172d831c12922069fc6fa8775687e0d0342530b0ccffdb25c2a7d');
    if (id===448)
      addPrompt('B35_0640_A',id,'B35_0350','baa2a33831c9aa9eeac439ce8540c626bf2644b742a576fb1c6339934212e920');
    if (id===448)
      addPrompt('B35_0650_A',id,'B35_0355','aca935b6dcf1fc8292c6eba3684814b3bb0e6a432eb3a34daa7e418c6dd7410c');
    if (id===448)
      addPrompt('B35_0660_A',id,'B35_0360','9ea6d113d9a8ae47b492227fe7796153ed4da11c3308029232eca525d721f293');
    if (id===448)
      addPrompt('B35_0670_A',id,'B35_0365','d3604e4d1c2b63cffb40ce5ffbbccb2867a8b39fb42c5ad34e372357fe0a9b7d');
    if (id===448)
      addPrompt('B35_0680_A',id,'B35_0370','ae42f181794437ed410dee3bf34abc9dde14d86661eaf5456a336a0f4021906c');
    if (id===448)
      addPrompt('B35_0690_A',id,'B35_0375','703ecc505e228d52b41e25c05df37b3ff11106072cdadab119cffe855ff8b49c');
    if (id===448)
      addPrompt('B35_0700_A',id,'B35_0380','396b138d56e6e4ce90eeba1d2643efeaccd04b244db77e49a1d4f3f1e43a0e3a');
    if (id===448)
      addPrompt('B35_0710_A',id,'B35_0385','8019ffd6471723afb7cfd7753bc17412460d26d85368389c17ba25f0059c5b59');
    if (id===448)
      addPrompt('B35_0715_A',id,'B35_0390','e0ecb38d3036b99571ff26477d342c95ded1c5e4eb6e56625472bac5ecc8d4f6');
    if (id===448)
      addPrompt('B35_0720_A',id,'B35_0395','dbee14aebcf11ae69ad9bdcfe7f25555f228d8c153e6f587613a747ebdc59844');
    if (id===448)
      addPrompt('B35_0730_A',id,'B35_0400','e445557ea3a72a442d2ae289f80e595c5153eab6d230dca9f45387467499a063');
    if (id===448)
      addPrompt('B35_0740_A',id,'B35_0405','2dbfcbf41ccf7baf822fd1f49ba98db81c74721e67d1698e60ace8146db70798');
    // The alternate Dutch responses identify the same animals in the authored order.
    if ([350,520].includes(id))
      addPrompt('B38_0371',id,'B38_0370','83945467242aa796ad229852836b376760588da56d5c2cb99f2887ca5ce046a1');
    if ([350,520].includes(id))
      addPrompt('B38_0381',id,'B38_0380','888b57301ff41aee6a64eb20c6a214d8a22d46a340d6804866c916b8221f8332');
    if ([350,520].includes(id))
      addPrompt('B38_0391',id,'B38_0390','1e9d9b65719e7b6c9dafc55ab60f97fc7d1bbf753597838d8c9c4de3300dfa3b');
    if ([350,520].includes(id))
      addPrompt('B38_0401',id,'B38_0400','16380de487a928d079462fbf72302b97ad549983378ca2aa8d46af6ada9960f0');
    if ([350,520].includes(id))
      addPrompt('B38_0411',id,'B38_0410','28007aa7abdcc88b3acffdcdc42ddf4dc364c3603d1031bf633782abcf9b4c73');
    if ([350,520].includes(id))
      addPrompt('B38_0421',id,'B38_0420','e7f63d9b9d4f0888a1d63674855b38fff94c42c856dfc09a8d906a6f0d93988f');
    if ([350,520].includes(id))
      addPrompt('B38_0431',id,'B38_0430','fa8504c8cacef01c3344095821515940d4df8ad464b2fce5866ebcb4f328dba4');
    if ([350,520].includes(id))
      addPrompt('B38_0441',id,'B38_0440','f0c15ae1e9b5659632f537ae2ec3bc35d5ce68a578d48093ee514b6a66ebb034');
    if ([350,520].includes(id))
      addPrompt('B38_0451',id,'B38_0450','d7ce76ab93bb6e0437a3c64660fdca4d67e3522465f5196d55587ec936db9e21');
    if ([350,520].includes(id))
      addPrompt('B38_0452_1',id,'B38_0452','cc63c9d7a4e6a6cede54a1dcf4ddfe876970bd9dd9125b1f119ae78d378f1ff1');
    if ([350,520].includes(id))
      addPrompt('B38_0453_1',id,'B38_0453','fa611d8dd37a0c6e757e7dd39d769e43f0156a75b46bb0a360fc3986419cef48');
    if ([350,520].includes(id))
      addPrompt('B38_0455_1',id,'B38_0455','1eeebc822c124f015c1de10f914e495c5f9bca120fe4a3b4dc34355f4619f46d');
    if ([350,520].includes(id))
      addPrompt('B38_0456_1',id,'B38_0456','3111c999520cc03ec191b8547e49887d8cce9265ca5f30dbc860860916cb6652');
    // Item 13 uses the lion clue numbered 0246, as in the Italian and Russian lists.
    if (id===232)
      addPrompt('B39_0244',id,'B39_0246','1ff83e056f08c5126a9b218fda1970bdcfa1fac604b3057e6388224c73668a40');
    if ([351,521].includes(id))
      addPrompt('B39_0244',id,'B39_0246','1e4c7fd587fea53313d27fdc263eea5dd01c214ddf7c6f96c991478414560f2a');
    if (id===452)
      addPrompt('B39_0244',id,'B39_0246','ba2eb812d670d0ed20949fa6cdb96c17ac4123c84756cfc6bc0c1bf9138f64c2');
    // Returning players need the recorded Dutch birthday cues under both sets of names.
    if ([328,497].includes(id))
      addPrompt('H15_0502',id,'H15_0500','9484921212a29aab1e55c9879b9c1cbb56e04b8dcc066b69658a91c344001ce5');
    if ([328,497].includes(id))
      addPrompt('H15_0511',id,'H15_0510','ec9727ca6dc4bb498a2c6bb0c150cc135eaaf022dadb9af6659b8568bfbc0261');
    // Use the Dutch toolbar directions before the existing character prompt.
    if ([344,513].includes(id))
      addPrompt('H01_0570',375,'PG75','e56b25484da520d39031d41422294b10e7506c2cd983822a83a82725c92d0b10');
    // The panda rollover uses 700 instead of the original recording numbered 0700.
    if ([3,23,46,116].includes(id))
      addPrompt('B02_700',id,'B02_0700','193609e2aedb30daf194c57361cd5966d0a1d4c909de95b8521130898cbcf84d');
    if ([133,163].includes(id))
      addPrompt('B02_700',id,'B02_0700','413325ef6e1a281d082b1ea24efa5d80d504018cd336a918fbf13e9dcdfd0acb');
    if (id===262)
      addPrompt('B02_700',id,'B02_0700','2fa78bbf4a3c42e5d24d605089b6930d5d8e1635c19a1f28b714f29d157e5733');
    if ([314,479].includes(id))
      addPrompt('B02_700',id,'B02_0700','a220c8ffde33e9d21c99207eb91bae58da3ad16693584580016fb10d93ec4397');
    if ([377,484].includes(id))
      addPrompt('B02_700',id,'B02_0700','931d686512dc990ba0e8945be20a6ee9dedd5da9aad400712c5de332c524089f');
    if (id===378)
      addPrompt('B02_700',id,'B02_0700','fabb5fc52c71c0cc6866a72d5d3e62303b426e66f9aef623db9c19231f13c9a3');
    if ([408,415].includes(id))
      addPrompt('B02_700',id,'B02_0700','9c203bc47d007409cc20d016f7bc3e0487284ebb31b105b964d31be97a4afee6');
    // On Dutch Help, ask where these animals belong and explain how to drag them.
    if ([377,484].includes(id))
      addPrompt('B02_3000',id,'B02_0250','7182bb186c82170278a3cea594e5d61147b5be15af8658c7fdf15dc43798e321');
    if ([377,484].includes(id))
      addPrompt('B02_3010',id,'B02_0240','939854b9b5056382b57e29245d7163b9df76bd5db4ebf4df9c27ad951c83f862');
    // After 30 seconds at the squirrel replay prompt, repeat the invitation to play again or return Home.
    if ([112,413,420].includes(id))
      addPrompt('B07_1375',id,'B07_1370','ed97558b82a778cdccb4730ff5a53db650be08c5d4471c900030789799274f58');
    if ([374,489].includes(id))
      addPrompt('B07_1375',id,'B07_1370','e2f9ea51d09ead6e73ad3faefb8e756ce0acaa6ddc2b9eb069ecf149a3594034');
    // Use the other spoken welcome when returning to the veterinary practice.
    if ([249,478].includes(id))
      addPrompt('B15_0040',id,'B15_0050','fbebd417f3eef1491572d0df805a39ee5f1bfe76a7903c451b1985e0aab6a82b');
    // After a second incorrect answer, repeat the missing instruction to press the indicated button.
    if (id===432)
      addPrompt('B19_0421',id,'B19_0438','7b52ca78efd150da271d6530a8ff439b73dd66ba2d0ead57ab160e66b21a91d8');
    if (id===432)
      addPrompt('B19_0431',id,'B19_0438','7b52ca78efd150da271d6530a8ff439b73dd66ba2d0ead57ab160e66b21a91d8');
    // Repeat the local print instructions on Help and timeout as in Russian and Italian copies.
    if (id===242)
      addPrompt('B49_0610',id,'B49_0430','106a531b14c033cad6cb9c9c8f9c3b0a48d751f13786e14db18d143ff44294b0');
    if ([361,531].includes(id))
      addPrompt('B49_0610',id,'B49_0430','b22edebd1780392b21d9155c47212a3c4a31db329977ab27710428c51f1b1c86');
    if (id===462)
      addPrompt('B49_0610',id,'B49_0430','c58861d7e2789cbb9c67a1573cc2e5118af6d2a885b83d041b8b31c8f42e8c23');
    // For PT-only pair #8 use existing snail names for both snails plus Biff on protective shells and habitats.
    if (id===467)
      addPrompt('B54_0300',451,'B38_0410','b8363e010baafeeede107c517c1f3f18494fbcea3dcc80e449194ede8bf71d96');
    if (id===467)
      addPrompt('B54_0420',440,'M27_0870','41fb371e20c302a2f4be5f40c5e4cb97c912a0bb37d3cab1a4ad4290132318b9');
    if (id===467)
      addPrompt('B54_0630',420,'B07_0380','38e2a6e7f54aa4bee7aed0c73e87aa5557b0287ddb15357113fcffdf422b6d55');
    // Portuguese 21 selects one of three equivalent prompts on a retry.
    // LAST_PIECE in toolbar-repair.py uses otherwise unoccupied
    // Jiggle names. Keep the three original localized samples.
    // Portuguese 14 takes place at a birthday, not at Bruno’s house.
    if (id===427) {
      addPrompt('J13_0011',429,'J16_0074','e07139bda4c36b0be51931e605d7265d791ec1d3259a95ac8a941a2b6022a7c8');
      addPrompt('J13_0012',429,'J16_0072','79d1d8521f3e83cbd5ff46742f241e3cbce2a7b4866a0bb74118c00e29a78ad7');
      addPrompt('J13_0013',429,'J16_0076','6bb8d57152f48c41d0d850ec3d5fa3721b767c7c96e91bf60646d83561fb01eb');
      addPrompt('J13_0014',429,'J16_0078','7ef99f6a6555f95666d04256148f3626d1d01cbf3c0e9bd5bc1e65d5fbb7e513');
    }
    // Several English and Russian puzzles describe another issue's
    // location. These directions name the target without the old setting.
    if ([270,271].includes(id)) {
      addPrompt('J09_0011',309,'J49_0076','1444a9f2403d24b98c5f98dc1fb2b4a85f0d79759b37091e08e589db4e2bc7e7');
      addPrompt('J09_0012',273,'J13_0072','46e31f46b6015be6f9f2d7cf2d170658e5aab582e6b6e431e0c221c5593fd004');
      addPrompt('J09_0013',309,'J49_0078','ddd2c4092be76e58c954aecdf7fff04f62b64fa0e32acf7c81195ec4b9dc9494');
      addPrompt('J09_0014',309,'J49_0072','f3927f2dcf3b4e88c35df412199f468ca6b55e02a846c3cc52437fae5fa1e6ab');
    }
    if ([297,298].includes(id)) {
      addPrompt('J37_0011',309,'J49_0076','1444a9f2403d24b98c5f98dc1fb2b4a85f0d79759b37091e08e589db4e2bc7e7');
      addPrompt('J37_0012',273,'J13_0072','46e31f46b6015be6f9f2d7cf2d170658e5aab582e6b6e431e0c221c5593fd004');
      addPrompt('J37_0013',309,'J49_0078','ddd2c4092be76e58c954aecdf7fff04f62b64fa0e32acf7c81195ec4b9dc9494');
      addPrompt('J37_0014',309,'J49_0072','f3927f2dcf3b4e88c35df412199f468ca6b55e02a846c3cc52437fae5fa1e6ab');
    }
    if ([295,296].includes(id)) {
      addPrompt('J33_0011',309,'J49_0076','1444a9f2403d24b98c5f98dc1fb2b4a85f0d79759b37091e08e589db4e2bc7e7');
      addPrompt('J33_0012',309,'J49_0074','40050374904ea34067bae4602f8891b8689a27133185347a0602f027b14802a5');
      addPrompt('J33_0013',309,'J49_0078','ddd2c4092be76e58c954aecdf7fff04f62b64fa0e32acf7c81195ec4b9dc9494');
      addPrompt('J33_0014',309,'J49_0072','f3927f2dcf3b4e88c35df412199f468ca6b55e02a846c3cc52437fae5fa1e6ab');
    }
    if ([475].includes(id)) {
      addPrompt('J09_0011',257,'J17_0072','b93c9d874384543506420ca6cdb9a5d3c81346c7774ac4c4261ebb5a0d2e35cb');
      addPrompt('J09_0012',247,'J13_0072','e195c7464acb0a9be5cb2c91bf9d16c8f72daad2ec2a7c7b04c9f3dd5ddcb5fe');
      addPrompt('J09_0013',247,'J13_0076','7140693e4a5cc97c2b130de15cda805931d9dd6a2216b2f20d98c61848cae5cb');
      addPrompt('J09_0014',247,'J13_0078','b3b1109d9fafa7fbe19ac621288e575ae184eb83b1e2e753ec981680fb574cab');
    }
    if ([250].includes(id)) {
      addPrompt('J13_0011',247,'J13_0074','56473f7bd0bba1e23444dfdf382977112b69e66557b99b3b8e76a297e5b1f79b');
      addPrompt('J13_0012',247,'J13_0072','e195c7464acb0a9be5cb2c91bf9d16c8f72daad2ec2a7c7b04c9f3dd5ddcb5fe');
      addPrompt('J13_0013',247,'J13_0076','7140693e4a5cc97c2b130de15cda805931d9dd6a2216b2f20d98c61848cae5cb');
      addPrompt('J13_0014',247,'J13_0078','b3b1109d9fafa7fbe19ac621288e575ae184eb83b1e2e753ec981680fb574cab');
    }
    // Give the Dutch narrator the right destination. Some later discs
    // repeat the previous setting even when the characters have moved.
    if ([324,325,326,493,494].includes(id)) {
      addPrompt('J09_0011',510,'J25_0074','d07872650785f7d2b6dc16de7c788975145f383b0f370c4a2f4befbc5dcb1c7d');
      addPrompt('J09_0012',510,'J25_0072','b56b82c1f8de71d90ccc154b1c10c44956a5eeb54fcb50a0f4be9b3a9b178e93');
      addPrompt('J09_0013',510,'J25_0076','8dc51372b8b96d522f4c03a82e27ea1965f0d41428a0e2462468e4d8ab447e1a');
      addPrompt('J09_0014',510,'J25_0078','f0541858b8b7fa0fa2f365d005623c24540d5a58bad4f5861602263fe4faa514');
    }
    if ([327,328,496,497].includes(id)) {
      addPrompt('J13_0011',498,'J13_0074','c538deddc42ca7d958d057be35e8671c5b1db0624784db7b7829bd6761f35f3f');
      addPrompt('J13_0012',498,'J13_0072','813f1af2cf6739f50310f7228e51546bfed76853a100e9ecbeab1a64d1135119');
      addPrompt('J13_0013',498,'J13_0076','48da5f2967ba2577094d323a58420bbb5e1d1f17b5eefd2bf47907368f53fb84');
      addPrompt('J13_0014',498,'J13_0078','96202875dc360359f4eca2299dad29a2c1224cee72e3d8a911404159b9e4db23');
    }
    if ([333,502].includes(id)) {
      addPrompt('J17_0011',531,'J49_0076','c1703ec9749cd84e31b925dc7e7e04259aa5a47e9f0450f0785da7c3db006ade');
    }
    if ([351,521].includes(id)) {
      addPrompt('J37_0011',531,'J49_0076','c1703ec9749cd84e31b925dc7e7e04259aa5a47e9f0450f0785da7c3db006ade');
      addPrompt('J37_0012',498,'J13_0072','813f1af2cf6739f50310f7228e51546bfed76853a100e9ecbeab1a64d1135119');
      addPrompt('J37_0013',531,'J49_0078','f3cee069996c2acffa6b3dc372989c5f41f327aa2c03579b055e0ffe9589f95c');
      addPrompt('J37_0014',531,'J49_0072','c5863c658285bdf0d0a4cd7f8b01eaab11b591e79a270d6706afeffa9ec2c0f5');
    }
    if ([355,525].includes(id)) {
      addPrompt('J41_0011',510,'J25_0074','d07872650785f7d2b6dc16de7c788975145f383b0f370c4a2f4befbc5dcb1c7d');
      addPrompt('J41_0012',510,'J25_0072','b56b82c1f8de71d90ccc154b1c10c44956a5eeb54fcb50a0f4be9b3a9b178e93');
      addPrompt('J41_0013',510,'J25_0076','8dc51372b8b96d522f4c03a82e27ea1965f0d41428a0e2462468e4d8ab447e1a');
      addPrompt('J41_0014',510,'J25_0078','f0541858b8b7fa0fa2f365d005623c24540d5a58bad4f5861602263fe4faa514');
    }
    // Give each corrected last-piece clue its own name. The original
    // recording is used by other branches and must stay available.
    if (id===160)
      addPrompt('J29_0011',id,'J29_0076','4af30e3cba9e58d86c4f27d116a6d1c2d88023aa6ae6e88b31ccc4741ad6cbe3');
    if (id===244)
      addPrompt('J49_0011',id,'J49_0074','36bee6c175ed3c002a97f809936e87eca1425e22aa6394088dfdd6cb8bfd5431');
    if (id===311)
      addPrompt('J49_0011',id,'J49_0074','40050374904ea34067bae4602f8891b8689a27133185347a0602f027b14802a5');
    if (id===364)
      addPrompt('J49_0011',id,'J49_0074','a1782fc17d89105b0d730a5bc2e2b7fc4dd13c6515156b9f4eb9576d0e419962');
    if (id===464)
      addPrompt('J51_0011',id,'J51_0074','4c76b7703bfe4093ba6ee20c12675d4b0cdfad13162e51f908c6f2dd468a0321');
    if (id===533)
      addPrompt('J49_0011',id,'J49_0074','a1782fc17d89105b0d730a5bc2e2b7fc4dd13c6515156b9f4eb9576d0e419962');
    if ([9,32,52,113].includes(id)) {
      addPrompt('J01_0910',id,'J01_0074','4e39532d17bfa7f880d063327531f015bfc14047db3f421c25881e71b59defa9');
      addPrompt('J01_0920',id,'J01_0072','8cc3b766a11cff3bdc7017ec356e2940a0a188c9dd21b8babb64cb3213a56369');
      addPrompt('J01_0930',id,'J01_0076','8c06ca59d855b738b311edd3a1ebc178db86952d02a498f353823a08cf01fa78');
    }
    if ([112,413,420].includes(id)) {
      addPrompt('J05_0910',id,'J05_0074','1d399c4b6dbb5add8a4f765ac79dfa8ff65851d35880f5b936ab4e08e2726788');
      addPrompt('J05_0920',id,'J05_0072','55243dd168d9a1e7b13a7b2f6ec9d1c77e2cb9e2d6619e9e9bc25abdf05ac19e');
      addPrompt('J05_0930',id,'J05_0076','e4817829d4288fc643e8b3ffb6b9eda98237b94d039185899406197c0c835f60');
    }
    if ([138,139,165].includes(id)) {
      addPrompt('J01_0910',id,'J01_0074','57214dd40f59d5bdf6213fc01c8a93f3fe9df09bd90ca2e449ff456e4c0faada');
      addPrompt('J01_0920',id,'J01_0072','767c0eba4a84a96422bccb85a993fbe26f4ef686aa17763c865daf0f2ff174ef');
      addPrompt('J01_0930',id,'J01_0076','08a321b4d565b31f94de4194def37f257a37ffd9086fc39e7c3b239c5fadfd29');
    }
    if (id===204) {
      addPrompt('J01_0910',id,'J01_0074','e59191730c0d01dc9f10f3a44d1e30622f7b676b3beabe698fff8e8ac8b87031');
      addPrompt('J01_0920',id,'J01_0072','e8ebf162f2c96ea282a2d303c45b19c11b1631a8cdfdf29d3de544b9d1b481d8');
      addPrompt('J01_0930',id,'J01_0076','b4b07d6ae139eddf6b2cf90ba38b462af9970fa3612ae49103dcdbff34fb9de3');
    }
    if (id===205) {
      addPrompt('J01_0910',id,'J01_0074','c63a921aa43b0e41a0702376da7c7e80c0c893bca20afb22ff0dee79cea561ea');
      addPrompt('J01_0920',id,'J01_0072','40669c1bb33ee292cdbe2703e16ce13bbe6f1a492fbae2284b6ebcef065cdb57');
      addPrompt('J01_0930',id,'J01_0076','eab582dc00f6198057063a4e52ff988024cc76a3a280939c34b60a1f0fb6867e');
    }
    if ([319,320].includes(id)) {
      addPrompt('J01_0910',id,'J01_0074','83d44607d49591df0bfba2116f7ce5f119d73ea1204095466125961b3369ea7c');
      addPrompt('J01_0920',id,'J01_0072','944c661b0dfc132836d4911c19bc9d75bc169d1bd90c9d67811b7a4743838509');
      addPrompt('J01_0930',id,'J01_0076','2e2015c830b7618ada283f51a92365f3947ff76f5b1a25569516f4b74f2e985c');
    }
    if ([375,490].includes(id)) {
      addPrompt('J01_0910',id,'J01_0074','9e691b1ad8d586034f1d8ef63e4efe8986196eab2b31d18f8516eefaf9957a72');
      addPrompt('J01_0920',id,'J01_0072','083f46d829f9621569c9162b9ccc68ec434e8093c818c8d62e7177b694122ace');
      addPrompt('J01_0930',id,'J01_0076','267ea227b5fc2390ab545768b96d63378407067faff18f0f40307441b8bd3076');
    }
    // Tiago is at home in issue 5. Only issue 6 takes place on the beach.
    if ([411,418].includes(id)) {
      addPrompt('J05_0910',433,'J20_0072','905c86092dd81e1c6db62620b99fb90927bd792700249da9fe491eb249c0c9c7');
      addPrompt('J05_0920',433,'J20_0074','19a6ccdbe99f08bd85f0f9851eaae2e1a6388ee4258f99fee35871c47ed15210');
      addPrompt('J05_0930',433,'J20_0076','5b0210049bbdcb84b80b31097218ebffd0756ddf0eec5100487044f3ee962081');
      addPrompt('J05_0940',433,'J20_0078','5fcc5f74d05d731ecfd0c8f83f4ff70a607522b571bdff778c78b021e7844ee5');
    }
    if ([412,419].includes(id)) {
      addPrompt('J05_0910',id,'J05_0074','4a53a54e8d49224e552b57a4ac797bd798d4c0619fdc72ea0b009e9ce3770edc');
      addPrompt('J05_0920',id,'J05_0072','b7ac564ccc0192be1bba74d64acfbaf6672f386b9fba7e6a31b879beaa79b5b3');
      addPrompt('J05_0930',id,'J05_0076','570335778476f464a12a2327fb1350aad76f6a5aabf7522cb704888c80b1b17a');
    }
    if (id===421) {
      addPrompt('J01_0910',id,'J01_0074','3710a7a725275c67dd5e26cac585c18efc8863f145e6abc233d69b41f33cdff2');
      addPrompt('J01_0920',id,'J01_0072','9fe3f135e00d78f219cbf46ce26213bb5c68e61d76ebd701c86c017ac7809b07');
      addPrompt('J01_0930',id,'J01_0076','dd2638903096d8c7bf625fe50cd021a1f8e53ebd335cc02be6ddbd31f1d7fe77');
    }
    if ([373,488].includes(id))
      addPrompt('JO2_0050',372,'JO2_0050','83e91d246648032b4be998537ce173346646ebb5befc1ff2f74903ff9b623c56');
    // When Sue is the last missing piece, some players in issues 2–8
    // request the absent 0078. Their own 0200 names Sue's activity.
    if ([3,4,23,25,46,47,116,117].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','442d8b55311334924247ff38c7d8bc38e5835be1a07a13afb8acb3ee4d7446f4');
    if ([5,6,7,28,29,30,48,49,50,118,119,120].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','4e7f0d6c565b8242becb263897feaf1888b1cd3794460d5bfe13e2f0f5e4eea9');
    if ([11,316,481,482].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','3d8371f488b02675da6625619ec50b5c7175699283935a9f7c2da11077d22e6f');
    if (id===107)
      addPrompt('JO2_0078',id,'JO2_0200','ed190d714bc1c2e4ae49321dc1e059fb3ce5af6b90c7d3d7a9630fa3e6f0b4ab');
    if ([111,409,410,416,417].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','f2764b4f40fef4cd723aaecee3c6c7ad317916cea895c5aaba24653c2ae108f7');
    if ([134,135,136,137,164].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','ce5a83a08103e416360da5a4cfbf5cc84243e0560430173964e8ff150e193be9');
    if (id===199)
      addPrompt('JO2_0078',id,'JO2_0200','7a93bbbf20346a701d70d755454691f73fe9ebbfccb3d693b5121539688f31b0');
    if (id===202)
      addPrompt('JO2_0078',id,'JO2_0200','5375f0bc2a6e9eeec65352b247dd7debde9a8be186175876e6174884141b0619');
    if (id===203)
      addPrompt('JO2_0078',id,'JO2_0200','fbf5fc01dc0945c20dd8ac930823291f20566eeade34912e9dee601da6754353');
    if ([253,314,315,479,480].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','e939de8fa32a3bf06f9133dcefd41ef80af46456bb8569dd94a6525c43cd9722');
    if ([260,318].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','4efe3a33fcc451a528d30f4b71eb6ceaa281262676df9be0d0d3642416a946f7');
    if ([262,263,264,265,266,267].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','8d758b135a5ade2c50d32a9efc972d7db5f4d19eeedf4482f17b2ca59c4798c1');
    if (id===268)
      addPrompt('J01_0078',id,'J01_0200','8d758b135a5ade2c50d32a9efc972d7db5f4d19eeedf4482f17b2ca59c4798c1');
    if (id===317)
      addPrompt('JO2_0078',id,'JO2_0200','c4c509666029025b7f3a4454efd2ab6669522750e85d70f29076cb9842db3ba5');
    if ([342,362,372,373,377,484,485,486,487,488].includes(id))
      addPrompt('JO2_0078',id,'JO2_0200','1c2541e36c45e20dd9ea8ab1552433973c3dd0b4fea9e21529f48ac3cd2ef8d1');
    if ([374,489].includes(id))
      addPrompt('J01_0078',id,'J01_0200','1c2541e36c45e20dd9ea8ab1552433973c3dd0b4fea9e21529f48ac3cd2ef8d1');
    if ([408,415].includes(id))
      addPrompt('J02_0078',id,'J02_0200','f2764b4f40fef4cd723aaecee3c6c7ad317916cea895c5aaba24653c2ae108f7');
    // The disc omits the middle recording. Reuse its first alternative.
    if (id===434)
      addPrompt('S21_0411',id,'S21_0410','fb1c3fd313d1ec50660bce76be398fb8cd560b0428d24164876ae109fbfefe99');
    if ([44,422].includes(id))
      addPrompt('M09_0457',id,'M09_0456','3af62f58b15792a5eaf24534d748af1003e92ad00f71e7c162452dc7b4a65b7c');
    if ([96,433].includes(id))
      addPrompt('H01_0740',407,'H01_0740','ee2dc9697fad16db338cd09f7ec76505ed914743d66e35666619ebbf5871d369');
    if ([96,433].includes(id))
      addPrompt('H01_0750',407,'H01_0750','e11eaf53ba0d780ed74f315abf01de24a4e5782e9c8db7e5f9455c7984217064');
    if ([79,423].includes(id)) {
      addPrompt('J10_0066',44,'J09_0066','5a85c9d936149a81e86334065936a033a7abac2c241af813d64bd5595968daef');
      addPrompt('J10_0065',44,'J09_0065','48fb9bfed7d3b45519db96c66f847b21968a5dd4b01362f30b800a6f5fe2cef8');
      addPrompt('J10_0070',44,'J09_0070','f650de4e66f39f411a850607a9350967c3b5b8032cf1501f7363f7427ea00ec3');
    }
    if ([1,12,45,115,380].includes(id))
      addPrompt('JO1_0210',id,'JO1_0220','995be88af584ad15337d2d2dfca8147ec7061b02449dc30d50cc644b0e817db8');
    if ([77,407,414].includes(id))
      addPrompt('JO1_0210',id,'JO1_0220','8c8dd920b6fb41baa0671e29b28aa1d24ded2eab83025d5275fb62b76701192e');
    if ([132,162].includes(id))
      addPrompt('JO1_0210',id,'JO1_0220','80b6bb6f5671e7d6623fa2721bf822fae46d1c6b777138cf89b355ebf9243c88');
    if ([254,313,379,472].includes(id))
      addPrompt('JO1_0210',id,'JO1_0220','388dc2dcc44923063dc297e525870b0ad36f4002f44aac0b2164869c8835f242');
    if ([321,483].includes(id))
      addPrompt('JO1_0210',id,'JO1_0220','096e042afdf67d8e928509f5e9bf59f5b1759c685f2d4fac29aea71283c3affa');
    if ([381].includes(id))
      addPrompt('JO1_0210',id,'JO1_0220','46c35d2f2d2dc0fce36133d238268e0bfdcb1202a71a399e6b78e56483493861');
    // The dinosaur fact is named 0675 on the disc. Use the same
    // actor's existing pond instructions for the two missing reminders.
    if ([43,73,108,131].includes(id))
      addPrompt('M30_0680',id,'M30_0675','e2ab91f99dbd750911ab4cc1baf28904540ad89432bc0eb424a370dbc83c646f');
    if ([161].includes(id))
      addPrompt('M30_0680',id,'M30_0675','5bb8febb076e656bf289273ebb9d33b31f9e292efe92e51ce5fef4ed54e63c0b');
    if ([223].includes(id))
      addPrompt('M30_0680',id,'M30_0675','645ba580022d1fcc3aeaba362c9560d695311689a42fd3fa2da8094ac015cd59');
    if ([343,512].includes(id))
      addPrompt('M30_0680',id,'M30_0675','18770d51ec28d42dd4d415a9f465aef9af77dc5bd2d90854f467d74848177852');
    if ([443].includes(id))
      addPrompt('M30_0680',id,'M30_0675','6870413728eff8976d3f37031f8e7d3b1fa7d539a0a9b77a5e927e93e0535ef1');
    if ([132,162].includes(id))
      addPrompt('BO1_0700',id,'BO1_0065','6a34ae7f868f66a48f3712139c63863d2ceac001b838abb569926f74a8985659');
    if ([132].includes(id))
      addPrompt('BO1_0710',id,'BO1_0670','8cb907bf062e721dbeed32ee8cbadfd63999ba49a9404e83d9ce970a2fa290ff');
    if ([162].includes(id))
      addPrompt('BO1_0710',id,'BO1_0670','70b154401b4cea4c6949fcd89a60c5ed4c43cacc71e42f4c38b9ea68f1351982');
    if ([198].includes(id))
      addPrompt('BO1_0700',id,'BO1_0065','55a9eebd8ea8d9d3b722cebbb023ec754a59a37f135bd5774a7e56ba7602fdf4');
    if ([198].includes(id))
      addPrompt('BO1_0710',id,'BO1_0670','9ed837f274a6afcaa0634a07f500b0a50cfd584a99bfde504fff19997838eb5a');
  }
  const excluded=/(?:^|[\\/])(?:desktop (?:db|df)|finder\.dat|desktop\.ini|thumbs\.db|\.ds_store|file_id\.diz|mycode\.txt|ll7 original\.dat|(?:player\d+|issuelog)\.ini|[^\\/]*\.(?:gid|reg|lld|tmp|zip|rar|7z|lnk|iso|nrg|mdf))$/i;
  const extras=/^(?:[A-Z]:[\\/])?GFX[\\/]|(?:^|[\\/])[^\\/]+\.(?:zip|rar|7z|iso|nrg|mdf)\.files(?:[\\/]|$)|\.(?:a[4-7]p|ai|eps|psd|fla|sea|doc|docx|rtf|pk|sfk|scc)$/i;
  for(const row of catalog.releases) {
    const id=row.id;
    assert.equal(id,ids.length);
    const info=repairs[id];
    const meta=load((info?fixed+'recomp/':compiled)+id+'/game.meta.json');
    const profile=load((info?fixed:'work/')+'content/'+id+'.json');
    assert.equal(meta.release,id);
    assert.equal(profile.id,id);
    assert.equal(profile.language,row.language);
    assert.equal(profile.issue,row.issue);
    assert.equal(meta.modules[0].sha256,profile.player_sha256);
    assert(profile.launchable,'Unresolved issue '+id);
    profile.files=profile.files.filter(f=>!excluded.test(f.path) && !extras.test(f.path));
    addPrompts(profile);
    profile.packs={};
    for (const f of profile.files){
      const ext=locations[f.sha256];
      assert(ext||shared[f.sha256],'Missing packed resource '+id+' '+f.path+' '+f.sha256);
      seen.add(f.sha256);
      delete f.blocks;
      if (ext) {
        f.packed=ext;
        profile.packs[ext[0]]=packs[ext[0]];
      } else {
        const a=f.shared=shared[f.sha256];
        for(let i=0;i<a.length;i+=4)profile.packs[a[i]]=packs[a[i]];
      }
    }
    const hashes=new Set(profile.files.map(f=>f.sha256));
    for (const mod of meta.modules) {
      assert(hashes.has(mod.sha256) || (mod.repair && hashes.has(mod.repair.sha256)),'Unknown input for '+id+' '+mod.file);
      assert.equal(mod.wasm,'images/'+mod.image+'/game.wasm');
      assert.equal(mod.codeMap,'images/'+mod.image+'/game.codemap.bin');
      used.add(mod.image);
      if(mod.patches) variants.add(mod.sha256);
      summary.bindings++;
    }
    profile.bytes=profile.files.reduce((sum,f)=>sum+f.size,0);
    if(info){
      profile.repaired=true;profile.repairNote=info.note;
      summary.repaired++;
    }
    if(id===404&&!info) {
      profile.repaired=true;profile.repairNote='Four startup helpers restored from English issue 56.';
      profile.status='indexed';profile.notes=[profile.repairNote];summary.repaired++;
    }
    if(profile.repaired) for (const target of [profile,row]) {
      for(const field of ['inventoryReason','alternate','launchWarning','requiresIssue'])delete target[field];
      target.launchable=true;
    }
    for (const k of ['notes','status','repairNote','repaired','player_sha256','launchable','bytes']) row[k]=profile[k];
    const pages=toolbarPages[profile.player_sha256];
    if (pages?.length) {
      const data=json({player:profile.player_sha256,pages});
      const key=hash(data);
      profile.playerFix=row.playerFix=key;
      const path='content/controls/'+key+'.json';
      if (!files[path]) write(path,data);
    }
    row.files=profile.files.length;
    summary.paths+=row.files;
    delete profile.blockSize;
    if(startup[id]) {
      const byName=new Map(Object.entries(profile.packs).map(([k,[h]])=>[h,+k]));
      for(const [field,rows] of [['startup',startup[id]],['ahead',ahead[id]||[]]]) {
        profile[field]=rows.map(([h,a,n])=>{
          assert(byName.has(h));
          const slot=byName.get(h);
          assert(a>=0 && n>0 && n<=1048576 && a+n<=profile.packs[slot][1]);
          return [slot,a,n];
        });
      }
    }
    checkProfile(profile);
    addresses(profile);
    assert(!meta.localData);
    const metadata=json(meta);
    assert(!metadata.includes('/home/'));
    write('recomp/'+id+'/game.meta.json',metadata);
    write('content/'+id+'.json',json(profile));
    ids.push(id);
  }
  assert.equal(ids.length,541);
  summary.profiles=ids.length;
  summary.objects=seen.size;
  assert.equal(seen.size,Object.keys(locations).length+Object.keys(shared).length,'Reassemble packs to drop unused media');
  write('content/catalog.json',json({...catalog,compiled:ids,version,bundled:true}));
  for(const image of [...used].sort()){
    const stem='images/'+image+'/game.';
    const wasm=readFileSync(compiled+stem+'wasm');
    assert(WebAssembly.validate(wasm));
    write('recomp/'+stem+'wasm',wasm);
    write('recomp/'+stem+'codemap.bin',readFileSync(compiled+stem+'codemap.bin'));
    summary.images++;
  }
  summary.variants=variants.size;
  mkdirSync(join(next,'content/packs'),{recursive:true});
  for(const [sha256,size] of packs){
    assert(/^[a-f0-9]{64}$/.test(sha256));
    const input=packed+sha256+'.llp';
    const name='content/packs/'+sha256+'.llp';
    const target=join(next,name);
    assert(lstatSync(input).isFile() && lstatSync(input).size===size);
    try { linkSync(input,target); }
    catch (err) { if(err.code!=='EXDEV')throw err;copyFileSync(input,target); }
    files[name]={size,sha256};
    summary.packs++;
  }
}
try {
  runtimeSources();
  mapReleases();
  const paths = readdirSync(next,{recursive:true}).map(p=>p.replaceAll('\\','/'))
    .filter(p=>lstatSync(join(next,p)).isFile()).sort();
  assert.deepEqual(paths,Object.keys(files).sort());
  for (const file of paths) {
    assert.equal(await hashFile(join(next,file)),files[file].sha256,file);
  }
  const treeSha256=hash(json(paths.map(p=>[p,files[p].size,files[p].sha256])));
  const git=spawnSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'});
  const revision=git.status===0 && relative(root,git.stdout.trim())==='' ?
    spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout.trim() || null : null;
  const shellSha256=hash(readFileSync('tools/desktop/shell/main.mjs'));
  const preloadSha256=hash(readFileSync('tools/desktop/shell/preload.cjs'));
  const manifest={schema:1,version,revision,treeSha256,shellSha256,preloadSha256,...summary,files};
  const old=dest+'/runtime.preceding';
  if (existsSync(old)) rmSync(old,{recursive:true});
  if (existsSync(dest+'/runtime')) renameSync(dest+'/runtime',old);
  renameSync(next,dest+'/runtime');
  writeFileSync(dest+'/runtime.json',JSON.stringify(manifest,null,2)+'\n');
  if (existsSync(old)) rmSync(old,{recursive:true});
  console.log({dest,revision,treeSha256,files:paths.length,bytes:paths.reduce((a,p)=>a+files[p].size,0),
               ...summary,supplements:summary.supplements.map(x=>x.id)});
} finally {
  rmSync(next,{recursive:true,force:true});
}
