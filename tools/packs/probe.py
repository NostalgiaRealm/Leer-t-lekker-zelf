"""Start every delivered edition with its real Wasm modules and packed, checksum-verified data."""
import argparse, concurrent.futures, json, os, subprocess,time
from pathlib import Path
arg=argparse.ArgumentParser()
arg.add_argument('stage',type=Path)
arg.add_argument('--out',type=Path,required=True)
arg.add_argument('--jobs',type=int,default=5)
arg.add_argument('--only',type=int,nargs='*')
args=arg.parse_args()
stage=args.stage.resolve()
folder=stage/'runtime'
manifest=json.loads((stage/'runtime.json').read_bytes())
index=json.loads((folder/'content/catalog.json').read_bytes())
rows=index['releases']
assert len(rows)==len(index['compiled'])==541
assert index['bundled'] and all(i==r['id'] and r['launchable'] for i,r in enumerate(rows))
out=args.out
out.mkdir(parents=True,exist_ok=True)
def run(i):
    dir=out/str(i)
    dir.mkdir(exist_ok=True)
    cmd=['node','tools/run-headless.mjs','--runtime',str(folder),'--release',str(i),'--ranges','--no-pcm','--no-final','--out',str(dir),'--seconds','68','--max-calls','5000000','--fast']
    with (dir/'log').open('wb') as log:
        proc=subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT,timeout=150)
    if proc.returncode:
        print(i,proc.returncode,(dir/'log').read_text(errors='replace')[-350:],flush=True)
        return dict(id=i,passed=False)
    result=json.loads((dir/'result.json').read_bytes())
    passed=bool(result['bundled'] and result['packReads']>0 and result['complete'] and result['colors']>1 and result['presents'] and result['audioSubmits'] and not result['messageBoxes'] and not result.get('dialog') and result['ms']>=68000)
    item=dict(id=i,language=rows[i]['language'],issue=rows[i]['issue'],passed=passed,**{k:result[k] for k in ['packReads','bundled','colors','ms','presents','audioSubmits','audioBytes','messageBoxes','io','peakAddress','top']})
    if not passed:print('check',i,item,flush=True)
    if i%50==0:print('id',i,rows[i]['language'],passed,flush=True)
    return item
start=time.time()
with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
    results=list(pool.map(run,args.only or range(len(rows))))
passed=sum(x['passed'] for x in results)
print('Passed',passed,'of',len(results),'elapsed',round(time.time()-start,1),flush=True)
(out/'results.json').write_text(json.dumps(dict(version=manifest['version'],tree=manifest['treeSha256'],passed=passed,profiles=results),ensure_ascii=False,indent=2)+'\n')
assert passed==len(results)
