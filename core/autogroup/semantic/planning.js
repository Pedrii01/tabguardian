import { restriction } from "../extraction/privacy.js";
import { extractContext } from "../context.js";
import { conflict, planAutoGroup } from "../planner.js";
import { candidates, ordinaryTopicPair, taskContext, verifyReference } from "./task-context.js";
import { contradiction } from "../constraints.js";
import { cuts, taskEvidence } from "./task-clustering.js";
import { allocate, neighbours } from "./discovery.js";
import { embeddingText } from "./embeddings.js";
import { embeddingLimit } from "./configuration.js";

// Skip redundant known-topic checks, but leave unfamiliar pairs open even
// when they share no words, entity, project, site or pre-defined family.
function comparable(a, b) {
  return !ordinaryTopicPair(a, b) || verifyReference(a, b);
}

function pool(key, contexts, input) {
  const { windowId, incognito } = contexts[0];
  const blocked = match => conflict({ ...match, windowId, incognito },
    input.groups ?? [], input.ownedGroups ?? {}, input.warnings, input.tabs);
  const pairs = candidates(contexts, blocked);
  const preferred = new Set();
  for (const [a, b] of pairs.values()) {
    if (contradiction(a, b)) continue;
    preferred.add(a.ctx.id);
    preferred.add(b.ctx.id);
  }
  const pages = contexts.map(taskContext).filter(p => p && !p.separate &&
    (!p.match || !blocked(p.match)) && (p.topic || p.ctx.terms.size || p.ctx.project));
  pages.sort((a, b) => Number(preferred.has(b.ctx.id)) - Number(preferred.has(a.ctx.id)) ||
    a.ctx.id - b.ctx.id);
  // Bound preflight too. Never scan an unbounded Cartesian product.
  const sample = [];
  for (const page of pages) {
    if (embeddingText(page.ctx)) sample.push(page);
    if (sample.length === embeddingLimit) break;
  }
  const usable = sample.filter(a => sample.some(b => a !== b && !contradiction(a, b) && comparable(a, b)));
  return { key, pairs, pages: usable, overflow: Math.max(0, pages.length - embeddingLimit) };
}

export async function planWithEvidence(input, provider, signal, limits = cuts) {
  const fallback = () => ({ plan: planAutoGroup(input), fallback: true });
  if (!provider?.prepare || signal?.aborted) return fallback();
  const windows = new Map();
  for (const tab of [...input.tabs].sort((a, b) => a.id - b.id)) {
    if (restriction(tab, input.placements, input.sites ?? [])) continue;
    const key = tab.windowId + "/" + Boolean(tab.incognito);
    if (!windows.has(key)) windows.set(key, []);
    windows.get(key).push(extractContext(tab));
  }
  const evidence = new Map();
  const pools = [...windows].map(([key, contexts]) => pool(key, contexts, input));
  allocate(pools);
  let deferred = 0;
  for (const { key, pages, limit, pairs, overflow } of pools) {
    deferred += overflow + pages.length - limit;
    if (signal?.aborted) return fallback();
    if (!limit && !pairs.size) continue;
    const selected = pages.slice(0, limit);
    const ids = new Set(selected.map(p => p.ctx.id));
    // Keep negative rules even if this window received only a partial budget.
    for (const [id, [a, b]] of pairs) {
      if ((!ids.has(a.ctx.id) || !ids.has(b.ctx.id)) && !contradiction(a, b)) pairs.delete(id);
    }
    let vectors;
    try {
      vectors = await provider.prepare(selected.map(p => p.ctx), signal);
    } catch {
      return fallback();
    }
    if (typeof vectors?.score !== "function" || signal?.aborted) return fallback();
    const found = neighbours(selected, vectors.score, limits.subject, comparable);
    evidence.set(key, taskEvidence(pairs, vectors, limits, found));
  }
  return { plan: planAutoGroup(input, { evidence }), evidence, deferred };
}
