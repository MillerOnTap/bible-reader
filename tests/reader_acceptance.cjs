const assert = require("node:assert/strict"),
  http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
(async () => {
  const dir = path.resolve("app/src/main/assets");
  const server = http.createServer((req, res) => {
    const name = path.basename(req.url) || "index.html",
      file = path.join(dir, name);
    if (!fs.existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader(
      "Content-Type",
      {
        js: "text/javascript",
        css: "text/css",
        html: "text/html",
        json: "application/json",
        png: "image/png",
        mp4: "video/mp4",
      }[name.split(".").pop()] || "text/plain",
    );
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH,
      headless: true,
    });
    const page = await browser.newPage({
      viewport: { width: 390, height: 800 },
      isMobile: true,
      hasTouch: true,
    });
    await page.goto(
      "http://127.0.0.1:" + server.address().port + "/index.html",
    );
    const button = (name) => page.getByRole("button", { name, exact: true });
    const btn = button;
    page.setDefaultTimeout(6500);
    page.on("pageerror", (e) => console.error("Page error", e.message));
    await btn("Browse Bible library").click();
    await btn("Add · King James Version").click();
    await btn("Start reading").waitFor();
    const readingPlace = () => page.evaluate(() => [ref.edition, ref.book, ref.ch, ref.v]);
    const firstPlace = await readingPlace();
    await btn("Start reading").click();
    assert(await page.locator("#sheet").isHidden());
    assert.deepEqual(await readingPlace(), firstPlace);
    await page.evaluate(() => actions(ref));
    await btn("Original language").click();
    await page.getByText("Open Scriptures Hebrew Bible", {exact:true}).waitFor();
    await page.getByRole("button", {name:/H430/}).first().waitFor();
    await page.locator("#close").click();
    await page.evaluate(() => go("John", "1", "1"));
    await page.waitForFunction(() => ref.book === "John" && ref.ch === "1" && ref.v === "1");
    await page.evaluate(() => actions(ref));
    await btn("Original language").click();
    await page.getByText("Textus Receptus Parsed NT", {exact:true}).waitFor();
    await page.getByRole("button", {name:/G3056/}).first().waitFor();
    await page.locator("#close").click();
    await page.locator("#edition").click();
    assert.equal(await btn("Open Scriptures Hebrew Bible").count(), 0);
    await btn("Browse available Bibles").click();
    await btn("Add · Open Scriptures Hebrew Bible").waitFor();
    await page.locator("#close").click();
    assert.deepEqual(await page.evaluate(() => installedEditions), ["King James Version"]);
    await page.evaluate(([,, ch, v]) => go("Genesis", ch, v), firstPlace);
    await page.waitForFunction(() => ref.book === "Genesis");
    await page.reload();
    await page.waitForFunction(() => bible && ref);
    assert(await page.locator("#sheet").isHidden());
    await page.locator("#menu").click();
    await btn("Help").click();
    assert.equal(await page.locator("#content > button").first().textContent(), "Getting started");
    await btn("Getting started").click();
    await page.waitForFunction(() => document.querySelector(".help-reader")?.naturalWidth > 0);
    await btn("Watch the demo").click();
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1);
    const demo = page.locator("video");
    assert(await demo.evaluate((video) => video.duration >= 45 && video.duration <= 60));
    await demo.evaluate((video) => {
      video.muted = true;
      return video.play();
    });
    await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0.2);
    await page.getByText("Read the demo steps", { exact: true }).click();
    assert(await page.getByText(/Touch and hold verse 16/).isVisible());
    await btn("Back to Getting started").click();
    await btn("Back to Help").click();
    await btn("Save, annotate, or share a passage").click();
    assert(await page.getByRole("heading", { name: "Find and manage saved passages" }).isVisible());
    await page.locator("#close").click();
    assert.deepEqual(await readingPlace(), firstPlace);
    await page.evaluate(() => localStorage.removeItem("getting-started-seen"));
    await page.reload();
    await page.waitForFunction(() => bible && ref);
    assert(await page.locator("#sheet").isHidden());
    const cp = "Catholic Public Domain Version",
      ult = "Literal Text (ULT)";
    async function add(name) {
      await page.locator("#edition").click();
      await btn("Browse available Bibles").click();
      await btn("Add · " + name).click();
      await btn("Added · " + name).waitFor();
      await page.locator("#close").click();
    }
    async function edition(name) {
      await page.locator("#edition").click();
      await btn(name).click();
      await page.waitForFunction((n) => ref.edition === n, name);
    }
    const goTo = (b, c, v) =>
      page.evaluate(([b, c, v]) => go(b, c, v), [b, c, v]);
    await add(cp + " (73 books)");
    await add(ult + " (61 books)");
    await goTo("Romans", "8", "28");
    for (const useBack of [false,true]) {
      await page.locator("#menu").click();
      await btn("Compare translations").click();
      await btn(cp).click();
      await btn("Exit comparison").waitFor();
      if (useBack) {
        await page.locator("#menu").click();
        assert(await page.evaluate(()=>readerBack()));
        assert(await btn("Exit comparison").isVisible());
        assert(await page.evaluate(()=>readerBack()));
      } else await btn("Exit comparison").click();
      assert(await page.locator("#endCompare").isHidden());
      assert.equal(await page.locator(".parallel").count(),0);
      assert.equal(await page.evaluate(()=>describe(ref)), "Romans 8:28");
    }
    await page.evaluate(() =>
      visit({ book: "John", ch: "1", v: "1", edition: ref.edition }),
    );
    await page.locator("#passage").click();
    await btn("✓ John").click();
    await btn("✓ 1").click();
    assert(await btn("✓ 1").getAttribute("aria-current"));
    await btn("3").click();
    await page.reload();
    await btn("Return to reading").click();
    await page.waitForFunction(() => ref.book === "Romans" && ref.v === "28");
    await page.evaluate(() =>
      driveResult(
        "test",
        [
          {
            version: 1,
            marks: {},
            position: {
              ...ref,
              book: "John",
              ch: "3",
              v: "16",
              time: Date.now() + 1000,
            },
          },
        ],
        "Test sync",
      ),
    );
    await btn("Stay here").click();
    await page.reload();
    await page.waitForFunction(() => ref?.book === "Romans" && bible);
    assert(await page.locator("#resumeBar").isHidden());
    await goTo("Psalms", "23", "1");
    await page.evaluate(() => {
      actions(ref);
      putMark("highlight", "Sage");
    });
    await edition(cp);
    assert.equal(await page.evaluate(() => ref.ch), "22");
    assert(await page.locator('.verse[data-ch="22"][data-v="1"] mark').count());
    await goTo("Psalms", "23", "1");
    assert.equal(
      await page.locator('.verse[data-ch="23"][data-v="1"] mark').count(),
      0,
    );
    await page.evaluate(() => {
      go("Psalms", "22", "1");
      actions(ref);
      putMark("highlight", "Rose");
    });
    assert.equal(
      await page.evaluate(() => Object.values(state.marks).length),
      1,
    );
    await edition(ult);
    await goTo("John", "1", "1");
    const eng = page
      .locator('.verse[data-ch="1"][data-v="1"] .scripture-words')
      .first();
    const pt = await eng.evaluate((el) => {
      const node = el.firstChild;
      const i = node.textContent.indexOf("Word");
      const r = document.createRange();
      r.setStart(node, i + 1);
      r.setEnd(node, i + 2);
      const rect = r.getBoundingClientRect();
      return [rect.x + rect.width / 2, rect.y + rect.height / 2];
    });
    await page.mouse.click(...pt);
    await page.getByText("G3056", { exact: true }).waitFor();
    assert.match(await page.locator("#content").innerText(), /λόγος/);
    assert.match(
      await page.locator("#content").innerText(),
      /Other biblical uses/,
    );
    await btn("Back to verse study").click();
    await page.locator(".linked-word").first().waitFor();
    await page.locator("#close").click();
    await goTo("Genesis", "1", "1");
    await page.evaluate(() => originalWords(ref));
    await page.locator(".linked-word").filter({ hasText: /^God$/ }).click();
    await page.getByText("H430", { exact: true }).waitFor();
    await page.locator("#close").click();
    const before = await page.evaluate(() =>
      JSON.stringify([library, ref, Object.keys(state.marks)]),
    );
    await page.evaluate(() => {
      const promise = receiveFile(new File(["{}"], "cancel.json"));
      document.querySelector("#cancelImport").click();
      return promise;
    });
    assert.equal(
      await page.evaluate(() =>
        JSON.stringify([library, ref, Object.keys(state.marks)]),
      ),
      before,
    );
    const testImport = {
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ Genesis: { 1: { 1: "Test import" } } })),
    };
    await page.locator("#file").setInputFiles(testImport);
    const importReady = page.getByRole("dialog", { name: "Bible ready to save" });
    await importReady.waitFor();
    const prompt = await importReady.boundingBox();
    assert(Math.abs(prompt.y + prompt.height / 2 - 400) < 20);
    assert(await page.locator("#importBar").isHidden());
    assert(await page.evaluate(() => readerBack()));
    await importReady.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => JSON.stringify([library, ref, Object.keys(state.marks)])), before);
    await page.locator("#file").setInputFiles([]);
    await page.locator("#file").setInputFiles(testImport);
    await importReady.waitFor();
    assert(await page.locator("#sheet").isHidden());
    await btn("Review import").click();
    await btn("Save edition").click();
    await page.waitForFunction(() => ref.edition === "test");
    const bsb = "Berean Standard Bible";
    await add(bsb + " (66 books)");
    await edition(bsb);
    await goTo("Genesis", "1", "1");
    const bereanCreation = page.locator(".section-heading").filter({
      has: page.getByRole("heading", { name: "The Creation", exact: true }),
    });
    await bereanCreation.getByText("John 1:1–5", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => bundledHeadings[editionHash]["Hebrews/11/30"].references.length), 0);
    await goTo("Luke", "5", "36");
    await page.locator("#menu").click();
    await btn("Appearance").click();
    await page.getByLabel("Words of Jesus in red").check();
    await page.locator("#close").click();
    const parable = page.locator('#pages .verse[data-v="36"] .speech').first();
    await parable.waitFor();
    assert.match(await parable.textContent(), /^No one tears .*match the old$/);
    await goTo("Luke", "5", "39");
    const conclusion = page.locator('#pages .verse[data-v="39"] .speech').first();
    await conclusion.waitFor();
    assert.match(await conclusion.textContent(), /^And no one .*The old is better$/);
    for (const [book, word, id] of [["Genesis", "God", "H430"], ["John", "Word", "G3056"]]) {
      await goTo(book, "1", "1");
      await page.evaluate(() => originalWords(ref));
      await page.locator(".study-verse").getByRole("button", {name:word, exact:true}).first().click();
      await page.getByText(id, {exact:true}).waitFor();
      assert.match(await page.locator("#content").innerText(), /Berean translation tables/);
      if (id === "G3056") {
        await btn("More uses").click();
        await btn("John · 34 verses").click();
        await btn("Next verses").click();
        const hit = page.locator(".word-results button").first();
        await hit.waitFor();
        assert.equal(await hit.locator("b").count() > 0, true);
        await hit.click();
        await page.waitForFunction(() => ref.book === "John" && ref.ch === "17" && ref.v === "6");
        await page.locator("#menu").click();
        await btn("Back to word uses · G3056").click();
        assert.match(await page.locator("#content").innerText(), /26–34 of 34 verses/);
        await btn("All books").click();
        await btn("Back to word").click();
        await page.getByText(id, {exact:true}).waitFor();
        await page.locator("#close").click();
        await btn("Return to reading").click();
        await page.waitForFunction(() => ref.ch === "1" && ref.v === "1");
        continue;
      }
      await page.locator("#close").click();
    }
    await page.locator("#edition").click();
    await btn("Browse available Bibles").click();
    for (const label of [bsb+" (66 books)", "test", cp+" (73 books)", ult+" (61 books)", "King James Version"]) {
      await btn("Added · "+label).click();
      await btn("Add · "+label).waitFor();
    }
    await page.reload();
    await btn("Browse Bible library").click();
    await btn("Add · test").click();
    await page.waitForFunction(()=>bible?.Genesis["1"]["1"]==="Test import");
    assert.equal(await page.evaluate(()=>library.length),1);
    assert.equal(await page.evaluate(()=>installedEditions.length),5);
    assert.equal(await page.evaluate(()=>Object.keys(state.marks).length),1);
    await page.locator("#file").setInputFiles({
      name: "Speech sample.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ Matt: { 9: {
        11: "The Pharisees saw this.",
        12: 'On hearing it, Jesus said: "Healthy people seldom need a physician, but sick people do.',
      } } })),
    });
    await btn("Review import").click();
    await btn("Save edition").click();
    await page.waitForFunction(() => ref.edition === "Speech sample");
    await page.locator("#menu").click();
    await btn("Appearance").click();
    await page.getByLabel("Words of Jesus in red").check();
    await page.locator("#close").click();
    await goTo("Matt","9","12");
    const importedSpeech = page.locator('#pages .verse[data-v="12"] .speech');
    await importedSpeech.waitFor();
    assert.equal(await importedSpeech.textContent(), "Healthy people seldom need a physician, but sick people do.");
    await page.reload();
    await importedSpeech.waitFor();
    assert.equal(await page.locator('#pages .verse[data-v="11"] .speech').count(), 0);
    await page.locator("#file").setInputFiles({
      name: "Chapter edition.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({metadata:{name:"Chapter edition"},verses:[
        {book_name:"Luke",chapter:5,verse:36,text:"He told them a parable. Listen.",heading:"The parable",wordsOfJesus:[24,30]},
      ]})),
    });
    await btn("Review import").click();
    await btn("Save edition").click();
    await page.waitForFunction(() => ref.edition === "Chapter edition");
    await page.getByRole("heading",{name:"The parable"}).waitFor();
    assert.equal(await page.locator("#pages .speech").textContent(),"Listen");
    const verse = page.locator('#pages [data-book="Luke"][data-v="36"]');
    await verse.focus();
    await verse.press("Enter");
    await btn("Add note").click();
    const editor = page.getByRole("textbox",{name:"Margin note"});
    await editor.fill("Typed observation.");
    await page.evaluate(() => {
      noteDictation = {id:1,input:document.querySelector(".note-input")};
      window.noteVoiceResult(1,"Dictated observation.");
    });
    await page.touchscreen.tap(2,2);
    await page.locator("#sheet").waitFor({state:"hidden"});
    await verse.press("Enter");
    await btn("Add note").click();
    assert.equal(await editor.inputValue(),"Typed observation. Dictated observation.");
    await btn("Save note").click();
    await page.reload();
    await verse.locator(".note-marker").tap();
    await btn("Margin notes").click();
    await btn("Typed observation. Dictated observation.").click();
    await editor.fill("Edited note.");
    await btn("Save note").click();
    await page.locator("#menu").click();
    await btn("Saved passages").click();
    await page.getByRole("button",{name:/Luke 5:36.*Edited note/}).click();
    await btn("Delete note").click();
    await btn("Delete note").click();
    await verse.locator(".note-marker").waitFor({state:"detached"});
    await page.locator("#file").evaluate(input => { input.multiple = true; });
    const batch = {name:"Batch.json",mimeType:"application/json",buffer:Buffer.from(
      JSON.stringify({metadata:{name:"Batch"},verses:[
        {book_name:"Luke",chapter:5,verse:36,text:"Listen here.",heading:"From batch",wordsOfJesus:[0,6]},
      ]}))};
    await page.locator("#file").setInputFiles([
      batch, {...batch,name:"Same text.json"},
      {name:"Broken.json",mimeType:"application/json",buffer:Buffer.from("{")},
    ]);
    await page.getByRole("dialog", { name: "Bibles ready to review" }).waitFor();
    await btn("Review import").click();
    await page.getByRole("dialog", { name: "Import Bible editions" }).getByText(/Broken\.json/).waitFor();
    await btn("Import all").click();
    await page.waitForFunction(() => library.includes("Batch"));
    assert.equal(await page.evaluate(() => installedEditions.filter(id => id.startsWith("Batch")).length),1);
    assert.equal(await page.evaluate(() => ref.edition),"Chapter edition");
    await edition("Batch");
    await page.getByRole("heading",{name:"From batch"}).waitFor();
    assert.equal(await page.locator("#pages .speech").textContent(),"Listen");
    await add("World English Bible (66 books)");
    await edition("World English Bible");
    await goTo("Luke","5","36");
    const webSection = page.getByRole("heading",{name:"The Patches and the Wineskins"});
    await webSection.waitFor();
    const webSpeech = page.locator('#pages [data-book="Luke"][data-ch="5"][data-v="36"] .speech');
    await webSpeech.waitFor();
    assert.match(await webSpeech.textContent(), /^No one puts a piece/);
    const reference = webSection.locator("..").getByRole("button",{name:"Matthew 9:16–17"});
    await reference.click();
    await page.waitForFunction(() => ref.book==="Matthew" && ref.ch==="9" && ref.v==="16");
    await goTo("Genesis","1","1");
    const creation = page.getByRole("heading",{name:"The Creation",exact:true});
    await creation.locator("..").getByRole("button",{name:"John 1:1–5"}).click();
    await page.waitForFunction(() => ref.book==="John" && ref.ch==="1" && ref.v==="1");
    await goTo("Revelation","22","1");
    await page.getByRole("heading",{name:"The River of Life",exact:true}).waitFor();
    await edition("Chapter edition");
    await page.reload();
    await page.getByRole("heading",{name:"The parable"}).waitFor();
    assert.equal(await page.locator("#pages .speech").textContent(),"Listen");
    if (process.env.BIBLE_IMPORT_TEST_FOLDER) {
      const folder = process.env.BIBLE_IMPORT_TEST_FOLDER;
      const files = fs.readdirSync(folder).filter(name => name.endsWith(".json"));
      assert.equal(files.length, 7);
      await page.locator("#file").evaluate(input => { input.multiple = true; });
      await page.locator("#file").setInputFiles(files.map(name => path.join(folder,name)));
      await btn("Review import").click({timeout:60000});
      await btn("Import all").click();
      await page.waitForFunction(names => names.every(name => library.includes(name)),
        files.map(name => name.replace(/\.json$/i,"")), {timeout:60000});
    }
    if (process.env.BIBLE_REVISION_TEST_FOLDER) {
      async function importPreviousEdition(key) {
        await page.locator("#file").setInputFiles(path.join(process.env.BIBLE_REVISION_TEST_FOLDER, `library-${key}.json`));
        await btn("Review import").click();
        await btn("Save edition").click();
        await page.waitForFunction(id => ref.edition === id, `library-${key}`);
      }
      async function bookmark() {
        await page.evaluate(() => actions(ref));
        await btn("Bookmark").click();
      }
      await importPreviousEdition("web");
      await goTo("Romans", "16", "25");
      await bookmark();
      await page.evaluate(() => {
        actions(ref);
        selected.end = "27";
        putMark("highlight", "Sage");
      });
      await page.evaluate(() => actions(ref));
      await btn("Add note").click();
      await page.getByLabel("Margin note", { exact: true }).fill("Saved at the old WEB reference");
      await btn("Save note").click();
      await edition("World English Bible");
      assert.equal(await page.evaluate(() => describe(ref)), "Romans 14:24");
      for (const verse of [24, 25, 26])
        await page.locator(`[data-book="Romans"][data-ch="14"][data-v="${verse}"] mark`).waitFor();
      await page.locator('[data-book="Romans"][data-ch="14"][data-v="24"] .note-marker').waitFor();
      await page.locator("#menu").click();
      await btn("Compare translations").click();
      await btn("library-web").click();
      assert.match(await page.locator('[data-book="Romans"][data-ch="14"][data-v="24"] .other').textContent(), /Now to him who is able/);
      await btn("Exit comparison").click();
      await edition("library-web");
      assert.equal(await page.evaluate(() => describe(ref)), "Romans 16:25");

      if (!await page.evaluate(name => library.includes(name), cp)) await add(cp + " (73 books)");
      await importPreviousEdition("cpdv");
      await goTo("2 Samuel", "13", "39");
      await bookmark();
      await goTo("Esther", "1", "1");
      await bookmark();
      await edition(cp);
      assert.equal(await page.evaluate(() => describe(ref)), "Esther 3:1");
      await page.locator("#edition").click();
      await btn("Browse available Bibles").click();
      await btn("Added · library-cpdv").click();
      await btn("Add · library-cpdv").waitFor();
      await page.locator("#close").click();
      if (!await page.evaluate(name => library.includes(name), bsb)) await add(bsb + " (66 books)");
      await edition(bsb);
      await page.locator("#menu").click();
      await btn("Saved passages").click();
      await btn("Esther 1:1 · Bookmark · library-cpdv").click();
      await page.waitForFunction(name => ref.edition === name && describe(ref) === "Esther 3:1", cp);
      await page.locator("#menu").click();
      await btn("Saved passages").click();
      await btn("2 Samuel 13:39 · Bookmark · library-cpdv").click();
      await page.getByText("Open the original edition for 2 Samuel 13:39 · library-cpdv").waitFor();
      assert.equal(await page.evaluate(() => describe(ref)), "Esther 3:1");
      await page.locator("#close").click();
      await page.evaluate(() => {
        const mark = Object.values(state.marks).find(m => m.kind === "bookmark" && m.book === "Esther");
        state.position = { edition: mark.edition, hash: mark.hash, book: mark.book, ch: mark.ch, v: mark.v, time: Date.now() };
        save("preview", false);
        persist();
      });
      await page.reload();
      await page.waitForFunction(name => bible && ref.edition === name && describe(ref) === "Esther 3:1", cp);
      console.log("PASS publisher revision lookup for saved marks, margin notes, comparison, and reading position.");
    }
    const fresh = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
    await fresh.goto("http://127.0.0.1:" + server.address().port + "/index.html");
    await fresh.locator("#file").setInputFiles(testImport);
    const firstImport = fresh.getByRole("dialog", { name: "Import Bible", exact: true });
    await firstImport.waitFor();
    const firstPrompt = await firstImport.boundingBox();
    assert(Math.abs(firstPrompt.y + firstPrompt.height / 2 - 400) < 20);
    await firstImport.getByRole("button", { name: "Save edition" }).click();
    await fresh.getByRole("button", { name: "Start reading", exact: true }).waitFor();
    await fresh.close();
    console.log(
      "PASS first-start dismissal, help and demo playback, persisted study return, picker selections, remote dismissal, mapped Psalm highlight and recolor, English tap Greek/Hebrew/examples, canceled and centered imports.",
    );
  } finally {
    await browser?.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

