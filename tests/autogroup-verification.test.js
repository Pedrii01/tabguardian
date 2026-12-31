import assert from "node:assert/strict";
import test from "node:test";
import { extractContext } from "../core/autogroup/context.js";
import { embeddingText } from "../core/autogroup/semantic/embeddings.js";
import { planWithEvidence } from "../core/autogroup/semantic/planning.js";
import { planSubjectFirst } from "../core/autogroup/representation/planning.js";

const tabs = titles => titles.map((title, i) => ({
  id: i + 1, title, windowId: 1, groupId: -1, url: "https://source" + i + ".test/",
}));
const plan = (input, score = () => 0.8) => planWithEvidence(input, { prepare: async () => ({ score }) });
const groups = result => result.plan.groups.map(g => g.tabIds);
const evidence = result => result.evidence.get("1/false");

test("one distinctive subject survives changes of format and URL", async () => {
  const plain = tabs(["Dendrochronology", "Dendrochronology of ancient wood"]);
  const labelled = plain.map((t,i) => ({ ...t, title:t.title + (i ? " tutorial" : " explanation") }));
  const texts = rows => rows.map(t => embeddingText(extractContext(t)));
  assert.deepEqual(texts(plain), texts(labelled));
  for (const input of [plain, labelled, plain.map(t => ({...t, url:t.url+"dendrochronology"}))]) {
    const result = await plan({ tabs:input });
    assert.deepEqual(groups(result), [[1,2]]);
    const edge = evidence(result).edges.get("1/2");
    assert.equal(edge.evidence.shared, 1);
    assert.equal(edge.evidence.margin, null);
    assert.equal(edge.evidence.complementary, input === labelled);
  }
  // Two competing URL anchors still defer to the planner ambiguity safeguard.
  const ambiguous = await plan({ tabs:plain.map(t => ({...t, url:t.url+"ancient/dendrochronology"})) });
  assert(evidence(ambiguous).edges.get("1/2").contextId);
  assert.deepEqual(ambiguous.plan.skipped.map(s => s.reason), ["ambiguous", "ambiguous"]);
});

test("the same subject vector needs independent evidence and page names stay local", async () => {
  const input = { tabs:tabs(["Annual rings", "Tree chronology"]) };
  const provider = { prepare:async () => ({ similarity:() => 1 }) };
  const run = headings => planSubjectFirst(input, provider, t => ({status:"ok", page:{
    title:t.title, heading:headings[t.id-1], headings:[], type:"article",
  }}));
  const result = await run(["Dendrochronology", "Dendrochronology of ancient wood"]);
  assert.deepEqual(groups(result), [[1,2]]);
  assert.doesNotMatch(JSON.stringify(result.plan), /dendrochronology/i);
  const unrelated = await run(["Ceramic glazes", "Ocean salinity"]);
  assert(evidence(unrelated).retrieved.has("1/2"));
  assert.deepEqual(groups(unrelated), []);
});

test("competing uses and nearly tied neighbours cannot rely on resource cues", async () => {
  for (const titles of [["Statistical mechanics explanation", "Orbital mechanics tutorial"],
    ["Pollination explanation", "Ceramics tutorial"]]) {
    assert.deepEqual(groups(await plan({tabs:tabs(titles)}, () => 1)), []);
  }
  const result = await plan({tabs:tabs(["Pollination explanation", "Ceramics tutorial", "Masonry"])},
    (a,b) => a === 1 && b === 2 ? 0.83 : 0.82);
  const edge = evidence(result).edges.get("1/2");
  assert(edge.evidence.mutual && edge.evidence.margin < 0.02);
  assert(!edge.contextId);
});

test("only a closed verified clique reconciles different pair labels", async () => {
  const input = {tabs:tabs(["Orchard pollination timing", "Orchard pollination seasons",
    "Orchard timing seasons"])};
  const complete = await plan(input);
  assert.equal(evidence(complete).preferred.size, 3);
  assert.deepEqual(groups(complete), [[1,2,3]]);
  const collision = await plan({...input, groups:[{ id:9, windowId:1, title:"Orchard timing" }]});
  assert.deepEqual(groups(collision), []);
  const bridge = await plan(input, (a,b) => a === 1 && b === 3 ? 0.2 : 0.8);
  assert.equal(evidence(bridge).preferred.size, 0);
  assert(!groups(bridge).some(ids => ids.includes(1) && ids.includes(3)));
});

test("verification cannot reopen excluded tabs or conflicting projects", async () => {
  const input = tabs(["Dendrochronology", "Dendrochronology of ancient wood"]);
  for (const change of [{groupId:4}, {active:true}, {incognito:true}, {windowId:2}, {pinned:true}]) {
    const result = await plan({tabs:[input[0], {...input[1], ...change}]});
    assert.equal(result.evidence.size, 0);
    assert.deepEqual(groups(result), []);
  }
  for (const urls of [["one/trees","two/trees"], ["one/trees/issues/1","one/trees/issues/2"]]) {
    const result = await plan({tabs:input.map((t,i) => ({...t,url:"https://github.com/"+urls[i]}))});
    assert.deepEqual(groups(result), []);
  }
});
