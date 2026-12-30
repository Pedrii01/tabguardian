import test from "node:test";
import assert from "node:assert/strict";
import { createPreviewChrome } from "../preview/mock-chrome.js";
import { popupWorkspace } from "../popup/sections.js";
import { createStorage } from "../core/storage.js";
import { createAutoGroup } from "../core/autogroup/engine.js";
import { readJournal } from "../core/autogroup/journal.js";

const tab = (id, host, title, windowId = 1, groupId = -1) =>
  ({ id, url: "https://" + host, title, windowId, groupId });
const redis = [tab(1, "redis.io/docs", "Documentation"), tab(2, "youtube.com/watch", "Redis tutorial")];
const manual = { id: 10, windowId: 1, title: "React", color: "red", collapsed: true };

function fixture(tabs = redis, groups = []) {
  const api = createPreviewChrome({ tabs, groups, settings: {} });
  const store = createStorage(api);
  const toggle = (enabled) => api.runtime.sendMessage({ type: "AUTOGROUP_TOGGLE", enabled });
  const status = () => api.runtime.sendMessage({ type: "AUTOGROUP_STATUS" });
  const reopen = () => createAutoGroup(api, createStorage(api));
  async function view() {
    const autoGroup = await status();
    const workspace = popupWorkspace({ ...await store.getWorkspace(), autoGroup,
      tabs: await api.tabs.query({}), groups: await api.tabGroups.query({}) });
    return workspace.sections.map(({ key, title, items }) => [title,
      items.map((item) => key === "ungrouped" ? item.id : item.group.title)]);
  }
  return { api, store, toggle, status, reopen, view };
}

test("OFF, ON and OFF use real popup sections and one native batch per eligible window and context", async (t) => {
  const tabs = [...redis, tab(3, "figma.com/design", "Logo"), tab(4, "canva.com/design", "Brand assets"),
    tab(5, "example.org", "Weather"), tab(6, "react.dev", "React", 1, 10),
    ...redis.map((item) => ({ ...item, id: item.id + 6, windowId: 2 }))];
  const { api, toggle, status, reopen, view } = fixture(tabs, [manual]);
  const create = t.mock.method(api.tabs, "group");
  const initial = [["Your Groups", ["React"]], ["Ungrouped Tabs", [1, 2, 3, 4, 5, 7, 8]]];
  assert.equal((await status()).enabled, false);
  assert.deepEqual(await view(), initial);
  assert.equal(create.mock.callCount(), 0);
  const updates = [];
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.autoGroupEnabled) updates.push(changes.autoGroupEnabled.newValue);
  });
  assert.equal((await toggle(true)).status, "completed");
  assert.equal((await reopen().state()).enabled, true);
  assert.deepEqual(await view(), [["Your Groups", ["React"]], ["Auto Groups", ["Redis", "Design", "Redis"]],
    ["Ungrouped Tabs", [5]]]);
  assert.deepEqual(create.mock.calls.map((call) => call.arguments[0].tabIds), [[1, 2], [3, 4], [7, 8]]);
  assert.deepEqual(await api.tabGroups.get(10), manual);
  assert.equal((await toggle(false)).status, "undone");
  assert.equal((await reopen().state()).enabled, false);
  assert.deepEqual(await view(), initial);
  assert.deepEqual(await api.tabGroups.query({}), [manual]);
  assert.deepEqual(updates, [true, false]);
});

test("an empty enable cannot reverse a previous command, and new tabs wait for a deliberate run", async (t) => {
  const { api, toggle, view, reopen } = fixture();
  await reopen().run();
  const ungroup = t.mock.method(api.tabs, "ungroup");
  const empty = await toggle(true);
  assert(empty.enabled);
  assert(!empty.created.length);
  assert.equal((await toggle(false)).enabled, false);
  assert.equal(ungroup.mock.callCount(), 0);
  assert.equal((await api.tabGroups.query({})).length, 1);

  const fresh = fixture([tab(3, "example.org", "Weather")]);
  await fresh.toggle(true);
  assert.deepEqual(await fresh.view(), [["Your Groups", []], ["Auto Groups", []], ["Ungrouped Tabs", [3]]]);
  const query = fresh.api.tabs.query;
  fresh.api.tabs.query = async (options) => [...await query(options), ...redis];
  for (const item of redis) fresh.api.tabs.onCreated.emit(item);
  assert.equal((await fresh.toggle(true)).status, "unchanged");
  assert.deepEqual((await fresh.view())[2], ["Ungrouped Tabs", [3, 1, 2]]);
  assert.deepEqual((await view())[0], ["Your Groups", ["Redis"]]);
});

test("rapid, conflicting and invalid requests cannot enqueue a second operation", async (t) => {
  const { api, toggle, status, reopen } = fixture();
  assert.equal((await toggle("false")).status, "error");
  const group = t.mock.method(api.tabs, "group");
  const first = toggle(true);
  assert.equal((await reopen().toggle(false)).status, "busy");
  assert.equal((await toggle(true)).status, "busy");
  assert((await first).enabled);
  assert.equal((await toggle(true)).status, "unchanged");
  assert.equal(group.mock.callCount(), 1);
  const off = toggle(false);
  assert.equal((await toggle(true)).status, "busy");
  await off;
  assert.equal((await status()).enabled, false);
});

test("tab moves, group drags, and renames survive OFF and stay visible under Your Groups", async () => {
  for (const change of ["tab", "group", "rename"]) {
    const { api, toggle, view, reopen } = fixture([...redis, tab(3, "react.dev", "React", 1, 10)], [manual]);
    const { groupId } = (await toggle(true)).created[0];
    if (change === "tab") await api.tabs.group({ tabIds: [1], groupId: 10 });
    if (change === "group") api.tabGroups.onMoved.emit(await api.tabGroups.get(groupId));
    if (change === "rename") await api.tabGroups.update(groupId, { title: "Personal" });
    const before = await api.tabs.query({});
    const result = await toggle(false);
    assert.equal(result.notice, "partial-disable");
    assert.equal((await reopen().state()).enabled, false);
    assert.deepEqual(await api.tabs.query({}), before);
    assert.deepEqual((await view())[0], ["Your Groups", ["React", change === "rename" ? "Personal" : "Redis"]]);
    assert((await readJournal(api)).last.finished);
  }
});

test("failed and unconfirmed creations stay OFF and never confer popup ownership", async () => {
  const { api, toggle, status, view } = fixture();
  const group = api.tabs.group;
  api.tabs.group = async () => { throw new Error("busy"); };
  assert.equal((await toggle(true)).enabled, false);
  api.tabs.group = group;
  const update = api.tabGroups.update;
  api.tabGroups.update = (id) => update(id, { title: "Mine" });
  assert.equal((await toggle(true)).notice, "failed-enable");
  assert.equal((await status()).enabled, false);
  assert((await toggle(true)).enabled);
  assert.deepEqual(await view(), [["Your Groups", ["Mine"]], ["Auto Groups", []], ["Ungrouped Tabs", []]]);
});

test("transient OFF failure keeps ON until an explicit retry completes", async () => {
  const { api, toggle, reopen, store } = fixture();
  await toggle(true);
  const ungroup = api.tabs.ungroup;
  api.tabs.ungroup = async () => { throw new Error("busy"); };
  const partial = await toggle(false);
  assert(partial.enabled && partial.retryable);
  assert.equal((await reopen().state()).notice, "retry-disable");
  assert((await readJournal(api)).last.undoing);
  assert(await store.getAutoGroupEnabled());
  api.tabs.ungroup = ungroup;
  assert.equal((await reopen().toggle(false)).status, "undone");
  assert.equal(await store.getAutoGroupEnabled(), false);
});

test("a browser restart retains the preference without claiming or undoing stale numeric IDs", async (t) => {
  const { api, toggle, reopen, view } = fixture();
  await toggle(true);
  await api.storage.session.remove(["initialized", "autoGroupJournal"]);
  const ungroup = t.mock.method(api.tabs, "ungroup");
  assert.equal((await reopen().state()).notice, "session-ended");
  assert.deepEqual(await view(), [["Your Groups", ["Redis"]], ["Auto Groups", []], ["Ungrouped Tabs", []]]);
  assert.equal((await toggle(false)).notice, "partial-disable");
  assert.equal(ungroup.mock.callCount(), 0);
});

test("worker interruption during enable or disable recovers without replaying native changes", async (t) => {
  for (const enable of [true, false]) {
    const { api, reopen, toggle, store } = fixture();
    const group = t.mock.method(api.tabs, "group");
    const ungroup = t.mock.method(api.tabs, "ungroup");
    if (!enable) await toggle(true);
    const set = api.storage.session.set;
    let down = false;
    api.storage.session.set = async (data) => {
      const journal = data.autoGroupJournal;
      if (enable ? journal?.active?.entries[0]?.ready : journal?.last?.entries[0]?.ungrouped) down = true;
      if (down) throw new Error("worker stopped");
      return set(data);
    };
    assert.equal((await toggle(enable)).status, "error");
    assert.equal(await store.getAutoGroupEnabled(), !enable);
    api.storage.session.set = set;
    const next = reopen();
    assert.equal((await next.state()).notice, enable ? "partial-enable" : "retry-disable");
    assert((await next.state()).enabled);
    assert.equal((await next.toggle(true)).status, "unchanged");
    assert.equal((await next.toggle(false)).enabled, false);
    assert.equal(group.mock.callCount(), 1);
    assert.equal(ungroup.mock.callCount(), 1);
  }
});

test("an interrupted preference write is reconciled from the completed session operation", async (t) => {
  const { api, toggle, store, reopen } = fixture();
  const group = t.mock.method(api.tabs, "group");
  const ungroup = t.mock.method(api.tabs, "ungroup");
  const set = api.storage.local.set;
  for (const enabled of [true, false]) {
    api.storage.local.set = async (changes) => {
      if ("autoGroupEnabled" in changes) throw new Error("worker stopped");
      return set(changes);
    };
    assert.equal((await toggle(enabled)).status, "error");
    api.storage.local.set = set;
    assert.equal((await reopen().state()).enabled, enabled);
    assert.equal(await store.getAutoGroupEnabled(), enabled);
  }
  assert.equal(group.mock.callCount(), 1);
  assert.equal(ungroup.mock.callCount(), 1);
});
