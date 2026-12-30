import assert from "node:assert/strict";
import test from "node:test";
import { analyzeSession } from "../core/autogroup/graph/graph-analysis.js";
import { conceptEdge, positiveEdge } from "../core/autogroup/graph/relationship-types.js";
import { semanticPairs } from "../core/autogroup/graph/discovery.js";
import { createProvider } from "../core/autogroup/semantic/provider.js";
import { development } from "../scripts/sessions/quality-fixtures.js";

const tab = (id,title,url = "https://source" + id + ".test/") => ({id,title,url,windowId:1,groupId:-1});
const identical = () => createProvider(async texts => texts.map(() => new Float32Array(384).fill(1)));
const inspect = tabs => analyzeSession({tabs}, identical());

test("reference to one technology cannot connect two competing project scopes", async () => {
  const tabs = [tab(1,"Project Delta: Redis deployment"),tab(2,"Redis guide"),tab(3,"Project Omega: Redis integration")];
  for (const input of [tabs,tabs.toReversed()]) {
    const {graph,positive,candidates} = await inspect(input);
    assert.equal(candidates.size,3);
    assert.equal(positive.size,0);
    for (const key of ["1/2","2/3"]) {
      const edge = graph.edges.get(key);
      assert(conceptEdge(edge));
      assert.equal(edge.evidence.taskCaution,"ambiguous-project-bridge");
      assert(!edge.types.includes("SAME_PROJECT"));
      assert.equal(positiveEdge(edge),false);
    }
    assert(graph.edges.get("1/3").types.includes("CONTRADICTORY"));
  }
});

test("shared project and a different task remain separate facts with or without inference", async () => {
  for (const provider of [undefined, identical()]) {
    const {graph, positive} = await analyzeSession(development[0].input,provider);
    assert(positive.has("1/2"));
    assert(!positive.has("1/4"));
    const art = graph.edges.get("1/3");
    assert(art.types.includes("SAME_PROJECT"));
    assert(!art.types.includes("SAME_TASK"));
    assert.equal(art.evidence.taskCaution,"project-only");
    assert(!positive.has("1/3"));
  }
});

test("one shared term without reciprocal or workflow evidence retains a concept only", async () => {
  const {graph,positive} = await inspect([tab(1,"Canyon river"),tab(2,"Canyon trek"),tab(3,"Canyon painting")]);
  const edge = graph.edges.get("2/3");
  assert.equal(edge.evidence.reciprocal,null);
  assert.equal(edge.evidence.taskCaution,"single-term");
  assert(!positive.has("2/3"));
  assert.strictEqual(graph.adjacency.get(2).get(3),graph.adjacency.get(3).get(2));
  assert.strictEqual(graph.adjacency.get(1).get(3).evidence.reciprocal,false);
});

test("nearest neighbours use score then ID, and one nomination cannot establish reciprocity", () => {
  const pool = [3,2,1].map(id => ({id}));
  const pairs = new Map();
  semanticPairs(pairs,pool,{score:(a,b) => a+b===3 ? 0.1 : 0.9},1);
  assert.deepEqual([...pairs.keys()].sort(),["1/3","2/3"]);
  assert.equal(pairs.get("1/3").reciprocal,true);
  assert.equal(pairs.get("2/3").reciprocal,false);
});

test("even mutual perfect neighbours do not reverse ordinary-word exclusions or career boundaries", async () => {
  for (const [title,other,reason] of [
    ["Python habitat","Python generators","ambiguous-entity"],
    ["React to injury","React components","ambiguous-entity"],
    ["PostgreSQL indexing","Postgres salary trends","different-career-workflow"],
    ["JavaScript closures","JavaScript interview practice","different-career-workflow"],
  ]) {
    const {graph,positive} = await inspect([tab(1,title),tab(2,other)]);
    const edge = graph.edges.get("1/2");
    assert.equal(edge.evidence.reciprocal,true);
    assert.equal(edge.evidence.taskCaution,reason);
    assert(!positive.size);
  }
});

test("generic project descriptions never establish identity, even under perfect similarity",async () => {
  const {graph} = await inspect([tab(1,"Project Management Guide"),tab(2,"Project Management Dashboard")]);
  for (const node of graph.nodes.values()) assert.deepEqual(node.projects,{});
  for (const edge of graph.edges.values()) assert(!edge.types.includes("SAME_PROJECT"));
});

test("a scoped task outranks a career keyword, but never an explicit contradiction", async () => {
  const issue = "https://github.com/team/tools/issues/14";
  const {graph,positive} = await inspect([tab(1,"Job runner stalls",issue),tab(2,"Repair queue",issue+"#note"),
    tab(3,"Job runner stalls","https://github.com/other/tools/issues/14")]);
  assert(positive.has("1/2"));
  assert(graph.edges.get("1/2").types.includes("SAME_TASK"));
  assert(!positive.has("1/3"));
  assert(!positive.has("2/3"));
});

test("a lone reference stays eligible without inheriting project identity", async () => {
  const {graph,positive} = await inspect([tab(1,"Project Delta: Redis deployment"),tab(2,"Redis guide")]);
  assert(positive.has("1/2"));
  assert.deepEqual(graph.nodes.get(2).projects,{});
  assert(!graph.edges.get("1/2").types.includes("SAME_TASK"));
});

test("synthetic splits have distinct sessions, local probes and valid targets", async () => {
  const seen = new Set(), pages = new Set();
  const {calibration} = await import("../scripts/sessions/quality-fixtures.js");
  const {default:fresh} = await import("../scripts/sessions/fresh.js");
  for (const split of [development,calibration,fresh]) {
    const examples = new Set();
    for (const sample of split) {
      assert(!seen.has(sample.id));
      seen.add(sample.id);
      const {tabs} = sample.input;
      assert.equal(tabs.length,sample.snapshots.length);
      assert(sample.truth.length);
      for (const tab of tabs) {
        const page = JSON.stringify([tab.url,tab.title]);
        assert(!pages.has(page));
        examples.add(page);
        assert(!("probes" in tab || "task" in tab || "project" in tab));
      }
      for (const [key,,expected] of sample.probes) {
        const [a,b] = key.split("/").map(Number);
        assert(a>0 && a<b && b<=tabs.length);
        assert.equal(typeof expected,"boolean");
      }
    }
    for (const page of examples) pages.add(page);
  }
});
