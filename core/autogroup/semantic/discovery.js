import { contradiction } from "../constraints.js";
import { embeddingLimit } from "./configuration.js";
import { pairKey } from "./task-context.js";

// Allocate pairs first, then one slot at a time. A busy window cannot
// consume every slot while another window has an eligible pair.
export function allocate(pools) {
  let remaining = embeddingLimit;
  for (const pool of pools) pool.limit = 0;
  for (let round = 2; round <= embeddingLimit && remaining; round++) {
    for (const pool of pools) {
      if (pool.pages.length < round || remaining < round - pool.limit) continue;
      remaining -= round - pool.limit;
      pool.limit = round;
    }
  }
}

// Exact search inside the bounded inference pool (at most 1128 comparisons).
// Keep the union of the four strongest local neighbours in each direction.
// Measure both directions against alternatives before truncation.
export function neighbours(pages, score, minimum, allowed = () => true) {
  if (pages.length > embeddingLimit) throw new RangeError("Discovery budget exceeded");
  const lists = new Map(pages.map(p => [p, []]));
  for (const [i, a] of pages.entries()) {
    for (let j = i + 1; j < pages.length; j++) {
      const b = pages[j];
      if (contradiction(a, b) || !allowed(a, b)) continue;
      const cosine = score(a.ctx.id, b.ctx.id);
      if (!Number.isFinite(cosine) || cosine < -1 || cosine > 1) continue;
      lists.get(a).push({ peer: b, cosine });
      lists.get(b).push({ peer: a, cosine });
    }
  }
  for (const list of lists.values()) {
    list.sort((a, b) => b.cosine - a.cosine || a.peer.ctx.id - b.peer.ctx.id);
  }
  function rank(a, b) {
    const list = lists.get(a);
    const position = list.findIndex(item => item.peer === b);
    const rival = list[position === 0 ? 1 : 0];
    return { position, margin: rival ? list[position].cosine - rival.cosine : null };
  }
  const pairs = new Map();
  for (const [a, list] of lists) {
    for (const { peer: b, cosine } of list.slice(0, 4)) {
      if (cosine < minimum) break;
      const key = pairKey(a.ctx.id, b.ctx.id);
      if (pairs.has(key)) continue;
      const left = rank(a, b), right = rank(b, a);
      const margin = left.margin === null || right.margin === null ? null : Math.min(left.margin, right.margin);
      pairs.set(key, { a, b, cosine, margin, reciprocal: left.position < 4 && right.position < 4,
        mutual: left.position === 0 && right.position === 0 });
    }
  }
  return pairs;
}
