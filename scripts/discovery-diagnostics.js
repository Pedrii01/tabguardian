// Development service worker only. Keep exactly one aggregate snapshot in
// memory. No tab identifiers, group names, text, URLs or exception messages.
import { restriction } from "../extraction/privacy.js";

let current;
const count = (object, key) => { object[key] = (object[key] ?? 0) + 1; };
export const diagnostics = {
  start() {
    current = { eligible: 0, representations: 0, calls: 0, hits: 0, candidates: 0, neighbours: 0,
      accepted: 0, rejected: {}, acceptedOutsideGroups: 0, min: null, max: null,
      proposals: [], fallback: false, failure: null };
    globalThis.autoGroupDiagnostics = current;
  },
  eligible(input) {
    current.eligible = input.tabs.filter(t => !restriction(t, input.placements, input.sites ?? [])).length;
  },
  batch() { current.calls++; },
  failure(code) { current.failure ??= code; },
  planned({ plan, evidence, fallback, deferred = 0 }) {
    current.deferred = deferred;
    current.fallback = Boolean(fallback);
    const grouped = new Map();
    for (const group of plan.groups) {
      for (const id of group.tabIds) grouped.set(id, group);
      current.proposals.push({ size: group.members.length, type: group.type,
        sources: [...new Set(group.members.flatMap(m => m.evidence))] });
    }
    for (const window of evidence?.values() ?? []) {
      current.representations += window.stats?.inputs ?? 0;
      current.hits += window.stats?.hits ?? 0;
      current.neighbours += window.retrieved.size;
      for (const [key, edge] of window.edges) {
        current.candidates++;
        if (Number.isFinite(edge.cosine)) {
          current.min = Math.min(current.min ?? 1, edge.cosine);
          current.max = Math.max(current.max ?? -1, edge.cosine);
        }
        if (!edge.contextId) count(current.rejected, edge.reason);
        else {
          current.accepted++;
          const [a, b] = key.split("/").map(Number);
          if (!grouped.has(a) || grouped.get(a) !== grouped.get(b)) current.acceptedOutsideGroups++;
        }
      }
    }
    if (fallback) current.failure ??= "inference-unavailable";
  },
  executed(result) {
    if (!current) return;
    current.native = { status: result?.status ?? "error", created: result?.created?.length ?? 0,
      failures: result?.failures?.length ?? 0, unconfirmed: result?.unconfirmed?.length ?? 0 };
  },
};
