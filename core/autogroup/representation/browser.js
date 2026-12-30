import { readPage } from "../extraction/page-context.js";
import { createViewProvider } from "./provider.js";

// Explicit experimental requests only. Supply a packaged semantic client
// from an extension document. The caller owns and closes the worker.
export function createPageAnalysis(api, store, client) {
  const provider = createViewProvider(async texts => (await client.embed(texts)).vectors);
  let busy = false;
  async function analyze(tabs, signal) {
    if (busy || !tabs.length || tabs.some(t => t.incognito || t.windowId !== tabs[0].windowId)) return null;
    busy = true;
    try {
      const entries = [];
      for (const tab of tabs) {
        const snapshot = await readPage(api, store, tab, { signal });
        if (snapshot.status !== "ok") {
          provider.clear();
          return null;
        }
        entries.push({ tab, snapshot });
      }
      const result = await provider.prepare(entries, undefined, signal);
      if (!result) return null;
      // A cold worker can outlive navigation or a user changing exclusions.
      for (const { tab, snapshot } of entries) {
        const fresh = await readPage(api, store, tab, { signal });
        if (fresh.status !== "ok" || JSON.stringify(fresh.page) !== JSON.stringify(snapshot.page)) {
          provider.clear();
          return null;
        }
      }
      return result;
    } finally {
      busy = false;
    }
  }
  return { analyze, clear: provider.clear };
}
