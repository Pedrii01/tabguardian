import test from "node:test";
import assert from "node:assert/strict";
import { contextGraph } from "../core/autogroup/graph/context-graph.js";
import { analyzeSession } from "../core/autogroup/graph/graph-analysis.js";
import { positiveEdge, relationshipTypes } from "../core/autogroup/graph/relationship-types.js";
import { createProvider } from "../core/autogroup/semantic/provider.js";
import { cosine, normalize, pairScorer } from "../core/autogroup/semantic/similarity.js";
import { snapshotFor } from "../core/autogroup/planner.js";

const tab = (id, title, props) => ({ id, title, url: "https://source" + id + ".test/",
  groupId: -1, windowId: 1, ...props });
const vector = (index = 0) => Float32Array.from({ length: 384 }, (_, i) => Number(i === index));
const same = () => createProvider(async (texts) => texts.map(() => vector()));
const pair = [tab(4, "Redis documentation"), tab(7, "Cache invalidation strategies")];

test("graph filters protected, manually placed and invalid tabs before retrieval", async () => {
  const excluded = [{ pinned: true }, { groupId: 8 }, { discarded: true }, { frozen: true },
    { active: true }, { audible: true }, { activity: { downloading: true } }, { autoDiscardable: false },
    { activity: { uncertainDownload: true } }, { windowType: "popup" }, { pendingUrl: "https://next.test" },
    { url: "chrome://settings" }, { windowId: -1 }, { id: NaN }, { splitViewId: 2 }, { status: "loading" }];
  const tabs = [...pair, ...excluded.map((props, i) => tab(10 + i, "Redis hidden", props)),
    tab(101, "Redis user moved"), tab(102, "Redis corrupted placement"), null];
  const input = { tabs, placements: { 101: "manual", 102: {} }, groups: [{ id: 8, title: "Caching" }] };
  const before = structuredClone(input);
  const { graph, stats } = await analyzeSession(input, same());
  assert.deepEqual([...graph.nodes.keys()], [4, 7]);
  assert.equal(stats.inputs, 2);
  assert.deepEqual(input, before);
  assert.throws(() => snapshotFor(graph), /validated/);
  assert.throws(() => contextGraph({ tabs: [...pair, tab(4, "Duplicate")] }), /Duplicate/);
});

test("canonical typed edges validate endpoints, evidence and confidence before deduplication", () => {
  const graph = contextGraph({ tabs: pair });
  const relation = { types: ["RELATED_CONCEPT"], confidence: "medium",
    evidence: { semantic: 0.7 }, explanation: ["Reciprocal neighbours"] };
  const edge = graph.connect(7, 4, relation);
  assert.deepEqual([edge.source, edge.target], [4, 7]);
  assert.equal(graph.connect(4, 7, relation), edge);
  assert.equal(graph.edges.size, 1);
  assert.equal(graph.adjacency.get(7).get(4), graph.adjacency.get(4).get(7));
  for (const [a, b] of [[4, 4], [4, 9], [null, 4]]) assert.throws(() => graph.connect(a, b, relation));
  for (const bad of [{ types: ["INVENTED"] }, { confidence: 0.95 }, { explanation: [] },
    { evidence: {} }, { evidence: { semantic: NaN } }, { evidence: { semantic: 2 } },
    { evidence: { semantic: 0.8, activityGapMs: -1 } }]) {
    assert.throws(() => graph.connect(4, 7, { ...relation, ...bad }));
  }
  for (const type of relationshipTypes) {
    assert.throws(() => graph.connect(4, 7, { ...relation, types: [type], evidence: { activityGapMs: 0 } }));
  }
});

test("window and privacy isolation extends to topic frequency, retrieval, batches and edges", async () => {
  const tabs = [tab(1, "Orchid gardening"), tab(2, "Orchid gardening", { windowId: 2 }),
    tab(3, "Orchid gardening", { incognito: true })];
  const { graph, stats } = await analyzeSession({ tabs }, same());
  assert.equal(graph.partitions.size, 3);
  assert.equal(stats.calls, 0);
  assert.equal(stats.candidates, 0);
  assert.deepEqual(graph.nodes.get(1).topics, []);
  for (const id of [2, 3]) assert.throws(() => graph.connect(1, id, {}), /endpoints/);
});

test("semantic neighbours recover unrelated vocabulary across domains and different topic IDs", async () => {
  const tabs = [tab(1, "Docker images"), tab(2, "Kubernetes pods"), tab(3, "Redis data types"),
    tab(4, "PostgreSQL indexes"), tab(5, "Guest accommodation"), tab(6, "Hotel booking")];
  const provider = createProvider(async (texts) => texts.map((_, i) => vector(Math.floor(i / 2))));
  const { graph, positive } = await analyzeSession({ tabs }, provider);
  assert.equal(graph.nodes.get(3).topics[0].contextId, "topic:redis");
  assert.equal(graph.nodes.get(4).topics[0].contextId, "topic:postgresql");
  for (const key of ["1/2", "3/4", "5/6"]) {
    const edge = graph.edges.get(key);
    assert(positive.has(key));
    assert.deepEqual(edge.types, ["RELATED_CONCEPT"]);
    assert.equal(edge.evidence.reciprocal, true);
    assert.equal(edge.evidence.lexical, null);
  }
  assert.deepEqual(graph.edges.get("5/6").evidence.retrieval, ["semantic"]);
});

test("comparison pages retain multiple topic hypotheses without merging their neighbours", async () => {
  const tabs = [tab(1, "Redis vs PostgreSQL"), tab(2, "Redis tutorial"), tab(3, "PostgreSQL reference")];
  const { graph, candidates } = await analyzeSession({ tabs });
  assert.deepEqual(graph.nodes.get(1).topics.map((t) => t.contextId), ["topic:redis", "topic:postgresql"]);
  assert.deepEqual([...candidates], ["1/2", "1/3"]);
  assert.equal(graph.adjacency.get(1).size, 2);
  assert.equal(positiveEdge(graph.edges.get("1/3")), false);
  assert.equal(graph.edges.has("2/3"), false);
});

test("explicit projects, tasks and workflows remain separate despite perfect cosine", async () => {
  const tabs = [tab(1, "Project Corvus Redis implementation"), tab(2, "Project Lyra Redis implementation"),
    tab(3, "React tutorial"), tab(4, "React interview questions"), tab(5, "React job listings"),
    tab(6, "Telescope specifications"), tab(7, "Telescope review")];
  const { graph, positive } = await analyzeSession({ tabs }, same());
  for (const key of ["1/2", "3/4", "3/5", "4/5"]) {
    const edge = graph.edges.get(key);
    assert(edge.types.includes("CONTRADICTORY"));
    assert.equal(positive.has(key), false);
    assert(!edge.types.includes("SAME_TASK"));
  }
  assert(graph.edges.get("3/4").types.includes("SAME_TOPIC"));
  assert(graph.edges.get("6/7").types.includes("COMPLEMENTARY_WORKFLOW"));
  assert(!graph.edges.get("6/7").types.includes("SAME_PROJECT"));
});

test("issue identity is scoped to its repository and projects can contain several tasks", async () => {
  const issue = (id, repo, number) => tab(id, "Backend worker", { url: "https://github.com/" + repo + "/atlas/issues/" + number });
  const tabs = [issue(1, "org", 24), issue(2, "org", 24), issue(3, "org", 25), issue(4, "fork", 24)];
  const { graph } = await analyzeSession({ tabs });
  const shared = graph.edges.get("1/2");
  assert(shared.types.includes("SAME_TASK") && shared.types.includes("SAME_PROJECT"));
  assert.equal(shared.evidence.semantic, null);
  assert(shared.types.includes("SAME_BROAD_INTENT"));
  const split = graph.edges.get("1/3");
  assert(split.types.includes("SAME_PROJECT") && !positiveEdge(split));
  assert(!graph.edges.get("1/4").types.includes("SAME_TASK"));
  assert(graph.edges.get("1/4").types.includes("CONTRADICTORY"));
});

test("generic or temporally adjacent tabs alone provide no evidence", async () => {
  const tabs = [tab(1, "Home"), tab(2, "Untitled document"), tab(3, "Dashboard")];
  const { stats } = await analyzeSession({ tabs, tabActivity: { 1: 500, 2: 500, 3: 501 } }, same());
  assert.equal(stats.candidates, 0);
  assert.equal(stats.calls, 0);
  const result = await analyzeSession({ tabs: [tab(1, "Rock climbing"), tab(2, "Contract drafting")],
    tabActivity: { 1: 500, 2: 500 } });
  assert.equal(result.candidates.size, 0);
});

test("activity gaps are optional and never change retrieval, type or confidence", async () => {
  for (const [tabActivity, gap] of [[{}, null], [{ 4: -2, 7: 2 }, null], [{ 4: 1, 7: 1 }, 0],
    [{ 4: 100, 7: 90000100 }, 90000000]]) {
    const { graph } = await analyzeSession({ tabs: pair, tabActivity }, same());
    const edge = graph.edges.get("4/7");
    assert.equal(edge.evidence.activityGapMs, gap);
    assert.deepEqual(edge.types, ["RELATED_CONCEPT"]);
    assert.equal(edge.confidence, "medium");
  }
});

test("weak similarity, missing model output and broad intent never fabricate a positive", async () => {
  const orthogonal = createProvider(async () => [vector(), vector(1)]);
  const weak = await analyzeSession({ tabs: pair }, orthogonal);
  assert.deepEqual(weak.graph.edges.get("4/7").types, ["UNRELATED"]);
  assert.equal(weak.stats.rejected, 1);
  const tabs = [tab(1, "Gardening notes", { url: "https://docs.google.com/document" }),
    tab(2, "Algebra quiz", { url: "https://notion.so/algebra" })];
  const missing = await analyzeSession({ tabs }, createProvider(async () => { throw Error(); }));
  assert.equal(missing.stats.unavailable, 1);
  assert.equal(missing.stats.accepted, 0);
  assert.equal(missing.graph.edges.get("1/2").evidence.semantic, null);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(analyzeSession({ tabs }, same(), { signal: controller.signal }), /abort/i);
});

test("bounded retrieval is deterministic under shuffling, reuse and common-term floods", async () => {
  for (const size of [10, 25, 50, 100]) {
    const provider = same();
    const tabs = Array.from({ length: size }, (_, i) => tab(i, "React tutorial " + i));
    const cold = await analyzeSession({ tabs }, provider);
    const warm = await analyzeSession({ tabs: tabs.toReversed() }, provider);
    assert.deepEqual(cold.graph.edges, warm.graph.edges);
    assert.deepEqual(cold.candidates, warm.candidates);
    assert.equal(cold.stats.inputs, Math.min(48, size));
    assert.equal(warm.stats.hits, cold.stats.inputs);
    assert.equal(warm.stats.calls, 0);
    assert(cold.stats.candidates <= size * 13);
    if (size > 16) assert(cold.stats.candidates <= 48);
    assert.equal(cold.stats.candidates, cold.stats.accepted + cold.stats.rejected);
  }
});

test("per-session normalization exactly preserves existing cosine scores", () => {
  const values = new Map(Array.from({ length: 9 }, (_, i) => [i,
    normalize(Float32Array.from({ length: 384 }, (_, j) => Math.sin(i * j + 1)))]));
  const score = pairScorer(values);
  for (const [a, left] of values) for (const [b, right] of values) {
    assert.equal(score(a, b), cosine(left, right));
  }
  assert.throws(() => score(0, 10), /Invalid/);
});
