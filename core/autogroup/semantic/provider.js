import { batchSize, modelId } from "./configuration.js";
import { embeddingText } from "./embeddings.js";
import { createCache } from "./cache.js";
import { normalize, pairScorer } from "./similarity.js";

// Callers supply eligible, window-local contexts. Only the numeric score
// and aggregate metrics escape the provider. Failed batches never produce
// an incomplete set of relationships.
export function createProvider(infer, capacity) {
  const cache = createCache(capacity);
  let running = false;
  async function prepare(contexts, signal) {
    if (running) return null;
    running = true;
    try {
      const vectors = new Map();
      const missing = new Map();
      const stats = { inputs: contexts.length, hits: 0, calls: 0 };
      for (const ctx of contexts) {
        const text = embeddingText(ctx);
        if (!text) continue;
        const key = JSON.stringify([modelId, ctx.windowId, ctx.incognito, text]);
        const hit = !ctx.incognito && cache.get(key);
        if (hit) {
          stats.hits++;
          vectors.set(ctx.id, hit);
        } else {
          if (!missing.has(key)) missing.set(key, { text, ids: [], private: ctx.incognito });
          missing.get(key).ids.push(ctx.id);
        }
      }
      const queue = [...missing];
      for (let i = 0; i < queue.length; i += batchSize) {
        const batch = queue.slice(i, i + batchSize);
        signal?.throwIfAborted();
        stats.calls++;
        const values = await infer(batch.map(([, item]) => item.text), signal);
        signal?.throwIfAborted();
        if (values.length !== batch.length) throw new Error("Invalid batch length.");
        for (const [j, [key, item]] of batch.entries()) {
          const vector = normalize(values[j]);
          if (!item.private) cache.set(key, vector);
          for (const id of item.ids) vectors.set(id, vector);
        }
      }
      return { stats, score: pairScorer(vectors) };
    } catch {
      return null;
    } finally {
      running = false;
    }
  }
  return { prepare, get busy() { return running; } };
}
