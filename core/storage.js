import { categories } from "./categories.js";
import { getCharacter } from "./character-library.js";
import { validId, validLink } from "./relationships.js";
import { GroupConflict, groupMetadata, legacyGrouping, ownership, placement, sameOrigin } from "./autogroup/metadata.js";

// Only the browser's history entry key can reclaim a character after restart.
// The session marker distinguishes worker sleep from a new extension session.
const workspaceKeys = ["tabActivity", "activeByWindow", "tabCharacters", "ownedGroups",
  "manualLinks", "entryKeys", "pendingIcons", "placements", "groupSchemaVersion"];
export const intervals = [0, 15, 30, 60];
const validKey = (key) => typeof key === "string" &&
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key);

function cleanMap(value, accept) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key, item]) =>
    validId(Number(key)) && String(Number(key)) === key && accept(item)));
}

function normalize(data) {
  const now = Date.now();
  return {
    tabActivity: cleanMap(data.tabActivity, (time) => Number.isFinite(time) && time > 0 && time <= now),
    activeByWindow: cleanMap(data.activeByWindow, validId),
    tabCharacters: cleanMap(data.tabCharacters, getCharacter),
    ...groupMetadata(data),
    entryKeys: cleanMap(data.entryKeys, validKey),
    pendingIcons: Object.fromEntries(Object.entries(data.pendingIcons ?? {}).filter(([key, item]) =>
      validKey(key) && getCharacter(item?.character) && item.expires > now)),
    manualLinks: Array.isArray(data.manualLinks)
      ? data.manualLinks.filter(validLink).map(({ from, to }) => ({ from, to }))
      : [],
  };
}

function rememberEntry(data, id) {
  const key = data.entryKeys[id];
  const character = data.tabCharacters[id];
  if (key && character) {
    data.pendingIcons[key] = { character, expires: Date.now() + 7 * 86_400_000 };
  }
}

export function createStorage(api) {
  const { local, session } = api.storage;

  // Popup and worker may update the same map concurrently. Lock across contexts
  // and write only changed keys. Errors propagate to the UI or worker handler.
  function workspace(operation) {
    return navigator.locks.request("tabguardian-workspace", async () => {
      const raw = await local.get(workspaceKeys);
      let data = normalize(raw);
      const retirePortraits = raw.ownedGroups === undefined;
      const initialized = (await session.get("initialized")).initialized;
      if (!initialized) {
        for (const id of Object.keys(data.tabCharacters)) rememberEntry(data, id);
        data = normalize({ pendingIcons: data.pendingIcons });
        await local.set(data);
        await session.set({ initialized: true });
        Object.assign(raw, structuredClone(data));
      }
      // Preserve unrecognised records on disk without granting ownership.
      const unknown = Object.entries(raw.ownedGroups ?? {}).filter(([id]) => !(id in data.ownedGroups));
      const result = await operation(data);
      if (unknown.some(([id]) => Object.hasOwn(data.ownedGroups, id))) {
        throw new GroupConflict("Cannot replace unknown group ownership.");
      }
      const saved = { ...data, ownedGroups: { ...Object.fromEntries(unknown), ...data.ownedGroups },
        placements: { ...data.placements } };
      for (const [id, record] of Object.entries(data.placements)) {
        if (record.mode === "excluded") saved.placements[id] = raw.placements[id];
      }
      // Commit the schema version, both maps and any edits in one storage write.
      const changes = workspaceKeys.filter((key) => JSON.stringify(raw[key]) !== JSON.stringify(saved[key]));
      if (changes.length) await local.set(Object.fromEntries(changes.map((key) => [key, saved[key]])));
      if (retirePortraits) await local.remove(["groupCharacters"]);
      return result;
    });
  }

  function setLink(from, to, enabled) {
    if (!validLink({ from, to })) throw new Error("Choose two different tabs.");
    return workspace(async (data) => {
      if (enabled) await Promise.all([api.tabs.get(from), api.tabs.get(to)]);
      data.manualLinks = data.manualLinks.filter((edge) => edge.from !== from || edge.to !== to);
      if (enabled) data.manualLinks.push({ from, to });
    });
  }

  return {
    async getSubjectFirst() {
      const { subjectFirst = false } = await local.get("subjectFirst");
      if (typeof subjectFirst !== "boolean") throw new Error("Invalid AutoGroup mode.");
      return subjectFirst;
    },
    setSubjectFirst: enabled => local.set({ subjectFirst: enabled === true }),
    async getExtractionExclusions() {
      const { extractionExclusions = [] } = await local.get("extractionExclusions");
      if (!Array.isArray(extractionExclusions) || !extractionExclusions.every(site => typeof site === "string")) {
        throw new Error("Invalid site exclusions.");
      }
      return extractionExclusions;
    },
    setExtractionExclusions: sites => local.set({ extractionExclusions: sites }),
    // This preference outlives the session-scoped tab and group IDs.
    async getAutoGroupEnabled() {
      return (await local.get("autoGroupEnabled")).autoGroupEnabled === true;
    },
    setAutoGroupEnabled: (enabled) => local.set({ autoGroupEnabled: enabled }),
    async getSettings() {
      const { autoSuspendMinutes, showHeap } = await local.get(["autoSuspendMinutes", "showHeap"]);
      return {
        autoSuspendMinutes: intervals.includes(autoSuspendMinutes) ? autoSuspendMinutes : 30,
        showHeap: showHeap === true,
      };
    },
    setHeapEnabled: (enabled) => local.set({ showHeap: enabled === true }),
    async setInterval(minutes) {
      if (!intervals.includes(minutes)) throw new Error("Invalid inactivity interval.");
      await local.set({ autoSuspendMinutes: minutes });
    },
    getWorkspace: () => workspace(({ tabCharacters, ownedGroups }) => ({ tabCharacters, ownedGroups })),
    setTabCharacter(id, characterId) {
      if (!validId(id)) throw new Error("Invalid tab.");
      if (characterId !== null && !getCharacter(characterId)) throw new Error("Unknown character.");
      return workspace(async (data) => {
        if (characterId === null) {
          delete data.tabCharacters[id];
          delete data.entryKeys[id];
        } else {
          await api.tabs.get(id);
          data.tabCharacters[id] = characterId;
        }
      });
    },
    getGrouping: () => workspace(legacyGrouping),
    // Planning must not migrate storage, retire legacy keys or start a session.
    inspectGrouping: () => navigator.locks.request("tabguardian-workspace", async () => {
      if (!(await session.get("initialized")).initialized) return groupMetadata({});
      return groupMetadata(await local.get(["groupSchemaVersion", "ownedGroups", "placements"]));
    }),
    getGroupState: () => workspace(({ ownedGroups, placements, groupSchemaVersion }) =>
      ({ ownedGroups, placements, groupSchemaVersion })),
    setPlacement(id, value) {
      return workspace((data) => { data.placements[id] = placement(value); });
    },
    markManual(id) {
      return workspace(async ({ placements }) => {
        if (placements[id]?.mode === "manual") return;
        await api.tabs.get(id);
        placements[id] = placement("manual");
      });
    },
    saveAutoGroup({ groupId, windowId, type, contextId, operationId, tabIds, incognito = false }) {
      const origin = { source: "autogroup", windowId, type, contextId, operationId, incognito };
      const group = ownership({ owner: "tabguardian", ...origin });
      if (!group || !validId(groupId) || tabIds.length < 2 || new Set(tabIds).size !== tabIds.length ||
          !tabIds.every(validId)) throw new Error("Invalid group identity.");
      return workspace(({ ownedGroups, placements }) => {
        if (ownedGroups[groupId] && !sameOrigin(ownedGroups[groupId], origin)) {
          throw new GroupConflict("Ownership changed.");
        }
        for (const id of tabIds) {
          const current = placements[id];
          if (current && current.mode !== "ungrouped" &&
              (!sameOrigin(current, origin) || current.groupId !== groupId)) throw new GroupConflict("Placement changed.");
        }
        ownedGroups[groupId] = group;
        for (const id of tabIds) placements[id] = { mode: "grouped", groupId, ...origin };
      });
    },
    restoreAutoGroup(entry, { preserveOwner = false } = {}) {
      const { groupId, tabIds, previous } = entry;
      return workspace(({ ownedGroups, placements }) => {
        if (!preserveOwner && sameOrigin(ownedGroups[groupId], entry)) delete ownedGroups[groupId];
        for (const id of tabIds) {
          const current = placements[id];
          if (!sameOrigin(current, entry) || current.groupId !== groupId) continue;
          if (previous[id]) placements[id] = placement(previous[id]);
          else delete placements[id];
        }
      });
    },
    recordGroup(id, category) {
      if (!validId(id) || !Object.hasOwn(categories, category)) throw new Error("Invalid category group.");
      return workspace(async (data) => {
        const group = await api.tabGroups.get(id);
        data.ownedGroups[id] = ownership({ owner: "tabguardian", category });
        return group;
      });
    },
    faviconState: (id) => workspace((data) => ({
      character: data.tabCharacters[id],
      pending: Object.keys(data.pendingIcons),
    })),
    bindEntry(id, key, unique = true) {
      return workspace((data) => {
        if (validKey(key)) {
          const pending = data.pendingIcons[key];
          if (pending) {
            if (unique) data.tabCharacters[id] ??= pending.character;
            delete data.pendingIcons[key];
          }
          if (data.tabCharacters[id]) data.entryKeys[id] = key;
        } else {
          delete data.entryKeys[id];
        }
        return data.tabCharacters[id] ?? null;
      });
    },
    getManualLinks: () => workspace((data) => data.manualLinks),
    addLink: (from, to) => setLink(from, to, true),
    removeLink: (from, to) => setLink(from, to, false),
    async touch(id, windowId) {
      if (!validId(id)) return;
      return workspace(({ tabActivity, activeByWindow }) => {
        const now = Date.now();
        if (validId(windowId)) {
          // Start the previous tab's inactivity window when the user leaves it.
          const previous = activeByWindow[windowId];
          if (validId(previous)) tabActivity[previous] = now;
          activeByWindow[windowId] = id;
        }
        tabActivity[id] = now;
      });
    },
    // Chrome can replace a tab's ID during discard. Transfer only on an
    // explicit onReplaced event, never by matching a title or URL.
    removeTab(id, replacement, windowClosing = false) {
      return workspace((data) => {
        if (windowClosing) rememberEntry(data, id);
        if (validId(replacement)) {
          data.tabActivity[replacement] = data.tabActivity[id] ?? Date.now();
          if (data.tabCharacters[id]) data.tabCharacters[replacement] = data.tabCharacters[id];
          if (id in data.placements) data.placements[replacement] = data.placements[id];
          if (data.entryKeys[id]) data.entryKeys[replacement] = data.entryKeys[id];
          for (const edge of data.manualLinks) {
            if (edge.from === id) edge.from = replacement;
            if (edge.to === id) edge.to = replacement;
          }
        }
        delete data.placements[id];
        delete data.tabActivity[id];
        delete data.tabCharacters[id];
        delete data.entryKeys[id];
        for (const [windowId, active] of Object.entries(data.activeByWindow)) {
          if (active !== id) continue;
          if (validId(replacement)) data.activeByWindow[windowId] = replacement;
          else delete data.activeByWindow[windowId];
        }
        data.manualLinks = data.manualLinks.filter(({ from, to }) => from !== id && to !== id && from !== to);
      });
    },
    removeGroup(id) {
      return workspace((data) => { delete data.ownedGroups[id]; });
    },
    reconcile() {
      return workspace(async (data) => {
        const [tabs, groups] = await Promise.all([api.tabs.query({}), api.tabGroups.query({})]);
        const live = new Set(tabs.map((tab) => tab.id));
        const groupIds = new Set(groups.map((group) => group.id));
        const now = Date.now();
        data.activeByWindow = {};
        data.tabActivity = Object.fromEntries(tabs.filter(({ id }) => validId(id)).map((tab) => {
          if (tab.active) data.activeByWindow[tab.windowId] = tab.id;
          return [tab.id, tab.active ? now : data.tabActivity[tab.id] ?? now];
        }));
        for (const id of Object.keys(data.tabCharacters)) {
          if (!live.has(Number(id))) {
            delete data.tabCharacters[id];
            delete data.entryKeys[id];
          }
        }
        for (const id of Object.keys(data.placements)) {
          if (!live.has(Number(id))) delete data.placements[id];
        }
        for (const id of Object.keys(data.ownedGroups)) {
          if (!groupIds.has(Number(id))) delete data.ownedGroups[id];
        }
        data.manualLinks = data.manualLinks.filter(({ from, to }) => live.has(from) && live.has(to));
        return { tabs, tabActivity: data.tabActivity };
      });
    },
  };
}
