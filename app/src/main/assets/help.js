"use strict";

const helpTopics = [
  ["Start reading or go to a verse", [
    ["Add your first Bible", "On Your Bible library, tap Browse Bible library, then tap Add next to a Bible. It opens when it’s ready and is available offline."],
    ["Open a passage", "Tap the book and chapter at the top. Choose a book, a chapter, and a verse. Choose Open chapter to start at the beginning of that chapter."],
    ["Move through Scripture", "Scroll in Continuous scroll. In Page flip, swipe left or right or use the arrows at the bottom. Change modes under Reader menu → Appearance."],
  ]],
  ["Find a phrase or speak a reference", [
    ["Search Scripture", "Tap Search, enter a word or phrase, and run the search. Results come from the Bible you’re reading. Use Whole words only or turn off Include nearby wording to narrow your results."],
    ["Use your voice", "Tap Search → Voice. Say a reference such as ‘John chapter three verse sixteen,’ then tap the suggested passage. You can also speak a phrase and search for it."],
    ["Get back to your place", "Tap Return to reading after opening a search result. To make that passage your new reading place, choose Reader menu → Continue reading here."],
  ]],
  ["Save, annotate, or share a passage", [
    ["Open the verse options", "Touch and hold a verse. Choose Highlight, Bookmark, Copy, Share, or Add note. To include several verses, choose Extend selection and tap the last verse in the same chapter."],
    ["Write or dictate a note", "Choose Add note, type or tap Dictate note, then tap Save note. To edit it later, tap its note marker or touch and hold the verse and choose Margin notes."],
    ["Find and manage saved passages", "Open Reader menu → Saved passages. Filter by Highlights, Bookmarks, Margin notes, or book. To remove a highlight or bookmark, return to its verse options. To delete a note, open it for editing."],
  ]],
  ["Switch or compare translations", [
    ["Switch the Bible you’re reading", "Tap the edition name at the top and choose a Bible. To add one, choose Browse available Bibles. In that list, Added hides an edition from the picker and Add shows it again."],
    ["Import your own edition", "Tap the edition name → Import Bible… and choose a compatible Bible JSON file. Follow the review prompts to save the edition for offline reading."],
    ["Look at another wording", "Touch and hold a verse, then choose Translate for a temporary look at that passage in another Bible. Tap Return to reading to go back. With two or more Bibles added, use Reader menu → Compare translations to read both together. Tap Exit comparison when you’re done."],
  ]],
  ["Look up a Greek or Hebrew word", [
    ["Start with a verse", "Touch and hold a verse, then tap Original language. The built-in Hebrew and Greek sources are available offline. Add Open Scriptures Hebrew Bible from the library if you also want to read it as a translation."],
    ["Follow a linked word", "In BSB, ULT, and UST, you can tap English words where links are available. See the original word, its Strong’s definition, and other biblical uses. Choose More uses when available to explore further."],
    ["Look up a Strong’s number", "In Original language, enter a number such as G25 or H160 and tap Look up number. Linked word study and the dictionary are available offline."],
  ]],
  ["Change how the Bible looks", [
    ["Make text easier to read", "Pinch the Scripture text to resize it. Open Reader menu → Appearance for Text size, Typeface, Line spacing, Night mode, and Paper texture."],
    ["Choose a reading mode", "Under Appearance, choose Continuous scroll or Page flip. The reader keeps your verse when you change modes."],
    ["Show speech in red", "Use the two red-letter settings in Appearance for Jesus’ words and for God’s direct speech in the Old Testament. Which passages are marked depends on the edition. See About red lettering for details."],
  ]],
  ["Back up or sync my reading", [
    ["Keep a backup file", "Open Reader menu → Backup and sync → Export backup. To merge a backup into this device’s saved data, choose Restore backup and pick the exported JSON file."],
    ["Use Google Drive on two devices", "Under Backup and sync, tap Connect Google Drive on both devices and use the same account. If the app offers a reading place from another device, choose Resume at that passage or Stay here."],
    ["Know what carries over", "Backups and sync cover highlights, bookmarks, margin notes, and a saved reading reference. Add or import your Bibles separately on each device. Appearance and reading mode are set on each device."],
  ]],
];

const quickStart = [
  ["Go to a passage.", "Tap the book and chapter at the top."],
  ["Find words in Scripture.", "Tap Search. Type a phrase or tap Voice."],
  ["Open verse options.", "Touch and hold a verse to highlight, bookmark, add a note, copy, or share."],
  ["Switch Bibles.", "Tap the edition name at the top."],
  ["Make it easier to read.", "Pinch to resize the text, or open Appearance for reading modes and Night mode."],
];

function helpMenu() {
  dialog("Help", true);
  btn("Getting started", () => gettingStarted());
  for (const [title, sections] of helpTopics) {
    btn(title, () => {
      dialog(title, true);
      btn("Back to Help", helpMenu);
      const article = element("article", undefined, "help-article");
      for (const [heading, explanation] of sections) {
        article.append(element("h3", heading), element("p", explanation));
      }
      content.append(article);
      $("heading").focus();
    });
  }
  $("heading").focus();
}

function gettingStarted(firstStart = false) {
  dialog("Getting started", true);
  if (firstStart) {
    const actions = element("div", undefined, "sheet-actions");
    const start = btn("Start reading", () => {
      closeSheet();
      viewport.focus({ preventScroll: true });
    }, actions, "primary");
    btn("Show me around", () => gettingStarted(), actions);
    content.append(actions, element("p", "Touch and hold any verse for more options."),
      element("p", "Find this anytime under Reader menu → Help → Getting started.", "hint"));
    start.focus();
    return;
  }
  btn("Watch the demo", watchDemo);
  btn("Back to Help", helpMenu);
  const image = element("img", undefined, "help-reader");
  image.src = "help-reader.png";
  image.alt = "Reader toolbar with the book and chapter on the left and the Bible edition, Search, and Reader menu on the right.";
  const list = element("ul", undefined, "help-quick-start");
  for (const [label, instruction] of quickStart) {
    const item = element("li");
    item.append(element("strong", label), " " + instruction);
    list.append(item);
  }
  content.append(image, list);
  $("heading").focus();
}

let demoSource;
async function watchDemo() {
  dialog("Reading demo", true);
  const video = element("video", undefined, "help-demo");
  video.controls = true;
  video.playsInline = true;
  video.poster = "help-demo-poster.png";
  video.hidden = true;
  video.setAttribute("aria-label", "Bible Reader demo");
  const pause = () => video.pause();
  btn("Back to Getting started", () => {
    pause();
    sheet.removeEventListener("close", pause);
    gettingStarted();
  });
  const status = element("p", "Loading demo…", "hint");
  status.setAttribute("role", "status");
  const transcript = element("details", undefined, "help-article");
  transcript.append(element("summary", "Read the demo steps"));
  const steps = element("ol");
  for (const step of [
    "Tap the reference at the top. Choose John, chapter 3, verse 16.",
    "Touch and hold verse 16, tap Highlight, and choose a color.",
    "Open Reader menu → Saved passages, then tap the highlight to revisit it.",
    "Tap Search and look up ‘living water.’ Open a match, then tap Return to reading.",
  ]) steps.append(element("li", step));
  transcript.append(steps);
  content.append(status, video, transcript);
  $("heading").focus();
  sheet.addEventListener("close", pause, { once: true });
  const showPlaybackError = () => {
    status.hidden = false;
    status.textContent = "The video couldn’t play. The demo steps are below.";
    video.hidden = true;
  };
  video.onerror = showPlaybackError;
  try {
    // Loading the bundled clip as a blob lets WebView seek without HTTP range support.
    if (!demoSource) {
      demoSource = fetch("help-demo.mp4").then(async (response) => {
        if (!response.ok) throw Error("Unable to load the demo.");
        return URL.createObjectURL(await response.blob());
      });
    }
    const source = await demoSource;
    if (sheet.open && video.isConnected) {
      video.src = source;
      video.hidden = false;
      status.hidden = true;
    }
  } catch {
    demoSource = undefined;
    showPlaybackError();
  }
}
