"""Index distinct verses by Strong's number, using the reader's verified word spans."""
import json
from pathlib import Path


def build_concordance(assets, edition):
    books = json.loads((assets / "verse-maps.json").read_bytes())["books"]
    index = {}
    for number, book in enumerate(books):
        path = assets / f"words-{edition}-{number}.json"
        if not path.exists():
            continue
        groups, verses = json.loads(path.read_bytes())
        addresses = sorted(tuple(map(int, key.split(":"))) for key in verses)
        for chapter, verse in addresses:
            spans = verses[f"{chapter}:{verse}"]
            identifiers = {strong for group in spans[2::3] for _, strong in groups[group]}
            for strong in sorted(identifiers):
                index.setdefault(strong, {}).setdefault(book, []).append(chapter * 1000 + verse)
    (assets / f"words-{edition}-examples.json").write_text(
        json.dumps(index, separators=(",", ":")), encoding="utf-8"
    )


if __name__ == "__main__":
    assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
    for edition in ("bsb", "ult", "ust"):
        build_concordance(assets, edition)
