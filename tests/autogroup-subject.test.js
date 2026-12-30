import assert from "node:assert/strict";
import test from "node:test";
import { createStorage } from "../core/storage.js";
import { createMockChrome } from "../preview/mock-chrome.js";
import { createAutoGroup } from "../core/autogroup/engine.js";
import { executePlan } from "../core/autogroup/executor.js";
import { readJournal } from "../core/autogroup/journal.js";
import { browserSubjectPlan, planSubjectFirst } from "../core/autogroup/representation/planning.js";
import { createViewProvider } from "../core/autogroup/representation/provider.js";
import cases from "../scripts/sessions/subject-cases.js";

const perfect = async texts => texts.map(() => new Float32Array(384).fill(1));
const read = sample => async tab => sample.snapshots[tab.id - 1];
const groups = result => result.plan.groups.map(g => g.tabIds);
const [deployment, issues, research, unfamiliar] = cases;

test("only unresolved project peers request task vectors, with no inference on a warm repeat", async () => {
  const provider = createViewProvider(perfect);
  const calls = [];
  const spy = { prepare(entries, names, signal) {
    calls.push([names, entries.map(e => e.tab.id)]);
    return provider.prepare(entries, names, signal);
  } };
  const result = await planSubjectFirst(deployment.input, spy, read(deployment));
  assert.deepEqual(groups(result), [[1, 2, 3]]);
  assert.deepEqual(calls, [[["subject"], [1, 2, 3]], [["task"], [1, 2, 3]]]);
  const warm = { async prepare(...args) {
    const scoring = await provider.prepare(...args);
    assert.equal(scoring.stats.calls, 0);
    return scoring;
  } };
  assert.deepEqual(groups(await planSubjectFirst(deployment.input, warm, read(deployment))), [[1, 2, 3]]);
});

test("issue, repository, research and named project conflicts veto every pass before inference", async () => {
  for (const sample of [issues, research, { ...deployment, input: { tabs: deployment.input.tabs.filter(t =>
    [1, 4, 5].includes(t.id)) } }, { ...research, input: { tabs: research.input.tabs.map((tab, i) =>
    ({ ...tab, title: "Project " + (i ? "Acacia" : "Lantana") + ": Redis API" })) } }]) {
    const result = await planSubjectFirst(sample.input, { prepare: assert.fail }, read(sample));
    assert.deepEqual(groups(result), []);
  }
});

test("unknown subjects require independent content evidence and never serialize extracted text", async () => {
  const provider = createViewProvider(perfect);
  const result = await planSubjectFirst(unfamiliar.input, provider, read(unfamiliar));
  assert.deepEqual(groups(result), [[1, 2]]);
  assert.doesNotMatch(JSON.stringify(result), /orvellan|wavelength|spectrometer/i);
  const duplicate = { ...unfamiliar.input, groups: [{ id: 71, windowId: 1, title: "Related pages" }] };
  assert.deepEqual(groups(await planSubjectFirst(duplicate, provider, read(unfamiliar))), []);
  for (const missing of [undefined, { status: "unavailable" }, { status: "ok", page: {} },
    { status: "ok", page: { type: "documentation", headings: [] } }]) {
    const run = await planSubjectFirst(unfamiliar.input, provider, tab =>
      tab.id === 2 ? missing : read(unfamiliar)(tab));
    assert.deepEqual(groups(run), []);
  }
});

test("protected, excluded, private, grouped and singleton windows cause no reads", async () => {
  const tabs = [{ active: true }, { audible: true }, { activity: { downloading: true } }, { pinned: true },
    { groupId: 7 }, { incognito: true }, {}, { url: "https://sub.excluded.test" }, {}, { windowId: 2 }]
    .map((props, index) => ({ ...unfamiliar.input.tabs[0], id: index, ...props }));
  const result = await planSubjectFirst({ tabs, placements: { 6: "manual" } }, null, assert.fail, undefined, ["excluded.test"]);
  assert.deepEqual(groups(result), []);
  await assert.rejects(planSubjectFirst({ tabs: Array.from({ length: 49 }, (_, id) =>
    ({ ...tabs[8], id })) }, null, assert.fail), /limit/);
});

test("task verification never chains compatible endpoints around a rejected pair", async () => {
  const provider = { prepare: async (_, [view]) => ({
    similarity: (a, b) => view === "task" && a === 1 && b === 3 ? 0 : 1,
  }) };
  const result = await planSubjectFirst(deployment.input, provider, read(deployment));
  assert.deepEqual(groups(result), [[1, 2]]);
});

test("inference errors, stale extraction and cancellation never return a lexical plan", async () => {
  const controller = new AbortController();
  for (const provider of [createViewProvider(async () => { throw Error(); }),
    { prepare: async (_, [view]) => view === "task" ? null : { similarity: () => 1 } }]) {
    await assert.rejects(planSubjectFirst(deployment.input, provider, read(deployment)), /inference/);
  }
  await assert.rejects(planSubjectFirst(deployment.input, null, () => ({ status: "stale" })), /Stale/);
  const provider = createViewProvider(async texts => { controller.abort(); return perfect(texts); });
  await assert.rejects(planSubjectFirst(deployment.input, provider, read(deployment), controller.signal));
});

function fixture() {
  const api = createMockChrome({ ...unfamiliar.input, groups: [], settings: {} });
  const store = createStorage(api);
  api.downloads.search = async () => [];
  let documentId = "first";
  const pages = structuredClone(unfamiliar.snapshots);
  api.scripting.executeScript = async ({ target }) => [{
    frameId: 0, documentId, result: structuredClone(pages[target.tabId - 1]),
  }];
  return { api, store, pages, replace: () => { documentId = "new"; } };
}

test("final executor check rejects document replacement, SPA content changes, opt-out and cancellation", async () => {
  for (const change of ["reload", "spa", "disabled", "abort", "none"]) {
    const f = fixture();
    const { api, store } = f;
    await store.setSubjectFirst(true);
    const controller = new AbortController();
    const { plan } = await browserSubjectPlan(api, store, unfamiliar.input, createViewProvider(perfect), controller.signal);
    assert.equal(plan.groups.length, 1);
    if (change === "reload") f.replace();
    if (change === "spa") f.pages[0].page.heading = "A different subject";
    if (change === "disabled") await store.setSubjectFirst(false);
    if (change === "abort") controller.abort();
    const result = await executePlan(api, store, plan, await readJournal(api));
    assert.equal(result.created.length, change === "none" ? 1 : 0, change);
    if (change !== "none") assert.equal(result.failures[0].reason, "stale");
    assert.doesNotMatch(JSON.stringify(await readJournal(api)), /orvellan|spectrometer/i);
  }
});

test("page analysis requires opt-in and packaged inference, with explicit rollback", async () => {
  const tabs = [...research.input.tabs, ...research.input.tabs.map(t => ({
    ...t, id: t.id + 2, title: "Docker tutorial", url: "https://learn.test/" + t.id,
  }))];
  const api = createMockChrome({ tabs, groups: [], settings: {} });
  const store = createStorage(api), engine = createAutoGroup(api, store);
  assert.equal(await store.getSubjectFirst(), false);
  await store.setSubjectFirst(true);
  await assert.rejects(engine.toggle(true), /unavailable/);
  assert.equal((await engine.state()).enabled, false);
  await store.setSubjectFirst(false);
  assert.deepEqual((await engine.toggle(true)).created.map(g => g.tabIds), [[3, 4]]);
  assert.equal((await engine.toggle(false)).enabled, false);
});
