# Berean Standard Bible source and verification

Bible Reader uses the publisher’s third-printing Berean Standard Bible. Its verse text comes from the official tab-separated text file. Section headings and related-passage references come from the official USX archive. Berean dedicates its downloadable material to the public domain under CC0 1.0. [Publisher downloads](https://berean.bible/downloads.htm) · [Berean terms](https://berean.bible/terms.htm) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)

| Publisher download | SHA-256 |
|---|---|
| [bsb.txt](https://bereanbible.com/bsb.txt) | `2ac3af1de52d4e68261cba91d85c320b7eadc6560e830d99e591767b8ff5ca96` |
| [bsb_usx.zip](https://bereanbible.com/bsb_usx.zip) | `f4074b1265199498114678517ae413b987d185ae4d811fa86976f5fbdbaa96fc` |

To reproduce the assets, download those files and run the following from the repository root with Python 3. The converter checks both checksums before reading the source.

```text
python tools/build_berean.py bsb.txt bsb_usx.zip app/src/main/assets
```

The conversion preserves the verse strings from the publisher’s text file, uses the reader’s `Psalms` book name, and omits 16 blank verse-number placeholders from the text file. It checks that the resulting verse addresses exactly match the USX archive. The output has 31,086 verses across 66 books and 3,086 section heading entries. The verse JSON is byte-for-byte identical to the Berean edition previously bundled with Bible Reader. Its edition hash stays the same for saved passages and existing word links.

The headings and references live in `berean-headings.json`, separate from the verse text. Bible Reader loads them from that file for Berean. It is also the source to use when matching Berean headings to other editions. Those matches need verified verse-number mappings and should keep the original edition’s own headings where available.
