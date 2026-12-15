"""Local, unmodified startup probes. A color count alone does not establish playability."""
import os,sys,subprocess,json,re
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
out=Path('work/regional-probe')
out.mkdir(exist_ok=True)
cat=json.load(open('work/content/catalog.json'))['releases']
args=sys.argv[1:]
def run(k):
 p=out/str(k)
 p.mkdir(exist_ok=True)
 success='unknown'
 with open(p/'log','w')as f:
  try:
   cmd=['node','tools/run-headless.mjs','--out',str(p),'--release',str(k),'--seconds','68','--trace','files,audio,skip','--fast','--max-calls','5000000']

   result=subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT,timeout=30)
   success=result.returncode
  except subprocess.TimeoutExpired:success='timeout'
 log=(p/'log').read_text(errors='replace')
 lines=[l[:87]for l in log.splitlines() if l.startswith(('failed','[dialog]','[MessageBox]')) or 'Error: ' in l]
 if success and not lines:lines=[log.splitlines()[-1][:72] if log else 'empty log']
 frames=re.findall(r'([0-9]+) distinct indices',log)
 au=list(dict.fromkeys(re.findall(r'FindFirstFile .*?([^\\]+\.WAV) -> 1',log,re.I)))
 w=next(t for t in cat if t['id']==k)
 print(k,w['language'],w['issue'],success,frames[-1:] or '-',len(au),au[-1:],lines[:2],flush=True)
l=range(len(cat)) if '--all' in args else [int(v) for v in args if v.isdigit()] or [198,115,313,107,162,197,381,407,483,497,498,509,510,520,521,530,531,540,351]
with ThreadPoolExecutor(max_workers=3)as pool:list(pool.map(run,l))
