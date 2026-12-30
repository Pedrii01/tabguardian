import test from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { characters } from "../core/character-library.js";
import { buildGraph } from "../core/relationships.js";
import { createStorage } from "../core/storage.js";
import { discardInactive, eligible } from "../core/tabs.js";
import { createMockChrome } from "../preview/mock-chrome.js";

test("the library maps every PNG once and uses unique IDs", async () => {
  const files = await readdir(new URL("../assets/characters/", import.meta.url));
  const mapped = characters.map(({ image }) => basename(fileURLToPath(image)));
  assert.deepEqual(mapped.sort(), files.filter((name) => name.endsWith(".png")).sort());
  assert.equal(new Set(characters.map(({ id }) => id)).size, characters.length);
});

test("independent assignments and manual links survive a Chrome tab replacement", async () => {
  const api = createMockChrome();
  const popup = createStorage(api);
  const worker = createStorage(api);
  await Promise.all([
    popup.setTabCharacter(102, "character-01"),
    popup.setTabCharacter(103, "character-01"),
    worker.touch(102),
    popup.addLink(101, 102),
    popup.addLink(102, 103),
    popup.addLink(102, 103),
  ]);
  await worker.removeTab(102, 202);
  const { tabCharacters, ownedGroups } = await popup.getWorkspace();
  assert.equal(tabCharacters[102], undefined);
  assert.equal(tabCharacters[202], "character-01");
  assert.equal(tabCharacters[103], "character-01");
  assert.equal(ownedGroups[1], undefined);
  assert.deepEqual(await popup.getManualLinks(), [{ from: 101, to: 202 }, { from: 202, to: 103 }]);
  await worker.removeGroup(1);
  assert.equal((await popup.getWorkspace()).tabCharacters[103], "character-01");
  await popup.setTabCharacter(103, null);
  await worker.removeTab(202);
  assert.deepEqual(await popup.getManualLinks(), []);
  const saved = await api.storage.local.get(["tabCharacters", "ownedGroups", "tabActivity"]);
  assert.equal(saved.ownedGroups[1], undefined);
  assert.equal(saved.tabCharacters[103], undefined);
  assert.equal(saved.tabCharacters[202], undefined);
  assert.equal(saved.tabActivity[202], undefined);
});

test("only live opener and explicit relationships appear in the graph", async () => {
  const api = createMockChrome();
  const tabs = await api.tabs.query({});
  const graph = buildGraph(tabs, [{ from: 104, to: 105 }, { from: 101, to: 999 }]);
  assert.equal(graph.nodes.length, tabs.length);
  assert.deepEqual(graph.edges, [
    { from: 101, to: 102, type: "opener" },
    { from: 104, to: 105, type: "manual" },
  ]);
});

test("reconciliation repairs missing timestamps and removes stale metadata", async () => {
  const api = createMockChrome();
  const store = createStorage(api);
  await api.storage.local.set({
    autoSuspendMinutes: "abc", other: 42,
    tabActivity: { 101: 1, 102: 2, 103: "bad", 104: Date.now() + 60000, 999: 1 },
    tabCharacters: { 102: "unknown", 999: "character-01" },
    ownedGroups: { 999: { owner: "tabguardian", category: "tech" } },
    manualLinks: [null, { from: 102, to: 999 }],
  });
  const start = Date.now();
  const { tabActivity, tabs } = await store.reconcile();
  assert.equal(Object.keys(tabActivity).length, tabs.length);
  assert.equal(tabActivity[102], 2);
  for (const id of [101, 103, 104, 105]) assert(tabActivity[id] >= start);
  assert.deepEqual(await store.getWorkspace(), { tabCharacters: {}, ownedGroups: {} });
  assert.deepEqual(await store.getManualLinks(), []);
  assert.equal((await store.getSettings()).autoSuspendMinutes, 30);
  assert.equal((await api.storage.local.get("other")).other, 42);
});

test("reused IDs cannot inherit state from a previous session", async () => {
  const api = createMockChrome();
  const store = createStorage(api);
  await store.setInterval(0);
  await store.addLink(101, 102);
  await api.storage.session.remove(["initialized"]);
  const reopened = createStorage(api);
  assert.deepEqual(await reopened.getWorkspace(), { tabCharacters: {}, ownedGroups: {} });
  assert.deepEqual(await reopened.getManualLinks(), []);
  assert.equal((await reopened.getSettings()).autoSuspendMinutes, 0);
});

test("bulk suspension rechecks eligibility and isolates individual failures", async () => {
  const api = createMockChrome();
  const tabs = await api.tabs.query({});
  assert.deepEqual(tabs.filter(eligible).map(({ id }) => id), [102, 103, 106, 108, 109, 110, 111, 112, 114, 115]);
  const get = api.tabs.get;
  api.tabs.get = async (id) => ({ ...await get(id), audible: id === 102 });
  const discard = api.tabs.discard;
  api.tabs.discard = async (id) => {
    if (id === 103) throw new Error("discard refused");
    return discard(id);
  };
  assert.equal((await discardInactive(api, tabs)).length, 1);
  const suspended = (await api.tabs.query({})).filter((tab) => tab.discarded);
  assert.deepEqual(suspended.map(({ id }) => id), [104, 106, 108, 109, 110, 112, 114, 115, 116, 117]);
});
