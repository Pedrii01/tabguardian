import { categories } from "../categories.js";
import { validId } from "../relationships.js";

export const groupSchemaVersion = 2;
export class GroupConflict extends Error {}
export const intents = {
  social: "pink", development: "blue", gaming: "green", design: "purple",
  entertainment: "red", learning: "yellow", productivity: "cyan", shopping: "orange", research: "grey",
};

export function validContext(type, contextId) {
  if (typeof contextId !== "string") return false;
  if (type === "intent") return contextId.startsWith("intent:") && Object.hasOwn(intents, contextId.slice(7));
  return type === "topic" && contextId.length <= 80 && /^topic:[a-z0-9]+(?:-[a-z0-9]+)*$/.test(contextId);
}

function provenance(value) {
  return value?.source === "autogroup" && validId(value.windowId) &&
    (value.incognito === undefined || typeof value.incognito === "boolean") &&
    typeof value.operationId === "string" && value.operationId.trim().length > 0 &&
    validContext(value.type, value.contextId);
}

export function ownership(record) {
  if (record?.owner !== "tabguardian") return null;
  if (provenance(record)) return record;
  const { category, source, type, contextId } = record;
  if (typeof category !== "string" || !Object.hasOwn(categories, category) || record.operationId !== undefined) return null;
  const expected = "intent:" + (category === "tech" ? "development" : category);
  if (source === "legacy" && type === "intent" && contextId === expected) return record;
  if (source !== undefined || type !== undefined || contextId !== undefined) return null;
  return { ...record, source: "legacy", type: "intent", contextId: expected };
}

export function placement(value) {
  if (value === "manual") return { mode: "manual", source: "user" };
  if (value === -1) return { mode: "ungrouped", source: "legacy" };
  if (validId(value)) return { mode: "grouped", source: "legacy", groupId: value };
  if (value?.mode === "manual" && value.source === "user") return value;
  if (value?.mode === "ungrouped" && value.source === "legacy" &&
      Object.keys(value).every((key) => key === "mode" || key === "source")) return value;
  if (value?.mode === "grouped" && validId(value.groupId) &&
      (value.source === "legacy" || provenance(value))) return value;
  // A corrupt exclusion must never make a tab eligible.
  return { mode: "excluded", source: "unknown" };
}

function mapRecords(records, convert) {
  if (!records || typeof records !== "object" || Array.isArray(records)) return {};
  const out = {};
  for (const [key, value] of Object.entries(records)) {
    if (!validId(Number(key)) || String(Number(key)) !== key) continue;
    const record = convert(value);
    if (record != null) out[key] = record;
  }
  return out;
}

export function groupMetadata(raw) {
  if (![undefined, 1, groupSchemaVersion].includes(raw.groupSchemaVersion)) {
    throw new Error("Unsupported grouping schema.");
  }
  // A malformed map must not become an empty set of exclusions, or turn
  // array offsets into valid group IDs during a subsequent storage write.
  for (const map of [raw.ownedGroups, raw.placements]) {
    if (map !== undefined && (!map || typeof map !== "object" || Array.isArray(map))) {
      throw new Error("Invalid grouping metadata.");
    }
  }
  return {
    groupSchemaVersion,
    ownedGroups: mapRecords(raw.ownedGroups, ownership),
    placements: mapRecords(raw.placements, placement),
  };
}

export function sameOrigin(record, entry) {
  return provenance(record) && record.operationId === entry.operationId &&
    (record.incognito ?? false) === (entry.incognito ?? false) &&
    record.contextId === entry.contextId && record.type === entry.type && record.windowId === entry.windowId;
}

export function ownsEntry(state, entry, ids = entry.tabIds) {
  return sameOrigin(state.ownedGroups[entry.groupId], entry) && ids.every((id) => {
    const current = state.placements[id];
    return sameOrigin(current, entry) && current.mode === "grouped" && current.groupId === entry.groupId;
  });
}

// Keep the Phase 1 API for the popup and legacy callers.
export function legacyGrouping({ ownedGroups, placements }) {
  return {
    ownedGroups: mapRecords(ownedGroups, (group) => group.source === "legacy"
      ? { owner: group.owner, category: group.category } : group),
    placements: mapRecords(placements, (record) => {
      if (record.mode === "grouped") return record.groupId;
      return record.mode === "ungrouped" ? -1 : "manual";
    }),
  };
}
