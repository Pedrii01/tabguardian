// Optional argument is a checkout with the baseline core/ and package.json.
// Each sample uses fresh providers, then an immediate repeat on the same cache.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as runtime from "@huggingface/transformers";
import { createModel, localPipeline } from "../../core/autogroup/semantic/model.js";
import { pairsOf } from "./metrics.js";
import samples from "./discovery-held-out.js";

const load = name => import(pathToFileURL(resolve(process.argv[2] ?? ".", "core/autogroup", name+".js")));
const { planWithEvidence } = await load("semantic/planning");
const { createProvider } = await load("semantic/provider");
const { createViewProvider } = await load("representation/provider");
const { planSubjectFirst } = await load("representation/planning");
const { restriction } = await load("extraction/privacy");

const model = createModel(() => localPipeline(runtime,process.cwd()+"/build/models/"));
const pipeline = await model.initialize();
const pct = (n,d) => d ? (100*n/d).toFixed(1) : "—";
async function measure(sample,beta) {
  const {input,truth,snapshots,projects} = sample;
  assert(input.tabs.every(t => !restriction(t,{},[])));
  const count = { calls:0, hits:0, requests:0 };
  const infer = texts => { count.calls++; return model.embed(texts); };
  const provider = beta ? createViewProvider(infer) : createProvider(infer);
  const scored = new Set();
  const instrument = { async prepare(...args) {
    const result = await provider.prepare(...args);
    assert(result);
    count.hits += result.stats.hits;
    count.requests += result.stats.unique ?? result.stats.inputs;
    if (!beta) return result;
    return { ...result, similarity(a,b,name) {
      const value = result.similarity(a,b,name);
      if (name === "subject" && Number.isFinite(value)) scored.add([a,b].sort((x,y)=>x-y).join("/"));
      return value;
    } };
  } };
  async function pass() {
    count.calls = count.hits = count.requests = 0;
    const start = performance.now();
    const result = beta ? await planSubjectFirst(input,instrument,async t=>snapshots[t.id-1]) :
      await planWithEvidence(input,instrument);
    const ms = performance.now()-start;
    assert(!result.fallback);
    if (!beta) for (const window of result.evidence.values()) {
      for (const [key,edge] of window.edges) if (Number.isFinite(edge.cosine)) scored.add(key);
    }
    return { ...count, ms, groups:result.plan.groups.map(g=>g.tabIds) };
  }
  const cold = await pass();
  const candidates = new Set(scored);
  const warm = await pass();
  assert.deepEqual(cold.groups,warm.groups);
  const predicted = pairsOf(cold.groups), target = pairsOf(truth);
  const tp = [...predicted].filter(k=>target.has(k)).length;
  const cross = [...predicted].filter(k=>{
    const [a,b] = k.split("/").map(id=>projects.get(+id));
    return !target.has(k) && a && b && a !== b;
  }).length;
  const recovered = [...target].filter(k=>candidates.has(k)).length;
  return [tp,predicted.size-tp,target.size-tp,cross,cold.groups.length,input.tabs.length-cold.groups.flat().length,
    recovered,candidates.size,cold.calls,cold.hits,cold.requests,cold.ms,warm.calls,warm.hits,warm.requests,warm.ms];
}
function row(id,[tp,fp,fn,cross,groups,free,found,pairs,calls,hits,requests,ms,wCalls,wHits,wRequests,wMs]) {
  console.log("| "+[id,tp,fp,fn,pct(tp,tp+fp),pct(tp,tp+fn),pct(2*tp,2*tp+fp+fn),cross,groups,free,
    found,pairs,pct(found,tp+fn),calls,pct(hits,requests),ms.toFixed(1),wCalls,pct(wHits,wRequests),wMs.toFixed(1)].join(" | ")+" |");
}
try {
  await model.embed(["warmup"]);
  for (const beta of [false,true]) {
    console.log("\n### "+(beta ? "Page analysis" : "Default")+"\n");
    console.log("| Session | TP | FP | FN | P | R | F1 | Cross | Groups | Free | Found | Pairs | Candidate R | Calls | Hit % | ms | Warm calls | Warm hit % | Warm ms |");
    console.log("|---"+"|---:".repeat(18)+"|");
    const sums = [];
    for (const sample of samples) {
      const counts = await measure(sample,beta);
      counts.forEach((x,i)=>sums[i]=(sums[i]??0)+x);
      row(sample.id,counts);
    }
    row("Total",sums);
  }
} finally {
  await pipeline.dispose();
}
