import { validId } from "../relationships.js";
import { exclusion, extractContext } from "./context.js";
import { detectTopics, topicIndex } from "./topics.js";
import { detectIntents } from "./intents.js";
import { cluster } from "./clustering.js";
import { lexicalSimilarity, selectCandidate, thresholds } from "./similarity.js";
import { intents, ownership, validContext } from "./metadata.js";
import { protectedActivity } from "./semantic/embeddings.js";
import { referenceConflict, taskConstraints } from "./constraints.js";
import { candidates, pairKey } from "./semantic/task-context.js";

// URLs and raw titles are needed for stale-plan checks only. They never enter
// the serializable plan, response or journal. Only plans built here can execute.
const snapshots = new WeakMap();
// Request-local checks only. Never serialize page snapshots in an operation.
const guards = new WeakMap();
export const guardFor = plan => guards.get(plan);

function verified(semantic, a, b, contextId) {
  const edge = semantic?.edges.get(pairKey(a, b));
  return edge?.reason === "verified-reference" && edge.contextId === contextId;
}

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

export function planAutoGroup({ tabs, groups = [], ownedGroups = {}, placements = {}, warnings = [], sites = [] },
    { similarity = lexicalSimilarity, limits = {}, evidence, exclusions, guard } = {}) {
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
    const reason = exclusion(tab, placements) || exclusions?.get(tab.id) || (protectedActivity(tab) && "protected");
    if (reason) {
      skip(tab.id, reason);
      continue;
    }
    const ctx = extractContext(tab);
    if (sites.some(ctx.site)) {
      skip(tab.id, "excluded");
      continue;
    }
    const key = ctx.windowId + "/" + ctx.incognito;
    if (!windows.has(key)) windows.set(key, []);
    windows.get(key).push(ctx);
    snapshot[tab.id] = { windowId: tab.windowId, title: tab.title, url: tab.url,
      incognito: ctx.incognito, index: tab.index };
  }
  // Partition before scoring so a second window can never supply a quorum
  // or influence the vocabulary of an incognito window.
  for (const [key, contexts] of windows) {
    const { windowId, incognito } = contexts[0];
    const remaining = new Set(contexts.map((ctx) => ctx.id));
    const index = topicIndex(contexts);
    const topics = (ctx) => detectTopics(ctx, index, contexts.length);
    const semantic = evidence?.get(key);
    // Resolve weak pairs before complete-link admission. Never reopen a
    // skipped tab or promote a whole bucket because one pair was verified.
    const topicScorer = { score(a, b) {
      const left = a.context.id, right = b.context.id;
      if (a.match.evidence.includes("documentation-heading") || b.match.evidence.includes("documentation-heading")) {
        if (referenceConflict(a.context) || referenceConflict(b.context)) return 0;
      }
      // Repetition of a title word in the URL cannot resolve a semantic
      // conflict between different uses of the same word.
      const edge = semantic?.edges.get(pairKey(left, right));
      if ([a, b].some(item => item.match.evidence.includes("corroborated-term")) &&
          (edge?.reason === "competing-subjects" || edge?.evidence?.competing && !edge.contextId)) return 0;
      const score = similarity.score(a, b);
      return score < config.topicRelationship && verified(semantic, left, right, a.match.contextId)
        ? semantic.similarity.score(a, b) : score;
    } };
    const blocked = (match) => conflict({ ...match, windowId, incognito }, groups, ownedGroups, warnings, tabs);
    // Reconstruct deterministic vetoes when no scored evidence survived.
    // Complete-link admission also checks identities outside retrieval.
    const constraints = semantic ?? taskConstraints(candidates(
      contexts, blocked));
    for (const ctx of contexts) {
      const reason = constraints.blocked.get(ctx.id);
      if (reason) skip(ctx.id, reason);
      const alternatives = semantic?.preferred?.get(ctx.id);
      if (alternatives?.some(blocked)) skip(ctx.id, "existing-context");
      if (alternatives || constraints.isolated.has(ctx.id)) {
        const { match, ambiguous } = selectCandidate(topics(ctx), config);
        if (ambiguous) skip(ctx.id, "ambiguous");
        else if (match && blocked(match)) skip(ctx.id, "existing-context");
      }
    }
    const specific = new Map(contexts.map(ctx => [ctx.id, selectCandidate(topics(ctx), config).match?.contextId]));
    const passes = semantic ? [topics, semantic.detect, detectIntents] : [topics, detectIntents];
    for (const detect of passes) {
      const taskPass = detect === semantic?.detect;
      const eligible = contexts.filter((ctx) => remaining.has(ctx.id) && !reasons.has(ctx.id) &&
        (taskPass || (!constraints.isolated.has(ctx.id) && !semantic?.preferred?.has(ctx.id))));
      const base = taskPass ? semantic.similarity : detect === topics ? topicScorer : similarity;
      // Explicit task/workflow conflicts also veto lexical and broad intent passes.
      const scorer = { score(a, b) {
        const left = a.context, right = b.context;
        if (semantic?.veto?.has(pairKey(left.id, right.id))) return -Infinity;
        if ((left.issue || right.issue) && left.project !== right.project &&
            !(taskPass && semantic.edges.get(pairKey(left.id, right.id))?.reason === "supporting-document")) {
          return -Infinity;
        }
        if (detect === detectIntents) {
          // A broad fallback category cannot erase two distinct specific goals.
          const x = specific.get(left.id), y = specific.get(right.id);
          if (x && y && x !== y) return -Infinity;
        }
        return base.score(a, b);
      } };
      for (const candidate of cluster(eligible, detect, scorer, config, skip, blocked)) {
        if (plan.groups.some((g) => g.windowId === windowId && g.incognito === incognito &&
            g.contextId === candidate.contextId)) {
          for (const member of candidate.members) skip(member.tabId, "existing-context");
          continue;
        }
        const tabIds = candidate.members.map((m) => m.tabId);
        if (detect === topics && semantic) {
          for (const member of candidate.members) {
            if (tabIds.some((id) => verified(semantic, member.tabId, id, candidate.contextId))) {
              member.evidence = [...member.evidence, "verified-reference", "local-embedding"];
            }
          }
        }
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
  if (guard) guards.set(plan, guard);
  return validate(plan, snapshot, config);
}
