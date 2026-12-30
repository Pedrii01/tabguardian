import assert from "node:assert/strict";
import { planAutoGroup } from "../../core/autogroup/planner.js";
import { lexicalSimilarity } from "../../core/autogroup/similarity.js";
import { planWithEvidence } from "../../core/autogroup/semantic/planning.js";
import { createProvider } from "../../core/autogroup/semantic/provider.js";
import { pairKey } from "../../core/autogroup/semantic/task-context.js";
import { analyzeSession } from "../../core/autogroup/graph/graph-analysis.js";
import { evaluate } from "./metrics.js";

// Replay only to observe comparisons, outside the latency measurement.
// The semantic pass also retrieves pairs before the planner selects labels.
function trace(input, plan, evidence) {
  const candidates = new Set();
  for (const window of evidence?.values() ?? []) {
    for (const key of window.edges.keys()) candidates.add(key);
  }
  const replay = planAutoGroup(input, { evidence, similarity: { score(a, b) {
    candidates.add(pairKey(a.context.id, b.context.id));
    return lexicalSimilarity.score(a, b);
  } } });
  assert.deepEqual(replay, plan);
  return candidates;
}

export async function compareSession(sample, embed, options) {
  const { input } = sample;
  const groups = (plan) => plan.groups.map((group) => group.tabIds);
  let start = performance.now();
  const lexical = planAutoGroup(input);
  const lexicalMs = performance.now() - start;
  let inferenceMs = 0;
  const provider = createProvider(async (batch) => {
    const before = performance.now();
    const result = await embed(batch);
    inferenceMs += performance.now() - before;
    return result;
  });
  start = performance.now();
  const { plan, evidence } = await planWithEvidence(input, provider);
  const semanticMs = performance.now() - start;
  const baselineInferenceMs = inferenceMs;
  assert(evidence, "Unexpected fallback in semantic baseline");
  const analysis = await analyzeSession(input, provider, options);
  assert.equal(analysis.stats.unavailable, 0, "Graph provider failed");
  const stats = { ...analysis.stats, inferenceMs: inferenceMs - baselineInferenceMs };
  // Do not turn graph connectivity into groups. The current semantic plan
  // is deliberately shared so its cluster scores cannot drift across arms.
  return {
    lexical: { sample, groups: groups(lexical), candidates: trace(input, lexical), ms: lexicalMs, inferenceMs: 0 },
    semantic: { sample, groups: groups(plan), candidates: trace(input, plan, evidence),
      ms: semanticMs, inferenceMs: baselineInferenceMs },
    graph: { sample, groups: groups(plan), candidates: analysis.candidates, positive: analysis.positive,
      ms: semanticMs + stats.totalMs, inferenceMs, stats },
  };
}

export async function compare(samples, embed, options) {
  const rows = [];
  for (const sample of samples) rows.push(await compareSession(sample, embed, options));
  const summary = {};
  for (const arm of ["lexical", "semantic", "graph"]) {
    const results = rows.map((row) => row[arm]);
    const average = (key) => results.reduce((sum, item) => sum + item[key], 0) / results.length;
    summary[arm] = { ...evaluate(results), meanPlanMs: average("ms"), meanInferenceMs: average("inferenceMs") };
  }
  return summary;
}
