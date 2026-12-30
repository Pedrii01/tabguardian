import test from "node:test";
import assert from "node:assert/strict";
import { createMockChrome } from "../preview/mock-chrome.js";
import { createStorage } from "../core/storage.js";
import { observeGroups, withGroupLock } from "../core/groups.js";
import { extractContext } from "../core/autogroup/context.js";
import { executePlan } from "../core/autogroup/executor.js";
import { planAutoGroup } from "../core/autogroup/planner.js";
import { embeddingText } from "../core/autogroup/semantic/embeddings.js";
import { planWithEvidence } from "../core/autogroup/semantic/planning.js";
import { createProvider } from "../core/autogroup/semantic/provider.js";
import { undoLast } from "../core/autogroup/undo.js";

const tab = (id, title, url) => ({ id, title, url, windowId: 1, groupId: -1 });
const docs = tab(1, "Docs", "https://redis.io/docs/latest/");
const intro = tab(2, "Introduction - Redis Documentation",
  "https://redis-doc-test.readthedocs.io/en/latest/topics/introduction/");
const guide = tab(2, "A practical guide to Redis", "https://third.test/docs/");
const section = tab(3, "Replication | Redis Documentation", "https://other.test/docs/replication");

function model(agree = true) {
  const batches = [];
  const provider = createProvider(async (texts) => {
    batches.push(texts.length);
    return texts.map((_, i) => Float32Array.from({ length: 384 }, (_, j) => Number(j === (agree ? 0 : i))));
  });
  return { provider, batches };
}

function redis(plan) {
  assert.deepEqual(plan.groups.map(({ title, contextId, tabIds }) => [title, contextId, tabIds]),
    [["Redis", "topic:redis", [1, 2]]]);
}

test("Redis Docs and Read the Docs form Redis without invoking MiniLM", async () => {
  const input = { tabs: [docs, intro] };
  const { provider, batches } = model();
  redis(planAutoGroup(input));
  redis((await planWithEvidence(input, provider)).plan);
  assert.deepEqual(batches, []);
});

test("specific documentation headings work across official and independent domains", () => {
  for (const [host, title, name] of [
    ["postgresql.org", "Overview | PostgreSQL Documentation", "PostgreSQL"],
    ["react.dev", "Getting Started — React Documentation", "React"],
    ["kubernetes.io", "Guide to Kubernetes", "Kubernetes"],
    ["redis.io", "Redis Developer Guide", "Redis"],
  ]) {
    const tabs = [tab(1, "Docs", "https://" + host + "/docs/"), { ...intro, title }];
    assert.deepEqual(planAutoGroup({ tabs }).groups.map((g) => g.title), [name]);
  }
  redis(planAutoGroup({ tabs: [tab(1, "Redis Developer Guide", "https://learn.test/start"), intro] }));
});

test("weak references need model agreement and retain the original entity", async () => {
  for (const other of [guide, { ...section, id: 2 }]) {
    const input = { tabs: [docs, other] };
    assert.deepEqual(planAutoGroup(input).groups, []);
    const { provider, batches } = model();
    const { plan } = await planWithEvidence(input, provider);
    redis(plan);
    assert(plan.groups[0].members.every((m) => m.evidence.includes("verified-reference")));
    redis((await planWithEvidence(input, provider)).plan);
    assert.deepEqual(batches, [2]);
    assert.deepEqual((await planWithEvidence(input, model(false).provider)).plan.groups, []);
  }
});

test("identical enriched inputs, incidental mentions and conflicting projects cannot verify Redis", async () => {
  const left = tab(1, "Conference supported by Redis", "https://concert.test/");
  const right = tab(2, left.title, "https://wildlife.test/");
  assert.equal(embeddingText(extractContext(left)), embeddingText(extractContext(right)));
  for (const tabs of [
    [{ ...left, title: "Redis careers" }, intro],
    [{ ...left, title: "Redis sponsorship" }, intro],
    [left, right], [left, { ...right, title: "Festival presented by Redis" }],
    [docs, { ...section, title: "Project Mars | Redis Documentation" }],
    [docs, { ...section, title: "Sponsored | Redis Documentation" }],
    [{ ...left, title: "Project Alpha Redis integration" }, { ...right, title: "Project Bravo Redis integration" }],
  ]) {
    const { provider, batches } = model();
    assert.deepEqual(planAutoGroup({ tabs }).groups, []);
    assert.deepEqual((await planWithEvidence({ tabs }, provider)).plan.groups, []);
    assert.deepEqual(batches, []);
  }
});

test("reference checks respect manual placements, activity, ownership and window boundaries", async () => {
  for (const other of [intro, guide]) {
    const { provider, batches } = model();
    for (const props of [{ active: true }, { pinned: true }, { audible: true }, { autoDiscardable: false },
      { activity: { downloading: true } }, { activity: { uncertainDownload: true } },
      { windowId: 2 }, { incognito: true }, { groupId: 9 }]) {
      const tabs = [{ ...docs, ...props }, other];
      assert.deepEqual((await planWithEvidence({ tabs }, provider)).plan.groups, [], JSON.stringify(props));
    }
    for (const extra of [{ placements: { 2: "manual" } }, { groups: [{ id: 9, windowId: 1, title: "Redis" }] }]) {
      assert.deepEqual((await planWithEvidence({ tabs: [docs, other], ...extra }, provider)).plan.groups, []);
    }
    assert.deepEqual(batches, []);
  }
});

test("two verified edges cannot bridge two unanchored sections", async () => {
  const { plan, evidence } = await planWithEvidence({ tabs: [docs, guide, section] }, model().provider);
  const edges = evidence.get("1/false").edges;
  assert.equal(edges.get("1/2").reason, "verified-reference");
  assert.equal(edges.get("1/3").reason, "verified-reference");
  assert(!edges.has("2/3"));
  redis(plan);
});

test("both reference paths recheck activity before execution and support ordinary undo", async () => {
  for (const other of [intro, guide]) {
    const tabs = [docs, other];
    const { plan } = await planWithEvidence({ tabs }, model().provider);
    for (const active of [true, false]) {
      const api = createMockChrome({ tabs: [{ ...docs, active }, other], groups: [], settings: {} });
      const store = createStorage(api);
      observeGroups(api, store);
      const journal = {};
      await withGroupLock(() => executePlan(api, store, plan, journal));
      assert.deepEqual((await api.tabGroups.query({})).map((g) => g.title), active ? [] : ["Redis"]);
      if (!active) {
        assert.equal((await withGroupLock(() => undoLast(api, store, journal))).status, "undone");
        assert.deepEqual(await api.tabGroups.query({}), []);
        assert.deepEqual((await api.tabs.query({})).map((t) => t.groupId), [-1, -1]);
      }
    }
  }
});
