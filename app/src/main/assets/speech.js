"use strict";
const speechIndexes = new Map();
const speechErrors = new Set();
const speechEncoder = new TextEncoder();
const newTestamentBooks = new Set(
  "Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split("|"),
);
const bookAliases = new Map();
const speechBooks = ("Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi").split("|").concat([...newTestamentBooks]);
const speechCodes = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");
speechBooks.forEach((name,i) => {
  bookAliases.set(name.toLowerCase().replace(/\s/g,""),name);
  bookAliases.set(speechCodes[i].toLowerCase(),name);
});
for (const [alias,name] of [["matt","Matthew"],["jn","John"],["mk","Mark"],["lk","Luke"],["psalm","Psalms"],["ps","Psalms"]])
  bookAliases.set(alias,name);

function loadSpeechIndex(kind) {
  if (!speechIndexes.has(kind)) {
    const pending = fetch("speech-" + kind + ".json").then(response => {
      if (!response.ok) throw Error("Could not open the offline red-letter index.");
      return response.json();
    }).catch(error => {
      speechIndexes.delete(kind);
      throw error;
    });
    speechIndexes.set(kind, pending);
  }
  return speechIndexes.get(kind);
}

async function speechFingerprint(text) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", speechEncoder.encode(text)));
  return Array.from(digest.subarray(0, 8), b => b.toString(16).padStart(2, "0")).join("");
}

const speechVerbs = "said|saith|says|answered|answers|replied|responded|asked|declared|spoke|commanded|told";
function inferredSpeech(text, kind, rule, knownEdition) {
  if (!rule || /[<>\\]|\[\d|\([^)]*\d/.test(text)) return [];
  const [shape, hints] = rule;
  const subject = kind === "jesus" ? "Jesus|Yeshua|He" : "God|(?:the )?LORD|Yahweh|Jehovah|He";
  const action = "(?:,?\\s+(?:having|knowing|hearing|seeing)\\b[^.!?;:“”\x22,]{1,65},|\\s+(?:knew|perceived|heard|saw|came|spoke)\\b[^.!?;:“”\x22,]{1,65}\\s+and)?";
  const attribution = new RegExp("\\b(?:" + subject + ")" + action +
    "\\s+(?:(?:then|also|again|therefore)\\s+)?(?:" + speechVerbs + ")" +
    "(?:\\s+and\\s+(?:" + speechVerbs + "))?(?:\\s+(?:(?:un)?to\\s+)?(?:them|him|her|the disciples|the crowd))?(?:,?\\s+saying)?\\s*(?:[:,—]|(?=[“\x22]))\\s*", "i");
  const reporting = new RegExp("\\b(?:" + speechVerbs + ")\\b","i");
  const hasHints = (part, minimum) => {
    const words = new Set(part.toLowerCase().match(/[a-z]+/g) || []);
    return hints.filter(word => words.has(word)).length >= minimum;
  };
  // Novel wording needs independent lexical support at this reference.
  if (!knownEdition && !hasHints(text,2)) return [];
  if (shape === "whole") {
    if (attribution.test(text) || /[”"]\s*[,.—-]?\s*\p{L}/u.test(text.trimStart().replace(/^"/,"")) || /[()]/.test(text)) return [];
    return [0,text.length];
  }
  if (shape === "interrupted") {
    const middle = /”([^“”]+)“|"([^"]+)"|\(([^()]+)\)/g;
    for (const match of text.matchAll(middle)) {
      if (!reporting.test(match[1] || match[2] || match[3])) continue;
      const end = match.index + match[0].length;
      if (match.index>0 && end<text.length && (knownEdition || (hasHints(text.slice(0,match.index),1) && hasHints(text.slice(end),1))))
        return [0,match.index,end,text.length];
    }
    return [];
  }
  const intro = attribution.exec(text);
  if (!intro || /[“”"]/.test(text.slice(0,intro.index))) return [];
  let start = intro.index + intro[0].length;
  const opener = text[start];
  const closer = { "“":"”", '"':'"', "‘":"’", "'":"'" }[opener];
  if (closer) start++;
  while (/\s/.test(text.charAt(start)) && start<text.length) start++;
  let end = text.length;
  if (closer) {
    // An apostrophe in a contraction is not a closing quotation mark.
    const single = closer==="’" || closer==="'";
    for (let i=start;i<text.length;i++) {
      if (text[i]===closer && !(single && /\p{L}/u.test(text[i-1]) && /\p{L}/u.test(text.charAt(i+1)))) {
        end=i; break;
      }
    }
  }
  if (shape==="inside" && end===text.length) return [];
  if (shape==="suffix" && /\p{L}/u.test(text.slice(end))) return [];
  if ((!knownEdition && !hasHints(text.slice(start,end),2)) || start>=end || /[()]/.test(text.slice(start,end))) return [];
  return [start,end];
}

async function resolveSpeech(variants, text, hash, kind, knownEdition=false) {
  if (!variants) return [];
  const key = await speechFingerprint(text);
  const exact = variants[key + hash] ?? variants[key];
  if (exact) return exact;
  const tokens = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
  const normalized = "~" + await speechFingerprint(tokens.map(m=>m[0].toLowerCase()).join(" "));
  const positions = variants[normalized+hash] ?? variants[normalized];
  if (positions) return positions.map((position,i) => tokens[position].index + (i%2 ? tokens[position][0].length : 0));
  return inferredSpeech(text, kind, variants._rule, knownEdition);
}

async function colorSpeech(node, text, book, chapter, verse, hash, importedSpeech) {
  const imported = importedSpeech?.[[book,chapter,verse].join("/")];
  book = bookAliases.get(book.toLowerCase().replace(/[.\s]/g,"")) || book;
  const kind = newTestamentBooks.has(book) ? "jesus" : "god";
  if (!prefs[kind] || !text) return;
  if (kind === "jesus" && imported) {
    renderSpeech(node, text, imported, kind);
    return;
  }
  let index;
  try {
    index = await loadSpeechIndex(kind);
    speechErrors.delete(kind);
  } catch (error) {
    if (!speechErrors.has(kind)) tell(error.message);
    speechErrors.add(kind);
    return;
  }
  const variants = index[book + "/" + Number(chapter) + "/" + Number(verse)];
  if (!variants) return;
  const spans = await resolveSpeech(variants,text,hash,kind,kind==="jesus" && Boolean(verseMaps?.editions[hash]));
  if (node.isConnected) renderSpeech(node, text, spans, kind);
}

function renderSpeech(node, text, spans, kind) {
  if (!spans.length || !prefs[kind]) return;
  const fragment = document.createDocumentFragment();
  let end = 0;
  for (let i = 0; i < spans.length; i += 2) {
    const start = spans[i];
    fragment.append(text.slice(end, start));
    end = spans[i + 1];
    fragment.append(element("span", text.slice(start, end), "speech"));
  }
  fragment.append(text.slice(end));
  node.replaceChildren(fragment);
}
if (typeof module !== "undefined") module.exports = { resolveSpeech };
