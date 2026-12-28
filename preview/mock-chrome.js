// Browser-only mock of the Chrome APIs used by popup.js.
// This file is loaded only by preview/index.html, never by the extension.
(() => {
  const listeners = () => ({
    addListener() {},
    removeListener() {},
  });

  let tabs = [
    { id: 101, title: "TabGuardian — GitHub", url: "https://github.com/Pedrii01/tabguardian", active: true, discarded: false, pinned: false, audible: false, favIconUrl: "https://github.com/favicon.ico", groupId: -1 },
    { id: 102, title: "Chrome Extensions | Getting Started", url: "https://developer.chrome.com/docs/extensions/", active: false, discarded: false, pinned: false, audible: false, favIconUrl: "https://developer.chrome.com/favicon.ico", groupId: 1 },
    { id: 103, title: "JavaScript Memory Management", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Memory_management", active: false, discarded: false, pinned: false, audible: false, favIconUrl: "https://developer.mozilla.org/favicon-48x48.cbbd161b.png", groupId: -1 },
    { id: 104, title: "Figma — TabGuardian UI", url: "https://www.figma.com/", active: false, discarded: true, pinned: false, audible: false, favIconUrl: "https://www.figma.com/favicon.ico", groupId: 1 },
    { id: 105, title: "Node.js Documentation", url: "https://nodejs.org/docs/latest/api/", active: false, discarded: false, pinned: true, audible: false, favIconUrl: "https://nodejs.org/favicon.ico", groupId: -1 },
    { id: 106, title: "Local development server", url: "http://localhost:5173", active: false, discarded: false, pinned: false, audible: false, favIconUrl: "", groupId: -1 }
  ];

  const heapByTab = { 101: 84, 102: 226, 103: 142, 105: 48, 106: 18 };
  const storage = { autoSuspendMinutes: 30 };

  window.chrome = {
    tabs: {
      TAB_ID_NONE: -1,
      query: async () => tabs.map((tab) => ({ ...tab })),
      discard: async (id) => {
        const tab = tabs.find((item) => item.id === id);
        if (tab && !tab.active) tab.discarded = true;
        return tab ? { ...tab } : null;
      },
      reload: async (id) => {
        const tab = tabs.find((item) => item.id === id);
        if (tab) tab.discarded = false;
      },
      onUpdated: listeners(),
      onRemoved: listeners(),
      onActivated: listeners(),
    },
    scripting: {
      executeScript: async ({ target }) => [
        { result: (heapByTab[target.tabId] ?? null) * 1024 * 1024 },
      ],
    },
    storage: {
      local: {
        get: async (keys) => {
          if (typeof keys === "string") return { [keys]: storage[keys] };
          const result = {};
          for (const key of keys ?? Object.keys(storage)) result[key] = storage[key];
          return result;
        },
        set: async (values) => Object.assign(storage, values),
      },
    },
  };
})();