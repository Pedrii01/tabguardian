import test from "node:test";
import assert from "node:assert/strict";
import { extractContext, exclusion } from "../core/autogroup/context.js";
import { knownTopics, detectTopics, topicIndex } from "../core/autogroup/topics.js";
import { detectIntents } from "../core/autogroup/intents.js";
import { lexicalSimilarity, selectCandidate } from "../core/autogroup/similarity.js";

const context = (title, page = "example.org") => extractContext({ title, url: "https://" + page });
const intent = (...args) => selectCandidate(detectIntents(context(...args))).match?.contextId;

test("aliases, official domains, meaningful paths and repositories identify specific entities", () => {
  for (const [name, title, page] of [
    ["redis", "", "redis.io/docs/"], ["postgresql", "Postgres index guide"],
    ["react", "React.js hooks"], ["kubernetes", "", "github.com/team/k8s"],
    ["machine-learning", "", "example.org/machine%20learning/"],
    ["operating-systems", "Operating System tutorial"],
  ]) assert.equal(knownTopics(context(title, page))[0].contextId, "topic:" + name);
  for (const page of ["example.org/?q=redis#postgres", "youtu.be/redis", "github.com/redis/other"]) {
    assert.deepEqual(knownTopics(context("Video tutorial", page)), []);
  }
});

test("dynamic phrases and repeated repository terms require distinctive evidence", () => {
  const docs = [context("Vector clocks guide"), context("Understanding vector clocks", "two.net"),
    context("Introduction to Starforge", "github.com/team/starforge"),
    context("Starforge reference", "other.io/starforge"),
    context("Guide tutorial video documentation"), context("Guide tutorial video documentation", "other.io")];
  const index = topicIndex(docs);
  assert.deepEqual(docs.map((ctx) => detectTopics(ctx, index, docs.length)[0]?.contextId),
    ["topic:vector-clocks", "topic:vector-clocks", "topic:starforge", "topic:starforge", undefined, undefined]);
});

test("all nine intents use contextual signals and multipurpose hosts can abstain", () => {
  for (const [id, title, page] of [
    ["learning", "Redis tutorial", "youtube.com/watch"],
    ["entertainment", "Official music video", "youtu.be/abc"],
    ["development", "Redis", "github.com/redis/redis"],
    ["gaming", "Play", "reddit.com/r/gaming"],
    ["design", "Canvas", "figma.com/design/file"],
    ["social", "Messages", "discord.com/channels"],
    ["productivity", "Notes", "docs.google.com/document"],
    ["shopping", "Camera", "amazon.com/dp/123"],
    ["research", "Paper", "arxiv.org/abs/100"],
  ]) assert.equal(intent(title, page), "intent:" + id);
  assert.equal(intent("Unknown", "youtube.com/watch"), undefined);
  assert.equal(intent("My preferences", "github.com/settings/profile"), undefined);
  assert.equal(intent("Music video tutorial", "youtube.com/watch"), undefined);
});

test("topic evidence, ambiguity margin and pair similarity are independent", () => {
  const member = (ctx) => ({ context: ctx, match: selectCandidate(knownTopics(ctx)).match });
  const a = member(context("Redis guide"));
  const b = member(context("Redis tutorial", "youtube.com/watch"));
  const c = member(context("PostgreSQL guide"));
  assert(lexicalSimilarity.score(a, b) >= 0.8);
  assert.equal(lexicalSimilarity.score(a, c), 0);
  assert(selectCandidate(knownTopics(context("Redis versus PostgreSQL"))).ambiguous);
  assert(!selectCandidate([{ ...a.match, confidence: 0.84 }]).match);
});

test("eligibility excludes protected pages and respects user placements without filtering selected tabs", () => {
  const tab = { id: 1, windowId: 2, url: "https://github.com/", groupId: -1, active: true, audible: true };
  assert.equal(exclusion(tab), null);
  for (const override of [{ url: "chrome://newtab" }, { pinned: true }, { discarded: true },
    { status: "loading" }, { pendingUrl: "https://test/" }, { splitViewId: 4 }, { groupId: 1 }]) {
    assert(exclusion({ ...tab, ...override }));
  }
  assert(exclusion(tab, { 1: { mode: "manual" } }));
});

test("three-word subjects and distinctive unknown product names work without dictionary entries", () => {
  const docs = [context("Large language models", "one.test"), context("Large language models guide", "two.test"),
    context("ClickHouse guide", "three.test"), context("ClickHouse tutorial", "four.test"),
    context("Password reset page", "five.test"), context("Password reset page", "six.test")];
  const index = topicIndex(docs);
  assert.deepEqual(docs.map((ctx) => selectCandidate(detectTopics(ctx, index, docs.length)).match?.contextId),
    ["topic:large-language-models", "topic:large-language-models", "topic:clickhouse", "topic:clickhouse",
      undefined, undefined]);
});

test("domain vocabulary survives bounded extraction, while template text and repository owners do not dominate", () => {
  const ctx = context("Software development programming project library code tutorial | GitHub",
    "github.com/redis/Moonbase/tree/main?query=postgres#react");
  for (const term of ["software", "development", "programming", "project", "library", "code"]) assert(ctx.terms.has(term));
  assert(ctx.phrases.has("software development"));
  assert(!ctx.terms.has("tutorial") && !ctx.terms.has("github"));
  assert.equal(ctx.project, "github.com/redis/moonbase");
  assert.equal(ctx.pathText, "moonbase");
  assert.equal(knownTopics(ctx).length, 0);
  assert.equal(knownTopics(context("a".repeat(320) + " Redis", "example.com/a/b/c/d/e/f/g/h/redis")).length, 0);
  for (const url of [undefined, "invalid", "file:///local", "https://", "chrome://extensions/"]) {
    assert.equal(extractContext({ url }), null);
    assert.equal(exclusion({ id: 1, windowId: 1, groupId: -1, url }), "unsupported-url");
  }
});

test("ordinary language does not become an entity and official evidence is stronger than a mention", () => {
  for (const title of ["Fans react to the news", "How chemicals react", "Ball python habitat", "Docker at the shipyard"]) {
    assert.deepEqual(knownTopics(context(title)), []);
  }
  assert(knownTopics(context("Redis", "redis.io/docs"))[0].confidence >
    knownTopics(context("A release sponsored by Redis"))[0].confidence);
  assert(context("Redis alternatives").compared);
});

test("domain labels and repeated site templates are insufficient for new topics", () => {
  const batch = [context("Software development project", "one.test"), context("Software development project", "two.test"),
    context("Skip to main content | Privacy policy", "three.test"), context("Skip to main content | Privacy policy", "four.test")];
  const index = topicIndex(batch);
  for (const ctx of batch) assert.deepEqual(detectTopics(ctx, index, batch.length), []);
});

test("pair scores need contextual evidence, are symmetric, and reward distinctive secondary overlap", () => {
  const member = (title, url) => {
    const ctx = context(title, url);
    return { context: ctx, match: knownTopics(ctx)[0] ?? detectIntents(ctx)[0] };
  };
  const a = member("Redis cache eviction policy");
  const b = member("Redis backup configuration");
  const c = member("Redis cache eviction tuning");
  const { score } = lexicalSimilarity;
  assert(score(a, c) > score(a, b));
  assert(score(a, b) >= 0.8);
  assert(score(a, member("Sponsored by Redis")) < 0.8);
  assert.equal(score(a, member("Postgres cache eviction policy")), 0);
  for (const title of ["", "Tutorial guide", "Software development"]) {
    const bare = { context: context(title), match: a.match };
    assert.equal(score(bare, bare), 0);
  }
  const design = member("Layout", "figma.com/design");
  assert.equal(score(design, member("Cart", "amazon.com/cart")), 0);
  assert.equal(score(design, { ...design, context: context("") }), 0);
  for (const other of [a, b, c, design]) {
    assert.equal(score(a, other), score(other, a));
    assert(score(a, other) >= 0 && score(a, other) <= 1);
  }
});

test("independent alias evidence supports a pair regardless of supplied confidence", () => {
  const member = (title, page) => {
    const ctx = context(title, page);
    return { context: ctx, match: knownTopics(ctx)[0] };
  };
  const a = member("PostgreSQL installation");
  const b = member("Postgres configuration");
  const { score } = lexicalSimilarity;
  assert(score(a, b) >= 0.8);
  assert.equal(score(a, b), score(a, { ...b, match: { ...b.match, confidence: 0.01 } }));
  const repo = member("Postgres configuration", "github.com/user/pgsql");
  const clone = member("Postgres installation", "github.com/user/pgsql/tree/main");
  const other = member("Postgres installation", "github.com/other/pgsql");
  assert(score(repo, clone) > score(repo, other));
  assert.equal(score({}, {}), 0);
});

test("relationship evidence distinguishes a subject from a shared host, repository name or template", () => {
  const score = (left, right) => {
    const batch = [left, right];
    const index = topicIndex(batch);
    const members = batch.map((ctx) => ({ context: ctx,
      match: selectCandidate(detectTopics(ctx, index, 2)).match ?? detectIntents(ctx)[0] }));
    assert(members[0].match && members[0].match.contextId === members[1].match.contextId);
    assert.equal(lexicalSimilarity.score(...members), lexicalSimilarity.score(members[1], members[0]));
    return lexicalSimilarity.score(...members);
  };
  assert.equal(score(context("", "redis.io"), context("", "redis.io")), 0);
  assert(score(context("Pricing", "redis.io"), context("Careers", "redis.io")) < 0.8);
  assert(score(context("Documentation", "redis.io/docs"), context("Guide", "redis.io/guide")) >= 0.8);
  assert(score(context("Redis replication"), context("Redis backup")) >= 0.8);
  assert(score(context("A message sponsored by Redis"), context("A message sponsored by Redis")) < 0.8);
  assert(score(context("", "github.com/a/redis"), context("", "github.com/b/redis")) < 0.8);
  assert(score(context("", "github.com/a/redis"), context("", "github.com/a/redis/issues")) >= 0.8);
  assert(score(context("Vector clocks guide", "one.test"), context("Vector clocks", "two.test")) >= 0.8);
  assert(score(context("Login", "figma.com/login"), context("Login", "canva.com/login")) < 0.8);
});
