import test from "node:test";
import assert from "node:assert/strict";
import { planAutoGroup, snapshotFor } from "../core/autogroup/planner.js";

const tab = (id, page, title, windowId = 1) => ({
  id, title, url: "https://" + page, groupId: -1, windowId,
});
const redis = [
  tab(1, "redis.io/docs/", "Documentation"),
  tab(2, "geeksforgeeks.org/redis-tutorial", "Redis tutorial"),
  tab(3, "youtube.com/watch?v=secret", "Redis caching tutorial"),
];

test("pure topic-first plans span sites, preserve source objects and explain decisions", () => {
  const tabs = [...redis, tab(4, "canva.com/design", "Brand assets"), tab(5, "figma.com/design", "Logo"),
    tab(6, "unknown.org", "Weather"), tab(7, "example.com", "Redis versus PostgreSQL")];
  const before = structuredClone(tabs);
  const plan = planAutoGroup({ tabs });
  assert.deepEqual(tabs, before);
  assert.deepEqual(plan.groups.map((g) => [g.contextId, g.title, g.tabIds]),
    [["topic:redis", "Redis", [1, 2, 3]], ["intent:design", "Design", [4, 5]]]);
  assert.deepEqual(plan.skipped, [{ tabId: 6, reason: "insufficient-evidence-or-peers" },
    { tabId: 7, reason: "ambiguous" }]);
  assert(plan.groups.every((g) => g.confidence >= 0.8 && g.members.every((m) => m.evidence.length && m.relationship >= 0.8)));
  assert.deepEqual(planAutoGroup({ tabs: tabs.reverse() }), plan);
  assert(!JSON.stringify(plan).includes("secret"));
  assert.throws(() => plan.groups[0].tabIds.push(4));
  assert.throws(() => snapshotFor(structuredClone(plan)));
});

test("comparison pages cannot bridge independent topics on a single site", () => {
  const titles = ["Redis caching", "Postgres", "Redis vs PostgreSQL", "PostgreSQL migration", "Redis CLI"];
  const tabs = titles.map((title, i) => tab(i, "youtube.com/watch", title));
  const plan = planAutoGroup({ tabs });
  assert.deepEqual(plan.groups.map((g) => g.tabIds), [[0, 4], [1, 3]]);
  assert.deepEqual(plan.skipped, [{ tabId: 2, reason: "ambiguous" }]);
});

test("window-local minimums, no weak generic grouping and no duplicate IDs", () => {
  const tabs = [...redis, ...redis.map((t) => ({ ...t, id: t.id + 10, windowId: 2 })),
    tab(21, "redis.io/docs", "Redis", 3), tab(22, "abc.org", "Intro tutorial video", 3),
    tab(23, "abc.org", "Guide tutorial documentation", 3)];
  const plan = planAutoGroup({ tabs });
  assert.deepEqual(plan.groups.map((g) => [g.windowId, g.tabIds]), [[1, [1, 2, 3]], [2, [11, 12, 13]]]);
  assert.deepEqual(plan.skipped.map((s) => s.tabId), [21, 22, 23]);
  assert.throws(() => planAutoGroup({ tabs: [...tabs, tabs[0]] }));
  assert.deepEqual(planAutoGroup({ tabs: [redis[0], { ...redis[1], incognito: true }] }).groups, []);
});

test("manual and owned membership, manual exclusions, title collisions and renamed contexts are protected", () => {
  const tabs = [...redis, { ...redis[2], id: 4, groupId: 9 }, { ...redis[1], id: 5, groupId: 10 }];
  const groups = [{ id: 9, title: "Other", windowId: 1 }, { id: 10, title: "Work", windowId: 1 }];
  const ownedGroups = { 10: { owner: "tabguardian", source: "autogroup", operationId: "a",
    type: "topic", contextId: "topic:redis", windowId: 1 } };
  const input = { tabs, groups, ownedGroups, placements: { 1: { mode: "manual" } } };
  const plan = planAutoGroup(input);
  assert.deepEqual(plan.groups, []);
  assert.deepEqual(plan.skipped.map((s) => s.reason),
    ["user-placement", "existing-context", "existing-context", "already-grouped", "already-grouped"]);
  assert.equal(planAutoGroup({ ...input, ownedGroups: {} }).groups[0].tabIds.length, 2);
  assert.deepEqual(planAutoGroup({ tabs, groups: [{ id: 8, title: "REDIS", windowId: 1 }] }).groups, []);
});

test("legacy Tech prevents a duplicate Development group and weak providers can abstain", () => {
  // Exercise the broad intent on two dashboards without conflicting repository IDs.
  const tabs = [tab(1, "github.com/pulls", "Example"), tab(2, "gitlab.com/issues", "Projects")];
  assert.equal(planAutoGroup({ tabs }).groups[0].contextId, "intent:development");
  assert.deepEqual(planAutoGroup({ tabs, groups: [{ id: 8, windowId: 1, title: "Work" }],
    ownedGroups: { 8: { owner: "tabguardian", category: "tech" } } }).groups, []);
  assert.deepEqual(planAutoGroup({ tabs }, { similarity: { score: () => 0.6 } }).groups, []);
  assert.deepEqual(planAutoGroup({ tabs: redis }, { limits: { topicRelationship: 1 } }).groups, []);
});

test("specific comparisons join a supported subject but cannot anchor a weak or ambiguous group", () => {
  const tabs = [...redis, tab(4, "redis.io/docs/compare", "Redis persistence comparison"),
    tab(5, "example.net/articles", "Redis alternatives"),
    tab(6, "redis.io/compare", "Redis vs Postgres")];
  const plan = planAutoGroup({ tabs });
  assert.deepEqual(plan.groups[0].tabIds, [1, 2, 3, 4]);
  assert.deepEqual(plan.skipped.map((s) => s.reason), ["weak-comparison", "ambiguous"]);
  assert.deepEqual(planAutoGroup({ tabs: [tabs[3], { ...tabs[3], id: 9 }] }).groups, []);
});

test("same-host topics require independent corroboration and a broader root beats repeated subtopics", () => {
  const tabs = ["hooks", "hooks forms", "state management", "performance"].map((part, i) =>
    tab(i, "docs.test/starforge/" + i, "Starforge " + part));
  const plan = planAutoGroup({ tabs });
  assert.deepEqual(plan.groups.map((g) => [g.contextId, g.tabIds]), [["topic:starforge", [0, 1, 2, 3]]]);
  assert.deepEqual(planAutoGroup({ tabs: tabs.map((t) => ({ ...t, url: "https://docs.test/news" })) }).groups, []);
  const react = ["hooks tutorial", "component lifecycle", "state management", "performance optimization"]
    .map((part, i) => tab(i, "docs.test/" + i, "React " + part));
  assert.deepEqual(planAutoGroup({ tabs: react }).groups.map((g) => g.tabIds), [[0, 1, 2, 3]]);
});

test("every accepted pair is compatible, including when the strongest anchor is the bridge", () => {
  const similarity = { score: (a, b) => [a.context.id, b.context.id].includes(2) ? 0.92 : 0.1 };
  const plan = planAutoGroup({ tabs: redis }, { similarity });
  assert.equal(plan.groups[0].members.length, 2);
  assert(plan.groups[0].tabIds.includes(2));
  assert.equal(plan.skipped[0].reason, "weak-relationship");
  for (const value of [NaN, Infinity, -1, 1.01, "0.99"]) {
    assert.deepEqual(planAutoGroup({ tabs: redis }, { similarity: { score: () => value } }).groups, []);
  }
  assert.throws(() => planAutoGroup({ tabs: redis }, { limits: { lead: NaN } }));
});

test("a blocked singleton topic cannot fall through to Learning, and known identity takes precedence over titles", () => {
  const tabs = [redis[2], tab(8, "youtube.com/watch", "Pottery tutorial")];
  const groups = [{ id: 10, windowId: 1, title: "Redis" }];
  const result = planAutoGroup({ tabs, groups });
  assert.equal(result.skipped[0].reason, "existing-context");
  assert.equal(result.groups.length, 0);
  const ownedGroups = { 10: { owner: "tabguardian", category: "tech" } };
  assert.equal(planAutoGroup({ tabs: redis, groups, ownedGroups }).groups[0].contextId, "topic:redis");
});

test("shuffled plans stay identical across topics, intents, profiles and window boundaries", () => {
  const tabs = [...redis, tab(5, "example.com", "Redis vs React"), tab(6, "figma.com/design", "Logo"),
    tab(7, "canva.com/file", "Colors"), ...redis.map((t) => ({ ...t, windowId: 3, id: t.id + 10, incognito: true }))];
  const expected = planAutoGroup({ tabs });
  let seed = 435;
  for (let n = 0; n < 40; n++) {
    for (let i = tabs.length - 1; i > 0; i--) {
      seed = (seed * 16807) % 2147483647;
      const j = seed % (i + 1);
      [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
    }
    assert.deepEqual(planAutoGroup({ tabs }), expected);
  }
  assert.equal(expected.groups.length, 3);
  assert.equal(new Set(expected.groups.flatMap((g) => g.tabIds)).size, 8);
});

test("same-host phrases require distinct paths, and repeated ordinary uses cannot revive a known entity", () => {
  const docs = [tab(1, "one.test/vector-clocks/intro", "Vector clocks tutorial"),
    tab(2, "one.test/vector-clocks/advanced", "Vector clocks guide")];
  assert.equal(planAutoGroup({ tabs: docs }).groups[0].contextId, "topic:vector-clocks");
  assert.deepEqual(planAutoGroup({ tabs: [docs[0], { ...docs[0], id: 2 }] }).groups, []);
  const news = [tab(1, "one.test/fans-react", "Fans react to news"),
    tab(2, "two.test/fans-react", "Fans react to games")];
  assert.deepEqual(planAutoGroup({ tabs: news }).groups, []);
});

test("a high-confidence isolated page does not suppress a compatible pair", () => {
  const similarity = { score: (a, b) => [a.context.id, b.context.id].includes(2) ? 0.1 : 0.92 };
  const plan = planAutoGroup({ tabs: redis }, { similarity });
  assert.deepEqual(plan.groups[0].tabIds, [1, 3]);
  assert.deepEqual(plan.skipped, [{ tabId: 2, reason: "weak-relationship" }]);
});

test("dynamic comparison pages need their own title and URL evidence", () => {
  const tabs = [tab(1, "one.test/vector-clocks", "Vector clocks tutorial"),
    tab(2, "two.test/vector-clocks", "Vector clocks guide"),
    tab(3, "three.test/vector-clocks", "Vector clocks comparison"),
    tab(4, "four.test/page", "Vector clocks alternatives")];
  const plan = planAutoGroup({ tabs });
  assert.deepEqual(plan.groups[0].tabIds, [1, 2, 3]);
  assert.deepEqual(plan.skipped, [{ tabId: 4, reason: "weak-comparison" }]);
});

test("a valid first pair yields to a larger complete-link group across deterministic anchors", () => {
  const tabs = [1, 2, 3, 4, 5].map((id) => tab(id, "example.org/" + id, "Redis"));
  const similarity = { score: (a, b) => (a.context.id <= 2) === (b.context.id <= 2) ? 0.9 : 0 };
  const plan = planAutoGroup({ tabs }, { similarity });
  assert.deepEqual(plan.groups[0].tabIds, [3, 4, 5]);
  assert.deepEqual(planAutoGroup({ tabs: tabs.reverse() }, { similarity }), plan);
  // Only the comparison tab connects to both sides. It cannot merge them.
  tabs.push(tab(6, "redis.io/compare", "Redis persistence comparison"));
  const bridge = { score: (a, b) => a.context.compared || b.context.compared ? 1 : similarity.score(a, b) };
  assert.deepEqual(planAutoGroup({ tabs }, { similarity: bridge }).groups[0].tabIds, [3, 4, 5, 6]);
});
