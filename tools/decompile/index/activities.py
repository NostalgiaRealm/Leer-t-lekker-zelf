"""Semantic cross-index. All reported sites can be inspected by exact icon and expression index."""
from catalog import *
import re,multiprocessing,itertools
D=INDEX.parent
OUT=D/'issues'
AP=D/'authorware'/'projects'
RX={
 'login':r'LL_Logtype|LL_PlayerNumber|L01_Badge\d|LL_Name :=|LL_Badge :=',
 'save':r'(?:Read|Write|Append)ExtFile\(',
 'play':r'MediaPlay\(',
 'stop':r'MediaStop\(',
 'wait':r'MediaPlaying@',
 'score':r'score|correct|[Ww]rong|[Rr]ound[Ee]nd|[Tt]r(?:y|ies)|complete|feedback|matched|answer|[Cc]heck\w*\s*:=',
 'award':r'JIG_PieceEarned\s*:=|JIG_\w*Got\s*:=|reward|prize|won\b',
 'progress':r'JIG_(?:log|Piece|DisplayPart)|IssueLog|IssueFound|IssueNumber\s*:=',
 'print':r'(?:tMs(?:Print|Create|Free|Preview|Begin|End|Set)|prnt|PrintScreen)',
 'replay':r'again|restart|replay|another go|start over|[Rr]eset|[Rr]etry',
 'exit':r'Quit\(|ExitReturn|JumpFile\(|JumpOut\(|Back\(|Exit\(|return to (?:the )?(?:main|menu)|exit game',
 'selection':r'(?:Click|Selected|Picked|Choice|MouseDown|MouseUp|KeyPressed|CursorX|CursorY)',
}
RX={k:re.compile(v,re.I) for k,v in RX.items()}
LABEL=re.compile(r'\b(guest|visitor|skip login|anonymous|log ?out|no login|without (?:a )?(?:name|saving))\b',re.I)
SAVED=re.compile(r'(?:Read|Write|Append)ExtFile\("([^"]+\.(?:LLD|ini))"',re.I)
SLOT=re.compile(r'\b(\w+)\s*:=\s*GetLine\(LL_Player1Data,\s*(\d+),',re.I)
PREFIX=re.compile(r'\bAUDIOPATH\s*:=\s*"([^"]+)"',re.I)
SUFFIX=re.compile(r'\bAUDIOTYPE\s*:=\s*"([^"]+)"',re.I)
LITERAL=re.compile(r'"([^"\r\n]*?\.(?:mpf|mbk|bmp|avi|swf|wav|fdf|htm|html|gif|exe|ico|txt))"',re.I)
WORD=re.compile(r'MU_CARDS\s*:=\s*([^\n]+)',re.I)
EARN=re.compile(r'JIG_PieceEarned\s*:=\s*\("([0-9a-z|]+)"',re.I)
def desc(path,z):
    return {'icon':z[0],'kind':z[1],'title':z[5],'alias':z[6]}
def analyze(h):
    x=json.load(gzip.open(AP/(h+'.json.gz')));icons={i[0]:i for i in x['icons']}
    main=[i for i in x['icons']if i[2]==1]
    feature=next(i[0]for i in main if 'feature'in i[5].lower())
    branches={i[0]:dict(desc(h,i),children=[],counts=collections.Counter(),sites=collections.defaultdict(list),audio={},pieces={},validation=[],voices=[])for i in x['icons'] if i[2]==feature}
    by_id={};sections={}
    def branch(i):
        if i in by_id:return by_id[i]
        route=[];j=i
        while j and j in icons and j not in route:
            if j in branches or j in by_id:break
            route.append(j);j=icons[j][2]
        root=j if j in branches else by_id.get(j,0)
        for k in route:by_id[k]=root
        return root
    other=dict(counts=collections.Counter(),sites=collections.defaultdict(list),audio={},pieces={},validation=[],voices=[])
    expr=[]
    for y in x['expressions']:
        t=y['text']
        expr.append(([k for k,s in RX.items() if s.search(t)],t))
    saved=collections.defaultdict(list);slots=collections.defaultdict(set);literals=collections.defaultdict(list)
    cards=[];focus=[];guest=[];signature=[];save_formats=collections.defaultdict(list)
    for y in icons.values():
        idx,kind,parent,nxt,child,title,alias=y[:7]
        part=branch(idx);m=branches.get(part,other)
        if parent in branches:m['children'].append(desc(h,y))
        if parent in (1,feature):signature.append((kind,title))
        m['counts'][kind]+=1
        if LABEL.search(title):guest.append([idx,title])
        if kind in (4,5,7,9,10,12,13,14):m['sites']['kind_'+str(kind)].append(idx)
        for tag,off,n,v in y[12]:
            if not (1000<=tag<3000):continue
            groups,t=expr[v]
            for k in groups:m['sites'][k].append([idx,v])
            if kind==5 or tag in (1004,1008,1044):m['validation'].append([idx,tag,v])
            if 'play' in groups:m['voices'].append([idx,title,v])
            for s in PREFIX.findall(t):m['audio'].setdefault(s.replace('\\\\','\\'),[]).append(idx)
            for s in SUFFIX.findall(t):m['audio'].setdefault(s,[]).append(idx)
            for s in LITERAL.findall(t):literals[s.replace('\\\\','\\')].append(idx)
            for s in EARN.findall(t):m['pieces'].setdefault(s,[]).append(idx)
            for s in SAVED.findall(t):saved[s.replace('\\\\','\\')].append(idx)
            for a,b in SLOT.findall(t):slots[int(b)].add(a)
            if 'WriteExtFile' in t and 'Player1.' in t:
                fields=re.findall(r'\^\s*(JIG_log_\d+_\d+)',t,re.I)
                save_formats['|'.join(fields)].append(idx)
            if not (kind==8 or kind==5):continue
            for card in WORD.findall(t):
                if '|' in card:cards.append([idx,v,card.strip('"#')])
            if re.search(r'MU_ClickOne\s*:=\s*LowerCase|MU_ClickTwo\s*=\s*MU_ClickOne|MU_CorrectMatches\s*:=\s*\(|MU_Letter1\s*:=|MU_CardPicked\s*:=|MU_round\s*:=\s*\(',t,re.I):focus.append([idx,title,v])
    data=dict(sha256=h,project='authorware/projects/'+h+'.json.gz',main=[desc(h,i)for i in main],feature=feature,branches=list(branches.values()),other=other,save_paths=saved,slot_fields={k:sorted(v)for k,v in sorted(slots.items())},save_formats=save_formats,guest_label_candidates=guest,literal_media=literals,matchup=dict(cards=cards,calculation_sites=focus))
    encoded=json.dumps(data,ensure_ascii=True,separators=(',',':')).encode()
    file=OUT/'activities'/(h+'.json.gz')
    with file.open('wb') as stream,gzip.GzipFile(fileobj=stream,mode='wb',mtime=0,filename='',compresslevel=5) as arch:arch.write(encoded)
    assert gzip.open(file).read()==encoded
    totals=collections.Counter()
    for m in [*branches.values(),other]:
        totals.update({k:len(rows)for k,rows in m['sites'].items()})
    return dict(player=h,feature=feature,roles=[[m['icon'],m['title'],sum(m['counts'].values()),len(m['validation']),len(m['voices']),list(m['pieces'])]for m in branches.values()],totals=totals,save_paths=sorted(saved),save_formats=sorted(save_formats),max_getline=max(slots,default=0),guest_labels=len(guest),cards=len(cards),activity_sha256=hashbytes(encoded))
def main():
    (OUT/'activities').mkdir(exist_ok=True,parents=True)
    rel=json.loads((D/'inputs/releases.json').read_bytes())
    with cf.ProcessPoolExecutor(7) as pool:rows=list(pool.map(analyze,sorted({r['player_sha256']for r in rel})))
    data={x['player']:x for x in rows}
    keys=('index','language','issue','title','topic','status','player_sha256')
    save(OUT/'activity-list.json',dict(role_columns=['icon','title','icon_count','decision_fields','play_sites','pieces'],releases=[{k:v[k]for k in keys} for v in rel],programs=data))
    print(len(data),'programs',len(rel),'releases',collections.Counter(len(v['roles']) for v in rows))
    for k in ('cards','guest_labels','max_getline'):print(k,collections.Counter(v[k]for v in rows))
    print('save_fields',collections.Counter(len(v['save_paths']) for v in rows))
if __name__=='__main__':main()
