import { reviewSupport } from "./task-support.js";
import { contextGraph } from "./context-graph.js";
import { embeddingLimit, informative, metadataPairs, semanticPairs } from "./discovery.js";
import { relationshipFor } from "./relationship-builder.js";
import { positiveEdge } from "./relationship-types.js";
import { cuts } from "../semantic/task-clustering.js";

// The session calibration sweep selected one neighbour and the existing
// subject cutoff. Analysis only, with no storage or executable group plan.
export async function analyzeSession(input, provider, { k = 1, minimum = cuts.subject, signal } = {}) {
  if (!Number.isInteger(k) || k < 0 || k > 8 || !Number.isFinite(minimum) || minimum < 0 || minimum > 1) {
    throw new RangeError("Invalid retrieval configuration");
  }
  const started = performance.now();
  const graph = contextGraph(input);
  const constructionMs = performance.now() - started;
  const candidates = new Set(), positive = new Set();
  const stats = { constructionMs, scoringMs: 0, candidateMs: 0, providerMs: 0, inputs: 0, hits: 0, calls: 0, unavailable: 0 };
  let remaining = embeddingLimit;
  for (const nodes of graph.partitions.values()) {
    signal?.throwIfAborted();
    let start = performance.now();
    const pairs = metadataPairs(nodes);
    const pool = nodes.filter(informative).slice(0, remaining);
    stats.candidateMs += performance.now() - start;
    if (provider && pool.length >= 2 && k) {
      remaining -= pool.length;
      start = performance.now();
      const vectors = await provider.prepare(pool.map((node) => node.ctx), signal);
      stats.providerMs += performance.now() - start;
      signal?.throwIfAborted();
      if (vectors) {
        for (const field of ["inputs", "hits", "calls"]) stats[field] += vectors.stats[field];
        start = performance.now();
        semanticPairs(pairs, pool, vectors, k);
        stats.candidateMs += performance.now() - start;
      } else stats.unavailable++;
    }
    start = performance.now();
    for (const [key, pair] of pairs) {
      candidates.add(key);
      const relation = relationshipFor(pair, minimum);
      if (!relation) continue;
      graph.connect(pair.a.id, pair.b.id, relation);
    }
    stats.scoringMs += performance.now() - start;
  }
  const review = performance.now();
  reviewSupport(graph);
  for (const [key, edge] of graph.edges) if (positiveEdge(edge)) positive.add(key);
  stats.reviewMs = performance.now() - review;
  stats.scoringMs += stats.reviewMs;
  stats.totalMs = performance.now() - started;
  stats.graphMs = stats.totalMs - stats.candidateMs - stats.providerMs;
  stats.accepted = positive.size;
  stats.rejected = candidates.size - positive.size;
  stats.candidates = candidates.size;
  stats.unclassified = candidates.size - graph.edges.size;
  return { graph, candidates, positive, stats };
}
