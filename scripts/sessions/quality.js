import assert from "node:assert/strict";
import * as runtime from "@huggingface/transformers";
import { createModel, localPipeline } from "../../core/autogroup/semantic/model.js";
import { createProvider } from "../../core/autogroup/semantic/provider.js";
import { planWithEvidence } from "../../core/autogroup/semantic/planning.js";
import { createViewProvider } from "../../core/autogroup/representation/provider.js";
import { analyzeSession } from "../../core/autogroup/graph/graph-analysis.js";
import { conceptEdge } from "../../core/autogroup/graph/relationship-types.js";
import { modelAssets } from "../model-assets.js";
import { pairsOf } from "./metrics.js";

const split = process.argv[2] ?? "development";
assert(["development","calibration","held-out","fresh"].includes(split));
const samples = (await import("./" + split + ".js")).default;
const extra = ["development","calibration"].includes(split) ? (await import("./quality-fixtures.js"))[split] : [];
const ratio = (a,b) => b ? a/b : null;
const print = value => console.log(JSON.stringify(value, (_, v) => typeof v === "number" ? +v.toFixed(5) : v));
await modelAssets(null, false);
const rss = process.memoryUsage().rss;
const model = createModel(() => localPipeline(runtime, process.cwd() + "/build/models/"));
const start = performance.now();
const pipeline = await model.initialize();
const init = performance.now() - start;

function measure(row, predicted, truth, sample, negatives) {
  for (const key of predicted) {
    if (truth.has(key)) row.tp++;
    else row.fp++;
    const [a,b] = key.split("/").map(id => sample.projects.get(+id));
    if (a && b && a !== b && !truth.has(key)) row.cross++;
  }
  row.fn += [...truth].filter(k => !predicted.has(k)).length;
  row.negatives += negatives;
  return { ...row, precision: ratio(row.tp,row.tp+row.fp), recall: ratio(row.tp,row.tp+row.fn),
    fpr: ratio(row.fp,row.negatives) };
}

async function run(label, cases) {
  const totals = {}, times = {}, typed = {};
  let tabs = 0;
  for (const s of cases) {
    const provider = createProvider(model.embed);
    // Match compareSession's provider warmup and batching exactly.
    const { plan, evidence } = await planWithEvidence(s.input, provider);
    assert(evidence);
    const { graph, candidates, positive, stats } = await analyzeSession(s.input, provider);
    assert.equal(stats.unavailable, 0);
    const truth = pairsOf(s.truth);
    const negatives = [...graph.partitions.values()].reduce((n, p) => n + p.length*(p.length-1)/2, 0) - truth.size;
    const before = new Set([...graph.edges].filter(([, edge]) => conceptEdge(edge)).map(([key]) => key));
    const predictions = { candidates, before, positive, planner: pairsOf(plan.groups.map(g => g.tabIds)) };
    const warm = await analyzeSession(s.input, provider);
    assert.deepEqual(warm.positive, positive);
    for (const key of ["constructionMs","candidateMs","scoringMs","reviewMs","totalMs","providerMs","calls","inputs","hits"]) {
      times[key] = (times[key] ?? 0) + stats[key];
    }
    for (const key of ["calls","hits","totalMs"]) times["repeat_"+key] = (times["repeat_"+key] ?? 0) + warm.stats[key];
    if (s.snapshots) {
      // Independent read-only sensitivity check. Reuse the same graph with
      // subject vectors instead of its default title/URL provider.
      const views = createViewProvider(model.embed);
      const subject = await analyzeSession(s.input, { async prepare(contexts) {
        const r = await views.prepare(contexts.map(({ id }) =>
          ({ tab: s.input.tabs[id-1], snapshot: s.snapshots[id-1] })), ["subject"]);
        assert(r);
        return { stats: r.stats, score: (a,b) => r.similarity(a,b,"subject") };
      } });
      predictions.subjectCandidates = subject.candidates;
      predictions.subjectPositive = subject.positive;
    }
    for (const [pair,type,expected] of s.probes ?? []) {
      const fact = graph.edges.get(pair)?.types.includes(type) ?? false;
      const row = typed[type] ??= { correct: 0, total: 0 };
      row.correct += Number(fact === expected);
      row.total++;
    }
    tabs += s.input.tabs.length;
    const category = {};
    for (const [arm, pairs] of Object.entries(predictions)) {
      const empty = () => ({ tp:0, fp:0, fn:0, cross:0, negatives:0 });
      totals[arm] = measure(totals[arm] ?? empty(), pairs, truth, s, negatives);
      category[arm] = measure(empty(), pairs, truth, s, negatives);
    }
    const errors = [...before].filter(key => !truth.has(key)).map(key => [key,
      graph.edges.get(key).evidence.taskCaution ?? "retained"]);
    print({ category:s.id, ...category, errors, lost:[...before].filter(k => truth.has(k) && !positive.has(k)) });
  }
  print({ label, sessions: cases.length, tabs, totals, typed, times });
}

try {
  const text = ["Measuring calibration drift in optical sensors"];
  const t = performance.now();
  await model.embed(text);
  const cold = performance.now() - t;
  const warm = [];
  for (let i=0;i<7;i++) {
    const t = performance.now();
    await model.embed(text);
    warm.push(performance.now()-t);
  }
  print({initMs:init, firstInferenceMs:cold, warmMedianMs:warm.sort((a,b)=>a-b)[3]});
  await run(split, samples);
  if (extra.length) await run(split+"-extra", extra);
  print({rssDeltaMiB:(process.memoryUsage().rss-rss)/1048576});
} finally {
  await pipeline.dispose();
}
