import assert from "node:assert/strict";
import test from "node:test";
import { createMockChrome } from "../preview/mock-chrome.js";
import { createStorage } from "../core/storage.js";
import { createAutoGroup } from "../core/autogroup/engine.js";
import { extractContext, projectConflict } from "../core/autogroup/context.js";
import { analyzeSession } from "../core/autogroup/graph/graph-analysis.js";
import { planAutoGroup } from "../core/autogroup/planner.js";
import { planWithEvidence } from "../core/autogroup/semantic/planning.js";
import { createProvider } from "../core/autogroup/semantic/provider.js";
import { conflicts, control } from "../scripts/sessions/project-boundaries.js";
import { evaluate } from "../scripts/sessions/metrics.js";

const identical = () => createProvider(async texts => texts.map(() => new Float32Array(384).fill(1)));
const original = conflicts[0].input;

// Force provider work even for conflicts outside semantic retrieval. A late
// failure in another window must not drop an earlier window's constraints.
function workspace(sample) {
  const extra = ["Cache invalidation", "Redis guide"].map((title, i) => ({
    title, url: "https://aux.test/", groupId: -1, id: 100 + i, windowId: 2,
  }));
  return { tabs: [...sample.input.tabs, ...extra] };
}

test("project boundaries hold across topic, task and intent passes with or without inference", async () => {
  for (const mode of ["lexical", "semantic", "missing", "null", "throw", "aborted"]) {
    const records = [];
    for (const sample of [...conflicts, control]) {
      const input = workspace(sample);
      const provider = {
        semantic: identical(),
        null: { prepare: async () => null },
        throw: { prepare: async () => { throw new Error("unavailable"); } },
        aborted: identical(),
      }[mode];
      const result = mode === "lexical" ? { plan: planAutoGroup(input) } :
        await planWithEvidence(input, provider, mode === "aborted" ? AbortSignal.abort() : undefined);
      assert.equal(Boolean(result.fallback), !["lexical", "semantic"].includes(mode), mode);
      const groups = result.plan.groups.filter(g => g.windowId === 1).map(g => g.tabIds);
      records.push({ sample, groups, candidates: new Set() });
    }
    const metrics = evaluate(records);
    assert.equal(metrics.crossProjectPairs, 0, mode);
    assert.equal(metrics.pairwise.fp, 0, mode);
    assert.equal(metrics.pairwise.tp, 1, mode);
  }
});

test("the third candidate triggers inference and cancellation discards late vectors safely", async () => {
  const controller = new AbortController();
  let count = 0;
  const result = await planWithEvidence(original, {
    async prepare(contexts) {
      count++;
      assert.equal(contexts.length, 3);
      controller.abort();
      return { score: () => 1 };
    },
  }, controller.signal);
  assert.equal(count, 1);
  assert(result.fallback);
  assert.deepEqual(result.plan.groups, []);
  for (const broken of [{ prepare: async () => ({}) }, createProvider(async () => [])]) {
    const failed = await planWithEvidence(original, broken);
    assert(failed.fallback);
    assert.deepEqual(failed.plan.groups, []);
  }
});

test("missing identities cannot create a conflict, a project match or a transitive bridge", async () => {
  const [a, b] = original.tabs;
  const neutral = { ...a, id: 3, url: "https://public.test/" };
  assert(!projectConflict(extractContext(a), extractContext(neutral)));
  const { evidence } = await planWithEvidence({ tabs: [a, neutral] }, identical());
  assert.equal(evidence.get("1/false").edges.get("1/3").reason, "shared-subject");
  assert.deepEqual(planAutoGroup({ tabs: [a, neutral] }).groups[0].tabIds, [1, 3]);
  assert.deepEqual(planAutoGroup({ tabs: [a, neutral, b] }).groups, []);
  // Neither repository is a semantic candidate. A neutral dashboard still
  // cannot bridge the two, even with an artificially permissive scorer.
  const dashboards = conflicts.find(sample => sample.id === "development-intent").input.tabs;
  const plan = planAutoGroup({ tabs: [...dashboards, { ...neutral, title: "Pulls", url: "https://github.com/pulls" }] }, {
    similarity: { score: () => 1 }, limits: { intentRelationship: 0 },
  });
  assert.deepEqual(plan.groups.map(g => g.tabIds), [[1, 3]]);
  const unknown = { ...neutral, title: "Overview" };
  assert.deepEqual(planAutoGroup({ tabs: [unknown, { ...unknown, id: 4 }] }).groups, []);
});

test("fallback preserves deterministic workflow exclusions without inventing project IDs", async () => {
  const input = { tabs: ["TypeScript jobs", "TypeScript reference"].map((title, id) => ({
    title, id, windowId: 1, groupId: -1, url: "https://example.test/",
  })) };
  const normal = await planWithEvidence(input, identical());
  assert.equal(normal.plan.skipped[0].reason, "different-workflow");
  assert.deepEqual(planAutoGroup(input), normal.plan);
  assert.deepEqual((await planWithEvidence(input, null)).plan, normal.plan);
});

test("a common topic above the retrieval list limit still respects project identities", async () => {
  const tabs = Array.from({ length: 17 }, (_, id) => ({
    ...original.tabs[0], id, url: "https://github.com/owner" + id + "/redis",
  }));
  const result = await planWithEvidence({ tabs }, identical());
  assert.equal(result.evidence.size, 0);
  assert.deepEqual(result.plan.groups, []);
});

test("real engine fallback on absent offscreen support, activity failure and deadline never executes a conflicting group", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const mode of ["absent", "failed", "deadline"]) {
    const api = createMockChrome({ ...original, groups: [], settings: {} });
    let reads = 0;
    if (mode !== "absent") {
      api.runtime = { getManifest: () => ({ permissions: ["offscreen"] }),
        getURL: path => "chrome-extension://local/" + path, onConnect: { removeListener() {} } };
      api.offscreen = {};
      api.downloads.search = async () => {
        reads++;
        if (mode === "failed") throw new Error("activity unavailable");
        return new Promise(() => {});
      };
    }
    const group = t.mock.method(api.tabs, "group");
    const engine = createAutoGroup(api, createStorage(api));
    assert.deepEqual((await engine.plan()).groups, []);
    const pending = engine.run();
    await new Promise(resolve => setImmediate(resolve));
    if (mode === "deadline") t.mock.timers.tick(4000);
    const result = await pending;
    assert.equal(reads, mode === "absent" ? 0 : 1);
    assert.equal(result.status, "unchanged");
    assert.equal(result.skipped.length, 3);
    assert.equal(group.mock.callCount(), 0);
    assert.deepEqual(await api.tabGroups.query({}), []);
  }
});

test("explicit labels and implementation titles identify projects without inferring names from ordinary phrases", () => {
  const page = title => extractContext({ title, url: "https://notes.test/" });
  for (const [title, expected] of [
    ["Project Falcon Redis deployment", "falcon"],
    ["Project Lyra Redis implementation", "lyra"],
    ["Project Moonbase API", "moonbase"],
    ["Project Moonbase frontend", "moonbase"],
    ["Project Orion — Release notes", "orion"],
    ["Project Orion: Dashboard", "orion"],
  ]) assert.equal(page(title).namedProject, expected, title);

  for (const title of [
    "Project Management Dashboard", "Project Management Guide", "Project Redis Dashboard",
    "Project Management API", "Project Planning Tools", "Project Docker deployment",
    "Project Alpha vs Beta", "Project North-Star API", "Project North Star API",
    "Project Mars | Redis Documentation", "Project Falcon", "Project overview", "Dashboard", "",
  ]) {
    const ctx = page(title);
    assert.equal(ctx.namedProject, undefined, title);
    assert.equal(ctx.project, null);
    assert(!projectConflict(ctx, page("Project Moonbase API")), title);
  }
});

test("only an independent exact path segment corroborates an ambiguous project label", () => {
  const name = (path, title = "Project Northwind milestones") =>
    extractContext({ title, url: "https://" + path }).namedProject;
  assert.equal(name("notes.test/projects/Northwind/roadmap"), "northwind");
  assert.equal(name("notes.test/northwind-archive"), undefined);
  assert.equal(name("notes.test/?project=northwind"), undefined);
  assert.equal(name("github.com/northwind/other"), undefined);
  assert.equal(name("notes.test/management", "Project Management Guide"), undefined);
  assert.equal(name("notes.test/redis", "Project Redis Dashboard"), undefined);
});

test("descriptive titles cannot create project edges or hide repository boundaries", async () => {
  const tabs = ["Project Management Dashboard", "Project Management Guide", "Project Redis Dashboard"]
    .map((title, id) => ({ title, id, url: "https://site" + id + ".test/", groupId: -1, windowId: 1 }));
  const { graph } = await analyzeSession({ tabs }, identical());
  for (const node of graph.nodes.values()) assert.deepEqual(node.projects, {});
  for (const edge of graph.edges.values()) assert(!edge.types.includes("SAME_PROJECT"));

  const repos = original.tabs.slice(0, 2).map(tab => ({ ...tab, title: tabs[2].title }));
  const [a, b] = repos.map(extractContext);
  assert.equal(a.project, "github.com/alpha/redis");
  assert.equal(b.project, "github.com/bravo/redis");
  assert.equal(a.namedProject, undefined);
  assert(projectConflict(a, b));
  assert.deepEqual(planAutoGroup({ tabs: repos }).groups, []);
  for (const provider of [identical(), null, { prepare: async () => null }]) {
    assert.deepEqual((await planWithEvidence({ tabs: repos }, provider)).plan.groups, []);
  }
});

test("explicit names veto identical lexical topics across fallback while matching names remain eligible", async () => {
  const tabs = ["Falcon", "Juniper"].map((name, id) => ({
    id, title: "Project " + name + " — Redis deployment", url: "https://site" + id + ".test/redis",
    groupId: -1, windowId: 1,
  }));
  assert(projectConflict(...tabs.map(extractContext)));
  assert.deepEqual(planAutoGroup({ tabs }).groups, []);
  for (const provider of [identical(), null, { prepare: async () => null }]) {
    assert.deepEqual((await planWithEvidence({ tabs }, provider)).plan.groups, []);
  }
  tabs[1].title = "Project Falcon — Redis integration";
  assert.deepEqual(planAutoGroup({ tabs }).groups.map(g => g.tabIds), [[0, 1]]);
  assert.deepEqual((await planWithEvidence({ tabs }, identical())).plan.groups.map(g => g.tabIds), [[0, 1]]);
});
