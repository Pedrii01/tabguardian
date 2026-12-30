import { lexicalSimilarity, thresholds } from "../similarity.js";

const shared = (left, right) => left.filter((value) => right.includes(value));
const ids = (matches) => matches.map((match) => match.contextId);
const taskKeys = (node) => node.tasks.map(({ project, id }) => project + "/" + id);

function rolesBetween(a, b, rules) {
  return rules.filter(([x, y]) => a.roles.includes(x) && b.roles.includes(y) ||
    b.roles.includes(x) && a.roles.includes(y)).map((roles) => roles.join("/"));
}

export function relationshipFor({ a, b, sources, semantic, reciprocal }, minimum) {
  const topics = shared(ids(a.topics), ids(b.topics));
  const intents = shared(ids(a.intents), ids(b.intents));
  const subjects = shared(a.subjects, b.subjects);
  const terms = shared(a.terms, b.terms);
  const projects = [], conflicts = [];
  for (const [kind, value] of Object.entries(a.projects)) {
    if (!b.projects[kind]) continue;
    if (b.projects[kind] === value) projects.push(kind);
    else conflicts.push("different-" + kind);
  }
  const tasks = shared(taskKeys(a), taskKeys(b));
  if (projects.includes("repository") && a.tasks.length && b.tasks.length && !tasks.length) {
    conflicts.push("different-issue");
  }
  conflicts.push(...rolesBetween(a, b, [
    ["recruitment", "learning"], ["recruitment", "reference"], ["recruitment", "interview"],
    ["interview", "learning"], ["news", "implementation"], ["news", "reference"],
  ]));
  const lexical = topics.length ? Math.max(...topics.map((id) => {
    const member = (node) => ({ context: node.ctx, match: node.topics.find((m) => m.contextId === id) });
    return lexicalSimilarity.score(member(a), member(b));
  })) : null;
  const workflow = rolesBetween(a, b, [
    ["reference", "implementation"], ["review", "specification"], ["review", "purchase"],
    ["specification", "purchase"], ["planning", "purchase"],
  ]);
  const activityGapMs = a.activity == null || b.activity == null ? null : Math.abs(a.activity - b.activity);
  const evidence = { topics, intents, projects, tasks, subjects, sharedTerms: terms.length,
    workflow, conflicts, lexical, semantic, reciprocal: reciprocal ?? null, activityGapMs,
    retrieval: [...sources].sort() };
  const types = [], explanation = [];
  function add(type, reason) {
    types.push(type);
    explanation.push(reason);
  }
  if (conflicts.length) add("CONTRADICTORY", "Conflicting project, issue or workflow evidence");
  if (projects.length) add("SAME_PROJECT", "Matching explicit project or repository identity");
  if (tasks.length) add("SAME_TASK", "Same issue in the same repository");
  const focused = lexical != null && lexical >= thresholds.topicRelationship;
  if (focused) {
    add("SAME_TOPIC", "Shared topic with independent lexical support");
  } else if (topics.length && (a.ctx.compared || b.ctx.compared)) {
    add("SAME_TOPIC", "Comparison mentions this topic without independent focus");
  }
  if (intents.length) add("SAME_BROAD_INTENT", "Shared browsing category");
  const related = semantic != null && semantic >= minimum &&
    (reciprocal || terms.length || subjects.length || topics.length);
  if (related) add("RELATED_CONCEPT", "Semantic agreement with reciprocal neighbours or metadata support");
  if (workflow.length && (related || tasks.length || focused)) {
    add("COMPLEMENTARY_WORKFLOW", "Complementary roles with independent context");
  }
  if (!types.length) {
    if (semantic == null || semantic >= minimum) return null;
    add("UNRELATED", "Below the semantic floor without independent support");
  }
  if (activityGapMs != null) explanation.push("Last observed activity gap recorded for context only");
  const confidence = tasks.length || projects.length || conflicts.some((c) => c.startsWith("different-"))
    ? "high" : related || focused ? "medium" : "low";
  return { types, evidence, confidence, explanation };
}
