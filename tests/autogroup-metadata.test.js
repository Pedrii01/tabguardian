import test from "node:test";
import assert from "node:assert/strict";
import { createStorage } from "../core/storage.js";
import { createMockChrome } from "../preview/mock-chrome.js";

test("legacy metadata migrates together once, preserving exclusions and unknown ownership", async (t) => {
  const api = createMockChrome();
  const local = api.storage.local;
  const unknown = { owner: "another", category: "tech" };
  await local.set({ ownedGroups: { 1: unknown, 2: { owner: "tabguardian", category: "tech" },
    3: { owner: "tabguardian", source: "unverified", category: "tech" } },
    placements: { 100: "manual", 101: 2, 102: -1, 103: "corrupt" } });
  const store = createStorage(api);
  const set = t.mock.method(local, "set");
  const state = await store.getGroupState();
  assert.equal(state.groupSchemaVersion, 2);
  assert.deepEqual(Object.keys(state.ownedGroups), ["2"]);
  assert.equal(state.ownedGroups[2].contextId, "intent:development");
  assert.equal(state.ownedGroups[2].category, "tech");
  assert.deepEqual(Object.values(state.placements).map((p) => p.mode), ["manual", "grouped", "ungrouped", "excluded"]);
  assert.equal(state.placements[101].groupId, 2);
  assert.deepEqual((await local.get("ownedGroups")).ownedGroups[1], unknown);
  assert.deepEqual(await createStorage(api).getGroupState(), state);
  assert.equal(set.mock.callCount(), 1);
  assert.deepEqual((await store.getGrouping()).placements, { 100: "manual", 101: 2, 102: -1, 103: "manual" });
});

test("failed migration and unknown schema versions leave original data intact", async () => {
  const api = createMockChrome();
  const local = api.storage.local;
  await local.set({ placements: { 109: "manual" } });
  const keys = ["placements", "ownedGroups", "groupSchemaVersion", "tabCharacters"];
  const before = await local.get(keys);
  const set = local.set;
  local.set = async () => { throw new Error("quota"); };
  await assert.rejects(createStorage(api).getGroupState(), /quota/);
  assert.deepEqual(await local.get(keys), before);
  local.set = set;
  await local.set({ groupSchemaVersion: 999 });
  await assert.rejects(createStorage(api).getGroupState(), /schema/);
  assert.deepEqual(await local.get(keys), { ...before, groupSchemaVersion: 999 });
});

test("topic and intent identities and provenance survive worker restarts and restore precisely", async () => {
  const api = createMockChrome();
  const store = createStorage(api);
  await store.setPlacement(111, -1);
  const entry = { operationId: "one", windowId: 1, groupId: 10, tabIds: [110, 111],
    type: "topic", contextId: "topic:redis", previous: { 111: { mode: "ungrouped", source: "legacy" } } };
  await store.saveAutoGroup(entry);
  await store.saveAutoGroup({ ...entry, groupId: 11, tabIds: [108, 109], contextId: "topic:react" });
  await store.saveAutoGroup({ ...entry, groupId: 12, tabIds: [112, 113], type: "intent", contextId: "intent:development" });
  const state = await createStorage(api).getGroupState();
  assert.equal(state.ownedGroups[10].contextId, "topic:redis");
  assert.equal(state.ownedGroups[11].contextId, "topic:react");
  assert.equal(state.ownedGroups[12].type, "intent");
  assert.equal(state.placements[111].operationId, "one");
  await store.setPlacement(110, "manual");
  await store.restoreAutoGroup(entry);
  const after = await store.getGrouping();
  assert.equal(after.placements[110], "manual");
  assert.equal(after.placements[111], -1);
  assert.equal(after.ownedGroups[10], undefined);
  assert.equal(after.ownedGroups[11].contextId, "topic:react");
});

test("malformed maps and ambiguous legacy placements fail closed without rewriting exclusions", async () => {
  const api = createMockChrome();
  const store = createStorage(api);
  for (const bad of [[], "manual", null]) {
    await api.storage.local.set({ placements: bad });
    await assert.rejects(store.inspectGrouping(), /metadata/);
    await assert.rejects(store.getGroupState(), /metadata/);
    assert.deepEqual((await api.storage.local.get("placements")).placements, bad);
  }
  const invalid = { mode: "ungrouped", source: "legacy", manual: true };
  await api.storage.local.set({ placements: { 101: invalid, 102: "manual" } });
  assert.equal((await store.getGroupState()).placements[101].mode, "excluded");
  assert.deepEqual((await api.storage.local.get("placements")).placements[101], invalid);
  await assert.rejects(store.saveAutoGroup({ groupId: 6, windowId: 1, operationId: "run",
    tabIds: [101, 102], type: "topic", contextId: "topic:redis" }), /Placement/);
  assert.equal((await store.getGrouping()).placements[102], "manual");
});

test("invalid provenance never grants ownership or permits a conflicting save", async () => {
  const api = createMockChrome();
  const store = createStorage(api);
  const valid = { owner: "tabguardian", source: "autogroup", type: "intent", contextId: "intent:design",
    operationId: "one", windowId: 1 };
  const ownedGroups = { 2: valid, 3: { ...valid, operationId: "  " }, 4: { ...valid, windowId: -1 },
    5: { ...valid, contextId: "topic:redis" }, 6: { ...valid, type: "topic", contextId: "topic:bad slug" } };
  await api.storage.local.set({ ownedGroups });
  assert.deepEqual((await store.getGroupState()).ownedGroups, { 2: valid });
  await assert.rejects(store.saveAutoGroup({ ...valid, groupId: 2, tabIds: [1, 2],
    contextId: "intent:social" }), /Ownership/);
  assert.deepEqual((await api.storage.local.get("ownedGroups")).ownedGroups, ownedGroups);
});
