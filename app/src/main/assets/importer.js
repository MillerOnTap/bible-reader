"use strict";
importScripts("model.js");
onmessage = async ({ data: file }) => {
  try {
    const raw = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = e => {
        if (e.lengthComputable) postMessage({ progress: Math.round(60 * e.loaded/e.total), stage: "Reading file" });
      };
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
    postMessage({ progress: 60, stage: "Checking format" });
    const input = JSON.parse(new TextDecoder().decode(raw));
    const speech = Object.create(null);
    const headings = Object.create(null);
    let data = input,
      language = "",
      name = "";
    if (Array.isArray(input.verses) && input.metadata) {
      data = Object.create(null);
      language = input.metadata.lang_short || "";
      name = input.metadata.shortname || input.metadata.name || "";
      for (const row of input.verses) {
        if (typeof row.book_name !== "string" || typeof row.text !== "string")
          throw Error("Invalid verse record.");
        const book =
          data[row.book_name] || (data[row.book_name] = Object.create(null));
        const chapter =
          book[row.chapter] || (book[row.chapter] = Object.create(null));
        if (chapter[row.verse] !== undefined)
          throw Error(
            "Duplicate verse: " +
              row.book_name +
              " " +
              row.chapter +
              ":" +
              row.verse,
          );
        chapter[row.verse] = row.text;
        if (typeof row.heading === "string" && row.heading.trim()) {
          const references = Array.isArray(row.headingReferences)
            ? row.headingReferences.filter(label => typeof label === "string" && label.trim()) : [];
          headings[[row.book_name,row.chapter,row.verse].join("/")] = {title:row.heading.trim(), references};
        }
        if (row.wordsOfJesus !== undefined) {
          const spans = row.wordsOfJesus;
          if (!Array.isArray(spans) || spans.length % 2 || spans.some((n, i) =>
            !Number.isSafeInteger(n) || n < 0 || n > row.text.length ||
            (i && (i % 2 ? n <= spans[i-1] : n < spans[i-1]))))
            throw Error("Invalid words-of-Jesus ranges.");
          speech[[row.book_name,row.chapter,row.verse].join("/")] = spans;
        }
      }
    }
    validateBible(data);
    postMessage({ progress: 85, stage: "Identifying edition" });
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(data)),
    );
    const hash = Array.from(new Uint8Array(bytes), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
    postMessage({ hash, data, language, name, speech, headings });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
