import { performance } from "node:perf_hooks";
import * as runtime from "@huggingface/transformers";
import { planAutoGroup } from "../core/autogroup/planner.js";
import { createModel, localPipeline } from "../core/autogroup/semantic/model.js";
import { createProvider } from "../core/autogroup/semantic/provider.js";
import { planWithEvidence } from "../core/autogroup/semantic/planning.js";
import { calibration, evaluation, check, validation } from "./relationships.js";
import { modelAssets } from "./model-assets.js";

const name = await modelAssets(null, false, process.argv.includes("--l3"));
const ms = () => performance.now();
const round = (n) => Math.round(n * 1000) / 1000;
const rss = process.memoryUsage().rss;
const model = createModel(() => localPipeline(runtime, process.cwd() + "/build/models/", undefined, name));
const start = ms();
const extractor = await model.initialize();
const initMs = ms() - start;
const texts = evaluation.slice(0, 8).map((row) => row[1]);
const [sample] = await model.embed(texts.slice(0, 1));
async function median(batch) {
  const timings = [];
  for (let i = 0; i < 7; i++) {
    const now = ms();
    await model.embed(batch);
    timings.push(ms() - now);
  }
  return round(timings.sort((a, b) => a - b)[3]);
}
console.log({ name, dimensions: sample.length, norm: Math.hypot(...sample), initMs: round(initMs),
  warmMs: await median(texts.slice(0, 1)), batch8Ms: await median(texts),
  rssDeltaMiB: round((process.memoryUsage().rss - rss) / 1048576) });

function workspace([, a, b, kind]) {
  const tabs = [a, b].map((title, i) => ({ title, id: i + 1, groupId: -1,
    url: Array.isArray(kind) ? "https://" + kind[i] : "https://source" + i + ".test/",
    windowId: kind === "window" ? i + 1 : 1,
    incognito: kind === "private" && i === 1, pinned: kind === "pinned" && i === 1 }));
  return { tabs };
}

function measure(rows, plans) {
  let tp = 0, fp = 0, fn = 0;
  const missed = [], incorrect = [];
  rows.forEach(([positive], i) => {
    const paired = plans[i].groups.length > 0;
    if (positive && paired) tp++;
    if (positive && !paired) { fn++; missed.push(i + 1); }
    if (!positive && paired) { fp++; incorrect.push(i + 1); }
  });
  return { tp, fp, fn, precision: round(tp / (tp + fp || 1)), recall: round(tp / (tp + fn || 1)), missed, incorrect };
}

const provider = createProvider((batch) => model.embed(batch));
async function evaluate(rows, limits) {
  const started = ms();
  const plans = [];
  let hits = 0, calls = 0, inputs = 0;
  for (const row of rows) {
    const { plan, evidence } = await planWithEvidence(workspace(row), provider, undefined, limits);
    if (!evidence) throw new Error("Unexpected lexical fallback.");
    for (const item of evidence.values()) {
      hits += item.stats.hits;
      inputs += item.stats.inputs;
      calls += item.stats.calls;
    }
    plans.push(plan);
  }
  return { ...measure(rows, plans), hits, inputs, calls, totalMs: round(ms() - started) };
}
try {
  for (const subject of [0.20, 0.25, 0.30, 0.33, 0.40, 0.45, 0.50]) {
    const { tp, fp, fn } = await evaluate(calibration, { subject, project: 0.30 });
    console.log("calibration", { subject, tp, fp, fn });
  }
  for (const project of [0.20, 0.25, 0.30, 0.35, 0.40]) {
    const { tp, fp, fn } = await evaluate(calibration, { subject: 0.40, project });
    console.log("project calibration", { project, tp, fp, fn });
  }
  console.log("lexical", measure(evaluation, evaluation.map((row) => planAutoGroup(workspace(row)))));
  console.log("semantic", await evaluate(evaluation));
  console.log("repeat", await evaluate(evaluation));
  console.log("check lexical", measure(check, check.map((row) => planAutoGroup(workspace(row)))));
  console.log("check semantic", await evaluate(check));
  const tabs = ["Project Moonbase React dashboard", "Project Moonbase Redis backend",
    "Project Skylight React dashboard", "Project Skylight Redis backend", "Travel plans", "Personal journal"]
    .map((title, i) => ({ id: i + 1, windowId: 1, groupId: -1, title, url: "https://source" + i + ".test/" }));
  const grouped = (plan) => plan.groups.map((group) => group.tabIds);
  const mixed = await planWithEvidence({ tabs }, provider);
  if (!mixed.evidence) throw new Error("Unexpected lexical fallback.");
  console.log("mixed projects", { expected: [[1, 2], [3, 4]],
    lexical: grouped(planAutoGroup({ tabs })), semantic: grouped(mixed.plan) });
  console.log("validation lexical", measure(validation, validation.map((row) => planAutoGroup(workspace(row)))));
  console.log("validation semantic", await evaluate(validation));
} finally {
  await extractor.dispose();
}
