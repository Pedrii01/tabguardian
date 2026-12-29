import { withGroupLock } from "../groups.js";
import { planAutoGroup } from "./planner.js";
import { executePlan, normalTabs } from "./executor.js";
import { readJournal, recoverRun } from "./journal.js";
import { undoLast } from "./undo.js";

export function createAutoGroup(api, store) {
  async function plan(current) {
    const [tabs, groups, metadata, journal] = await Promise.all([
      normalTabs(api), api.tabGroups.query({}), store.inspectGrouping(), current ?? readJournal(api),
    ]);
    const warnings = [...(journal.warnings ?? []), ...(journal.active?.entries ?? [])];
    if (journal.active?.pending) warnings.push(journal.active.pending);
    return planAutoGroup({ tabs, groups, warnings, ...metadata });
  }

  function command(action) {
    return withGroupLock(async () => {
      const journal = await readJournal(api);
      await recoverRun(api, store, journal);
      if (action === "status") return {
        canUndo: Boolean(journal.last && !journal.last.finished),
        interrupted: Boolean(journal.unconfirmed || journal.last?.interrupted || journal.last?.undoing),
        ...(journal.warnings?.length ? { warnings: journal.warnings } : {}),
      };
      if (action === "undo") return undoLast(api, store, journal);
      if (journal.last?.undoing) throw new Error("Finish interrupted undo first.");
      return executePlan(api, store, await plan(journal), journal);
    });
  }
  return { plan: () => plan(), run: () => command("run"), status: () => command("status"), undo: () => command("undo") };
}

// Only the packaged popup can request an operation. Never accept a caller's
// plan, tab IDs, window IDs or scripts. Returning true supports Chrome 111.
export function registerAutoGroup(api, store) {
  const engine = createAutoGroup(api, store);
  const commands = new Map([
    ["AUTOGROUP_RUN", engine.run], ["AUTOGROUP_STATUS", engine.status], ["AUTOGROUP_UNDO", engine.undo],
  ]);
  api.runtime.onMessage?.addListener((message, sender, respond) => {
    const action = commands.get(message?.type);
    if (!action || sender.id !== api.runtime.id || sender.url !== api.runtime.getURL("popup/popup.html")) return;
    action().then(respond, () => respond({ status: "error", reason: "operation-unavailable" }));
    return true;
  });
}
