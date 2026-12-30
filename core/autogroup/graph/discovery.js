import { pairKey } from "../semantic/task-context.js";

// Cost limits, independent of confidence. Keep high-frequency labels out
// of the index, then prefer the most informative lists for each node.
const listLimit = 16;
const metadataLimit = 12;
export const embeddingLimit = 48;
const priority = ["task", "repository", "named", "topic", "subject", "term", "intent"];
const order = (key) => priority.indexOf(key.split(":")[0]);

function keys(node) {
  const keys = [];
  for (const { project, id } of node.tasks) keys.push("task:" + project + "/" + id);
  for (const [kind, id] of Object.entries(node.projects)) keys.push(kind + ":" + id);
  for (const topic of node.topics) keys.push(topic.contextId);
  for (const subject of node.subjects) keys.push("subject:" + subject);
  for (const term of node.terms) keys.push("term:" + term);
  for (const intent of node.intents) keys.push(intent.contextId);
  return keys;
}

export function informative(node) {
  return Boolean(node.terms.length || node.topics.length || node.ctx.project || node.subjects.length);
}

function propose(pairs, left, right, source) {
  const [a, b] = left.id < right.id ? [left, right] : [right, left];
  const key = pairKey(a.id, b.id);
  if (!pairs.has(key)) pairs.set(key, { a, b, sources: new Set(), semantic: null });
  pairs.get(key).sources.add(source);
}

export function metadataPairs(nodes) {
  const lists = new Map(), byNode = new Map(), pairs = new Map();
  for (const node of nodes) {
    if (!informative(node)) continue;
    const labels = keys(node);
    byNode.set(node, labels);
    for (const key of labels) {
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key).push(node);
    }
  }
  for (const [node, labels] of byNode) {
    const peers = new Set();
    // Scoped identities first, rare terms before common terms.
    labels.sort((a, b) => order(a) - order(b) || lists.get(a).length - lists.get(b).length);
    for (const key of labels) {
      const list = lists.get(key);
      if (list.length > listLimit) continue;
      for (const peer of list) {
        if (peer === node || peers.size >= metadataLimit && !peers.has(peer.id)) continue;
        peers.add(peer.id);
        propose(pairs, node, peer, key.split(":")[0]);
      }
    }
  }
  return pairs;
}

// Embeddings are computed once per page. Only cheap dot products within a
// bounded pool are exhaustive. A nearest neighbour can have no shared key.
export function semanticPairs(pairs, pool, vectors, k) {
  const rankings = new Map(pool.map((node) => [node, []]));
  for (let i = 0; i < pool.length; i++) {
    const a = pool[i];
    for (let j = i + 1; j < pool.length; j++) {
      const b = pool[j];
      const score = vectors.score(a.id, b.id);
      if (!Number.isFinite(score) || score < -1 || score > 1) continue;
      rankings.get(a).push({ peer: b, score });
      rankings.get(b).push({ peer: a, score });
      const existing = pairs.get(pairKey(a.id, b.id));
      if (existing) existing.semantic = score;
    }
  }
  for (const [node, ranked] of rankings) {
    ranked.sort((a, b) => b.score - a.score || a.peer.id - b.peer.id);
    for (const { peer, score } of ranked.slice(0, k)) {
      propose(pairs, node, peer, "semantic");
      const pair = pairs.get(pairKey(node.id, peer.id));
      pair.semantic = score;
      // The second nomination must be from the opposite endpoint.
      pair.reciprocal = pair.reciprocal !== undefined;
    }
  }
}
