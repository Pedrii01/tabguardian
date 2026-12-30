// Passed to CDP in the isolated production popup. No production entry point.
export async function inspectGraph(ids) {
  const { analyzeSession } = await import("../core/autogroup/graph/graph-analysis.js");
  const { createClient } = await import("../semantic/client.js");
  const { createProvider } = await import("../core/autogroup/semantic/provider.js");
  const { createStorage } = await import("../core/storage.js");
  const { readPage } = await import("../core/autogroup/extraction/page-context.js");
  const store = createStorage(chrome);
  const client = createClient();
  const inspect = async () => ({
    tabs: (await chrome.tabs.query({})).map(({id,index,windowId,groupId}) => [id,index,windowId,groupId]),
    groups: await chrome.tabGroups.query({}),
    state: await store.inspectGrouping(),
  });
  try {
    const before = await inspect();
    const tabs = await Promise.all(ids.map(id => chrome.tabs.get(id)));
    const page = await readPage(chrome,store,tabs[3]);
    const input = { tabs, ...before.state };
    const provider = createProvider(async texts => (await client.embed(texts)).vectors);
    const cold = await analyzeSession(input,provider);
    const warm = await analyzeSession(input,provider);
    const unavailable = await analyzeSession(input,createProvider(async () => { throw Error("Injected outage"); }));
    const conflict = result => result.graph.adjacency.get(ids[5]).get(ids[6]).types.includes("CONTRADICTORY");
    const shared = cold.graph.adjacency.get(ids[5]).get(ids[7]);
    const manualExcluded = ids.slice(0,3).every(id => !cold.graph.nodes.has(id));
    const after = await inspect();
    return { unchanged:JSON.stringify(before) === JSON.stringify(after), manualExcluded,
      heading:page.page?.heading === "Orvellan spectrometer calibration",
      conflicts:[cold,warm,unavailable].every(conflict), sameProject:shared.types.includes("SAME_PROJECT"),
      sameTaskInferred:shared.types.includes("SAME_TASK"), cold:cold.stats, warm:warm.stats,
      unavailable:unavailable.stats.unavailable, repeat:JSON.stringify([...cold.positive]) === JSON.stringify([...warm.positive]) };
  } finally {
    client.close();
  }
}
