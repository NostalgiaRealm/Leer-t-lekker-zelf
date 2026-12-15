"""Cross-language issue comparison by branch shape, titles and assignments, without voice substitution."""
from catalog import *
import re,math
OUT=INDEX.parent/'issues'
AP=INDEX.parent/'authorware'/'projects'
def fingerprint(h):
    x=json.load(gzip.open(AP/(h+'.json.gz')))
    items={i[0]:i for i in x['icons']}
    main=next(i[0]for i in items.values()if i[2]==1 and 'feature'in i[5].lower())
    branches=[i[0]for i in items.values() if i[2]==main]
    out=[]
    for node in branches[:4]:
        todo=[node];seen=set()
        features=collections.Counter()
        while todo:
            k=todo.pop()
            if k in seen or k not in items:continue
            y=items[k];seen.add(k)
            if k!=node and y[3]:todo.append(y[3])
            if y[4]:todo.append(y[4])
            if k==node:continue
            label=re.sub('[0-9]+','_',y[5].strip().lower())
            if label and label not in ('untitled','_','talk','voice wait / c_c'):
                features[(y[1],label)]+=1
            for tag,off,n,v in y[12]:
                if 1000<=tag<3000:
                    for part in re.findall(r'([A-Za-z][A-Za-z_0-9]+)\s*:=',x['expressions'][v]['text']):
                        features[('var',re.sub('[0-9]+','_',part.lower()))]+=1
        out.append(features)
    return out
def main():
    data=json.loads((OUT/'activity-list.json').read_bytes());rel=data['releases'];hs=sorted(data['programs'])
    with cf.ProcessPoolExecutor(7)as pool:fp=dict(zip(hs,pool.map(fingerprint,hs)))
    bases={x['issue']:x['player_sha256']for x in rel if x['index']>=483 and x['language']=='nl'}
    assert set(bases)==set(range(1,59))
    def vector(v,counts):
        raw={k:(1+math.log(n))*math.log(60/(counts.get(k,0)+1))for k,n in v.items()}
        norm=math.sqrt(sum(t*t for t in raw.values())) or 1
        return {k:x/norm for k,x in raw.items()}
    weighted=collections.defaultdict(list)
    for k in range(4):
        counts=collections.Counter(key for h in bases.values()for key in fp[h][k])
        for h in hs:
            if k<len(fp[h]):weighted[h].append(vector(fp[h][k],counts))
    def compare(h,n):
        return [round(sum(w*ref.get(k,0)for k,w in v.items()),5)for v,ref in zip(weighted[h],weighted[bases[n]])]
    profiles={}
    for h in hs:
        sims={n:compare(h,n)for n in bases}
        best=sorted(sims,key=lambda n:-sum(sims[n]))
        profiles[h]=dict(rank=best[:3],scores=[sims[k]for k in best[:3]],top_branch=[max(sims,key=lambda n:sims[n][j]) for j in range(len(weighted[h]))])
    rows=[dict(index=q['index'],language=q['language'],issue=q['issue'],program=q['player_sha256'],reference=q['issue'] if isinstance(q['issue'],int) else None,**profiles[q['player_sha256']]) for q in rel]
    review=[(r['index'],r['language'],r['issue'],r['rank'][0])for r in rows if r['reference']and r['reference']!=r['rank'][0]]
    save(OUT/'comparison.json',dict(method='Cosine of log-frequency icon labels and assignment destinations, inverse Dutch document frequency, equal weight for each of the first four activities. Diagnostic only.',dutch=bases,exceptions=review,rows=rows))
    print(len(rows),'comparisons',len(review),'different best score',review[:20])
if __name__=='__main__':main()
