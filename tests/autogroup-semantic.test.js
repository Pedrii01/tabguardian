import assert from "node:assert/strict";
import test from "node:test";
import { createMockChrome } from "../preview/mock-chrome.js";
import { createStorage } from "../core/storage.js";
import { extractContext } from "../core/autogroup/context.js";
import { planAutoGroup, snapshotFor } from "../core/autogroup/planner.js";
import { executePlan } from "../core/autogroup/executor.js";
import { createModel } from "../core/autogroup/semantic/model.js";
import { embeddingText } from "../core/autogroup/semantic/embeddings.js";
import { cosine, normalize } from "../core/autogroup/semantic/similarity.js";
import { createProvider } from "../core/autogroup/semantic/provider.js";
import { candidates, taskContext } from "../core/autogroup/semantic/task-context.js";
import { relationship } from "../core/autogroup/semantic/task-clustering.js";
import { planWithEvidence } from "../core/autogroup/semantic/planning.js";
import { browserPlanner } from "../core/autogroup/semantic/browser.js";

const tab = (id, title, props = {}) => ({ id, title, groupId: -1, windowId: 1,
  url: "https://source" + id + ".test/", ...props });
const vector = (x = 1, y = 0) => Float32Array.from([x, y, ...Array(382).fill(0)]);
const same = async (texts) => texts.map(() => vector());
const pair = [tab(1, "Redis documentation"), tab(2, "Cache invalidation strategies")];

test("cosine validates shape, zero vectors, finite values and direction", () => {
  assert.equal(cosine(vector(), vector(5)), 1);
  assert.equal(cosine(vector(), vector(-1)), -1);
  assert.equal(cosine(vector(), vector(0, 1)), 0);
  for (const value of [[], null, vector(0), vector(Infinity), vector(NaN)]) assert.throws(() => normalize(value));
});

test("initialisation is lazy, shared, retryable and validates model tensors", async () => {
  let loads = 0;
  const model = createModel(async () => {
    if (++loads === 1) throw new Error("missing model");
    return () => ({ dims: [1, 3], data: vector() });
  });
  assert.equal(model.state, "idle");
  await assert.rejects(model.embed([" "]));
  assert.equal(loads, 0);
  const first = model.initialize();
  assert.equal(first, model.initialize());
  assert.equal(model.state, "loading");
  await assert.rejects(first);
  assert.equal(model.state, "failed");
  await assert.rejects(model.embed(["sample"]), /shape/);
  assert.equal(model.state, "ready");
  assert.equal(loads, 2);
});

test("metadata excludes query, fragment, owner, opaque video ID and is bounded", () => {
  for (const url of ["https://github.com/privateowner/starforge?q=secret#private",
    "https://youtube.com/watch?v=secret", "https://youtu.be/secret"]) {
    const text = embeddingText(extractContext(tab(1, "Redis guide " + "long ".repeat(80), { url })));
    assert.doesNotMatch(text, /private|secret/);
    assert(text.length <= 240);
  }
});

test("exact-input LRU invalidates title and path, evicts old records and never caches private inputs", async () => {
  const provider = createProvider(same, 1);
  const get = async (title, props) => (await provider.prepare([extractContext(tab(1, title, props))])).stats.hits;
  assert.equal(await get("Redis"), 0);
  assert.equal(await get("Redis"), 1);
  assert.equal(await get("Redis caching"), 0);
  assert.equal(await get("Redis"), 0);
  assert.equal(await get("Redis", { url: "https://example.org/replication" }), 0);
  assert.equal(await get("Redis", { incognito: true }), 0);
  assert.equal(await get("Redis", { incognito: true }), 0);
});

test("batching deduplicates inputs, prevents concurrent inference and discards cancelled results", async () => {
  const batches = [];
  const provider = createProvider(async (texts) => {
    batches.push(texts.length);
    return same(texts);
  });
  const inputs = Array.from({ length: 10 }, (_, i) => extractContext(tab(i, "Topic " + (i % 9))));
  const job = provider.prepare(inputs);
  assert.equal(await provider.prepare(inputs), null);
  assert.deepEqual((await job).stats, { calls: 2, inputs: 10, hits: 0 });
  assert.deepEqual(batches, [8, 1]);
  const abort = new AbortController();
  const pending = provider.prepare([extractContext(tab(11, "Different"))], abort.signal);
  abort.abort();
  assert.equal(await pending, null);
  assert.equal((await provider.prepare([extractContext(tab(11, "Different"))])).stats.calls, 1);
});

test("protected, manual, mixed-window and low-information tabs never trigger model work", async () => {
  const provider = createProvider(async () => assert.fail("unexpected inference"));
  for (const props of [{ pinned: true }, { groupId: 1 }, { active: true }, { audible: true }, { discarded: true },
    { activity: { downloading: true } }, { activity: { uncertainDownload: true } }, { windowId: 2 },
    { incognito: true }, { url: "chrome://settings" }, { title: "Home" }, { title: "Redis vs PostgreSQL" }]) {
    const input = { tabs: [pair[0], { ...pair[1], ...props }] };
    const result = await planWithEvidence(input, provider);
    assert.equal(result.evidence.size, 0);
    assert.deepEqual(result.plan, planAutoGroup(input));
  }
  assert.equal((await planWithEvidence({ tabs: pair, placements: { 1: "manual" } }, provider)).evidence.size, 0);
  assert.equal(candidates(Array.from({ length: 50 }, (_, i) =>
    extractContext(tab(i, "Caching information " + i)))).size, 0);
});

test("cross-domain evidence flows through validated planner snapshots, ownership and stale checks", async () => {
  const input = { tabs: pair };
  assert.equal(planAutoGroup(input).groups.length, 0);
  const provider = createProvider(same);
  const { plan } = await planWithEvidence(input, provider);
  assert.deepEqual(plan.groups.map((g) => [g.title, g.tabIds]), [["Caching", [1, 2]]]);
  assert(snapshotFor(plan)[1]);
  assert.doesNotMatch(JSON.stringify(plan), /source1|vector/);
  for (const title of ["Redis", "Caching"]) {
    const groups = [{ windowId: 1, id: 10, title }];
    assert.equal((await planWithEvidence({ ...input, groups }, provider)).plan.groups.length, 0);
  }
  for (const changed of [{ active: true }, { audible: true }, { url: "https://new.test/" }]) {
    const api = createMockChrome({ tabs: [pair[0], { ...pair[1], ...changed }], groups: [], settings: {} });
    const result = await executePlan(api, createStorage(api), plan, {});
    assert.equal(result.failures[0].reason, "stale");
    assert.deepEqual(await api.tabGroups.query({}), []);
  }
});

test("project evidence connects complementary roles and separates two projects in one window", async () => {
  const tabs = ["Project Moonbase React dashboard", "Project Moonbase Redis backend",
    "Project Skylight React dashboard", "Project Skylight Redis backend"].map((title, i) => tab(i, title));
  const provider = createProvider(same);
  const { plan } = await planWithEvidence({ tabs }, provider);
  assert.deepEqual(plan.groups.map((group) => group.tabIds), [[0, 1], [2, 3]]);
  assert.deepEqual((await planWithEvidence({ tabs: tabs.reverse() }, provider)).plan, plan);
});

test("high cosine cannot override unrelated tasks, job pages, or conflicting projects", () => {
  const page = (title) => taskContext(extractContext(tab(1, title)));
  const match = (a, b, score = 1) => relationship(page(a), page(b), score);
  assert.equal(match("Redis guide", "React dashboard").quality, "ambiguous");
  assert.equal(match("React tutorial", "React interview").reason, "different-workflow");
  assert.equal(match("Project Moonbase API", "Project Skylight API").reason, "different-project");
  assert.equal(match("Database indexes", "SQL query optimisation", 0.35).quality, "ambiguous");
  assert.equal(match("Redis guide", "Cache strategies", 0.6).quality, "probable");
  assert.equal(match("Project Moonbase API", "Project Moonbase frontend").quality, "strong");
  assert.equal(match("Redis guide", "Cache strategies", -0.1).quality, "unrelated");
});

test("workflow conflicts apply to known topics beyond the cross-topic dictionary", async () => {
  const provider = createProvider(same);
  const tabs = [tab(1, "TypeScript jobs"), tab(2, "TypeScript reference")];
  const { plan, evidence } = await planWithEvidence({ tabs }, provider);
  assert.equal(evidence.get("1/false").stats.calls, 0);
  assert.equal(plan.groups.length, 0);
  assert.equal(plan.skipped[0].reason, "different-workflow");
  tabs[0].title = "TypeScript tutorial";
  const ordinary = await planWithEvidence({ tabs }, provider);
  assert.equal(ordinary.evidence.size, 0);
  assert.deepEqual(ordinary.plan, planAutoGroup({ tabs }));
});

test("semantic bridges cannot bypass all-pairs checks or claim two subjects", async () => {
  const tabs = [tab(1, "Cache invalidation"), tab(2, "Caching performance"), tab(3, "Cache expiry")];
  const provider = createProvider(async () => [vector(), vector(1, 1), vector(0, 1)]);
  const { plan } = await planWithEvidence({ tabs }, provider);
  assert.deepEqual(plan.groups.map((group) => group.tabIds), [[1, 2]]);
  // Authentication is privacy-filtered before retrieval. Use two eligible families.
  const bridge = [tab(1, "Photography"), tab(2, "Photography and caching"), tab(3, "Cache performance")];
  const result = await planWithEvidence({ tabs: bridge }, createProvider(same));
  assert.equal(result.plan.groups.length, 0);
  assert(result.plan.skipped.some((s) => s.tabId === 2 && s.reason === "ambiguous"));
});

test("missing runtime or invalid vectors degrade to exactly the lexical plan", async () => {
  const input = { tabs: [...pair, tab(3, "Redis replication")] };
  for (const infer of [async () => { throw new Error("offline"); }, async () => [], async (texts) => texts.map(() => vector(NaN))]) {
    const fallback = await planWithEvidence(input, createProvider(infer));
    assert(fallback.fallback);
    assert.deepEqual(fallback.plan, planAutoGroup(input));
  }
});

test("ambiguous terminology needs a shared technical sense and repositories retain their own identity", async () => {
  const provider = createProvider(same);
  const unrelated = [tab(1, "JavaScript garbage collection"), tab(2, "Garbage collection schedule")];
  assert.equal(candidates(unrelated.map(extractContext)).size, 0);
  const tabs = [tab(1, "Backend integration", { url: "https://github.com/org/atlas/issues/8" }),
    tab(2, "CI configuration", { url: "https://github.com/org/atlas/actions" })];
  const { evidence } = await planWithEvidence({ tabs }, provider);
  const edge = evidence.get("1/false").edges.get("1/2");
  assert.equal(edge.reason, "same-repository");
  assert.equal(edge.quality, "strong");
});

test("packaged planner rejects spoofed ports, bounds a stalled worker and retries on the next run", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.equal(browserPlanner({}), null);
  let connect, count = 0, closed = 0, posted = 0;
  const runtime = {
    id: "local", getURL: (path) => "chrome-extension://local/" + path,
    getManifest: () => ({ permissions: ["offscreen"] }), getContexts: async () => [],
    onConnect: {
      addListener(fn) { connect = fn; },
      removeListener(fn) { if (connect === fn) connect = null; },
    },
  };
  const planner = browserPlanner({ runtime, downloads: { search: async () => [] },
    offscreen: {
      async createDocument({ url }) {
        count++;
        let receive;
        const port = { name: "local-embeddings", disconnect() {},
          onMessage: { addListener(fn) { receive = fn; }, removeListener() {} },
          onDisconnect: { addListener() {}, removeListener() {} },
          postMessage(texts) { posted++; receive(texts.map(() => vector())); } };
        for (const sender of [{ id: "local", url: runtime.getURL("popup/popup.html") },
          { id: "other", url: runtime.getURL(url) }, { id: "local", url: runtime.getURL(url), tab: {} }]) {
          connect({ ...port, sender });
        }
        if (count > 1) connect({ ...port, sender: { id: "local", url: runtime.getURL(url) } });
      },
      async closeDocument() { closed++; },
    } });
  const stalled = planner({ tabs: pair });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(posted, 0);
  t.mock.timers.tick(4000);
  assert.equal(await stalled, null);
  assert.equal(connect, null);
  assert.equal((await planner({ tabs: pair })).plan.groups[0].title, "Caching");
  assert.equal((await planner({ tabs: pair })).plan.groups[0].title, "Caching");
  assert.equal(posted, 1);
  assert.equal(closed, 2);
  assert.equal(connect, null);
});
