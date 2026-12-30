import { contradiction, taskConstraints } from "../constraints.js";
import { thresholds } from "../similarity.js";
import { ordinaryTopicPair, pairKey, verifyReference } from "./task-context.js";

// Cosine cutoffs are operating points for this model and text representation.
// The planner's rule strengths remain separate from raw cosine.
export const cuts = { subject: 0.40, project: 0.30 };

export function relationship(a, b, cosine, limits = cuts) {
  const reject = (reason, quality = "unrelated") => ({ reason, quality, cosine });
  const conflict = contradiction(a, b);
  if (conflict) return reject(conflict);
  if (!Number.isFinite(cosine) || cosine < -1 || cosine > 1) return reject("invalid-vector");
  const repo = a.ctx.project && a.ctx.project === b.ctx.project;
  const project = a.project && a.project === b.project && a.workflow === "implementation" && b.workflow === "implementation";
  if (ordinaryTopicPair(a, b)) {
    if (!verifyReference(a, b)) return reject("insufficient-reference-evidence");
    if (cosine < limits.subject) return reject("weak-semantic-agreement");
    return { reason: "verified-reference", quality: "probable", cosine,
      contextId: a.topic, title: a.match.title };
  }
  const common = a.subjects.filter((x) => b.subjects.includes(x));
  if (!repo && !project && common.length !== 1) return reject("no-unique-subject", "ambiguous");
  const title = repo ? a.ctx.project.split("/").at(-1).replace(/[^a-z0-9-]/g, " ").trim() :
    project ? "Project " + a.project[0].toUpperCase() + a.project.slice(1) : common[0];
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug || slug.length > 60) return reject("invalid-subject");
  const reason = repo ? "same-repository" : project ? "shared-implementation" : "shared-subject";
  const cutoff = repo || project ? limits.project : limits.subject;
  if (cosine < cutoff) return reject("weak-semantic-agreement", cosine >= limits.project ? "ambiguous" : "unrelated");
  return { reason, quality: repo || project ? "strong" : "probable", cosine,
    title, contextId: "topic:" + slug };
}

// Preserve multiple hypotheses until all candidate edges are scored.
// A competing subject makes a page ambiguous. Project evidence takes
// precedence over a general subject only when explicit on both pages.
export function taskEvidence(pairs, vectors, limits = cuts) {
  const edges = new Map();
  for (const [key, [a, b]] of pairs) {
    const score = contradiction(a, b) ? undefined : vectors.score(a.ctx.id, b.ctx.id);
    const result = relationship(a, b, score, limits);
    edges.set(key, result);
  }
  return evidenceFromEdges(pairs, edges, vectors.stats);
}

export function evidenceFromEdges(pairs, edges, stats) {
  const choices = new Map();
  const { blocked, isolated } = taskConstraints(pairs);
  for (const [key, [a, b]] of pairs) {
    const result = edges.get(key);
    // A verified reference supports only this pair in its original topic
    // bucket. It must never nominate a broader subject in the task pass.
    if (result.reason === "verified-reference") continue;
    for (const page of [a, b]) {
      if (!result.contextId) continue;
      if (!choices.has(page.ctx.id)) choices.set(page.ctx.id, new Map());
      choices.get(page.ctx.id).set(result.contextId, result);
    }
  }
  function detect(ctx) {
    const options = [...(choices.get(ctx.id)?.values() ?? [])];
    const strong = options.filter((item) => item.quality === "strong");
    return (strong.length || isolated.has(ctx.id) ? strong : options).map(({ contextId, title, reason }) => ({
      type: "topic", contextId, title, confidence: thresholds.topic,
      evidence: [reason, "local-embedding"],
    }));
  }
  const similarity = { score(a, b) {
    const edge = edges.get(pairKey(a.context.id, b.context.id));
    return edge?.contextId === a.match.contextId ? thresholds.topicRelationship : 0;
  } };
  return { detect, similarity, blocked, isolated, edges, stats };
}
