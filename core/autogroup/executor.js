import { validId } from "../relationships.js";
import { readActivity } from "../tabs.js";
import { protectedActivity } from "./semantic/embeddings.js";
import { GroupConflict, ownsEntry } from "./metadata.js";
import { nativeChange } from "../groups.js";
import { exclusion } from "./context.js";
import { conflict, guardFor, snapshotFor } from "./planner.js";
import { appearance, checkpoint, exactMembers, finishRun, flagUnconfirmed, layout, sameAppearance, sameLayout } from "./journal.js";

export const normalTabs = (api, options = {}) => api.tabs.query({ windowType: "normal", ...options });

async function revalidate(api, store, group, snapshot, order, warnings) {
  const { windowId, tabIds } = group;
  // Lexical fallback must observe the same live activity protections.
  const activity = await readActivity(api, await normalTabs(api));
  if (activity.some(tab => tabIds.includes(tab.id) && protectedActivity(tab))) return null;
  const [state, groups, tabs] = await Promise.all([
    store.getGroupState(), api.tabGroups.query({ windowId }), normalTabs(api, { windowId }),
  ]);
  if (conflict(group, groups, state.ownedGroups, warnings, tabs)) return null;
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const previous = {};
  for (const id of tabIds) {
    const current = byId.get(id);
    const original = snapshot[id];
    // Our own preceding batch in this window may have shifted tab indices.
    const expectedIndex = order?.after ? order.after.findIndex(([tabId]) => tabId === id) : original.index;
    if (!current || protectedActivity(current) ||
        exclusion(current, state.placements) || current.windowId !== original.windowId ||
        (current.index !== undefined && current.index !== expectedIndex) ||
        Boolean(current.incognito) !== original.incognito || current.url !== original.url ||
        current.title !== original.title) return null;
    if (state.placements[id]) previous[id] = state.placements[id];
  }
  return { tabs, previous, groups };
}

// A membership read alone misses navigation in the same tab. Verify the
// original document metadata again on both sides of the appearance update.
async function inspectCreated(api, store, entry, snapshot) {
  const { groupId, windowId } = entry;
  const [group, tabs, state] = await Promise.all([
    api.tabGroups.get(groupId), normalTabs(api, { windowId }), store.getGroupState(),
  ]);
  const unchanged = group.id === groupId && group.windowId === windowId && !group.shared &&
    exactMembers(tabs, entry) && tabs.filter((t) => t.groupId === groupId).every((tab) => {
      const original = snapshot[tab.id];
      return tab.windowId === original.windowId && Boolean(tab.incognito) === original.incognito &&
        tab.url === original.url && tab.title === original.title && !exclusion({ ...tab, groupId: -1 });
    });
  return { group, tabs, state, unchanged };
}

async function createGroup(api, store, journal, group, snapshot, guard) {
  const { windowId, tabIds, type, contextId, title, color } = group;
  const op = journal.active;
  const order = op.windows[windowId];
  const live = await revalidate(api, store, group, snapshot, order, journal.warnings);
  if (!live) return "stale";
  const before = layout(live.tabs);
  const window = op.windows[windowId] ??= { before };
  if (window.after && !sameLayout(before, window.after)) window.changed = true;

  const pending = op.pending = { operationId: op.id, windowId, tabIds, type, contextId, incognito: group.incognito,
    previous: live.previous, intended: { title, color, collapsed: false } };
  await checkpoint(api, journal);
  // The checkpoint can yield to a manual move, navigation or window closure.
  if (guard && !await guard(tabIds)) return "stale";
  const latest = await revalidate(api, store, group, snapshot, order, journal.warnings);
  if (!latest || !sameLayout(before, layout(latest.tabs))) return "stale";

  const observed = new Set();
  let groupId;
  try {
    groupId = await nativeChange(api, tabIds, "create", () =>
      api.tabs.group({ createProperties: { windowId }, tabIds }), observed);
  } catch {
    // A lost response can look like a rejected mutation. Do not infer a
    // group ID from tab membership, even when all the expected tabs moved.
    const tabs = await normalTabs(api, { windowId }).catch(() => []);
    if (!tabIds.every((id) => tabs.some((tab) => tab.id === id && tab.groupId === -1))) {
      flagUnconfirmed(journal, pending, "unconfirmed-creation");
      return "unconfirmed-creation";
    }
    return "native-or-storage-failure";
  }
  pending.groupId = groupId;
  await checkpoint(api, journal);
  if (!validId(groupId) || latest.groups.some((g) => g.id === groupId)) return "ownership-conflict";
  if ([...observed].some((id) => id !== groupId)) return "changed-during-creation";
  const initial = await inspectCreated(api, store, pending, snapshot);
  if (!initial.unchanged || initial.group.title || initial.group.collapsed ||
      initial.state.ownedGroups[groupId] || tabIds.some((id) => {
        const p = initial.state.placements[id];
        return p && p.mode !== "ungrouped";
      })) return "changed-during-creation";

  window.after = layout(initial.tabs);
  const entry = { ...pending, appearance: appearance(initial.group), ready: false };
  op.entries.push(entry);
  delete op.pending;
  function protect(reason) {
    entry.protected = true;
    flagUnconfirmed(journal, entry, reason);
    return reason;
  }
  await checkpoint(api, journal);
  try {
    await store.saveAutoGroup(entry);
  } catch (error) {
    if (error instanceof GroupConflict) return protect("ownership-conflict");
    throw error;
  }
  entry.naming = true;
  await checkpoint(api, journal);
  const current = await inspectCreated(api, store, entry, snapshot);
  if (!current.unchanged || !sameAppearance(current.group, entry.appearance) || !ownsEntry(current.state, entry)) {
    return protect("changed-before-naming");
  }

  // A rejected update can still have taken effect. Always read back the live
  // appearance, ownership and membership before declaring success.
  let rejected = false;
  try {
    await api.tabGroups.update(groupId, { title, color });
  } catch {
    rejected = true;
  }
  const after = await inspectCreated(api, store, entry, snapshot);
  if (!after.unchanged || !ownsEntry(after.state, entry)) {
    return protect("changed-after-naming");
  }
  if (!sameAppearance(after.group, entry.intended)) {
    entry.undoable = sameAppearance(after.group, entry.appearance);
    const reason = rejected ? "appearance-failed" : "appearance-mismatch";
    return entry.undoable ? reason : protect(reason);
  }
  entry.appearance = appearance(after.group);
  entry.ready = true;
  return null;
}

// Called only under the engine's operation lock. The plan is complete before
// the first journal write. Each window/context gets exactly one creation call.
export async function executePlan(api, store, plan, journal, operationId = crypto.randomUUID()) {
  const snapshot = snapshotFor(plan);
  const op = { id: operationId, entries: [], windows: {} };
  const failures = [];
  const unconfirmed = [];
  journal.active = op;
  for (const [index, group] of plan.groups.entries()) {
    let reason;
    try {
      reason = await createGroup(api, store, journal, group, snapshot, guardFor(plan));
    } catch {
      reason = "native-or-storage-failure";
    }
    if (reason) failures.push({ windowId: group.windowId, tabIds: group.tabIds, reason });
    if (op.pending?.groupId !== undefined) {
      // Chrome acknowledged creation, but we could not verify the result.
      // Report the native ID without adopting it or offering unsafe undo.
      unconfirmed.push(op.pending.groupId);
      flagUnconfirmed(journal, op.pending, reason);
    }
    delete op.pending;
    await checkpoint(api, journal);
    if (op.entries.some((e) => !e.ready && !e.undoable && !e.protected)) {
      for (const { windowId, tabIds } of plan.groups.slice(index + 1)) {
        failures.push({ windowId, tabIds, reason: "not-attempted" });
      }
      break;
    }
  }
  const created = op.entries.map(({ groupId, windowId, tabIds }) => ({ groupId, windowId, tabIds }));
  if (op.entries.every((e) => e.ready || e.undoable || e.protected)) await finishRun(api, journal);
  const uncertain = journal.warnings?.some((warning) => warning.operationId === op.id);
  const status = failures.length ? (created.length || uncertain ? "partial" : "failed") :
    created.length ? "completed" : "unchanged";
  return { operationId: op.id, status, created, unconfirmed, failures, skipped: plan.skipped };
}
