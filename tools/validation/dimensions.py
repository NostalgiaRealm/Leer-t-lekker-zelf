"""Measure the actual projector window independently of the visible frame buffer."""
import subprocess, json, concurrent.futures, re
from pathlib import Path
base=Path('work/window-check')
base.mkdir(parents=True,exist_ok=True)
def check(i):
 p=base/str(i)
 r=subprocess.run(['node','tools/run-headless.mjs','--release',str(i),'--out',str(p),'--trace','win','--seconds','0.5','--fast','--max-calls','500000'],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=60)
 sizes=re.findall(rb'SetWindowPos 10100 -> [-0-9,]+ (\d{3,4})x(\d{3,4}) flags=',r.stdout)
 value=[(int(w)-2,int(h)-2)for w,h in sizes]
 if not sizes or r.returncode:(p/'log').write_bytes(r.stdout)
 return {'id':i,'client':value[-1] if value else None,'rc':r.returncode}
with concurrent.futures.ThreadPoolExecutor(5) as pool:
 for row in pool.map(check,range(541)):print(json.dumps(row),flush=True)
