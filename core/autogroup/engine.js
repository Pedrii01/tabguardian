import { diagnostics } from "./semantic/diagnostics.js";
import { withGroupLock } from "../groups.js";
import { planAutoGroup } from "./planner.js";
import { executePlan, normalTabs } from "./executor.js";
import { readJournal, recoverRun } from "./journal.js";
import { undoLast } from "./undo.js";
import { recoverToggle, setEnabled } from "./toggle.js";
import { browserPlanner } from "./semantic/browser.js";

const transitioning = new WeakSet();

export function createAutoGroup(api, store) {
  const enhanced = browserPlanner(api, store);
  async function plan(current) {
    const [tabs, groups, metadata, journal] = await Promise.all([
      normalTabs(api), api.tabGroups.query({}), store.inspectGrouping(), current ?? readJournal(api),
    ]);
    const warnings = [...(journal.warnings ?? []), ...(journal.active?.entries ?? [])];
    if (journal.active?.pending) warnings.push(journal.active.pending);
    const input = { tabs, groups, warnings, ...metadata };
    if (current) {
      diagnostics?.start();
      input.sites = await store.getExtractionExclusions();
      diagnostics?.eligible(input);
      if (!enhanced) diagnostics?.failure("model-unavailable");
    }
    if (current && await store.getSubjectFirst()) {
      const result = await enhanced?.(input, true);
      if (!result || !await store.getSubjectFirst()) throw new Error("Page analysis unavailable.");
      diagnostics?.planned(result);
      return result.plan;
    }
    if (current && enhanced) {
      try {
        const result = await enhanced(input);
        if (result) {
          diagnostics?.planned(result);
          return result.plan;
        }
      } catch {
        // Inference and activity availability are optional. Do not log tab data.
      }
    }
    const lexical = planAutoGroup(input);
    if (current) diagnostics?.planned({ plan: lexical, fallback: true });
    return lexical;
  }

  async function observe(operation) {
    let result;
    try {
      result = await operation;
      return result;
    } finally {
      diagnostics?.executed(result);
    }
  }

  function command(action, enabled) {
    return withGroupLock(async () => {
      const journal = await readJournal(api);
      await recoverRun(api, store, journal);
      const state = await recoverToggle(api, store, journal);
      if (action === "status" || action === "state") return {
        ...(action === "state" ? { enabled: state.enabled, notice: state.notice } : {}),
        canUndo: Boolean(journal.last && !journal.last.finished && (!state.enabled || state.id === journal.last.id)),
        interrupted: Boolean(journal.unconfirmed || journal.last?.interrupted || journal.last?.undoing),
        ...(journal.warnings?.length ? { warnings: journal.warnings } : {}),
      };
      if (action === "toggle") {
        const operation = setEnabled(api, store, journal, state, enabled, plan);
        return enabled && !state.enabled ? observe(operation) : operation;
      }
      // Legacy commands cannot replace the active switch's undo receipt.
      if (state.enabled) {
        if (action === "undo") return setEnabled(api, store, journal, state, false, plan);
        return { status: "unchanged", created: [], failures: [], skipped: [], unconfirmed: [] };
      }
      if (action === "undo") return undoLast(api, store, journal);
      if (journal.last?.undoing) throw new Error("Finish interrupted undo first.");
      return observe(executePlan(api, store, await plan(journal), journal));
    });
  }
  async function toggle(enabled) {
    if (typeof enabled !== "boolean") throw new Error("Expected an AutoGroup switch value.");
    if (transitioning.has(api)) return { status: "busy" };
    transitioning.add(api);
    try {
      return await command("toggle", enabled);
    } finally {
      transitioning.delete(api);
    }
  }
  return { plan: () => plan(), run: () => command("run"), status: () => command("status"),
    state: () => command("state"), undo: () => command("undo"), toggle };
}

// Only the packaged popup can request an operation. Never accept a caller's
// plan, tab IDs, window IDs or scripts. Returning true supports Chrome 111.
export function registerAutoGroup(api, store) {
  const engine = createAutoGroup(api, store);
  const commands = new Map([
    ["AUTOGROUP_RUN", engine.run], ["AUTOGROUP_STATUS", engine.state], ["AUTOGROUP_UNDO", engine.undo],
    ["AUTOGROUP_TOGGLE", engine.toggle],
  ]);
  api.runtime.onMessage?.addListener((message, sender, respond) => {
    const action = commands.get(message?.type);
    if (!action || sender.id !== api.runtime.id || sender.url !== api.runtime.getURL("popup/popup.html")) return;
    action(message.enabled).then(respond, error => respond({ status: "error",
      reason: error instanceof RangeError && error.message === "Page analysis limit exceeded."
        ? "page-limit" : "operation-unavailable" }));
    return true;
  });
}
