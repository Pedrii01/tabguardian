import { GroupConflict, ownsEntry } from "./metadata.js";

// A single session key keeps an in-flight checkpoint and the previous useful
// undo together. Operations are serialized by the extension's grouping lock.
const key = "autoGroupJournal";

export async function readJournal(api) {
  return (await api.storage.session.get(key))[key] ?? {};
}

export function checkpoint(api, journal) {
  return api.storage.session.set({ [key]: journal });
}

export function layout(tabs) {
  return [...tabs].sort((a, b) => a.index - b.index).map((t) => [t.id, t.groupId]);
}

export function sameLayout(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function appearance(group) {
  return { title: group.title ?? "", color: group.color, collapsed: group.collapsed };
}

export function sameAppearance(group, recorded) {
  return Boolean(group && recorded) && !group.shared && (group.title ?? "") === recorded.title &&
    group.color === recorded.color && group.collapsed === recorded.collapsed;
}

export function sameWindow(tab, entry) {
  return tab.windowId === entry.windowId && Boolean(tab.incognito) === (entry.incognito ?? false);
}

export function exactMembers(tabs, entry) {
  const members = tabs.filter((tab) => tab.groupId === entry.groupId);
  if (members.some((t) => !sameWindow(t, entry))) return false;
  const ids = members.map((tab) => tab.id);
  const expected = new Set(entry.tabIds);
  return expected.size >= 2 && expected.size === entry.tabIds.length && expected.size === ids.length &&
    new Set(ids).size === ids.length && ids.every((id) => expected.has(id));
}

export async function finishRun(api, journal) {
  const op = journal.active;
  if (op.entries.some((e) => e.ready || e.undoable)) journal.last = op;
  else if (op.entries.length || journal.warnings?.some((w) => w.operationId === op.id)) {
    // Undo must never fall through to an older, unrelated run when a newer
    // creation may have changed Chrome but has no safely reversible entries.
    op.finished = true;
    journal.last = op;
  }
  delete journal.active;
  await checkpoint(api, journal);
}

// Keep the operation and returned ID (when available) for a user-visible
// warning. Neither a title nor a matching list of tabs proves ownership.
export function flagUnconfirmed(journal, entry, reason) {
  const { windowId, groupId, tabIds, type, contextId, incognito } = entry;
  journal.unconfirmed = true;
  const warnings = journal.warnings ??= [];
  const operationId = journal.active.id;
  if (!warnings.some((w) => w.operationId === operationId && w.windowId === windowId &&
      w.groupId === groupId && w.tabIds[0] === tabIds[0])) {
    warnings.push({ operationId, windowId, groupId, tabIds, type, contextId, incognito, reason });
  }
}

// Never replay native mutations on wake. A recorded ID without the original
// appearance is not sufficient to adopt or delete an unverified group.
export async function recoverRun(api, store, journal) {
  const op = journal.active;
  if (!op) return;
  op.interrupted = true;
  if (op.pending) {
    flagUnconfirmed(journal, op.pending, "interrupted-creation");
    delete op.pending;
  }
  for (const entry of op.entries) {
    if (entry.ready || entry.undoable || entry.protected) continue;
    const [groups, tabs, state] = await Promise.all([
      api.tabGroups.query({}), api.tabs.query({ windowType: "normal" }), store.getGroupState(),
    ]);
    const group = groups.find((g) => g.id === entry.groupId);
    const owned = ownsEntry(state, entry);
    const named = owned && entry.naming && sameAppearance(group, entry.intended);
    const original = sameAppearance(group, entry.appearance);
    const clean = !state.ownedGroups[entry.groupId] && entry.tabIds.every((id) =>
      !state.placements[id] || state.placements[id].mode === "ungrouped");
    if (entry.operationId !== op.id || !group || group.windowId !== entry.windowId ||
        !exactMembers(tabs, entry) || (!original && !named) || (!owned && (!clean || entry.naming))) {
      entry.protected = true;
      flagUnconfirmed(journal, entry, "recovery-conflict");
      continue;
    }
    try {
      if (!owned) await store.saveAutoGroup(entry);
      if (!ownsEntry(await store.getGroupState(), entry)) throw new GroupConflict();
    } catch (error) {
      if (!(error instanceof GroupConflict)) throw error;
      entry.protected = true;
      flagUnconfirmed(journal, entry, "recovery-conflict");
      continue;
    }
    // An unnamed but verified creation can be undone. Only a verified,
    // named group represents a fully completed run.
    if (named) entry.appearance = entry.intended;
    entry.ready = Boolean(named);
    entry.undoable = true;
    await checkpoint(api, journal);
  }
  await finishRun(api, journal);
}
