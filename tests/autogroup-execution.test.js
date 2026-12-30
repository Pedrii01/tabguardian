import test from "node:test";
import assert from "node:assert/strict";
import { createMockChrome } from "../preview/mock-chrome.js";
import { createStorage } from "../core/storage.js";
import { observeGroups, withGroupLock } from "../core/groups.js";
import { planAutoGroup } from "../core/autogroup/planner.js";
import { normalTabs, executePlan } from "../core/autogroup/executor.js";
import { createAutoGroup } from "../core/autogroup/engine.js";
import { readJournal } from "../core/autogroup/journal.js";

function fixture() {
  const api = createMockChrome({
    tabs: [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({
      id, windowId: id <= 4 ? 1 : id <= 6 ? 2 : 3, windowType: id <= 6 ? "normal" : "popup",
      groupId: id === 2 ? 10 : -1, title: id === 4 ? "Other" : "Redis tutorial",
      url: "https://example.org/" + id,
    })),
    groups: [{ id: 10, windowId: 1, title: "Manual", color: "yellow", collapsed: true }],
    settings: { tabCharacters: { 1: "character-01" }, placements: { 3: -1 } },
  });
  const store = createStorage(api);
  observeGroups(api, store);
  const plan = async () => planAutoGroup({ tabs: await normalTabs(api), groups: await api.tabGroups.query({}),
    ...await store.getGroupState() });
  const execute = (proposal) => withGroupLock(async () => executePlan(api, store, proposal, await readJournal(api)));
  return { api, store, plan, execute };
}

test("native batching across normal windows preserves existing groups, placements and characters", async (t) => {
  const { api, store, plan, execute } = fixture();
  const manual = await api.tabGroups.get(10);
  const group = t.mock.method(api.tabs, "group");
  const proposal = await plan();
  assert.equal(group.mock.callCount(), 0);
  const result = await execute(proposal);
  assert.equal(result.status, "completed");
  assert.deepEqual(group.mock.calls.map((c) => c.arguments[0]), [
    { tabIds: [1, 3], createProperties: { windowId: 1 } },
    { tabIds: [5, 6], createProperties: { windowId: 2 } },
  ]);
  assert.deepEqual(await api.tabGroups.get(10), manual);
  assert.equal((await api.tabs.get(2)).groupId, 10);
  assert.equal((await api.tabs.get(7)).groupId, -1);
  const state = await store.getGroupState();
  for (const g of result.created) {
    assert.equal((await api.tabGroups.get(g.groupId)).title, "Redis");
    assert.equal(state.ownedGroups[g.groupId].contextId, "topic:redis");
    for (const id of g.tabIds) assert.equal(state.placements[id].operationId, result.operationId);
  }
  assert.equal((await store.getWorkspace()).tabCharacters[1], "character-01");
  assert.equal((await execute(await plan())).status, "unchanged");
  assert.equal((await readJournal(api)).last.id, result.operationId);
  assert.equal((await execute(proposal)).created.length, 0);
  assert.equal(group.mock.callCount(), 2);
});

test("stale candidates cancel their entire native batch, independent windows still succeed", async () => {
  for (const change of [{ url: "https://other.com" }, { title: "Changed" }, { windowId: 5 },
    { groupId: 10 }, { pinned: true }, { pendingUrl: "https://pending/" }, null]) {
    const { api, plan, execute } = fixture();
    const proposal = await plan();
    const query = api.tabs.query;
    api.tabs.query = async (options) => (await query(options)).flatMap((tab) =>
      tab.id !== 3 ? [tab] : change ? [{ ...tab, ...change }] : []);
    const result = await execute(proposal);
    assert.equal(result.status, "partial");
    assert.equal(result.failures[0].reason, "stale");
    assert.equal((await api.tabs.get(1)).groupId, -1);
    assert.equal(result.created[0].windowId, 2);
  }
});

test("a manual round trip or in-window move after planning vetoes automatic control", async () => {
  const { api, store, plan, execute } = fixture();
  const proposal = await plan();
  await api.tabs.group({ groupId: 10, tabIds: [1] });
  await api.tabs.ungroup(1);
  api.tabs.onMoved.emit(5, { windowId: 2, fromIndex: 0, toIndex: 1 });
  const result = await execute(proposal);
  assert.equal(result.created.length, 0);
  assert.equal((await store.getGrouping()).placements[1], "manual");
  assert.equal((await store.getGrouping()).placements[5], "manual");
});

test("late context collisions and Chrome failures leave protected groups untouched", async () => {
  const { api, plan, execute } = fixture();
  const proposal = await plan();
  await api.tabGroups.update(10, { title: "Redis" });
  api.tabs.group = async () => { throw new Error("sensitive page URL"); };
  const result = await execute(proposal);
  assert.deepEqual(result.failures.map((f) => f.reason), ["stale", "native-or-storage-failure"]);
  assert(!JSON.stringify(result).includes("sensitive"));
  assert.equal((await api.tabGroups.query({})).length, 1);
  assert.equal((await readJournal(api)).last, undefined);
});

test("a failed title update keeps an undo record and subsequent groups succeed", async () => {
  const { api, store, plan, execute } = fixture();
  const update = api.tabGroups.update;
  api.tabGroups.update = (id, props) => id === 11 ? Promise.reject(new Error()) : update(id, props);
  const result = await execute(await plan());
  assert.equal(result.status, "partial");
  assert.equal(result.created.length, 2);
  assert.equal((await readJournal(api)).last.entries[0].appearance.title, "");
  assert.equal((await store.getGroupState()).ownedGroups[11].operationId, result.operationId);
});

test("a changed native result is reported as partial and never adopted or renamed", async () => {
  const { api, store, execute, plan } = fixture();
  const group = api.tabs.group;
  api.tabs.group = async (options) => {
    const id = await group(options);
    if (options.createProperties.windowId === 1) await api.tabGroups.update(id, { title: "Personal" });
    return id;
  };
  const result = await execute(await plan());
  assert.equal(result.status, "partial");
  assert.deepEqual(result.unconfirmed, [11]);
  assert.equal((await api.tabGroups.get(11)).title, "Personal");
  assert.equal((await store.getGroupState()).ownedGroups[11], undefined);
  assert.deepEqual((await readJournal(api)).last.entries.map((e) => e.groupId), [12]);
});

test("the first operation after Chrome returns an ID is a durable pending checkpoint", async () => {
  const { api, store, plan, execute } = fixture();
  const proposal = await plan();
  const calls = [];
  const group = api.tabs.group;
  const set = api.storage.session.set;
  const get = api.tabGroups.get;
  const query = api.tabs.query;
  api.tabs.group = async (args) => {
    assert.deepEqual((await readJournal(api)).active.pending.tabIds, args.tabIds);
    const id = await group(args);
    calls.push("native-" + id);
    return id;
  };
  api.storage.session.set = async (data) => {
    const pending = data.autoGroupJournal?.active?.pending;
    if (pending?.groupId) calls.push("saved-" + pending.groupId);
    await set(data);
  };
  api.tabGroups.get = (id) => { calls.push("get"); return get(id); };
  api.tabs.query = (options) => { calls.push("query"); return query(options); };
  const result = await execute(proposal);
  assert.equal(result.status, "completed");
  for (const { groupId } of result.created) {
    assert.equal(calls[calls.indexOf("native-" + groupId) + 1], "saved-" + groupId);
  }
  assert.equal((await store.getGroupState()).ownedGroups[11].operationId, result.operationId);
});

test("loss of the worker with and without an acknowledged ID reports uncertainty without adopting groups", async () => {
  for (const acknowledged of [false, true]) {
    const { api, store, plan, execute } = fixture();
    const set = api.storage.session.set;
    let down = false;
    api.storage.session.set = async (data) => {
      if (down) throw new Error("worker stopped");
      if (data.autoGroupJournal.active?.pending?.groupId) {
        down = true;
        if (acknowledged) await set(data);
        throw new Error("worker stopped");
      }
      return set(data);
    };
    await assert.rejects(execute(await plan()), /worker stopped/);
    api.storage.session.set = set;
    const { active } = await readJournal(api);
    assert.equal(active.pending.groupId, acknowledged ? 11 : undefined);
    const fresh = createAutoGroup(api, createStorage(api));
    const status = await fresh.status();
    assert(status.interrupted && !status.canUndo);
    assert.equal(status.warnings[0].operationId, active.id);
    assert.equal(status.warnings[0].groupId, acknowledged ? 11 : undefined);
    assert.deepEqual(status.warnings[0].tabIds, [1, 3]);
    assert.equal((await store.getGroupState()).ownedGroups[11], undefined);
    assert.equal((await api.tabGroups.get(11)).title, "");
    assert.equal((await fresh.undo()).status, "nothing-to-undo");
  }
});

test("storage failure before the native call prevents mutations and forged plans never execute", async (t) => {
  const { api, plan, execute } = fixture();
  const proposal = await plan();
  const group = t.mock.method(api.tabs, "group");
  await assert.rejects(execute(structuredClone(proposal)), /validated local plan/);
  api.storage.session.set = async () => { throw new Error("unavailable"); };
  await assert.rejects(execute(proposal), /unavailable/);
  assert.equal(group.mock.callCount(), 0);
});

test("manual moves and navigation across checkpoint boundaries cancel affected changes", async () => {
  for (const phase of ["before", "after", "naming"]) {
    const { api, plan, execute, store } = fixture();
    const set = api.storage.session.set;
    let fired = false;
    api.storage.session.set = async (data) => {
      await set(data);
      const active = data.autoGroupJournal.active;
      if (fired || !active) return;
      if (phase === "before" && active.pending) {
        fired = true;
        await api.tabs.group({ groupId: 10, tabIds: [1] });
      } else if (phase === "after" && active.pending?.groupId) {
        fired = true;
        const query = api.tabs.query;
        api.tabs.query = async (opts) => (await query(opts)).map((tab) =>
          tab.id === 1 ? { ...tab, url: "https://new.test" } : tab);
      } else if (phase === "naming" && active.entries[0]?.naming) {
        fired = true;
        await api.tabs.group({ groupId: 10, tabIds: [1] });
      }
    };
    const result = await execute(await plan());
    assert(fired);
    assert.equal(result.status, "partial");
    if (phase !== "after") {
      assert.equal((await api.tabs.get(1)).groupId, 10);
      assert.equal((await store.getGrouping()).placements[1], "manual");
    }
    assert.equal((await api.tabGroups.get(10)).title, "Manual");
    if (phase !== "before") assert.equal((await api.tabGroups.get(11)).title, "");
  }
});

test("verified appearance, membership and provenance are necessary for readiness", async () => {
  const { api, plan, execute, store } = fixture();
  const update = api.tabGroups.update;
  api.tabGroups.update = async (id, props) => {
    const saved = (await readJournal(api)).active.entries.find((entry) => entry.groupId === id);
    assert(saved.naming && !saved.ready);
    const response = await update(id, props);
    if (id === 11) await update(id, { color: "orange" });
    return response;
  };
  const result = await execute(await plan());
  assert.equal(result.status, "partial");
  assert.equal(result.failures[0].reason, "appearance-mismatch");
  const { last } = await readJournal(api);
  assert.equal(last.entries[0].ready, false);
  assert.equal(last.entries[1].ready, true);
  const undo = await createAutoGroup(api, store).undo();
  assert.equal(undo.status, "partial");
  assert.equal((await api.tabGroups.get(11)).color, "orange");
});

test("worker interrupted after styling verifies the live appearance before enabling undo", async () => {
  const { api, plan, execute } = fixture();
  const set = api.storage.session.set;
  api.storage.session.set = async (data) => {
    if (data.autoGroupJournal.active?.entries[0]?.ready) throw new Error("worker stopped");
    return set(data);
  };
  await assert.rejects(execute(await plan()), /worker stopped/);
  api.storage.session.set = set;
  const fresh = createAutoGroup(api, createStorage(api));
  assert.deepEqual(await fresh.status(), { canUndo: true, interrupted: true });
  assert((await readJournal(api)).last.entries[0].ready);
  assert.deepEqual((await fresh.undo()).restored, [1, 3]);
});

test("competing membership events during native creation prevent naming even after a round trip", async () => {
  const { api, store, plan, execute } = fixture();
  const group = api.tabs.group;
  api.tabs.group = async (opts) => {
    const id = await group(opts);
    if (opts.createProperties.windowId === 1) {
      await group({ groupId: 10, tabIds: [1] });
      await group({ groupId: id, tabIds: [1] });
    }
    return id;
  };
  const result = await execute(await plan());
  assert.deepEqual(result.unconfirmed, [11]);
  assert.equal((await api.tabGroups.get(11)).title, "");
  await withGroupLock(async () => {});
  assert.equal((await store.getGrouping()).placements[1], "manual");
  const undo = await createAutoGroup(api, store).undo();
  assert.equal(undo.status, "partial");
  assert.equal(undo.issues[0].groupId, 11);
  assert.deepEqual(undo.restored, [5, 6]);
});

test("a lost native response reports the affected tabs without guessing a group ID", async () => {
  const { api, store, plan, execute } = fixture();
  const group = api.tabs.group;
  api.tabs.group = async (options) => {
    await group(options);
    throw new Error("lost response");
  };
  const result = await execute(await plan());
  assert.equal(result.status, "partial");
  assert(result.failures.every((failure) => failure.reason === "unconfirmed-creation"));
  assert.deepEqual(result.created, []);
  const fresh = createAutoGroup(api, store);
  const status = await fresh.status();
  assert.equal(status.canUndo, false);
  assert.deepEqual(status.warnings.map((w) => w.tabIds), [[1, 3], [5, 6]]);
  assert.deepEqual((await store.getGroupState()).ownedGroups, {});
  assert.equal((await fresh.undo()).status, "nothing-to-undo");
});

test("unknown ownership is preserved and a conflicting creation does not block future commands", async () => {
  const { api, store, plan, execute } = fixture();
  const unknown = { owner: "future-version", source: "other" };
  await api.storage.local.set({ ownedGroups: { 11: unknown } });
  const result = await execute(await plan());
  assert.equal(result.failures[0].reason, "ownership-conflict");
  assert.equal((await api.tabGroups.get(11)).title, "");
  const fresh = createAutoGroup(api, store);
  assert.equal((await fresh.undo()).status, "partial");
  assert.deepEqual((await api.storage.local.get("ownedGroups")).ownedGroups[11], unknown);
});

test("uncertain creation reserves only its live window and context, even if the ID checkpoint was lost", async (t) => {
  for (const persistent of [false, true]) {
    const api = createMockChrome({
      tabs: [1, 2, 3, 4, 5, 6].map((id) => ({ id, title: "Redis", groupId: -1,
        url: "https://example.org/" + id, windowId: id <= 4 ? 1 : 2, incognito: id <= 4 })),
      groups: [], settings: {},
    });
    const store = createStorage(api);
    observeGroups(api, store);
    const create = t.mock.method(api.tabs, "group");
    const query = api.tabs.query;
    api.tabs.query = async (opts) => (await query(opts)).filter((tab) => tab.id <= 2);
    const set = api.storage.session.set;
    let failed = false;
    api.storage.session.set = async (data) => {
      if ((!failed && data.autoGroupJournal?.active?.pending?.groupId) || (failed && persistent)) {
        failed = true;
        throw new Error("checkpoint unavailable");
      }
      return set(data);
    };
    const run = createAutoGroup(api, store).run();
    if (persistent) await assert.rejects(run, /checkpoint unavailable/);
    else assert.deepEqual((await run).unconfirmed, [1]);
    api.storage.session.set = set;
    api.tabs.query = query;
    const fresh = createAutoGroup(api, createStorage(api));
    const [warning] = (await fresh.status()).warnings;
    assert.equal(warning.contextId, "topic:redis");
    assert.equal(warning.incognito, true);
    assert.equal(warning.groupId, persistent ? undefined : 1);
    const next = await fresh.plan();
    assert.deepEqual(next.groups.map((g) => g.tabIds), [[5, 6]]);
    assert.deepEqual(next.skipped.filter((s) => s.reason === "existing-context").map((s) => s.tabId), [3, 4]);
    assert.equal((await fresh.run()).created.length, 1);
    assert.equal((await fresh.run()).status, "unchanged");
    assert.equal(create.mock.callCount(), 2);
    assert.deepEqual((await fresh.undo()).restored, [5, 6]);
    assert.equal((await api.tabGroups.get(1)).title, "");
    assert.equal((await store.getGroupState()).ownedGroups[1], undefined);
    await api.tabs.ungroup([1, 2]);
    assert((await fresh.plan()).groups.some((g) => g.incognito && g.tabIds.includes(3)));
  }
});

test("a browsing-mode mismatch prevents both ownership recovery and undo", async () => {
  for (const interrupted of [false, true]) {
    const { api, store, plan, execute } = fixture();
    const query = api.tabs.query;
    let incognito = true;
    api.tabs.query = async (opts) => (await query(opts)).map((tab) =>
      ({ ...tab, incognito: tab.windowId === 1 && incognito }));
    if (interrupted) store.saveAutoGroup = async () => { throw new Error("interrupted"); };
    const result = await execute(await plan());
    assert.equal((await readJournal(api))[interrupted ? "active" : "last"].entries[0].incognito, true);
    incognito = false;
    const fresh = createAutoGroup(api, createStorage(api));
    if (interrupted) {
      assert.equal((await fresh.status()).warnings[0].reason, "recovery-conflict");
      assert.equal((await store.getGroupState()).ownedGroups[11], undefined);
    } else {
      assert.equal((await store.getGroupState()).ownedGroups[11].incognito, true);
      assert.deepEqual((await fresh.undo()).restored, [5, 6]);
    }
    assert.equal((await api.tabs.get(1)).groupId, result.created[0].groupId);
  }
});

test("a closed window is skipped and a newly opened window waits for the next plan", async () => {
  const { api, plan, execute } = fixture();
  const proposal = await plan();
  const query = api.tabs.query;
  api.tabs.query = async filters => {
    const tabs = (await query(filters)).filter(t => t.windowId !== 2);
    if (filters.windowId == null) {
      for (const id of [91,92]) tabs.push({ ...tabs[0], id, windowId: 9, groupId: -1 });
    }
    return tabs;
  };
  const result = await execute(proposal);
  assert.deepEqual(result.created.map(g => g.windowId), [1]);
  assert.deepEqual(result.failures.map(f => f.reason), ["stale"]);
  assert.deepEqual((await plan()).groups.map(g => g.windowId), [9]);
});

test("lexical proposals recheck downloads after the pending checkpoint", async () => {
  const { api, plan, execute } = fixture();
  const proposal = await plan();
  let reads = 0;
  api.downloads.search = async () => ++reads === 1 ? [] :
    [{ state:"in_progress", referrer:"https://example.org/1" }];
  const result = await execute(proposal);
  assert.deepEqual(result.created.map(g => g.windowId), [2]);
  assert.deepEqual(result.failures.map(f => f.reason), ["stale"]);
  assert.equal((await api.tabs.get(1)).groupId, -1);
});
