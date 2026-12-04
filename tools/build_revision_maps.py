"""Generate conservative verse maps between copies of the same translation."""

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re

from build_berean import compact_json


def verses(chapters):
    return {(int(chapter), int(verse)): tuple(re.findall(r"[^\W_]+", text.casefold()))
            for chapter, items in sorted(chapters.items(), key=lambda item: int(item[0]))
            for verse, text in sorted(items.items(), key=lambda item: int(item[0]))}


def by_words(passages):
    addresses = defaultdict(list)
    for reference, words in passages.items():
        if words:
            addresses[words].append(reference)
    return addresses


def align_book(before, after):
    old_words, new_words = by_words(before), by_words(after)
    anchors = {}
    for words, sources in old_words.items():
        targets = new_words.get(words, [])
        if len(sources) == len(targets) == 1:
            source, target = sources[0], targets[0]
            if source == target or len(words) >= 6:
                anchors[source] = target

    # A repeated verse can stay at the same address when an adjacent matched verse
    # establishes the location. A repeated verse never moves based on text alone.
    mapped = dict(anchors)
    old_order, new_order = list(before), list(after)
    new_indices = {reference: i for i, reference in enumerate(new_order)}
    for i, address in enumerate(old_order):
        j = new_indices.get(address)
        if address in anchors or j is None or not before[address] or before[address] != after[address]:
            continue
        if any(0 <= i + step < len(old_order) and 0 <= j + step < len(new_order)
               and anchors.get(old_order[i + step]) == new_order[j + step] for step in (-1, 1)):
            mapped[address] = address
    return mapped


def pack_books(books, runs, indices):
    result = {}
    for book, mappings in books.items():
        chapters = defaultdict(list)
        for (ch, verse), (target_ch, target_verse) in sorted(mappings.items()):
            spans = chapters[ch]
            if spans:
                start, end, dest_ch, dest_start = spans[-1]
                if end + 1 == verse and dest_ch == target_ch and dest_start + verse - start == target_verse:
                    spans[-1] = (start, verse, dest_ch, dest_start)
                    continue
            spans.append((verse, verse, target_ch, target_verse))
        result[book] = {}
        for ch, spans in chapters.items():
            key = tuple(spans)
            if key not in indices:
                indices[key] = len(runs)
                runs.append(key)
            result[book][ch] = indices[key]
    return result


def read_bible(path):
    text = json.loads(path.read_text(encoding="utf-8-sig"))
    return text, hashlib.sha256(compact_json(text)).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path, help="Directory of currently bundled Bible JSON files")
    parser.add_argument("updated", type=Path, help="Directory of staged publisher Bible JSON files")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    runs, indices, revisions = [], {}, {}
    for key in ("kjv", "web", "cpdv", "lsv"):
        name = f"library-{key}.json"
        before, old_hash = read_bible(args.previous / name)
        after, new_hash = read_bible(args.updated / name)
        if old_hash == new_hash:
            raise ValueError(f"{name} already has the same edition hash")
        matches = {}
        for book, chapters in before.items():
            if book not in after:
                continue
            old, new = verses(chapters), verses(after[book])
            mapping = align_book(old, new)
            if key in ("kjv", "lsv"):
                # These specific revisions retain their old verse numbering.
                # Verify every old address exists and text anchors show no moves.
                if not old.keys() <= new.keys() or any(source != target for source, target in mapping.items()):
                    raise ValueError(f"Unexpected numbering change in {name}, {book}")
                mapping = {address: address for address in old}
            matches[book] = mapping
        reverse = {book: {target: source for source, target in mappings.items()}
                   for book, mappings in matches.items()}
        if any(len(matches[book]) != len(mapping) for book, mapping in reverse.items()):
            raise ValueError(f"Non-unique mapping in {name}")
        revisions.setdefault(old_hash, {})[new_hash] = pack_books(matches, runs, indices)
        revisions.setdefault(new_hash, {})[old_hash] = pack_books(reverse, runs, indices)
        count = sum(map(len, matches.values()))
        total = sum(len(items) for book in before.values() for items in book.values())
        moved = sum(source != target for mapping in matches.values() for source, target in mapping.items())
        print(f"{key.upper()}: {count:,} of {total:,} old verses matched, {moved:,} moved, {total-count:,} unresolved")
    args.output.write_bytes(compact_json({"runs": runs, "editions": revisions}))


if __name__ == "__main__":
    main()
