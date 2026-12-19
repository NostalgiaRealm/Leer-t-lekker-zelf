// Compare the staged player with the CD bytes, including reads spanning a
// repair boundary. Uses the shipped decoder, mount and file system. No saves.
// Run with node tools/content/check-players.mjs RUNTIME [EDITION ...]
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {closeSync, fstatSync, openSync, readFileSync, readSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [root, ...selection] = process.argv.slice(2);
if (!root) throw Error('Expected the staged runtime directory');
const dir = resolve(root);
const load = name => import(pathToFileURL(join(dir, name)));
const {mountRelease} = await load('content/mount.js');
const {toolbarPages} = await load('content/toolbar-pages.js');
const {addresses, decoder, unpackRanges} = await load('content/blocks.js');
const {Vfs} = await load('host/vfs.js');
const decode = decoder(new WebAssembly.Module(readFileSync(join(dir,'web/codecs/blocks.wasm'))));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const ids = selection.length ? selection.map(Number) : Array.from({length:541}, (_, n) => n);
const seen = new Set(), rows = [];
const catalog = JSON.parse(readFileSync(join(dir,'content/catalog.json'))).releases;
for (const id of ids) {
  assert(Number.isInteger(id) && id >= 0 && id < 541);
  const p = JSON.parse(readFileSync(join(dir, 'content', id + '.json')));
  assert.equal(p.id, id);
  const cd = p.files.find(f => f.path === p.player);
  assert.equal(cd.sha256, p.player_sha256);
  const request = (spec, pos, len) => {
    const fd = openSync(join(dir,'content/packs',spec.hash+'.llp'), 'r');
    try {
      assert.equal(fstatSync(fd).size, spec.size);
      const data = Buffer.allocUnsafe(len);
      assert.equal(readSync(fd, data, 0, len, pos), len);
      return data;
    } finally { closeSync(fd); }
  };
  const read = unpackRanges(addresses(p), decode, request);
  const original = read(cd, 0, cd.size);
  assert.equal(sha(original), cd.sha256, 'Unexpected raw player in edition ' + id);
  const expected = Buffer.from(original);
  const cuts = new Set([0, 1, cd.size - 1, cd.size]);
  const entry = catalog.find(r => r.id === id);
  assert.equal(entry.playerFix, p.playerFix);
  if (p.playerFix) {
    assert.match(p.playerFix,/^[0-9a-f]{64}$/);
    const data = readFileSync(join(dir,'content/controls',p.playerFix+'.json'));
    assert.equal(sha(data), p.playerFix);
    const fix = JSON.parse(data);
    assert.equal(fix.player, cd.sha256);
    assert(fix.pages.length);
    p.playerPages = fix.pages;
  }
  const pages = [...(p.playerPages ?? toolbarPages[cd.sha256] ?? [])].sort(([a],[b]) => a-b);
  let stop = 0;
  for (const [pos, encoded] of pages) {
    const page = Buffer.from(encoded, 'base64');
    assert(Number.isSafeInteger(pos) && pos >= stop && page.length > 0);
    stop = pos + page.length;
    assert(stop <= cd.size);
    page.copy(expected, pos);
    for (const n of [pos-1, pos+1, stop-1, stop+1]) if (n>0 && n<cd.size) cuts.add(n);
  }
  const vfs = new Vfs();
  const drive = mountRelease(vfs, p, read, {guest:true});
  try {
    assert.equal(drive.stats().requests, 0);
    const st = vfs.stat(p.player);
    assert(st.readOnly);
    assert.equal(st.size, cd.size);
    const all = Buffer.alloc(cd.size + 2, 0x5a);
    const sorted = [...cuts].sort((a,b) => a-b);
    for (let k=sorted.length-1;k>0;k--) {
      const start = sorted[k-1], length = sorted[k] - start;
      vfs.read(st, start, length, all, start+1);
    }
    assert.equal(all[0], 0x5a);
    assert.equal(all.at(-1), 0x5a);
    assert(all.subarray(1,-1).equals(expected), 'Split reads failed in edition ' + id);
    vfs.read(st, 0, cd.size, all);
    assert(all.subarray(0,cd.size).equals(expected), 'Whole read failed in edition ' + id);
    assert.equal(sha(original), cd.sha256);
    // Help during piece b has its own completion listener. Check both
    // expression forms and the event subscription against the voice
    // used by this edition, including the Italian eight-piece board.
    const jiggleWait = {
      183:[5040,17],
      185:[7353,17],
      186:[4970,17],
      188:[5047,17],
      189:[6712,17],
      190:[5152,17],
      192:[5688,17],
      193:[6843,17],
      241:[4920,16],
      243:[11718,16],
      244:[9427,16],
      310:[11913,17],
      311:[9664,17],
      323:[6458,16], 367:[6458,16], 536:[6458,16],
      360:[4920,16], 530:[4920,16],
      363:[11727,16], 532:[11727,16],
      364:[9455,16], 533:[9455,16],
      366:[9659,16], 535:[9659,16],
      368:[5209,16], 537:[5209,16],
      370:[5662,16], 539:[5662,16],
      371:[6684,16], 540:[6684,16],
      402:[9658,16],
      404:[5214,16],
      406:[6662,16],
      461:[4967,17],
      463:[11384,17],
      464:[9136,17],
      466:[9319,17],
      467:[6488,17],
      468:[5231,17],
      470:[5677,17],
      471:[6754,17],
    }[id];
    if (p.issue===7 || p.issue===28 || jiggleWait) {
      // Read the mounted properties by slot from the compressed records.
      // Ignore directory, bitmap and record-size patches.
      const propertyPages = pages.flatMap(([,text])=>{
        const buf=Buffer.from(text,'base64');
        if (buf.length<64) return [];
        const page=inflateSync(buf);
        return page.length>=1028 && page.readUInt32LE(0)===1028 ? [page] : [];
      });
      const records = icon => propertyPages.flatMap(page=>{
        const at=(icon%256)*4;
        const start=page.readUInt32LE(at), end=page.readUInt32LE(at+4);
        return start<end && end<=page.length ? [page.subarray(start,end)] : [];
      });
      const words = (record,off,count) => Array.from({length:count},(_,i)=>record.readInt16LE(off+2*i));
      if (jiggleWait) {
        const [icon,voice] = jiggleWait;
        const found=records(icon).filter(b=>b.length===84 && b.readUInt16LE(0)===1011 &&
          b.readUInt16LE(2)===51 && b.readUInt16LE(56)===3011);
        assert.equal(found.length,1,'Missing Jiggle Help wait in '+id);
        assert.deepEqual(words(found[0],20,1),[voice]);
        assert.deepEqual(words(found[0],49,1),[voice]);
        assert.deepEqual(words(found[0],74,2),[voice,25]);
      }
      if (p.issue===7) {
        // Check the decision, its subscription and the actual cleanup
        // program. A selected letter must survive two presses of Help.
        let twelfth=0, cleanup=0;
        for (const page of propertyPages) {
          for (let i=0;i<256;i++) {
            const start=page.readUInt32LE(4*i), end=page.readUInt32LE(4*i+4);
            if (start>=end || end>page.length) continue;
            const data=page.subarray(start,end);
            if (data.length>=52 && data.readUInt16LE(0)===1004 &&
                data.readUInt16LE(2)===28 && data.readUInt16LE(16)===185 &&
                data.readUInt16LE(50)===185) twelfth++;
            if (data.length<956 || data.readUInt16LE(0)!==1001 ||
                data.readUInt16LE(2)!==952 || data.readUInt16LE(6)!==141) continue;
            const expr=data.subarray(4,956), pc=expr.readUInt16LE(2)*4;
            if (expr.readUInt16LE(pc)!==8 || expr.readUInt16LE(pc+4)!==18) continue;
            cleanup++;
            for (let n=0;n<12;n++) {
              const ops=words(expr, pc+32*n,16);
              const flag=ops[1], value=ops[5], suffix=ops[7], lookup=ops[11], erase=ops[13];
              assert.deepEqual(ops,[8,flag,18,(n+1)*8,8,value,2,suffix,12,35,21,lookup,14,erase,20,0]);
              assert.deepEqual(words(expr,flag,3),[174+n,0,0]);
              assert.deepEqual(words(expr,value,3),[154+n,0,0]);
              assert.equal(expr.toString('ascii',suffix,expr.indexOf(0,suffix)),'_'+(n+1)+'.bmp');
              assert.deepEqual(words(expr,lookup,3),[8380,1,0]);
              assert.deepEqual(words(expr,erase,2),[1,31116]);
            }
            assert.deepEqual(words(expr,pc+12*32,2),[0,0]);
          }
        }
        assert.equal(twelfth,12,'Slot 12 checks the wrong butterfly in '+id);
        assert.equal(cleanup,1,'Help erases pending choices in '+id);
      } else if (p.issue===58 && p.language!=='it') {
        const first=p.language==='pt-PT' ? 2605 : 2586;
        for (const [j,offset] of [0,10,16].entries()) {
          const wins=records(first+offset).filter(b=>b.length>=80 && b.readUInt16LE(0)===1001 &&
            b.readUInt16LE(28)===3153+j && b.readInt16LE(70)===-1024);
          assert.equal(wins.length,1,'Filled vowel still accepts input in '+id+' slot '+j);
          assert.deepEqual(words(wins[0],64,8),[9,24,3,-1024,32,0,20,0]);
        }
      } else if (p.issue===28) {
        const [first,quit]={
          es:[5889,1682], it:[5730,1638], el:[5862,1672],
          ru:[9359,1658], nl:[5865,1676], 'pt-PT':[6015,1685]
        }[p.language];
        for (let n=first;n<first+20;n++) {
          const matches=records(n).filter(b=>b.length>=164 && b.readUInt16LE(0)===1008 &&
            b.readUInt16LE(10)===8304 && b.readUInt16LE(14)===quit);
          assert.equal(matches.length,1,'Pipe remains active behind Quit in '+id+' at '+n);
          const rec=matches[0];
          assert.deepEqual(words(rec,92,8),[16,17,8,6,11,15,0,0]);
          assert.deepEqual(words(rec,108,8),[3008,52,0,0,0,0,2,1]);
          assert.deepEqual(words(rec,154,5),[16,quit,25,0,0]);
        }
      }
    }


    if (p.issue===58 && p.language==='nl') {
      // "Kussen" follows two-vowel words such as "ketting". Check that
      // the count used by the drop targets agrees with the spoken task.
      const slot=2958%256;
      const found=[];
      for (const [,text] of pages) {
        const packed=Buffer.from(text,'base64');
        if (packed.length<64) continue;
        const page=inflateSync(packed);
        if (page.length<(slot+2)*4) continue;
        const start=page.readUInt32LE(slot*4), end=page.readUInt32LE(slot*4+4);
        if (end>page.length || end-start!==86) continue;
        const data=page.subarray(start,end);
        if (data.readUInt16LE(0)!==1001 || data.readUInt16LE(28)!==117) continue;
        found.push(Array.from({length:6},(_,n)=>data.readUInt16LE(32+n*2)));
      }
      assert.deepEqual(found,[[9,6,3,1,32,0]],'Kussen needs one vowel in edition '+id);
    }

    if (p.issue===57 && (p.language==='nl' || p.language==='pt-PT')) {
      // Evaluate both paths through Milly's dictionary initializer. All
      // authored word indexes should be reachable in the eight draws.
      const [icon,easy] = p.language==='nl' ? [2558,14] : [2583,13];
      const slot = icon%256;
      const candidates = pages.flatMap(([,text])=>{
        const buf=Buffer.from(text,'base64');
        if (buf.length<64) return [];
        const page=inflateSync(buf);
        if (page.length<(slot+2)*4) return [];
        const start=page.readUInt32LE(slot*4),end=page.readUInt32LE(slot*4+4);
        if (end<=start || end>page.length || end-start<700 || page.readUInt16LE(start)!==1001) return [];
        const props=page.subarray(start,end);
        if (props.readUInt16LE(2)!==props.length-6) return [];
        return [props];
      });
      assert.equal(candidates.length,1,'Missing expanded word list in '+id);
      const props=candidates[0],pc=4+4*props.readUInt16LE(6);
      const code=Array.from({length:(props.length-2-pc)/4},(_,i)=>
        [props.readUInt16LE(pc+4*i),props.readUInt16LE(pc+4*i+2)]);
      assert.deepEqual(code[2],[3,8],'Eight questions per round');
      const condition=code.findIndex(([op])=>op===18);
      assert(condition>4);
      assert.deepEqual(code.slice(condition-3,condition),[[3,1],[13,7],[15,0]]);
      for (const [level,count] of [[1,easy],[2,11]]) {
        const first=level===1 ? condition+1 : code[condition][1];
        const list=first+4;
        assert.deepEqual(code.slice(list,list+2),[[9,17],[25,0]]);
        for (let j=0;j<count;j++) {
          const k=list+2+2*j;
          assert.deepEqual(code.slice(k,k+2),[[3,j+1],[27,0]],'Unreachable dictionary word in '+id);
        }
        const end=list+2+count*2;
        assert.deepEqual(code.slice(end,end+2),[[32,0],[20,0]]);
        assert.deepEqual(code[end+2],level===1 ? [19,code.length-1] : [0,0]);
        if (level===1) assert.equal(end+3,code[condition][1]);
      }
      // Both second and third jokes used 1190/1200 on disc. Make
      // sure only the third is retargeted to the local 1210/1220 pair.
      const [third,oldTitle,newTitle] = p.language==='nl' ? [2935,16782,6015] : [2951,16552,5980];
      const headers = pages.map(([,text])=>Buffer.from(text,'base64'))
        .filter(buf=>buf.length>64).map(buf=>inflateSync(buf))
        .filter(page=>page.length>514 && page.readUInt16LE(0)===514);
      assert(headers.some(page=>[third-7,third-4,third,third+3].every((num,i)=>{
        const pos=page.readUInt16LE((num%256)*2);
        return pos+2<=page.length && page.readUInt16LE(pos)===(i<2?oldTitle:newTitle)+5*(i%2);
      })), 'Dictionary interludes repeat in '+id);
      for (const n of ['1190','1200','1210','1220'])
        assert(vfs.stat('D:\\AUDIO\\M57_'+n+'.WAV')?.size>44);
    }
    if (p.issue===44) {
      // The list lives in a compressed property record, in picture order.
      const lists=pages.map(([,text])=>inflateSync(Buffer.from(text,'base64')));
      for (const [picture,...numbers] of [
        [4,'0400','0410','0420','0640','0650','0660'],
        [7,'0490','0500','0510','0730','0740','0750'],
        [8,'0520','0530','0540','0760','0770','0780'],
      ]) {
        const row=Buffer.from([picture,...numbers,''].join('\0'));
        assert(lists.some(buf=>buf.includes(row)), 'Incorrect tense prompts in '+id+' picture '+picture);
      }
      if (p.language==='el') {
        // Read in reverse order across both joins. Check the PCM payload,
        // sizes and original English files separately from the mounted audio.
        for (const [cue,expected] of [
          ['0420','2b1f1d28f68c7e25278b3d1de782c41ef01907043e4b71cebddf57a2eb24263c'],
          ['0660','bb303eece1d8edbe7d29de614956730f499b9519b3f183e64d4bf696b417fefe'],
        ]) {
          const path='D:\\AUDIO\\M44_'+cue+'.WAV';
          const source=p.files.find(f=>f.path.toUpperCase()===path);
          const mounted=vfs.stat(path);
          assert.equal(sha(read(source,0,source.size)),source.sha256);
          assert(mounted.readOnly);
          const data=Buffer.alloc(mounted.size+2,0xa5);
          for (let end=mounted.size;end>0;) {
            const start=Math.max(0,end-5811);
            vfs.read(mounted,start,end-start,data,1+start);
            end=start;
          }
          assert.equal(data[0],0xa5);
          assert.equal(data.at(-1),0xa5);
          assert.equal(data.readUInt32LE(5),mounted.size-8);
          assert.equal(data.readUInt32LE(41),mounted.size-44);
          assert.equal(sha(data.subarray(1,-1)),expected);
        }
      }
    }
    seen.add(cd.sha256);
    rows.push({id, original:cd.sha256, mounted:sha(expected), repairs:pages.length, reads:sorted.length-1});
  } finally { drive.close(); }
}
if (!selection.length) {
  for (const key of Object.keys(toolbarPages)) assert(seen.has(key), 'Unused repairs for ' + key);
}
console.log(JSON.stringify({editions:rows.length, programs:seen.size,
  withRepairs:rows.filter(r=>r.repairs).length, rows}, null, 2));
