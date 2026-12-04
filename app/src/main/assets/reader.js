"use strict";
const $ = (id) => document.getElementById(id),
  viewport = $("viewport"),
  pages = $("pages"),
  sheet = $("sheet"),
  content = $("content");
const read = (key, fallback) =>
  JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const prefs = read("appearance", {
  size: 21,
  face: "Georgia,serif",
  leading: 1.65,
  mode: "scroll",
  night: false,
  texture: false,
  color: "Butter",
});
let state = read("study", { version: 1, marks: {}, position: null }),
  ref = read("local-place", null),
  preview = read("preview", false);
let db,
  library = [],
  bible,
  editionSpeech,
  editionHeadings,
  bundledHeadings = {},
  compareSpeech,
  compare = null,
  compareName = "",
  compareHash = "",
  chapters = [],
  revision = 0,
  scrollTimer,
  writeTimer,
  pendingRemote = null;
let editionHash = "",
  syncAnchor = read("study-anchor", null);
let selected,
  rangeStart = null,
  results = [],
  resultIndex = -1,
  lastQuery = "",
  wholeWord = false,
  scanToken = 0,
  importKind = "bible";
let syncStatus = read("sync-status", "Reading on this device"),
  busySync = false;
const native = window.Reader;
const hiddenEditions = new Set(read("hidden-editions", []));
let installedEditions = [];
let offerGettingStarted = false;
async function refreshLibrary() {
  installedEditions = await transact("readonly", s => s.getAllKeys());
  library = installedEditions.filter(id => !hiddenEditions.has(id));
}
function setEditionVisible(id, visible) {
  if (visible) hiddenEditions.delete(id);
  else hiddenEditions.add(id);
  save("hidden-editions", [...hiddenEditions]);
  library = installedEditions.filter(name => !hiddenEditions.has(name));
}
function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function btn(label, fn, parent = content, cls) {
  const b = element("button", label, cls);
  b.type = "button";
  b.onclick = () => Promise.resolve().then(fn).catch(fail);
  parent.append(b);
  return b;
}
function dialog(title, centered = false) {
  sheet.classList.remove("bubble");
  sheet.classList.toggle("centered-sheet", centered);
  sheet.style.removeProperty("top");
  sheet.style.removeProperty("left");
  if (!sheet.open) sheet.showModal();
  $("heading").textContent = title;
  content.textContent = "";
  sheet.scrollTop = 0;
  return content;
}
function closeSheet() {
  if (sheet.open) sheet.close();
}
function outsideSheet(event) {
  if (event.target !== sheet) return false;
  const {left, right, top, bottom} = sheet.getBoundingClientRect();
  return event.clientX < left || event.clientX > right ||
    event.clientY < top || event.clientY > bottom;
}
let startedOutside = false;
sheet.addEventListener("pointerdown", event => { startedOutside = outsideSheet(event); });
sheet.addEventListener("click", event => {
  if (startedOutside && outsideSheet(event)) closeSheet();
  startedOutside = false;
});
function tell(msg) {
  $("notice").textContent = msg;
  $("notice").hidden = false;
  clearTimeout(tell.timer);
  tell.timer = setTimeout(() => ($("notice").hidden = true), 3200);
}
function fail(err) {
  dialog("Reader message");
  content.append(element("p", err.message || String(err)));
  btn("Close", closeSheet);
}
function line(label, input) {
  const l = element("label", label);
  l.append(input);
  content.append(l);
  return input;
}
function choose(label, values, current, fn) {
  const s = element("select");
  for (const [id, name] of values) {
    const o = element("option", name);
    o.value = id;
    s.add(o);
  }
  s.value = current;
  s.onchange = () => Promise.resolve(fn(s.value)).catch(fail);
  return line(label, s);
}
function grid(items, fn, current) {
  const g = element("div", undefined, "grid");
  content.append(g);
  for (const v of items) {
    const choice = btn(v === current ? "✓ " + v : v, () => fn(v), g);
    if (v === current) choice.setAttribute("aria-current", "true");
  }
}
function transact(mode, op) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("editions", mode),
      r = op(tx.objectStore("editions"));
    tx.oncomplete = () => resolve(r.result);
    tx.onerror = tx.onabort = () =>
      reject(tx.error || Error("Library write failed."));
  });
}
async function boot() {
  db = await new Promise((ok, no) => {
    const r = indexedDB.open("ivory-library", 2);
    r.onupgradeneeded = () => {
      const store = r.result.objectStoreNames.contains("editions")
        ? r.transaction.objectStore("editions")
        : r.result.createObjectStore("editions", { keyPath: "id" });
      if (!store.indexNames.contains("hash")) store.createIndex("hash", "hash");
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  await refreshLibrary();
  offerGettingStarted = !installedEditions.length && !ref && !read("getting-started-seen", false);
  const [mapResponse, revisionResponse, sections, bereanHeadings] = await Promise.all([
    fetch("verse-maps.json"), fetch("revision-maps.json"),
    fetch("section-headings.json"), fetch("berean-headings.json"),
  ]);
  if (mapResponse.ok) verseMaps = await mapResponse.json();
  if (revisionResponse.ok) revisionMaps = await revisionResponse.json();
  if (sections.ok) bundledHeadings = await sections.json();
  if (bereanHeadings.ok) {
    const data = await bereanHeadings.json();
    Object.assign(bundledHeadings, data);
    bereanHash = Object.keys(data)[0];
    for (const [address, heading] of Object.entries(data[bereanHash] || {})) {
      const [book, ch, v] = address.split("/");
      if (!bereanSections.has(book)) bereanSections.set(book, []);
      bereanSections.get(book).push({book, ch, v, heading});
    }
  }
  applyAppearance();
  $("browseFirst").disabled = false;
  if (library.length) {
    const r = preview || dismissedPosition(state.position) ? ref : state.position || ref;
    const localId = await editionFor(r);
    if (r && !localId) {
      await openEdition(
        library.includes(ref?.edition) ? ref.edition : library[0],
        ref,
      );
      if (!hiddenEditions.has(r.edition)) offerPosition(r);
    } else await openEdition(localId || library[0], r);
  }
}
async function editionFor(r) {
  if (!r) return null;
  if (r.hash) {
    const id = await transact("readonly", (s) =>
      s.index("hash").getKey(r.hash),
    );
    if (library.includes(id)) return id;
    const alternatives = revisionMaps?.editions[r.hash];
    if (alternatives) {
      for (const hash of Object.keys(alternatives)) {
        const candidate = await transact("readonly", (s) => s.index("hash").getKey(hash));
        if (library.includes(candidate) && revisionTarget(r, hash, candidate)) return candidate;
      }
      return null;
    }
    if (id) return null;
  }
  return library.includes(r.edition) ? r.edition : null;
}
function firstRef(id, data) {
  const book = Object.keys(data)[0],
    ch = numbers(data[book])[0];
  return { edition: id, book, ch, v: numbers(data[book][ch])[0] };
}
async function openEdition(id, where) {
  if (hiddenEditions.has(id)) throw Error("Add this translation to your list to open it.");
  const record = await transact("readonly", (s) => s.get(id));
  if (!record) throw Error("Import this edition first.");
  const mapped = revisionTarget(where, record.hash, id);
  const data = record.data,
    target = mapped ? { ...mapped, edition: id } : firstRef(id, data);
  if (where && !mapped) tell("No verified match for " + describe(where) + " in this revision.");
  if (
    !data[target.book]?.[target.ch] ||
    !Object.prototype.hasOwnProperty.call(
      data[target.book][target.ch],
      target.v,
    )
  ) {
    if (where) tell("This edition does not contain the exact reference.");
    Object.assign(target, firstRef(id, data));
  }
  bible = data;
  editionHash = record.hash;
  editionSpeech = record.speech;
  editionHeadings = record.headings;
  ref = { ...target, hash: editionHash };
  chapters = Object.keys(data).flatMap((book) =>
    numbers(data[book]).map((ch) => ({ book, ch })),
  );
  $("reading").hidden = false;
  $("welcome").hidden = true;
  $("edition").hidden = false;
  $("edition").textContent = id;
  $("edition").title = id;
  $("pages").lang = "en";
  render();
  keepPlace(false);
  if (offerGettingStarted) {
    offerGettingStarted = false;
    save("getting-started-seen", true);
    gettingStarted(true);
  }
}
function describe(r) {
  return r.book + " " + r.ch + ":" + r.v;
}
function applyAppearance() {
  document.body.classList.toggle("night", prefs.night);
  document.body.classList.toggle("flip", prefs.mode === "flip");
  document.body.classList.toggle("texture", prefs.texture);
  const css = document.documentElement.style;
  css.setProperty("--size", prefs.size + "px");
  css.setProperty("--leading", prefs.leading);
  css.setProperty("--face", prefs.face);
}
function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
function stamp() {
  return Date.now();
}
function persist() {
  save("study", state);
  if (native) native.stage(JSON.stringify(state));
  if (read("drive-active", false)) {
    syncStatus = "Changes saved on this device";
    save("sync-status", syncStatus);
    clearTimeout(writeTimer);
    writeTimer = setTimeout(() => sync(false), 3500);
  }
}
function keepPlace(activity) {
  if (!ref) return;
  save("local-place", ref);
  save("preview", preview);
  if (activity && !preview) {
    pendingRemote = null;
    $("resumeBar").hidden = true;
    state.position = { ...ref, time: stamp() };
    persist();
  }
}
function setPreview() {
  if (!preview && ref) {
    syncAnchor = { ...ref };
    save("study-anchor", syncAnchor);
    if (!state.position) {
      state.position = { ...ref, time: stamp() };
      persist();
    }
    preview = true;
    save("preview", true);
  }
}
function updateBar() {
  if (!ref) return;
  $("return").hidden = !preview;
  $("passage").textContent = ref.book + " " + ref.ch;
  $("location").textContent = (preview ? "Study · " : "") + describe(ref);
}
function idx(r) {
  return chapters.findIndex((c) => c.book === r.book && c.ch === r.ch);
}
let verseMaps, revisionMaps;
const reverseBooks = new Map();
const bereanSections = new Map();
const projectedSections = new Map();
let bereanHash;
function revisionMap(from, to) {
  return revisionMaps?.editions[from]?.[to];
}
function revisionTarget(ref, hash, edition) {
  if (!ref || !revisionMap(ref.hash, hash)) return ref;
  const target = projectMark({ ...ref, end: ref.end || ref.v }, hash, edition);
  if (target && !ref.end) delete target.end;
  return target;
}
function mappedVerse(runs, verse) {
  const run = runs?.find(([first, last]) => verse >= first && verse <= last);
  return run && [run[2], run[3] + verse - run[0]];
}
function projectRange(m, hash, edition, lookup) {
  let start, end;
  for (let verse = Number(m.v); verse <= Number(m.end); verse++) {
    const mapped = lookup(verse);
    if (!mapped || (end && (mapped[0] !== end[0] || mapped[1] !== end[1] + 1))) return null;
    if (!start) start = mapped;
    end = mapped;
  }
  return start && { ...m, ch: String(start[0]), v: String(start[1]), end: String(end[1]), hash, edition };
}
function projectMark(m, hash, edition) {
  if (m.hash ? m.hash === hash : m.edition === edition) return m;
  const revision = revisionMap(m.hash, hash);
  if (revision) {
    const runs = revisionMaps.runs[revision[m.book]?.[m.ch]];
    return projectRange(m, hash, edition, verse => mappedVerse(runs, verse));
  }
  const source = verseMaps?.editions[m.hash]?.[m.book];
  const target = verseMaps?.editions[hash]?.[m.book];
  if (!source || !target) return null;
  const key = hash + "/" + m.book;
  if (!reverseBooks.has(key)) {
    const reverse = new Map();
    target.forEach((index, chapter) => {
      for (const [first,last,ch,v] of verseMaps.runs[index])
        for (let n = first; n <= last; n++) {
          const id = ch + ":" + (v + n - first);
          reverse.set(id, reverse.has(id) ? null : [chapter + 1, n]);
        }
    });
    reverseBooks.set(key, reverse);
  }
  const runs = verseMaps.runs[source[Number(m.ch) - 1]];
  const reverse = reverseBooks.get(key);
  return projectRange(m, hash, edition, verse => {
    const mapped = mappedVerse(runs, verse);
    return mapped && reverse.get(mapped.join(":"));
  });
}
function sectionHeadings(book) {
  const cacheKey = editionHash + "/" + book;
  if (projectedSections.has(cacheKey)) return projectedSections.get(cacheKey);
  const headings = new Map();
  if (editionHash !== bereanHash && verseMaps?.editions[editionHash]) {
    const project = (book, ch, v, end = v) =>
      projectMark({book, ch, v, end, hash: bereanHash}, editionHash, ref.edition);
    for (const {ch, v, heading} of bereanSections.get(book) || []) {
      const target = project(book, ch, v);
      if (!target) continue;
      const references = heading.references.flatMap(label => {
        const match = /^(.+?) (\d+):(\d+)(?:[–-](\d+))?$/.exec(label);
        if (!match) return [];
        const [, name, chapter, first, last] = match;
        const nameInReader = name === "Psalm" ? "Psalms" : name;
        const destination = project(nameInReader, chapter, first, last);
        if (!destination) return [];
        const {ch, v, end} = destination;
        return `${nameInReader} ${ch}:${v}${v === end ? "" : "–" + end}`;
      });
      headings.set([book, target.ch, target.v].join("/"), {title: heading.title, references});
    }
  }
  projectedSections.set(cacheKey, headings);
  return headings;
}
function refreshHighlights() {
  if (!bible) return;
  for (const section of pages.children) {
    const replacement = makeChapter(+section.dataset.index);
    const old = section.querySelectorAll(".verse");
    replacement
      .querySelectorAll(".verse")
      .forEach((p, i) => {
        old[i].setAttribute("aria-label", p.getAttribute("aria-label"));
        old[i].firstChild.replaceWith(p.firstChild);
      });
  }
}
function makeChapter(i) {
  const { book, ch } = chapters[i],
    s = element("section", undefined, "chapter");
  s.dataset.index = i;
  s.append(element("h2", book + " " + ch));
  if (compare) {
    const labels = element("div", undefined, "parallel column-head");
    labels.append(
      element("strong", ref.edition),
      element("strong", compareName),
    );
    s.append(labels);
  }
  const visible = Object.values(state.marks).filter(m => !m.deleted && m.kind === "highlight" && m.book === book)
    .map(m => projectMark(m, editionHash, ref.edition)).filter(m => m && m.ch === ch);
  const noteStarts = new Set(Object.values(state.notes || {})
    .filter(note => !note.deleted && note.book === book)
    .map(note => projectMark(note, editionHash, ref.edition))
    .filter(note => note?.ch === ch).map(note => note.v));
  const projected = sectionHeadings(book);
  for (const v of numbers(bible[book][ch])) {
    const key = [book,ch,v].join("/");
    const bundled = bundledHeadings[editionHash]?.[key] || projected.get(key);
    const saved = editionHeadings?.[key];
    const title = saved?.title || saved || bundled?.title;
    if (title) {
      const block = element("div", undefined, "section-heading");
      block.append(element("h3", title));
      const references = saved?.references?.length ? saved.references :
        (!saved || bundled?.title === title ? bundled?.references : []);
      if (references?.length) {
        const links = element("div", undefined, "section-references");
        for (const label of references) {
          if (links.childNodes.length) links.append(" · ");
          const match = /^(.+?)\s+(\d+)[:.](\d+)/.exec(label);
          if (match && bible[match[1]]?.[match[2]]?.[match[3]]) {
            const link = element("button",label);
            link.onclick = () => go(match[1],match[2],match[3],true);
            links.append(link);
          } else links.append(label);
        }
        block.append(links);
      }
      s.append(block);
    }
    const p = element("p", undefined, "verse");
    Object.assign(p.dataset, { book, ch, v });
    p.tabIndex = 0;
    p.setAttribute("role", "button");
    p.setAttribute(
      "aria-label",
      "Verse " + v + ". " + bible[book][ch][v] +
        (noteStarts.has(v) ? ". Has a margin note. Verse actions" : ". Verse actions"),
    );
    const left = element("span");
    left.append(element("sup", v));
    const mark = visible
      .filter(m => +m.v <= +v && +m.end >= +v)
      .sort((a, b) => b.time - a.time)[0];
    const words = element(mark ? "mark" : "span", bible[book][ch][v]);
    colorSpeech(words, bible[book][ch][v], book, ch, v, editionHash, editionSpeech).catch(fail);
    if (mark) words.style.backgroundColor = colors[mark.color];
    words.classList.add("scripture-words");
    left.append(words);
    if (noteStarts.has(v)) {
      const marker = element("span", "Note", "note-marker");
      marker.setAttribute("aria-hidden", "true");
      left.append(marker);
    }
    p.append(left);
    if (compare) {
      p.classList.add("parallel");
      const parallel = revisionTarget({ book, ch, v, hash: editionHash }, compareHash, compareName);
      const otherText = parallel && compare[parallel.book]?.[parallel.ch]?.[parallel.v];
      const other = element("span", otherText ?? "—", "other");
      p.append(other);
      if (parallel)
        colorSpeech(other, otherText, parallel.book, parallel.ch, parallel.v, compareHash, compareSpeech).catch(fail);
    }
    s.append(p);
  }
  return s;
}
let layingOut = false;
function render() {
  if (!bible) return;
  $("endCompare").hidden = !compare;
  const version = ++revision;
  clearTimeout(scrollTimer);
  layingOut = true;
  const i = idx(ref);
  pages.textContent = "";
  document.documentElement.style.setProperty(
    "--width",
    viewport.clientWidth + "px",
  );
  const low = prefs.mode === "flip" ? i : Math.max(0, i - 1),
    high = prefs.mode === "flip" ? i : Math.min(chapters.length - 1, i + 1);
  for (let j = low; j <= high; j++) pages.append(makeChapter(j));
  const target = [...pages.querySelectorAll(".verse")].find(
    (p) =>
      p.dataset.book === ref.book &&
      p.dataset.ch === ref.ch &&
      p.dataset.v === ref.v,
  );
  viewport.scrollLeft = 0;
  viewport.scrollTop = 0;
  if (target) {
    const atStart = ref.v === numbers(bible[ref.book][ref.ch])[0];
    const section = target.previousElementSibling;
    const anchor = atStart ? target.parentElement.querySelector("h2") :
      section?.classList.contains("section-heading") ? section : target;
    const rect = anchor.getClientRects()[0],
      bounds = viewport.getBoundingClientRect();
    if (prefs.mode === "flip")
      viewport.scrollLeft =
        Math.floor((rect.left - bounds.left + 1) / viewport.clientWidth) *
        viewport.clientWidth;
    else viewport.scrollTop = rect.top - bounds.top;
  }
  updateBar();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (version === revision) layingOut = false;
    }),
  );
}
function capture() {
  if (!ref || layingOut) return;
  const box = viewport.getBoundingClientRect();
  const first = [...pages.querySelectorAll(".verse")].find((p) =>
    [...p.getClientRects()].some(
      (r) =>
        r.bottom > box.top + 3 &&
        r.top < box.bottom &&
        r.left < box.right - 2 &&
        r.right > box.left + 2,
    ),
  );
  if (first) {
    const next = { edition: ref.edition, hash: editionHash, ...first.dataset };
    if (describe(next) !== describe(ref)) {
      ref = next;
      updateBar();
      keepPlace(true);
    }
  }
}
viewport.onscroll = () => {
  if (layingOut || pinch) return;
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    capture();
    if (prefs.mode === "flip") return;
    const head = pages.firstElementChild,
      tail = pages.lastElementChild;
    if (!head) return;
    if (viewport.scrollTop < 180 && +head.dataset.index > 0) {
      const old = viewport.scrollHeight;
      pages.prepend(makeChapter(+head.dataset.index - 1));
      viewport.scrollTop += viewport.scrollHeight - old;
    }
    if (
      viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <
        260 &&
      +tail.dataset.index < chapters.length - 1
    )
      pages.append(makeChapter(+tail.dataset.index + 1));
    while (pages.children.length > 5) {
      const a = pages.firstElementChild,
        b = pages.lastElementChild;
      if (
        a.getBoundingClientRect().bottom <
        viewport.getBoundingClientRect().top - viewport.clientHeight
      ) {
        const h = a.offsetHeight;
        a.remove();
        viewport.scrollTop -= h;
      } else if (
        b.getBoundingClientRect().top >
        viewport.getBoundingClientRect().bottom + viewport.clientHeight
      )
        b.remove();
      else break;
    }
  }, 100);
};
function go(book, ch, v, study = false) {
  if (study) setPreview();
  ref = {
    edition: ref.edition,
    hash: editionHash,
    book,
    ch,
    v: v || numbers(bible[book][ch])[0],
  };
  render();
  keepPlace(true);
  closeSheet();
}
function turn(dir) {
  if (!bible) return;
  if (prefs.mode === "scroll") {
    viewport.scrollBy(0, dir * viewport.clientHeight * 0.9);
    return;
  }
  const w = viewport.clientWidth,
    x = viewport.scrollLeft + dir * w;
  if (x >= 0 && x < viewport.scrollWidth - 2) {
    viewport.scrollLeft = x;
    capture();
    return;
  }
  const n = idx(ref) + dir;
  if (n < 0 || n >= chapters.length) return;
  const { book, ch } = chapters[n];
  const vs = numbers(bible[book][ch]);
  go(book, ch, dir > 0 ? vs[0] : vs[vs.length - 1]);
}
let focusedVerse = null;
sheet.addEventListener("close", () => {
  if (focusedVerse) {
    focusedVerse.focus({ preventScroll: true });
    focusedVerse = null;
  }
});
let pressTimer,
  touchOrigin,
  consumed = false;
let pinch = null;
const fingerDistance = (touches) =>
  Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY,
  );
viewport.addEventListener(
  "touchstart",
  (e) => {
    if (e.touches.length !== 2 || !ref) return;
    e.preventDefault();
    clearTimeout(pressTimer);
    clearTimeout(scrollTimer);
    touchOrigin = null;
    consumed = true;
    capture();
    pinch = {
      distance: Math.max(1, fingerDistance(e.touches)),
      size: prefs.size,
      anchor: { ...ref },
      next: prefs.size,
    };
    layingOut = true;
  },
  { passive: false },
);
viewport.addEventListener(
  "touchmove",
  (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    pinch.next = Math.max(
      16,
      Math.min(
        38,
        Math.round((pinch.size * fingerDistance(e.touches)) / pinch.distance),
      ),
    );
    document.documentElement.style.setProperty("--size", pinch.next + "px");
  },
  { passive: false },
);
function finishPinch(e) {
  if (!pinch || e.touches.length >= 2) return;
  prefs.size = pinch.next;
  ref = pinch.anchor;
  pinch = null;
  save("appearance", prefs);
  applyAppearance();
  render();
}
viewport.addEventListener("touchend", finishPinch);
viewport.addEventListener("touchcancel", finishPinch);
pages.onpointerdown = (e) => {
  const p = e.target.closest(".verse");
  if (!p) return;
  touchOrigin = { x: e.clientX, y: e.clientY };
  consumed = false;
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    consumed = true;
    actions(p.dataset);
  }, 500);
};
pages.onpointermove = (e) => {
  if (
    touchOrigin &&
    Math.hypot(e.clientX - touchOrigin.x, e.clientY - touchOrigin.y) > 10
  ) {
    consumed = true;
    clearTimeout(pressTimer);
  }
};
pages.onpointerup = (e) => {
  clearTimeout(pressTimer);
  if (touchOrigin && !sheet.open && !pinch && prefs.mode === "flip") {
    const dx = e.clientX - touchOrigin.x;
    if (Math.abs(dx) > 38 && Math.abs(dx) > Math.abs(e.clientY - touchOrigin.y))
      turn(dx < 0 ? 1 : -1);
  }
  touchOrigin = null;
};
pages.onpointercancel = () => {
  clearTimeout(pressTimer);
  touchOrigin = null;
};
pages.oncontextmenu = (e) => {
  e.preventDefault();
  clearTimeout(pressTimer);
  const p = e.target.closest(".verse");
  if (p && !sheet.open) actions(p.dataset);
};
pages.onclick = (e) => {
  const p = e.target.closest(".verse");
  if (p && (e.detail === 0 || rangeStart || (!consumed && e.target.closest(".note-marker")))) actions(p.dataset);
  else if (p && !consumed && !sheet.open) tapEnglishWord(e,p).catch(fail);
};
pages.onkeydown = (e) => {
  const p = e.target.closest(".verse");
  if (p && ["Enter", " "].includes(e.key)) {
    e.preventDefault();
    actions(p.dataset);
  }
};
function bookPicker() {
  if (!bible) return pickFile("bible");
  dialog("Choose a book");
  grid(Object.keys(bible), (book) => {
    dialog(book);
    grid(numbers(bible[book]), (ch) => {
      dialog(book + " " + ch);
      btn("Open chapter", () => {
        go(book, ch);
      });
      grid(numbers(bible[book][ch]), (v) => {
        go(book, ch, v);
      }, book === ref.book && ch === ref.ch ? ref.v : null);
    }, book === ref.book ? ref.ch : null);
  }, ref.book);
}
async function editions(study = false, at = ref) {
  dialog("Bible editions");
  for (const id of library)
    btn((id === ref?.edition ? "✓ " : "") + id, async () => {
      let target = at;
      if (at) {
        const candidate = await transact("readonly", (s) => s.get(id));
        const mapped = projectMark({...at, end:at.end || at.v}, candidate.hash, id);
        if (mapped) target = { ...at, ch: mapped.ch, v: mapped.v, hash: candidate.hash,
          ...(at.end ? { end: mapped.end } : {}) };
        if (study && ((!mapped && revisionMap(at.hash, candidate.hash)) || !candidate.data[target.book]?.[target.ch]?.[target.v])) {
          tell("This passage is unavailable in that edition.");
          return;
        }
      }
      if (study) setPreview();
      closeSheet();
      await openEdition(id, target);
      keepPlace(true);
    });
  btn("Browse available Bibles", catalog);
  btn("Import Bible…", () => pickFile("bible"));
}
async function catalog() {
  const response = await fetch("library-index.json");
  if (!response.ok) throw Error("Could not open the Bible catalog.");
  const entries = await response.json();
  const buttons = await Promise.all(entries.map(entry =>
    transact("readonly", store => store.index("hash").getKey(entry.hash))
  ));
  dialog("Available Bibles");
  content.append(element("p", "Tap Added to hide a translation from your list. Tap Add to show it again."));
  function row(label, installedId, entry) {
    const added = library.includes(installedId);
    const button = btn((added ? "Added · " : "Add · ") + label, async () => {
      for (const sibling of content.querySelectorAll("button")) sibling.disabled = true;
      if (added) {
        setEditionVisible(installedId, false);
        if (compareName === installedId || ref?.edition === installedId) {
          compare = null;
          compareName = compareHash = "";
        }
        if (ref?.edition === installedId && bible) {
          if (library.length) {
            const next = await transact("readonly", s => s.get(library[0]));
            const target = projectMark({...ref,end:ref.v}, next.hash, next.id);
            await openEdition(next.id, target || ref);
          } else {
            clearTimeout(scrollTimer);
            rangeStart = null;
            preview = false;
            save("preview", false);
            bible = null;
            chapters = [];
            pages.replaceChildren();
            $("edition").hidden = $("reading").hidden = true;
            $("welcome").hidden = false;
            $("passage").textContent = "Bible Reader";
          }
        } else if (bible) render();
        if (results.some(result => result.edition === installedId)) {
          results = [];
          resultIndex = -1;
        }
        await catalog();
        tell("Hidden from your translation list");
        return;
      }
      let id = installedId;
      if (!id) {
        button.textContent = "Adding " + label + "…";
        const response = await fetch("library-" + entry.key + ".json");
        if (!response.ok) throw Error("Could not open " + entry.title);
        id = await saveCatalogBible(entry, await response.json());
        await refreshLibrary();
      }
      setEditionVisible(id, true);
      if (entry?.key === "oshb") save("hebrew-source", id);
      if (!bible) {
        closeSheet();
        await openEdition(id, ref || read("local-place", null));
        keepPlace(true);
      } else await catalog();
      tell("Added to your translation list");
    });
    button.setAttribute("aria-pressed", String(added));
  }
  entries.forEach((entry, i) => row(entry.title + (entry.books ? " (" + entry.books + " books)" : ""), buttons[i], entry));
  const imports = installedEditions.filter(id => !buttons.includes(id));
  if (imports.length) content.append(element("h3", "Imported editions"));
  for (const id of imports) row(id, id, null);
  btn("Edition credits", () => {
    dialog("Edition credits");
    for (const entry of entries)
      content.append(element("h3", entry.title), element("p", entry.credit));
    btn("Word links and verse numbering", studyCredits);
    btn("Back to available Bibles", catalog);
  });
}
function saveCatalogBible(entry, data) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("editions", "readwrite");
    const store = tx.objectStore("editions");
    const match = store.index("hash").getKey(entry.hash);
    let id;
    match.onsuccess = () => {
      id = match.result;
      if (id) return;
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        id = entry.title;
        for (let n = 2; keys.result.includes(id); n++)
          id = entry.title + " (" + n + ")";
        store.add({id, data, hash: entry.hash});
      };
    };
    tx.oncomplete = () => resolve(id);
    tx.onabort = () => reject(tx.error || Error("Could not save the edition."));
  });
}
function pickFile(kind) {
  importKind = kind;
  $("file").multiple = kind === "bible";
  $("file").value = "";
  $("file").click();
}
$("file").onchange = () => {
  const files = Array.from($("file").files);
  return importKind === "bible" && files.length > 1
    ? receiveEditions(files) : receiveFile(files[0]);
};
function readBibleFile(file, progress) {
  const worker = new Worker("importer.js");
  return new Promise((resolve, reject) => {
    const finish = (payload, error) => {
      worker.terminate();
      if (error) reject(error);
      else resolve(payload);
    };
    $("cancelImport").onclick = () => {
      $("importBar").hidden = true;
      finish(null);
    };
    worker.onmessage = ({data}) => {
      if (data.stage) progress(data);
      else finish(data, data.error && Error(data.error));
    };
    worker.onerror = e => finish(null, Error(e.message));
    worker.postMessage(file);
  });
}
function cancelPendingImport() {
  if (!$("importBar").hidden) $("cancelImport").click();
  if ($("importReady").open) $("importReady").close();
}
function waitForImportReview(multiple = false) {
  $("importBar").hidden = true;
  $("cancelImport").onclick = null;
  const ready = $("importReady");
  $("importReadyHeading").textContent = multiple ? "Bibles ready to review" : "Bible ready to save";
  $("importReadyDetails").textContent = multiple
    ? "Review the files before adding them to your library."
    : "Review the edition name before saving it to your library.";
  ready.returnValue = "";
  return new Promise(resolve => {
    ready.addEventListener("close", () => resolve(ready.returnValue === "review"), { once: true });
    ready.showModal();
  });
}
async function receiveEditions(files) {
  cancelPendingImport();
  closeSheet();
  $("importBar").hidden = false;
  const editions = [], errors = [];
  try {
    for (const [index, file] of files.entries()) {
      $("importStatus").textContent = "Reading " + file.name;
      $("importProgress").value = 100 * index / files.length;
      try {
        const payload = await readBibleFile(file, ({progress}) => {
          $("importProgress").value = (100 * index + progress) / files.length;
        });
        if (!payload) return;
        payload.name = String(payload.name || "").trim() || file.name.replace(/\.json$/i, "");
        editions.push(payload);
      } catch (error) {
        errors.push(file.name + " · " + error.message);
      }
    }
    if (!await waitForImportReview(true)) return;
    dialog("Import Bible editions", true);
    const list = element("ul");
    for (const edition of editions) list.append(element("li", edition.name));
    for (const error of errors) list.append(element("li", error));
    content.append(list);
    if (editions.length) btn("Import all", async () => {
      for (const button of content.querySelectorAll("button")) button.disabled = true;
      const ids = await saveEditions(editions);
      await refreshLibrary();
      for (const id of ids) setEditionVisible(id, true);
      closeSheet();
      if (!bible) {
        await openEdition(ids[0], null);
        keepPlace(true);
      }
      tell(ids.length + (ids.length === 1 ? " Bible ready offline" : " Bibles ready offline"));
    });
    btn("Cancel import", closeSheet);
  } catch (error) {
    $("importBar").hidden = true;
    fail(error);
  }
}
function saveEditions(editions) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("editions", "readwrite");
    const store = tx.objectStore("editions");
    const ids = new Set();
    const keys = store.getAllKeys();
    keys.onsuccess = () => {
      const names = new Set(keys.result);
      function saveNext(index) {
        if (index === editions.length) return;
        const payload = editions[index];
        const match = store.index("hash").get(payload.hash);
        match.onsuccess = () => {
          let id = match.result?.id || payload.name;
          if (!match.result) {
            for (let n = 2; names.has(id); n++) id = payload.name + " (" + n + ")";
            names.add(id);
          }
          ids.add(id);
          const write = store.put({
            id, data: payload.data, hash: payload.hash,
            speech: {...match.result?.speech, ...payload.speech},
            headings: {...match.result?.headings, ...payload.headings},
          });
          write.onsuccess = () => saveNext(index + 1);
        };
      }
      saveNext(0);
    };
    tx.oncomplete = () => resolve([...ids]);
    tx.onabort = () => reject(tx.error || Error("Could not save the editions."));
  });
}
async function openIncoming() {
  const name = native && native.incomingName();
  if (!name) return;
  try {
    const response = await fetch("incoming.json", { cache: "no-store" });
    if (!response.ok) throw Error("Could not open this file.");
    importKind = "bible";
    await receiveFile(
      new File([await response.blob()], name, { type: "application/json" }),
    );
  } catch (e) {
    fail(e);
  } finally {
    native.finishIncoming();
  }
}
window.openIncoming = openIncoming;
async function receiveFile(f) {
  if (!f) return;
  cancelPendingImport();
  try {
    if (importKind === "restore") {
      const data = JSON.parse((await f.text()).replace(/^\uFEFF/, ""));
      validateSnapshot(data);
      state = mergeSnapshots(state, data);
      persist();
      render();
      closeSheet();
      tell("Backup restored");
      return;
    }
    closeSheet();
    $("importBar").hidden = false;
    $("importProgress").value = 0;
    $("importStatus").textContent = "Reading Bible file…";
    const payload = await readBibleFile(f, ({stage, progress}) => {
      $("importStatus").textContent = stage;
      $("importProgress").value = progress;
    });
    if (!payload) return;
    if (bible && !await waitForImportReview()) return;
    $("importBar").hidden = true;
    $("cancelImport").onclick = null;
    dialog("Import Bible", true);
    const name = element("input");
    name.value = payload.name || f.name.replace(/\.json$/i, "");
    line("Edition name", name);
    const duplicate = await transact("readonly", (s) =>
      s.index("hash").getKey(payload.hash),
    );
    if (duplicate) {
      name.value = duplicate;
      name.disabled = true;
    }
    let approvedName = "";
    btn("Cancel import", closeSheet);
    const add = btn("Save edition", async () => {
      const id = name.value.trim();
      if (!id) throw Error("Enter an edition name.");
      if (installedEditions.includes(id) && !duplicate && approvedName !== id) {
        approvedName = id;
        add.textContent = "Confirm replacement of " + id;
        return;
      }
      add.disabled = true;
      await transact("readwrite", (s) => {
        const previous = s.get(id);
        previous.onsuccess = () => {
          const same = previous.result?.hash === payload.hash;
          const speech = { ...(same && previous.result.speech), ...payload.speech };
          const headings = { ...(same && previous.result.headings), ...payload.headings };
          s.put({ id, data: payload.data, hash: payload.hash, speech, headings });
        };
        return previous;
      });
      if (["grc", "he", "heb", "hbo"].includes(payload.language)) {
        sourceName = id;
        save("source-name", id);
      }
      setEditionVisible(id, true);
      await refreshLibrary();
      closeSheet();
      preview = false;
      await openEdition(id, ref);
      keepPlace(true);
      tell("Bible saved for offline reading");
    });
  } catch (e) {
    $("importBar").hidden = true;
    fail(e);
  }
}
function appearance() {
  dialog("Appearance");
  choose(
    "Reading mode",
    [
      ["scroll", "Continuous scroll"],
      ["flip", "Page flip"],
    ],
    prefs.mode,
    (v) => change("mode", v),
  );
  choose(
    "Typeface",
    [
      ["Georgia,serif", "Serif"],
      ["system-ui,sans-serif", "Sans serif"],
      ["monospace", "Monospace"],
    ],
    prefs.face,
    (v) => change("face", v),
  );
  for (const [key, label, min, max, step] of [
    ["size", "Text size", 16, 38, 1],
    ["leading", "Line spacing", 1.2, 2.2, 0.05],
  ]) {
    const s = element("input");
    Object.assign(s, { type: "range", min, max, step, value: prefs[key] });
    line(label, s);
    s.onchange = () => change(key, +s.value);
  }
  for (const [k, l] of [
    ["night", "Night mode"],
    ["texture", "Paper texture"],
    ["jesus", "Words of Jesus in red"],
    ["god", "God’s direct speech in the Old Testament in red"],
  ]) {
    const c = element("input");
    c.type = "checkbox";
    c.checked = prefs[k];
    c.onchange = () => change(k, c.checked);
    line(l, c);
  }
  btn("About red lettering", async () => {
    dialog("About red lettering");
    content.append(element("p", "Red marks matched speech in this edition. Coverage varies by translation. Uncertain passages use the normal text color."));
    const response = await fetch("speech-credits.txt");
    if (!response.ok) throw Error("Could not open source credits.");
    content.append(element("pre", await response.text()));
    btn("Back to Appearance", appearance);
  });
}
function change(k, v) {
  capture();
  prefs[k] = v;
  save("appearance", prefs);
  applyAppearance();
  render();
}
function placeBubble() {
  const anchor = Array.from(pages.querySelectorAll(".verse")).find(
    (p) =>
      p.dataset.book === selected.book &&
      p.dataset.ch === selected.ch &&
      p.dataset.v === selected.v,
  );
  if (!anchor) return;
  sheet.classList.add("bubble");
  const a = anchor.getBoundingClientRect();
  const y =
    a.bottom + sheet.offsetHeight + 6 < innerHeight
      ? a.bottom + 5
      : a.top - sheet.offsetHeight - 5;
  sheet.style.top =
    Math.max(8, Math.min(y, innerHeight - sheet.offsetHeight - 8)) + "px";
  sheet.style.left =
    Math.max(8, Math.min(a.left + 8, innerWidth - sheet.offsetWidth - 8)) +
    "px";
}
function actions(dataset) {
  focusedVerse = Array.from(pages.querySelectorAll(".verse")).find(
    (p) =>
      p.dataset.v === dataset.v &&
      p.dataset.book === dataset.book &&
      p.dataset.ch === dataset.ch,
  );
  selected = {
    edition: ref.edition,
    hash: editionHash,
    book: dataset.book,
    ch: dataset.ch,
    v: dataset.v,
    end: dataset.v,
  };
  if (rangeStart) {
    if (rangeStart.book !== selected.book || rangeStart.ch !== selected.ch) {
      rangeStart = null;
      tell("Select a range within one chapter.");
      return;
    }
    const ends = [rangeStart.v, selected.v].sort((a, b) => a - b);
    selected.v = ends[0];
    selected.end = ends[1];
    rangeStart = null;
  }
  dialog(
    describe(selected) +
      (selected.end !== selected.v ? "–" + selected.end : ""),
  );
  btn("Copy", () => sendText(false));
  btn("Highlight", palette);
  const notes = Object.entries(state.notes || {}).filter(([, note]) => {
    if (note.deleted || note.book !== selected.book) return false;
    const at = projectMark(note, selected.hash, selected.edition);
    return at && at.ch === selected.ch && +at.v <= +selected.end && +at.end >= +selected.v;
  });
  btn(notes.length ? "Margin notes" : "Add note", () => {
    const passage = { ...selected };
    if (!notes.length) return editNote(passage);
    dialog("Margin notes");
    for (const [id, note] of notes)
      btn(note.text, () => editNote(note, id), content, "note-preview");
    btn("Add note", () => editNote(passage));
  });
  btn("Translate", () => editions(true, selected));
  const bookmarks = matching("bookmark");
  btn(bookmarks.length ? "Remove bookmark" : "Bookmark", () => {
    if (!bookmarks.length) return putMark("bookmark", prefs.color);
    for (const [, mark] of bookmarks) {
      mark.deleted = true;
      mark.time = stamp();
    }
    persist();
    closeSheet();
    tell("Bookmark removed");
  });
  btn("Extend selection", () => {
    rangeStart = { ...selected };
    closeSheet();
    tell("Tap the last verse in this chapter");
  });
  btn("Share", () => sendText(true));
  btn("Original language", () => originalWords(selected));
  placeBubble();
}
function sendText(share) {
  const r = selected,
    chapter = bible[r.book][r.ch];
  const text =
    numbers(chapter)
      .filter((v) => +v >= +r.v && +v <= +r.end)
      .map((v) => chapter[v])
      .join(" ") +
    " — " +
    describe(r) +
    (r.end !== r.v ? "–" + r.end : "") +
    " (" +
    r.edition +
    ")";
  if (native) native.sendText(text, share);
  else navigator.clipboard?.writeText(text);
  closeSheet();
  if (!share) tell("Passage copied");
}
function matching(kind) {
  return Object.entries(state.marks).filter(([, m]) => {
    if (m.deleted || m.kind !== kind || m.book !== selected.book) return false;
    const at = projectMark(m, selected.hash, selected.edition);
    return at && at.ch === selected.ch && +at.v <= +selected.v && +at.end >= +selected.end;
  });
}
function palette() {
  dialog("Highlight color");
  for (const name of [
    prefs.color,
    ...Object.keys(colors).filter((n) => n !== prefs.color),
  ]) {
    const b = btn((name === prefs.color ? "✓ " : "") + name, () =>
      putMark("highlight", name),
    );
    const s = element("span", undefined, "swatch");
    s.style.backgroundColor = colors[name];
    b.prepend(s);
    b.setAttribute("aria-pressed", String(name === prefs.color));
  }
  if (matching("highlight").length)
    btn("Remove highlight", () => {
      for (const [, m] of matching("highlight")) {
        m.deleted = true;
        m.time = stamp();
      }
      persist();
      refreshHighlights();
      closeSheet();
    });
  placeBubble();
}
function putMark(kind, color) {
  const old = matching(kind)[0];
  if (old) {
    old[1].color = color;
    old[1].time = stamp();
  } else
    state.marks[newId()] = {
      ...selected,
      kind,
      color,
      deleted: false,
      time: stamp(),
    };
  prefs.color = color;
  save("appearance", prefs);
  persist();
  refreshHighlights();
  closeSheet();
  tell(kind === "highlight" ? "Highlighted" : "Bookmarked");
}
const noteDrafts = new Map();
let noteVoiceId = 0, noteDictation;
window.noteVoiceResult = (id, words) => {
  if (noteDictation?.id !== id) return;
  const { input } = noteDictation;
  noteDictation = null;
  if (!sheet.open || !input.isConnected || !words) return;
  input.value += (input.value && !/\s$/.test(input.value) ? " " : "") + words;
  input.dispatchEvent(new Event("input"));
  input.focus();
};
function editNote(passage, id) {
  const {edition, hash, book, ch, v, end} = passage;
  const key = id || JSON.stringify([hash, edition, book, ch, v, end]);
  dialog(id ? "Edit margin note" : "Add margin note");
  content.append(element("p", describe(passage) + (end !== v ? "–" + end : "") + " · " + edition));
  const input = element("textarea", undefined, "note-input");
  input.rows = 5;
  input.setAttribute("aria-label", "Margin note");
  input.value = noteDrafts.get(key) ?? passage.text ?? "";
  input.oninput = () => noteDrafts.set(key, input.value);
  content.append(input);
  if (native) btn("Dictate note", () => {
    const id = ++noteVoiceId;
    noteDictation = {id, input};
    native.dictateNote(id);
  });
  btn("Save note", () => {
    const text = input.value.trim();
    if (!text) {
      tell("Enter or dictate a note first.");
      input.focus();
      return;
    }
    if (!state.notes) state.notes = {};
    const notes = state.notes;
    if (id && notes[id]?.deleted) return fail(Error("This note was removed on another device."));
    notes[id || newId()] = {edition, hash, book, ch, v, end, text, time: stamp(), deleted: false};
    noteDrafts.delete(key);
    persist();
    refreshHighlights();
    closeSheet();
    tell("Margin note saved");
  });
  if (id) btn("Delete note", () => {
    dialog("Delete margin note?");
    btn("Keep note", () => editNote(passage, id));
    btn("Delete note", () => {
      state.notes[id] = {...passage, text:"", deleted:true, time:stamp()};
      noteDrafts.delete(key);
      persist();
      refreshHighlights();
      closeSheet();
      tell("Margin note deleted");
    });
  });
}
function collection(filter = "All", color = "All colors", book = "All books") {
  dialog("Saved passages");
  const all = Object.values(state.marks).filter((m) => !m.deleted);
  const notes = Object.entries(state.notes || {}).filter(([, note]) => !note.deleted);
  choose(
    "Show",
    [["All","All"], ["highlight","Highlights"], ["bookmark","Bookmarks"], ["note","Margin notes"]],
    filter,
    (v) => collection(v, color, book),
  );
  choose(
    "Book",
    ["All books", ...new Set([...all.map(m => m.book), ...notes.map(([, note]) => note.book)])].map((v) => [v, v]),
    book,
    (v) => collection(filter, color, v),
  );
  choose(
    "Color",
    ["All colors", ...Object.keys(colors)].map((v) => [v, v]),
    color,
    (v) => collection(filter, v, book),
  );
  const items = all.filter(
    (m) =>
      (filter === "All" || m.kind === filter) &&
      (book === "All books" || m.book === book) &&
      (color === "All colors" || m.color === color),
  );
  const visibleNotes = notes.filter(([, note]) =>
    (filter === "All" || filter === "note") && color === "All colors" &&
    (book === "All books" || book === note.book));
  if (!items.length && !visibleNotes.length)
    content.append(element("p", "No saved passages match."));
  for (const [id, note] of visibleNotes.sort((a, b) => b[1].time - a[1].time))
    btn(describe(note) + " · " + note.text, () => editNote(note, id), content, "note-preview");
  for (const m of items.sort((a, b) => b.time - a.time))
    btn(
      describe(m) +
        (m.end !== m.v ? "–" + m.end : "") +
        " · " +
        (m.kind === "bookmark" ? "Bookmark" : m.color) + " · " + m.edition,
      () => visit(m),
    );
}
async function visit(r) {
  if (!library.length) {
    tell("Import the Bible edition to open this passage.");
    return;
  }
  const id = (await editionFor(r)) || ref.edition;
  const record = await transact("readonly", (s) => s.get(id));
  const target = r.kind ? projectMark(r, record.hash, id) : revisionTarget(r, record.hash, id);
  if (!target) {
    tell("Open the original edition for " + describe(r) + " · " + r.edition);
    return;
  }
  if (!record.data[target.book]?.[target.ch]?.[target.v]) {
    tell("Original reference: " + describe(r) + " · " + r.edition);
    return;
  }
  setPreview();
  closeSheet();
  await openEdition(id, target);
}
let flexibleSearch = read("nearby-wording", true);
function searchBox() {
  dialog("Search Scripture");
  const q = element("input");
  q.type = "search";
  q.placeholder = "Word or exact phrase";
  q.value = lastQuery;
  const searchLine = element("div", undefined, "search-line");
  content.append(searchLine);
  q.setAttribute("aria-label", "Search " + ref.edition);
  searchLine.append(q);
  if (native) {
    const mic = btn("Voice", () => native.voice(), searchLine);
    mic.setAttribute("aria-label", "Voice search");
  }
  const whole = element("input");
  whole.type = "checkbox";
  whole.checked = wholeWord;
  line("Whole words only", whole);
  const flexible = element("input");
  flexible.type = "checkbox";
  flexible.checked = flexibleSearch;
  line("Include nearby wording", flexible);
  flexible.onchange = () => {
    flexibleSearch = flexible.checked;
    save("nearby-wording", flexibleSearch);
  };
  const run = () => runSearch(q.value, whole.checked, flexible.checked);
  q.onkeydown = (e) => {
    if (e.key === "Enter") run();
  };
  const buttons = element("div", undefined, "search-actions");
  content.append(buttons);
  btn("Search", run, buttons, "primary");

  if (results.length)
    btn(
      "Previous results",
      () => showResults(Math.max(0, resultIndex)),
      buttons,
    );
  q.focus();
}
async function runSearch(q, whole, flexible = flexibleSearch) {
  flexibleSearch = flexible;
  if (!q.trim()) return;
  const token = ++scanToken;
  lastQuery = q.trim();
  wholeWord = whole;
  const test = searchPattern(lastQuery, whole);
  const found = [];
  dialog("Searching…");
  const data = bible,
    edition = ref.edition;
  const nearby = nearbyWording(lastQuery);
  for (const [book, chs] of Object.entries(data)) {
    if (token !== scanToken || !sheet.open) return;
    for (const ch of numbers(chs))
      for (const v of numbers(chs[ch])) {
        const text = chs[ch][v];
        let rank,
          reason = "";
        if (test.test(text)) rank = 0;
        else if (flexible && nearby(text)) {
          rank = 1;
          reason = "Nearby wording";
        } else continue;
        found.push({ book, ch, v, edition, text, rank, reason });
      }
    await new Promise((ok) => setTimeout(ok, 0));
  }
  results = found.sort((a, b) => a.rank - b.rank);
  resultIndex = -1;
  showResults(0);
}
function showResults(start) {
  dialog("Results for “" + lastQuery + "”");
  content.append(element("p", results.length + " matching verses"));
  btn("Edit search", searchBox);
  const base = Math.floor(start / 50) * 50;
  if (base) btn("Earlier results", () => showResults(base - 50));
  for (let i = base; i < Math.min(base + 50, results.length); i++) {
    const r = results[i];
    const b = btn(describe(r), () => openResult(i), content, "result");
    b.append(element("small", r.text));
    if (r.reason) b.append(element("small", r.reason));
  }
  if (base + 50 < results.length)
    btn("More results", () => showResults(base + 50));
}
async function openResult(i) {
  if (i < 0 || i >= results.length) return;
  resultIndex = i;
  await visit(results[i]);
}
function readerMenu() {
  dialog("Reader menu");
  if (bible) {
    btn("Appearance", appearance);
    btn("Saved passages", () => collection());
    if (preview) {
      if (wordUsePage?.study.origin.hash === editionHash) {
        const {study,book,start} = wordUsePage;
        btn("Back to word uses · " + study.id, () => usePassages(study,book,start));
      }
      btn("Return to reading", resumeOriginal);
      btn("Continue reading here", () => {
        wordUsePage = null;
        preview = false;
        keepPlace(true);
        closeSheet();
        updateBar();
      });
    }
    if (resultIndex >= 0) {
      btn("Search results", () => showResults(resultIndex));
      if (resultIndex > 0)
        btn("Previous match", () => openResult(resultIndex - 1));
      if (resultIndex + 1 < results.length)
        btn("Next match", () => openResult(resultIndex + 1));
    }
    if (library.length > 1) btn("Compare translations", comparison);
  }
  btn("Bible library", () => editions());
  btn("Backup and sync", syncSettings);
  btn("Help", helpMenu);
}
async function resumeOriginal() {
  wordUsePage = null;
  const r = syncAnchor || state.position;
  if (!r) return;
  const id = await editionFor(r);
  if (!id && !revisionTarget(r, editionHash, ref.edition)) {
    tell("Open the original edition for " + describe(r) + " · " + r.edition);
    return;
  }
  preview = false;
  closeSheet();
  await openEdition(id || ref.edition, r);
  keepPlace(false);
  updateBar();
}
function exitComparison() {
  capture();
  compare = null;
  compareName = compareHash = "";
  closeSheet();
  render();
  viewport.focus({preventScroll: true});
}
function comparison() {
  dialog("Compare translations");
  for (const id of library.filter((n) => n !== ref.edition))
    btn(id, async () => {
      const record = await transact("readonly", (s) => s.get(id));
      compare = record.data;
      compareName = id;
      compareHash = record.hash;
      compareSpeech = record.speech;
      closeSheet();
      render();
      tell("Comparison · " + id);
    });
  if (compare)
    btn("Close comparison · " + compareName, exitComparison);
}
function syncSettings() {
  dialog("Backup and sync");
  const account = read("drive-account", "");
  if (account && read("drive-active", false) && !syncStatus.includes(account))
    content.append(element("p", account));
  content.append(element("p", syncStatus));
  if (native) {
    if (!read("drive-active", false))
      btn("Connect Google Drive", () => sync(true));
    else {
      btn("Sync now", () => sync(true));
      btn("Disconnect Drive", () => native.disconnect());
    }
  }
  if (pendingRemote) {
    btn("Resume at " + describe(pendingRemote), acceptRemote);
    btn("Stay here", () => $("stay").click());
  }
  btn("Export backup", () => {
    if (native) native.exportBackup(JSON.stringify(state));
    else tell("Open the Android app to export a backup.");
  });
  btn("Restore backup", () => pickFile("restore"));
}
function offerPosition(r) {
  if (dismissedPosition(r)) return;
  pendingRemote = r;
  $("resume").textContent = "Resume at " + describe(r);
  $("resumeBar").hidden = false;
}
function dismissedPosition(r) {
  return r && JSON.stringify(r) === JSON.stringify(read("dismissed-position", null));
}
$("stay").onclick = () => {
  save("dismissed-position", pendingRemote);
  pendingRemote = null;
  $("resumeBar").hidden = true;
  if (sheet.open && $("heading").textContent === "Backup and sync") syncSettings();
};
async function acceptRemote() {
  const r = pendingRemote;
  if (!r) return;
  const id = await editionFor(r);
  async function finish(chosen) {
    const record = await transact("readonly", (s) => s.get(chosen));
    const target = revisionTarget(r, record.hash, chosen);
    if (!target || !record.data[target.book]?.[target.ch]?.[target.v]) {
      tell("This edition does not include " + describe(r));
      return;
    }
    pendingRemote = null;
    $("resumeBar").hidden = true;
    preview = false;
    closeSheet();
    await openEdition(chosen, target);
  }
  if (id) return finish(id);
  dialog("Choose an edition");
  content.append(
    element(
      "p",
      "Import " +
        r.edition +
        " or open " +
        describe(r) +
        " in an edition on this device.",
    ),
  );
  for (const installed of library) btn(installed, () => finish(installed));
  btn("Import Bible", () => pickFile("bible"));
}
function sync(interactive) {
  if (!native || busySync || (!interactive && !read("drive-active", false)))
    return;
  busySync = true;
  native.sync(JSON.stringify(state), interactive);
}
window.driveResult = (account, snapshots, message) => {
  busySync = false;
  syncStatus = message;
  save("sync-status", message);
  if (account) {
    const before = state.position;
    try {
      let combined = state;
      for (const s of snapshots) combined = mergeSnapshots(combined, s);
      state = combined;
      save("study", state);
      save("drive-active", true);
      save("drive-account", account);
      if (
        state.position &&
        JSON.stringify(before) !== JSON.stringify(state.position)
      ) {
        offerPosition(state.position);
        if (!ref && !library.length) save("local-place", pendingRemote);
      }
      refreshHighlights();
    } catch (e) {
      fail(e);
      return;
    }
  }
  if (sheet.open && $("heading").textContent === "Backup and sync")
    syncSettings();
};
window.driveDisconnected = () => {
  busySync = false;
  save("drive-active", false);
  syncStatus = "Disconnected · saved on this device";
  save("sync-status", syncStatus);
  syncSettings();
};
window.voiceResult = (text) => {
  const clean = text.trim().replace(/^open\s+/i, "");
  const variants = [
    ["kjv", "king james version", "king james bible"],
    ["nasb", "new american standard bible"],
    ["nlt", "new living translation"],
  ];
  const candidates = library
    .flatMap((id) => {
      const aliases = variants.find((group) =>
        group.includes(id.toLowerCase()),
      ) || [id.toLowerCase()];
      return aliases.map((label) => ({ id, label }));
    })
    .sort((a, b) => b.label.length - a.label.length);
  const choice = candidates.find(({ label }) =>
    clean.toLowerCase().endsWith(" " + label),
  );
  const requested = choice?.id;
  const phrase = (
    choice
      ? clean
          .slice(0, -choice.label.length)
          .replace(/\s+(in\s+(the\s+)?)?$/i, "")
      : clean
  ).trim();
  const book = Object.keys(bible)
    .sort((a, b) => b.length - a.length)
    .find(
      (b) =>
        phrase.toLowerCase() === b.toLowerCase() ||
        phrase.toLowerCase().startsWith(b.toLowerCase() + " "),
    );
  const match =
    book &&
    spokenNumbers(phrase.slice(book.length).trim()).match(
      /^(?:chapter\s*)?(\d+)?(?:\s*(?::|verse|\s)\s*(\d+))?$/i,
    );
  if (match) {
    const ch = match[1] || "1",
      v = match[2] || "1";
    if (bible[book]?.[ch]?.[v]) {
      dialog("Open passage?");
      btn(book + " " + ch + ":" + v, async () => {
        await visit({ edition: requested || ref.edition, book, ch, v });
      });
      return;
    }
  }
  lastQuery = text;
  searchBox();
};
window.readerBack = () => {
  if ($("importReady").open) {
    $("importReady").close();
    return true;
  }
  if (sheet.open) {
    closeSheet();
    return true;
  }
  if (rangeStart) {
    rangeStart = null;
    return true;
  }
  if (compare) {
    exitComparison();
    return true;
  }
  if (preview) {
    resumeOriginal();
    return true;
  }
  return false;
};
$("return").onclick = resumeOriginal;
$("endCompare").onclick = exitComparison;
$("resume").onclick = acceptRemote;
$("menu").onclick = readerMenu;
$("close").onclick = closeSheet;
$("prev").onclick = () => turn(-1);
$("next").onclick = () => turn(1);
$("passage").onclick = bookPicker;
$("edition").onclick = () => editions();
$("search").onclick = () => (bible ? searchBox() : pickFile("bible"));
$("importFirst").onclick = () => pickFile("bible");
$("browseFirst").onclick = () => catalog().catch(fail);
sheet.addEventListener("close", () => {
  scanToken++;
});
window.addEventListener("online", () => sync(false));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    capture();
    keepPlace(false);
  } else sync(false);
});
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 140);
});
setInterval(() => {
  if (!document.hidden) sync(false);
}, 90000);
boot()
  .then(async () => {
    await openIncoming();
    sync(false);
  })
  .catch(fail);
