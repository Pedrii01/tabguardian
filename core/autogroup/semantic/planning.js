import { embeddingLimit } from "./configuration.js";
import { exclusion, extractContext } from "../context.js";
import { conflict, planAutoGroup } from "../planner.js";
import { protectedActivity } from "./embeddings.js";
import { candidates } from "./task-context.js";
import { contradiction } from "../constraints.js";
import { taskEvidence } from "./task-clustering.js";

export async function planWithEvidence(input, provider, signal, limits) {
  const fallback = () => ({ plan: planAutoGroup(input), fallback: true });
  if (!provider?.prepare || signal?.aborted) return fallback();
  const windows = new Map();
  for (const tab of [...input.tabs].sort((a, b) => a.id - b.id)) {
    if (exclusion(tab, input.placements) || protectedActivity(tab)) continue;
    const key = tab.windowId + "/" + Boolean(tab.incognito);
    if (!windows.has(key)) windows.set(key, []);
    windows.get(key).push(extractContext(tab));
  }
  const evidence = new Map();
  let budget = embeddingLimit;
  for (const [key, contexts] of windows) {
    if (signal?.aborted) return fallback();
    const { windowId, incognito } = contexts[0];
    const pairs = candidates(contexts, (match) => conflict({ ...match, windowId, incognito },
      input.groups ?? [], input.ownedGroups ?? {}, input.warnings, input.tabs));
    if (!pairs.size) continue;
    // Keep hard vetoes for planning without embedding their inputs. Even
    // unrelated sentences can change the dynamic range of a q8 batch.
    const viable = [...pairs.values()].filter(([a, b]) => !contradiction(a, b));
    const selected = [...new Set(viable.flat().map((page) => page.ctx))];
    // Never score a truncated neighborhood. Use the lexical path for large batches.
    if (selected.length > budget) continue;
    budget -= selected.length;
    let vectors;
    try {
      vectors = await provider.prepare(selected, signal);
    } catch {
      return fallback();
    }
    if (typeof vectors?.score !== "function" || signal?.aborted) return fallback();
    evidence.set(key, taskEvidence(pairs, vectors, limits));
  }
  return { plan: planAutoGroup(input, { evidence }), evidence };
}
