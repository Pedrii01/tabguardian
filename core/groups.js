export function partitionTabs(tabs, groups, ownedGroups) {
  const manual = [];
  const categorised = [];
  const ungrouped = [];
  const members = new Map();
  for (const group of groups) {
    const bucket = { group, tabs: [] };
    members.set(group.id, bucket.tabs);
    (ownedGroups[group.id] ? categorised : manual).push(bucket);
  }
  for (const tab of tabs) {
    if (tab.groupId === -1) ungrouped.push(tab);
    else members.get(tab.groupId)?.push(tab);
  }
  return { manual, categorised, ungrouped };
}

export const withGroupLock = (operation) => navigator.locks.request("tabguardian-grouping", operation);

// Chrome can emit membership and position events before the native promise
// resolves. Only suppress the particular tabs and transition we requested.
const pending = new WeakMap();
export async function nativeChange(api, ids, target, action, observed = new Set()) {
  const expected = { ids: new Set(ids), target, observed };
  pending.set(api, expected);
  try {
    const result = await action();
    if (target === "create") expected.target = result;
    return result;
  } finally {
    pending.delete(api);
  }
}

export function observeGroups(api, store) {
  const report = (error) => console.debug("[TabGuardian] Group observation skipped", error.message);

  function moved(id, groupId) {
    const expected = pending.get(api);
    if (expected?.ids.has(id)) {
      if (groupId === undefined) return;
      // The queued placement write runs after the operation lock releases.
      // Also expose competing transitions to the current operation immediately.
      expected.observed.add(groupId);
      // Resolve the native group ID before judging an early membership event.
      withGroupLock(() => {
        if (expected.target !== groupId) return store.markManual(id);
      }).catch(report);
    } else {
      store.markManual(id).catch(report);
    }
  }

  api.tabs.onUpdated.addListener((id, change) => {
    if ("groupId" in change) moved(id, change.groupId);
  });
  api.tabs.onMoved.addListener((id) => moved(id));
  api.tabs.onAttached.addListener((id) => store.markManual(id).catch(report));
  // Dragging a whole native group can preserve every membership and title.
  // Record that placement decision before a subsequent toggle can undo it.
  api.tabGroups.onMoved?.addListener(({ id }) => {
    withGroupLock(async () => {
      const { ownedGroups } = await store.getGroupState();
      if (ownedGroups[id]?.source !== "autogroup") return;
      const tabs = await api.tabs.query({ groupId: id });
      await Promise.all(tabs.map((tab) => store.markManual(tab.id)));
    }).catch(report);
  });
  api.tabGroups.onRemoved.addListener(({ id }) => store.removeGroup(id).catch(report));
}

export function ungroupTab(api, store, tabId, groupId) {
  return withGroupLock(async () => {
    const { ownedGroups } = await store.getGrouping();
    const tab = await api.tabs.get(tabId);
    if (!ownedGroups[groupId] || tab.groupId !== groupId) {
      throw new Error("This tab has changed groups.");
    }
    await api.tabs.ungroup(tabId);
    await store.setPlacement(tabId, "manual");
  });
}
