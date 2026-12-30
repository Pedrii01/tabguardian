import { readActivity } from "../../tabs.js";
import { restriction, sensitive } from "./privacy.js";
import { readDocument } from "./main-content.js";

export const budgets = Object.freeze({
  title: 240, heading: 180, secondary: 6, secondaryLength: 120, description: 300, introduction: 1000,
  bytes: 3000, nodes: 1800, depth: 32, head: 96,
});

// Keep document identity private and only for the lifetime of this snapshot.
const documents = new WeakMap();
export function sameDocument(a, b) {
  return documents.has(a) && documents.get(a) === documents.get(b);
}

// A snapshot is valid for this request only. No document data or identifiers
// are cached. Consumers must request a new snapshot before later analysis.
export async function readPage(api, store, tab, { signal, timeout = 2500 } = {}) {
  if (signal?.aborted) return { status: "cancelled" };
  let timer, stop;
  const cancelled = new Promise(resolve => {
    stop = () => resolve({ status: "cancelled" });
    signal?.addEventListener("abort", stop, { once: true });
    timer = setTimeout(() => resolve({ status: "timeout" }), timeout);
  });
  let finished = false;
  async function check() {
    const [tabs, grouping, sites] = await Promise.all([
      api.tabs.query({ windowType: "normal" }).then(all => readActivity(api, all)),
      store.inspectGrouping(), store.getExtractionExclusions(),
    ]);
    const current = tabs.find(t => t.id === tab.id);
    if (current && (current.windowId !== tab.windowId || current.url !== tab.url ||
        current.title !== tab.title || Boolean(current.incognito) !== Boolean(tab.incognito))) return "stale";
    return restriction(current, grouping.placements, sites);
  }
  async function collect() {
    const initial = restriction(tab, {}, []);
    if (initial) return { status: initial };
    const target = { tabId: tab.id };
    let previous;
    // Pin the second read to the first top-level document. Comparing bounded
    // fields also catches same-URL SPA changes without a persistent observer.
    for (let pass = 0; pass < 2; pass++) {
      const reason = await check();
      if (reason) return { status: reason };
      if (finished || signal?.aborted) return { status: "cancelled" };
      const [frame] = await api.scripting.executeScript({
        target: previous ? { ...target, documentIds: [previous.documentId] } : target,
        world: "ISOLATED", func: readDocument, args: [tab.url, budgets, sensitive.source],
      });
      if (!frame?.documentId || frame.frameId !== 0 || !frame.result) return { status: "unavailable" };
      if (frame.result.status !== "ok") return { status: frame.result.status };
      if (previous && (frame.documentId !== previous.documentId ||
          JSON.stringify(previous.result) !== JSON.stringify(frame.result))) return { status: "stale" };
      previous = frame;
      if (!pass) await new Promise(resolve => setTimeout(resolve, 40));
    }
    const reason = await check();
    if (reason) return { status: reason };
    documents.set(previous.result, previous.documentId);
    return previous.result;
  }
  try {
    return await Promise.race([collect(), cancelled]);
  } catch {
    return { status: "unavailable" };
  } finally {
    finished = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}
