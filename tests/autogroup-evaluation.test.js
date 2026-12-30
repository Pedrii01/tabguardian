import assert from "node:assert/strict";
import test from "node:test";
import development from "../scripts/sessions/development.js";
import calibration from "../scripts/sessions/calibration.js";
import { session } from "../scripts/sessions/session.js";
import { evaluate, pairsOf } from "../scripts/sessions/metrics.js";
import { compareSession } from "../scripts/sessions/compare.js";

const sample = session("metrics",
  ["A", "a.test", "a", "x"], ["B", "b.test", "a", "x"],
  ["C", "c.test", "b", "y"], ["D", "d.test", "b", "y"], ["E", "e.test", null]);
const record = { sample, groups: [[1, 2, 3], [4]], candidates: pairsOf([[1, 2], [3, 4]]),
  positive: pairsOf([[1, 2]]) };

test("hand-calculated merges, misses, singletons, purity and B-cubed agree", () => {
  const result = evaluate([record]);
  assert.deepEqual(result.pairwise, { tp: 1, fp: 2, fn: 1, precision: 1 / 3, recall: 0.5, f1: 0.4 });
  assert.equal(result.retrieval.recall, 1);
  assert.equal(result.positiveEdges.recall, 0.5);
  assert.equal(result.missedRate, 0.5);
  assert.equal(result.falseMergeRate, 1);
  assert.equal(result.crossProjectRate, 2 / 3);
  assert.equal(result.purity, 0.8);
  assert.equal(result.singletonRate, 0.2);
  assert.equal(result.ungroupedRate, 0.2);
  assert(Math.abs(result.bcubed.precision - 11 / 15) < 1e-12);
  assert.equal(result.bcubed.recall, 0.8);
  assert(Math.abs(result.bcubed.f1 - 88 / 115) < 1e-12);
});

test("session-local IDs and unknown denominators do not create phantom successes", () => {
  const abstained = { sample, groups: [], candidates: new Set() };
  const metrics = evaluate([abstained]);
  assert.equal(metrics.crossProjectRate, null);
  assert.equal(metrics.falseMergeRate, null);
  assert.equal(metrics.pairwise.precision, null);
  assert.equal(metrics.ungroupedRate, 1);
  assert.equal(metrics.pairwise.recall, 0);
  assert.equal(evaluate([record, abstained]).pairwise.fn, 3);
  const exact = evaluate([{ ...record, groups: sample.truth }]);
  assert.equal(exact.pairwise.f1, 1);
  assert.equal(exact.bcubed.f1, 1);
  assert.equal(exact.purity, 1);
  for (const groups of [[[1, 1]], [[1, 2], [2, 3]], [[99]], [[]]]) {
    assert.throws(() => evaluate([{ ...record, groups }]));
  }
});

test("labels are separate, scoped and unavailable to the engines", () => {
  const ids = new Set();
  for (const fixture of [...development, ...calibration]) {
    assert(!ids.has(fixture.id));
    ids.add(fixture.id);
    for (const tab of fixture.input.tabs) {
      assert.deepEqual(Object.keys(tab).sort(), ["groupId", "id", "incognito", "title", "url", "windowId"]);
    }
    assert.equal(evaluate([{ sample: fixture, groups: fixture.truth, candidates: new Set() }]).bcubed.f1, 1);
  }
  assert.throws(() => session("bad", ["A", "a.test", "x"], ["B", "b.test", "x", null, 0, { windowId: 2 }]));
});

test("all arms use identical inputs, graph observations leave validated cluster outcomes alone", async () => {
  const fixture = development[0];
  const before = structuredClone(fixture);
  const mock = async (texts) => texts.map(() => Float32Array.from({ length: 384 }, () => 1));
  const { lexical, semantic, graph } = await compareSession(fixture, mock);
  assert.deepEqual(fixture, before);
  assert.equal(lexical.sample, semantic.sample);
  assert.equal(semantic.sample, graph.sample);
  assert.deepEqual(semantic.groups, graph.groups);
  assert(graph.stats.hits > 0);
  assert(graph.stats.inputs <= fixture.input.tabs.length);
  assert(graph.stats.inferenceMs <= graph.inferenceMs);
  assert(graph.ms >= semantic.ms);
  assert(graph.positive.size <= graph.candidates.size);
  assert(graph.candidates.has("1/3"));
  assert(!lexical.candidates.has("1/3"));
});
