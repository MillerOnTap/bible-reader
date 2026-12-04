"""Verify cached chapter annotations against each installed edition, one book at a time."""
import json
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from cache_chapters import ROOT, CACHE, inputs, book_slug
from chapter_red_letters import marked_verses, ranges, NT

BUILD = ROOT/".android-tools/verified-chapters"
def process(job):
    slug, book, chapters = job
    dest = BUILD/slug/(book+".json")
    if dest.exists():
        old=json.loads(dest.read_bytes())
        if not old["unavailable"]:
            return
    headings, speech, missing = {}, {}, []
    counts = Counter()
    for ch, verses in chapters.items():
        cache = CACHE/slug/book_slug(book)/(ch+".htm")
        if not cache.exists():
            missing.append(ch)
            continue
        source, titles = marked_verses(cache.read_bytes(), book_slug(book), ch)
        if not source:
            missing.append(ch)
            continue
        counts["chapters"] += 1
        for v, text in verses.items():
            key = "/".join((book,ch,v))
            spans = ranges(source.get(v,[]),text)
            if spans is None:
                counts["unmatched"] += 1
            else:
                counts["matched"] += 1
                if book in NT and spans:
                    speech[key] = spans
            # A heading must anchor to this edition's verse. Exact word sequence
            # also protects against differing Psalm and Catholic verse numbering.
            if v in titles and spans is not None:
                headings[key] = titles[v]
    dest.parent.mkdir(parents=True,exist_ok=True)
    tmp=dest.with_suffix(".tmp")
    tmp.write_text(json.dumps(dict(headings=headings,speech=speech,counts=counts,unavailable=missing),ensure_ascii=False),encoding="utf-8")
    tmp.replace(dest)

def books():
    for slug,path in inputs():
        for book, chapters in json.loads(path.read_text(encoding="utf-8-sig")).items():
            yield slug,book,chapters
if __name__ == "__main__":
    with ProcessPoolExecutor(max_workers=10) as pool:
        for i,_ in enumerate(pool.map(process,books()),1):
            if i%50==0:print(i,"books processed",flush=True)
