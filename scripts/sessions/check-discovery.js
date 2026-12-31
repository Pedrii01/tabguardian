// Development scenarios. Use real local inference without requiring model
// assets in the standalone unit test suite.
import assert from "node:assert/strict";
import * as runtime from "@huggingface/transformers";
import { createModel, localPipeline } from "../../core/autogroup/semantic/model.js";
import { planWithEvidence } from "../../core/autogroup/semantic/planning.js";
import { createProvider } from "../../core/autogroup/semantic/provider.js";
import { planSubjectFirst } from "../../core/autogroup/representation/planning.js";
import { createViewProvider } from "../../core/autogroup/representation/provider.js";

const positives = [
  ["Kubernetes documentation", "Deploying with Kubernetes"],
  ["Linear regression explanation", "Least squares regression example"],
  ["Redis documentation", "Cache invalidation strategies"],
  ["Neural network explanation", "Backpropagation tutorial"],
  ["Docker documentation", "Container deployment tutorial"],
  ["Bayesian inference explanation", "Bayesian posterior example"],
  ...["Thermodynamics","Organic chemistry","Financial accounting","Distributed systems",
    "Compiler design","Operating systems"].map(s => [s+" explanation", s+" worked example"]),
];
const negatives = [
  ["Computer network explanation", "Social network tutorial"],
  ["Organic chemistry explanation", "Physical chemistry tutorial"],
  ["Financial accounting explanation", "Management accounting tutorial"],
  ["Kubernetes documentation","Linear regression explanation","Cooking tutorial","Photography guide"],
];
const model = createModel(() => localPipeline(runtime, process.cwd()+"/build/models/"));
const pipeline = await model.initialize();
try {
  for (const titles of [...positives,...negatives]) {
    const tabs = titles.map((title,i) => ({ id:i+1, title, url:"https://site"+i+".test/", windowId:1, groupId:-1 }));
    const standard = await planWithEvidence({tabs},createProvider(model.embed));
    const beta = await planSubjectFirst({tabs},createViewProvider(model.embed), t => ({
      status:"ok", page:{ title:t.title, heading:t.title, type:"article", headings:[] },
    }));
    console.log(titles[0], standard.plan.groups.map(g=>g.title), beta.plan.groups.map(g=>g.title));
    assert(!standard.fallback);
    for (const result of [standard,beta]) {
      assert.equal(result.plan.groups.length, positives.includes(titles) ? 1 : 0, titles.join(" / "));
    }
  }
} finally {
  await pipeline.dispose();
}
