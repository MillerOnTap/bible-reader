"""Stage KJV, WEB Classic, CPDV, and optionally LSV from pinned upstream files."""

import argparse
from collections import Counter
import hashlib
import html
import json
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from build_berean import compact_json, verified_input


CANON = """GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO
ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN
ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV""".split()
EBIBLE = {
    "kjv": ("eng-kjv2006", "d3481ff66341ab192314ed8380f62706b5929ec383f64560f9cb2660adb29a57",
            "079e779dde42448b5da4b05bf771b2943499ce8ccf60193eef215d739b1567e0"),
    "web": ("eng-web", "ecda8ab35c053b449e12fc8a083325eb98baf8cd1f64c3811d900018f1abf43a",
            "88308b1c50ec3a536175b29ca96e82602a1f2d7c8ce6aadeb9824a4464f4565c"),
    "lsv": ("englsv", "990d6f76d54b77f6116109dd3cc14f71f870bf05b8c8cbbff5e250de806389ab",
            "42c92a5b23afd014ab4aaef607c7579ea049926f568701412deeb73d4e86d3e3"),
}
VPL_CODES = dict(zip("JOH 3JO 2JO JOE EZE NAH SOL PHI 1JO JAM MAR".split(),
                     "JHN 3JN 2JN JOL EZK NAM SNG PHP 1JN JAS MRK".split()))
CPDV_INDEX = "4795b6701518636eca84d120ca08fe6270c38286c186d2bf55d3d046418048e3"
CPDV_BOOKS = "76a9e49c1b82efc39789e165337b5385d4a369068e46a9d2358705827e64d715"
CPDV_LINK = re.compile(r'href=["\']?((?:OT|NT)-(?!00)\d\d_[^"\'>\s]+\.htm)[^>]*>(.*?)</a>',
                       re.I | re.S)
CPDV_VERSE = re.compile(r"\{([1-9][0-9]*):([1-9][0-9]*)\}")


def on_one_line(text):
    return " ".join(text.split())


def reader_book_name(name):
    name = re.sub(r"^(First|Second|Third) ",
                  lambda match: {"First": "1", "Second": "2", "Third": "3"}[match[1]] + " ", name)
    return "Song of Solomon" if name == "Song of Songs" else name


def strip_tags(text):
    return html.unescape(re.sub(r"<[^>]*>", "", text))


def put_verse(bible, book, chapter, number, text):
    verses = bible.setdefault(book, {}).setdefault(chapter, {})
    if number in verses or not text:
        raise ValueError(f"Empty or duplicate verse at {book} {chapter}:{number}")
    verses[number] = text


def heading_text(node):
    parts = [node.text or ""]
    for child in node:
        if child.tag not in {"f", "x"}:
            parts.append(heading_text(child))
        parts.append(child.tail or "")
    return "".join(parts)


def read_ebible_book(node, name):
    verses, headings, blanks = {}, {}, set()
    address, parts = None, []
    chapter, titles = None, []

    def walk(element):
        nonlocal chapter, address, parts, titles
        tag = element.tag
        if tag == "c":
            chapter = element.get("id")
            titles = []
        elif address is None and (tag in {"d", "s", "ms"} or element.get("sfm") in {"s", "ms"}):
            title = on_one_line(heading_text(element))
            if title:
                titles.append(title)
        elif tag == "v":
            code, source_chapter, number = element.get("bcv").split(".")
            if address or code != node.get("id") or source_chapter != chapter or not number.isdecimal():
                raise ValueError(f"Unexpected verse start in {name}: {element.attrib}")
            address, parts = (chapter, number), []
        elif tag == "ve":
            if not address:
                raise ValueError(f"Unmatched verse end in {name}")
            chapter_id, number = address
            text = on_one_line("".join(parts))
            if text:
                put_verse(verses, name, chapter_id, number, text)
                if titles:
                    headings["/".join((name, chapter_id, number))] = {
                        "title": " · ".join(titles), "references": [],
                    }
                    titles = []
            else:
                blanks.add((name, chapter_id, number))
            address = None
        elif tag not in {"f", "x", "fig"}:
            if address and element.text:
                parts.append(element.text)
            for child in element:
                walk(child)
                if address and child.tail:
                    parts.append(child.tail)

    walk(node)
    if address:
        raise ValueError(f"Unterminated verse in {name}: {address}")
    return verses[name], headings, blanks


def read_ebible(folder, edition):
    source, usfx_hash, vpl_hash = EBIBLE[edition]
    usfx = folder / f"{source}_usfx.zip"
    vpl = folder / f"{source}_vpl.zip"
    verified_input(usfx, usfx_hash)
    verified_input(vpl, vpl_hash)
    with ZipFile(usfx) as archive:
        metadata = ET.fromstring(archive.read(f"{source}metadata.xml"))
        root = ET.fromstring(archive.read(f"{source}_usfx.xml"))
    names = {node.get("code"): reader_book_name(node.findtext("short"))
             for node in metadata.findall("bookNames/book") if node.get("code") in CANON}
    books = {node.get("id"): node for node in root.findall("book")}
    bible, headings, blanks = {}, {}, set()
    for code in CANON:
        name = names[code]
        bible[name], section, book_blanks = read_ebible_book(books[code], name)
        headings.update(section)
        blanks.update(book_blanks)

    with ZipFile(vpl) as archive:
        verse_list = ET.fromstring(archive.read(f"{source}_vpl.xml"))
    comparison = {}
    for node in verse_list.findall("v"):
        code = VPL_CODES.get(node.get("b"), node.get("b"))
        if code in CANON:
            key = names[code], node.get("c"), node.get("v")
            if key in comparison:
                raise ValueError(f"Duplicate eBible verse-per-line address: {key}")
            comparison[key] = on_one_line(node.text or "")
    actual = flat(bible)
    if actual.keys() | blanks != comparison.keys() or any(comparison[key] for key in blanks):
        raise ValueError(f"{source}: USFX and verse-per-line addresses differ")
    # The publisher's verse-per-line export merges some separate Psalm titles into the verse.
    differences = {}
    for key, text in actual.items():
        reference = comparison[key]
        heading = headings.get("/".join(key), {}).get("title", "")
        if edition == "lsv":
            # USFX preserves the publisher's supplied-word brackets. VPL removes them.
            text = on_one_line(text.replace("[", "").replace("]", ""))
        if text != reference and not any(f"{title} {text}" == reference for title in heading.split(" · ")):
            differences["/".join(key)] = {"usfx": text, "vpl": reference}
    return bible, headings, differences, blanks


def read_cpdv(folder):
    index = folder / "cpdv-index.htm"
    verified_input(index, CPDV_INDEX)
    books = {}
    for filename, name in CPDV_LINK.findall(index.read_text(encoding="utf-8")):
        books.setdefault(filename.split("_", 1)[0], (filename, on_one_line(strip_tags(name))))
    if len(books) != 73:
        raise ValueError(f"Expected 73 publisher books, found {len(books)}")
    fingerprint = hashlib.sha256()
    for filename in sorted(name for name, _ in books.values()):
        raw = (folder / "cpdv-books" / filename).read_bytes()
        fingerprint.update(filename.encode("ascii") + b"\0" + hashlib.sha256(raw).digest())
    if fingerprint.hexdigest() != CPDV_BOOKS:
        raise ValueError("CPDV book pages do not match the pinned publisher snapshot")
    bible = {}
    aliases = {"Song of Songs": "Song of Solomon", "Acts of the Apostles": "Acts"}
    for filename, name in books.values():
        path = folder / "cpdv-books" / filename
        raw = path.read_text(encoding="cp1252")
        count = 0
        for row in re.split(r"<br\b[^>]*>", raw, flags=re.I):
            row = row.lstrip()
            address = CPDV_VERSE.match(row)
            if address:
                chapter, number = address.groups()
                text = on_one_line(strip_tags(row[address.end():]))
                put_verse(bible, aliases.get(name, name), chapter, number, text)
                count += 1
        if count != len(CPDV_VERSE.findall(raw)):
            raise ValueError(f"Unparsed verse markers in {filename}")
    return bible


def flat(bible):
    return {(book, chapter, verse): text for book, chapters in bible.items()
            for chapter, verses in chapters.items() for verse, text in verses.items()}


def compare(old, new):
    before, after = flat(old), flat(new)
    common = before.keys() & after.keys()
    added = sorted(after.keys() - before.keys())
    removed = sorted(before.keys() - after.keys())
    return {"oldVerses": len(before), "newVerses": len(after),
            "sharedAddressesWithDifferentText": sum(before[key] != after[key] for key in common),
            "addedByBook": dict(Counter(book for book, _, _ in added)),
            "removedByBook": dict(Counter(book for book, _, _ in removed)),
            "addedAddresses": ["/".join(key) for key in added],
            "removedAddresses": ["/".join(key) for key in removed]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--compare", type=Path, help="Directory containing the existing library JSON files")
    parser.add_argument("--include-lsv", action="store_true", help="Also stage the CC BY-SA 4.0 LSV edition")
    args = parser.parse_args()

    editions = {key: read_ebible(args.sources, key) for key in ("kjv", "web")}
    editions["cpdv"] = read_cpdv(args.sources), {}, {}, set()
    if args.include_lsv:
        editions["lsv"] = read_ebible(args.sources, "lsv")
    args.output.mkdir(parents=True, exist_ok=True)
    summary = {}
    for key, (bible, headings, format_differences, blanks) in editions.items():
        data = compact_json(bible)
        digest = hashlib.sha256(data).hexdigest()
        (args.output / f"library-{key}.json").write_bytes(data)
        if headings:
            (args.output / f"publisher-headings-{key}.json").write_bytes(compact_json({digest: headings}))
        report = {"books": len(bible), "verses": len(flat(bible)), "sha256": digest,
                  "blankAddresses": ["/".join(key) for key in sorted(blanks)],
                  "publisherHeadings": len(headings), "ebibleFormatDifferences": format_differences}
        if args.compare:
            prior = json.loads((args.compare / f"library-{key}.json").read_bytes())
            report["comparisonToBundledEdition"] = compare(prior, bible)
        summary[key] = report
        print(f"{key.upper()}: {report['books']} books, {report['verses']:,} verses; SHA-256 {digest}")
    (args.output / "source-comparison.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
