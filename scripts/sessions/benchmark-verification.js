// Usage: node scripts/sessions/benchmark-verification.js [baseline-root] [audit|validation]
// Run from the updated checkout. An alternate root supplies only planner modules.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as runtime from "@huggingface/transformers";
import { createModel, localPipeline } from "../../core/autogroup/semantic/model.js";
import { pairsOf } from "./metrics.js";

const dataset = process.argv[3] ?? "audit";
assert(["audit", "validation"].includes(dataset));
const sessions = JSON.parse(readFileSync(new URL("verification-"+dataset+".json", import.meta.url)));
const load = file => import(pathToFileURL(resolve(process.argv[2] ?? ".", "core/autogroup",file+".js")));
const { planWithEvidence } = await load("semantic/planning");
const { planSubjectFirst } = await load("representation/planning");
const { createProvider } = await load("semantic/provider");
const { createViewProvider } = await load("representation/provider");
const model = createModel(() => localPipeline(runtime, process.cwd()+"/build/models/"));
const pipeline = await model.initialize();

async function measure({name, rows}, mode) {
  const page = mode === "page";
  const input = { tabs: rows.map(({title,url},i) => ({
    id:i+1, windowId:1, groupId:-1,
    title: title + (mode === "labels" && !/ (?:explanation|tutorial|(?:worked )?examples?|guide|lecture|notes)$/i.test(title)
      ? (i%2 ? " tutorial" : " explanation") : ""),
    url: mode === "urls" && !url.includes("github.com") ? url+"/"+title.toLowerCase().replace(/[^a-z0-9]+/g,"-") : url,
  })) };
  const batches = [];
  const infer = async texts => { batches.push(texts); return model.embed(texts); };
  const provider = page ? createViewProvider(infer) : createProvider(infer);
  const read = async t => {
    const { type, heading, introduction = "" } = rows[t.id-1];
    return { status:"ok", page:{ type, heading, title:t.title, headings:[], introduction } };
  };
  const run = () => page ? planSubjectFirst(input,provider,read) : planWithEvidence(input,provider);
  const start = performance.now();
  const result = await run();
  const ms = performance.now()-start;
  assert(!result.fallback);
  const calls = batches.length;
  const warm = performance.now();
  const repeat = await run();
  const warmMs = performance.now()-warm;
  assert.deepEqual(repeat.plan,result.plan);
  assert.equal(calls,batches.length);
  const groups = result.plan.groups.map(g=>g.tabIds);
  const predicted = pairsOf(groups);
  const evidence = result.evidence.get("1/false");
  const pairs = [];
  for (let i=0;i<rows.length;i++) for (let j=i+1;j<rows.length;j++) {
    const a=rows[i], b=rows[j], key=(i+1)+"/"+(j+1);
    const edge = evidence?.edges.get(key);
    pairs.push({key, kind:a.kind===b.kind?a.kind:"other", truth:Boolean(a.task && a.task===b.task),
      predicted:predicted.has(key), candidate:evidence?.retrieved.has(key) ?? false,
      accepted:Boolean(edge?.contextId), reason:edge?.reason, cosine:edge?.cosine,
      cross:Boolean(a.project && b.project && a.project!==b.project) ||
        (a.kind==="project" && b.kind==="project" && a.url!==b.url) });
  }
  const tasks = new Set(rows.map(r=>r.task).filter(Boolean));
  const triples = [...tasks].filter(t=>rows.filter(r=>r.task===t).length===3);
  const complete = triples.filter(t=>groups.some(g=>g.length===3 && g.every(id=>rows[id-1].task===t))).length;
  return {name, mode, ms, warmMs, batches, groups, triples:triples.length, complete, pairs};
}

function summarize(runs) {
  const pairs = runs.flatMap(run => run.pairs);
  const positive = pairs.filter(p => p.truth);
  const retrieved = positive.filter(p => p.candidate);
  const accepted = retrieved.filter(p => p.accepted);
  const tp = positive.filter(p => p.predicted).length;
  const errors = pairs.filter(p => !p.truth && p.predicted);
  const fp = errors.length;
  const rate = (n,d) => d ? Number((100*n/d).toFixed(2)) : null;
  const sum = fn => runs.reduce((total, run) => total + fn(run), 0);
  return {
    dataset, mode:runs[0].mode, tp, fp, fn:positive.length-tp,
    precision:rate(tp,tp+fp), recall:rate(tp,positive.length), f1:rate(2*tp,tp+fp+positive.length),
    fpr:rate(fp,pairs.length-positive.length), candidateRecall:rate(retrieved.length,positive.length),
    survival:rate(accepted.length,retrieved.length), complete:sum(r=>r.complete),
    crossProject:errors.filter(p=>p.cross).length, batches:sum(r=>r.batches.length),
    inputs:sum(r=>r.batches.flat().length), ms:Math.round(sum(r=>r.ms)), warmMs:Math.round(sum(r=>r.warmMs)),
  };
}

try {
  await model.embed(["warmup"]);
  for (const mode of ["default","page","labels","urls"]) {
    const runs = [];
    for (const session of sessions) runs.push(await measure(session,mode));
    console.error(JSON.stringify(summarize(runs)));
    console.log(JSON.stringify(runs));
  }
} finally { await pipeline.dispose(); }
