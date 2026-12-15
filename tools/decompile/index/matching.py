"""Resolve the letter activity's paths from its own expressions and decision subtree."""
from catalog import *
import re
D=INDEX.parent
OUT=D/'issues'
def analyze(h):
    x=json.load(gzip.open(D/'authorware/projects'/(h+'.json.gz')))
    b=json.load(gzip.open(OUT/'activities'/(h+'.json.gz')))
    icons={i[0]:i for i in x['icons']}
    def owner(y,idx):
        seen=set()
        while y and y not in seen:
            if y==idx:return True
            seen.add(y);y=icons[y][2]
        return False
    def expressions(y):
        return [(v,x['expressions'][v]['text'])for k,a,s,v in y[12]if 1000<=k<3000]
    def pick(pattern):
        return [[y[0],v]for y in icons.values()for v,t in expressions(y) if re.search(pattern,t,re.I)]
    click=pick(r'MU_ClickTwo = MU_ClickOne')
    assert len(click)==1
    decision=click[0][0]
    sub=[y for y in icons.values() if y[2]==decision]
    assert len(sub)==2 and [y[5] for y in sub]==['Wrong','Right']
    branch=b['branches'][1]
    audio=branch['audio']
    prefix=next(k for k in audio if k.startswith('.\\'))
    assert '.wav' in audio
    entries={}
    for y in sub:
        vars=[z for z in icons.values() if owner(z[0],y[0])]
        calls=[]
        for z in vars:
            for v,t in expressions(z):
                if 'MediaPlay(' not in t:continue
                assert 'IconTitle' in t and 'AUDIOFILE' in t and 'AUDIOPATH' in t
                calls.append([z[0],v,prefix.removeprefix('.\\').replace('\\','/')+z[5]+'.wav'])
        entries[y[5]]=dict(icon=y[0],sounds=[u[0]for u in vars if u[1]==10],plays=calls)
    return dict(player=h,feature=branch['icon'],example=b['matchup']['cards'][0],prefix=audio,compare=click,
                normalize=pick(r'MU_ClickOne := LowerCase'),increment=pick(r'MU_CorrectMatches := \('),
                earned=pick(r'JIG_PieceEarned := \("1b\|'),choices=entries)
def main():
    variants=[r for r in json.loads((D/'inputs/releases.json').read_bytes())if r['issue']==1]
    programs={h:analyze(h) for h in sorted({r['player_sha256'] for r in variants})}
    ids={r['index']:r for r in variants};fs=collections.defaultdict(dict)
    for p,h,n,rel in map(json.loads,gzip.open(D/'inputs/paths.jsonl.gz')):
        if not p.lower().endswith('.wav'):continue
        for j in rel:
            if j in ids:
                filename=p.removeprefix(ids[j]['root']+'/')
                fs[j][filename.lower()]=[filename,h,n]
    matches=[];missing=[]
    for j,r in ids.items():
        h=r['player_sha256'];uses=programs[h]['choices']
        entry=dict(index=j,language=r['language'],player=h,files={})
        for result,b in uses.items():
            for icon,script,p in b['plays']:
                media=fs[j].get(p.lower())
                if not media:missing.append([j,r['language'],p])
                entry['files'][str(icon)]=media
        matches.append(entry)
    save(OUT/'match-up.json',dict(programs=programs,releases=matches,missing=missing))
    print(len(programs),'players',len(variants),'sets',len(missing),'unresolved',missing[:4])
if __name__=='__main__':main()
