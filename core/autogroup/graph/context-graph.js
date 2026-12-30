import { exclusion, extractContext, termWeight } from "../context.js";
import { detectTopics, topicIndex } from "../topics.js";
import { detectIntents } from "../intents.js";
import { protectedActivity } from "../semantic/embeddings.js";
import { taskContext, pairKey } from "../semantic/task-context.js";
import { validateRelationship } from "./relationship-types.js";
import { validId } from "../../relationships.js";

// Keep projects, scoped tasks and workflow roles independent from topic IDs.
// Only explicit issue URLs currently establish a task under a repository.
function facets(ctx) {
  const projects = {};
  const tasks = [];
  if (ctx.namedProject) projects.named = ctx.namedProject;
  if (ctx.project) {
    projects.repository = ctx.project;
    const issue = new URL(ctx.page).pathname.match(/^\/[^/]+\/[^/]+\/(?:-\/)?issues\/(\d+)(?:\/|$)/);
    if (issue) tasks.push({ project: ctx.project, id: "issue:" + issue[1] });
  }
  const roles = [];
  const text = ctx.titleText;
  for (const [role, pattern] of [
    ["recruitment", /\b(jobs?|vacancies|hiring|salary)\b/],
    ["interview", /\binterviews?\b/],
    ["learning", /\b(lessons?|course|tutorial|lecture|training)\b/],
    ["reference", /\b(reference|documentation|guide|docs)\b/],
    ["implementation", /\b(implementation|integration|deployment|configuration|setup)\b/],
    ["specification", /\b(specs|specifications?|features)\b/],
    ["review", /\b(reviews?|comparison|versus|vs)\b/],
    ["purchase", /\b(price|deals|offers|booking|tickets|reservation)\b/],
    ["planning", /\b(itinerary|plans?|checklist|budget)\b/],
    ["news", /\b(news|earnings|headlines)\b/],
  ]) if (pattern.test(text)) roles.push(role);
  return { projects, tasks, roles };
}

export function contextGraph({ tabs, placements, tabActivity = {} }) {
  const nodes = new Map(), partitions = new Map(), edges = new Map(), adjacency = new Map();
  const seen = new Set();
  for (const tab of tabs.filter((item) => validId(item?.id)).sort((a, b) => a.id - b.id)) {
    if (seen.has(tab.id)) throw new Error("Duplicate tab ID");
    seen.add(tab.id);
    if (exclusion(tab, placements) || protectedActivity(tab)) continue;
    const ctx = extractContext(tab);
    const scope = ctx.windowId + "/" + ctx.incognito;
    if (!partitions.has(scope)) partitions.set(scope, []);
    const time = tabActivity[ctx.id];
    const node = { id: ctx.id, scope, ctx, ...facets(ctx),
      activity: Number.isSafeInteger(time) && time > 0 ? time : null,
      terms: [...ctx.terms].filter((word) => termWeight(word) === 1),
      subjects: taskContext(ctx)?.subjects ?? [], intents: detectIntents(ctx) };
    nodes.set(node.id, node);
    partitions.get(scope).push(node);
    adjacency.set(node.id, new Map());
  }
  for (const partition of partitions.values()) {
    const index = topicIndex(partition.map((node) => node.ctx));
    for (const node of partition) node.topics = detectTopics(node.ctx, index, partition.length);
  }

  function connect(a, b, relationship) {
    if (a === b || !nodes.has(a) || !nodes.has(b) || nodes.get(a).scope !== nodes.get(b).scope) {
      throw new Error("Invalid edge endpoints");
    }
    validateRelationship(relationship);
    const key = pairKey(a, b);
    if (edges.has(key)) return edges.get(key);
    const edge = { ...relationship, source: Math.min(a, b), target: Math.max(a, b) };
    edges.set(key, edge);
    adjacency.get(a).set(b, edge);
    adjacency.get(b).set(a, edge);
    return edge;
  }
  return { nodes, partitions, edges, adjacency, connect };
}
