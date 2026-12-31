import { differentWork, projectConflict } from "./constraints.js";
import { selectCandidate } from "./similarity.js";

function compatibleMembers(members, similarity, threshold) {
  // Try each non-comparison anchor in confidence/ID order. Cache each
  // unordered pair once so alternate anchors use identical evidence.
  const scores = members.map(() => []);
  function score(i, j) {
    const lo = Math.min(i, j);
    const hi = Math.max(i, j);
    // Every pass checks every admitted pair, including pairs never retrieved
    // by the model. A hard veto cannot pass even at a zero score threshold.
    const a = members[lo], b = members[hi];
    return scores[hi][lo] ??= (projectConflict(a.context, b.context) || differentWork(a.context, b.context))
      ? -Infinity : similarity.score(a, b);
  }
  let best = [], strength = -Infinity;
  for (let i = 0; i < members.length && !members[i].context.compared; i++) {
    const accepted = [i];
    let minimum = 1;
    for (let j = 0; j < members.length; j++) {
      if (j === i) continue;
      let weakest = 1;
      if (accepted.every((k) => {
        const s = score(k, j);
        weakest = Math.min(weakest, s);
        return Number.isFinite(s) && s >= threshold && s <= 1;
      })) {
        minimum = Math.min(minimum, weakest);
        accepted.push(j);
      }
    }
    // Prefer the strongest weakest link among equally large cliques.
    if (accepted.length > best.length || accepted.length === best.length && minimum > strength) {
      best = accepted;
      strength = minimum;
    }
    if (best.length === members.length) break;
  }
  if (best.length < 2) return [];
  return best.map((i) => ({ member: members[i],
    relationship: best.reduce((min, j) => i === j ? min : Math.min(min, score(i, j)), 1) }));
}

// Deterministic complete-link admission. A strong page in the middle of a
// comparison cannot connect mutually incompatible endpoints.
export function cluster(contexts, detect, similarity, limits, skip, blocked = () => false) {
  const buckets = new Map();
  const seen = new Set();
  for (const context of contexts) {
    if (seen.has(context.id)) throw new Error("Duplicate cluster member.");
    seen.add(context.id);
    const { match, ambiguous } = selectCandidate(detect(context), limits);
    if (ambiguous) {
      skip(context.id, "ambiguous");
      continue;
    }
    if (context.compared && (match?.type !== "topic" || !match.evidence.includes("title-entity") ||
        !match.evidence.some((field) => ["url-path", "repository", "official-domain"].includes(field)))) {
      skip(context.id, "weak-comparison");
      continue;
    }
    if (!match) continue;
    if (blocked(match)) {
      skip(context.id, "existing-context");
      continue;
    }
    if (!buckets.has(match.contextId)) buckets.set(match.contextId, []);
    buckets.get(match.contextId).push({ context, match });
  }
  const clusters = [];
  for (const members of buckets.values()) {
    members.sort((a, b) => Number(a.context.compared) - Number(b.context.compared) ||
      b.match.confidence - a.match.confidence || a.context.id - b.context.id);
    if (members.every((m) => m.context.compared)) {
      for (const m of members) skip(m.context.id, "comparison-without-anchor");
      continue;
    }
    if (members.length < 2) continue;
    const { type, contextId, title } = members[0].match;
    const accepted = compatibleMembers(members, similarity, limits[type + "Relationship"]);
    const included = new Set(accepted.map((item) => item.member));
    for (const m of members) {
      if (accepted.length < 2 || !included.has(m)) skip(m.context.id, "weak-relationship");
    }
    if (accepted.length < 2) continue;
    const records = accepted.map(({ member: { context, match }, relationship }) =>
      ({ tabId: context.id, confidence: match.confidence, evidence: match.evidence, relationship }));
    records.sort((a, b) => a.tabId - b.tabId);
    clusters.push({ type, contextId, title, members: records,
      confidence: Math.min(...records.map((m) => Math.min(m.confidence, m.relationship))) });
  }
  return clusters;
}
