import assert from "node:assert/strict";
import test from "node:test";
import { planWithEvidence } from "../core/autogroup/semantic/planning.js";
import { createProvider } from "../core/autogroup/semantic/provider.js";
import { planSubjectFirst } from "../core/autogroup/representation/planning.js";
import { createViewProvider } from "../core/autogroup/representation/provider.js";
import { extractContext } from "../core/autogroup/context.js";
import { candidates } from "../core/autogroup/semantic/task-context.js";
import { planAutoGroup } from "../core/autogroup/planner.js";

const tabs = titles => titles.map((title,i) => ({ id:i+1, title, url:"https://source"+i+".test/",
  groupId:-1, windowId:1 }));
const provider = (score = 0.7) => ({ prepare: async () => ({
  score: typeof score === "function" ? score : () => score,
}) });
const groups = result => result.plan.groups.map(g => g.tabIds);
const run = (titles, score) => planWithEvidence({ tabs:tabs(titles) }, provider(score));
const regression = ["Linear regression explanation", "Least squares regression example"];
const kubernetes = ["Kubernetes documentation", "Deploying with Kubernetes"];
const caching = ["Redis documentation", "Cache invalidation strategies"];

test("a weak applied title is verified only with a specific reference anchor", async () => {
  assert.deepEqual(planAutoGroup({ tabs:tabs(kubernetes) }).groups, []);
  const result = await run(kubernetes);
  assert.equal(result.plan.groups[0].title, "Kubernetes");
  assert(result.plan.groups[0].members.every(m => m.evidence.includes("verified-reference")));
  assert.deepEqual(groups(await run(kubernetes, 0.2)), []);
  assert.deepEqual(groups(await run([kubernetes[0], "Deploying a sponsor campaign with Kubernetes"], 1)), []);
  assert.equal((await run(caching)).plan.groups[0].title, "Caching");
});

test("unlisted subjects and complementary, disjoint vocabulary can enter via neighbours alone", async () => {
  for (const titles of [regression, ["Neural network explanation", "Backpropagation tutorial"]]) {
    const input = { tabs:tabs(titles) };
    assert.equal(candidates(input.tabs.map(extractContext)).size, 0);
    assert.deepEqual(planAutoGroup(input).groups, []);
    const result = await run(titles);
    assert.deepEqual(groups(result), [[1,2]]);
    assert(result.evidence.get("1/false").retrieved.has("1/2"));
    assert.deepEqual(groups(await run(titles, 0.2)), []);
    const view = createViewProvider(async texts => texts.map((_,i) =>
      Float32Array.from({length:384}, (_,j) => j === 0 ? 1 : Number(j === i))));
    const beta = await planSubjectFirst(input, view, t => ({ status:"ok", page:{
      title:t.title, heading:t.title, headings:[], type:"article" } }));
    assert.deepEqual(groups(beta), [[1,2]]);
  }
});

test("high similarity alone cannot merge generic, unrelated or conflicting titles", async () => {
  for (const titles of [
    ["Kubernetes documentation","Linear regression explanation","Cooking tutorial","Photography guide"],
    ["DOM events","asynchronous programming","browser storage"].map(s => "JavaScript tutorial about "+s),
    ["Redis implementation in Project A","Redis implementation in Project B"],
    ["Redis implementation in Project A.","Redis implementation in Project B."],
    ["Kubernetes deployment","Broad DevOps overview","Linux administration"],
    ["Computer network explanation","Social network tutorial"],
    ["Financial accounting explanation","Management accounting tutorial"],
    ["Getting started","Example"], ["Course introduction","Tutorial examples"],
  ]) assert.deepEqual(groups(await run(titles, 1)), [], titles.join(", "));
});

test("compatible resources and independent domains can share a subject", async () => {
  assert.deepEqual(groups(await run([kubernetes[0],"Kubernetes deployment tutorial",
    "Kubernetes troubleshooting guide"])), [[1,2,3]]);
  const input = tabs(["Kubernetes documentation","Kubernetes","Kubernetes tutorial"]);
  input[0].url = "https://kubernetes.io/docs/";
  input[1].url = "https://github.com/kubernetes/kubernetes";
  input[2].url = "https://academy.test/course";
  assert.deepEqual(groups(await planWithEvidence({ tabs:input }, provider())), [[1,2,3]]);
  assert.deepEqual(groups(await run(["Kubernetes tutorial","Kubernetes deployment failure"])), []);
});

test("semantic strength breaks a bridge tie without chaining incompatible endpoints", async () => {
  const result = await run(["Cache invalidation","Caching performance","Cache expiry"],
    (a,b) => ({ "1/2":0.51, "2/3":0.89, "1/3":0.1 })[a+"/"+b]);
  assert.deepEqual(groups(result), [[2,3]]);
  assert(result.plan.groups[0].members.every(m => m.relationship > 0.9));
});

test("different windows obtain independent pairs, caches and budgets", async () => {
  const input = tabs([...regression,...regression,regression[0]]);
  input.forEach((t,i) => t.windowId = 1 + Math.floor(i/2));
  let calls = 0;
  const p = createProvider(async texts => {
    calls++;
    return texts.map(() => new Float32Array(384).fill(1));
  });
  for (let pass = 0; pass < 2; pass++) {
    const result = await planWithEvidence({ tabs:input }, p);
    assert.deepEqual(groups(result), [[1,2],[3,4]]);
    assert.equal(calls, 2);
  }
});

test("oversized rule buckets use bounded neighbours and reserve capacity for other windows", async () => {
  const input = tabs([...Array.from({ length:100 }, (_,i) => "Caching information "+i), ...regression]);
  input.slice(-2).forEach(t => t.windowId = 2);
  let inputs = 0;
  const result = await planWithEvidence({ tabs:input }, { async prepare(contexts) {
    inputs += contexts.length;
    return { score: () => 0.8 };
  } });
  assert.equal(inputs,48);
  const first = result.evidence.get("1/false");
  assert(first.retrieved.size > 0 && first.retrieved.size <= 46 * 4);
  assert(groups(result).some(g => g.includes(101) && g.includes(102)));
  assert(groups(result).some(g => g.includes(1)));
});

test("private, excluded, sensitive, protected and already grouped pages never enter discovery", async () => {
  const input = tabs([...regression, ...Array(10).fill("Private title")]);
  [{ incognito:true }, { highlighted:true }, { active:true }, { audible:true }, { pinned:true }, { groupId:1 },
    { activity:{ downloading:true } }, { title:"Authentication and caching" },
    { url:"https://private.example/docs" }, { url:"https://site.test/payments/" }]
    .forEach((props,i) => Object.assign(input[i+2],props));
  const seen = [];
  await planWithEvidence({ tabs:input, sites:["private.example"] }, { async prepare(ctx) {
    seen.push(...ctx.map(c => c.id));
    return { score: () => 0.8 };
  } });
  assert.deepEqual(seen,[1,2]);
});

test("explicit site exclusions and multi-selected tabs also survive lexical fallback", async () => {
  const input = tabs(["Redis tutorial","Redis documentation"]);
  for (const p of [provider(), null]) {
    assert.deepEqual(groups(await planWithEvidence({ tabs:input, sites:["source0.test"] },p)), []);
    assert.deepEqual(groups(await planWithEvidence({ tabs:[{ ...input[0],highlighted:true },input[1]] },p)), []);
  }
});
