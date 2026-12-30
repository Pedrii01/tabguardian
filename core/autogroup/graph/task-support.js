import { entities } from "../entities.js";
import { implementationRole } from "../constraints.js";
import { conceptEdge } from "./relationship-types.js";

// A typed fact can be true even when it is unsafe to treat it as task
// evidence. Retain the original types, confidence and nominations for audit.
function caution(a, b, edge) {
  const e = edge.evidence;
  if (e.tasks.length) return;
  for (const role of ["recruitment", "interview"]) {
    if (a.roles.includes(role) !== b.roles.includes(role)) return "different-career-workflow";
  }
  // Respect the topic detector's ordinary-language exclusions even for
  // reciprocal neighbours with no metadata nomination.
  for (const [name, pattern] of entities) {
    const id = "topic:" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const identifies = node => node.topics.some(topic => topic.contextId === id);
    if (identifies(a) !== identifies(b) && pattern.test(a.ctx.titleText) && pattern.test(b.ctx.titleText)) {
      return "ambiguous-entity";
    }
  }
  if (e.projects.length) {
    const labels = new Set([a.ctx.namedProject, b.ctx.namedProject,
      a.ctx.project?.split("/").at(-1), b.ctx.project?.split("/").at(-1)]);
    const detail = a.terms.some(term => b.terms.includes(term) && !labels.has(term));
    if (!detail && !e.subjects.length && !e.workflow.length &&
        !(implementationRole.test(a.ctx.titleText) && implementationRole.test(b.ctx.titleText))) {
      return "project-only";
    }
  }
  if (!e.reciprocal && e.sharedTerms === 1 && !e.topics.length && !e.subjects.length &&
      !e.projects.length && !e.workflow.length && !a.roles.some(role => b.roles.includes(role))) {
    return "single-term";
  }
}

// Inspect all original neighbours before marking any edge. Never let traversal
// order decide which project gets a generic reference.
export function reviewSupport(graph) {
  const bridges = new Set();
  for (const node of graph.nodes.values()) {
    if (node.projects.named || node.projects.repository ||
        !node.roles.some(role => role === "reference" || role === "learning")) continue;
    const identities = new Map();
    for (const [id, edge] of graph.adjacency.get(node.id)) {
      if (!conceptEdge(edge)) continue;
      for (const [kind, value] of Object.entries(graph.nodes.get(id).projects)) {
        if (identities.has(kind) && identities.get(kind) !== value) bridges.add(node.id);
        identities.set(kind, value);
      }
    }
  }
  for (const edge of graph.edges.values()) {
    if (!conceptEdge(edge)) continue;
    const a = graph.nodes.get(edge.source), b = graph.nodes.get(edge.target);
    const competing = (bridges.has(a.id) && Object.keys(b.projects).length) ||
      (bridges.has(b.id) && Object.keys(a.projects).length);
    const reason = competing ? "ambiguous-project-bridge" : caution(a, b, edge);
    if (reason) edge.evidence.taskCaution = reason;
  }
}
