import test from "node:test";
import assert from "node:assert/strict";
import { categories, classifyTab } from "../core/categories.js";
import { observeGroups, partitionTabs, ungroupTab } from "../core/groups.js";
import { createStorage } from "../core/storage.js";
import { createMockChrome } from "../preview/mock-chrome.js";
import { groups, tabs, settings } from "../preview/mock-data.js";

function setup() {
  const api = createMockChrome();
  const store = createStorage(api);
  observeGroups(api, store);
  return { api, store };
}

// Wait for membership handlers queued by the mock's synchronous Chrome events.
async function afterMoves() {
  await navigator.locks.request("tabguardian-grouping", () => {});
}

test("all five categories match exact hosts and subdomains, respecting page context", () => {
  for (const [category, config] of Object.entries(categories)) {
    for (const host of config.domains) {
      for (const prefix of ["", "WWW."]) {
        const result = classifyTab({ url: `https://${prefix}${host}.:8080/` });
        assert.equal(result.category, category, host);
        assert(result.confidence > 0 && result.confidence <= 1);
      }
    }
  }
  assert.equal(classifyTab({ url: "https://reddit.com/r/webdev/" }).category, "tech");
  assert.equal(classifyTab({ url: "https://reddit.com/r/gaming" }).category, "gaming");
  assert.deepEqual(classifyTab({ url: "https://youtube.com/watch", title: "Graphic design" }),
    { category: "design", confidence: 0.86 });
  assert.equal(classifyTab({ url: "https://dev.epicgames.com/documentation/en-us" }).category, "tech");
  assert.equal(classifyTab({ url: "https://www.amazon.com/gp/video/detail" }).category, "entertainment");
});

test("unknown, deceptive, restricted and ambiguous pages are left alone", () => {
  for (const url of ["garbage", "chrome://extensions/", "ftp://github.com/", "https://notgithub.com/",
    "https://github.com.fake.test/", "https://github.com@example.org/", "https://example.org/?next=figma.com",
    "https://fandom.com/wiki/news", "https://www.amazon.com/products"]) {
    assert.equal(classifyTab({ url, title: "GitHub — Design" }), null, url);
  }
  assert.equal(classifyTab({ url: "https://youtube.com/", title: "JavaScript and UI Design" }), null);
});

test("native membership, not the group title, partitions tabs once in order", async () => {
  const { api, store } = setup();
  await api.tabGroups.update(1, { title: "Tech", color: "orange", collapsed: true });
  await api.tabGroups.update(2, { title: "Custom name", color: "red" });
  const tabs = await api.tabs.query({});
  const { ownedGroups } = await store.getWorkspace();
  const result = partitionTabs(tabs, (await api.tabGroups.query({})).reverse(), ownedGroups);
  assert.deepEqual(Object.keys(result), ["manual", "categorised", "ungrouped"]);
  assert.equal(result.manual[0].group.id, 1);
  assert.equal(result.categorised[0].group.id, 2);
  const all = [...result.manual[0].tabs, ...result.categorised[0].tabs, ...result.ungrouped];
  assert.deepEqual(all.map((t) => t.id).sort(), tabs.map((t) => t.id).sort());
  assert.equal((await api.tabGroups.query({})).length, 2);
});

test("preview observation starts with the original groups and ungrouped tabs in both windows", async () => {
  const { api, store } = setup();
  assert.deepEqual(await api.tabs.query({}), tabs);
  assert.deepEqual(await api.tabGroups.query({}), groups);
  assert.deepEqual(await store.getGrouping(), { ownedGroups: settings.ownedGroups, placements: {} });
  assert.deepEqual((await api.tabs.query({ groupId: -1 })).map((tab) => tab.id),
    [105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 117]);
});

test("worker startup, creation, updates, navigation and replacement never reorganise tabs", async (t) => {
  const api = createMockChrome();
  const store = createStorage(api);
  const event = () => {
    const listeners = [];
    return {
      addListener: (listener) => listeners.push(listener),
      emit: (...args) => Promise.all(listeners.map((listener) => listener(...args))),
    };
  };
  api.runtime = { onInstalled: event(), onStartup: event() };
  api.storage.onChanged = event();
  api.alarms = { onAlarm: event(), get: async () => ({ periodInMinutes: 1 }) };

  await api.tabGroups.update(1, { title: "Tech", color: "orange", collapsed: true });
  await api.tabGroups.update(2, { title: "Work", color: "cyan" });
  await api.tabs.reload(104);
  await store.setPlacement(104, 2);
  await store.setPlacement(109, "manual");
  await store.setTabCharacter(109, "character-05");
  // Skip image rendering in this worker test. Favicon recovery has its own suite.
  api.scripting.executeScript = async () => [];
  const originalGroups = await api.tabGroups.query({});
  const originalTabs = await api.tabs.query({});
  const group = t.mock.method(api.tabs, "group");
  const ungroup = t.mock.method(api.tabs, "ungroup");
  const update = t.mock.method(api.tabGroups, "update");

  globalThis.chrome = api;
  t.after(() => { delete globalThis.chrome; });
  await import("../background.js");
  await api.runtime.onInstalled.emit();
  await api.runtime.onStartup.emit();
  for (const id of [111, 114]) api.tabs.onCreated.emit(await api.tabs.get(id));

  // Model the live URLs and new IDs reported by the worker events.
  const get = api.tabs.get;
  const replacements = new Map([[209, 109], [213, 113]]);
  const changes = new Map([
    [101, { url: "https://canva.com/", status: "complete" }],
    [104, { url: "https://github.com/project", status: "complete" }],
    [110, { url: "https://figma.com/design", status: "complete" }],
    [111, { title: "Updated", status: "complete" }],
    [112, { pinned: false }],
  ]);
  api.tabs.get = async (id) => ({ ...await get(replacements.get(id) ?? id), id, ...changes.get(id) });
  for (const [id, change] of changes) api.tabs.onUpdated.emit(id, change, await api.tabs.get(id));
  for (const [added, removed] of replacements) api.tabs.onReplaced.emit(added, removed);
  // Cover the old 250 ms debounce as well as immediate writes.
  await new Promise((resolve) => setTimeout(resolve, 350));
  await afterMoves();

  assert.equal(group.mock.callCount(), 0);
  assert.equal(ungroup.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 0);
  assert.deepEqual(await api.tabGroups.query({}), originalGroups);
  assert.deepEqual(await api.tabs.query({}), originalTabs);
  assert.deepEqual(await store.getGrouping(), {
    ownedGroups: settings.ownedGroups, placements: { 104: 2, 209: "manual" },
  });
  const { tabCharacters, tabActivity } = await api.storage.local.get(["tabCharacters", "tabActivity"]);
  assert.equal(tabCharacters[109], undefined);
  assert.equal(tabCharacters[209], "character-05");
  assert.equal(tabActivity[109], undefined);
  assert.equal(tabActivity[113], undefined);
  assert(tabActivity[209] > 0 && tabActivity[213] > 0);

  api.tabs.onRemoved.emit(209, { isWindowClosing: false });
  assert.equal((await store.getGrouping()).placements[209], undefined);
  assert.equal((await store.getWorkspace()).tabCharacters[209], undefined);
});

test("manual Chrome movements and window transfers remain authoritative", async () => {
  const { api, store } = setup();
  await store.setPlacement(104, 2);
  await api.tabs.group({ groupId: 2, tabIds: 110 });
  await afterMoves();
  assert.equal((await store.getGrouping()).placements[110], "manual");
  assert.equal((await api.tabs.get(110)).groupId, 2);
  await api.tabs.ungroup(104);
  await api.tabs.group({ groupId: 1, tabIds: 110 });
  api.tabs.onAttached.emit(111, { newWindowId: 2, newPosition: 0 });
  await afterMoves();
  assert.deepEqual((await store.getGrouping()).placements, { 104: "manual", 110: "manual", 111: "manual" });
  assert.equal((await api.tabs.get(104)).groupId, -1);
  assert.equal((await api.tabs.get(110)).groupId, 1);
  await assert.rejects(ungroupTab(api, store, 110, 1));
  assert.equal((await api.tabs.get(110)).groupId, 1);
  assert.deepEqual((await store.getGrouping()).ownedGroups, {});
});

test("explicit Ungroup rejects stale membership and records an exclusion for an owned tab", async () => {
  const { api, store } = setup();
  await assert.rejects(ungroupTab(api, store, 101, 2));
  assert.equal((await api.tabs.get(101)).groupId, 1);
  await ungroupTab(api, store, 104, 2);
  await afterMoves();
  assert.equal((await api.tabs.get(104)).groupId, -1);
  assert.deepEqual(await store.getGrouping(), { ownedGroups: {}, placements: { 104: "manual" } });
  await store.removeTab(104, 211);
  assert.equal((await store.getGrouping()).placements[211], "manual");
  await store.removeTab(211);
  assert.equal((await store.getGrouping()).placements[211], undefined);
});

test("individual characters survive grouping, ungrouping and legacy cleanup", async () => {
  const { api, store } = setup();
  await api.storage.local.remove(["ownedGroups"]);
  await api.storage.local.set({ groupCharacters: { 1: "character-01" } });
  await store.setTabCharacter(109, "character-05");
  const previous = (await store.getWorkspace()).tabCharacters;
  const groupId = await api.tabs.group({ createProperties: { windowId: 1 }, tabIds: [109] });
  await store.recordGroup(groupId, "entertainment");
  assert.equal((await store.getWorkspace()).ownedGroups[groupId].category, "entertainment");
  await ungroupTab(api, store, 109, groupId);
  assert.equal((await api.tabs.get(109)).groupId, -1);
  assert.deepEqual(await store.getWorkspace(), { tabCharacters: previous, ownedGroups: {} });
  assert.equal((await api.storage.local.get("groupCharacters")).groupCharacters, undefined);
});

test("a new session never claims native groups by a reused ID", async () => {
  const { api, store } = setup();
  await api.storage.session.remove(["initialized"]);
  await store.reconcile();
  assert.deepEqual((await store.getWorkspace()).ownedGroups, {});
});
