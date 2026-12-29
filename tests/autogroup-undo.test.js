import test from "node:test";
import assert from "node:assert/strict";
import { createMockChrome } from "../preview/mock-chrome.js";
import { createStorage } from "../core/storage.js";
import { observeGroups } from "../core/groups.js";
import { createAutoGroup, registerAutoGroup } from "../core/autogroup/engine.js";
import { readJournal } from "../core/autogroup/journal.js";

function fixture() {
  const api = createMockChrome({
    tabs: [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({
      id, windowId: id < 6 ? 1 : 2, groupId: id === 2 ? 9 : id === 4 ? 10 : -1,
      title: id === 5 ? "Other" : "Redis", url: "https://example.org/" + id,
    })),
    groups: [{ id: 9, title: "Manual", windowId: 1 }, { id: 10, title: "Work", windowId: 1 }],
    settings: { ownedGroups: { 10: { owner: "tabguardian", category: "tech" } }, placements: { 3: -1 } },
  });
  const store = createStorage(api);
  observeGroups(api, store);
  const engine = createAutoGroup(api, store);
  return { api, store, engine };
}

test("concurrent commands serialize, no-op preserves undo and a fresh worker restores the initial workspace", async () => {
  const { api, store, engine } = fixture();
  const before = [await api.tabs.query({}), await api.tabGroups.query({}), await store.getGroupState()];
  const [a, b] = await Promise.all([engine.run(), engine.run()]);
  assert.deepEqual([a.status, b.status], ["completed", "unchanged"]);
  const reopened = createAutoGroup(api, createStorage(api));
  assert((await reopened.status()).canUndo);
  const undo = await reopened.undo();
  assert.equal(undo.status, "undone");
  assert.deepEqual(undo.restored.sort(), [1, 3, 6, 7, 8]);
  assert.deepEqual([await api.tabs.query({}), await api.tabGroups.query({}), await store.getGroupState()], before);
  assert.equal((await engine.undo()).status, "nothing-to-undo");
});

test("undo only reverses the latest successful run", async () => {
  const { engine, api } = fixture();
  const query = api.tabs.query;
  api.tabs.query = async (filters) => (await query(filters)).filter((tab) => tab.windowId === 1);
  const first = await engine.run();
  api.tabs.query = query;
  const second = await engine.run();
  assert.notEqual(first.operationId, second.operationId);
  assert.equal((await engine.undo()).status, "undone");
  assert.equal((await api.tabs.get(1)).groupId, first.created[0].groupId);
  assert.equal((await api.tabs.get(8)).groupId, -1);
});

test("manual members, moved members, reordered tabs and edited groups are never undone", async () => {
  for (const edit of [
    (api, groupId) => api.tabs.group({ groupId, tabIds: [5] }),
    (api) => api.tabs.group({ groupId: 9, tabIds: [1] }),
    (api) => api.tabs.onMoved.emit(1, { windowId: 1 }),
    (api, groupId) => api.tabGroups.update(groupId, { title: "My project" }),
    (api, groupId) => api.tabGroups.update(groupId, { color: "red" }),
    (api, groupId) => api.tabGroups.update(groupId, { collapsed: true }),
    (api, groupId) => api.tabGroups.update(groupId, { windowId: 2 }),
  ]) {
    const { api, engine } = fixture();
    const { groupId } = (await engine.run()).created[0];
    await edit(api, groupId);
    const before = await api.tabs.query({ windowId: 1 });
    const group = await api.tabGroups.get(groupId);
    const undo = await engine.undo();
    assert.equal(undo.status, "partial");
    assert.deepEqual(undo.restored.sort(), [6, 7, 8]);
    assert.deepEqual(await api.tabs.query({ windowId: 1 }), before);
    assert.deepEqual(await api.tabGroups.get(groupId), group);
  }
});

test("missing groups, closed windows and closed tabs return partial restoration", async () => {
  const { api, engine, store } = fixture();
  const { created } = await engine.run();
  const query = api.tabs.query;
  const groups = api.tabGroups.query;
  api.tabs.query = async (options) => (await query(options)).filter((t) => t.windowId === 2 && t.id !== 7);
  api.tabGroups.query = async (options) => (await groups(options)).filter((g) => g.windowId === 2);
  await store.removeTab(7);
  await store.removeGroup(created[0].groupId);
  const undo = await engine.undo();
  assert.equal(undo.status, "partial");
  assert.deepEqual(undo.restored, [6, 8]);
  assert.deepEqual(undo.issues.map((i) => i.reason), ["missing-or-edited-group", "closed-tabs"]);
});

test("order restoration moves only previously ungrouped members and skips a manually reordered window", async () => {
  for (const changed of [false, true]) {
    const { api, engine } = fixture();
    let order = [1, 2, 3, 4, 5];
    const query = api.tabs.query;
    api.tabs.query = async (filters) => (await query(filters)).map((tab) =>
      ({ ...tab, index: tab.windowId === 1 ? order.indexOf(tab.id) : tab.id }));
    const group = api.tabs.group;
    api.tabs.group = async (options) => {
      const id = await group(options);
      if (options.createProperties.windowId === 1) order = [1, 3, 2, 4, 5];
      return id;
    };
    const moved = [];
    api.tabs.move = async (id, { index }) => {
      moved.push(id);
      order.splice(order.indexOf(id), 1);
      order.splice(index, 0, id);
      api.tabs.onMoved.emit(id, {});
    };
    await engine.run();
    if (changed) order = [1, 3, 2, 5, 4];
    const undo = await engine.undo();
    assert.equal(undo.status, changed ? "partial" : "undone");
    assert.deepEqual(order, changed ? [1, 3, 2, 5, 4] : [1, 2, 3, 4, 5]);
    assert.deepEqual(moved, changed ? [] : [3]);
  }
});

test("interrupted execution resumes from known native IDs without duplicating or guessing ownership", async () => {
  const { api, store, engine } = fixture();
  store.saveAutoGroup = async () => { throw new Error("worker interrupted"); };
  const result = await engine.run();
  assert.equal(result.status, "partial");
  const { active } = await readJournal(api);
  assert.equal(active.entries.length, 1);
  const fresh = createAutoGroup(api, createStorage(api));
  assert.deepEqual(await fresh.status(), { canUndo: true, interrupted: true });
  assert.equal((await api.tabGroups.query({})).length, 3);
  const undo = await fresh.undo();
  assert.equal(undo.status, "partial");
  assert.deepEqual(undo.restored, [1, 3]);
  const manual = await api.tabs.group({ createProperties: { windowId: 1 }, tabIds: [1, 3] });
  await api.storage.session.set({ autoGroupJournal: { active: { id: "lost", entries: [], windows: {},
    pending: { tabIds: [1, 3], windowId: 1 } } } });
  assert.equal((await fresh.undo()).status, "nothing-to-undo");
  assert.equal((await api.tabs.get(1)).groupId, manual);
  assert.equal((await store.getGroupState()).ownedGroups[manual], undefined);
});

test("interrupted undo never replays an already completed native ungroup", async (t) => {
  const { api, engine } = fixture();
  await engine.run();
  const set = api.storage.session.set;
  let interrupted = false;
  api.storage.session.set = async (value) => {
    if (!interrupted && value.autoGroupJournal?.last?.entries.some((e) => e.done)) {
      interrupted = true;
      throw new Error("interrupted");
    }
    return set(value);
  };
  const ungroup = t.mock.method(api.tabs, "ungroup");
  await assert.rejects(engine.undo(), /interrupted/);
  const result = await createAutoGroup(api, createStorage(api)).undo();
  assert.equal(result.status, "partial");
  assert.equal(ungroup.mock.callCount(), 2);
  assert.deepEqual((await api.tabGroups.query({})).map((g) => g.id), [9, 10]);
});

test("the command interface accepts only known operations from the packaged popup", async () => {
  const { api, store } = fixture();
  let handler;
  api.runtime = { id: "abc", getURL: (path) => "chrome-extension://abc/" + path,
    onMessage: { addListener: (fn) => { handler = fn; } } };
  registerAutoGroup(api, store);
  const sender = { id: "abc", url: api.runtime.getURL("popup/popup.html") };
  for (const url of ["https://example.com/", sender.url + "?preview"]) {
    assert.equal(handler({ type: "AUTOGROUP_RUN" }, { ...sender, url }, assert.fail), undefined);
  }
  assert.equal(handler({ type: "OTHER" }, sender, assert.fail), undefined);
  const send = (type) => new Promise((resolve) => handler({ type, tabIds: [2] }, sender, resolve));
  assert.equal((await send("AUTOGROUP_STATUS")).canUndo, false);
  assert.equal((await send("AUTOGROUP_RUN")).created.length, 2);
  assert.equal((await api.tabs.get(2)).groupId, 9);
  assert.equal((await send("AUTOGROUP_UNDO")).status, "undone");
});

test("engine plan inspection is read-only even before metadata migration", async (t) => {
  const { api, engine } = fixture();
  const writes = [api.storage.local, api.storage.session].flatMap((area) =>
    ["set", "remove"].map((method) => t.mock.method(area, method)));
  const plan = await engine.plan();
  assert.equal(plan.groups.length, 2);
  for (const write of writes) assert.equal(write.mock.callCount(), 0);
});

test("journal checkpoints contain identities and layout without raw page URLs or page titles", async () => {
  const { api, engine } = fixture();
  const query = api.tabs.query;
  api.tabs.query = async (options) => (await query(options)).map((tab) =>
    ({ ...tab, title: tab.title + " private phrase", url: tab.url + "?secret=123" }));
  await engine.run();
  const journal = await readJournal(api);
  assert(journal.last);
  assert.doesNotMatch(JSON.stringify(journal), /example\.org|private phrase|secret=123/);
});

test("partial undo preserves retryable entries and never repeats a completed window", async () => {
  const { api, engine } = fixture();
  await engine.run();
  const ungroup = api.tabs.ungroup;
  const calls = [];
  api.tabs.ungroup = async (ids) => {
    calls.push(ids);
    if (calls.length === 2) throw new Error("temporarily busy");
    return ungroup(ids);
  };
  const first = await engine.undo();
  assert.equal(first.status, "partial");
  assert(first.retryable);
  assert.deepEqual(first.restored, [6, 7, 8]);
  assert.deepEqual(first.entries.map((e) => e.outcome), ["failed", "restored"]);
  assert.deepEqual(first.entries[0].remaining, [1, 3]);
  const next = createAutoGroup(api, createStorage(api));
  assert((await next.status()).canUndo);
  const retry = await next.undo();
  assert.equal(retry.status, "undone");
  assert.deepEqual(retry.entries.map((e) => e.outcome), ["restored", "already-restored"]);
  assert.deepEqual(retry.restored, [1, 3]);
  assert.deepEqual(calls, [[6, 7, 8], [1, 3], [1, 3]]);
  assert(!(await next.status()).canUndo);
});

test("a manually edited entry stays skipped even if its appearance is later restored before retry", async () => {
  const { api, engine } = fixture();
  const { created } = await engine.run();
  const first = created[0].groupId;
  await api.tabGroups.update(first, { title: "Personal" });
  const ungroup = api.tabs.ungroup;
  api.tabs.ungroup = async () => { throw new Error("busy"); };
  const partial = await engine.undo();
  assert.deepEqual(partial.entries.map((e) => e.outcome), ["skipped", "failed"]);
  await api.tabGroups.update(first, { title: "Redis" });
  api.tabs.ungroup = ungroup;
  const retry = await engine.undo();
  assert.equal(retry.status, "partial");
  assert.equal(retry.retryable, false);
  assert.deepEqual(retry.restored, [6, 7, 8]);
  assert.equal((await api.tabs.get(1)).groupId, first);
  assert((await readJournal(api)).last.finished);
  assert.equal((await engine.undo()).status, "nothing-to-undo");
});

test("when all original tabs disappear an interrupted entry cannot count as restored", async (t) => {
  const { api, engine, store } = fixture();
  await engine.run();
  const journal = await readJournal(api);
  const first = journal.last.entries[0];
  Object.assign(first, { reversing: true, requested: first.tabIds });
  journal.last.undoing = true;
  await api.storage.session.set({ autoGroupJournal: journal });
  const tabs = api.tabs.query;
  const groups = api.tabGroups.query;
  api.tabs.query = async (opts) => (await tabs(opts)).filter((t) => !first.tabIds.includes(t.id));
  api.tabGroups.query = async (opts) => (await groups(opts)).filter((g) => g.id !== first.groupId);
  const cleanup = t.mock.method(store, "restoreAutoGroup");
  const undo = await engine.undo();
  assert.equal(undo.entries[0].reason, "no-surviving-tabs");
  assert.equal(undo.entries[0].outcome, "skipped");
  assert.deepEqual(undo.restored, [6, 7, 8]);
  assert.equal(cleanup.mock.callCount(), 1);
});

test("post-ungroup storage failure retries metadata cleanup only", async (t) => {
  const { api, store, engine } = fixture();
  await engine.run();
  const restore = store.restoreAutoGroup;
  let fail = true;
  store.restoreAutoGroup = async (...args) => {
    if (fail) {
      fail = false;
      throw new Error("write unavailable");
    }
    return restore(...args);
  };
  const ungroup = t.mock.method(api.tabs, "ungroup");
  const first = await engine.undo();
  assert(first.retryable);
  const retry = await createAutoGroup(api, createStorage(api)).undo();
  assert.equal(retry.status, "undone");
  assert.deepEqual(retry.restored, [6, 7, 8]);
  assert.equal(ungroup.mock.callCount(), 2);
  assert.equal((await store.getGroupState()).placements[6], undefined);
});

test("a newly added tab between validation and mutation protects its entire group", async () => {
  const { api, engine } = fixture();
  const { created } = await engine.run();
  const groupId = created[0].groupId;
  const set = api.storage.session.set;
  let added = false;
  api.storage.session.set = async (data) => {
    await set(data);
    if (!added && data.autoGroupJournal.last?.entries[0]?.reversing) {
      added = true;
      await api.tabs.group({ tabIds: [5], groupId });
    }
  };
  const result = await engine.undo();
  assert.equal(result.entries[0].reason, "changed-before-undo");
  assert.deepEqual((await api.tabs.query({ groupId })).map((t) => t.id), [1, 3, 5]);
});

test("an order-only retry never ungroups a second time or replays a completed move", async (t) => {
  for (const applied of [false, true]) {
    const { api, engine } = fixture();
    let order = [1, 2, 3, 4, 5];
    const query = api.tabs.query;
    api.tabs.query = async (opts) => (await query(opts)).filter((tab) => tab.windowId === 1)
      .map((tab) => ({ ...tab, index: order.indexOf(tab.id) }));
    const group = api.tabs.group;
    api.tabs.group = async (opts) => {
      const id = await group(opts);
      order = [1, 3, 2, 4, 5];
      return id;
    };
    let attempts = 0;
    api.tabs.move = async (id, { index }) => {
      attempts++;
      if (applied || attempts > 1) {
        order.splice(order.indexOf(id), 1);
        order.splice(index, 0, id);
      }
      if (attempts === 1) throw new Error("move interrupted");
    };
    const ungroup = t.mock.method(api.tabs, "ungroup");
    await engine.run();
    const first = await engine.undo();
    assert(first.retryable);
    assert.equal(first.issues[0].reason, "order-failed");
    const retry = await createAutoGroup(api, createStorage(api)).undo();
    assert.equal(retry.status, "undone");
    assert.deepEqual(retry.restored, []);
    assert.equal(ungroup.mock.callCount(), 1);
    assert.equal(attempts, applied ? 1 : 2);
    assert.deepEqual(order, [1, 2, 3, 4, 5]);
  }
});

test("uncertain creation does not let undo fall through to an older operation", async () => {
  const { api, engine } = fixture();
  const previous = await engine.run();
  const journal = await readJournal(api);
  journal.active = { id: "interrupted", entries: [], windows: {},
    pending: { windowId: 1, tabIds: [5, 20], groupId: 90 } };
  await api.storage.session.set({ autoGroupJournal: journal });
  assert.equal((await engine.undo()).status, "nothing-to-undo");
  assert.equal((await api.tabs.get(1)).groupId, previous.created[0].groupId);
  const status = await engine.status();
  assert(!status.canUndo);
  assert.equal(status.warnings[0].groupId, 90);
});

test("a fresh worker at either side of every undo checkpoint never repeats ungroup or move", async () => {
  // First count the normal writes, then stop just before and after each one.
  let writes = 0;
  for (let stop = 0; stop <= writes; stop++) {
    for (const committed of stop ? [false, true] : [false]) {
      const { api, engine } = fixture();
      let order = [1, 2, 3, 4, 5];
      const query = api.tabs.query;
      api.tabs.query = async (opts) => (await query(opts)).filter((tab) => tab.windowId === 1)
        .map((tab) => ({ ...tab, index: order.indexOf(tab.id) }));
      const group = api.tabs.group;
      api.tabs.group = async (opts) => {
        const result = await group(opts);
        order = [1, 3, 2, 4, 5];
        return result;
      };
      await engine.run();
      const ungroup = api.tabs.ungroup;
      const calls = [];
      api.tabs.ungroup = async (ids) => { calls.push("ungroup"); return ungroup(ids); };
      api.tabs.move = async (id, { index }) => {
        calls.push("move");
        order.splice(order.indexOf(id), 1);
        order.splice(index, 0, id);
      };
      const set = api.storage.session.set;
      let count = 0;
      api.storage.session.set = async (data) => {
        count++;
        if (!stop || count < stop) return set(data);
        if (committed && count === stop) await set(data);
        throw new Error("worker stopped");
      };
      if (!stop) {
        assert.equal((await engine.undo()).status, "undone");
        writes = count;
        assert(writes > 0);
      } else {
        await assert.rejects(engine.undo(), /worker stopped/);
        api.storage.session.set = set;
        const fresh = createAutoGroup(api, createStorage(api));
        await fresh.undo();
        assert.equal((await fresh.status()).canUndo, false);
      }
      assert.deepEqual(calls, ["ungroup", "move"], JSON.stringify({ stop, committed }));
      assert.deepEqual(order, [1, 2, 3, 4, 5]);
      assert.deepEqual((await createStorage(api).getGrouping()).placements, { 3: -1 });
    }
  }
});
