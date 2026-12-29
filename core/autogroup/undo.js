import { nativeChange } from "../groups.js";
import { ownsEntry, sameOrigin } from "./metadata.js";
import { checkpoint, layout, sameAppearance, sameLayout, sameWindow } from "./journal.js";

async function inspect(api, store, entry) {
  const [tabs, groups, state] = await Promise.all([
    api.tabs.query({}), api.tabGroups.query({}), store.getGroupState(),
  ]);
  const group = groups.find((g) => g.id === entry.groupId);
  const members = tabs.filter((tab) => tab.groupId === entry.groupId);
  const original = tabs.filter((tab) => entry.tabIds.includes(tab.id));
  return { group, members, original, state };
}

function conflict(entry, { group, members, original, state }) {
  if (!group || group.windowId !== entry.windowId || !sameAppearance(group, entry.appearance) ||
      !sameOrigin(state.ownedGroups[entry.groupId], entry)) return "missing-or-edited-group";
  // Missing tabs are allowed. A surviving tab moved out, a new member
  // or a subsequent manual placement protects this entire group.
  if (!members.length || members.length !== original.length ||
      original.some((t) => !sameWindow(t, entry) || t.groupId !== entry.groupId) ||
      !ownsEntry(state, entry, original.map((tab) => tab.id))) return "changed-membership";
  return null;
}

async function finishMembership(store, entry, { group, members, original, state }) {
  // An empty set cannot prove a successful reversal. A user placement also
  // takes precedence over a delayed or interrupted cleanup.
  if (!original.length) return "no-surviving-tabs";
  // Group removal can lag the tab updates. After a confirmed native call
  // rely on the live membership, leaving any lingering group's owner intact.
  if ((group && !entry.ungrouped) || members.length || original.some((tab) => {
    const prior = state.placements[tab.id];
    return !entry.requested.includes(tab.id) || !sameWindow(tab, entry) || tab.groupId !== -1 ||
      (!entry.ungrouped && !sameOrigin(prior, entry)) ||
      (prior && prior.mode !== "ungrouped" && (!sameOrigin(prior, entry) || prior.groupId !== entry.groupId));
  })) return "changed-during-undo";
  await store.restoreAutoGroup(entry, { preserveOwner: Boolean(group) });
  entry.restored = original.map((tab) => tab.id);
  return entry.restored.length === entry.tabIds.length ? null : "closed-tabs";
}

async function reverseEntry(api, store, journal, entry) {
  if (entry.protected || (!entry.ready && !entry.undoable) ||
      entry.operationId !== journal.last.id) return "unverified-creation";
  const live = await inspect(api, store, entry);
  if (entry.reversing && (entry.ungrouped || !live.group) && !live.members.length) {
    if (!live.original.length) return "no-surviving-tabs";
    if (!entry.requested?.length) return "unverified-undo";
    return finishMembership(store, entry, live);
  }
  if (entry.ungrouped) return "changed-during-undo";
  const issue = conflict(entry, live);
  if (issue) return issue;

  entry.reversing = true;
  entry.requested = live.members.map((t) => t.id);
  await checkpoint(api, journal);
  const latest = await inspect(api, store, entry);
  if (conflict(entry, latest) || latest.members.length !== entry.requested.length ||
      latest.members.some((t) => !entry.requested.includes(t.id))) return "changed-before-undo";
  const observed = new Set();
  await nativeChange(api, entry.requested, -1, () => api.tabs.ungroup(entry.requested), observed);
  entry.ungrouped = true;
  if ([...observed].some((id) => id !== -1)) return "changed-during-undo";
  await checkpoint(api, journal);
  return finishMembership(store, entry, await inspect(api, store, entry));
}

// Work backwards, inserting only our former members before their original
// right neighbour. Never move a protected tab to make room for another one.
async function restoreOrder(api, store, journal, entry, order, restored) {
  if (order.changed || !order.after) return false;
  // A closed window is a permanent layout change. A failed query remains
  // retryable, without depending on Chrome's "no such window" error text.
  const read = async () => (await api.tabs.query({})).filter((tab) => sameWindow(tab, entry));
  const current = layout(await read());
  const expected = sameLayout(current, order.target) ? current.slice() :
    order.progress?.slice() ?? order.after.map(([id, group]) => [id, restored.has(id) ? -1 : group]);

  if (sameLayout(current, order.before)) return true;
  if (!sameLayout(current, expected)) return false;
  const fixed = (items) => items.filter(([id]) => !restored.has(id));
  if (!sameLayout(fixed(order.before), fixed(expected))) return false;
  for (let i = order.before.length - 1; i >= 0; i--) {
    const [id, originalGroup] = order.before[i];
    if (!restored.has(id)) continue;
    const from = expected.findIndex(([item]) => item === id);
    if (from < 0 || originalGroup !== -1) return false;
    const prior = expected.slice();
    const [item] = expected.splice(from, 1);
    const next = order.before[i + 1];
    const index = next ? expected.findIndex(([tab]) => tab === next[0]) : expected.length;
    if (index < 0) return false;
    expected.splice(index, 0, item);
    if (index === from) continue;
    // Record both sides of each move. On retry we can distinguish a rejected
    // call from a completed move whose final checkpoint was interrupted.
    order.progress = prior;
    order.target = expected.slice();
    await checkpoint(api, journal);
    const [tab, state, tabs] = await Promise.all([api.tabs.get(id), store.getGroupState(), read()]);
    if (!sameLayout(layout(tabs), prior)) return false;
    if (!sameWindow(tab, entry) || tab.pinned || tab.groupId !== -1 ||
        (state.placements[id] && state.placements[id].mode !== "ungrouped")) return false;
    await nativeChange(api, [id], "move", () => api.tabs.move(id, { index }));
    if (!sameLayout(layout(await read()), expected)) return false;
    order.progress = expected.slice();
    delete order.target;
    await checkpoint(api, journal);
  }
  return sameLayout(order.before, expected);
}

export async function undoLast(api, store, journal) {
  const op = journal.last;
  if (!op || op.finished) return { status: "nothing-to-undo", restored: [], issues: [] };
  const issues = (journal.warnings ?? []).filter((warning) => warning.operationId === op.id &&
    !op.entries.some((entry) => entry.groupId === warning.groupId));
  const completed = new Set(op.entries.filter((e) => e.done).map((e) => e.groupId));
  if (op.interrupted || (op.undoing && !op.retryable)) issues.push({ reason: "interrupted" });
  op.undoing = true;
  op.retryable = false;
  await checkpoint(api, journal);
  for (const entry of [...op.entries].reverse()) {
    if (entry.done) continue;
    try {
      entry.issue = await reverseEntry(api, store, journal, entry);
      // A confirmed change by the user is final, even on a later retry.
      entry.done = true;
    } catch {
      entry.issue = "undo-failed";
      op.retryable = true;
    }
    await checkpoint(api, journal);
  }
  const entries = op.entries.map((entry) => {
    const { groupId, windowId, tabIds, issue, restored = [] } = entry;
    if (issue) issues.push({ groupId, reason: issue });
    const outcome = !entry.done ? "failed" : !restored.length ? "skipped" :
      completed.has(groupId) ? "already-restored" : issue ? "partial" : "restored";
    return { groupId, windowId, outcome, restored, remaining: tabIds.filter((id) => !restored.includes(id)),
      reason: issue, retryable: !entry.done };
  });
  for (const [key, order] of Object.entries(op.windows)) {
    const windowId = Number(key);
    const affected = op.entries.filter((entry) => entry.windowId === windowId);
    if (!affected.length || affected.some((entry) => entry.issue)) continue;
    if (!order.done) {
      const ids = new Set(affected.flatMap((entry) => entry.restored));
      try {
        const ok = await restoreOrder(api, store, journal, affected[0], order, ids);
        order.issue = ok ? null : "order-unavailable";
        order.done = true;
      } catch {
        order.issue = "order-failed";
        op.retryable = true;
      }
      await checkpoint(api, journal);
    }
    if (order.issue) issues.push({ windowId, reason: order.issue });
  }
  // A partial operation keeps its per-entry receipts. Only transient failures
  // can be retried. Permanent skips cannot later become destructive retries.
  op.undoing = op.retryable;
  op.finished = !op.retryable;
  if (!issues.length) delete journal.last;
  await checkpoint(api, journal);
  return { status: issues.length ? "partial" : "undone", operationId: op.id,
    restored: entries.filter((e) => e.outcome !== "already-restored").flatMap((e) => e.restored),
    entries, issues, retryable: op.retryable };
}
