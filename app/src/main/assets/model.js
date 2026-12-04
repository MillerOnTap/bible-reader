"use strict";
const colors = {
  Butter: "#F6E6A9",
  Sage: "#DCE9D8",
  Rose: "#F3DAD5",
  Sky: "#DCE7F3",
  Lavender: "#E7DFF0",
};
const numbers = (o) => Object.keys(o).sort((a, b) => Number(a) - Number(b));
function dictionary(x) {
  return x !== null && typeof x === "object" && !Array.isArray(x);
}
function validateBible(data) {
  if (!dictionary(data) || !Object.keys(data).length)
    throw Error("Expected a Bible with book names.");
  for (const [book, chapters] of Object.entries(data)) {
    if (!book.trim() || !dictionary(chapters) || !Object.keys(chapters).length)
      throw Error("Invalid book: " + book);
    for (const [chapter, verses] of Object.entries(chapters)) {
      if (
        !/^\d+$/.test(chapter) ||
        !dictionary(verses) ||
        !Object.keys(verses).length
      )
        throw Error("Invalid chapter in " + book);
      for (const [verse, words] of Object.entries(verses)) {
        if (!/^\d+$/.test(verse) || typeof words !== "string")
          throw Error("Invalid verse at " + book + " " + chapter + ":" + verse);
      }
    }
  }
}
function validRef(r) {
  return (
    dictionary(r) &&
    ["book", "ch", "v", "edition"].every(
      (k) => typeof r[k] === "string" && r[k].length > 0,
    )
  );
}
function validateSnapshot(s) {
  if (!dictionary(s) || s.version !== 1 || !dictionary(s.marks))
    throw Error("Unrecognized reader backup.");
  for (const [id, m] of Object.entries(s.marks)) {
    if (
      !/^[a-f0-9-]{36}$/i.test(id) ||
      !validRef(m) ||
      !Number.isSafeInteger(m.time) ||
      !["highlight", "bookmark"].includes(m.kind) ||
      !Object.prototype.hasOwnProperty.call(colors, m.color) ||
      typeof m.end !== "string" ||
      typeof m.deleted !== "boolean"
    )
      throw Error("Invalid annotation in backup.");
  }
  if (s.notes !== undefined) {
    if (!dictionary(s.notes)) throw Error("Invalid margin notes in backup.");
    for (const [id, note] of Object.entries(s.notes)) {
      if (!/^[a-f0-9-]{36}$/i.test(id) || !validRef(note) ||
          !/^\d+$/.test(note.ch) || !/^\d+$/.test(note.v) ||
          typeof note.end !== "string" || !/^\d+$/.test(note.end) ||
          +note.end < +note.v || !Number.isSafeInteger(note.time) ||
          typeof note.deleted !== "boolean" || typeof note.text !== "string")
        throw Error("Invalid margin note in backup.");
    }
  }
  if (
    s.position != null &&
    (!validRef(s.position) || !Number.isSafeInteger(s.position.time))
  )
    throw Error("Invalid reading position.");
}
function latest(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.deleted !== b.deleted && (a.deleted || b.deleted))
    return a.deleted ? a : b;
  if (a.time !== b.time) return a.time > b.time ? a : b;
  return JSON.stringify(a) > JSON.stringify(b) ? a : b;
}
function mergeSnapshots(a, b) {
  validateSnapshot(a);
  validateSnapshot(b);
  const marks = { ...a.marks };
  for (const [id, m] of Object.entries(b.marks))
    marks[id] = latest(marks[id], m);
  const notes = { ...a.notes };
  for (const [id, note] of Object.entries(b.notes || {}))
    notes[id] = latest(notes[id], note);
  return {
    version: 1,
    marks,
    ...(Object.keys(notes).length ? { notes } : {}),
    position: latest(a.position, b.position) || null,
  };
}
function searchPattern(query, whole) {
  const literal = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    whole
      ? "(?:^|[^\\p{L}\\p{N}])" + literal + "(?=$|[^\\p{L}\\p{N}])"
      : literal,
    "iu",
  );
}
// Require all meaningful query terms in a short span. Each group is intentionally small.
const relatedForms = new Map();
for (const family of [
  "love loves loved loveth",
  "shepherd shepherds",
  "want lack need",
  "restores restore restoreth refreshes",
  "soul souls",
  "mercy compassion",
  "labor labour toil",
  "burdened laden",
  "peace peaceful",
  "path paths",
  "fear afraid",
  "strength strengthens strengthen strengtheneth",
  
]) {
  const forms = family.split(" ");
  for (const word of forms) relatedForms.set(word, forms[0]);
}
const commonWords = new Set(
  "a an the of in to and or for at is are was were my me i he she it his her him that this shall will with by unto".split(
    " ",
  ),
);
function nearbyWording(query) {
  const tokens = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const normalize = (w) => relatedForms.get(w) || w;
  const required = new Set(
    tokens(query)
      .filter((w) => !commonWords.has(w))
      .map(normalize),
  );
  if (required.size < 2) return () => false;
  return (text) => {
    const words = tokens(text).map(normalize);
    const counts = new Map();
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (required.has(word)) counts.set(word, (counts.get(word) || 0) + 1);
      const old = words[i - (required.size + 5)];
      if (required.has(old)) {
        const n = counts.get(old) - 1;
        if (n) counts.set(old, n);
        else counts.delete(old);
      }
      if (counts.size === required.size) return true;
    }
    return false;
  };
}
if (typeof module !== "undefined")
  module.exports = {
    validateBible,
    validateSnapshot,
    mergeSnapshots,
    searchPattern,
    nearbyWording,
  };
