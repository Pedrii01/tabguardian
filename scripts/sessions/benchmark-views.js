import assert from "node:assert/strict";
import * as runtime from "@huggingface/transformers";
import { createModel, localPipeline } from "../../core/autogroup/semantic/model.js";
import { cuts } from "../../core/autogroup/semantic/task-clustering.js";
import { semanticPairs } from "../../core/autogroup/graph/discovery.js";
import { createViewProvider } from "../../core/autogroup/representation/provider.js";
import { represent, viewNames } from "../../core/autogroup/representation/views.js";
import { pairsOf } from "./metrics.js";
import { modelAssets } from "../model-assets.js";

const split = process.argv[2];
assert(["development", "calibration", "held-out", "evaluation"].includes(split));
const historical = split === "evaluation" ? [] : (await import("./" + split + ".js")).default;
const samples = split === "evaluation" ? (await import("./view-evaluation.js")).default :
  split === "calibration" ? [...historical, ...(await import("./view-fixtures.js")).calibration] : historical;
await modelAssets(null, false);
const model = createModel(() => localPipeline(runtime, process.cwd() + "/build/models/"));
const rss = process.memoryUsage().rss;
const start = performance.now();
const pipeline = await model.initialize();
const initMs = performance.now() - start;
const entries = sample => sample.input.tabs.map((tab, i) => ({ tab, snapshot: sample.snapshots?.[i] }));

// Match the graph's one outgoing neighbour per page for every arm. This
// measures representations alone, without metadata nominations or clustering.
async function run(arm) {
  const names = arm === "combined" ? ["subject", "purpose", "task"] : [arm];
  let tp = 0, fp = 0, expected = 0, found = 0, cross = 0, labelled = 0, differentTask = 0, bridges = 0;
  let calls = 0, inputs = 0, bytes = 0, warmCalls = 0, ms = 0, inference = 0;
  for (const sample of samples) {
    const truth = pairsOf(sample.truth);
    expected += truth.size;
    const partitions = new Map();
    for (const entry of entries(sample)) {
      const key = entry.tab.windowId + "/" + Boolean(entry.tab.incognito);
      if (!partitions.has(key)) partitions.set(key, []);
      partitions.get(key).push(entry);
    }
    const pairs = new Map();
    for (const partition of partitions.values()) {
      const provider = createViewProvider(async texts => {
        const t = performance.now();
        const vectors = await model.embed(texts);
        inference += performance.now() - t;
        return vectors;
      });
      const t = performance.now();
      const result = await provider.prepare(partition, names);
      assert(result);
      const { ids, similarity, stats } = result;
      calls += stats.calls;
      inputs += stats.unique;
      bytes = Math.max(bytes, stats.vectorBytes);
      semanticPairs(pairs, ids.map(id => ({ id })), { score: (a, b) => similarity(a, b, arm) }, 1);
      ms += performance.now() - t;
      const warm = await provider.prepare(partition, names);
      warmCalls += warm.stats.calls;
    }
    const adjacent = new Map();
    for (const [key, { a, b, semantic }] of pairs) {
      const correct = truth.has(key);
      if (correct) found++;
      if (semantic < cuts.subject) continue;
      if (correct) tp++;
      else fp++;
      const x = sample.projects.get(a.id), y = sample.projects.get(b.id);
      if (x && y) {
        labelled++;
        if (x !== y) cross++;
      }
      if (!sample.subjects) continue;
      const subject = id => sample.subjects[id - 1];
      if (!correct && subject(a.id) && subject(a.id) === subject(b.id)) differentTask++;
      for (const [hub, peer] of [[a, b], [b, a]]) {
        if (subject(hub.id) !== null) continue;
        const task = sample.truth.findIndex(group => group.includes(peer.id));
        if (task < 0) continue;
        if (!adjacent.has(hub.id)) adjacent.set(hub.id, new Set());
        adjacent.get(hub.id).add(task);
      }
    }
    bridges += [...adjacent.values()].filter(set => set.size >= 2).length;
  }
  return { arm, found, expected, tp, fp, cross, labelled, differentTask, bridges, calls, inputs, bytes,
    warmCalls, ms: ms / samples.length, inference: inference / samples.length };
}

try {
  await model.embed(["warmup"]);
  const cases = samples.flatMap(sample => entries(sample).map((entry, i) =>
    [represent(entry.tab, entry.snapshot)?.roles || [], sample.purposes?.[i]])).filter(([, expected]) => expected);
  console.log({ split, sessions: samples.length, tabs: samples.flatMap(entries).length, initMs,
    purposeHits: cases.filter(([roles, expected]) => roles.includes(expected)).length, labelledPurposes: cases.length,
    purposeTags: cases.reduce((sum, [roles]) => sum + roles.length, 0) });
  const arms = [...viewNames, "combined"];
  const runs = new Map(arms.map(arm => [arm, []]));
  for (let i = 0; i < 3; i++) {
    for (const arm of [...arms.slice(i), ...arms.slice(0, i)]) runs.get(arm).push(await run(arm));
  }
  for (const rows of runs.values()) {
    const median = key => rows.map(r => r[key]).sort((a, b) => a - b)[1].toFixed(2);
    const result = rows[0];
    console.log(JSON.stringify({ ...result, ms: median("ms"), inference: median("inference") }));
  }
  console.log({ processRssDeltaMiB: (process.memoryUsage().rss - rss) / 1048576 });
} finally {
  await pipeline.dispose();
}
