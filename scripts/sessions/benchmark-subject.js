import * as runtime from "@huggingface/transformers";
import { createModel, localPipeline } from "../../core/autogroup/semantic/model.js";
import { createProvider } from "../../core/autogroup/semantic/provider.js";
import { planWithEvidence } from "../../core/autogroup/semantic/planning.js";
import { planSubjectFirst } from "../../core/autogroup/representation/planning.js";
import { createViewProvider } from "../../core/autogroup/representation/provider.js";
import { modelAssets } from "../model-assets.js";
import { pairsOf } from "./metrics.js";
import existing from "./view-evaluation.js";
import mixed from "./subject-cases.js";

await modelAssets(null, false);
const model = createModel(() => localPipeline(runtime, process.cwd() + "/build/models/"));
const pipeline = await model.initialize();
try {
  await model.embed(["warmup"]);
  for (const samples of [existing, mixed]) for (const enhanced of [false, true]) {
    let tp = 0, fp = 0, missed = 0, cross = 0, singleton = 0, reads = 0, calls = 0, inputs = 0, inference = 0;
    const start = performance.now();
    for (const sample of samples) {
      const infer = async texts => {
        const t = performance.now();
        calls++;
        inputs += texts.length;
        const result = await model.embed(texts);
        inference += performance.now() - t;
        return result;
      };
      const { plan } = enhanced ? await planSubjectFirst(sample.input, createViewProvider(infer), async tab => {
        reads++;
        return sample.snapshots[tab.id - 1];
      }) : await planWithEvidence(sample.input, createProvider(infer));
      const groups = plan.groups.map(g => g.tabIds);
      const predicted = pairsOf(groups), truth = pairsOf(sample.truth);
      for (const pair of predicted) {
        if (truth.has(pair)) tp++;
        else fp++;
        const [a,b] = pair.split("/").map(id => sample.projects.get(Number(id)));
        if (a && b && a !== b) cross++;
      }
      missed += [...truth].filter(p => !predicted.has(p)).length;
      singleton += groups.filter(g => g.length === 1).length;
      console.log(sample.id, JSON.stringify(groups));
    }
    console.log(JSON.stringify({ enhanced, tp, fp, missed, cross, singleton, reads, calls, inputs,
      inferenceMs: inference.toFixed(2), totalMs: (performance.now() - start).toFixed(2) }));
  }
} finally {
  await pipeline.dispose();
}
