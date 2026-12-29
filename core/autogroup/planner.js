import { validId } from "../relationships.js";
import { exclusion, extractContext } from "./context.js";
import { detectTopics, topicIndex } from "./topics.js";
import { detectIntents } from "./intents.js";
import { cluster } from "./clustering.js";
import { lexicalSimilarity, thresholds } from "./similarity.js";
import { intents, ownership, validContext } from "./metadata.js";

// URLs and raw titles are needed for stale-plan checks only. They never enter
// the serializable plan, response or journal. Only plans built here can execute.
const snapshots = new WeakMap();

export function snapshotFor(plan) {
  if (!snapshots.has(plan)) throw new Error("Expected a validated local plan.");
  return snapshots.get(plan);
}

export function conflict(candidate, groups, ownedGroups, warnings = [], tabs = []) {
  // An unnamed, uncertain creation can veto a duplicate without becoming
  // an owned group. A lost native response may leave only the original tabs.
  if (warnings.some((w) => w.windowId === candidate.windowId && w.contextId === candidate.contextId &&
      (w.incognito ?? false) === candidate.incognito &&
      (groups.some((g) => g.windowId === w.windowId && g.id === w.groupId) ||
       tabs.some((t) => t.windowId === w.windowId && t.groupId !== -1 &&
         Boolean(t.incognito) === candidate.incognito && w.tabIds.includes(t.id))))) return true;
  return groups.some((group) => {
    if (group.windowId !== candidate.windowId) return false;
    const owner = ownership(ownedGroups[group.id]);
    if (owner) return owner.contextId === candidate.contextId;
    // Unowned titles may veto a collision, but never establish provenance.
    return typeof group.title === "string" && group.title.trim().toLowerCase() === candidate.title.toLowerCase();
  });
}

function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function validate(plan, snapshot, config) {
  const seen = new Set();
  const keys = new Set();
  for (const group of plan.groups) {
    const key = group.windowId + "/" + group.incognito + "/" + group.contextId;
    if (keys.has(key) || !validId(group.windowId) || group.tabIds.length < 2 ||
        group.members.length !== group.tabIds.length || !validContext(group.type, group.contextId) ||
        !group.title.trim() || !Object.values(intents).includes(group.color)) {
      throw new Error("Invalid group plan.");
    }
    keys.add(key);
    for (const [index, id] of group.tabIds.entries()) {
      const member = group.members[index];
      if (!validId(id) || seen.has(id) || snapshot[id]?.windowId !== group.windowId ||
          snapshot[id].incognito !== group.incognito || member.tabId !== id || !member.evidence.length ||
          !Number.isFinite(member.confidence) || member.confidence < config[group.type] || member.confidence > 1 ||
          !Number.isFinite(member.relationship) || member.relationship < config[group.type + "Relationship"] ||
          member.relationship > 1) throw new Error("Invalid plan member.");
      seen.add(id);
    }
  }
  for (const { tabId, reason } of plan.skipped) {
    if (seen.has(tabId) || !reason) throw new Error("Invalid plan exclusion.");
    seen.add(tabId);
  }
  if (Object.keys(snapshot).some((id) => !seen.has(Number(id)))) throw new Error("Incomplete plan.");
  snapshots.set(plan, freeze(snapshot));
  return freeze(plan);
}

export function planAutoGroup({ tabs, groups = [], ownedGroups = {}, placements = {}, warnings = [] },
    { similarity = lexicalSimilarity, limits = {} } = {}) {
  const config = { ...thresholds, ...limits };
  if (Object.values(config).some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
    throw new Error("Invalid confidence limits.");
  }
  const plan = { groups: [], skipped: [] };
  const snapshot = {};
  const windows = new Map();
  const seen = new Set();
  const reasons = new Map();
  const skip = (id, reason) => reasons.set(id, reason);
  for (const tab of [...tabs].sort((a, b) => a.id - b.id)) {
    if (!validId(tab.id) || seen.has(tab.id)) throw new Error("Invalid tab collection.");
    seen.add(tab.id);
    const reason = exclusion(tab, placements);
    if (reason) {
      skip(tab.id, reason);
      continue;
    }
    const ctx = extractContext(tab);
    const key = ctx.windowId + "/" + ctx.incognito;
    if (!windows.has(key)) windows.set(key, []);
    windows.get(key).push(ctx);
    snapshot[tab.id] = { windowId: tab.windowId, title: tab.title, url: tab.url,
      incognito: ctx.incognito, index: tab.index };
  }
  // Partition before scoring so a second window can never supply a quorum
  // or influence the vocabulary of an incognito window.
  for (const contexts of windows.values()) {
    const { windowId, incognito } = contexts[0];
    const remaining = new Set(contexts.map((ctx) => ctx.id));
    const index = topicIndex(contexts);
    const topics = (ctx) => detectTopics(ctx, index, contexts.length);
    for (const detect of [topics, detectIntents]) {
      const available = contexts.filter((ctx) => remaining.has(ctx.id) && !reasons.has(ctx.id));
      const blocked = (match) => conflict({ ...match, windowId, incognito }, groups, ownedGroups, warnings, tabs);
      for (const candidate of cluster(available, detect, similarity, config, skip, blocked)) {
        const tabIds = candidate.members.map((m) => m.tabId);
        const color = candidate.type === "topic" ? "blue" : intents[candidate.contextId.slice(7)];
        const group = { ...candidate, windowId, incognito, tabIds, color };
        for (const id of tabIds) remaining.delete(id);
        plan.groups.push(group);
      }
    }
    for (const id of remaining) {
      if (!reasons.has(id)) skip(id, "insufficient-evidence-or-peers");
    }
  }
  plan.skipped = [...reasons].sort(([a], [b]) => a - b).map(([tabId, reason]) => ({ tabId, reason }));
  return validate(plan, snapshot, config);
}
