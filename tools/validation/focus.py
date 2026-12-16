"""Drive the compiled Dutch #1 interpreter from empty saves. No injected state."""
import base64, json, hashlib, subprocess, re, tempfile, wave, io, sys
from pathlib import Path
Path('work').mkdir(exist_ok=True)
root=Path(tempfile.mkdtemp(prefix='nl01-',dir='work'))
print(root,flush=True)
def digest(b):return hashlib.sha256(b).hexdigest()
def phase(name,seconds,*params):
    cmd=['node','tools/run-headless.mjs','--out',str(root),'--release','483','--seconds',str(seconds),
        '--fast','--max-calls','12000000','--skips','500','--stats','5','--trace','files,audio,text,skip','--persist',*params]
    log=root/(name+'.log')
    with log.open('wb') as f:subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT,check=True,timeout=140)
    savefile,=(root/'saved').glob('ll2-nl-*.json')
    state=json.loads(savefile.read_text())
    assert len(state['banks'])==1
    saved=state['banks'][0]
    slot=next(base64.b64decode(b) for k,b in saved if k.endswith('PLAYER1.LLD'))
    report=json.loads((root/'result.json').read_text())
    print(name,len(slot),report['complete'],report.get('exitCode'),flush=True)
    assert report['complete'] and not report['messageBoxes']
    data={k:v for k,v in report.items() if k not in ('api','cursor','elapsed')}
    data['savedBytes']=len(slot)
    data['savedSha256']=digest(slot)
    data['samples']=[json.loads(line[6:]) for line in log.read_text().splitlines() if line.startswith('usage ')]
    return data,slot
setup,slot=phase('create',65,'--keys','42000,65;43000,68;44000,65','--clicks','46500,439,262;51500,462,48;54500,441,259','--shots','46,51,54')
assert len(slot)==51 and slot.startswith(b'Ada\r\nrocket\r\n')
route,won=phase('match',313,'--script','tools/validation/match-nl.json','--shots','116,120.4,123.9,129,160,202,243,250,260,268,268.65,270,275,282')
assert route['exitCode']==0 and len(won)==54 and won.replace(b'1b|',b'')==slot
pcm=(root/'audio.pcm').read_bytes()
profile=json.loads(Path('work/content/483.json').read_text())
matches=[]
offset=0
for t,n in dict.fromkeys(re.findall(r"\[([\d.]+)\] FindFirstFile D:\\AUDIO\\(M01_0(?:4[34]|2[89]|30)\d\.WAV) -> 1",(root/'match.log').read_text())):
    file=next(f for f in profile['files'] if f['path']==('D:\\AUDIO\\'+n))
    raw=next(p for p in (Path('original-game-decompiled/inputs/objects')/file['object'],Path('work/private/objects')/file['object']) if p.exists()).read_bytes()
    assert digest(raw)==file['sha256']
    with wave.open(io.BytesIO(raw)) as w: expected=w.readframes(w.getnframes())
    found=pcm.find(expected,offset)
    assert found>=0,(n,t,offset)
    offset=found+len(expected)
    matches.append(dict(time=float(t),file=n,sha256=file['sha256'],pcmStart=found,pcmBytes=len(expected)))
assert len([m for m in matches if m['file'].startswith('M01_043')])==15
assert matches[0]['file']=='M01_0440.WAV' and matches[-1]['file']=='M01_0305.WAV'
reopen,reread=phase('reopen',65,'--clicks','26000,460,53;50000,206,448','--shots','25,48,53')
assert reread==won
result=dict(setup=setup,match=route,pcmMatches=matches,reopen=reopen)
if len(sys.argv)>1:
    assert Path(sys.argv[1]).read_bytes()==won
    result['retailPlayer1Identical']=True
(root/'comparison.json').write_text(json.dumps(result,indent=2)+'\n')
print('PASS',root/'comparison.json')
