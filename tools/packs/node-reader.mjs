// Independent replay from the shipped file set, including the shipped decoder.
import {openSync, fstatSync, closeSync, readFileSync, readSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {mountRelease} from '../../source/content/mount.js';
import {decoder,addresses,unpackRanges} from '../../source/content/blocks.js';

export function packedDrive(vfs, dir, id, onRange) {
  const profile=JSON.parse(readFileSync(join(dir,'content',id+'.json')));
  if(profile.id!==id) throw Error('Wrong edition '+id);
  if(profile.playerFix) {
    const key=profile.playerFix;
    if(!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid controls key '+id);
    const data=readFileSync(join(dir,'content/controls',key+'.json'));
    if(createHash('sha256').update(data).digest('hex')!==key) throw Error('Controls checksum '+id);
    const fix=JSON.parse(data);
    if(fix.player!==profile.player_sha256 || !Array.isArray(fix.pages) || !fix.pages.length)
      throw Error('Mismatched controls '+id);
    profile.playerPages=fix.pages;
  }
  const decode=decoder(new WebAssembly.Module(readFileSync(join(dir,'web/codecs/blocks.wasm'))));
  const map=addresses(profile), fds=new Map();
  const get=(spec,at,n)=>{
    if(!fds.has(spec.hash)){
      const fd=openSync(join(dir,'content/packs',spec.hash+'.llp'),'r');
      if(fstatSync(fd).size!==spec.size) throw Error('Pack size mismatch');
      fds.set(spec.hash,fd);
    }
    const b=Buffer.allocUnsafe(n);
    const count=readSync(fds.get(spec.hash),b,0,n,at);
    if(count!==n)throw Error('Short read');
    onRange?.(spec.hash,at,n);
    return b;
  };
  const drive=mountRelease(vfs,profile,unpackRanges(map,decode,get),{guest:true});
  return {...drive,close(){drive.close();for(const fd of fds.values())closeSync(fd);}};
}
