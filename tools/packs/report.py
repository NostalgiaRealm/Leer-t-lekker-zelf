"""Publish startup results from the actual offline stage and compare them to the chooser."""
import json,sys
from pathlib import Path
src=Path(sys.argv[1])
rows=json.loads((src/'runtime/content/catalog.json').read_bytes())['releases']
checks=json.loads(Path(sys.argv[2]).read_bytes())
assert checks['tree']==json.loads((src/'runtime.json').read_bytes())['treeSha256']
assert checks['passed']==len(checks['profiles'])==len(rows)==541
starts=[]
for i,(row,q) in enumerate(zip(rows,checks['profiles'])):
    assert i==q['id']==row['id'] and row['language']==q['language'] and row['issue']==q['issue']
    assert row['launchable'] and q['passed'] and q['bundled'] and q['packReads'] and q['audioBytes'] and q['ms']>=68000 and not q['messageBoxes']
    starts.append({k:row[k] for k in ('id','title','language','issue','release','preferred','status','launchable')} |
        dict(repair=row.get('repairNote'),virtualMs=q['ms'],peakAddress=q['peakAddress'],pageFloor=q['top'],
             paletteIndices=q['colors'],audioBytes=q['audioBytes'],dialogs=0,packReads=q['packReads'],startupPass=True))
assert len({(r['language'],r['issue']) for r in starts})==335
assert {r['issue'] for r in starts if r['language']=='nl'}==set(range(1,59))
Path('evidence').mkdir(exist_ok=True)
Path('evidence/startups.json').write_text(json.dumps(starts,ensure_ascii=False,indent=2)+'\n')
print('Recorded',len(starts),'starts including',sum(bool(s['repair']) for s in starts),'repairs')
