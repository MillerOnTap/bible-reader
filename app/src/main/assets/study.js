"use strict";
let dictionaryData,
  sourceName = read("source-name", "");
let greekSource, hebrewSource;
let lastWordBook;
let lastConcordance, wordUsePage;
async function concordance(edition) {
  if (lastConcordance?.edition !== edition) {
    const response = await fetch("words-" + edition + "-examples.json");
    if (!response.ok) throw Error("Could not open the offline word index.");
    lastConcordance = {edition, data:await response.json()};
  }
  return lastConcordance.data;
}
function useReference(origin, book, address) {
  return {edition:origin.edition, hash:origin.hash, book,
    ch:String(Math.floor(address / 1000)), v:String(address % 1000)};
}
function useBooks(study) {
  dialog("Word uses · " + study.id);
  content.append(element("p", "Verses linked to " + study.id + " in " + study.origin.edition + "."));
  for (const [book, verses] of Object.entries(study.books)) {
    btn(book + " · " + verses.length + (verses.length === 1 ? " verse" : " verses"),
      () => usePassages(study,book,0));
  }
  btn("Back to word",study.back);
}
async function usePassages(study, book, start) {
  const addresses = study.books[book];
  const pageSize = 25, stop = Math.min(start + pageSize,addresses.length);
  dialog(book + " · " + study.id);
  btn("All books", () => useBooks(study));
  content.append(element("small", (start+1) + "–" + stop + " of " + addresses.length + " verses"));
  if (start) btn("Previous verses", () => usePassages(study,book,start-pageSize));
  const rows = element("div", undefined, "word-results");
  content.append(rows);
  const translation = bible;
  for (const address of addresses.slice(start, stop)) {
    const target = useReference(study.origin,book,address);
    const links = await wordLinks(target);
    if (!rows.isConnected) return;
    const row = btn(describe(target), async () => {
      wordUsePage = {study, book, start};
      await visit(target);
    },rows,"result");
    const snippet = element("small");
    const text = translation[book][target.ch][target.v];
    let end = 0;
    for (let i=0; links && i<links.spans.length; i+=3) {
      const group = links.groups[links.spans[i+2]];
      if (!group.some(([,id])=>id===study.id)) continue;
      snippet.append(text.slice(end,links.spans[i]), element("b",text.slice(links.spans[i],links.spans[i+1])));
      end = links.spans[i+1];
    }
    snippet.append(text.slice(end));
    row.append(snippet);
  }
  if (stop < addresses.length) btn("Next verses", () => usePassages(study,book,stop));
}
async function wordLinks(r) {
  const edition = verseMaps?.wordEditions[r.hash];
  if (!edition) return null;
  const file = "words-" + edition + "-" + verseMaps.books.indexOf(r.book) + ".json";
  if (lastWordBook?.file !== file) {
    lastWordBook = {file, data: fetch(file).then(response => {
      if (!response.ok) throw Error("Could not open the word links for this book.");
      return response.json();
    })};
  }
  const [groups, verses] = await lastWordBook.data;
  const spans = verses[r.ch + ":" + r.v];
  return spans ? {groups, spans, edition} : null;
}
async function wordDetails(r, text, links, index) {
  const {groups,spans,edition} = links;
  const group = groups[spans[index+2]];
  const panel = element("div");
  dialog(text.slice(spans[index],spans[index+1])).append(panel);
  const translation = bible;
  await loadDictionary();
  const examples = await concordance(edition);
  if (!panel.isConnected) return;
  for (const [form,id] of group) {
    const entry = dictionaryData[id];
    panel.append(element("h3",form), element("small",id));
    if (entry) {
      panel.append(element("p",[entry.lemma,entry.translit || entry.xlit].filter(Boolean).join(" · ")),
        element("p",(entry.strongs_def || entry.kjv_def || "").trim()));
    }
    const books = examples[id] || {};
    let shown = 0;
    for (const [book, addresses] of Object.entries(books)) {
      for (const address of addresses) {
        const target = useReference(r,book,address);
        if (book===r.book && r.ch===target.ch && r.v===target.v) continue;
        if (!shown) panel.append(element("h4","Other biblical uses"));
        panel.append(element("strong",describe(target)),element("p",translation[book][target.ch][target.v]));
        if (++shown===2) break;
      }
      if (shown===2) break;
    }
    if (shown) btn(group.length===1 ? "More uses" : "More uses · "+id, () =>
      useBooks({id, origin:r, books, back:()=>wordDetails(r,text,links,index)}),panel);
    else panel.append(element("small","This is the only linked verse for this number in this edition."));
  }
  const source = edition === "bsb" ? "Berean translation tables" : "unfoldingWord v92";
  panel.append(element("small","English word links · " + source + ". Definitions · Strong’s dictionary, Open Scriptures edition."));
  btn("Source and credits", studyCredits, panel);
  btn("Back to verse study", () => originalWords(r), panel);
}
async function studyCredits() {
  const box = element("pre");
  dialog("Study data credits").append(box);
  box.textContent = await (await fetch("study-credits.txt")).text();
}
async function tapEnglishWord(e, p) {
  const words = e.target.closest(".scripture-words");
  if (!words || !verseMaps?.wordEditions[editionHash]) return;
  const caret = document.caretRangeFromPoint(e.clientX,e.clientY);
  if (!caret || !words.contains(caret.startContainer)) return;
  const prefix = document.createRange();
  prefix.selectNodeContents(words);
  prefix.setEnd(caret.startContainer,caret.startOffset);
  const offset = prefix.toString().length;
  const r = {...p.dataset, edition:ref.edition, hash:editionHash};
  const text = words.textContent;
  const links = await wordLinks(r);
  if (!links || !words.isConnected || sheet.open) return;
  for (let i=0;i<links.spans.length;i+=3) {
    if (offset>=links.spans[i] && offset<links.spans[i+1]) {
      focusedVerse = p;
      return wordDetails(r,text,links,i);
    }
  }
}
async function loadDictionary() {
  if (!dictionaryData) {
    const response = await fetch("lexicon.json");
    if (!response.ok) throw Error("Dictionary could not be opened.");
    dictionaryData = await response.json();
  }
}
async function openLexicon(id) {
  await loadDictionary();
  const entry = dictionaryData[id];
  dialog(id + " · Strong’s dictionary");
  if (!entry) {
    content.append(element("p", "No entry for this identifier."));
    return;
  }
  content.append(
    element("h3", entry.lemma),
    element("p", entry.translit || entry.xlit || ""),
    element("p", (entry.strongs_def || "").trim()),
  );
  if (entry.kjv_def)
    content.append(element("p", "KJV renderings · " + entry.kjv_def));
  content.append(element("small", "James Strong · Open Scriptures edition"));
  btn("Source and credits", async () => {
    dialog("Dictionary credits");
    content.append(
      element("pre", await (await fetch("lexicon-notices.txt")).text()),
    );
  });
}
function sourceVerseWords(text) {
  const words = [];
  for (const token of text.split(/\s+/)) {
    if (/[\p{Script=Greek}\p{Script=Hebrew}]/u.test(token)) {
      words.push({ form: token, ids: [] });
    } else if (/^[GH]\d+$/.test(token) && words.length) {
      const ids = words[words.length - 1].ids;
      if (!ids.includes(token)) ids.push(token);
    }
  }
  return words;
}
async function bundledSourceVerse(r) {
  if (verseMaps?.books.slice(0, verseMaps.books.indexOf("Matthew")).includes(r.book)) {
    if (!hebrewSource) {
      const [catalog, text] = await Promise.all([fetch("library-index.json"), fetch("library-oshb.json")]);
      if (!catalog.ok || !text.ok) throw Error("Hebrew source could not be opened.");
      const edition = (await catalog.json()).find(entry => entry.key === "oshb");
      hebrewSource = {edition, books: await text.json()};
    }
    const {edition, books} = hebrewSource;
    const target = projectMark({...r, end: r.v}, edition.hash, edition.title);
    if (!target) return {};
    const title = target.ch === r.ch && target.v === r.v
      ? edition.title : edition.title + " · " + describe(target);
    return {text: books[target.book]?.[target.ch]?.[target.v], title};
  }
  if (!greekSource) {
    const response = await fetch("greek-source.json");
    if (!response.ok) throw Error("Greek source could not be opened.");
    greekSource = await response.json();
  }
  return {text: greekSource.books[r.book]?.[r.ch]?.[r.v], title: greekSource.metadata.name};
}
async function originalWords(r) {
  dialog("Original language · " + describe(r));
  const english = bible[r.book][r.ch][r.v];
  const passage = element("p",english,"study-verse");
  content.append(element("small", r.edition), passage);
  const links = await wordLinks(r);
  if (!passage.isConnected) return;
  if (links) {
    passage.replaceChildren();
    let end=0;
    for (let i=0;i<links.spans.length;i+=3) {
      const start=links.spans[i];
      passage.append(english.slice(end,start));
      end=links.spans[i+1];
      btn(english.slice(start,end),()=>wordDetails(r,english,links,i),passage,"linked-word");
    }
    passage.append(english.slice(end));
    content.append(element("small","Tap an underlined English word for its source and other biblical uses."));
  } else content.append(element("small","Verse-level lookup"));
  const source = sourceName
    ? await transact("readonly", (s) => s.get(sourceName))
    : null;
  const preferredRef = source && verseMaps?.editions[source.hash] && verseMaps.editions[r.hash]
    ? projectMark({...r, end: r.v}, source.hash, source.id) : r;
  const preferred = source?.data[preferredRef?.book]?.[preferredRef?.ch]?.[preferredRef?.v];
  const {text, title} = /[\p{Script=Greek}\p{Script=Hebrew}]/u.test(preferred || "")
    ? {text: preferred, title: source.id} : await bundledSourceVerse(r);
  if (!passage.isConnected) return;
  if (text) {
    const words = sourceVerseWords(text);
    const tagged = /\b[GH]\d+\b/.test(text);
    const clean = tagged
      ? text
          .split(/\s+/)
          .filter((token) => !/^(?:[GH]\d+|[A-Z]+(?:-[A-Z0-9]+)*)$/.test(token))
          .join(" ")
      : text;
    const verse = element("p", clean, "study-verse");
    verse.dir = "auto";
    content.append(element("small", title), verse);
    if (tagged && words.length) {
      await loadDictionary();
      if (!passage.isConnected) return;
      content.append(element("h3", "Word meanings"));
      for (const word of words) {
        for (const id of word.ids) {
          const entry = dictionaryData[id];
          if (!entry) continue;
          const row = btn(
            [word.form, id]
              .filter(Boolean)
              .join(" · "),
            () => openLexicon(id),
          );
          if (entry.kjv_def) row.append(element("small", entry.kjv_def));
        }
      }
    }
  } else
    content.append(
      element(
        "p",
        "No matching passage is available in the built-in sources. Choose another source edition or enter a Strong’s number below.",
      ),
    );
  btn("Choose source edition", () => {
    dialog("Original-language edition");
    btn("Use built-in sources", () => {
      sourceName = "";
      save("source-name", sourceName);
      return originalWords(r);
    });
    for (const id of library)
      btn(id, () => {
        sourceName = id;
        save("source-name", id);
        return originalWords(r);
      });
  });
  const field = element("input");
  field.placeholder = "G25 or H160";
  line("Strong’s number", field);
  btn("Look up number", () => openLexicon(field.value.trim().toUpperCase()));
}
function spokenNumbers(text) {
  const ones =
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
      " ",
    );
  const tens =
    "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
  let tokens = text.toLowerCase().replace(/-/g, " ").split(/\s+/),
    out = [];
  for (let i = 0; i < tokens.length; i++) {
    let n = ones.indexOf(tokens[i]);
    if (n === -1 && tens.indexOf(tokens[i]) < 2) {
      out.push(tokens[i]);
      continue;
    }
    if (tokens[i + 1] === "hundred" && n > 0) {
      n *= 100;
      i++;
      if (tokens[i + 1] === "and") i++;
      const t = tens.indexOf(tokens[i + 1]);
      if (t >= 2) {
        n += t * 10;
        i++;
        const u = ones.indexOf(tokens[i + 1]);
        if (u > 0 && u < 10) {
          n += u;
          i++;
        }
      } else {
        const u = ones.indexOf(tokens[i + 1]);
        if (u > 0) {
          n += u;
          i++;
        }
      }
    } else if (tens.indexOf(tokens[i]) >= 2) {
      n = tens.indexOf(tokens[i]) * 10;
      const u = ones.indexOf(tokens[i + 1]);
      if (u > 0 && u < 10) {
        n += u;
        i++;
      }
    }
    out.push(String(n));
  }
  return out.join(" ");
}
