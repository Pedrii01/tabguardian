import assert from "node:assert/strict";
import test from "node:test";
import { createStorage } from "../core/storage.js";
import { createMockChrome } from "../preview/mock-chrome.js";
import { readPage } from "../core/autogroup/extraction/page-context.js";
import { siteList } from "../core/autogroup/extraction/privacy.js";

const tab = { id: 7, windowId: 1, groupId: -1, title: "Guide", url: "https://docs.example.org/intro" };

function fixture() {
  const api = createMockChrome({ tabs: [tab], groups: [], settings: {} });
  api.downloads.search = async () => [];
  const store = createStorage(api);
  const calls = [];
  const frame = { documentId: "doc", frameId: 0, result: { status: "ok", page: { heading: "Guide" } } };
  api.scripting.executeScript = async options => {
    calls.push(options);
    return [structuredClone(frame)];
  };
  return { api, store, calls, frame, read: options => readPage(api, store, tab, options) };
}

test("the local exclusion list covers subdomains without matching lookalikes", async () => {
  const { store, calls, read } = fixture();
  assert.deepEqual(siteList("Example.org.\nexample.org"), ["example.org"]);
  for (const invalid of ["*.org", "https://example.org", "user@example.org", "host/path", "."]) {
    assert.throws(() => siteList(invalid));
  }
  await store.setExtractionExclusions(["example.org"]);
  assert.equal((await read()).status, "excluded");
  assert.equal(calls.length, 0);
  await store.setExtractionExclusions(["notexample.org", "ample.org"]);
  assert.equal((await read()).status, "ok");
  assert.equal(calls[0].world, "ISOLATED");
  assert.deepEqual(calls[0].target, { tabId: 7 });
  assert.deepEqual(calls[1].target, { tabId: 7, documentIds: ["doc"] });
});

test("private, sensitive, restricted and protected tabs never receive the extraction script", async () => {
  const { api, store, calls, read } = fixture();
  for (const props of [{ active: true }, { incognito: true }, { discarded: true }, { pinned: true },
    { audible: true }, { autoDiscardable: false }, { groupId: 9 }, { frozen: true }, { status: "loading" },
    { title: "Online Banking" }, { title: "Patient Portal" }, { url: "chrome://extensions" },
    { url: "https://mail.test/" }, { url: "https://example.org/#/messages" },
    { url: "https://example.org/%6cogin" }, { url: "https://example.org/checkout" }]) {
    assert.notEqual((await readPage(api, store, { ...tab, ...props })).status, "ok");
  }
  api.downloads.search = async () => [{ state: "in_progress", referrer: tab.url }];
  assert.equal((await read()).status, "protected");
  api.downloads.search = async () => [];
  await store.markManual(tab.id);
  assert.equal((await read()).status, "user-placement");
  assert.equal(calls.length, 0);
});

test("navigation, closure, SPA updates, user exclusions and document replacement invalidate pending samples", async () => {
  for (const [status, mutate] of [
    ["stale", f => { f.api.tabs.query = async () => [{ ...tab, url: "https://other.test/" }]; }],
    ["closed", f => { f.api.tabs.query = async () => []; }],
    ["stale", f => { f.frame.result.page.heading = "Different"; }],
    ["stale", f => { f.frame.documentId = "replacement"; }],
    ["excluded", f => f.store.setExtractionExclusions(["example.org"])],
  ]) {
    const f = fixture();
    const execute = f.api.scripting.executeScript;
    f.api.scripting.executeScript = async options => {
      const frames = await execute(options);
      if (f.calls.length === 1) await mutate(f);
      return frames;
    };
    assert.deepEqual(await f.read(), { status });
  }
});

test("inaccessible, cancelled and timed out reads fail closed without retries or partial text", async () => {
  const { api, read } = fixture();
  api.scripting.executeScript = async () => { throw new Error("page detail"); };
  assert.deepEqual(await read(), { status: "unavailable" });
  assert.deepEqual(await read({ signal: AbortSignal.abort() }), { status: "cancelled" });
  const controller = new AbortController();
  api.scripting.executeScript = () => {
    controller.abort();
    return new Promise(() => {});
  };
  assert.deepEqual(await read({ signal: controller.signal }), { status: "cancelled" });
  assert.deepEqual(await read({ timeout: 10 }), { status: "timeout" });
});
