# Bible Reader for Android

Bible Reader is free to use and ad-free. I built it to help people read and study Scripture, and I’m sharing it so others can benefit from it. If you build on this work, I hope you’ll share it in the same spirit.

## Source snapshot

This checkout includes the Android source, build files, tests, content build tools, and the verified Berean Standard Bible text and headings. A clean checkout can build a debug APK, add Berean from the library, and read compatible Bible JSON imports. The remaining catalog texts, study data, and help media require their local content files while publisher provenance and redistribution are reviewed. See [Berean source and verification](docs/berean-source.md) for the exact publisher files and conversion steps.

## Using the reader

Install the app on an Android phone or tablet with Android 8 or newer and an updated Android System WebView. In builds with the catalog assets, open **Browse Bible library** to add the King James Version, the 73-book Catholic Public Domain Version, the Literal Standard Version, the Open Scriptures Hebrew Bible, the Berean Standard Bible, the World English Bible, the Literal Text (ULT), or the Simplified Text (UST) offline. The ULT and UST v92 editions each include 61 books. Both omit 1 and 2 Chronicles, Isaiah, Jeremiah, and Ezekiel. To import another edition, open **Import Bible**, select a JSON file from Downloads, confirm the edition name and choose **Save edition**. The app keeps a private copy.

Tap the reference to jump to a passage. Long-press a verse to copy, highlight, bookmark, share, select a range or open it in another edition. **Appearance** contains the scroll and page modes, type choices and night theme. Search results and translation previews retain a return point. A Greek or Hebrew source can be imported for verse-level study. The local collection’s parsed Greek New Testament includes Strong’s numbers that open dictionary entries offline. The source credits accompany the dictionary in the app. The app includes the parsed Textus Receptus for New Testament verse lookup. Long-press a verse, choose **Original language**, then tap a Greek word to see its definition. The manual number field also accepts identifiers such as G25 and H160.

Pinch within the passage to resize Scripture. Exact matches appear first. Nearby wording is enabled by default and can be switched off. **Include nearby wording** requires at least two meaningful terms in a short span and recognizes a limited set of wording variations. Search uses the current reading edition.

In the Berean Standard Bible (BSB), Literal Text (ULT), or Simplified Text (UST), tap a linked English word in the passage to see its Hebrew or Greek form, Strong’s definition and other biblical uses. Long-press a verse and choose **Original language** to explore the same links as underlined buttons. Other editions retain verse-level study. In **Browse available Bibles**, tap **Added** to hide a bundled or imported edition from the translation list on this device. Tap **Add** to restore it with its saved text and annotations. Word links and examples are available offline.

Highlights and bookmarks retain their original edition and reference. The reader uses verified one-to-one numbering maps for recognized editions, including Catholic and Hebrew chapter differences. Uncertain ranges remain available in **Saved passages** under their original references.

While importing into an existing library, continue reading or choose **Cancel**. When the file is ready, choose **Review import** to name it and save it. A synced reading suggestion has a **Stay here** button. During a study preview, using the passage picker keeps **Return to reading** available.

## Optional Google Drive setup

The offline reader and manual backups work immediately. To enable Drive for this build, register the Android app in a Google Cloud project you control, enable the Google Drive API, configure the OAuth consent audience and create an Android OAuth client with the following identifiers.

| Field | Value |
|---|---|
| Package name | `app.ivory.reader` |
| SHA-1 certificate fingerprint of your build | Get the fingerprint from `gradlew.bat :app:signingReport` or Play Console’s **App integrity** page for a Play-signed build. |
| Authorization scope | `https://www.googleapis.com/auth/drive.appdata` |

If the consent screen is in testing, add the reader’s Google account as a test user. Use **Reader menu → Backup and sync → Connect Google Drive** on both devices with the same account. The app verifies the Drive account before uploading. Device snapshots contain annotations and the reading reference. Imported translations and appearance preferences stay local. Keep the signing keystore for updates. A different signing certificate requires a matching OAuth registration.

[Google Android client registration](https://developers.google.com/android/guides/client-auth) · [Google Drive application data](https://developers.google.com/workspace/drive/api/guides/appdata)

## Build and check

Open this directory in Android Studio, or run `gradlew.bat :app:assembleDebug` with Android SDK 35 and JDK 17 or a compatible newer JDK. The debug build output is `app/build/outputs/apk/debug/app-debug.apk`.

Run `node --test tests/study.cjs` for the offline merge, data validation and search regression checks. Live Drive testing requires the registered OAuth client and a reader-authorized Google account on each device.

## License and content credits

The original Bible Reader app code and accompanying project documentation are available under the [MIT License](LICENSE). Third-party software and content retain their own terms. See the [edition catalog](app/src/main/assets/library-index.json), [study data credits](app/src/main/assets/study-credits.txt), [red-letter and section credits](app/src/main/assets/speech-credits.txt), and [dictionary notices](app/src/main/assets/lexicon-notices.txt) for their sources and license information.
