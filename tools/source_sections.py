"""Read edition-native annotations; retain the catalog's verse strings and numbering."""
import argparse
import json
import re
import zipfile
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

from cache_chapters import ASSETS, ROOT
from chapter_red_letters import ranges, NT

TOOLS = ROOT/".android-tools"
BOOKS = list(json.loads((ASSETS/"library-kjv.json").read_bytes()))
CODES = ("GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV").split()
NAMES = dict(zip(CODES,BOOKS))

def section(titles,refs):
    return {"title":" · ".join(dict.fromkeys(titles)), "references":list(dict.fromkeys(refs))}

def berean(bible):
    headings, covered = {},set()
    with zipfile.ZipFile(TOOLS/"speech/bsb_usx.zip") as z:
        for code,book in NAMES.items():
            chapter = None
            titles,refs = [],[]
            root = ET.fromstring(z.read("bsb_usx/"+code+".usx"))
            for node in root:
                if node.tag=="chapter":
                    chapter=node.get("number")
                    covered.add((book,chapter))
                    titles,refs=[],[]
                    continue
                style=node.get("style","")
                if style in {"ms","ms1","s1","s2"} or (style=="d" and node.find(".//verse") is None):
                    for note in node.iter("note"):
                        note.clear()
                    titles.append(" ".join("".join(node.itertext()).split()))
                elif style=="r":
                    refs.extend("".join(r.itertext()).strip() for r in node.iter("ref"))
                elif titles:
                    for milestone in node.iter("verse"):
                        v=milestone.get("number")
                        if v in bible[book].get(chapter,{}):
                            headings["/".join((book,chapter,v))]=section(titles,refs)
                            titles,refs=[],[]
                            break
    return headings,{},covered

def usfm(slug,bible,source=None):
    files={"kjv":"catalog-sources/kjv-usfm.zip","web":"speech/web.zip",
           "lsv":"catalog-sources/lsv-usfm.zip","ult":"ult-src.zip","ust":"ust-src.zip"}
    headings,speech,covered={},{},set()
    with zipfile.ZipFile(source or TOOLS/files[slug]) as archive:
        for path in archive.namelist():
            if not path.endswith(".usfm"): continue
            body=archive.read(path).decode("utf-8-sig")
            code=re.search(r"\\id\s+(\w+)",body)
            book=NAMES.get(code[1].upper()) if code else None
            if book not in bible:continue
            body=re.sub(r"\\(f|x)\s.*?\\\1\*","",body,flags=re.S)
            body=re.sub(r"\\(?:zaln-s|zaln-e|ts)\b[^\\]*?\\\*","",body)
            body=re.sub(r"\\\+?w\s+([^|\\]+)(?:\|[^\\]*)?\\\+?w\*",r"\1",body)
            # Formatting can span multiple physical lines in aligned USFM.
            body=re.sub(r"(?<!^)(?<!\n)(?=\\v\s+\d+)", "\n", body)
            blocks=re.split(r"(?m)^\\(\w+)\b[ \t]*",body)
            ch=None
            titles,refs=[],[]
            for marker,block in zip(blocks[1::2],blocks[2::2]):
                value=" ".join(re.sub(r"\\[+\w-]+\*?"," ",block).split())
                if marker=="c":
                    if ch is not None: titles,refs=[],[]
                    ch=value.split()[0]
                    covered.add((book,ch))
                elif marker in {"s","s1","s2","ms","ms1","d"} and value:
                    titles.append(value)
                elif marker in {"r","sr"} and value:
                    for ref in value.strip("()").split(";"):
                        ref=ref.strip()
                        refs.append(book+" "+ref if re.match(r"^\d+:",ref) else ref)
                elif marker=="v" and titles:
                    v=value.split()[0].split("-")[0] if value else ""
                    if v in bible[book].get(ch,{}):
                        headings["/".join((book,ch,v))]=section(titles,refs)
                    titles,refs=[],[]
            if book not in NT or slug not in {"web","kjv"}:continue
            body=re.sub(r"(?m)^\\(?:s\d*|ms\d*|r|sr|d|cl)\b[^\n]*","",body)
            chapters=re.split(r"\\c\s+(\d+)",body)
            for ch,part in zip(chapters[1::2],chapters[2::2]):
                verses=re.split(r"\\v\s+(\d+)\b",part)
                red=False
                for v,raw in zip(verses[1::2],verses[2::2]):
                    chunks=[]
                    for piece in re.split(r"(\\wj\*|\\wj\s+)",raw):
                        if piece.startswith("\\wj"):
                            red=not piece.startswith("\\wj*")
                        else:
                            chunks.append((re.sub(r"\\[+\w-]+\*?"," ",piece),red))
                    text=bible[book].get(ch,{}).get(v)
                    if text and any(flag for _,flag in chunks):
                        spans=ranges(chunks,text)
                        if spans:speech["/".join((book,ch,v))]=spans
    return headings,speech,covered

def catholic(bible):
    # Calibre splits some books into multiple files. Follow the translator's
    # contents table and scan every continuation file in EPUB spine order.
    covered=set()
    with zipfile.ZipFile(TOOLS/"catalog-sources/cpdv.epub") as z:
        toc=ET.fromstring(z.read("toc.ncx"))
        starts={}
        aliases={"Song of Songs":"Song of Solomon","Ecclesiasticus":"Sirach","Acts of the Apostles":"Acts","The Apocalypse of St. John":"Revelation"}
        for node in toc.findall(".//{*}navPoint"):
            label=node.findtext(".//{*}text").split(" (")[0]
            book=aliases.get(label,label)
            if book in bible:starts[node.find("{*}content").get("src")]=book
        assert set(starts.values())==set(bible)
        book=None
        for path in sorted(n for n in z.namelist() if re.search(r"split_\d+\.html$",n)):
            book=starts.get(path,book)
            if book:
                for ch in re.findall(rb"\{(\d+):\d+\}",z.read(path)):
                    covered.add((book,ch.decode()))
    return {},{},covered

def hebrew(bible):
    covered=set()
    with zipfile.ZipFile(TOOLS/"oshb-source.zip") as z:
        names=("Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal").split()
        for name,book in zip(names,BOOKS[:39]):
            file=next(p for p in z.namelist() if p.endswith("/wlc/"+name+".xml"))
            root=ET.fromstring(z.read(file))
            for chapter in root.findall(".//{*}chapter"):
                covered.add((book,chapter.get("osisID").split(".")[-1]))
    return {},{},covered


def main():
    parser = argparse.ArgumentParser(description="Package publisher-native catalog headings")
    parser.add_argument("converted", type=Path, help="Output directory from build_public_domain.py")
    parser.add_argument("unfoldingword", type=Path, help="Directory containing the ULT and UST source archives")
    args = parser.parse_args()
    sections = {}
    for entry in json.loads((ASSETS/"library-index.json").read_bytes()):
        edition, digest = entry["key"], entry["hash"]
        if edition in ("kjv", "web"):
            headings = json.loads((args.converted/f"publisher-headings-{edition}.json").read_bytes())[digest]
        elif edition in ("ult", "ust"):
            bible = json.loads((ASSETS/f"library-{edition}.json").read_bytes())
            headings, _, _ = usfm(edition, bible, args.unfoldingword/f"{edition}-src.zip")
        else:
            continue
        sections[digest] = headings
        print(f"{edition.upper()}: {len(headings):,} publisher headings")
    output = json.dumps(sections, ensure_ascii=False, separators=(",", ":"))
    (ASSETS/"section-headings.json").write_text(output, encoding="utf-8")


if __name__ == "__main__":
    main()
