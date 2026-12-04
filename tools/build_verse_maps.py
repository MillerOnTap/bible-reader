"""Build conservative, one-to-one reference mappings for recognized edition content."""
import hashlib,json,re,sys
from pathlib import Path
from collections import Counter

assets=Path(__file__).resolve().parents[1]/'app/src/main/assets'
source,imports=map(Path,sys.argv[1:3])
baseline = Path(sys.argv[3]) if len(sys.argv) > 3 else None
books=list(json.loads((assets/'library-kjv.json').read_bytes()))
codes='GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split()
def expand(ref):
    m=re.fullmatch(r'(\w+) (\d+):(\d+)(?:-(\d+))?',ref)
    if not m:return []
    return [(m[1],int(m[2]),v) for v in range(int(m[3]),int(m[4] or m[3])+1)]
profiles={}
for name in ['eng','org','vul']:
    spec=json.loads((source/(name+'.json')).read_bytes())
    mapping={(b,ch,v):(b,ch,v) for b,chs in spec['maxVerses'].items() if b in codes for ch,count in enumerate(chs,1) for v in range(1,int(count)+1)}
    blocked=set()
    for ref,target in spec['mappedVerses'].items():
        left,right=expand(ref),expand(target)
        if len(left)!=len(right):blocked.update(right)
        for i,k in enumerate(left):
            mapping[k]=right[i] if len(left)==len(right) else None
    counts=Counter(v for k,v in mapping.items() if k[2]>0)
    profiles[name]=(spec,{k:v for k,v in mapping.items() if v and counts[v]==1 and v not in blocked and k[0]==v[0]})
runs=[]; ids={}; editions={}
catalog=json.loads((assets/'library-index.json').read_bytes())
inputs=[(assets/f"library-{e['key']}.json",e['hash'],{'oshb':'org','cpdv':'vul'}.get(e['key'],'eng')) for e in catalog]
for title in ['NEW AMERICAN STANDARD BIBLE','NASB 1995','NASB 1977','NEW INTERNATIONAL VERSION','ENGLISH STANDARD VERSION','NEW KING JAMES VERSION','NEW LIVING TRANSLATION','AMERICAN STANDARD VERSION','CHRISTIAN STANDARD BIBLE']:
    path=imports/(title+'.json')
    if path.exists():inputs.append((path,None,'eng'))
for path,h,profile in inputs:
    data=json.loads(path.read_text(encoding='utf-8-sig'))
    if not h:h=hashlib.sha256(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
    spec,table=profiles[profile]; out=editions[h]={}
    for book,chs in data.items():
        if book not in books:continue
        code=codes[books.index(book)]
        if profile=='vul' and code in ('EST','DAN'):continue
        sizes=spec['maxVerses'].get(code,[])
        if len(chs)!=len(sizes):continue
        indices=out[book]=[]
        for ch,size in enumerate(sizes,1):
            vs=chs.get(str(ch),{}); seq=[]
            if set(vs)=={str(i) for i in range(1,int(size)+1)}:
                for v in range(1,int(size)+1):
                    dest=table.get((code,ch,v))
                    if not dest or re.match(r'^\[\d+-\d+\]',vs[str(v)]):continue
                    _,dc,dv=dest
                    if seq and seq[-1][1]==v-1 and seq[-1][2]==dc and seq[-1][3]+v-seq[-1][0]==dv:seq[-1][1]=v
                    else:seq.append([v,v,dc,dv])
            key=tuple(map(tuple,seq))
            if key not in ids:ids[key]=len(runs);runs.append(seq)
            indices.append(ids[key])
if baseline:
    # Keep previously recognized edition hashes available to saved passages.
    previous = json.loads(baseline.read_bytes())
    offset = len(runs)
    runs.extend(previous['runs'])
    for edition_hash, chapters in previous['editions'].items():
        if edition_hash not in editions:
            editions[edition_hash] = {book: [i + offset for i in indices]
                                      for book, indices in chapters.items()}
write={'runs':runs,'editions':editions,'books':books,'wordEditions':{e['hash']:e['key'] for e in catalog if e['key'] in ('ult','ust','bsb')}}
(assets/'verse-maps.json').write_text(json.dumps(write,separators=(',',':')),encoding='utf-8')
