"""Prove record identities without mutating damaged originals or other editions."""
from collections import Counter
from containers import ROOT, WORK, OUT, load_tree, save
import gzip
import json
import re


def records(t):
    with gzip.open(OUT/'records'/(t['sha256']+'.json.gz')) as f:
        return json.load(f)


def compare(t, candidates):
    a=records(t)
    losses = Counter(r[1] for r in a['records'] if r[-1] is None)
    answer=dict(sha256=t['sha256'], unavailable_by_type=dict(losses), equivalent=None,
                losses=[row[:5] for row in a['records'] if row[-1] is None])
    for candidate in candidates:
        if candidate['errors'] or candidate['bytes'] != t['bytes'] or candidate['header'] != t['header']:
            continue
        b=records(candidate)
        if b['table_sha256'] != a['table_sha256']:
            continue
        good=True
        matched=0
        for first,second in zip(a['records'],b['records'],strict=True):
            if first[:-1]!=second[:-1] or (first[-1] and first[-1]!=second[-1]):
                good=False
                break
            if first[-1]:
                matched+=1
        if not good:
            continue
        x,y=((ROOT/t0['sources'][0]['path']).read_bytes() for t0 in [t,candidate])
        first=t['header']['table']+t['header']['table_bytes']
        if x[:first]!=y[:first]:
            continue
        ranges=[]
        for i in range(0,len(x),2048):
            if x[i:i+2048]!=y[i:i+2048]:
                if ranges and ranges[-1][1]==i:
                    ranges[-1][1]=min(i+2048,len(x))
                else:
                    ranges.append([i,min(i+2048,len(x))])
        answer.update(equivalent=candidate['sha256'], table_sha256=b['table_sha256'],
                      header_and_player_identical_through=first, matched_decoded=matched,
                      differing_2048_byte_blocks=ranges,
                      alternatives=[row for i,row in enumerate(b['records']) if a['records'][i][-1] is None])
        break
    return answer


def main():
    carriers=[t for t in json.loads((OUT/'containers.json').read_text()) if 'header' in t]
    checked = [compare(t,carriers) for t in carriers if t['errors']]
    save(OUT/'correspondence.json',checked)
    references=[]
    for t in carriers:
        for i,(typ,raw) in load_tree(t['sha256']).items():
            for match in re.finditer(rb'\.swf|\.\0s\0w\0f\0',raw,re.I):
                k=match.start()
                references.append([t['sha256'],i,typ,k,raw[max(0,k-72):k+8].hex()])
    save(WORK/'swf-links.json',references)
    print('SWF link candidates',len(references))
    for row in checked:
        print(row['sha256'][:12],row['unavailable_by_type'],row['equivalent'])


if __name__=='__main__':
    main()

