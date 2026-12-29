export const HEAVY_MIB = 150;

export function filterTabs(tabs, filter) {
  if (filter === "heavy") return tabs.filter((tab) => !tab.discarded && tab.heap >= HEAVY_MIB);
  if (filter === "suspended") return tabs.filter((tab) => tab.discarded);
  return tabs;
}

function pageUrl(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

// DownloadItem exposes a referrer, not a source tab ID. Never pick one tab
// arbitrarily when Chrome supplies only an origin or several pages match.
export function activitySnapshot(tabs, downloads) {
  const confirmed = new Set();
  const possible = new Set();
  const pages = tabs.map((tab) => ({ tab, url: pageUrl(tab.url) }));
  for (const item of downloads) {
    if (item.state !== "in_progress" || item.paused) continue;
    const source = pageUrl(item.referrer);
    const sameProfile = pages.filter(({ tab }) => !tab.discarded &&
      Boolean(tab.incognito) === Boolean(item.incognito));
    const candidates = sameProfile.filter(({ url }) => {
      if (!source) return true;
      if (source.href === source.origin + "/") return url?.origin === source.origin;
      return url?.href === source.href;
    });
    if (source && candidates.length === 1 && candidates[0].url?.href === source.href) {
      confirmed.add(candidates[0].tab.id);
    } else {
      for (const { tab } of candidates) possible.add(tab.id);
    }
  }

  return tabs.map((tab) => {
    const selected = Boolean(tab.active);
    const suspended = Boolean(tab.discarded);
    const downloading = !suspended && confirmed.has(tab.id);
    const working = !selected && !suspended && (Boolean(tab.audible) || downloading);
    const status = suspended ? "suspended" : selected ? "selected" : working ? "working" : "idle";
    return { ...tab, activity: { selected, suspended, working, downloading, status,
      uncertainDownload: possible.has(tab.id) } };
  });
}

export async function readActivity(api, tabs) {
  const downloads = await api.downloads.search({ state: "in_progress" });
  return activitySnapshot(tabs, downloads);
}

export function eligible(tab) {
  return Number.isInteger(tab.id) && tab.id >= 0 && tab.autoDiscardable !== false &&
    !tab.active && !tab.pinned && !tab.audible && !tab.discarded &&
    !tab.activity?.downloading && !tab.activity?.uncertainDownload;
}

// Use all open tabs when matching referrers, even for a small set of expired
// candidates. A failed download query aborts suspension rather than guessing.
export async function discardInactive(api, candidates) {
  const original = new Map(candidates.filter(eligible).map((tab) => [tab.id, tab]));
  if (!original.size) return [];
  const fresh = await readActivity(api, await api.tabs.query({}));
  const results = await Promise.allSettled(fresh.filter((tab) => original.has(tab.id) && eligible(tab))
    .map(async ({ id }) => {
      const current = await api.tabs.get(id);
      if (eligible(current) && current.url === original.get(id).url && !current.pendingUrl) {
        if (!await api.tabs.discard(id)) throw new Error("Chrome declined to suspend a tab.");
      }
    }));
  return results.filter((result) => result.status === "rejected");
}
