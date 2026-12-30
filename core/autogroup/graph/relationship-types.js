// Several facts can coexist on one pair. A contradiction vetoes a
// positive interpretation without erasing e.g. a shared technology.
const present = (values) => Array.isArray(values) && values.length > 0 &&
  values.every((v) => typeof v === "string" && v.trim());
const supports = {
  SAME_TOPIC: (e) => present(e.topics),
  SAME_PROJECT: (e) => present(e.projects),
  SAME_TASK: (e) => present(e.tasks),
  SAME_BROAD_INTENT: (e) => present(e.intents),
  COMPLEMENTARY_WORKFLOW: (e) => present(e.workflow),
  RELATED_CONCEPT: (e) => Number.isFinite(e.semantic) || present(e.subjects),
  CONTRADICTORY: (e) => present(e.conflicts),
  UNRELATED: (e) => Number.isFinite(e.semantic),
};
export const relationshipTypes = Object.freeze(Object.keys(supports));

export function validateRelationship({ types, evidence, confidence, explanation }) {
  if (!present(types) || new Set(types).size !== types.length || !evidence ||
      !types.every((type) => Object.hasOwn(supports, type) && supports[type](evidence)) ||
      (types.includes("UNRELATED") && types.length !== 1) ||
      !["low", "medium", "high"].includes(confidence) || !present(explanation)) {
    throw new Error("Invalid relationship or missing evidence");
  }
  for (const [key, min] of [["semantic", -1], ["lexical", 0]]) {
    const value = evidence[key];
    if (value != null && (!Number.isFinite(value) || value < min || value > 1)) {
      throw new Error("Invalid similarity");
    }
  }
  const gap = evidence.activityGapMs;
  if (gap != null && (!Number.isSafeInteger(gap) || gap < 0)) throw new Error("Invalid activity gap");
}

export function conceptEdge({ types, confidence }) {
  return confidence !== "low" && !types.includes("CONTRADICTORY") && types.some((type) =>
    type !== "UNRELATED" && type !== "SAME_BROAD_INTENT");
}

export function positiveEdge(edge) {
  return conceptEdge(edge) && !edge.evidence?.taskCaution;
}
