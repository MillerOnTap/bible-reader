"""Verify catalog verse text and build word links from unfoldingWord USFM archives."""
import argparse
import json
import re
import zipfile
from pathlib import Path
from build_concordance import build_concordance

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('sources', type=Path)
parser.add_argument('--assets', type=Path, default=Path(__file__).resolve().parents[1] / 'app/src/main/assets')
args = parser.parse_args()
assets = args.assets
books = list(json.loads((assets / "library-kjv.json").read_bytes()))
event = re.compile(r'\\zaln-s\s+([^\\]*)\\\*|\\zaln-e\\\*|\\w ([^|\\]+)(?:\|[^\\]*)?\\w\*')
def write(name, obj):
    (assets/name).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
for edition in ('ult','ust'):
    translation=json.loads((assets/f'library-{edition}.json').read_bytes())
    count=0
    verified = set()
    expected = {(book, chapter, verse) for book, chapters in translation.items()
                for chapter, verses in chapters.items() for verse in verses}
    word_files = {}
    with zipfile.ZipFile(args.sources/f'{edition}-src.zip') as archive:
        for filename in sorted(archive.namelist()):
            num=re.search(r'/(\d\d)-\w+\.usfm$',filename)
            if not num: continue
            n=int(num[1]); book=books[n-1 if n<40 else n-2]
            text=archive.read(filename).decode('utf-8-sig')
            text=re.sub(r'\\f\s+.*?\\f\*','',text,flags=re.S)
            text=re.sub(r'(?m)^\\(?:ms1|s1|sr|r|sp|qa|d|cl)(?=\s|$)[^\n]*','',text)
            text=re.sub(r'\\ts\\\*|\\(?:qs|em|bk|d|qa)\*?','',text)
            text=re.sub(r'\\(?:p|pm|pmo|pmc|m|mi|pi1|b|q[1-4]|qm1|li1)\b',' ',text)
            group_ids={}; links={}
            parts=re.split(r'(?m)^\\c\s+(\d+)\b',text)
            for ch,body in zip(parts[1::2],parts[2::2]):
                verses=re.split(r'\\v\s+(\d+(?:-\d+)?)\b',body)
                for ref,src in zip(verses[1::2],verses[2::2]):
                    v=ref.split('-')[0]
                    address = book, ch, v
                    # Unbalanced alignment wrappers do not prevent reading the verse text.
                    plain = ' '.join(event.sub(lambda match: match[2] or '', src).split())
                    if '-' in ref:
                        plain = f'[{ref}] {plain}'
                    if address in verified or plain != translation.get(book, {}).get(ch, {}).get(v):
                        raise ValueError(f'{edition.upper()} source differs at {book} {ch}:{ref}')
                    verified.add(address)
                    stack=[]; candidates=[]
                    def label(m):
                        if m[1] is not None:
                            attrs=dict(re.findall(r'x-([\w-]+)="([^"]*)"',m[1]))
                            ids=re.findall(r'([GH])(\d+)',attrs.get('strong',''))
                            group=[]
                            for prefix,digits in ids:
                                if prefix=='G' and len(digits)==5:
                                    if digits[-1]!='0':continue
                                    digits=digits[:-1]
                                group.append((attrs.get('content',''),prefix+str(int(digits))))
                            stack.append(tuple(group))
                            return ''
                        if m[2] is None:
                            if not stack: raise ValueError('Unbalanced alignment')
                            stack.pop();return ''
                        group=tuple(dict.fromkeys(item for layer in stack for item in layer if item[0]))
                        if not group:return m[2]
                        candidates.append(group)
                        return '\ue000'+m[2]+'\ue001'
                    try: annotated=' '.join(event.sub(label,src).split())
                    except ValueError: continue
                    if stack:continue
                    if '-' in ref:annotated=f'[{ref}] '+annotated
                    if annotated.replace('\ue000','').replace('\ue001','') != plain:
                        continue
                    spans=[]
                    for i,m in enumerate(re.finditer('\ue000([^\ue001]*)\ue001',annotated)):
                        group=candidates[i]
                        start=m.start()-2*i;end=start+len(m[1])
                        if not plain.isascii() and any(ord(c)>65535 for c in plain):
                            start=len(plain[:start].encode('utf-16-le'))//2
                            end=len(plain[:end].encode('utf-16-le'))//2
                        spans.extend([start,end,group_ids.setdefault(group,len(group_ids))])
                    if spans:links[ch+':'+v]=spans;count+=1
            word_files[f'words-{edition}-{books.index(book)}.json'] = [list(group_ids), links]
    if expected != verified:
        raise ValueError(f'{edition.upper()} USFM is missing {len(expected - verified):,} catalog verses')
    for name, data in word_files.items():
        write(name, data)
    build_concordance(assets,edition)
    print(f'{edition.upper()}: {len(verified):,} verses match the source, {count:,} have verified word links')
