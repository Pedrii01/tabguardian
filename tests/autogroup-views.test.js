import assert from "node:assert/strict";
import test from "node:test";
import { represent, viewNames } from "../core/autogroup/representation/views.js";
import { createViewProvider } from "../core/autogroup/representation/provider.js";
import { createPageAnalysis } from "../core/autogroup/representation/browser.js";
import { createStorage } from "../core/storage.js";
import { createMockChrome } from "../preview/mock-chrome.js";

const tab = (id, title = "Overview", url = "https://source.test/") =>
  ({ id, title, url, windowId: 1, groupId: -1 });
const snapshot = (fields = {}) => ({ status: "ok", page: {
  type: "documentation", heading: "Nébula", headings: ["Guide"], introduction: "A distant star.", ...fields,
} });
const entry = (id, fields) => ({ tab: tab(id), snapshot: snapshot(fields) });
const vectors = texts => texts.map(() => Float32Array.from({ length: 384 }, (_, i) => i === 1 ? 7 : 0));

test("absent DOM context uses tab metadata, but explicit failures and malformed fields abstain", () => {
  const t = tab(1, "Guide", "https://github.com/owner/example?ignored=yes");
  const { views } = represent(t);
  assert.equal(views.baseline, views.content);
  assert(!JSON.stringify(views).match(/owner|ignored/));
  for (const result of [null, { status: "stale" }, { status: "excluded" }, { status: "cancelled" },
    snapshot({ headings: [null] }), snapshot({ type: "unknown" }), snapshot({ introduction: "a".repeat(1001) })]) {
    assert.equal(represent(t, result), null);
  }
});

test("normalized views preserve Unicode, technical punctuation and bounded field priority", () => {
  const t = tab(1, "Overview");
  const a = represent(t, snapshot({ heading: "  Ｎode.js   NÉBULA\nC++ " }));
  const b = represent(t, snapshot({ heading: "Node.js Nébula C++" }));
  assert.deepEqual(a, b);
  assert.match(a.views.subject, /^node\.js nébula c\+\+/);
  assert(!a.views.metadata.includes("distant"));
  assert(a.views.content.includes("distant"));
  const long = represent(t, snapshot({ heading: "水".repeat(180), introduction: "🌎".repeat(500) }));
  for (const text of Object.values(long.views)) {
    assert(text.length <= 240);
    assert(!/[\uD800-\uDFFF]/u.test(text));
  }
});

test("one subject supports multiple purposes and neither video nor article implies a fixed intent", () => {
  for (const [type, title, expected] of [["video", "Tutorial", "learning"], ["video", "Trailer", "entertainment"],
    ["documentation", "Docs", "reference"], ["product", "Store", "purchasing"],
    ["repository", "Build error", "debugging"], ["dashboard", "Console", "administration"],
    ["article", "Research findings", "research"], ["website", "Compare vs alternatives", "comparison"]]) {
    assert(represent(tab(1, title), snapshot({ type })).roles.includes(expected));
  }
  assert.equal(represent(tab(1), snapshot({ type: "video" })).views.purpose, "");
});

test("cache deduplicates across pages and views, updates changed inputs and retires stale scores", async () => {
  const p = createViewProvider(vectors);
  const entries = [entry(1), entry(2)];
  const first = await p.prepare(entries, ["content", "subject"]);
  assert.equal(first.stats.unique, 2);
  assert.equal(first.similarity(1, 2, "subject"), 1);
  assert.equal(first.identity(1, 2), "unknown");
  const warm = await p.prepare(entries, ["content", "subject"]);
  assert.equal(warm.stats.calls, 0);
  assert.equal(first.similarity(1, 2, "subject"), null);
  const updated = await p.prepare([entry(1, { introduction: "New discovery" })], ["content"]);
  assert.equal(updated.stats.hits, 0);
  const stale = await p.prepare([{ tab: tab(1), snapshot: { status: "stale" } }]);
  assert.deepEqual(stale.ids, []);
  assert.equal((await p.prepare(entries, ["subject"])).stats.hits, 0);
  const same = await p.prepare([{ tab: tab(3) }], ["baseline", "content", "metadata"]);
  assert.equal(same.stats.unique, 1);
});

test("cache capacity, privacy boundaries and cancellation apply before scoring", async () => {
  const p = createViewProvider(vectors, 1);
  const a = entry(1), b = entry(2, { heading: "Other" });
  for (const item of [a, b, a]) assert.equal((await p.prepare([item], ["subject"])).stats.hits, 0);
  const other = { ...a, tab: { ...a.tab, windowId: 2 } };
  assert.equal((await p.prepare([other], ["subject"])).stats.hits, 0);
  await assert.rejects(p.prepare([a, other]), /one window/);
  const privateResult = await p.prepare([{ ...a, tab: { ...a.tab, incognito: true } }]);
  assert.equal(privateResult.stats.inputs, 0);
  assert.equal(privateResult.stats.calls, 0);
  assert.equal(await p.prepare([a], undefined, AbortSignal.abort()), null);
});

test("invalid vectors or failed batches expose no partial scores and are retryable", async () => {
  for (const bad of [[], [[1]], [Array(384).fill(NaN)], [new Float32Array(384)], null]) {
    const p = createViewProvider(() => bad);
    assert.equal(await p.prepare([entry(1)], ["subject"]), null);
  }
  let calls = 0;
  const p = createViewProvider(texts => {
    if (++calls === 2) throw Error("offline");
    return vectors(texts);
  });
  const entries = Array.from({ length: 10 }, (_, i) => entry(i, { heading: "Item " + i }));
  assert.equal(await p.prepare(entries, ["subject"]), null);
  const result = await p.prepare(entries, ["subject"]);
  assert.equal(result.stats.calls, 2);
  assert.equal(result.stats.hits, 0);
});

test("perfect vectors cannot override scoped issues, repository or named-project conflicts", async () => {
  const items = ["a/tool/issues/1", "b/tool/issues/1", "a/tool/issues/2", "a/tool/issues/1#notes"]
    .map((path, i) => ({ tab: tab(i, "API implementation", "https://github.com/" + path) }));
  items.push({ tab: tab(4, "Project Falcon API") }, { tab: tab(5, "Project Juniper API") });
  const result = await createViewProvider(vectors).prepare(items, viewNames);
  assert.equal(result.identity(0, 3), "same-issue");
  assert.equal(result.identity(0, 1), "different-project");
  assert.equal(result.identity(0, 2), "different-issue");
  for (const name of [...viewNames, "combined"]) {
    for (const [a, b] of [[0, 1], [0, 2], [4, 5]]) assert.equal(result.similarity(a, b, name), null);
  }
});

test("browser analysis rechecks Stage 1 after inference and discards changed SPA content", async () => {
  const t = tab(1);
  const api = createMockChrome({ tabs: [t], groups: [], settings: {} });
  api.downloads.search = async () => [];
  let heading = "First", calls = 0;
  api.scripting.executeScript = async () => [{ frameId: 0, documentId: "page", result: snapshot({ heading }) }];
  const analysis = createPageAnalysis(api, createStorage(api), { embed: async texts => {
    calls++;
    heading = "Second";
    return { vectors: vectors(texts) };
  } });
  assert.equal(await analysis.analyze([t]), null);
  assert.equal((await analysis.analyze([t])).stats.hits, 0);
  assert.equal((await analysis.analyze([t])).stats.calls, 0);
  assert.equal(calls, 2);
});
