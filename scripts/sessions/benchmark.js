import * as runtime from "@huggingface/transformers";
import { createModel, localPipeline } from "../../core/autogroup/semantic/model.js";
import { modelAssets } from "../model-assets.js";
import { compare, compareSession } from "./compare.js";

const mode = process.argv[2] ?? "development";
if (!["development", "calibration", "held-out", "scale"].includes(mode)) throw new Error("Unknown session split");
const { default: samples } = await import("./" + (mode === "scale" ? "development" : mode) + ".js");
await modelAssets(null, false);
const model = createModel(() => localPipeline(runtime, process.cwd() + "/build/models/"));
const print = (result) => console.log(JSON.stringify(result, (_, value) =>
  typeof value === "number" ? Math.round(value * 10000) / 10000 : value, 2));
const start = performance.now();
const pipeline = await model.initialize();
print({ mode, modelInitMs: performance.now() - start, sessions: samples.length,
  sourceTabs: samples.reduce((n, sample) => n + sample.input.tabs.length, 0) });
try {
  if (mode === "calibration") {
    const sweep = [];
    for (const k of [1, 2, 3]) {
      for (const minimum of [0.3, 0.4, 0.5, 0.6]) {
        const { graph } = await compare(samples, model.embed, { k, minimum });
        const { tp, fp, fn } = graph.retrieval;
        sweep.push({ k, minimum, retrievalF2: 5 * tp / (5 * tp + fp + 4 * fn),
          positiveF1: graph.positiveEdges.f1, positivePrecision: graph.positiveEdges.precision });
      }
    }
    // Prioritize recall in retrieval. Among equal retrieval results prefer
    // positive-edge F1, then precision, then the higher semantic floor.
    sweep.sort((a, b) => b.retrievalF2 - a.retrievalF2 || b.positiveF1 - a.positiveF1 ||
      b.positivePrecision - a.positivePrecision || b.minimum - a.minimum || a.k - b.k);
    print({ sweep });
  } else if (mode === "scale") {
    const pages = samples.flatMap((sample) => sample.input.tabs);
    for (const count of [10, 25, 50, 100]) {
      const tabs = Array.from({ length: count }, (_, i) => {
        const page = pages[i % pages.length];
        return { ...page, id: i + 1, windowId: 1, incognito: false, title: page.title + " " + (i + 1) };
      });
      const rows = [];
      for (let i = 0; i < 5; i++) {
        const { graph, lexical, semantic } = await compareSession({ input: { tabs } }, model.embed);
        rows.push({ ...graph.stats, lexicalMs: lexical.ms, semanticMs: semantic.ms,
          combinedInferenceMs: graph.inferenceMs, combinedMs: graph.ms });
      }
      const median = (key) => rows.map((row) => row[key]).sort((a, b) => a - b)[2];
      print({ count, ...Object.fromEntries(Object.keys(rows[0]).map((key) => [key, median(key)])) });
    }
  } else {
    print(await compare(samples, model.embed));
  }
} finally {
  await pipeline.dispose();
}
