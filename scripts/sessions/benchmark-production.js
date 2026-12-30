// Run from the main checkout. Optional argument points to a saved checkout
// containing core/ to compare the planners against the same fixtures and model.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as runtime from "@huggingface/transformers";
import { createModel, localPipeline } from "../../core/autogroup/semantic/model.js";
import { pairsOf } from "./metrics.js";
import samples from "./production-held-out.js";

const load = file => import(pathToFileURL(resolve(process.argv[2] || ".", "core/autogroup", file + ".js")));
const { planWithEvidence } = await load("semantic/planning");
const { createProvider } = await load("semantic/provider");
const { createViewProvider } = await load("representation/provider");
const { planSubjectFirst } = await load("representation/planning");
const { restriction } = await load("extraction/privacy");
const { exclusion } = await load("context");
const { protectedActivity } = await load("semantic/embeddings");

const model = createModel(() => localPipeline(runtime, process.cwd() + "/build/models/"));
const pipeline = await model.initialize();
const ratio = (n,d) => d ? (100*n/d).toFixed(1) : "—";
function report(name, [tp,fp,fn,cross,groups,free]) {
  console.log("|", [name,tp,fp,fn,ratio(tp,tp+fp),ratio(tp,tp+fn),ratio(2*tp,2*tp+fp+fn),cross,groups,free].join(" | "), "|");
}
try {
  await model.embed(["warmup"]);
  for (const beta of [false,true]) {
    console.log("\n### " + (beta ? "Page analysis" : "Default") + "\n");
    console.log("| Scenario | TP | FP | FN | P % | R % | F1 % | Cross | Groups | Free |");
    console.log("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
    const totals = Array(6).fill(0);
    for (const { id, input, snapshots, projects, truth } of samples) {
      const infer = texts => model.embed(texts);
      const result = beta ? await planSubjectFirst(input, createViewProvider(infer), async t => snapshots[t.id-1])
        : await planWithEvidence(input, createProvider(infer));
      if (result.fallback) throw Error("Unexpected fallback in " + id);
      const groups = result.plan.groups.map(g => g.tabIds);
      const predicted = pairsOf(groups), target = pairsOf(truth);
      let tp = 0, cross = 0;
      for (const pair of predicted) {
        if (target.has(pair)) tp++;
        else {
          const [a,b] = pair.split("/").map(k => projects.get(Number(k)));
          if (a && b && a !== b) cross++;
        }
      }
      const assigned = new Set(groups.flat());
      const free = input.tabs.filter(t => !assigned.has(t.id) && !(beta ? restriction(t, {}, []) :
        exclusion(t) || protectedActivity(t))).length;
      const counts = [tp,predicted.size-tp,target.size-tp,cross,groups.length,free];
      counts.forEach((n,i) => totals[i] += n);
      report(id, counts);
    }
    report("Total", totals);
  }
} finally {
  await pipeline.dispose();
}
