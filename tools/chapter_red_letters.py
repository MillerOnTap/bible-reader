"""Enrich an existing English scraper edition with section headings and NT red letters from Bible Hub chapters.

python chapter_red_letters.py "BEREAN STANDARD BIBLE.json" --output "BSB marked.json"
Use --book Luke --chapter 5 for a single-chapter run. Downloaded chapters are cached.
"""
import argparse
import json
import re
import time
from pathlib import Path
from urllib.parse import urlsplit

import requests
from bs4 import BeautifulSoup, Comment, NavigableString

NT = ("Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|"
      "Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|"
      "2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|"
      "Jude|Revelation").split("|")
WORD = re.compile(r"[^\W_]+")
HERE = Path(__file__).resolve().parent


def marked_verses(html, slug, chapter):
    # NASB includes unclosed Strong's-number milestones between words.
    html = re.sub(rb"</?M[GH]\d+[^<>]*>", b"", html, flags=re.I)
    soup = BeautifulSoup(html, "html5lib")
    result, headings = {}, {}
    verse = None
    heading = None
    def walk(node, red=False):
        nonlocal verse, heading
        if isinstance(node, Comment):
            return
        if isinstance(node, NavigableString):
            if verse:
                result[verse].append((str(node), red))
            return
        classes = node.get("class", [])
        if set(classes) & {"cross", "cross_ref", "r"}:
            if heading:
                heading["references"].extend(p.get_text(" ", strip=True) for p in node.select("a, ref"))
            return
        if set(classes) & {"mainfootnotes", "mainfootnoteshdg", "footnotesbot"}:
            return
        if set(classes) & {"hdg","heading","sectionhead","s"}:
            references = []
            for cross in node.select(".cross, .cross_ref, .r"):
                references.extend(p.get_text(" ", strip=True) for p in cross.select("a, ref"))
                cross.decompose()
            heading = dict(title=node.get_text(" ", strip=True), references=references)
            verse = None
            return
        if "reftext" in classes:
            link = node.find("a", href=True)
            match = link and re.fullmatch(r"/"+re.escape(slug)+"/"+str(chapter)+r"-(\d+)\.htm", urlsplit(link["href"]).path)
            if not match and not link:
                match = re.fullmatch(r"[A-Za-z0-9]+\."+str(chapter)+r"\.(\d+)(?:-[A-Za-z0-9.]+)?",node.get("id",""),re.I)
            verse = match[1] if match else None
            if verse:
                result.setdefault(verse, [])
                if heading:
                    headings[verse] = heading
                    heading = None
            return
        if node.name in ("sup", "script", "style") or node.get("href", "").startswith("#"):
            return
        if verse and node.name in ("p","br"):
            result[verse].append((" ", False))
        for child in node.children:
            walk(child, red or bool(set(classes) & {"red","woc","wj"}))
    container = soup.select_one(".chap") or soup.select_one("#leftbox .padleft")
    if container:
        for child in container.children:
            if not isinstance(child, NavigableString) and child.get("id") in {"fnlink", "botbox"}:
                break
            walk(child)
    return result, headings


def ranges(chunks, text):
    source = "".join(s for s, red in chunks)
    flags = [red for s, red in chunks for _ in s]
    original, saved = list(WORD.finditer(source)), list(WORD.finditer(text))
    if not original or [w[0].casefold() for w in original] != [w[0].casefold() for w in saved]:
        return None
    spans = []
    active = False
    for src, dest in zip(original, saved):
        red = flags[src.start()]
        if red:
            if active:
                spans[-1] = dest.end()
            else:
                spans.extend([dest.start(), dest.end()])
        active = red
    return [len(text[:i].encode("utf-16-le")) // 2 for i in spans]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("edition", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--book")
    parser.add_argument("--slug", help="Bible Hub edition code, e.g. bsb")
    parser.add_argument("--chapter", type=int)
    parser.add_argument("--cache", type=Path, default=HERE/"chapter_cache")
    args = parser.parse_args()
    if args.output.resolve() == args.edition.resolve() or args.output.exists():
        parser.error("Choose a new output file to preserve existing editions.")
    if args.chapter and not args.book:
        parser.error("--chapter requires --book")
    data = json.loads(args.edition.read_text(encoding="utf-8-sig"))
    slug = args.slug
    if not slug:
        first = HERE/"html_cache"/"Luke"/"5-36.htm"
        links = BeautifulSoup(first.read_bytes(), "html5lib").select(".versiontext a[href]")
        link = next((a["href"] for a in links if a.get_text(strip=True).casefold()==args.edition.stem.casefold()), "")
        match = re.fullmatch(r"/([a-z0-9_]+)/luke/5\.htm", link)
        if not match:
            parser.error("Supply --slug for the edition's chapter pages")
        slug = match[1]
    if not re.fullmatch(r"[a-z0-9_]+", slug):
        parser.error("Invalid edition slug")
    annotations, titles = {}, {}
    matched = missed = pages = marked = 0
    session = requests.Session()
    for book in ([args.book] if args.book else data):
        if book not in data:
            continue
        for ch, verses in data[book].items():
            if args.chapter and ch != str(args.chapter):
                continue
            book_slug = "songs" if book == "Song of Solomon" else book.lower().replace(" ", "_")
            href = f"/{slug}/{book_slug}/{int(ch)}.htm"
            cache = args.cache / href.lstrip("/")
            if not cache.exists():
                response = session.get("https://biblehub.com"+href, timeout=30)
                response.raise_for_status()
                cache.parent.mkdir(parents=True, exist_ok=True)
                tmp = cache.with_suffix(".tmp")
                tmp.write_bytes(response.content)
                tmp.replace(cache)
                time.sleep(1)
            source, headings = marked_verses(cache.read_bytes(), book_slug, ch)
            if not source:
                raise ValueError(f"No verses recognized at {href}")
            pages += 1
            for v, text in verses.items():
                spans = ranges(source.get(v, []), text)
                if spans is None:
                    missed += 1
                else:
                    matched += 1
                    if spans and book in NT:
                        annotations[book,ch,v] = spans
                        marked += 1
                if v in headings and v in source:
                    titles[book,ch,v] = headings[v]
    if not pages:
        parser.error("No matching chapter in input")
    rows = []
    for book, chapters in data.items():
        for ch, verses in chapters.items():
            for v, text in verses.items():
                row = dict(book_name=book, chapter=ch, verse=v, text=text)
                if (book,ch,v) in titles:
                    section = titles[book,ch,v]
                    row["heading"] = section["title"]
                    if section["references"]:
                        row["headingReferences"] = section["references"]
                if (book,ch,v) in annotations:
                    row["wordsOfJesus"] = annotations[book,ch,v]
                rows.append(row)
    with args.output.open("x", encoding="utf-8") as f:
        json.dump(dict(metadata=dict(name=args.edition.stem), verses=rows), f, ensure_ascii=False, separators=(",",":"))
    print(f"{pages} chapters, {matched} verses matched, {len(titles)} headings, {marked} with red words, {missed} unmatched.")

if __name__ == "__main__":
    main()
