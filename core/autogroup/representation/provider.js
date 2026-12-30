import { createCache } from "../semantic/cache.js";
import { batchSize, dimensions, maxChars, modelId } from "../semantic/configuration.js";
import { normalize, pairScorer } from "../semantic/similarity.js";
import { projectConflict } from "../constraints.js";
import { represent, viewNames } from "./views.js";

const version = "views-1";
const encoder = new TextEncoder();

async function fingerprint(windowId, text) {
  const data = encoder.encode(JSON.stringify([version, modelId, windowId, text]));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data))).join(".");
}

export function identityBetween(left, right) {
  if (projectConflict(left, right)) return "different-project";
  if (left.project && left.project === right.project && left.issue && right.issue) {
    return left.issue === right.issue ? "same-issue" : "different-issue";
  }
  if ((left.project && left.project === right.project) ||
      (left.namedProject && left.namedProject === right.namedProject)) return "same-project";
  return "unknown";
}

// Per-request inputs may contain sensitive text.
// Cache only fingerprints and normalized vectors, never page records or text.
export function createViewProvider(infer, capacity = 128) {
  let cache = createCache(capacity);
  let generation = 0;
  function clear() {
    cache = createCache(capacity);
    generation++;
  }
  async function prepare(entries, names = ["subject", "purpose", "task"], signal) {
    // A scorer belongs to one snapshot. Retire outstanding scores on refresh.
    if (entries.some(({ snapshot }) => snapshot && snapshot.status !== "ok")) clear();
    const epoch = ++generation;
    const rows = new Map(), requests = new Map(), vectors = new Map();
    const stats = { inputs: 0, unique: 0, hits: 0, calls: 0, vectorBytes: 0 };
    const live = () => epoch === generation && !signal?.aborted;
    if (!names.length || names.some(name => !viewNames.includes(name))) throw Error("Unknown view");
    const windowId = entries[0]?.tab?.windowId;
    for (const { tab, snapshot } of entries) {
      if (tab?.windowId !== windowId || rows.has(tab?.id)) throw Error("Expected distinct tabs in one window");
      const row = represent(tab, snapshot);
      if (!row) continue;
      rows.set(row.id, row);
      for (const name of new Set(names)) {
        const text = row.views[name];
        if (!text) continue;
        if (text.length > maxChars || !text.trim()) throw Error("Invalid view");
        stats.inputs++;
        if (!requests.has(text)) requests.set(text, []);
        requests.get(text).push(row.id + "/" + name);
      }
      delete row.views;
    }
    const score = pairScorer(vectors);
    const missing = [];
    try {
      if (!live()) return null;
      // Same normalized input has identical meaning to the encoder across
      // views. Recompute the key from fresh extraction on every request.
      const keys = await Promise.all([...requests.keys()].map(text => fingerprint(windowId, text)));
      let index = 0;
      for (const [text, ids] of requests) {
        const key = keys[index++];
        const hit = cache.get(key);
        if (hit) {
          stats.hits++;
          for (const id of ids) vectors.set(id, hit);
        } else missing.push({ key, text, ids });
      }
      stats.unique = requests.size;
      stats.vectorBytes = requests.size * dimensions * Float32Array.BYTES_PER_ELEMENT;
      for (let i = 0; i < missing.length; i += batchSize) {
        if (!live()) return null;
        const batch = missing.slice(i, i + batchSize);
        stats.calls++;
        const values = await infer(batch.map(item => item.text), signal);
        if (!live() || !Array.isArray(values) || values.length !== batch.length) return null;
        for (const [j, item] of batch.entries()) {
          const vector = normalize(values[j]);
          for (const id of item.ids) vectors.set(id, vector);
        }
      }
      if (!live()) return null;
      for (const { key, ids } of missing) cache.set(key, vectors.get(ids[0]));
    } catch {
      return null;
    }
    // Identity is an independent structural fact. Similarity never promotes
    // an unknown identity to a shared task, even for identical input text.
    function identity(a, b) {
      const left = rows.get(a), right = rows.get(b);
      if (!live() || !left || !right) return null;
      return identityBetween(left, right);
    }
    function similarity(a, b, name) {
      const relation = identity(a, b);
      if (!relation || relation.startsWith("different-")) return null;
      if (name === "combined") {
        const subject = similarity(a, b, "subject");
        if (subject == null) return null;
        const task = similarity(a, b, "task"), purpose = similarity(a, b, "purpose");
        return (6 * subject + 3 * (task ?? 0) + (purpose ?? 0)) /
          (6 + (task == null ? 0 : 3) + (purpose == null ? 0 : 1));
      }
      const x = a + "/" + name, y = b + "/" + name;
      return vectors.has(x) && vectors.has(y) ? score(x, y) : null;
    }
    return { stats, ids: [...rows.keys()], identity, similarity };
  }
  return { prepare, clear };
}
