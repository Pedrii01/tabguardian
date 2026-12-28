const ALARM_NAME = "tabguardian-sweep";
const SWEEP_INTERVAL_MINUTES = 1;
const DEFAULT_AUTO_SUSPEND_MINUTES = 30;

async function getSettings() {
  const {
    autoSuspendMinutes = DEFAULT_AUTO_SUSPEND_MINUTES,
    tabActivity = {},
  } = await chrome.storage.local.get(["autoSuspendMinutes", "tabActivity"]);

  return { autoSuspendMinutes, tabActivity };
}

async function saveActivity(tabId, timestamp = Date.now()) {
  if (tabId === undefined || tabId === chrome.tabs.TAB_ID_NONE) return;

  const { tabActivity } = await getSettings();
  tabActivity[tabId] = timestamp;
  await chrome.storage.local.set({ tabActivity });
}

async function removeActivity(tabId) {
  const { tabActivity } = await getSettings();
  if (!(tabId in tabActivity)) return;

  delete tabActivity[tabId];
  await chrome.storage.local.set({ tabActivity });
}

async function initialiseActivityForExistingTabs() {
  const { tabActivity } = await getSettings();
  const tabs = await chrome.tabs.query({});
  const now = Date.now();
  let changed = false;

  for (const tab of tabs) {
    if (tab.id === undefined || tab.id === chrome.tabs.TAB_ID_NONE) continue;

    if (tabActivity[tab.id] === undefined) {
      // Existing tabs start their inactivity window when this version is installed.
      tabActivity[tab.id] = tab.active ? now : now;
      changed = true;
    }
  }

  if (changed) {
    await chrome.storage.local.set({ tabActivity });
  }
}

async function ensureAlarm() {
  await chrome.alarms.create(ALARM_NAME, {
    periodInMinutes: SWEEP_INTERVAL_MINUTES,
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get([
    "autoSuspendMinutes",
    "tabActivity",
  ]);

  await chrome.storage.local.set({
    autoSuspendMinutes:
      existing.autoSuspendMinutes ?? DEFAULT_AUTO_SUSPEND_MINUTES,
    tabActivity: existing.tabActivity ?? {},
  });

  await initialiseActivityForExistingTabs();
  await ensureAlarm();
});

chrome.runtime.onStartup.addListener(async () => {
  await initialiseActivityForExistingTabs();
  await ensureAlarm();
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  void saveActivity(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    void saveActivity(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void removeActivity(tabId);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;

  const { autoSuspendMinutes, tabActivity } = await getSettings();
  if (!autoSuspendMinutes || autoSuspendMinutes < 1) return;

  const thresholdMs = autoSuspendMinutes * 60 * 1000;
  const now = Date.now();
  const tabs = await chrome.tabs.query({});

  for (const tab of tabs) {
    if (
      tab.id === undefined ||
      tab.active ||
      tab.pinned ||
      tab.audible ||
      tab.discarded
    ) {
      continue;
    }

    // Missing timestamps are initialised instead of being treated as "just now"
    // on every sweep. This prevents tabs from staying immortal due to bad state.
    const lastActive = tabActivity[tab.id];
    if (lastActive === undefined) {
      await saveActivity(tab.id, now);
      continue;
    }

    if (now - lastActive >= thresholdMs) {
      try {
        await chrome.tabs.discard(tab.id);
      } catch (error) {
        console.warn(
          "[TabGuardian] Could not discard tab",
          tab.id,
          error?.message ?? error
        );
      }
    }
  }
});