import test from "node:test";
import assert from "node:assert/strict";
import { workspace } from "../scripts/sessions/view-fixtures.js";
import { planAutoGroup } from "../core/autogroup/planner.js";
import { planWithEvidence } from "../core/autogroup/semantic/planning.js";
import { planSubjectFirst } from "../core/autogroup/representation/planning.js";

const fixture = rows => workspace("regression", rows.map(([title,url,type,heading]) =>
  [title,url,type,heading || title,"","",null]));
const ids = plan => plan.groups.map(g => g.tabIds);
async function enhanced(sample, subject = 1, task = 1) {
  const provider = { prepare(_, [view]) {
    return { similarity: () => view === "subject" ? subject : task };
  } };
  return ids((await planSubjectFirst(sample.input, provider, t => sample.snapshots[t.id - 1])).plan);
}

test("Node.js spans sites within a window, never across singletons or protected tabs", async () => {
  const sample = fixture([
    ["Node.js — Run JavaScript Everywhere", "nodejs.org/en", "website"],
    ["Node.js Tutorial", "www.w3schools.com/nodejs/", "article"],
    ["Node.js — Wikipedia", "en.wikipedia.org/wiki/Node.js", "article"],
  ]);
  const { tabs } = sample.input;
  for (const extra of [{ active:true }, { audible:true }, { activity:{ downloading:true } },
    { groupId:8 }, { pinned:true }, { windowId:2 }, { windowId:3 }]) {
    tabs.push({ ...tabs[1], id:tabs.length + 1, ...extra });
  }
  const plan = planAutoGroup(sample.input);
  assert.deepEqual(ids(plan), [[1,2,3]]);
  assert.equal(plan.groups[0].title, "Node.js");
  assert.deepEqual(await enhanced(sample), [[1,2,3]]);
});

test("same product cannot override issue and task conflicts even during fallback", async () => {
  for (const rows of [
    [["Redis deployment","github.com/acme/lib/issues/2"],["Redis deployment","github.com/acme/lib/issues/3"]],
    [["Redis tutorial","learn.test/a"],["Redis rollout","ops.test/b"]],
    [["Redis tutorial","learn.test/a"],["Docker tutorial","learn.test/b"]],
  ]) {
    const sample = fixture(rows.map(r => [...r,"article"]));
    for (const prepare of [() => { throw Error("offline"); }, () => ({ score: () => 1 })]) {
      assert.deepEqual(ids((await planWithEvidence(sample.input, { prepare })).plan), []);
    }
    assert.deepEqual(ids(planAutoGroup(sample.input)), []);
    assert.deepEqual(await enhanced(sample), []);
  }
});

test("a concrete diagnostic can link a supporting page only with two scores and a unique project", async () => {
  const issue = ["Socket error ECONNRESET","github.com/org/app/issues/5","repository"];
  const doc = ["ECONNRESET reference","guide.test/errors","documentation"];
  const sample = fixture([issue,doc]);
  assert.deepEqual(await enhanced(sample), [[1,2]]);
  assert.deepEqual(await enhanced(sample,0), []);
  assert.deepEqual(await enhanced(sample,1,0), []);
  assert.deepEqual(await enhanced(fixture([issue,doc,[issue[0],"github.com/other/app/issues/5","repository"]])), []);
  assert.deepEqual(await enhanced(fixture([issue,["Getting started","guide.test/docs","documentation"]])), []);
});

test("disjoint page headings need subject agreement before a lexical match", async () => {
  const sample = fixture(["Sentinel failover", "Geospatial indexing"].map((h,i) =>
    ["Redis documentation","example.test/docs/"+i,"documentation",h]));
  assert.deepEqual(ids(planAutoGroup(sample.input)), [[1,2]]);
  assert.deepEqual(await enhanced(sample,0), []);
});
