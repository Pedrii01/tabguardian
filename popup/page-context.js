import { createStorage } from "../core/storage.js";
import { readActivity } from "../core/tabs.js";
import { restriction, siteList } from "../core/autogroup/extraction/privacy.js";
import { readPage } from "../core/autogroup/extraction/page-context.js";

const store = createStorage(chrome);
const byId = id => document.getElementById(id);
const sites = byId("sites"), pages = byId("pages"), check = byId("check");
const save = byId("save"), result = byId("result");
let request, tabs = [];

const mode = byId("subjectFirst");
if (chrome.runtime.getManifest().permissions.includes("offscreen")) {
  store.getSubjectFirst().then(enabled => {
    mode.checked = enabled;
    mode.disabled = false;
  }).catch(() => { byId("modeStatus").textContent = "Could not load AutoGroup mode."; });
} else byId("modeStatus").textContent = "Page analysis requires the packaged extension.";
mode.onchange = async () => {
  mode.disabled = true;
  try {
    await store.setSubjectFirst(mode.checked);
    byId("modeStatus").textContent = "Saved for the next AutoGroup run.";
  } catch {
    mode.checked = !mode.checked;
    byId("modeStatus").textContent = "Could not save AutoGroup mode.";
  } finally {
    mode.disabled = false;
  }
};

function cancel() {
  request?.abort();
  result.textContent = "";
}

async function refresh() {
  cancel();
  check.disabled = pages.disabled = true;
  pages.replaceChildren();
  try {
    const excluded = await store.getExtractionExclusions();
    sites.value = excluded.join("\n");
    sites.disabled = save.disabled = false;
    const { placements } = await store.inspectGrouping();
    const all = await readActivity(chrome, await chrome.tabs.query({ windowType: "normal" }));
    tabs = all.filter(tab => !restriction(tab, placements, excluded));
    for (const tab of tabs) pages.add(new Option(tab.title || new URL(tab.url).hostname));
    if (!tabs.length) pages.add(new Option("No eligible tabs"));
    pages.disabled = check.disabled = !tabs.length;
  } catch {
    result.textContent = "Could not verify page access. Refresh to try again.";
  }
}

sites.oninput = () => {
  cancel();
  check.disabled = pages.disabled = true;
  byId("saved").textContent = "Save or refresh before checking a page.";
};
save.onclick = async () => {
  try {
    await store.setExtractionExclusions(siteList(sites.value));
    byId("saved").textContent = "Exclusions saved on this device.";
    await refresh();
  } catch {
    byId("saved").textContent = "Could not save. Use hostnames such as example.org.";
  }
};
byId("refresh").onclick = refresh;
pages.onchange = () => {
  cancel();
  check.disabled = save.disabled || !tabs.length;
};
window.addEventListener("pagehide", cancel);
check.onclick = async () => {
  cancel();
  const { signal } = request = new AbortController();
  check.disabled = true;
  result.textContent = "Checking locally…";
  const { status, page } = await readPage(chrome, store, tabs[pages.selectedIndex], { signal });
  if (signal.aborted) return;
  check.disabled = false;
  result.textContent = page
    ? [page.type, page.heading ? "Main heading found" : "No main heading",
      page.headings.length + " secondary headings", page.description.length + " description characters",
      page.introduction.length + " introductory characters"].join(" · ")
    : "Page skipped (" + status + "). Refresh the list to try again.";
};
refresh();
