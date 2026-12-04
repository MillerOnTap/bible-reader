"""Build Bible Reader's Berean text and headings from the publisher's files."""

import argparse
import hashlib
import json
import re
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile


TEXT_SHA256 = "2ac3af1de52d4e68261cba91d85c320b7eadc6560e830d99e591767b8ff5ca96"
USX_SHA256 = "f4074b1265199498114678517ae413b987d185ae4d811fa86976f5fbdbaa96fc"
# The publisher download URL is mutable. Review a new printing before updating the pins.
VERSE_ADDRESS = re.compile(r"(.+) ([1-9][0-9]*):([1-9][0-9]*)")
HEADING_STYLES = {"ms", "ms1", "s1", "s2", "s3", "s4", "d"}


def book_name(name):
    return "Psalms" if name == "Psalm" else name


def read_text(source):
    bible, blanks = {}, set()
    lines = source.read_text(encoding="utf-8-sig").split("\n")
    start = lines.index("Verse\tBerean Standard Bible") + 1
    seen = set()
    for line in lines[start:]:
        if not line:
            continue
        address, verse = line.split("\t", 1)
        match = VERSE_ADDRESS.fullmatch(address)
        if not match or "\t" in verse:
            raise ValueError(f"Unexpected verse row at {address!r}")
        book, chapter, number = match.groups()
        key = book_name(book), chapter, number
        if key in seen:
            raise ValueError(f"Duplicate verse at {address}")
        seen.add(key)
        if verse:
            bible.setdefault(key[0], {}).setdefault(chapter, {})[number] = verse
        else:
            blanks.add(key)
    return bible, blanks


def read_usx(source, bible):
    headings, verses, books = {}, set(), set()
    with ZipFile(source) as archive:
        for path in archive.namelist():
            if not path.endswith(".usx"):
                continue
            root = ElementTree.fromstring(archive.read(path))
            book = book_name(root.findtext('para[@style="toc2"]'))
            if book in books or book not in bible:
                raise ValueError(f"Unexpected book in {path}: {book!r}")
            books.add(book)
            chapter, titles, references = None, [], []
            for node in root:
                if node.tag == "chapter":
                    chapter = node.get("number")
                    titles, references = [], []
                    continue
                style = node.get("style")
                starts = [verse.get("number") for verse in node.iter("verse") if verse.get("number")]
                if style in HEADING_STYLES and not starts:
                    for note in node.iter("note"):
                        note.text = None
                        del note[:]
                    title = " ".join("".join(node.itertext()).split())
                    if title:
                        titles.append(title)
                elif style == "r":
                    references.extend("".join(ref.itertext()).strip() for ref in node.iter("ref"))
                for number in starts:
                    key = book, chapter, number
                    if key in verses:
                        raise ValueError(f"Duplicate USX verse at {key}")
                    verses.add(key)
                    if titles:
                        headings["/".join(key)] = {
                            "title": " · ".join(dict.fromkeys(titles)),
                            "references": list(dict.fromkeys(references)),
                        }
                        titles, references = [], []
    return headings, verses


def compact_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def verified_input(path, digest):
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"{path.name} does not match the pinned publisher download")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("text", type=Path, help="Pinned publisher bsb.txt")
    parser.add_argument("usx", type=Path, help="Pinned publisher bsb_usx.zip")
    parser.add_argument("output", type=Path, help="Directory for the two generated JSON files")
    args = parser.parse_args()
    verified_input(args.text, TEXT_SHA256)
    verified_input(args.usx, USX_SHA256)

    bible, blanks = read_text(args.text)
    headings, usx_verses = read_usx(args.usx, bible)
    text_verses = {(book, chapter, verse) for book, chapters in bible.items()
                   for chapter, verses in chapters.items() for verse in verses}
    if usx_verses != text_verses:
        raise ValueError(f"Text and USX verse addresses disagree: "
                         f"{len(text_verses - usx_verses)} text-only, "
                         f"{len(usx_verses - text_verses)} USX-only")

    text_asset = compact_json(bible)
    digest = hashlib.sha256(text_asset).hexdigest()
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "library-bsb.json").write_bytes(text_asset)
    (args.output / "berean-headings.json").write_bytes(compact_json({digest: headings}))
    print(f"Berean Standard Bible: {len(bible)} books, {len(text_verses):,} verses, "
          f"{len(blanks)} blank placeholders omitted, {len(headings):,} heading entries")
    print(f"Edition SHA-256: {digest}")


if __name__ == "__main__":
    main()
