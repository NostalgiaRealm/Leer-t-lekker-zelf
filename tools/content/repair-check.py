#!/usr/bin/env python3
"""Exercise the existing private runner with only its CD and module locations changed."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import argparse
import base64
import json
from tempfile import TemporaryDirectory
from pathlib import Path
import re
import subprocess
from repair import load, save, OUT, ROOT, require, EXCEPTIONS, OBJECTS

CHECKS = OUT/'validation'
RUNNER = CHECKS/'run-headless.mjs'


def configure():
    # Keep the original runner untouched. These are the three lookup roots,
    # the test CD profile directory and the imports relative to the copied file.
    code = (ROOT/'tools/run-headless.mjs').read_text(encoding='utf-8')
    edits = [
        ("from '../source/", "from '" + (ROOT/'source').as_uri() + '/'),
        ("const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');",
         'const ROOT = '+json.dumps(str(ROOT))+';'),
        ("path.join(path.dirname(gameDir),file)", "path.join(all,file)"),
        ("mountNodeRelease(vfs,release,{guest:", "mountNodeRelease(vfs,release,{objectDir:"+json.dumps(str(OBJECTS))+",profileDir:"+json.dumps(str(OUT/'content'))+",guest:")
    ]
    for old,new in edits:
        require(old in code,'Runner interface changed', old)
        code = code.replace(old,new)
    CHECKS.mkdir(parents=True,exist_ok=True)
    RUNNER.write_text(code,encoding='utf-8')


def run(i):
    out = CHECKS/str(i)
    out.mkdir(exist_ok=True)
    args = ['node',str(RUNNER),'--release',str(i),'--game',str(OUT/'recomp'/str(i)),
            '--out',str(out),'--fast','--fresh','--trace','files,audio,skip','--seconds','68','--max-calls','5000000']
    with (out/'run.log').open('w') as stream:
        result = subprocess.run(args,cwd=ROOT,stdout=stream,stderr=subprocess.STDOUT,timeout=60)
    data = (out/'run.log').read_text(errors='replace')
    errors = re.findall(r'(?m)^(?:failed|\[dialog\]|\[MessageBox\]|Error:).*',data)
    frames = re.findall(r'([0-9]+) distinct indices',data)
    events = re.findall(r'FindFirstFile D:\\AUDIO\\([^\\\r\n]+\.WAV) -> ([01])',data,re.I)
    waves = {name for name,hit in events if hit=='1'}
    misses = {name for name,hit in events if hit=='0'}
    report = load(out/'result.json') if (out/'result.json').is_file() else {}
    p = load(OUT/'content'/f'{i}.json')
    shot = out/'shot-final.png'
    row = dict(id=i,language=p['language'],issue=p['issue'],ms=report.get('ms',0),
               calls=report.get('calls',0),audioBytes=report.get('audioBytes',0),
               colors=int(frames[-1]) if frames else 0,waves=len(waves),dialogs=len(errors)+len(report.get('messageBoxes',[])),missingWaves=sorted(misses),
               screenSha256=sha256(shot.read_bytes()).hexdigest() if shot.is_file() else None,
               profileSha256=sha256((OUT/'content'/f'{i}.json').read_bytes()).hexdigest(),
               metaSha256=sha256((OUT/'recomp'/str(i)/'game.meta.json').read_bytes()).hexdigest())
    row['passed'] = bool(not result.returncode and not errors and report.get('complete')
                         and not misses and not row['dialogs'] and row['ms'] >= 68000 and row['colors'] > 16 and row['audioBytes'] > 0 and waves)
    print(i,row['passed'],row['ms'],row['colors'],row['audioBytes'],len(waves),errors[:1],flush=True)
    return row


def login():
    """Name entry, confirmation and the original hub with no injected save."""
    profile = load(OUT/'content/475.json')
    with TemporaryDirectory(prefix='login-',dir=CHECKS) as tmp:
        out = Path(tmp)
        args = ['node',str(RUNNER),'--release','475','--game',str(OUT/'recomp/475'),
                '--out',tmp,'--fast','--fresh','--persist','--trace','files,audio,skip',
                '--seconds','150','--max-calls','6000000','--skips','500',
                '--keys','48000,65;49000,68;50000,65',
                '--clicks','53000,439,262;59000,462,48;63000,441,259;76000,441,259;88000,441,259']
        trace = CHECKS/'login.log'
        with trace.open('w') as stream:
            subprocess.run(args,cwd=ROOT,stdout=stream,stderr=subprocess.STDOUT,check=True,timeout=90)
        result = load(out/'result.json')
        require(result['complete'] and not result['messageBoxes'] and result['ms']>=150000,'Stopped at login')
        # A fresh collection save has one shared language bank.
        saved, = (out/'saved').glob('ll2-*.json')
        state = load(saved)
        require(len(state['banks']) == 1, 'Unexpected bank count at first login')
        records = state['banks'][state['routes'].get(profile['saveKey'], 0)]
        slot = next(base64.b64decode(b) for k,b in records if k.endswith('PLAYER1.LLD'))
        require(slot.startswith(b'Ada\r\nrocket\r\n'), 'Incorrect restored game state')
        events = re.findall(r'FindFirstFile D:\\AUDIO\\([^\\\r\n]+\.WAV) -> ([01])',trace.read_text(),re.I)
        require(all(hit=='1' for _,hit in events) and any(n=='H12_0130.WAV' for n,_ in events),'Missing hub')
        screen = (out/'shot-final.png').read_bytes()
        (CHECKS/'login.png').write_bytes(screen)
        evidence = dict(id=475,ms=result['ms'],audioBytes=result['audioBytes'],savedBytes=len(slot),
                        slotSha256=sha256(slot).hexdigest(),screenSha256=sha256(screen).hexdigest(),
                        played=[n for n,_ in events])
        save(CHECKS/'login.json',evidence)
        print('English #12',len(slot),'save bytes,',len(events),'cues')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs',type=int,default=3)
    parser.add_argument('ids',type=int,nargs='*')
    args = parser.parse_args()
    configure()
    all_ids = {int(k) for k in load(OUT/'repairs.json')}
    require(EXCEPTIONS <= all_ids,'Missing startup exceptions')
    selected = args.ids or sorted(all_ids,key=lambda i:(i not in {475,476,315},i not in EXCEPTIONS,i))
    with ThreadPoolExecutor(args.jobs) as pool:
        rows = list(pool.map(run, selected))
    save(CHECKS/('subset.json' if args.ids else 'startups.json'),rows)
    if 475 in selected:
        login()
    require(all(r['passed'] for r in rows),'Failures',[r['id']for r in rows if not r['passed']])


if __name__ == '__main__':
    main()
