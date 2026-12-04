# Publisher-source verification for the Bible catalog

The following files were checked on December 4, 2026. The converted editions are bundled in `app/src/main/assets/`. The reader keeps editions already installed on a device. Readers can add the current edition from **Browse available Bibles**. See the [Berean verification](berean-source.md) for the eighth edition.

| Edition | Upstream source | Candidate |
|---|---|---|
| King James Version | The 1769-standardized eBible/CrossWire edition `eng-kjv2006`. The distributor lists its update as November 15, 2026. [Edition and downloads](https://ebible.org/find/details.php?id=eng-kjv2006) | 66 books and 31,102 verses. Verse addresses match the previous app edition. UK app distribution requires a separate permissions review. [Cambridge permissions](https://www.cambridge.org/sites/default/files/media/documents/Bibles%20Request%20Form%20-%20Permissions.pdf) |
| World English Bible Classic | The official U.S. Classic edition `eng-web`, which uses *Yahweh*. The edition page lists November 13, 2026. The app candidate selects the 66 books already in our catalog. [Official edition and downloads](https://ebible.org/find/details.php?id=eng-web) | 66 books and 31,098 verses. Three addresses are added and three are removed, all in Romans. The source has five blank verse positions, which the candidate leaves out. |
| Catholic Public Domain Version | Ronald L. Conte Jr.’s 2009 Original Edition as currently published on SacredBible.org. The candidate is converted directly from the 73 live book pages. [Translator’s edition](https://www.sacredbible.org/catholic/) | 73 books and 35,827 verses. The comparison found 82 addresses added and 72 removed relative to the app’s earlier conversion. Most of the changes are in Esther. |
| Open Scriptures Hebrew Bible | The Open Scriptures repository still points to `db6c5c9b46b8f39346f10915ddb1a70dcd429901`. The downloaded archive matches the archive used for the current conversion byte-for-byte. The WLC text is public domain and the Open Scriptures annotations have their own CC BY 4.0 terms. [Open Scriptures source](https://github.com/openscriptures/morphhb/tree/db6c5c9b46b8f39346f10915ddb1a70dcd429901) | 39 books and 23,213 verses. Every OSIS verse address matches the current app JSON. The staged file is the existing conversion. |
| Literal Standard Version | Covenant Press directs readers to eBible for digital downloads. The `englsv` edition is dated October 30, 2026 and is distributed under CC BY-SA 4.0. [Publisher download page](https://www.lsvbible.com/get-the-lsv) · [eBible edition and downloads](https://ebible.org/find/show.php?id=englsv) | 66 books and 31,104 verses. The app candidate adds 3 John 1:15 and Revelation 12:18. Every previous verse address is still present. The USFX and verse-per-line exports agree after accounting for the publisher’s supplied-word brackets, which the candidate preserves. |
| Literal Text (ULT) | unfoldingWord v92, the latest stable Door43 release checked December 4, 2026. CC BY-SA 4.0. [Publisher releases](https://git.door43.org/unfoldingWord/en_ult/releases) | 61 books and 25,410 verses. All verse text matches the existing conversion. Verified word links cover 25,408 verses. |
| Simplified Text (UST) | unfoldingWord v92, the latest stable Door43 release checked December 4, 2026. CC BY-SA 4.0. [Publisher releases](https://git.door43.org/unfoldingWord/en_ust/releases) | 61 books and 25,320 verses. All verse text matches the existing conversion. Verified word links cover 25,318 verses. The release USFM and the publisher’s reading PDF both show the joined wording `HeonceHe` in 2 Samuel 23:8. [Publisher PDF](https://git.door43.org/unfoldingWord/en_ust/releases/download/v92/en_ust_10-2SA_v92_A4.pdf) |

## Reproducing the candidates

Keep the original downloads alongside the generated files. The converter checks their SHA-256 pins in [build_public_domain.py](../tools/build_public_domain.py) before using them. From the eBible edition pages, download the `*_usfx.zip` and `*_vpl.zip` archives for each edition. Save the [CPDV book index](https://www.sacredbible.org/catholic/) as `cpdv-index.htm` and its numbered book pages under `cpdv-books/` using the original filenames. Use the main Song of Songs link, `OT-24_Song2.htm`.

```text
python tools/build_public_domain.py SOURCE_DIR OUTPUT_DIR --compare PREVIOUS_ASSETS --include-lsv
```

The converter reads verse text from eBible’s USFX, keeps the publisher headings and Psalm titles separate, and checks all verse addresses against the publisher’s verse-per-line XML. Collapsing layout whitespace and accounting for Psalm titles leaves one presentation difference each for KJV and WEB. The KJV USFX brackets “but” in 1 John 2:23. The WEB USFX differs in the spacing around “Selah” at Psalm 68:32. The candidates follow the USFX. The CPDV converter checks that all numbered markers from the live book pages appear in the output, preserving the translator’s numbering and skipping unnumbered material such as prefaces.

The generated `source-comparison.json` records the exact addresses added and removed, and counts exact string changes at addresses present in both versions. Those counts include punctuation and formatting differences.

## Verifying unfoldingWord v92

Save the [ULT v92 tag archive](https://git.door43.org/unfoldingWord/en_ult/archive/v92.zip) as `ult-src.zip` and the [UST v92 tag archive](https://git.door43.org/unfoldingWord/en_ust/archive/v92.zip) as `ust-src.zip`. The downloaded archive SHA-256 values are `07151aafda1e40c372934c482411d3b9fc745935d30ebd587124227ff0a2473e` and `1946ae720f4e82a734cbb5d773128b010aece8f95b113c43eba89acba29cc487`, respectively. The USFM, manifest and license files inside each archive match those used for the current app conversion.

Copy `library-kjv.json`, `library-ult.json`, `library-ust.json` and `verse-maps.json` from the existing app assets into a scratch directory. The KJV file supplies the canonical book order for the word-link file names.

```text
python tools/build_word_links.py SOURCE_DIR --assets SCRATCH_DIR
```

The verifier checks every verse address and its text, including verses with malformed alignment markers. It rebuilds the alignment data and the index of other uses. Both sets of files match the app byte for byte. ULT omits word links for 2 Samuel 23:8 and Nehemiah 2:13. UST omits word links for 2 Samuel 23:8 and Psalms 21:4. These verses remain in the text.

## Headings and saved-passage mappings

The reader uses native headings from KJV and WEB USFX and ULT and UST USFM. At other addresses, Berean headings and related passages appear when the verified verse mapping supplies an address in the reading edition. Regenerate the native heading file with `python tools/source_sections.py OUTPUT_DIR SOURCE_DIR` after converting the catalog editions. The converter uses the Python `requests` and `beautifulsoup4` packages.

The reader continues to use the existing Paratext mappings across translations. `revision-maps.json` links the exact old and new hashes for KJV, LSV, WEB and CPDV. The reader uses these mappings for switching revisions, opening a saved passage or reading position, and displaying a comparison. The original references stay in saved records.

```text
python tools/build_revision_maps.py PREVIOUS_ASSETS app/src/main/assets app/src/main/assets/revision-maps.json
```

All previous KJV and LSV verse addresses are retained, and the converter checks that their matching text anchors have stayed in place. For WEB and CPDV, a moved verse requires a unique normalized word match in both editions and at least six words. A repeated verse can map at its original address when an adjacent verified verse confirms the location. A saved range is projected only if all its verses map to a continuous range in one target chapter. The table covers 30,735 of 31,098 old WEB verses and 35,740 of 35,817 old CPDV verses. Unresolved entries retain their source references. For example, WEB Romans 16:25–27 maps to Romans 14:24–26, and CPDV Esther 1:1 maps to Esther 3:1.
