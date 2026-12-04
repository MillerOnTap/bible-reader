const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const test = require("node:test");
const base = "../app/src/main/assets/";
const { resolveSpeech } = require(base + "speech.js");
test("open quotations in Matthew 9 exclude the narrator across the English library", async () => {
  const index = require(base + "speech-jesus.json");
  for (const edition of require(base + "library-index.json").filter(e => e.key !== "oshb")) {
    const chapter = require(base + "library-" + edition.key + ".json").Matthew?.[9];
    if (!chapter) continue;
    for (const verse of [4, 12]) {
      const text = chapter[verse];
      const spans = await resolveSpeech(index["Matthew/9/" + verse], text, edition.hash, "jesus", true);
      assert.ok(spans.length && spans[0] > 0, edition.key + " verse " + verse);
      assert.doesNotMatch(text.slice(spans[0], spans[1]), /\b(?:Jesus|said|answered|thoughts)\b/i);
      assert.match(text.slice(spans[0], spans[1]), verse === 4 ? /evil|wrong/i : /sick|maladies|ill\b/i);
    }
  }
});
function marked(kind, edition, book, chapter, verse, override) {
  const text = override ?? require(base + "library-" + edition + ".json")[book][chapter][verse];
  const key = createHash("sha256").update(text).digest("hex").slice(0, 16);
  const variants = require(base + "speech-" + kind + ".json")[[book, chapter, verse].join("/")];
  const hash = require(base + "library-index.json").find(e => e.key === edition).hash;
  const spans = variants?.[key + hash] ?? variants?.[key] ?? [];
  return spans.filter((_, i) => i % 2 === 0).map((start, i) => text.slice(start, spans[i*2+1]));
}
test("BSB Luke 5 keeps the parable and its nested quotation red across verse breaks", () => {
  const chapter = require(base + "library-bsb.json").Luke[5];
  for (const verse of [30, 33])
    assert.deepEqual(marked("jesus","bsb","Luke",5,verse), []);
  for (const verse of [31,32,34,35,36,37,38,39]) {
    const text = chapter[verse];
    const start = [31,34,36].includes(verse) ? text.indexOf("“") + 1 : 0;
    const expected = text.slice(start).replace(/\W+$/u, "");
    assert.deepEqual(marked("jesus","bsb","Luke",5,verse), [expected]);
  }
});
test("a speaker change and an intervening attribution stay outside the red letters", () => {
  assert.deepEqual(marked("god","bsb","Genesis",18,15), ["No,", "but you did laugh."]);
  assert.deepEqual(marked("god","kjv","Genesis",1,3), ["Let there be light"]);
  assert.deepEqual(marked("god","bsb","Genesis",1,3,"A different edition's wording."), []);
});
test("Jesus' answer is marked in each English catalog edition", () => {
  for (const e of ["kjv","web","bsb","cpdv","lsv","ult","ust"]) {
    const words = marked("jesus",e,"Matthew",4,4).join(" ");
    assert.match(words,/written|Moses wrote/i);
    assert.doesNotMatch(words,/answered|responded|reply/i);
  }
});
test("Hebrew markup excludes the narrator and Strong's numbers", () => {
  const words = marked("god","oshb","Genesis",1,3);
  assert.equal(words.length,2);
  assert.doesNotMatch(words.join(" "),/H\d+|אלהים/);
});
