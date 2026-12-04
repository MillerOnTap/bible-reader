"""Package verified full-book annotations and export the seven personal editions."""
import hashlib
import json
from pathlib import Path
from cache_chapters import ASSETS, ROOT, PERSONAL, EDITIONS
from process_chapters import BUILD
from source_sections import berean, catholic, hebrew, usfm

OUT = PERSONAL/"Personal chapter editions"/"All books"
REPORT = ROOT/".android-tools"/"catalog-sources"/"chapter-coverage.json"

def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def save(path,data):
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    tmp.replace(path)

def from_pages(key,bible):
    sections, speech, unavailable = {},{},[]
    matched=missed=0
    for book in bible:
        record=read(BUILD/key/(book+".json"))
        sections.update(record["headings"])
        speech.update(record["speech"])
        unavailable.extend(f"{book} {c}" for c in record["unavailable"])
        matched+=record["counts"].get("matched",0)
        missed+=record["counts"].get("unmatched",0)
    return sections,speech,dict(unavailable_pages=unavailable,word_matched_page_verses=matched,unmatched_verse_wordings=missed)

def export(title,bible,sections,speech):
    rows=[]
    for book,chapters in bible.items():
        for ch,verses in chapters.items():
            for v,text in verses.items():
                key="/".join((book,ch,v))
                row=dict(book_name=book,chapter=ch,verse=v,text=text)
                if key in sections:
                    row["heading"]=sections[key]["title"]
                    if sections[key]["references"]:
                        row["headingReferences"]=sections[key]["references"]
                if key in speech: row["wordsOfJesus"]=speech[key]
                rows.append(row)
    path=OUT/(title+".json")
    save(path,dict(metadata=dict(name=title),verses=rows))
    result=read(path)["verses"]
    assert len(result)==sum(len(v) for c in bible.values() for v in c.values())
    for row in result:
        text=bible[row["book_name"]][row["chapter"]][row["verse"]]
        assert text==row["text"]
        spans=row.get("wordsOfJesus",[])
        assert len(spans)%2==0 and all(0<=a<b<=len(text.encode("utf-16-le"))//2 for a,b in zip(spans[::2],spans[1::2]))

def apply_speech(index,bible,edition_hash,speech):
    for ref,spans in speech.items():
        book,ch,v=ref.split("/")
        text=bible[book][ch][v]
        fp=hashlib.sha256(text.encode()).hexdigest()[:16]
        index.setdefault(ref,{})[fp+edition_hash]=spans

def stats(bible,sections,speech):
    return dict(books=len(bible),chapters=sum(map(len,bible.values())),
                verses=sum(len(vs) for cs in bible.values() for vs in cs.values()),
                headings=len(sections),references=sum(len(h["references"]) for h in sections.values()),
                red_verses_added_by_this_pass=len(speech))

def main():
    OUT.mkdir(exist_ok=True,parents=True)
    all_sections,summary=read(ASSETS/"section-headings.json"),{}
    speech_index=read(ASSETS/"speech-jesus.json")
    for edition in read(ASSETS/"library-index.json"):
        key,h=edition["key"],edition["hash"]
        bible=read(ASSETS/f"library-{key}.json")
        sections,speech,info=from_pages(key,bible) if (BUILD/key).exists() else ({},{},{})
        native,red,covered=({"cpdv":catholic,"bsb":berean,"oshb":hebrew}[key](bible)
                            if key in ("cpdv","bsb","oshb") else usfm(key,bible))
        # Publisher section titles take precedence. Related passages from the
        # matching heading on the chapter page can supplement an empty list.
        for ref,heading in native.items():
            prior=sections.get(ref)
            if prior and not heading["references"] and prior["title"]==heading["title"]:
                heading["references"]=prior["references"]
            sections[ref]=heading
        speech.update(red)
        apply_speech(speech_index,bible,h,speech)
        all_sections[h]=sections
        info["unmatched_publisher_chapter_numbers"]=[f"{b} {c}" for b in bible for c in bible[b] if (b,c) not in covered]
        summary[key]=dict(**stats(bible,sections,speech),**info)
    for slug,title in EDITIONS.items():
        bible=read(PERSONAL/(title+".json"))
        headings,speech,info=from_pages(slug,bible)
        export(title,bible,headings,speech)
        digest=hashlib.sha256(json.dumps(bible,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
        # Preserve support for previously installed pilot imports. Complete
        # personal-edition annotations travel in their own import files.
        all_sections[digest]={ref:h for ref,h in headings.items() if ref.startswith("Luke/5/")}
        summary[slug]=dict(**stats(bible,headings,speech),**info)
    save(ASSETS/"section-headings.json",all_sections)
    save(ASSETS/"speech-jesus.json",speech_index)
    save(REPORT,summary)
    for key,row in summary.items():
        print(key,row["books"],row["chapters"],row["headings"],row["references"],row["red_verses_added_by_this_pass"])
if __name__=="__main__":
    main()
