export function validId(id) {
  return Number.isSafeInteger(id) && id >= 0;
}

export function validLink(link) {
  return validId(link?.from) && validId(link.to) && link.from !== link.to;
}

// Only explicit links are stored. Chrome supplies live opener edges.
export function buildGraph(tabs, manualLinks = []) {
  const nodes = tabs.filter((tab) => validId(tab.id)).map(({ id, title }) => ({ id, title }));
  const ids = new Set(nodes.map(({ id }) => id));
  const edges = [];

  function add(link, type) {
    if (validLink(link) && ids.has(link.from) && ids.has(link.to)) {
      edges.push({ from: link.from, to: link.to, type });
    }
  }

  for (const tab of tabs) add({ from: tab.openerTabId, to: tab.id }, "opener");
  for (const link of manualLinks) add(link, "manual");
  return { nodes, edges };
}
