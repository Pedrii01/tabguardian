import test from "node:test";
import assert from "node:assert/strict";
import { createFaviconSync, supportsFavicon } from "../core/favicon.js";
import { createStorage } from "../core/storage.js";
import { createMockChrome } from "../preview/mock-chrome.js";

const first = "11111111-aaaa-bbbb-cccc-111111111111";
const second = "22222222-aaaa-bbbb-cccc-222222222222";

test("recovery binds characters once by history entry, independently of numeric IDs", async () => {
  const api = createMockChrome();
  const store = createStorage(api);
  await store.setTabCharacter(102, "character-01");
  await store.setTabCharacter(103, "character-02");
  await store.bindEntry(102, first);
  await store.bindEntry(103, second);
  await api.storage.session.remove(["initialized"]);
  const next = createStorage(api);
  assert.equal(await next.bindEntry(102, second), "character-02");
  assert.equal(await next.bindEntry(103, first), "character-01");
  assert.equal(await next.bindEntry(104, first), null);
  assert.deepEqual((await next.getWorkspace()).ownedGroups, {});
  await next.setTabCharacter(102, null);
  await next.removeTab(103);
  await api.storage.session.remove(["initialized"]);
  assert.equal(await next.bindEntry(105, second), null);
  assert.equal(await next.bindEntry(106, first), null);
});

test("navigation and replacement leave only the latest entry recoverable", async () => {
  const api = createMockChrome();
  const store = createStorage(api);
  await store.bindEntry(101, first);
  await store.bindEntry(101, second);
  await store.removeTab(101, 201);
  await store.removeTab(201, undefined, true);
  assert.equal(await store.bindEntry(102, first), null);
  assert.equal(await store.bindEntry(103, second), "character-02");
});

test("a cloned history entry cannot grant its assignment to either candidate", async () => {
  const api = createMockChrome();
  const store = createStorage(api);
  await store.bindEntry(101, first);
  await api.storage.session.remove(["initialized"]);
  const tabs = [101, 102].map((id) => ({ id, url: "https://example.org/" }));
  api.tabs.get = async (id) => tabs.find((tab) => tab.id === id);
  api.tabs.query = async () => tabs;
  const calls = [];
  api.scripting.executeScript = async ({ target }) => {
    calls.push(target.tabId);
    return [{ result: first }];
  };
  const sync = createFaviconSync(api, store);
  await sync(101);
  await sync(102);
  assert.deepEqual(calls, [101, 102]);
  assert.deepEqual((await store.getWorkspace()).tabCharacters, {});
});

test("restricted, discarded, unassigned and group-only tabs get no favicon script", async () => {
  for (const url of ["chrome://extensions/", "chrome-extension://abc/a", "file:///tmp/a",
    "https://chromewebstore.google.com/detail/x", "https://chrome.google.com/webstore/foo"]) {
    assert.equal(supportsFavicon(url), false);
  }
  const api = createMockChrome();
  const store = createStorage(api);
  await store.setTabCharacter(108, "character-01");
  const calls = [];
  api.scripting.executeScript = async ({ target }) => { calls.push(target); return []; };
  const sync = createFaviconSync(api, store);
  await Promise.all([102, 103, 104, 105, 108].map((id) => sync(id)));
  assert.deepEqual(calls, []);
});
