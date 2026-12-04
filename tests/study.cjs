const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const {
  mergeSnapshots,
  searchPattern,
  validateBible,
} = require("../app/src/main/assets/model.js");
const ref = { book: "Romans", ch: "8", v: "28", edition: "NASB" };
const record = {
  ...ref,
  end: "28",
  kind: "highlight",
  color: "Sage",
  deleted: false,
  time: 1,
};
const id1 = "0a000000-0000-4000-8000-000000000001",
  id2 = "0a000000-0000-4000-8000-000000000002";
const snapshot = (marks, time) => ({
  version: 1,
  marks,
  position: { ...ref, time },
});
test("an offline phone retains its highlight and the tablet’s newer reading position", () => {
  const phone = snapshot({ [id1]: record }, 1),
    tablet = snapshot({ [id2]: { ...record, v: "30", end: "30" } }, 2);
  const both = mergeSnapshots(tablet, phone);
  assert.equal(Object.keys(both.marks).length, 2);
  assert.equal(both.position.time, 2);
  assert.deepEqual(mergeSnapshots(both, phone), both);
});
test("removal survives an offline recolor and a repeated restore", () => {
  const removed = snapshot({ [id1]: { ...record, deleted: true, time: 2 } }, 1);
  const recolor = snapshot({ [id1]: { ...record, color: "Rose", time: 3 } }, 1);
  assert.deepEqual(
    mergeSnapshots(removed, recolor),
    mergeSnapshots(recolor, removed),
  );
  assert.equal(mergeSnapshots(recolor, removed).marks[id1].deleted, true);
});
test("search treats phrases and punctuation literally", () => {
  assert.equal(searchPattern("he", true).test("the"), false);
  assert.equal(searchPattern("all things", false).test("ALL THINGS"), true);
  assert.equal(searchPattern("a.b", false).test("axb"), false);
});
test("invalid Bible or backup is rejected before replacement", () => {
  assert.throws(() => validateBible({ John: { 1: { 1: false } } }));
  assert.throws(() =>
    mergeSnapshots(snapshot({}, 1), { version: 1, marks: { unexpected: {} } }),
  );
});
test("nearby wording requires two distinct content terms within a short span", () => {
  const { nearbyWording } = require("../app/src/main/assets/model.js");
  const search = nearbyWording("restoreth my soul");
  assert.equal(search("He refreshes my soul."), true);
  assert.equal(search("My soul waits."), false);
  assert.equal(search("He restores all the fields and the flocks beside the river; my soul waits."), false);
  assert.equal(nearbyWording("the soul")("his soul"), false);
});
test("publisher Berean headings resolve against the existing catalog edition", () => {
  const assets = "../app/src/main/assets/";
  const catalog = require(assets + "library-index.json");
  const text = readFileSync(require.resolve(assets + "library-bsb.json"));
  const bible = JSON.parse(text);
  const hash = catalog.find((edition) => edition.key === "bsb").hash;
  assert.equal(createHash("sha256").update(text).digest("hex"), hash);
  const allHeadings = require(assets + "berean-headings.json");
  assert.deepEqual(Object.keys(allHeadings), [hash]);
  const headings = allHeadings[hash];
  assert.equal(Object.keys(headings).length, 3086);
  for (const address of Object.keys(headings)) {
    const [book, chapter, verse] = address.split("/");
    assert(bible[book]?.[chapter]?.[verse], address);
  }
  assert.deepEqual(headings["Genesis/1/1"], {
    title: "The Creation",
    references: ["John 1:1–5", "Hebrews 11:1–3"],
  });
  assert.deepEqual(headings["Hebrews/11/30"], { title: "The Faith of Many", references: [] });
  assert.equal(bible.John["5"]["4"], undefined);
});
