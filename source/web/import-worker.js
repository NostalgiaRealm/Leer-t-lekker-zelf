import { prepareMedia } from '../content/browser.js';

// Bound UI traffic on slower phones. Every file and each block is still checked.
self.onmessage=async({data:{profile,files}})=>{
  let last=-Infinity;
  try {
    const media=await prepareMedia(profile,files,({checked,total,bytes,totalBytes})=>{
      const now=performance.now();
      if (now-last>=120 || checked===total) {
        last=now;
        postMessage({checked,total,bytes,totalBytes});
      }
    });
    postMessage({media});
  } catch(e) {postMessage({error:e.message||String(e),missing:e.missing?.slice(0,3)});}
};
