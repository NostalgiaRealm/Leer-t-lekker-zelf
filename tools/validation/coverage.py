"""Condense local diagnostic logs into the shareable, asset-free startup report."""
import hashlib, json, re, struct
from pathlib import Path
src=Path('work/regional-probe')
entries=json.loads(Path('work/content/catalog.json').read_text())['releases']
stages={v['id']:v['client'] for v in map(json.loads,Path('work/sizes.jsonl').read_text().splitlines())}
assert len(entries)==len(stages)==541
starts=[]
for entry in entries:
    i=entry['id']
    p=src/str(i)
    log=(p/'log').read_text(errors='replace')
    screen=(p/'shot-final.png').read_bytes()
    size=list(struct.unpack('>II',screen[16:24]))
    assert size==stages[i],(i,size,stages[i])
    test=json.loads((p/'result.json').read_text())
    assert test['release']==i and test['complete'] and 'failed Error' not in log and 'waveOutOpen unsupported' not in log,i
    clips=set(re.findall(r'FindFirstFile .*?([^\\]+\.WAV) -> 1',log,re.I))
    errors=[s for s in log.splitlines() if s.startswith(('[dialog] "', '[MessageBox]'))]
    colors=int(re.findall(r'(\d+) distinct indices',log)[-1])
    ok=not errors and colors>1 and test['audioBytes']>0
    if not ok:
        assert not entry['launchable'] or i==521,(i,errors,colors)
    else:
        assert entry['launchable']
    starts.append({k:entry[k] for k in ('id','title','language','issue','release','preferred','status','launchable')} |
        dict(window=size,screenSha256=hashlib.sha256(screen).hexdigest(),virtualMs=test['ms'],
             peakAddress=test['peakAddress'],pageFloor=test['top'],paletteIndices=colors,distinctWaveLookups=len(clips),
             audioBytes=test['audioBytes'],dialogs=len(errors),startupPass=ok))
assert len({(r['language'],r['issue']) for r in starts if r['startupPass']})==334
assert {r['issue'] for r in starts if r['startupPass'] and r['language']=='nl'}==set(range(1,59))
print('Passed',sum(r['startupPass'] for r in starts),'of',len(starts))
print('Exceptions',[r['id'] for r in starts if not r['startupPass']])
print('Peak address',max((r['peakAddress'],r['id']) for r in starts))
print('Smallest difference',min((r['pageFloor']-r['peakAddress'],r['id']) for r in starts))
Path('evidence').mkdir(exist_ok=True)
Path('evidence/original-startups.json').write_text(json.dumps(starts,ensure_ascii=False,indent=2)+'\n')
