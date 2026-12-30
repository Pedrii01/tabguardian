import { groups, tabs, heapMiB, settings, downloads } from "./mock-data.js";
import { registerAutoGroup } from "../core/autogroup/engine.js";
import { observeGroups } from "../core/groups.js";
import { createStorage } from "../core/storage.js";

function event() {
  const listeners = new Set();
  return {
    addListener: (callback) => listeners.add(callback),
    emit: (...args) => listeners.forEach((callback) => callback(...args)),
  };
}

function area(values, name, changed) {
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      return structuredClone(Object.fromEntries(list.map((key) => [key, values[key]])));
    },
    async set(changes) {
      const diff = {};
      for (const [key, value] of Object.entries(changes)) {
        diff[key] = { oldValue: values[key], newValue: structuredClone(value) };
      }
      Object.assign(values, structuredClone(changes));
      changed.emit(diff, name);
    },
    async remove(keys) { for (const key of keys) delete values[key]; },
  };
}

function collection(items) {
  return {
    async query(filters = {}) {
      return structuredClone(items.filter((item) =>
        Object.entries(filters).every(([key, value]) => item[key] === value)));
    },
    async get(id) {
      const item = items.find((entry) => entry.id === id);
      if (!item) throw new Error("Item no longer exists.");
      return { ...item };
    },
    onCreated: event(), onUpdated: event(), onRemoved: event(), onMoved: event(),
  };
}

export function createMockChrome(fixtures = {}) {
  const changed = event();
  const sampleTabs = structuredClone(fixtures.tabs ?? tabs);
  const sampleDownloads = structuredClone(downloads);
  const sampleGroups = structuredClone(fixtures.groups ?? groups);
  const tabApi = collection(sampleTabs);
  const groupApi = collection(sampleGroups);
  let nextId = Math.max(0, ...sampleGroups.map(({ id }) => id)) + 1;

  function changeMembership(tab, groupId) {
    const old = tab.groupId;
    tab.groupId = groupId;
    tabApi.onUpdated.emit(tab.id, { groupId }, { ...tab });
    if (old !== -1 && !sampleTabs.some((item) => item.groupId === old)) {
      const index = sampleGroups.findIndex((group) => group.id === old);
      if (index >= 0) groupApi.onRemoved.emit(sampleGroups.splice(index, 1)[0]);
    }
  }

  async function group({ tabIds, groupId, createProperties }) {
    const members = [tabIds].flat().map((id) => sampleTabs.find((tab) => tab.id === id));
    let target = sampleGroups.find((item) => item.id === groupId);
    const windowId = target?.windowId ?? createProperties?.windowId;
    if (!members.length || members.some((tab) => !tab || tab.pinned || tab.windowId !== windowId)) {
      throw new Error("Invalid group members.");
    }
    if (!target) {
      target = { id: nextId++, windowId, title: "", color: "grey", collapsed: false };
      sampleGroups.push(target);
      groupApi.onCreated.emit({ ...target });
    }
    for (const tab of members) changeMembership(tab, target.id);
    return target.id;
  }

  async function ungroup(ids) {
    for (const id of [ids].flat()) {
      const tab = sampleTabs.find((item) => item.id === id);
      if (!tab) throw new Error("Tab no longer exists.");
      changeMembership(tab, -1);
    }
  }

  function update(id, discarded) {
    const tab = sampleTabs.find((item) => item.id === id);
    if (!tab || tab.active) throw new Error("Tab unavailable.");
    tab.discarded = discarded;
    tabApi.onUpdated.emit(id, { discarded }, { ...tab });
    return { ...tab };
  }

  return {
    downloads: {
      search: async ({ state }) => structuredClone(sampleDownloads.filter((item) => item.state === state)),
      onCreated: event(), onChanged: event(), onErased: event(),
    },
    tabs: {
      ...tabApi, group, ungroup,
      async query({ windowType, ...filters } = {}) {
        const results = await tabApi.query(filters);
        return results.filter((tab) => !windowType || (tab.windowType ?? "normal") === windowType);
      },
      onActivated: event(), onAttached: event(), onDetached: event(), onReplaced: event(),
      discard: async (id) => update(id, true),
      reload: async (id) => update(id, false),
    },
    tabGroups: {
      ...groupApi,
      async update(id, changes) {
        const target = sampleGroups.find((item) => item.id === id);
        if (!target) throw new Error("Group no longer exists.");
        Object.assign(target, changes);
        groupApi.onUpdated.emit({ ...target });
        return { ...target };
      },
    },
    storage: { local: area(structuredClone(fixtures.settings ?? settings), "local", changed),
      session: area({ initialized: true }, "session", changed), onChanged: changed },
    scripting: {
      async executeScript({ target }) {
        const value = heapMiB[target.tabId];
        return [{ result: value === undefined ? null : value * 1024 * 1024 }];
      },
    },
  };
}

// Wire the same packaged command handler to an isolated in-memory runtime.
export function createPreviewChrome(fixtures = {}) {
  const api = createMockChrome({
    tabs: [...tabs,
      { id: 118, windowId: 1, groupId: -1, title: "Redis documentation", url: "https://redis.io/docs/" },
      { id: 119, windowId: 1, groupId: -1, title: "Redis caching tutorial", url: "https://youtube.com/watch?v=redis" }],
    ...fixtures,
  });
  const store = createStorage(api);
  let listener;
  api.runtime = {
    id: "preview", getURL: (path) => "mock://" + path,
    onMessage: { addListener(handler) { listener = handler; } },
    sendMessage(message) {
      const sender = { id: api.runtime.id, url: api.runtime.getURL("popup/popup.html") };
      return new Promise((resolve) => {
        if (!listener(message, sender, resolve)) resolve(undefined);
      });
    },
  };
  observeGroups(api, store);
  registerAutoGroup(api, store);
  return api;
}
