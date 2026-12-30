import { registerAutoGroup } from "./core/autogroup/engine.js";
import { observeGroups } from "./core/groups.js";
import { createStorage } from "./core/storage.js";
import { discardInactive } from "./core/tabs.js";
import { createFaviconSync } from "./core/favicon.js";

const store = createStorage(chrome);
observeGroups(chrome, store);
registerAutoGroup(chrome, store);
const syncFavicon = createFaviconSync(chrome, store);
const ALARM_NAME = "tabguardian-sweep";
const SWEEP_INTERVAL_MINUTES = 1;

function run(task) {
  return task.catch((error) => console.warn("[TabGuardian]", error));
}

async function ensureAlarm() {
  const alarm = await chrome.alarms.get(ALARM_NAME);
  if (alarm?.periodInMinutes !== SWEEP_INTERVAL_MINUTES) {
    await chrome.alarms.create(ALARM_NAME, { periodInMinutes: SWEEP_INTERVAL_MINUTES });
  }
}

async function sweep() {
  const { autoSuspendMinutes } = await store.getSettings();
  const { tabs, tabActivity } = await store.reconcile();
  if (!autoSuspendMinutes) return;

  const cutoff = Date.now() - autoSuspendMinutes * 60_000;
  const failures = await discardInactive(chrome, tabs.filter((tab) => tabActivity[tab.id] <= cutoff));
  for (const { reason } of failures) console.warn("[TabGuardian] Could not suspend tab", reason);
}

async function initialize() {
  const { tabs } = await store.reconcile();
  for (const tab of tabs) {
    if (!tab.discarded) syncFavicon(tab.id);
  }
}

chrome.runtime.onInstalled.addListener(() => run(initialize()));
chrome.runtime.onStartup.addListener(() => run(initialize()));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.tabCharacters) return;
  const { oldValue = {}, newValue = {} } = changes.tabCharacters;
  const ids = new Set([...Object.keys(oldValue), ...Object.keys(newValue)]);
  for (const id of ids) {
    if (oldValue[id] !== newValue[id]) syncFavicon(Number(id), true);
  }
});
chrome.tabs.onCreated.addListener((tab) => run(store.touch(tab.id, tab.active ? tab.windowId : undefined)));
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => run(store.touch(tabId, windowId)));
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if ((change.status === "complete" || "audible" in change) && !tab.discarded) run(store.touch(id));
  // A removal while frozen must also be applied when the page thaws.
  if (change.frozen === false) syncFavicon(id, true);
  else if (change.status === "complete" || (change.url && tab.status === "complete")) syncFavicon(id);
});
chrome.tabs.onRemoved.addListener((id, info) => run(store.removeTab(id, undefined, info.isWindowClosing)));
chrome.tabs.onReplaced.addListener((added, removed) => run(store.removeTab(removed, added)));
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === ALARM_NAME) run(sweep());
});

// An alarm can disappear across a restart. Check once on each worker wake.
run(ensureAlarm());
