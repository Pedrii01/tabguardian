import { executePlan } from "./executor.js";
import { checkpoint, recoverRun } from "./journal.js";
import { undoLast } from "./undo.js";

// All transitions run inside the worker's grouping lock. The session receipt
// identifies exactly which run the switch can reverse. Never use an older
// journal.last just because it is still available after an empty plan.
function reversible(journal, id) {
  const op = journal.last;
  return Boolean(id && op?.id === id && !op.finished &&
    op.entries.some((entry) => !entry.protected && (entry.ready || entry.undoable)));
}

async function settle(api, store, journal, enabled, notice = null) {
  journal.toggle = { enabled, id: enabled ? journal.toggle.id : null, notice };
  // Record the outcome before publishing it. A worker restart between the
  // two writes can finish publishing without running the operation again.
  await checkpoint(api, journal);
  await store.setAutoGroupEnabled(enabled);
  return journal.toggle;
}

export async function recoverToggle(api, store, journal) {
  const saved = await store.getAutoGroupEnabled();
  const state = journal.toggle;
  if (!state) return { enabled: saved, id: null, notice: saved ? "session-ended" : null };
  if (state.pending === "enable") {
    // recoverRun has already verified any interrupted creation.
    const enabled = reversible(journal, state.id);
    return settle(api, store, journal, enabled, enabled ? "partial-enable" : "failed-enable");
  }
  if (state.pending === "disable") {
    // A status request must never replay a native mutation. Leave the
    // switch on for an explicit retry if undo still has outstanding work.
    const retry = reversible(journal, state.id);
    return settle(api, store, journal, retry, retry ? "retry-disable" : "partial-disable");
  }
  if (saved !== state.enabled) await store.setAutoGroupEnabled(state.enabled);
  return state;
}

export async function setEnabled(api, store, journal, state, enabled, plan) {
  if (state.enabled === enabled) return { status: "unchanged", ...state };
  if (enabled) {
    if (journal.last?.undoing) throw new Error("Finish interrupted undo first.");
    const proposal = await plan(journal);
    const id = crypto.randomUUID();
    journal.toggle = { enabled: false, id, pending: "enable" };
    await checkpoint(api, journal);
    const result = await executePlan(api, store, proposal, journal, id);
    if (journal.active) await recoverRun(api, store, journal);
    const ok = result.status === "unchanged" || reversible(journal, id);
    if (result.status === "unchanged") journal.toggle.id = null;
    const notice = !ok ? "failed-enable" : result.status === "partial" ? "partial-enable" : null;
    return { ...result, ...await settle(api, store, journal, ok, notice) };
  }

  if (!reversible(journal, state.id)) {
    // Empty plans are successful. After a browser restart only the preference
    // survives, so no group can be removed by a reused numeric ID.
    const partial = state.notice === "session-ended" || Boolean(state.id);
    journal.toggle = state;
    return { status: partial ? "partial" : "unchanged",
      ...await settle(api, store, journal, false, partial ? "partial-disable" : null) };
  }
  journal.toggle = { ...state, pending: "disable" };
  await checkpoint(api, journal);
  const result = await undoLast(api, store, journal);
  const notice = result.retryable ? "retry-disable" : result.status === "partial" ? "partial-disable" : null;
  return { ...result, ...await settle(api, store, journal, result.retryable, notice) };
}
