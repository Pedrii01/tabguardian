import test from "node:test";
import assert from "node:assert/strict";
import { activitySnapshot, eligible, discardInactive, filterTabs, readActivity } from "../core/tabs.js";
import { createMockChrome } from "../preview/mock-chrome.js";

test("heavy and suspended views use all tabs regardless of membership", () => {
  const tabs = [1, 2, -1].flatMap((groupId, index) => [
    { id: index, groupId, heap: 150 },
    { id: 10 + index, groupId, discarded: true, heap: 190 },
    { id: 20 + index, groupId, heap: 149.9 },
  ]);
  assert.deepEqual(filterTabs(tabs, "heavy").map((t) => t.id), [0, 1, 2]);
  assert.deepEqual(filterTabs(tabs, "suspended").map((t) => t.id), [10, 11, 12]);
  assert.equal(filterTabs(tabs, "all").length, 9);
});

test("selected, audible, downloading and suspended tabs stay protected", async () => {
  const api = createMockChrome();
  const tabs = await readActivity(api, await api.tabs.query({}));
  const states = Object.fromEntries(tabs.map(({ id, activity }) => [id, activity.status]));
  assert.equal(states[101], "selected");
  assert.equal(states[113], "selected");
  assert.equal(states[104], "suspended");
  assert.equal(states[107], "working");
  assert.equal(states[111], "working");
  assert.equal(states[106], "idle");
  await discardInactive(api, tabs);
  for (const id of [101, 113, 105, 107, 111]) assert.equal((await api.tabs.get(id)).discarded, undefined);
  assert.equal((await api.tabs.get(106)).discarded, true);
});

test("activity is live and terminal downloads, navigation and closure leave no stale state", async () => {
  const api = createMockChrome();
  const tab = await api.tabs.get(111);
  const item = { id: 9, referrer: tab.url, state: "in_progress" };
  api.downloads.search = async () => [item];
  assert.equal((await readActivity(api, [tab]))[0].activity.downloading, true);
  assert(eligible(activitySnapshot([{ ...tab, url: "https://example.com/" }], [item])[0]));
  assert.deepEqual(activitySnapshot([], [item]), []);
  await discardInactive(api, [tab]);
  assert(!((await api.tabs.get(111)).discarded));
  item.state = "complete";
  await discardInactive(api, [tab]);
  assert.equal((await api.tabs.get(111)).discarded, true);
});

test("ambiguous and missing referrers never create a false Working badge", () => {
  const tabs = [1, 2].map((id) => ({ id, url: "https://example.org/page", timers: 5, websocket: true }));
  assert(activitySnapshot(tabs, []).every((tab) => tab.activity.status === "idle" && eligible(tab)));
  for (const referrer of ["", "https://example.org/", "https://example.org/page"]) {
    const snapshot = activitySnapshot(tabs, [{ referrer, state: "in_progress" }]);
    assert(snapshot.every((tab) => !tab.activity.working && !eligible(tab)));
  }
  assert(!eligible({ id: 1, autoDiscardable: false }));
});

test("a download query error fails closed during a sweep", async () => {
  const api = createMockChrome();
  api.downloads.search = async () => { throw new Error("unavailable"); };
  await assert.rejects(discardInactive(api, await api.tabs.query({})), /unavailable/);
  assert(!(await api.tabs.get(102)).discarded);
});
