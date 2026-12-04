"""Build offline red-letter spans. Usage: python tools/build_speech.py SOURCE_DIR [LEGACY_BIBLES]
SOURCE_DIR contains the Clear consensus TSVs, eBible marked USFM (kjv-usfm.zip,
web.zip), and the publisher's BSB USX archive (bsb_usx.zip).
LEGACY_BIBLES optionally contains older bundled editions for existing installations.
Outputs contain fingerprints and offsets only. A verse must match at its own reference.
"""
import csv
import hashlib
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

src = Path(sys.argv[1])
legacy_bibles = sorted(Path(sys.argv[2]).glob('library-*.json')) if len(sys.argv) > 2 else []
assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
kjv = json.loads((assets / "library-kjv.json").read_bytes())
books = list(kjv)
codes = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split()
names = dict(zip(codes, books))
word_ids, word_depths, source_text = [], [], []
verse_words = {}
source_chapters = defaultdict(set)
with (src / "alignment-quotations-clear.tsv").open(encoding="utf-8-sig") as f:
    for row in csv.reader(f, delimiter="\t"):
        if len(row) != 5 or not row[0].isdigit():
            continue
        ref = row[3].split("!")[0]
        chapter_ref, verse_number = ref.split(":")
        source_chapters[chapter_ref].add(verse_number)
        word_ids.append(row[2])
        word_depths.append(int(row[0]))
        source_text.append(row[4])
        verse_words.setdefault(ref, [len(word_ids)-1, 0])[1] = len(word_ids)
# Sort by reference in the source stream, independently of lexicographic ID order.
by_id = {key: i for i, key in enumerate(word_ids)}
votes = bytearray(len(word_ids))
with (src / "Clear-Aligned-Projections.tsv").open(encoding="utf-8-sig") as f:
    for row in csv.DictReader(f, delimiter="\t"):
        start, end = row["CLEAR START"], row["CLEAR END"]
        if start not in by_id or end not in by_id:
            continue
        speaker = row["SPEAKER (FCBH)"]
        accepted = (start.startswith("o") and speaker == "God" and
                    row["SPEAKER REFERENT LABEL (CLEAR)"] in {"God","Yahweh","Sovereign","LORD","Lord"}) or (
                    start.startswith("n") and speaker == "Jesus" and
                    row["SPEAKER REFERENT LABEL (CLEAR)"] in {"Jesus","Christ Jesus"})
        vote = 1 if accepted and not row["ALT SPEAKER (FCBH)"].strip() else 2
        for i in range(by_id[start], by_id[end]+1):
            votes[i] |= vote
rules = {}
for ref, (a,b) in verse_words.items():
    values = votes[a:b]
    depths = word_depths[a:b]
    if 1 not in values or 2 not in depths or any(v > 1 for v in values):
        continue
    if all(v == 1 and d in (0,2) for v,d in zip(values,depths)):
        rules[ref] = "whole"
    elif all(d == 0 or (d >= 2) == (v == 1) for v,d in zip(values,depths)) and values.count(1) == values.rfind(1)-values.find(1)+1:
        rules[ref] = "partial"

hebrew_letters = re.compile('[א-ת]')
def hebrew_spans(ref,text):
    bounds = verse_words.get(ref)
    if not bounds: return []
    a,b = bounds
    letters, flags = [], []
    for i in range(a,b):
        chars = hebrew_letters.findall(source_text[i])
        letters.extend(chars)
        flags.extend([votes[i]==1 and word_depths[i]==2]*len(chars))
    if not any(flags) or letters != hebrew_letters.findall(text): return []
    spans, pos = [], 0
    for word in re.finditer(r'\S+',text):
        length = len(hebrew_letters.findall(word[0]))
        if length and all(flags[pos:pos+length]): spans.append(list(word.span()))
        pos += length
    return spans

def editions(path):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    if "verses" not in data:
        return data
    result = {}
    for r in data["verses"]:
        result.setdefault(r["book_name"],{}).setdefault(str(r["chapter"]),{})[str(r["verse"])] = r["text"]
    return result

# Reconcile marked source text by its complete sequence of words. A single
# changed word makes the entire verse ineligible for these publisher spans.
token = re.compile(r"[^\W_]+", re.UNICODE)
def markup_flags(marked):
    parts = re.split("([‹›])", marked)
    flags, words, active = [], [], False
    for part in parts:
        if part in ("‹","›"):
            active = part == "‹"
        else:
            items = token.findall(part.lower())
            words.extend(items)
            flags.extend([active]*len(items))
    return words, flags

def publisher_spans(reference, text):
    words,flags = reference
    tokens = list(token.finditer(text))
    if words != [m[0].lower() for m in tokens]:
        return []
    spans = []
    for i,marked in enumerate(flags):
        if marked and (i==0 or not flags[i-1]):
            spans.append([tokens[i].start(),0])
        if marked and (i+1==len(flags) or not flags[i+1]):
            spans[-1][1] = tokens[i].end()
    return spans

sources = defaultdict(dict)
kjv_shape_flags = {}
for edition, filename in [('kjv', 'kjv-usfm.zip'), ('web', 'web.zip')]:
    with zipfile.ZipFile(src/filename) as archive:
        for path in archive.namelist():
            match = re.search(r'\d\d-([A-Z0-9]{3})[^/]*\.usfm$', path)
            if not match or match[1] not in codes[39:]: continue
            body = archive.read(path).decode('utf-8-sig')
            body = re.sub(r'\\(f|x)\s.*?\\\1\*','',body,flags=re.S)
            body = re.sub(r'\\\+?w\s+([^|\\]+)\|[^\\]*\\\+?w\*',r'\1',body)
            body = re.sub(r'(?m)^\\(?:s\d*|r|d|ms\d*)\b[^\r\n]*','',body)
            chapters = re.split(r'\\c\s+(\d+)',body)
            for ch, section in zip(chapters[1::2],chapters[2::2]):
                verses = re.split(r'\\v\s+(\d+)\b',section)
                for v,t in zip(verses[1::2],verses[2::2]):
                    loc = names[match[1]], ch, v
                    t = t.replace('\\wj*','›').replace('\\wj ','‹')
                    sources[edition][loc] = markup_flags(re.sub(r'\\[+\w-]+\*?', ' ',t))
                    if edition == 'kjv':
                        without_supplied = re.sub(r'\\add .+?\\add\*', '', t, flags=re.S)
                        kjv_shape_flags[loc] = markup_flags(re.sub(r'\\[+\w-]+\*?', ' ',without_supplied))[1]

quote = re.compile(r'“([^“”]+)”|"([^"]+)"')
attribution = re.compile(r'\b(?:said|says|saith|saying|spoke|answered|replied|responded|declared|commanded)(?:\s+(?:to|unto)\s+[\w ]{1,32})?\s*[:,]?\s*$',re.I)
narration = re.compile(r'\b(?:God|the LORD|Jesus|he|she|they)\s+(?:then\s+)?(?:said|says|answered|replied|asked|spoke)\b',re.I)
def english_spans(rule,text):
    if not rule or re.search(r'[<>\\]|\[\d+-\d+\]',text): return []
    if rule == "whole":
        if narration.search(text) or re.search(r'\s[|]|[“"].+[”"].+\w',text): return []
        return [[0,len(text)]]
    matches = list(quote.finditer(text))
    if len(matches)==1 and attribution.search(text[:matches[0].start()]):
        m = matches[0]
        return [list(m.span(1 if m[1] else 2))]
    return []

def reviewed(book,ch,v,t):
    if (book,ch,v)==('Genesis','1','3'):
        if t == 'And God said, Let there be light: and there was light.':
            return [[t.index('Let'),t.index(':')]]
    if (book,ch,v)==('Genesis','18','15'):
        # Identify the reply alone, including BSB's intervening speech tag.
        for ending in ['“No,” replied the LORD, “but you did laugh.”','“No, but you did laugh.”','“It is not so; for you did laugh.”','“That is not true. You did laugh.”','Nay; but thou didst laugh.']:
            if t.endswith(ending):
                start = len(t)-len(ending)
                return [[start+m.start(1),start+m.end(1)] for m in quote.finditer(ending)] or [[start,len(t)]]
    return []

def speech_shape(flags):
    """Classify only simple, unambiguous speaker changes."""
    runs = [f for i,f in enumerate(flags) if not i or flags[i-1] != f]
    if runs == [True]: return 'whole'
    if runs == [False,True]: return 'suffix'
    if runs == [True,False,True]: return 'interrupted'
    if runs == [False,True,False]: return 'inside'
    return None

def put_word_offsets(variants, text, spans, override=''):
    # Reapply offsets to token positions in the imported text itself. Raw
    # character offsets from another file would drift after whitespace changes.
    tokens = list(token.finditer(text))
    words = ' '.join(m[0].lower() for m in tokens)
    key = '~'+hashlib.sha256(words.encode()).hexdigest()[:16]+override
    offsets = []
    for a,b in spans:
        indices = [i for i,m in enumerate(tokens) if a <= m.start() and m.end() <= b]
        if indices: offsets.extend([indices[0],indices[-1]])
    if key in variants and variants[key] != offsets:
        variants[key] = []  # conflicting assignments cannot transfer safely
    else:
        variants[key] = offsets

indexes = [{},{}]
web_hash = next(e["hash"] for e in json.loads((assets/"library-index.json").read_bytes()) if e["key"]=="web")
seen_files = set()
for path in [*sorted(assets.glob('library-*.json')), *legacy_bibles]:
    if path.name=='library-index.json': continue
    filehash = hashlib.sha256(path.read_bytes()).digest()
    if filehash in seen_files: continue
    seen_files.add(filehash)
    data = editions(path)
    for book,chapters in data.items():
        if book not in books:continue
        n=books.index(book)
        for ch,verses in chapters.items():
            same_chapter = (len(chapters)==len(kjv[book])
                            and verses.keys()==kjv[book].get(ch,{}).keys()
                            and verses.keys()==source_chapters[f'{codes[n]} {ch}'])
            for v,t in verses.items():
                if not t: continue
                loc = (book,ch,v)
                spans = []
                web_override = None
                source_matched = False
                if hebrew_letters.search(t):
                    spans = hebrew_spans(f'{codes[n]} {ch}:{v}',t)
                    source_matched = True
                elif n>=39:
                    for srcname in ('kjv','web'):
                        reference = sources[srcname].get(loc)
                        if reference and reference[0] == token.findall(t.lower()):
                            spans = publisher_spans(reference,t)
                            source_matched = True
                            if srcname == 'kjv' and path.name == 'library-web.json':
                                web = sources['web'].get(loc)
                                if web and web[0] == reference[0] and web[1] != reference[1]:
                                    web_override = publisher_spans(web,t)
                            break
                if not source_matched:
                    spans = reviewed(book,ch,v,t)
                    if not spans and same_chapter and book != 'Psalms':
                        spans = english_spans(rules.get(f'{codes[n]} {ch}:{v}'),t)
                if not spans and web_override is None: continue
                index = indexes[int(n>=39)]
                key = f'{book}/{ch}/{v}'
                # 64-bit prefix of SHA-256 over this exact UTF-8 verse.
                fingerprint = hashlib.sha256(t.encode()).hexdigest()[:16]
                # JS DOM indexes UTF-16 code units.
                offsets = [len(t[:pos].encode('utf-16-le'))//2 for span in spans for pos in span]
                index.setdefault(key,{})[fingerprint] = offsets
                if not hebrew_letters.search(t):
                    put_word_offsets(index[key],t,spans)
                if web_override is not None:
                    index[key][fingerprint+web_hash] = [len(t[:pos].encode('utf-16-le'))//2 for span in web_override for pos in span]
                    put_word_offsets(index[key],t,web_override,web_hash)

# Use passage structure agreed on by the two marked witnesses when an
# imported translation has different wording. Keep only public-domain hints.
stop = set('also and are art but did does for from had has have her him his how into its jesus lord may not our said say says shall she should that the thee them then there therefore these they thine this those thou thy unto upon was were what when which who whom will with would ye you your'.split())
def add_rule(index, key, shape, words):
    hints = sorted({w.lower() for w in words if len(w)>2 and w.lower() not in stop and w.isalpha()})
    if hints: index.setdefault(key,{})['_rule'] = [shape,hints]

for loc,(words,flags) in sources['web'].items():
    shape = speech_shape(flags)
    second = sources['kjv'].get(loc)
    if not shape or not second: continue
    # KJV separates supplied italic words inside a continuous saying.
    # Ignore just those bracketed insertions when comparing speaker changes.
    if speech_shape(kjv_shape_flags[loc]) != shape: continue
    hints = [w for w,f in zip(words,flags) if f] + [w for w,f in zip(*second) if f]
    add_rule(indexes[1],'/'.join(loc),shape,hints)
maps = json.loads((assets/'verse-maps.json').read_bytes())
kjv_hash = next(e["hash"] for e in json.loads((assets/"library-index.json").read_bytes()) if e["key"]=="kjv")
for ref in rules:
    code,address = ref.split()
    if code not in codes[:39] or code=='PSA':continue
    ch,v = address.split(':')
    chapters = maps['editions'][kjv_hash].get(names[code],[])
    if int(ch)>len(chapters) or not any(lo<=int(v)<=hi and dc==int(ch) and dv==lo
        for lo,hi,dc,dv in maps['runs'][chapters[int(ch)-1]]):continue
    a,b = verse_words[ref]
    shape = speech_shape([x==1 for x in votes[a:b]])
    if shape not in ('whole','suffix','inside'):continue
    text = kjv.get(names[code],{}).get(ch,{}).get(v,'')
    add_rule(indexes[0],'/'.join((names[code],ch,v)),shape,token.findall(text))
def berean_verses(root):
    """USX verse milestones can occur inside a words-of-Jesus element."""
    lines = defaultdict(list)
    chapter = verse = None

    def append(text, red):
        if verse and text:
            lines[chapter, verse].append((text, red))

    def walk(node, red=False):
        nonlocal verse
        if node.tag == 'note':
            return
        if node.tag == 'verse':
            verse = node.get('number')
            return
        red = red or node.get('style') == 'wj'
        append(node.text, red)
        for child in node:
            walk(child, red)
            append(child.tail, red)

    for node in root:
        if node.tag == 'chapter':
            chapter, verse = node.get('number'), None
        elif node.tag == 'para' and node.get('style') in {'p','li1','li2','q1','q2','pmo','qr','pc'}:
            append(' ', False)
            walk(node)
    return lines

bsb = editions(assets/'library-bsb.json')
bsb_hash = next(e['hash'] for e in json.loads((assets/'library-index.json').read_bytes()) if e['key']=='bsb')
matched = missed = 0
with zipfile.ZipFile(src/'bsb_usx.zip') as archive:
    for code in codes[39:]:
        book = names[code]
        lines = berean_verses(ET.fromstring(archive.read('bsb_usx/'+code+'.usx')))
        for ch, verses in bsb[book].items():
            for v, text in verses.items():
                chunks = lines.get((ch,v), [])
                source = ''.join(piece for piece, red in chunks)
                flags = [red for piece, red in chunks for _ in piece]
                tokens = list(token.finditer(source))
                reference = ([m[0].lower() for m in tokens], [flags[m.start()] for m in tokens])
                if reference[0] != token.findall(text.lower()):
                    missed += 1
                    continue
                matched += 1
                loc = '/'.join((book,ch,v))
                if not any(reference[1]) and loc not in indexes[1]: continue
                spans = publisher_spans(reference,text)
                offsets = [len(text[:pos].encode('utf-16-le'))//2 for span in spans for pos in span]
                variants = indexes[1].setdefault(loc,{})
                fingerprint = hashlib.sha256(text.encode()).hexdigest()[:16]
                variants[fingerprint+bsb_hash] = offsets
                variants.setdefault(fingerprint, offsets)
                put_word_offsets(variants,text,spans,bsb_hash)
                put_word_offsets(variants,text,spans)
print('BSB publisher word sequences:', matched, 'matched;', missed, 'unmatched')
for label,index in zip(('god','jesus'),indexes):
    (assets/f'speech-{label}.json').write_text(json.dumps(index,separators=(',',':')),encoding='utf-8')
    print(label,len(index),'references;',sum(map(len,index.values())),'matched verse texts')
