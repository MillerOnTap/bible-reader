"""Convert the publisher's BSB translation table to offline spans in the bundled text."""
import csv
from collections import defaultdict
from build_concordance import build_concordance
import json
from pathlib import Path
import re
import sys

assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
bible = json.loads((assets / "library-bsb.json").read_bytes())
books = list(json.loads((assets / "library-kjv.json").read_bytes()))
word = re.compile(r"[^\W_]+")
verses = defaultdict(list)
with Path(sys.argv[1]).open(encoding="utf-8-sig", newline="") as source:
    rows = csv.DictReader(source, delimiter="\t", quoting=csv.QUOTE_NONE)
    for row in rows:
        if row["VerseId"]:
            book, address = row["VerseId"].rsplit(" ", 1)
            book = "Psalms" if book == "Psalm" else book
            ch, v = address.split(":")
        phrase = row[" BSB version "].strip()
        if not phrase or phrase in ("-", "vvv"):
            continue
        form = row["WLC / Nestle Base TR RP WH NE NA SBL"].strip()
        strong = row["Str Heb"] or row["Str Grk"]
        group = (form, ("H" if row["Str Heb"] else "G") + strong) if form and strong.isdecimal() else None
        for piece in re.split(r"(\[[^\]]*\])", phrase):
            # Supplied English words lack an independent original-language match.
            for text in word.findall(piece):
                verses[book,ch,v].append((text, None if piece.startswith("[") else group))

def write(name, value):
    (assets/name).write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

matched = 0
for book in books:
    groups, chapter_links = {}, {}
    for ch, passage in bible[book].items():
        for v, text in passage.items():
            matches = list(word.finditer(text))
            rows = verses.get((book,ch,v), [])
            if not rows or [m[0].casefold() for m in matches] != [w.casefold() for w,_ in rows]:
                continue
            spans = []
            for m, (_, group) in zip(matches,rows):
                if not group:
                    continue
                start,end=m.span()
                if not text.isascii() and any(ord(c)>65535 for c in text):
                    start=len(text[:start].encode("utf-16-le"))//2
                    end=len(text[:end].encode("utf-16-le"))//2
                spans.extend([start,end,groups.setdefault(group,len(groups))])
            if spans:
                chapter_links[ch+":"+v] = spans
                matched += 1
    write(f"words-bsb-{books.index(book)}.json", [[[list(group)] for group in groups],chapter_links])
build_concordance(assets,"bsb")
print(matched, "BSB verses with word links out of", sum(len(ch) for book in bible.values() for ch in book.values()))
