// Labels are deliberately kept outside the input consumed by every engine.
// Activity minutes describe the last observation, never a creation timestamp.
export function session(id, ...rows) {
  const tabs = [], groups = new Map(), projects = new Map(), tabActivity = {};
  for (const [title, address, task, project, minute, scope = {}] of rows) {
    const tabId = tabs.length + 1;
    const url = new URL("https://" + address).href;
    if (!title || !address || (task !== null && (typeof task !== "string" || !task))) {
      throw new Error("Invalid session row in " + id);
    }
    tabs.push({ id: tabId, groupId: -1, title, url, windowId: scope.windowId ?? 1,
      incognito: scope.incognito ?? false });
    if (task) {
      if (!groups.has(task)) groups.set(task, []);
      groups.get(task).push(tabId);
    }
    if (project) projects.set(tabId, project);
    if (minute != null) tabActivity[tabId] = 1700000000000 + minute * 60000;
  }
  for (const members of groups.values()) {
    const scopes = new Set(members.map((i) => tabs[i - 1].windowId + "/" + tabs[i - 1].incognito));
    if (members.length < 2 || scopes.size > 1) throw new Error("Invalid target cluster in " + id);
  }
  return { id, input: { tabs, tabActivity }, truth: [...groups.values()], projects };
}
